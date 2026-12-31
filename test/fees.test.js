import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { get, writable } from 'svelte/store';
import { createFees, feeText, loadFees } from '../src/fees.js';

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
