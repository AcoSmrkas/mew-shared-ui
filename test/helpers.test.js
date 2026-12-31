import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { get, writable } from 'svelte/store';
import {
	createAddressGuard, formatNumber, getCommonBoxIds, getLocalStorage, hex2a, hexToBytes, hexToUtf8,
	persistentWritable, setLocalStorage, sumTokens, truncateAddress
} from '../src/helpers.js';

let kept;
beforeEach(() => {
	kept = new Map();
	globalThis.localStorage = {
		getItem: (k) => kept.get(k) ?? null,
		setItem: (k, v) => kept.set(k, String(v)),
		removeItem: (k) => kept.delete(k)
	};
});

test('formatNumber', () => {
	const cases = [
		[0, '0.00'], [1, '1'], [10.5, '10.5'], [1234.5, '1,234.5'], [999999, '999,999'], [1500000, '1.5M'],
		[2.5e9, '2.5B'], [3e12, '3T'], [0.5, '0.50'], [0.00123, '0.0012'], [1e-7, '0.0000001'], ['12.3400', '12.34'],
		[-5.25, '-5.25'], [undefined, undefined], [null, null]
	];
	for (const [value, shown] of cases) assert.equal(formatNumber(value), shown, String(value));
	assert.equal(formatNumber(1500000, { shortFrom: 1e12 }), '1,500,000');
	assert.equal(formatNumber(1234.56, { whole: true }), '1,235');
	assert.equal(formatNumber(1.23456, { digits: 4 }), '1.2346');
	assert.equal(formatNumber(12, { trim: false }), '12.00');
});

test('truncateAddress', () => {
	const address = '9hpu8DGHQSE4Myea9DkimHpWBvBu8AMwLBSuNcuS4HNBE2TAQno';
	assert.equal(truncateAddress(address), '9hpu...AQno');
	assert.equal(truncateAddress(address, 6, 4), '9hpu8D...AQno');
	assert.equal(truncateAddress(''), 'N/A');
	assert.equal(truncateAddress(undefined), 'N/A');
});

test('hex to text and bytes', () => {
	assert.equal(hex2a('69706673'), 'ipfs');
	assert.equal(hex2a(undefined), undefined);
	assert.equal(hex2a(''), '');
	assert.equal(hexToUtf8('f09f90b1'), '🐱');
	assert.deepEqual([...hexToBytes('00ff10')], [0, 255, 16]);
	assert.equal(hexToBytes('').length, 0);
});

test('getCommonBoxIds and sumTokens', () => {
	const boxes = (...ids) => ids.map((boxId) => ({ boxId }));
	assert.deepEqual(getCommonBoxIds(boxes('a', 'b', 'b'), boxes('b', 'c')), ['b']);
	const tokens = [{ tokenId: 'x', amount: 1n }, { tokenId: 'y', amount: 2n }, { tokenId: 'x', amount: 3n }];
	assert.deepEqual(tokens.reduce(sumTokens, []), [{ tokenId: 'x', amount: 4n }, { tokenId: 'y', amount: 2n }]);
});

test('persistentWritable starts from what was kept, and keeps changes', () => {
	kept.set('showNsfw', 'true');
	const store = persistentWritable('showNsfw', false);
	assert.equal(get(store), true);
	store.set(false);
	assert.equal(kept.get('showNsfw'), 'false');
	kept.set('broken', '{');
	assert.equal(get(persistentWritable('broken', 7)), 7);
	globalThis.localStorage = undefined;
	const without = persistentWritable('x', 1);
	without.set(2);
	assert.equal(get(without), 2);
});

test('setLocalStorage forgets after its minutes', () => {
	const now = Date.now;
	try {
		setLocalStorage('k', { a: 1 }, 5);
		assert.deepEqual(getLocalStorage('k'), { a: 1 });
		assert.equal(getLocalStorage('other'), null);
		Date.now = () => now() + 6 * 60 * 1000;
		assert.equal(getLocalStorage('k'), null);
		assert.equal(kept.size, 0);
	} finally {
		Date.now = now;
	}
});

test('the address guard drops an answer for the address before', async () => {
	const address = writable('9a');
	const guard = createAddressGuard(() => get(address));
	const seen = [];
	const gen = guard.current();
	await guard.guard('9a', gen, Promise.resolve(1), (n) => seen.push(n));
	const slow = guard.guard('9a', gen, Promise.resolve(2), (n) => seen.push(n));
	guard.bump();
	address.set('9b');
	assert.equal(await slow, 2);
	assert.deepEqual(seen, [1]);
	assert.ok(!guard.isCurrent('9a', guard.current()));
	// Back to the same address: the older question still doesn't count.
	address.set('9a');
	assert.ok(!guard.isCurrent('9a', gen));
	assert.ok(guard.isCurrent('9a', guard.current()));
});
