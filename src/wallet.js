// Connecting, restoring and disconnecting an Ergo wallet: Nautilus and other extensions through
// the EIP-12 connector, or a phone through ErgoPay.
import { get } from 'svelte/store';

export const KEY_WALLET = 'connected_ergo_wallet';
export const KEY_ADDRESS = 'connected_address';

const connector = (walletName) => globalThis.window?.ergoConnector?.[walletName];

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

/** Whether this wallet can sign now. */
export function isConnected(walletName) {
	return Boolean(walletName === 'ergopay' || (walletName && connector(walletName)?.isConnected));
}

/** Where a wallet wants its change, or '' when it is not connected. */
export async function changeAddress(walletName, address) {
	if (walletName === 'ergopay') return address;
	return isConnected(walletName) ? await window.ergo.get_change_address() : '';
}

async function sharedAddresses() {
	let addresses = [];
	try {
		addresses = await window.ergo.get_used_addresses();
	} catch {
		// Some wallets refuse this one while they are new.
	}
	return addresses.length ? addresses : await window.ergo.get_unused_addresses();
}

/**
 * app() returns what belongs to the dApp, read at the moment it is needed:
 * - selected, address, addresses: its stores; ready (optional): set once a reload is handled
 * - toast(text, ms, type), onConnected(address, walletName), onDisconnect(): optional
 */
export function createErgoWallet(app) {
	async function connect(walletName, wanted, quiet) {
		const { selected, address, addresses, toast, onConnected } = app();
		const tell = (text) => !quiet && toast?.(text, 4000, 'warning');
		let shared;

		if (walletName === 'ergopay') {
			shared = [get(address)];
			if (!shared[0]) return false;
		} else {
			if (!connector(walletName)) {
				tell(`${walletName} not detected.`);
				return false;
			}
			let allowed = Boolean(window.ergo);
			try {
				allowed ||= await connector(walletName).connect();
			} catch {
				allowed = false;
			}
			if (!allowed) return false;

			shared = await sharedAddresses();
			if (!shared.length) {
				tell('No Ergo address found in wallet.');
				return false;
			}
		}

		// An address saved from another wallet can't sign with this one.
		const own = shared.includes(wanted) ? wanted : shared[0];
		addresses.set(shared);
		address.set(own);
		storage.write(KEY_ADDRESS, own);
		selected.set(walletName);
		storage.write(KEY_WALLET, walletName);
		onConnected?.(own, walletName);
		return true;
	}

	/** true when connected. For ErgoPay, put the phone's address in the address store first. */
	const connectErgoWallet = (walletName, wanted = null) => connect(walletName, wanted, false);

	/** After a reload: the wallet and address of last time, or none. */
	async function reconnectErgoWallet() {
		const { address, ready } = app();
		const walletName = storage.read(KEY_WALLET);
		const saved = storage.read(KEY_ADDRESS);
		try {
			if (walletName === 'ergopay') address.set(saved ?? '');
			if (walletName) await connect(walletName, saved, true);
		} catch (error) {
			console.error('Wallet not restored:', error);
		}
		ready?.set(true);
	}

	async function disconnectErgoWallet() {
		const { selected, address, addresses, onDisconnect } = app();
		const walletName = get(selected);
		onDisconnect?.();
		selected.set('');
		address.set('');
		addresses.set([]);
		storage.write(KEY_WALLET, null);
		storage.write(KEY_ADDRESS, null);
		if (walletName !== 'ergopay') await connector(walletName)?.disconnect();
		return true;
	}

	return { connectErgoWallet, reconnectErgoWallet, disconnectErgoWallet };
}
