// What our apps charge today, from our server: dollars at the oracle's ERG price, less the wallet's
// Mew tier. The address that gets paid stays in each app.
import { get, writable } from 'svelte/store';

const API = 'https://api.mewfinance.com/fees';
const TIMEOUT_MS = 8000;
const FRESH_MS = 60_000;
// No fee of ours comes near 1,000 ERG: a wrong answer is refused rather than charged.
const MOST = 1000e9;

const isAmount = (value) => Number.isSafeInteger(value) && value >= 0 && value <= MOST;

function checked({ tier, usdPerErg, fees }) {
	const amounts = Object.values(fees).flatMap((fee) =>
		Object.keys(fee)
			.filter((key) => /nanoErg$/i.test(key))
			.map((key) => fee[key])
	);
	if (!Number.isInteger(tier) || !amounts.length || !amounts.every(isAmount)) throw new Error('Unusable answer');
	return { tier, usdPerErg, ...fees };
}

/**
 * The fees of a wallet, or without its discount when there is no address:
 * { tier, usdPerErg, mint: { usd, nanoErg }, dexSwap: { percent, minUsd, minNanoErg }, … }.
 * Throws a message to show when they can't be read: a fee is never guessed.
 */
export async function loadFees(address, fetchImpl = (...args) => fetch(...args)) {
	try {
		const url = address ? `${API}?address=${encodeURIComponent(address)}` : API;
		const response = await fetchImpl(url, { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) });
		if (!response.ok) throw new Error(`HTTP ${response.status}`);
		return checked(await response.json());
	} catch (cause) {
		throw new Error("The fee couldn't be loaded. Please try again.", { cause });
	}
}

/**
 * The fees of the connected wallet, as a store: null until they are known, asked for once a page shows
 * them. now() gives the ones to charge, the same the page shows, and throws when they can't be read.
 */
export function createFees(address, { load = loadFees, now = () => Date.now() } = {}) {
	let last;

	function current() {
		const wallet = get(address) || '';
		if (last?.wallet === wallet && now() - last.at < FRESH_MS) return last.fees;
		if (last?.wallet !== wallet) set(null);
		const mine = (last = { wallet, at: now(), fees: load(wallet) });
		mine.fees.then(
			(fees) => mine === last && set(fees),
			() => (mine.at = -Infinity)
		);
		return mine.fees;
	}

	const refresh = () => void current().catch(() => {});
	const { subscribe, set } = writable(null, () => {
		const stop = address.subscribe(refresh);
		const timer = setInterval(refresh, FRESH_MS);
		return () => {
			stop();
			clearInterval(timer);
		};
	});

	return { subscribe, now: current };
}

/** "6.5585 ERG ($1.00)", "Free", or "…" while it isn't known. */
export function feeText(fee) {
	if (!fee) return '…';
	if (!fee.nanoErg) return 'Free';
	return `${fee.nanoErg / 1e9} ERG ($${fee.usd.toFixed(fee.usd < 0.01 ? 3 : 2)})`;
}

/** A percentage of an amount in nanoERG (a bigint), or the smallest fee when that is more. */
export function percentFee(nanoErg, { percent, minNanoErg }) {
	const share = (nanoErg * BigInt(Math.round(percent * 1000))) / 100_000n;
	const least = BigInt(minNanoErg);
	return share > least ? share : least;
}

const SMALLEST_BOX = 1_000_000n; // 0.001 ERG

/**
 * What our output of a Mew Mart sale holds. Its contract takes feeNum / 100,000 (the listing's R6) of
 * everything in paid, [{ tokenId, amount }] with ERG as 'ERG'. When that is worth less than the least we
 * charge, the buyer adds the rest in ERG: onTop. about(tokenId) gives a token's { usd, decimals }. The
 * price we show will do here: it only decides how much of a few cents is missing, and without one all is.
 */
export function saleFee(paid, feeNum, { sale, usdPerErg }, about = () => undefined) {
	const parts = paid.map(({ tokenId, amount }) => ({
		tokenId,
		amount: (BigInt(amount) * BigInt(feeNum) + 99_999n) / 100_000n
	}));

	const worth = ({ tokenId, amount }) => {
		if (tokenId === 'ERG') return amount;
		const { usd, decimals } = about(tokenId) ?? {};
		const nanoErg = Math.round(((Number(amount) / 10 ** decimals) * usd * 1e9) / usdPerErg);
		return Number.isFinite(nanoErg) ? BigInt(nanoErg) : 0n;
	};
	const missing = parts.reduce((rest, part) => rest - worth(part), BigInt(sale.minNanoErg));
	const onTop = missing > 0n ? missing : 0n;

	const inErg = parts.reduce((sum, { tokenId, amount }) => (tokenId === 'ERG' ? sum + amount : sum), onTop);
	return {
		nanoErg: inErg > SMALLEST_BOX ? inErg : SMALLEST_BOX,
		tokens: parts.filter(({ tokenId, amount }) => tokenId !== 'ERG' && amount > 0n),
		onTop
	};
}
