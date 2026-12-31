// The Mew tier of an address, from the MEOW it holds and has staked.

/**
 * Throws when the tier can't be read: a failed question is not tier 0.
 * @returns {Promise<{ tier: number, staked: number }>}
 */
export async function loadMewTier(address, fetchImpl = (...args) => fetch(...args)) {
	const response = await fetchImpl('https://api.mewfinance.com/staking/getMewTier', {
		method: 'POST',
		body: JSON.stringify([address]),
		signal: AbortSignal.timeout(8000)
	});
	if (!response.ok) throw new Error(`Mew tier: HTTP ${response.status}`);
	const { tier, totalstaked } = (await response.json()).items?.[0] ?? {};
	if (!/^\d+$/.test(tier)) throw new Error('Mew tier unavailable.');
	return { tier: Number(tier), staked: Number(totalstaked) };
}
