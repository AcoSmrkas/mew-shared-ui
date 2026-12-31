import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createPriceList, createPrices } from '../src/prices.js';

const SIG = '03'.repeat(32);
const TINY = '04'.repeat(32);
const erg = { items: [{ value: '0.152185', difference: '-0.3' }] };
const tokens = {
	items: [
		{ id: SIG, ticker: 'SigUSD', name: 'SigUSD', price_erg: 7, liquidity: 334507.8, liquidity_erg: 334507.8, decimals: 2 },
		{ id: TINY, ticker: 'TINY', price_erg: 0.5, liquidity: 12, liquidity_erg: 12, decimals: '3' },
		{ id: '05'.repeat(32), ticker: 'NONE', price_erg: 0 },
		{ id: 42, price_erg: 1 }
	]
};

function feed(answers) {
	const calls = [];
	const fetchImpl = async (url, init) => {
		calls.push({ url, init });
		const answer = answers[url.split('/').pop()];
		if (answer instanceof Error) throw answer;
		return typeof answer === 'number' ? { ok: false, status: answer } : { ok: true, status: 200, json: async () => answer };
	};
	return { fetchImpl, calls };
}

test('ERG in dollars as a number, undefined when the feed has nothing usable', async () => {
	assert.equal(await createPrices(feed({ getErgPrice: erg })).loadErgUsd(), 0.152185);
	for (const answer of [{ items: [{ value: '0' }] }, { items: [] }, {}, { items: [{ value: null }] }]) {
		assert.equal(await createPrices(feed({ getErgPrice: answer })).loadErgUsd(), undefined);
	}
});

test('token prices by id, without rows that have no price or no id', async () => {
	const map = await createPrices(feed({ getTokenPrices: tokens })).loadTokenPrices();
	assert.deepEqual([...map.keys()], [SIG, TINY]);
	assert.deepEqual(map.get(TINY), { id: TINY, name: undefined, ticker: 'TINY', decimals: 3, priceErg: 0.5, liquidityErg: 12 });
});

test('one request for everyone, asked again after a minute or a failure', async () => {
	let t = 0;
	const f = feed({ getErgPrice: erg });
	const p = createPrices({ fetchImpl: f.fetchImpl, now: () => t });
	await Promise.all([p.loadErgUsd(), p.loadErgUsd()]);
	await p.loadErgUsd();
	assert.equal(f.calls.length, 1);
	t = 60_001;
	await p.loadErgUsd();
	assert.equal(f.calls.length, 2);

	const answers = { getErgPrice: 503 };
	const g = feed(answers);
	const q = createPrices({ fetchImpl: g.fetchImpl });
	await assert.rejects(q.loadErgUsd(), /HTTP 503/);
	answers.getErgPrice = erg;
	assert.equal(await q.loadErgUsd(), 0.152185);
});

test('a slow feed is given up on: pages wait for the first prices', async () => {
	const f = feed({ getErgPrice: erg });
	await createPrices(f).loadErgUsd();
	assert.ok(f.calls[0].init.signal instanceof AbortSignal);
	assert.equal(f.calls[0].init.headers, undefined);
});

test('the price list holds dollars by token id and by ticker, from pools of 2000 ERG up', async () => {
	const list = createPriceList(createPrices(feed({ getErgPrice: erg, getTokenPrices: tokens })));
	let told = 0;
	await list.getPrices(() => told++);
	assert.equal(told, 1);
	assert.equal(list.prices.ERG, 0.152185);
	assert.equal(list.prices[SIG], 0.152185 * 7);
	assert.equal(list.pricesNames.SigUSD, 0.152185 * 7);
	assert.equal(list.prices[TINY], undefined);
});

test('without the ERG price there are no dollar prices, and the page still goes on', async () => {
	const list = createPriceList(createPrices(feed({ getErgPrice: new TypeError('offline'), getTokenPrices: tokens })));
	let told = 0;
	await list.getPrices(() => told++);
	assert.equal(told, 1);
	assert.deepEqual(Object.keys(list.prices), []);
	await list.getPrices(null);
});

test('without token prices the ERG price is still there', async () => {
	const list = createPriceList(createPrices(feed({ getErgPrice: erg, getTokenPrices: 500 })));
	await list.getPrices();
	assert.deepEqual(Object.keys(list.prices), ['ERG']);
});

const silent = console.error;
afterEach(() => (console.error = silent));
