import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { get, writable } from 'svelte/store';
import { cardanoAddress, createWallet, getChangeAddress, isConnected } from '../src/wallet.js';

// The examples of CIP-19 and an address of our own.
const CARDANO = [
	'addr1qx2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzer3n0d3vllmyqwsx5wktcd8cc3sq835lu7drv2xwl2wywfgse35a3x',
	'addr1q82946608zxkl8v2juvgptrkp64hktzs57m8rkffd42mpd3x27743ccqz5v5uvsqttwhm9el0wyqrl9nt3gchg69scgss5lul0',
	'addr1vx2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzers66hrl8',
	'stake1uyehkck0lajq8gr28t9uxnuvgcqrc6070x3k9r8048z8y5gh6ffgw',
	'addr_test1qz2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzer3n0d3vllmyqwsx5wktcd8cc3sq835lu7drv2xwl2wywfgs68faae'
];

/** The hex a wallet would give for an address. The six letters at the end are its checksum. */
function cardanoHex(address) {
	const words = [...address.slice(address.lastIndexOf('1') + 1, -6)].map((c) => 'qpzry9x8gf2tvdw0s3jn54khce6mua7l'.indexOf(c));
	const bits = words.map((w) => w.toString(2).padStart(5, '0')).join('');
	return bits.match(/.{8}/g).map((byte) => parseInt(byte, 2).toString(16).padStart(2, '0')).join('');
}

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
	app.onLeave = () => app.log.push(['leave', get(app.address)]);
	app.wallet = createWallet(() => app);
});
const state = () => [get(app.selected), get(app.address), get(app.addresses)];

test('connecting takes the first used address and remembers both', async () => {
	const { store } = browser();
	assert.equal(await app.wallet.connectWallet('nautilus'), true);
	assert.deepEqual(state(), ['nautilus', '9used1', ['9used1', '9used2']]);
	assert.deepEqual([...store], [['connected_address', '9used1'], ['connected_ergo_wallet', 'nautilus']]);
	assert.deepEqual(app.log, [['connected', '9used1', 'nautilus']]);
});

test('the wanted address is kept only when the wallet has it', async () => {
	browser();
	await app.wallet.connectWallet('nautilus', '9used2');
	assert.equal(get(app.address), '9used2');
	await app.wallet.connectWallet('nautilus', '9from-another-wallet');
	assert.equal(get(app.address), '9used1');
});

test('a brand-new wallet has only unused addresses', async () => {
	for (const used of [[], new Error('none')]) {
		browser({ used });
		await app.wallet.connectWallet('nautilus');
		assert.equal(get(app.address), '9new');
	}
});

test('a wallet that shares no address is not connected, and the user is told', async () => {
	browser({ used: [], unused: [] });
	assert.equal(await app.wallet.connectWallet('nautilus'), false);
	assert.deepEqual(state(), ['', '', []]);
	assert.match(app.toasts[0][0], /No address found/);
});

test('without the extension the user is told instead of an error in the console', async () => {
	browser({ installed: false });
	assert.equal(await app.wallet.connectWallet('nautilus'), false);
	assert.deepEqual(app.toasts, [['nautilus not detected.', 4000, 'warning']]);
	assert.deepEqual(state(), ['', '', []]);
});

test('a refusal in the wallet leaves everything as it was', async () => {
	for (const allows of [false, new Error('refused')]) {
		const { store } = browser({ allows });
		assert.equal(await app.wallet.connectWallet('nautilus'), false);
		assert.deepEqual(state(), ['', '', []]);
		assert.equal(store.size, 0);
	}
	assert.deepEqual(app.log, []);
});

test('ErgoPay uses the address the phone gave', async () => {
	const { store } = browser({ installed: false });
	assert.equal(await app.wallet.connectWallet('ergopay'), false);
	assert.equal(await app.wallet.connectWallet('ergopay', '9phone'), true);
	assert.deepEqual(state(), ['ergopay', '9phone', ['9phone']]);
	assert.equal(store.get('connected_ergo_wallet'), 'ergopay');
	assert.deepEqual(app.log, [['connected', '9phone', 'ergopay']]);
});

test('a reload restores the wallet and address, and says when it is done', async () => {
	browser({ saved: { connected_ergo_wallet: 'nautilus', connected_address: '9used2' } });
	await app.wallet.reconnectWallet();
	assert.deepEqual(state(), ['nautilus', '9used2', ['9used1', '9used2']]);
	assert.equal(get(app.ready), true);
});

test('a reload with ErgoPay needs no extension', async () => {
	browser({ installed: false, saved: { connected_ergo_wallet: 'ergopay', connected_address: '9phone' } });
	await app.wallet.reconnectWallet();
	assert.deepEqual(state(), ['ergopay', '9phone', ['9phone']]);
	assert.equal(get(app.ready), true);
});

test('a reload that fails is quiet and does not pretend to be connected', async () => {
	for (const how of [{ installed: false }, { allows: false }, { allows: new Error('locked') }]) {
		browser({ ...how, saved: { connected_ergo_wallet: 'nautilus', connected_address: '9used2' } });
		app.ready.set(false);
		await app.wallet.reconnectWallet();
		assert.deepEqual(state(), ['', '', []]);
		assert.equal(get(app.ready), true);
	}
	assert.deepEqual(app.toasts, []);
});

test('disconnecting clears the app first, then tells the wallet', async () => {
	const { store, calls } = browser();
	await app.wallet.connectWallet('nautilus');
	await app.wallet.disconnectWallet();
	assert.deepEqual(state(), ['', '', []]);
	assert.equal(store.size, 0);
	assert.deepEqual(app.log.at(-1), ['leave', '9used1']);
	assert.equal(calls.at(-1), 'disconnect');
});

test('changing the address clears the app first and is remembered', async () => {
	const { store } = browser();
	await app.wallet.connectWallet('nautilus');
	app.wallet.changeAddress('9used2');
	assert.deepEqual(state(), ['nautilus', '9used2', ['9used1', '9used2']]);
	assert.deepEqual(app.log.at(-1), ['leave', '9used1']);
	assert.equal(store.get('connected_address'), '9used2');
	app.wallet.changeAddress('9used2');
	assert.equal(app.log.length, 2);
});

test('another wallet instead of the connected one clears the app too', async () => {
	browser();
	await app.wallet.connectWallet('nautilus');
	await app.wallet.connectWallet('nautilus');
	assert.equal(app.log.filter(([what]) => what === 'leave').length, 0);
	await app.wallet.connectWallet('ergopay', '9phone');
	assert.deepEqual(app.log.slice(-2), [['leave', '9used1'], ['connected', '9phone', 'ergopay']]);
});

test('a dApp can keep the names it remembers the wallet by', async () => {
	const { store } = browser({ saved: { my_wallet: 'nautilus', my_address: '9used2' } });
	const { selected, address, addresses } = app;
	const wallet = createWallet(() => ({ selected, address, addresses }), { walletKey: 'my_wallet', addressKey: 'my_address' });
	await wallet.reconnectWallet();
	assert.deepEqual(state(), ['nautilus', '9used2', ['9used1', '9used2']]);
	wallet.changeAddress('9used1');
	assert.equal(store.get('my_address'), '9used1');
	await wallet.disconnectWallet();
	assert.equal(store.size, 0);
});

test('a Cardano wallet gives its addresses the way people know them', async () => {
	const { store, calls } = browser();
	const [first, second] = CARDANO.map(cardanoHex);
	globalThis.cardano = {
		eternl: { enable: async () => ({ getUsedAddresses: async () => [first, second], getUnusedAddresses: async () => [] }) },
		lace: { enable: async () => ({ getUsedAddresses: async () => [], getUnusedAddresses: async () => [second] }) },
		nami: { enable: async () => { throw { code: -3 }; } }
	};
	assert.equal(await app.wallet.connectWallet('eternl'), true);
	assert.deepEqual(state(), ['eternl', CARDANO[0], CARDANO.slice(0, 2)]);
	assert.equal(store.get('connected_ergo_wallet'), 'eternl');
	await app.wallet.disconnectWallet();
	assert.deepEqual(calls, [], 'the Ergo wallet has nothing to do with it');
	assert.equal(await app.wallet.connectWallet('lace'), true);
	assert.equal(get(app.address), CARDANO[1]);
	assert.equal(await app.wallet.connectWallet('nami'), false);
	assert.equal(await app.wallet.connectWallet('vespr'), false);
	assert.deepEqual(app.toasts, [['vespr not detected.', 4000, 'warning']]);
	delete globalThis.cardano;
});

test('Cardano addresses: mainnet, testnet, stake and enterprise', () => {
	for (const address of CARDANO) assert.equal(cardanoAddress(cardanoHex(address)), address);
});

test('disconnecting works without the extension, and for ErgoPay', async () => {
	browser({ installed: false });
	app.selected.set('nautilus');
	app.address.set('9a');
	await app.wallet.disconnectWallet();
	assert.deepEqual(state(), ['', '', []]);
	app.selected.set('ergopay');
	app.address.set('9a');
	assert.equal(await app.wallet.disconnectWallet(), true);
	assert.deepEqual(state(), ['', '', []]);
});

test('no storage (a private window) does not stop a connection', async () => {
	browser();
	globalThis.localStorage = {
		getItem() { throw new Error('denied'); },
		setItem() { throw new Error('denied'); },
		removeItem() { throw new Error('denied'); }
	};
	assert.equal(await app.wallet.connectWallet('nautilus'), true);
	await app.wallet.disconnectWallet();
	await app.wallet.reconnectWallet();
	assert.equal(get(app.ready), true);
});

test('what is optional can be left out', async () => {
	browser();
	const { selected, address, addresses } = app;
	const wallet = createWallet(() => ({ selected, address, addresses }));
	assert.equal(await wallet.connectWallet('nautilus'), true);
	wallet.changeAddress('9used2');
	await wallet.disconnectWallet();
	await wallet.reconnectWallet();
});

test('isConnected and getChangeAddress', async () => {
	browser();
	assert.ok(!isConnected(''));
	assert.ok(isConnected('ergopay'));
	assert.ok(isConnected('nautilus'));
	assert.equal(await getChangeAddress('ergopay', '9phone'), '9phone');
	assert.equal(await getChangeAddress('', '9phone'), '');
	await app.wallet.connectWallet('nautilus');
	assert.equal(await getChangeAddress('nautilus', '9used1'), '9change');
	browser({ installed: false });
	assert.ok(!isConnected('nautilus'));
	assert.equal(await getChangeAddress('nautilus', '9used1'), '');
});
