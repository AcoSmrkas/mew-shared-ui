// Everything the dApps read from the chain. chain-gateway (chain.mewfinance.com) serves the node
// and explorer APIs, answers only from sources at the chain tip and switches between them itself.
// It is the only address: a second source belongs in the gateway, not here or in a dApp.

export const CHAIN_URL = 'https://chain.mewfinance.com';
export const EXPLORER_URL = `${CHAIN_URL}/explorer`;

const TEMP_TTL_MS = 10 * 60 * 1000;
const RETRY_MS = 1500;

/**
 * Asks the gateway, once more after a hiccup: it restarts in about a second. The dApps show an
 * error's message to the user, so it is plain; status and path are for the console.
 */
function reader({ base, parse, fetchImpl, retryMs }) {
	return async function read(path) {
		for (let attempt = 0; ; attempt++) {
			let response;
			try {
				// No custom headers: they make the browser ask for permission first.
				response = await fetchImpl(base + path, { cache: 'no-store' });
			} catch {
				// No answer at all: like a failed one.
			}
			if (response?.ok) return parse(await response.text());
			const worthRetry = !response || response.status >= 500 || response.status === 429;
			if (attempt || !worthRetry) {
				throw Object.assign(new Error("The blockchain can't be read right now. Try again in a minute."), {
					status: response?.status ?? 0,
					path
				});
			}
			await new Promise((resolve) => setTimeout(resolve, retryMs));
		}
	};
}

/**
 * The boxes a wallet can spend now. The gateway already applies pending transactions. What only
 * the browser knows is the user's own transaction in the seconds before anyone lists it: its
 * inputs are left out and its outputs added until the gateway's list shows the same, or for at
 * most ten minutes (a transaction that never makes it).
 *
 * parse: how to read the answer. Pass json-bigint's parse, since amounts reach 2^63.
 */
export function createWalletClient({
	base = CHAIN_URL,
	parse = JSON.parse,
	fetchImpl = (...args) => fetch(...args),
	now = () => Date.now(),
	retryMs = RETRY_MS
} = {}) {
	const read = reader({ base, parse, fetchImpl, retryMs });
	// By address: the boxes the user's own transactions spent and created.
	const sent = new Map();

	function updateTempBoxes(address, usedInputs, newOutputs) {
		let s = sent.get(address);
		if (!s) sent.set(address, (s = { inputs: new Map(), outputs: new Map() }));
		const at = now();
		for (const id of usedInputs ?? []) s.inputs.set(id, at);
		for (const box of newOutputs ?? []) s.outputs.set(box.boxId, { box, at });
	}

	/** Forgets what one address sent, or everything. */
	function clearTempBoxes(address) {
		if (address === undefined) sent.clear();
		else sent.delete(address);
	}

	/** { items, height } */
	async function fetchWalletBoxes(address) {
		const data = await read(`/wallet/boxes/${address}`);
		const s = sent.get(address);
		if (!s) return { items: data.items, height: data.height };

		const listed = new Set(data.items.map((b) => b.boxId));
		const at = now();
		// An output the gateway lists is on its way; one it doesn't list is added.
		for (const [id, o] of s.outputs) if (listed.has(id) || at - o.at > TEMP_TTL_MS) s.outputs.delete(id);
		// An input the gateway no longer lists is known spent. One of our own new outputs that a
		// later transaction of ours spends stays left out too.
		for (const [id, t] of s.inputs) {
			if ((!listed.has(id) && !s.outputs.has(id)) || at - t > TEMP_TTL_MS) s.inputs.delete(id);
		}

		const items = data.items.filter((b) => !s.inputs.has(b.boxId));
		for (const { box } of s.outputs.values()) if (!s.inputs.has(box.boxId)) items.push(box);
		return { items, height: data.height };
	}

	return { fetchWalletBoxes, updateTempBoxes, clearTempBoxes };
}

/** A copy of a box with its amounts as text, whatever number type the parser made of them. */
export function friendlyBox(box) {
	return {
		...box,
		value: box.value.toString(),
		assets: (box.assets ?? []).map((asset) => ({ ...asset, amount: asset.amount.toString() }))
	};
}

/** The reads every dApp needs. A failed read is an error or null, never an empty answer. */
export function createExplorer({
	base = CHAIN_URL,
	parse = JSON.parse,
	fetchImpl = (...args) => fetch(...args),
	now,
	retryMs = RETRY_MS
} = {}) {
	const read = reader({ base, parse, fetchImpl, retryMs });
	const wallet = createWalletClient({ base, parse, fetchImpl, now, retryMs });

	/** { nanoErgs, tokens }, or null when it could not be read. */
	async function fetchConfirmedBalance(address) {
		try {
			return await read(`/explorer/api/v1/addresses/${address}/balance/confirmed`);
		} catch (error) {
			console.error('Balance unavailable:', error);
			return null;
		}
	}

	async function getBlockHeight() {
		const { fullHeight } = await read('/info');
		if (!fullHeight) throw new Error('The chain height is unknown');
		return fullHeight;
	}

	/** { items, height }: what the wallet can spend, with registers as the text a transaction needs. */
	async function fetchWalletBoxes(address) {
		const answer = await wallet.fetchWalletBoxes(address);
		for (const box of answer.items) {
			for (const [name, register] of Object.entries(box.additionalRegisters ?? {})) {
				if (register?.serializedValue) box.additionalRegisters[name] = register.serializedValue;
			}
		}
		return answer;
	}

	/** Only the boxes. */
	const fetchBoxes = async (address) => (await fetchWalletBoxes(address)).items;

	/** One page of a contract's unspent boxes: { items, total }. */
	async function fetchContractBoxes(address, { offset = 0, limit = 100 } = {}) {
		const page = await read(`/explorer/api/v1/boxes/unspent/byAddress/${address}?offset=${offset}&limit=${limit}`);
		return { items: page.items.map(friendlyBox), total: page.total };
	}

	/** A transaction, or null when nobody has it. */
	async function fetchTx(id) {
		try {
			return await read(`/explorer/api/v1/transactions/${id}`);
		} catch (error) {
			if (error.status === 404) return null;
			throw error;
		}
	}

	return {
		...wallet,
		read,
		fetchConfirmedBalance,
		getBlockHeight,
		fetchWalletBoxes,
		fetchBoxes,
		fetchContractBoxes,
		fetchTx
	};
}
