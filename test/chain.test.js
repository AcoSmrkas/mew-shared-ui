import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHAIN_URL, EXPLORER_URL, createExplorer, createWalletClient, friendlyBox } from '../src/chain.js';

const A = '9addr';
const box = (boxId) => ({ boxId, value: 1 });

/** Answers with `lists`, one per call (the last one repeats): a body, or a number for a failed status. */
function gateway(answers) {
	const calls = [];
	const fetchImpl = async (url, init) => {
		calls.push({ url, init });
		const answer = answers[Math.min(calls.length - 1, answers.length - 1)];
		if (answer instanceof Error) throw answer;
		if (typeof answer === 'number') return { ok: false, status: answer, text: async () => '' };
		return { ok: true, status: 200, text: async () => (typeof answer === 'string' ? answer : JSON.stringify(answer)) };
	};
	return { fetchImpl, calls };
}
const list = (...ids) => ({ items: ids.map(box), height: 1000 });
const ids = async (client) => (await client.fetchWalletBoxes(A)).items.map((b) => b.boxId);

test('there is one address, and the explorer is part of it', () => {
	assert.equal(CHAIN_URL, 'https://chain.mewfinance.com');
	assert.equal(EXPLORER_URL, 'https://chain.mewfinance.com/explorer');
});

test('wallet boxes: read with no custom headers, which would need a preflight', async () => {
	const g = gateway([list('a', 'b')]);
	const { items, height } = await createWalletClient({ fetchImpl: g.fetchImpl }).fetchWalletBoxes(A);
	assert.deepEqual(items.map((b) => b.boxId), ['a', 'b']);
	assert.equal(height, 1000);
	assert.equal(g.calls[0].url, `https://chain.mewfinance.com/wallet/boxes/${A}`);
	assert.deepEqual(g.calls[0].init, { cache: 'no-store' });
});

test('wallet boxes: our own sent transaction applies until the gateway shows it', async () => {
	const g = gateway([list('a', 'b'), list('b', 'c'), list('b', 'c', 'd')]);
	const client = createWalletClient({ fetchImpl: g.fetchImpl });
	client.updateTempBoxes(A, ['a'], [box('c')]);
	assert.deepEqual(await ids(client), ['b', 'c']);
	assert.deepEqual(await ids(client), ['b', 'c']);
	assert.deepEqual(await ids(client), ['b', 'c', 'd']);
});

test('wallet boxes: an output of ours that a later transaction of ours spends stays out', async () => {
	const client = createWalletClient({ fetchImpl: gateway([list('a', 'b')]).fetchImpl });
	client.updateTempBoxes(A, ['a'], [box('c')]);
	client.updateTempBoxes(A, ['c'], [box('d')]);
	assert.deepEqual(await ids(client), ['b', 'd']);
});

test('wallet boxes: a sent transaction that never shows up is forgotten after 10 minutes', async () => {
	let t = 0;
	const client = createWalletClient({ fetchImpl: gateway([list('a', 'b')]).fetchImpl, now: () => t });
	client.updateTempBoxes(A, ['a'], [box('c')]);
	assert.deepEqual(await ids(client), ['b', 'c']);
	t = 10 * 60 * 1000 + 1;
	assert.deepEqual(await ids(client), ['a', 'b']);
});

test('wallet boxes: clearing forgets one address, or all', async () => {
	const client = createWalletClient({ fetchImpl: gateway([list('a')]).fetchImpl });
	client.updateTempBoxes(A, ['a'], []);
	client.clearTempBoxes('9other');
	assert.deepEqual(await ids(client), []);
	client.clearTempBoxes();
	assert.deepEqual(await ids(client), ['a']);
});

test('a restart is retried once, a refusal is not', async () => {
	for (const hiccup of [502, 429, new TypeError('Failed to fetch')]) {
		const g = gateway([hiccup, list('a')]);
		assert.deepEqual(await ids(createWalletClient({ fetchImpl: g.fetchImpl, retryMs: 1 })), ['a']);
		assert.equal(g.calls.length, 2);
	}
	const bad = gateway([400]);
	await assert.rejects(createWalletClient({ fetchImpl: bad.fetchImpl, retryMs: 1 }).fetchWalletBoxes(A), { status: 400 });
	assert.equal(bad.calls.length, 1);
	const down = gateway([new TypeError('Failed to fetch')]);
	await assert.rejects(createWalletClient({ fetchImpl: down.fetchImpl, retryMs: 1 }).fetchWalletBoxes(A), { status: 0, message: /blockchain/ });
	assert.equal(down.calls.length, 2);
});

const explorer = (answers, more = {}) => {
	const g = gateway(answers);
	return { ...createExplorer({ fetchImpl: g.fetchImpl, retryMs: 1, ...more }), calls: g.calls };
};

test('balance: read through the one address, amounts by the parser the app passes', async () => {
	const e = explorer(['{"nanoErgs":9223372036854775807,"tokens":[]}'], {
		parse: (text) => JSON.parse(text.replace(/:(\d{16,})/g, ':"$1"'))
	});
	assert.equal((await e.fetchConfirmedBalance(A)).nanoErgs, '9223372036854775807');
	assert.equal(e.calls[0].url, `${EXPLORER_URL}/api/v1/addresses/${A}/balance/confirmed`);
});

test('balance: null when it could not be read, never a balance of nothing', async () => {
	for (const answer of [404, 503, new TypeError('Failed to fetch')]) {
		assert.equal(await explorer([answer]).fetchConfirmedBalance(A), null);
	}
});

test('height: from the node, and an error when unknown', async () => {
	const e = explorer([{ fullHeight: 1950174, headersHeight: 1950175 }]);
	assert.equal(await e.getBlockHeight(), 1950174);
	assert.equal(e.calls[0].url, `${CHAIN_URL}/info`);
	await assert.rejects(explorer([503]).getBlockHeight(), { status: 503 });
	await assert.rejects(explorer([{}]).getBlockHeight(), /height/);
});

test('fetchBoxes: registers become the serialized text a transaction needs', async () => {
	const e = explorer([
		{
			items: [
				{ boxId: 'a', additionalRegisters: { R4: { serializedValue: '0e01', renderedValue: 'x' }, R5: '0402' } },
				{ boxId: 'b', additionalRegisters: {} },
				{ boxId: 'c' }
			],
			height: 5
		}
	]);
	const boxes = await e.fetchBoxes(A);
	assert.deepEqual(boxes[0].additionalRegisters, { R4: '0e01', R5: '0402' });
	assert.deepEqual(boxes.map((b) => b.boxId), ['a', 'b', 'c']);
	await assert.rejects(explorer([503]).fetchBoxes(A), { status: 503 });
});

test('contract boxes: a page of them and how many there are', async () => {
	const e = explorer([{ items: [{ boxId: 'a', value: 5, assets: [{ tokenId: 't', amount: 7 }] }], total: 41 }]);
	const page = await e.fetchContractBoxes('contract', { offset: 20, limit: 10 });
	assert.equal(page.total, 41);
	assert.equal(page.items[0].value, '5');
	assert.equal(page.items[0].assets[0].amount, '7');
	assert.equal(e.calls[0].url, `${EXPLORER_URL}/api/v1/boxes/unspent/byAddress/contract?offset=20&limit=10`);
	await assert.rejects(explorer([500]).fetchContractBoxes('contract'), { status: 500 });
});

test('a transaction: its content, or null when nobody has it', async () => {
	const e = explorer([{ id: 'tx', outputs: [{ boxId: 'a' }] }]);
	assert.equal((await e.fetchTx('tx')).outputs[0].boxId, 'a');
	assert.equal(e.calls[0].url, `${EXPLORER_URL}/api/v1/transactions/tx`);
	assert.equal(await explorer([404]).fetchTx('tx'), null);
	await assert.rejects(explorer([503]).fetchTx('tx'), { status: 503 });
});

test('friendlyBox: a copy with amounts as text, whatever number type came in', () => {
	const original = { boxId: 'a', value: 5n, assets: [{ tokenId: 't', amount: 9223372036854775807n }], additionalRegisters: {} };
	const copy = friendlyBox(original);
	assert.deepEqual(copy, { boxId: 'a', value: '5', assets: [{ tokenId: 't', amount: '9223372036854775807' }], additionalRegisters: {} });
	assert.equal(original.value, 5n);
	assert.deepEqual(friendlyBox({ boxId: 'b', value: 1 }).assets, []);
});
