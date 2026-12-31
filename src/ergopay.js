// ErgoPay: the phone scans a link, signs, and our service tells us what came of it.
import { writable } from 'svelte/store';

const HOST = 'api.ergexplorer.com/ergopay';
const API = `https://${HOST}`;

/** Ids are 30 digits: text all the way, a number would lose some of them. */
const isId = (id) => typeof id === 'string' && /^\d+$/.test(id);

const json = (text) => {
	try {
		return JSON.parse(text);
	} catch {
		return null;
	}
};

/**
 * One ErgoPay window. Subscribe for { loading, link }; onAddress, onTx and onError tell how the
 * request ended. While the phone is signing, a failed question is simply asked again.
 */
export function createErgoPay({
	onAddress,
	onTx,
	onError,
	fetchImpl = (...args) => fetch(...args),
	everyMs = 1000
} = {}) {
	const { subscribe, set } = writable({ loading: true, link: '' });
	let run = 0;

	async function ask(path, init = { cache: 'no-store' }) {
		const response = await fetchImpl(`${API}/${path}`, init);
		if (!response.ok) throw new Error(`HTTP ${response.status}`);
		return (await response.text()).trim();
	}

	/** Shows the link, then asks until answer() gives something or the window closes. */
	async function wait(mine, link, answer, done) {
		set({ loading: false, link });
		while (mine === run) {
			let found;
			try {
				found = await answer();
			} catch {
				// Asked again below.
			}
			if (mine !== run) return;
			if (found) {
				run++;
				return done?.(found);
			}
			await new Promise((resolve) => setTimeout(resolve, everyMs));
		}
	}

	function start() {
		set({ loading: true, link: '' });
		return ++run;
	}

	function fail(mine, message) {
		if (mine !== run) return;
		run++;
		onError?.(message);
	}

	/** Connects a phone: ends with its address. */
	async function signIn() {
		const mine = start();
		const id = await ask('createAuth').then((text) => json(text)?.id, () => null);
		if (!isId(id)) return fail(mine, "ErgoPay isn't answering. Try again.");
		await wait(
			mine,
			`ergopay://${HOST}/auth?id=${id}&address=#P2PK_ADDRESS#`,
			async () => {
				const session = json(await ask(`auth?id=${id}`));
				return session?.success && session.address;
			},
			onAddress
		);
	}

	/**
	 * Has the phone sign a transaction: ends with its id. signers names, per input, who signs it
	 * (null for nobody), for a transaction the service can't work out itself.
	 */
	async function pay({ sender, unsignedTx, signers }) {
		const mine = start();
		// No content type: with one the browser asks for permission first.
		const body = JSON.stringify({ sender, json: unsignedTx, ...(signers && { signers }) });
		const answer = await ask('unsigned', { method: 'POST', body }).catch(() => '');
		const id = json(answer);
		if (!isId(id)) {
			const reason = /^Error: ([\w .,']{1,120})$/.exec(answer)?.[1];
			return fail(mine, reason ?? "ErgoPay couldn't take this transaction.");
		}
		await wait(
			mine,
			`ergopay://${HOST}/get?id=${id}`,
			async () => /^[0-9a-f]{64}$/.exec(await ask(`getTxId?id=${id}`))?.[0],
			onTx
		);
	}

	/** The window closed: nothing more is asked or told. */
	const stop = () => void run++;

	return { subscribe, signIn, pay, stop };
}

/** Draws the code to scan with the page's QRCode library. False without it: the link still works. */
export function drawQrCode(element, text, size = 290) {
	const QRCode = globalThis.QRCode;
	if (!element) return false;
	element.replaceChildren();
	if (!QRCode) return false;
	new QRCode(element, {
		text,
		width: size,
		height: size,
		colorDark: '#000000',
		colorLight: '#ffffff',
		correctLevel: QRCode.CorrectLevel.L
	});
	return true;
}
