// Small things every dApp does with numbers, text and storage.
import { writable } from 'svelte/store';

/** Digits that show a small number with two meaningful ones: 0.00123 → 4. */
function getDecimals(value) {
	value = Math.abs(value).toString();
	if (value.includes('e-')) return Number(value.slice(value.indexOf('e-') + 2));

	const fraction = value.split('.')[1] ?? '';
	const first = fraction.search(/[1-9]/);
	if (first < 0) return 2;
	const second = first + 1 < fraction.length && fraction[first + 1] !== '0' ? 1 : 0;
	return Math.max(2, first + 1 + second);
}

const UNITS = [
	[1e18, 'E'],
	[1e15, 'P'],
	[1e12, 'T'],
	[1e9, 'B'],
	[1e6, 'M'],
	[1, '']
];

/**
 * 1234.5 → "1,234.5", 1500000 → "1.5M", 0.00123 → "0.0012".
 * shortFrom: the smallest number written with a letter. digits: instead of the usual number of
 * digits below 10. whole: no digits after the point. trim: drop zeros at the end.
 */
export function formatNumber(num, { shortFrom = 1e6, digits, whole = false, trim = true } = {}) {
	if (num == undefined) return num;
	num = Number(num);
	const most = whole ? 0 : num > 10 ? 2 : digits ?? getDecimals(num);
	const format = (n) => n.toLocaleString('en-US', { maximumFractionDigits: most, minimumFractionDigits: Math.min(2, most) });

	const [size, letter] = UNITS.find(([size]) => num >= size && (size === 1 || size >= shortFrom)) ?? [];
	if (!size || !trim) return format(num);
	return format(num / size).replace(/\.0+$|(\.[0-9]*[1-9])0+$/, '$1') + letter;
}

/** 9hpu...TAQn */
export const truncateAddress = (address, start = 4, end = start) =>
	address ? `${address.slice(0, start)}...${address.slice(-end)}` : 'N/A';

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export const isMobileDevice = () =>
	/Mobi|Android|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);

/** The ids of the boxes that are in both lists. */
export function getCommonBoxIds(boxes, others) {
	const ids = new Set(others.map((box) => box.boxId));
	return [...new Set(boxes.map((box) => box.boxId))].filter((id) => ids.has(id));
}

/** For reduce: adds up the amounts of the same token. */
export function sumTokens(sum, token) {
	const same = sum.find((t) => t.tokenId == token.tokenId);
	if (!same) return [...sum, token];
	same.amount += token.amount;
	return sum;
}

export const hexToBytes = (hex) => Uint8Array.from(hex.match(/.{1,2}/g) ?? [], (byte) => parseInt(byte, 16));

export const hexToUtf8 = (hex) => new TextDecoder().decode(hexToBytes(hex));

/** One character per byte, as token registers were read from the start. */
export const hex2a = (hex) => (hex == undefined ? undefined : String.fromCharCode(...hexToBytes(hex.toString())));

/** A store that keeps its value over a reload, where the browser has storage. */
export function persistentWritable(key, initialValue) {
	let value = initialValue;
	try {
		const kept = localStorage.getItem(key);
		if (kept) value = JSON.parse(kept);
	} catch {
		// No storage, or something else's value under this key: start with the default.
	}
	const store = writable(value);
	store.subscribe((now) => {
		try {
			localStorage.setItem(key, JSON.stringify(now));
		} catch {
			// It then lasts until the page closes.
		}
	});
	return store;
}

/** Keeps a value for some minutes. */
export function setLocalStorage(key, value, minutes) {
	localStorage.setItem(key, JSON.stringify({ value, expiry: Date.now() + minutes * 60 * 1000 }));
}

/** What setLocalStorage kept, or null once its time is over. */
export function getLocalStorage(key) {
	const kept = JSON.parse(localStorage.getItem(key) ?? 'null');
	if (!kept) return null;
	if (Date.now() <= kept.expiry) return kept.value;
	localStorage.removeItem(key);
	return null;
}

/**
 * Keeps an answer for one address from being shown for the next. Take current() before asking,
 * call bump() when the address changes.
 */
export function createAddressGuard(getAddress) {
	let generation = 0;
	const isCurrent = (address, gen) => gen === generation && address === getAddress();
	return {
		current: () => generation,
		bump: () => ++generation,
		isCurrent,
		/** Applies the answer only while the address is still the one it was asked for. */
		async guard(address, gen, promise, apply) {
			const result = await promise;
			if (isCurrent(address, gen)) apply(result);
			return result;
		}
	};
}
