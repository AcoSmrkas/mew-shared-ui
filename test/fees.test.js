import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { get, writable } from 'svelte/store';
import { createFees, feeText, loadFees, percentFee, saleFee } from '../src/fees.js';

const A = '9hS5LZHKHwzJGwQnWSSqLXT6WFbSaAwJqyt2wU3koHQFTcUwmq4';
const B = '9hpu8DGHQSE4Myea9DkimHpWBvBu8AMwLBSuNcuS4HNBE2TAQno';
// As api.mewfinance.com/fees answers.
const answer = (tier = 0, mint = 6558500000) => ({
	tier,
	usdPerErg: 0.152476,
	fees: {
		mint: { usd: 1, nanoErg: mint },
		airdrop: { usd: 1, nanoErg: 6558500000, perAddressUsd: 0.01, perAddressNanoErg: 65600000 },
		dexSwap: { percent: 0.5, minUsd: 0.3, minNanoErg: 1967600000 },
		cancel: { usd: 0, nanoErg: 0 }
	}
});
const settle = () => new Promise((resolve) => setImmediate(resolve));

function server(reply) {
	const urls = [];
	const fetchImpl = async (url, init) => {
		urls.push(url);
		assert.equal(init.cache, 'no-store');
		const body = await reply(url);
		return typeof body === 'number' ? { ok: false, status: body } : { ok: true, status: 200, json: async () => body };
	};
	return { urls, fetchImpl };
}

test('reads the fees of a wallet, or of nobody', async () => {
	const { urls, fetchImpl } = server(() => answer(3));
	const fees = await loadFees(A, fetchImpl);
	assert.equal(fees.tier, 3);
	assert.equal(fees.usdPerErg, 0.152476);
	assert.deepEqual(fees.mint, { usd: 1, nanoErg: 6558500000 });
	await loadFees('', fetchImpl);
	await loadFees(undefined, fetchImpl);
	assert.deepEqual(urls, [
		`https://api.mewfinance.com/fees?address=${A}`,
		'https://api.mewfinance.com/fees',
		'https://api.mewfinance.com/fees'
	]);
});

test("no answer, or one that can't be right, is an error to show and never a fee", async () => {
	const wrong = [503, {}, { tier: 0, fees: {} }, { ...answer(), tier: null }, answer(0, 1000.5), answer(0, -1), answer(0, '6558500000'), answer(0, null), answer(0, 1000e9 + 1)];
	for (const body of wrong) {
		await assert.rejects(loadFees(A, server(() => body).fetchImpl), { message: "The fee couldn't be loaded. Please try again." }, JSON.stringify(body));
	}
	await assert.rejects(loadFees(A, async () => { throw new TypeError('Failed to fetch'); }), /couldn't be loaded/);
	assert.equal((await loadFees(A, server(() => answer(0, 1000e9)).fetchImpl)).mint.nanoErg, 1000e9);
});

test('the store has the fees of the connected wallet, and nothing while they are unknown', async () => {
	const address = writable('');
	const asked = [];
	const fees = createFees(address, { load: async (a) => (asked.push(a), { tier: a ? 3 : 0 }) });
	assert.equal(asked.length, 0, 'asked before a page shows a fee');
	const seen = [];
	const stop = fees.subscribe((value) => seen.push(value?.tier ?? null));
	await settle();
	address.set(A);
	await settle();
	assert.deepEqual(seen, [null, 0, null, 3]);
	assert.deepEqual(asked, ['', A]);
	stop();
	address.set(B);
	await settle();
	assert.deepEqual(asked, ['', A], 'asked with nothing on screen');
});

test('a slow answer for the wallet before is dropped', async () => {
	const address = writable(A);
	const waiting = {};
	const fees = createFees(address, { load: (a) => new Promise((resolve) => (waiting[a] = resolve)) });
	const stop = fees.subscribe(() => {});
	address.set(B);
	waiting[B]({ tier: 1 });
	waiting[A]({ tier: 6 });
	await settle();
	assert.equal(get(fees).tier, 1);
	stop();
});

test('now() charges what the page shows, and reads again after a minute', async () => {
	let t = 0;
	let tier = 0;
	const fees = createFees(writable(A), { load: async () => ({ tier: tier++ }), now: () => t });
	const stop = fees.subscribe(() => {});
	await settle();
	assert.equal(await fees.now(), get(fees));
	t = 60_001;
	const charged = await fees.now();
	assert.equal(charged.tier, 1);
	assert.equal(get(fees), charged, 'the page shows the new one too');
	stop();
});

test('now() says so when the fees are down, and asks again next time', async () => {
	let up = false;
	const fees = createFees(writable(''), {
		load: async () => {
			if (!up) throw new Error('down');
			return { tier: 0 };
		}
	});
	await assert.rejects(fees.now(), /down/);
	assert.equal(get(fees), null);
	await settle();
	up = true;
	assert.equal((await fees.now()).tier, 0);
});

test('a page left open keeps the fees fresh, also after a failure', async () => {
	mock.timers.enable({ apis: ['setInterval', 'Date'] });
	let calls = 0;
	const fees = createFees(writable(A), {
		load: async () => {
			if (++calls === 2) throw new Error('down');
			return { tier: calls };
		}
	});
	const stop = fees.subscribe(() => {});
	const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
	await flush();
	assert.equal(get(fees).tier, 1);
	mock.timers.tick(61_000);
	await flush();
	assert.equal(get(fees).tier, 1, 'the last known fees stay on screen');
	mock.timers.tick(61_000);
	await flush();
	assert.equal(get(fees).tier, 3);
	stop();
	mock.timers.tick(300_000);
	assert.equal(calls, 3);
	mock.timers.reset();
});

test('says a fee in ERG and dollars', () => {
	assert.equal(feeText({ usd: 1, nanoErg: 6558500000 }), '6.5585 ERG ($1.00)');
	assert.equal(feeText({ usd: 0.27, nanoErg: 1770800000 }), '1.7708 ERG ($0.27)');
	assert.equal(feeText({ usd: 0.005, nanoErg: 32800000 }), '0.0328 ERG ($0.005)');
	assert.equal(feeText({ usd: 15, nanoErg: 98376200000 }), '98.3762 ERG ($15.00)');
	assert.equal(feeText({ usd: 0, nanoErg: 0 }), 'Free');
	assert.equal(feeText(undefined), '…');
});

const ERG = 1_000_000_000n;
const fees = { usdPerErg: 0.15, sale: { percent: 3, minNanoErg: 654_200_000 } };
const free = { usdPerErg: 0.15, sale: { percent: 2, minNanoErg: 0 } };

test('a percentage is charged once it is more than the smallest fee', () => {
	const swap = { percent: 0.5, minNanoErg: 1_962_600_000 };
	assert.equal(percentFee(1000n * ERG, swap), 5n * ERG);
	assert.equal(percentFee(ERG, swap), 1_962_600_000n);
	assert.equal(percentFee(0n, swap), 1_962_600_000n);
	assert.equal(percentFee(1000n * ERG, { percent: 0.35, minNanoErg: 0 }), 3_500_000_000n);
	assert.equal(percentFee(1000n * ERG, { percent: 0, minNanoErg: 0 }), 0n);
});

test('a sale pays the percentage of its contract, and a small one is topped up', () => {
	const sale = (amount, list = fees, percent = 3000) => saleFee([{ tokenId: 'ERG', amount }], percent, list);
	assert.deepEqual(sale(100n * ERG), { nanoErg: 3n * ERG, tokens: [], onTop: 0n });
	assert.deepEqual(sale(ERG), { nanoErg: 654_200_000n, tokens: [], onTop: 624_200_000n });
	// The contracts round down: ours is rounded up, and a box holds at least 0.001 ERG.
	assert.deepEqual(sale(1_000_000_001n, free, 2000n), { nanoErg: 20_000_001n, tokens: [], onTop: 0n });
	assert.deepEqual(sale(1n, free, 2000n), { nanoErg: 1_000_000n, tokens: [], onTop: 0n });
});

test('a fee in tokens counts at the price we show, and not at all without one', () => {
	const T = 'b'.repeat(64);
	const sale = (amount, about, list = fees) => saleFee([{ tokenId: T, amount }], 3000n, list, about);
	const dollar = () => ({ usd: 1, decimals: 2 });
	// 3% of $1.00 is 3 cents = 0.2 ERG.
	assert.deepEqual(sale('100', dollar), {
		nanoErg: 454_200_000n,
		tokens: [{ tokenId: T, amount: 3n }],
		onTop: 454_200_000n
	});
	assert.deepEqual(sale(100_000n, dollar), { nanoErg: 1_000_000n, tokens: [{ tokenId: T, amount: 3000n }], onTop: 0n });
	for (const about of [undefined, () => undefined, () => ({ usd: undefined, decimals: 2 }), () => ({ usd: 1 })])
		assert.equal(sale(100_000n, about).onTop, 654_200_000n);
	assert.equal(sale(100n, undefined, free).onTop, 0n);
	// The biggest amount a token can have
	assert.equal(sale(9_223_372_036_854_775_807n, dollar).tokens[0].amount, 276_701_161_105_643_275n);
});

test('an offer pays on everything it holds', () => {
	const paid = [
		{ tokenId: 'ERG', amount: ERG },
		{ tokenId: 'c'.repeat(64), amount: 100 },
		{ tokenId: 'd'.repeat(64), amount: 0n }
	];
	assert.deepEqual(saleFee(paid, 3000, fees, () => ({ usd: 1, decimals: 2 })), {
		nanoErg: 454_200_000n,
		tokens: [{ tokenId: 'c'.repeat(64), amount: 3n }],
		onTop: 424_200_000n
	});
});
