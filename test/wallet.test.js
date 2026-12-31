import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { get, writable } from 'svelte/store';
import { changeAddress, createErgoWallet, isConnected } from '../src/wallet.js';

/** A browser with an Ergo wallet extension that shares these addresses. */
function browser({ used = ['9used1', '9used2'], unused = ['9new'], allows = true, installed = true, saved = {} } = {}) {
	const store = new Map(Object.entries(saved));
	globalThis.localStorage = {
		getItem: (k) => store.get(k) ?? null,
		setItem: (k, v) => store.set(k, String(v)),
		removeItem: (k) => store.delete(k)
	};
	const calls = [];
	const api = {
		get_used_addresses: async () => {
			if (used instanceof Error) throw used;
			return used;
		},
		get_unused_addresses: async () => unused,
		get_change_address: async () => '9change'
	};
	globalThis.window = globalThis;
	delete globalThis.ergo;
	delete globalThis.ergoConnector;
	if (installed) {
		globalThis.ergoConnector = {
			nautilus: {
				connect: async () => {
					calls.push('connect');
					if (allows instanceof Error) throw allows;
					if (allows) globalThis.ergo = api;
					return allows;
				},
				disconnect: async () => {
					calls.push('disconnect');
					delete globalThis.ergo;
				},
				isConnected: async () => Boolean(globalThis.ergo)
			}
		};
	}
	return { store, calls };
}

let app;
beforeEach(() => {
	app = { selected: writable(''), address: writable(''), addresses: writable([]), ready: writable(false), toasts: [], log: [] };
	app.toast = (...args) => app.toasts.push(args);
	app.onConnected = (address, wallet) => app.log.push(['connected', address, wallet]);
	app.onDisconnect = () => app.log.push(['disconnect', get(app.address)]);
	app.wallet = createErgoWallet(() => app);
});
const state = () => [get(app.selected), get(app.address), get(app.addresses)];

test('connecting takes the first used address and remembers both', async () => {
	const { store } = browser();
	assert.equal(await app.wallet.connectErgoWallet('nautilus'), true);
	assert.deepEqual(state(), ['nautilus', '9used1', ['9used1', '9used2']]);
	assert.deepEqual([...store], [['connected_address', '9used1'], ['connected_ergo_wallet', 'nautilus']]);
	assert.deepEqual(app.log, [['connected', '9used1', 'nautilus']]);
});

test('the wanted address is kept only when the wallet has it', async () => {
	browser();
	await app.wallet.connectErgoWallet('nautilus', '9used2');
	assert.equal(get(app.address), '9used2');
	await app.wallet.connectErgoWallet('nautilus', '9from-another-wallet');
	assert.equal(get(app.address), '9used1');
});

test('a brand-new wallet has only unused addresses', async () => {
	for (const used of [[], new Error('none')]) {
		browser({ used });
		await app.wallet.connectErgoWallet('nautilus');
		assert.equal(get(app.address), '9new');
	}
});

test('a wallet that shares no address is not connected, and the user is told', async () => {
	browser({ used: [], unused: [] });
	assert.equal(await app.wallet.connectErgoWallet('nautilus'), false);
	assert.deepEqual(state(), ['', '', []]);
	assert.match(app.toasts[0][0], /No Ergo address/);
});

test('without the extension the user is told instead of an error in the console', async () => {
	browser({ installed: false });
	assert.equal(await app.wallet.connectErgoWallet('nautilus'), false);
	assert.deepEqual(app.toasts, [['nautilus not detected.', 4000, 'warning']]);
	assert.deepEqual(state(), ['', '', []]);
});

test('a refusal in the wallet leaves everything as it was', async () => {
	for (const allows of [false, new Error('refused')]) {
		const { store } = browser({ allows });
		assert.equal(await app.wallet.connectErgoWallet('nautilus'), false);
		assert.deepEqual(state(), ['', '', []]);
		assert.equal(store.size, 0);
	}
	assert.deepEqual(app.log, []);
});

test('ErgoPay uses the address the phone gave', async () => {
	const { store } = browser({ installed: false });
	assert.equal(await app.wallet.connectErgoWallet('ergopay'), false);
	app.address.set('9phone');
	assert.equal(await app.wallet.connectErgoWallet('ergopay'), true);
	assert.deepEqual(state(), ['ergopay', '9phone', ['9phone']]);
	assert.equal(store.get('connected_ergo_wallet'), 'ergopay');
	assert.deepEqual(app.log, [['connected', '9phone', 'ergopay']]);
});

test('a reload restores the wallet and address, and says when it is done', async () => {
	browser({ saved: { connected_ergo_wallet: 'nautilus', connected_address: '9used2' } });
	await app.wallet.reconnectErgoWallet();
	assert.deepEqual(state(), ['nautilus', '9used2', ['9used1', '9used2']]);
	assert.equal(get(app.ready), true);
});

test('a reload with ErgoPay needs no extension', async () => {
	browser({ installed: false, saved: { connected_ergo_wallet: 'ergopay', connected_address: '9phone' } });
	await app.wallet.reconnectErgoWallet();
	assert.deepEqual(state(), ['ergopay', '9phone', ['9phone']]);
	assert.equal(get(app.ready), true);
});

test('a reload that fails is quiet and does not pretend to be connected', async () => {
	for (const how of [{ installed: false }, { allows: false }, { allows: new Error('locked') }]) {
		browser({ ...how, saved: { connected_ergo_wallet: 'nautilus', connected_address: '9used2' } });
		app.ready.set(false);
		await app.wallet.reconnectErgoWallet();
		assert.deepEqual(state(), ['', '', []]);
		assert.equal(get(app.ready), true);
	}
	assert.deepEqual(app.toasts, []);
});

test('disconnecting clears the app first, then tells the wallet', async () => {
	const { store, calls } = browser();
	await app.wallet.connectErgoWallet('nautilus');
	await app.wallet.disconnectErgoWallet();
	assert.deepEqual(state(), ['', '', []]);
	assert.equal(store.size, 0);
	assert.deepEqual(app.log.at(-1), ['disconnect', '9used1']);
	assert.equal(calls.at(-1), 'disconnect');
});

test('disconnecting works without the extension, and for ErgoPay', async () => {
	browser({ installed: false });
	app.selected.set('nautilus');
	app.address.set('9a');
	await app.wallet.disconnectErgoWallet();
	assert.deepEqual(state(), ['', '', []]);
	app.selected.set('ergopay');
	app.address.set('9a');
	assert.equal(await app.wallet.disconnectErgoWallet(), true);
	assert.deepEqual(state(), ['', '', []]);
});

test('no storage (a private window) does not stop a connection', async () => {
	browser();
	globalThis.localStorage = {
		getItem() { throw new Error('denied'); },
		setItem() { throw new Error('denied'); },
		removeItem() { throw new Error('denied'); }
	};
	assert.equal(await app.wallet.connectErgoWallet('nautilus'), true);
	await app.wallet.disconnectErgoWallet();
	await app.wallet.reconnectErgoWallet();
	assert.equal(get(app.ready), true);
});

test('what is optional can be left out', async () => {
	browser();
	const { selected, address, addresses } = app;
	const wallet = createErgoWallet(() => ({ selected, address, addresses }));
	assert.equal(await wallet.connectErgoWallet('nautilus'), true);
	await wallet.disconnectErgoWallet();
	await wallet.reconnectErgoWallet();
});

test('isConnected and changeAddress', async () => {
	browser();
	assert.ok(!isConnected(''));
	assert.ok(isConnected('ergopay'));
	assert.ok(isConnected('nautilus'));
	assert.equal(await changeAddress('ergopay', '9phone'), '9phone');
	assert.equal(await changeAddress('', '9phone'), '');
	await app.wallet.connectErgoWallet('nautilus');
	assert.equal(await changeAddress('nautilus', '9used1'), '9change');
	browser({ installed: false });
	assert.ok(!isConnected('nautilus'));
	assert.equal(await changeAddress('nautilus', '9used1'), '');
});
