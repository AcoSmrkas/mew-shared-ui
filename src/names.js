// Mew Names (names.mewfinance.com): alice.erg instead of 9f… in lists and address fields.
import { AddressType, ErgoAddress, Network } from '@fleet-sdk/core';
import { readable, writable } from 'svelte/store';

const API = 'https://names.mewfinance.com/api/v1';
const CACHE_KEY = 'mewNamesByAddress';
const CACHE_MS = 5 * 60 * 1000;
const PAGE_SIZE = 500;
const TIMEOUT_MS = 10_000;
const TYPING_MS = 300;
const LONGEST_SHOWN = 24;

/**
 * The names each address holds, its main one first.
 * @typedef {Map<string, string[]>} NamesByAddress
 *
 * What an address field holds. Only `ready` may be used.
 * @typedef {{ state: 'empty' }
 *   | { state: 'looking', name: string }
 *   | { state: 'ready', address: string, name: string | null }
 *   | { state: 'error', message: string }} Recipient
 */

/** Lowercase, and without the invisible variation selectors keyboards add to emoji. */
const normalize = (text) => text.trim().toLowerCase().replace(/[\uFE0E\uFE0F]/g, '');

/** Only what a name can hold, so it is safe in a toast, which renders HTML. */
export const isName = (text) => /^[a-z0-9\-\u{1F000}-\u{1FFFF}]+\.ergo?$/u.test(normalize(text));

/**
 * Anyone can point a name at someone else's address, so only names the address also controls
 * count. Shortest first, then by the alphabet, as the API picks a main name.
 * @returns {NamesByAddress}
 */
export function groupNames(records) {
	const grouped = new Map();
	for (const { name, address, controller, status } of records) {
		if (status !== 'active' || address !== controller) continue;
		grouped.set(address, [...(grouped.get(address) ?? []), name]);
	}
	for (const names of grouped.values()) {
		names.sort((a, b) => a.length - b.length || (a < b ? -1 : 1));
	}
	return grouped;
}

const ask = (path) => fetch(`${API}/${path}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });

/**
 * Every name in use. The whole list is one small request.
 * @returns {Promise<NamesByAddress>}
 */
export async function loadNames() {
	const records = [];
	let total = 0;
	do {
		const response = await ask(`names?offset=${records.length}&limit=${PAGE_SIZE}`);
		if (!response.ok) throw new Error(`Mew Names answered ${response.status}`);
		const page = await response.json();
		if (!page.names.length) break;
		records.push(...page.names);
		total = page.total;
	} while (records.length < total);
	return groupNames(records);
}

function readCache() {
	try {
		const cached = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null');
		return cached && Date.now() - cached.at < CACHE_MS ? new Map(cached.names) : null;
	} catch {
		return null;
	}
}

function writeCache(names) {
	try {
		localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), names: [...names] }));
	} catch {
		// Private mode or full storage: the next page asks again.
	}
}

/**
 * Names by address for labels. Empty until loaded, and when the service can't be reached.
 * @type {import('svelte/store').Readable<NamesByAddress>}
 */
export const mewNames = readable(new Map(), (set) => {
	if (typeof window === 'undefined') return;
	const cached = readCache();
	if (cached) {
		set(cached);
		return;
	}
	loadNames()
		.then((names) => {
			writeCache(names);
			set(names);
		})
		.catch((error) => console.warn('No Mew Names:', error));
});

function shortName(name) {
	const characters = [...name];
	if (characters.length <= LONGEST_SHOWN) return name;
	return `${characters.slice(0, 16).join('')}…${name.slice(name.lastIndexOf('.'))}`;
}

/** The main name of an address, if it has one. */
export function mainName(names, address) {
	const name = address ? names.get(address)?.[0] : undefined;
	return name && shortName(name);
}

/** "aco.erg (9hpu)", or the fallback for an address without a name. */
export function nameLabel(names, address, fallback) {
	const name = mainName(names, address);
	return name ? `${name} (${address.slice(0, 4)})` : fallback;
}

/** Why this can't receive anything as a wallet address, or null if it can. */
export function walletAddressProblem(text) {
	const address = text.trim();
	if (!address) return 'Enter an address or a name.';
	try {
		if (!ErgoAddress.validate(address)) return "That isn't a valid Ergo address or name.";
		const decoded = ErgoAddress.fromBase58(address);
		if (decoded.network !== Network.Mainnet) return "That's a testnet address.";
		if (decoded.type !== AddressType.P2PK) return 'Use a wallet address (starts with 9).';
	} catch {
		return "That isn't a valid Ergo address or name.";
	}
	return null;
}

const PROBLEMS = {
	not_registered: "isn't registered.",
	expired: 'has expired.',
	invalid: "can't be used.",
	invalid_name: "isn't a valid name."
};

/** The address a name points to right now. Throws an Error with a message fit to show. */
export async function resolveName(text) {
	const name = normalize(text);
	let status = 0;
	let body = {};
	try {
		const response = await ask(`resolve?name=${encodeURIComponent(name)}`);
		status = response.status;
		body = await response.json();
	} catch {
		status = 0;
	}
	const problem = status === 400 || status === 404 ? PROBLEMS[body.status ?? ''] : undefined;
	if (problem) throw new Error(`${name} ${problem}`);
	if (status !== 200) throw new Error(`Couldn't check ${name}. Try again.`);
	if (walletAddressProblem(body.address ?? '')) throw new Error(`${name} ${PROBLEMS.invalid}`);
	return body.address;
}

/**
 * The state of an address field that takes names too: a store of Recipient. `set` its text on
 * every change: it stops being `ready` at once, so an old address can't stand in for new text.
 */
export function recipientLookup(check = walletAddressProblem) {
	const { subscribe, set: show } = writable({ state: 'empty' });
	let run = 0;
	let timer;

	function set(input) {
		const text = input.trim();
		const mine = ++run;
		clearTimeout(timer);

		if (!text) return show({ state: 'empty' });
		if (!isName(text)) {
			const message = check(text);
			return show(message ? { state: 'error', message } : { state: 'ready', address: text, name: null });
		}

		const name = normalize(text);
		show({ state: 'looking', name });
		timer = setTimeout(async () => {
			let found;
			try {
				const address = await resolveName(name);
				const message = check(address);
				found = message ? { state: 'error', message } : { state: 'ready', address, name };
			} catch (error) {
				found = { state: 'error', message: error.message };
			}
			if (mine === run) show(found);
		}, TYPING_MS);
	}

	return { subscribe, set };
}

/** The address to sign for. A name is asked for again: it can move or expire while a form is open. */
export async function recipientToSign(shown) {
	if (shown.state === 'error') throw new Error(shown.message);
	if (shown.state !== 'ready') throw new Error('Enter an address or a name.');
	if (shown.name && (await resolveName(shown.name)) !== shown.address) {
		throw new Error(`${shown.name} now points to another address. Check it and try again.`);
	}
	return shown.address;
}
