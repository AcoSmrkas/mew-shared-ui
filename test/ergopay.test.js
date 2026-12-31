import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createErgoPay } from '../src/ergopay.js';

const ID = '430023418727843163044099525353';
const TX = 'ab'.repeat(32);
const text = (body, ok = true) => ({ ok, status: ok ? 200 : 500, text: async () => body });

/** The ErgoPay service: per path a list of answers, one per call (the last one repeats). */
function relay(answers) {
	const calls = [];
	const seen = {};
	const fetchImpl = async (url, init) => {
		const path = url.match(/\/ergopay\/(\w+)/)[1];
		calls.push({ url, init });
		const list = answers[path];
		const answer = list[Math.min((seen[path] = (seen[path] ?? 0) + 1) - 1, list.length - 1)];
		if (answer instanceof Error) throw answer;
		return answer;
	};
	return { fetchImpl, calls };
}

/** Runs one request and collects what the window would see. */
function open(answers) {
	const r = relay(answers);
	const events = [];
	let done;
	const finished = new Promise((resolve) => (done = resolve));
	const pay = createErgoPay({
		fetchImpl: r.fetchImpl,
		everyMs: 1,
		onAddress: (address) => done(events.push(['address', address])),
		onTx: (id) => done(events.push(['tx', id])),
		onError: (message) => done(events.push(['error', message]))
	});
	const states = [];
	pay.subscribe((s) => states.push(s));
	return { pay, events, states, finished, calls: r.calls };
}
const later = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('signing in: shows a link with the id untouched, then gives the address', async () => {
	const w = open({
		createAuth: [text(`{"id":"${ID}"}`)],
		auth: [text('{"success":false,"address":null}'), text('{"success":true,"address":"9phone"}')]
	});
	w.pay.signIn();
	await w.finished;
	assert.deepEqual(w.events, [['address', '9phone']]);
	assert.deepEqual(w.states[0], { loading: true, link: '' });
	assert.deepEqual(w.states.at(-1), {
		loading: false,
		link: `ergopay://api.ergexplorer.com/ergopay/auth?id=${ID}&address=#P2PK_ADDRESS#`
	});
	assert.equal(w.calls.at(-1).url, `https://api.ergexplorer.com/ergopay/auth?id=${ID}`);
});

test('paying: sends the transaction, shows its link, then gives the transaction id', async () => {
	const unsignedTx = { inputs: [{ boxId: 'a', value: '9223372036854775807' }], outputs: [], dataInputs: [] };
	const w = open({ unsigned: [text(`"${ID}"`)], getTxId: [text(''), text(TX)] });
	w.pay.pay({ sender: '9me', unsignedTx });
	await w.finished;
	assert.deepEqual(w.events, [['tx', TX]]);
	assert.equal(w.states.at(-1).link, `ergopay://api.ergexplorer.com/ergopay/get?id=${ID}`);
	const { method, body, headers } = w.calls[0].init;
	assert.equal(method, 'POST');
	assert.deepEqual(JSON.parse(body), { sender: '9me', json: unsignedTx });
	assert.equal(headers, undefined);
});

test('paying: who signs which input goes along when given', async () => {
	const w = open({ unsigned: [text(`"${ID}"`)], getTxId: [text(TX)] });
	w.pay.pay({ sender: '9me', unsignedTx: {}, signers: { 0: null, 1: '9me' } });
	await w.finished;
	assert.deepEqual(JSON.parse(w.calls[0].init.body).signers, { 0: null, 1: '9me' });
});

test('a hiccup while the phone is signing does not end the request', async () => {
	const w = open({
		unsigned: [text(`"${ID}"`)],
		getTxId: [new TypeError('Failed to fetch'), text('', false), text('<html>502</html>'), text(`${TX}\n`)]
	});
	w.pay.pay({ sender: '9me', unsignedTx: {} });
	await w.finished;
	assert.deepEqual(w.events, [['tx', TX]]);
});

test('a transaction that cannot be sent to the phone says why when the service knows', async () => {
	const cases = [
		[text('Error: Failed to find a box. Try consolidating your assets.'), 'Failed to find a box. Try consolidating your assets.'],
		[text('Error: Failed to process request.'), 'Failed to process request.'],
		[text('Invalid arguments'), "ErgoPay couldn't take this transaction."],
		[text('<html>', false), "ErgoPay couldn't take this transaction."],
		[text('4.3002341872784316e+29'), "ErgoPay couldn't take this transaction."],
		[new TypeError('Failed to fetch'), "ErgoPay couldn't take this transaction."]
	];
	for (const [answer, message] of cases) {
		const w = open({ unsigned: [answer], getTxId: [text(TX)] });
		w.pay.pay({ sender: '9me', unsignedTx: {} });
		await w.finished;
		assert.deepEqual(w.events, [['error', message]]);
		assert.equal(w.calls.length, 1);
	}
});

test('signing in that cannot start says so', async () => {
	for (const answer of [text('{"id":-1}'), text('', false), new TypeError('Failed to fetch')]) {
		const w = open({ createAuth: [answer], auth: [text('{"success":true,"address":"9x"}')] });
		w.pay.signIn();
		await w.finished;
		assert.deepEqual(w.events, [['error', "ErgoPay isn't answering. Try again."]]);
	}
});

test('a closed window hears nothing more and stops asking', async () => {
	const w = open({ createAuth: [text(`{"id":"${ID}"}`)], auth: [text('{"success":false}')] });
	w.pay.signIn();
	await later(15);
	w.pay.stop();
	const asked = w.calls.length;
	await later(15);
	assert.ok(asked > 1);
	assert.ok(w.calls.length <= asked + 1);
	assert.deepEqual(w.events, []);
});

test('an answer that arrives after closing is dropped', async () => {
	let answer;
	const events = [];
	const pay = createErgoPay({
		fetchImpl: () => new Promise((resolve) => (answer = resolve)),
		everyMs: 1,
		onError: (m) => events.push(m),
		onTx: (id) => events.push(id)
	});
	pay.pay({ sender: '9me', unsignedTx: {} });
	pay.stop();
	answer(text('Error: late'));
	await later(5);
	assert.deepEqual(events, []);
});

test('opening again starts a new request and drops the old one', async () => {
	const w = open({
		createAuth: [text(`{"id":"1${ID.slice(1)}"}`), text(`{"id":"2${ID.slice(1)}"}`)],
		auth: [text('{"success":false}')]
	});
	w.pay.signIn();
	await later(5);
	w.pay.signIn();
	await later(10);
	w.pay.stop();
	assert.match(w.states.at(-1).link, /id=2/);
	const last = w.calls.slice(-2).map((c) => c.url);
	assert.ok(last.every((url) => url.includes('id=2')), last.join());
});
