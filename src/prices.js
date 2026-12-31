// Prices to show, from Erg Explorer's feed. Never charge anything against these: fees use the
// oracle on chain (fees.js).

const API = 'https://api.ergexplorer.com/tokens';
const TIMEOUT_MS = 6000;
const KEEP_MS = 60_000;

/** The feed, asked at most once a minute however many parts of a page want it. */
export function createPrices({ fetchImpl = (...args) => fetch(...args), now = () => Date.now() } = {}) {
	async function rows(name) {
		const response = await fetchImpl(`${API}/${name}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
		if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
		return (await response.json()).items ?? [];
	}

	function shared(read) {
		let entry;
		return () => {
			if (entry && now() - entry.at < KEEP_MS) return entry.value;
			const mine = (entry = { at: now(), value: read() });
			mine.value.catch(() => {
				if (entry === mine) entry = undefined;
			});
			return mine.value;
		};
	}

	return {
		/** Dollars per ERG, or undefined when the feed has no usable value. */
		loadErgUsd: shared(async () => {
			const usd = Number((await rows('getErgPrice'))[0]?.value);
			return usd > 0 ? usd : undefined;
		}),

		/** Token id → { id, name, ticker, decimals, priceErg, liquidityErg }. */
		loadTokenPrices: shared(async () => {
			const number = (value) => (Number.isFinite(Number(value)) ? Number(value) : undefined);
			const found = new Map();
			for (const { id, name, ticker, decimals, price_erg, liquidity_erg } of await rows('getTokenPrices')) {
				if (typeof id !== 'string' || !(Number(price_erg) > 0)) continue;
				found.set(id, {
					id,
					name,
					ticker,
					decimals: number(decimals),
					priceErg: Number(price_erg),
					liquidityErg: number(liquidity_erg)
				});
			}
			return found;
		})
	};
}

export const { loadErgUsd, loadTokenPrices } = createPrices();

/**
 * Dollar prices to look up while a page draws: prices.ERG, prices[tokenId], pricesNames[ticker].
 * A token counts from 2000 ERG in its pools. What is unknown stays undefined.
 */
export function createPriceList(feed = { loadErgUsd, loadTokenPrices }, minLiquidityErg = 2000) {
	const prices = {};
	const pricesNames = {};

	/** Fills the list, then calls done. A feed that fails leaves gaps, not an error. */
	async function getPrices(done) {
		try {
			const usd = await feed.loadErgUsd();
			if (usd) {
				prices.ERG = usd;
				pricesNames.ERG = 'ERG';
				for (const { id, ticker, priceErg, liquidityErg } of (await feed.loadTokenPrices()).values()) {
					if (!(liquidityErg >= minLiquidityErg)) continue;
					prices[id] = usd * priceErg;
					pricesNames[ticker] = prices[id];
				}
			}
		} catch (error) {
			console.error('Prices unavailable:', error);
		}
		done?.();
	}

	return { prices, pricesNames, getPrices };
}
