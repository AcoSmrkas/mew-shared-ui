import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMewTier } from '../src/tier.js';

const answer = (items, ok = true) => async (url, init) => {
	assert.equal(url, 'https://api.mewfinance.com/staking/getMewTier');
	assert.deepEqual([init.method, init.body, init.headers], ['POST', '["9me"]', undefined]);
	return { ok, status: ok ? 200 : 502, json: async () => ({ items }) };
};

test('the tier and stake of an address', async () => {
	assert.deepEqual(await loadMewTier('9me', answer([{ tier: 3, totalstaked: 500 }])), { tier: 3, staked: 500 });
	assert.deepEqual(await loadMewTier('9me', answer([{ tier: '6', totalstaked: 0 }])), { tier: 6, staked: 0 });
});

test('a tier that could not be read is an error, never tier 0', async () => {
	for (const items of [[], undefined, [{ tier: null }], [{ tier: '' }], [{ tier: 'x' }], [{ tier: -1 }], [{ tier: 2.5 }]]) {
		await assert.rejects(loadMewTier('9me', answer(items)), /tier/, JSON.stringify(items));
	}
	await assert.rejects(loadMewTier('9me', answer([{ tier: 1 }], false)), /502/);
	await assert.rejects(loadMewTier('9me', async () => { throw new TypeError('offline'); }), /offline/);
});
