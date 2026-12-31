// Connecting, restoring and disconnecting a wallet: Nautilus through the EIP-12 connector, a phone
// through ErgoPay, and Cardano wallets through CIP-30.
import { get } from 'svelte/store';
import { hexToBytes } from './helpers.js';

export const KEY_WALLET = 'connected_ergo_wallet';
export const KEY_ADDRESS = 'connected_address';

export const isErgoWallet = (walletName) => ['nautilus', 'ergopay'].includes(walletName);
export const isCardanoWallet = (walletName) => ['eternl', 'lace', 'nami', 'vespr'].includes(walletName);

/** The browser extension of this wallet, if there is one. */
export const walletExtension = (walletName) =>
	globalThis.window?.[isCardanoWallet(walletName) ? 'cardano' : 'ergoConnector']?.[walletName];

// Storage can be missing or refused (a private window): the wallet then works until a reload.
const storage = {
	read(key) {
		try {
			return localStorage.getItem(key);
		} catch {
			return null;
		}
	},
	write(key, value) {
		try {
			if (value) localStorage.setItem(key, value);
			else localStorage.removeItem(key);
		} catch {
			// Nothing to remember it in.
		}
	}
};

/** Whether the wallet the user chose is there to sign. */
export const isConnected = (walletName) =>
	walletName === 'ergopay' || Boolean(walletName && walletExtension(walletName));

/** Where an Ergo wallet wants its change, or '' when it is not connected. */
export async function getChangeAddress(walletName, address) {
	if (walletName === 'ergopay') return address;
	return isConnected(walletName) ? await window.ergo.get_change_address() : '';
}

const ALPHABET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';

function checksum(values) {
	const GENERATOR = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
	let sum = 1;
	for (const value of values) {
		const top = sum >>> 25;
		sum = ((sum & 0x1ffffff) << 5) ^ value;
		GENERATOR.forEach((g, i) => (top >>> i) & 1 && (sum ^= g));
	}
	return (sum ^ 1) >>> 0;
}

/** A Cardano address as people know it (addr1…), from the hex a wallet gives. */
export function cardanoAddress(hex) {
	const bytes = hexToBytes(hex);
	const prefix = (bytes[0] >> 4 >= 14 ? 'stake' : 'addr') + ((bytes[0] & 15) === 1 ? '' : '_test');
	const words = [];
	let bits = 0;
	let rest = 0;
	for (const byte of bytes) {
		rest = ((rest << 8) | byte) & 0xfff;
		for (bits += 8; bits >= 5; bits -= 5) words.push((rest >> (bits - 5)) & 31);
	}
	if (bits) words.push((rest << (5 - bits)) & 31);
	const codes = [...prefix].map((letter) => letter.charCodeAt(0));
	const sum = checksum([...codes.map((c) => c >> 5), 0, ...codes.map((c) => c & 31), ...words, 0, 0, 0, 0, 0, 0]);
	for (let i = 5; i >= 0; i--) words.push((sum >>> (5 * i)) & 31);
	return `${prefix}1${words.map((word) => ALPHABET[word]).join('')}`;
}

/** The addresses an extension shares, or null when the user refuses. */
async function sharedAddresses(walletName) {
	const extension = walletExtension(walletName);
	if (isCardanoWallet(walletName)) {
		const api = await extension.enable().catch(() => null);
		if (!api) return null;
		const used = await api.getUsedAddresses();
		return (used.length ? used : await api.getUnusedAddresses()).map(cardanoAddress);
	}
	if (!window.ergo && !(await extension.connect().catch(() => false))) return null;
	let used = [];
	try {
		used = await window.ergo.get_used_addresses();
	} catch {
		// Some wallets refuse this one while they are new.
	}
	return used.length ? used : await window.ergo.get_unused_addresses();
}

/**
 * app() returns what belongs to the dApp, read at the moment it is needed:
 * - selected, address, addresses: its stores; ready (optional): set once a reload is handled
 * - toast(text, ms, type): optional
 * - onConnected(address, walletName): optional
 * - onLeave(): optional, called before the address changes or goes. Clear what belongs to it here,
 *   so the next address never shows the last one's data.
 * keys: where the browser remembers the wallet and the address.
 */
export function createWallet(app, { walletKey = KEY_WALLET, addressKey = KEY_ADDRESS } = {}) {
	async function connect(walletName, wanted, quiet) {
		const { selected, address, addresses, toast, onConnected, onLeave } = app();
		const tell = (text) => !quiet && toast?.(text, 4000, 'warning');

		let shared = wanted ? [wanted] : null;
		if (walletName !== 'ergopay') {
			if (!walletExtension(walletName)) {
				tell(`${walletName} not detected.`);
				return false;
			}
			shared = await sharedAddresses(walletName);
		}
		if (!shared) return false;
		if (!shared.length) {
			tell('No address found in the wallet.');
			return false;
		}

		// An address saved from another wallet can't sign with this one.
		const own = shared.includes(wanted) ? wanted : shared[0];
		if (get(address) && get(address) !== own) onLeave?.();
		addresses.set(shared);
		address.set(own);
		storage.write(addressKey, own);
		selected.set(walletName);
		storage.write(walletKey, walletName);
		onConnected?.(own, walletName);
		return true;
	}

	return {
		app,

		/** true when connected. wanted: the address to use; for ErgoPay the one the phone gave. */
		connectWallet: (walletName, wanted = null) => connect(walletName, wanted, false),

		/** After a reload: the wallet and address of last time, or none. */
		async reconnectWallet() {
			const walletName = storage.read(walletKey);
			try {
				if (walletName) await connect(walletName, storage.read(addressKey), true);
			} catch (error) {
				console.error('Wallet not restored:', error);
			}
			app().ready?.set(true);
		},

		/** Another address of the same wallet. */
		changeAddress(next) {
			const { address, onLeave } = app();
			if (next === get(address)) return;
			onLeave?.();
			address.set(next);
			storage.write(addressKey, next);
		},

		async disconnectWallet() {
			const { selected, address, addresses, onLeave } = app();
			const walletName = get(selected);
			onLeave?.();
			selected.set('');
			address.set('');
			addresses.set([]);
			storage.write(walletKey, null);
			storage.write(addressKey, null);
			if (isErgoWallet(walletName)) await walletExtension(walletName)?.disconnect();
			return true;
		}
	};
}
