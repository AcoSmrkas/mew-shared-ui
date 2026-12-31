import { beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { get } from 'svelte/store';
import {
	groupNames, isName, loadNames, mainName, nameLabel, recipientLookup, recipientToSign, resolveName, walletAddressProblem
} from '../src/names.js';

const ACO = '9hpu8DGHQSE4Myea9DkimHpWBvBu8AMwLBSuNcuS4HNBE2TAQno';
const OTHER = '9hMRoSfXZJs83S2hLqxZZ8ivw1L8FFgSk7RJB7eq2qXyxU2paED';
const TESTNET = '3WvsT2Gm4EpsM9Pg18PdY6XyhNNMqXDsvJTbbf6ihLvAmSb7u5RN';
const offline = new TypeError('Failed to fetch');

const record = (name, address = ACO, controller = address, status = 'active') => ({ name, address, controller, status });
const answer = (status, body) => ({ ok: status < 400, status, json: async () => body });

let calls;
/** Answers in order; the last one repeats. */
function service(...answers) {
	calls = [];
	globalThis.fetch = async (url) => {
		calls.push(url);
		const next = await answers[Math.min(calls.length, answers.length) - 1];
		if (next instanceof Error) throw next;
		return next;
	};
}
beforeEach(() => service(offline));
const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };

test('isName knows a name from an address, and takes nothing that could be markup', () => {
	assert.ok(['aco.erg', ' ACO.ergo ', '🐱.erg', '🐱\uFE0F.erg'].every(isName));
	assert.ok(!['', ACO, 'aco', '.erg', 'aco.eth', 'a b.erg'].some(isName));
	assert.ok(!['<img/src=x>.erg', 'a"b.erg', 'a&b.erg'].some(isName));
});

test('the shortest name comes first, then the alphabet', () => {
	const names = groupNames([record('zed.erg'), record('aco.ergo'), record('aco.erg')]);
	assert.deepEqual(names.get(ACO), ['aco.erg', 'zed.erg', 'aco.ergo']);
	assert.equal(mainName(names, ACO), 'aco.erg');
	assert.equal(mainName(names, null), undefined);
});

test("names someone else pointed here, and names that don't resolve, are left out", () => {
	const names = groupNames([
		record('scam.erg', ACO, OTHER), record('old.erg', ACO, ACO, 'expired'), record('bad.erg', ACO, ACO, 'invalid')
	]);
	assert.equal(names.size, 0);
});

test('a label shows the name with the start of the address, or the short address', () => {
	const names = new Map([[ACO, ['aco.erg', 'aco.ergo']]]);
	assert.equal(nameLabel(names, ACO, '9hpu...TAQno'), 'aco.erg (9hpu)');
	assert.equal(nameLabel(names, OTHER, '9hMR...paED'), '9hMR...paED');
	assert.equal(nameLabel(names, undefined, 'N/A'), 'N/A');
	const long = new Map([[ACO, [`${'a'.repeat(63)}.ergo`]]]);
	assert.equal(nameLabel(long, ACO, ''), `${'a'.repeat(16)}….ergo (9hpu)`);
});

test('loadNames reads every page, and fails when the service does', async () => {
	service(
		answer(200, { total: 2, names: [record('aco.erg')] }),
		answer(200, { total: 2, names: [record('hq.erg', OTHER)] })
	);
	const names = await loadNames();
	assert.deepEqual([names.get(ACO), names.get(OTHER)], [['aco.erg'], ['hq.erg']]);
	assert.match(calls[1], /offset=1/);
	service(answer(502, { error: 'stale' }));
	await assert.rejects(loadNames());
});

test('only mainnet wallet addresses can receive', () => {
	assert.equal(walletAddressProblem(` ${ACO} `), null);
	assert.match(walletAddressProblem(`${ACO.slice(0, -1)}X`), /valid/);
	assert.match(walletAddressProblem(TESTNET), /testnet/);
	assert.match(walletAddressProblem(''), /Enter/);
});

test('resolveName gives the address, or says what is wrong', async () => {
	service(answer(200, { address: ACO }));
	assert.equal(await resolveName(' ACO.erg '), ACO);
	assert.match(calls[0], /resolve\?name=aco\.erg/);
	for (const [reply, message] of [
		[answer(404, { status: 'not_registered' }), /isn't registered/],
		[answer(404, { status: 'expired' }), /has expired/],
		[answer(404, { status: 'invalid' }), /can't be used/],
		[answer(400, { status: 'invalid_name' }), /isn't a valid name/],
		[answer(502, { error: 'stale' }), /Couldn't check/],
		[offline, /Couldn't check aco\.erg/],
		[answer(200, { address: TESTNET }), /can't be used/]
	]) {
		service(reply);
		await assert.rejects(resolveName('aco.erg'), message);
	}
});

test('an address field takes an address without asking anyone', () => {
	const lookup = recipientLookup();
	lookup.set(` ${ACO} `);
	assert.deepEqual(get(lookup), { state: 'ready', address: ACO, name: null });
	lookup.set('');
	assert.deepEqual(get(lookup), { state: 'empty' });
	lookup.set('9abc');
	assert.equal(get(lookup).state, 'error');
	assert.equal(calls.length, 0);
});

test('an address field is not ready while a name is looked up', async () => {
	mock.timers.enable({ apis: ['setTimeout'] });
	try {
		service(answer(200, { address: ACO }));
		const lookup = recipientLookup();
		lookup.set('aco.erg');
		assert.deepEqual(get(lookup), { state: 'looking', name: 'aco.erg' });
		mock.timers.tick(300);
		await settle();
		assert.deepEqual(get(lookup), { state: 'ready', address: ACO, name: 'aco.erg' });
	} finally {
		mock.timers.reset();
	}
});

test('an address field drops the answer for a text that was replaced', async () => {
	mock.timers.enable({ apis: ['setTimeout'] });
	try {
		let late;
		service(new Promise((resolve) => (late = resolve)), answer(200, { address: OTHER }));
		const lookup = recipientLookup();
		lookup.set('aco.erg');
		mock.timers.tick(300);
		lookup.set('hq.erg');
		assert.equal(get(lookup).state, 'looking');
		mock.timers.tick(300);
		await settle();
		late(answer(200, { address: ACO }));
		await settle();
		assert.deepEqual(get(lookup), { state: 'ready', address: OTHER, name: 'hq.erg' });
	} finally {
		mock.timers.reset();
	}
});

test("an address field applies the page's own rule", () => {
	const lookup = recipientLookup(() => 'Not this one.');
	lookup.set(ACO);
	assert.deepEqual(get(lookup), { state: 'error', message: 'Not this one.' });
});

test('signing uses an address as typed, and asks again for a name', async () => {
	const shown = { state: 'ready', address: ACO, name: 'aco.erg' };
	assert.equal(await recipientToSign({ ...shown, name: null }), ACO);
	assert.equal(calls.length, 0);
	service(answer(200, { address: ACO }));
	assert.equal(await recipientToSign(shown), ACO);
	assert.equal(calls.length, 1);
	service(answer(200, { address: OTHER }));
	await assert.rejects(recipientToSign(shown), /now points to another address/);
	service(offline);
	await assert.rejects(recipientToSign(shown), /Couldn't check/);
	await assert.rejects(recipientToSign({ state: 'looking', name: 'aco.erg' }));
	await assert.rejects(recipientToSign({ state: 'error', message: 'No.' }), /No\./);
});
