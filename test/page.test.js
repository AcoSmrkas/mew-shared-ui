// What touches the page: toasts and token pictures.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { showToast } from '../src/toast.js';
import { createTokenIcons, ipfsUrl, nftUrl, placeholderImage, setPlaceholderImage } from '../src/tokenImages.js';

const text = (s) => Buffer.from(s).toString('hex');

let shown;
beforeEach(() => {
	shown = [];
	const classes = new Set(['bg-success']);
	const element = { classList: { add: (...c) => c.forEach((x) => classes.add(x)), remove: (...c) => c.forEach((x) => classes.delete(x)) }, classes };
	const body = { classList: { remove() {} }, innerHTML: '' };
	globalThis.document = { getElementById: (id) => ({ customToast: element, customToastBody: body })[id] };
	globalThis.bootstrap = {
		Toast: class {
			constructor(el) { assert.equal(el, element); }
			show() { shown.push(['show', body.innerHTML]); }
			hide() { shown.push(['hide']); }
		}
	};
	globalThis.element = element;
});

test('a toast shows its text and icon, and goes after its time', async () => {
	showToast('Copied <b>it</b>', 5, 'success');
	assert.match(shown[0][1], /<svg[^]*#4CAF50[^]*<span>Copied <b>it<\/b><\/span>/);
	assert.deepEqual([...element.classes], ['bg-dark', 'text-white']);
	await new Promise((r) => setTimeout(r, 15));
	assert.deepEqual(shown[1], ['hide']);
});

test('a toast without a time stays until clicked', async () => {
	showToast('Signing', 0);
	await new Promise((r) => setTimeout(r, 5));
	assert.equal(shown.length, 1);
	assert.doesNotMatch(shown[0][1], /svg/);
	element.onclick();
	assert.deepEqual(shown[1], ['hide']);
	showToast('Next', 1000);
	assert.equal(element.onclick, null);
});

test('error and danger look the same, and a page without a toast is fine', () => {
	showToast('a', 1000, 'error');
	showToast('a', 1000, 'danger');
	assert.equal(shown[0][1], shown[1][1]);
	globalThis.bootstrap = undefined;
	showToast('a', 1000);
	globalThis.document = { getElementById: () => null };
	showToast('a', 1000);
	assert.equal(shown.length, 2);
});

test('placeholders are absolute: pages like /offer/1 need them too', () => {
	assert.equal(placeholderImage({}), '/default/token.png');
	assert.equal(placeholderImage(undefined), '/default/token.png');
	assert.equal(placeholderImage({ isImage: true }), '/default/nft-image.png');
	assert.equal(placeholderImage({ isAudio: true }), '/default/nft-audio.png');
	assert.equal(placeholderImage({ isVideo: true }), '/default/nft-video.png');
});

test('a placeholder that fails too is not tried forever', () => {
	let sets = 0;
	const img = { src_: 'https://x/broken.png', getAttribute: () => img.src_, set src(v) { sets++; img.src_ = v; }, get src() { return img.src_; } };
	setPlaceholderImage({ target: img }, { isImage: true });
	assert.equal(img.src_, '/default/nft-image.png');
	setPlaceholderImage({ target: img }, { isImage: true });
	assert.equal(sets, 1);
});

test('IPFS links go through a gateway that shows pictures, in whatever form they were minted', () => {
	const cid = 'QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG';
	const url = `https://ipfs.filebase.io/ipfs/${cid}`;
	for (const link of [
		`ipfs://${cid}`, `ipfs://ipfs/${cid}`, cid, ` ipfs://${cid} `, `http://ipfs.io/ipfs/${cid}`,
		`https://ipfs.infura.io/ipfs/${cid}`, `https://nftstorage.link/ipfs/${cid}`, url
	]) {
		assert.equal(ipfsUrl(link), url, link);
	}
	const v1 = 'bafkreienevupbsdnactxxryrivjmu7ogtj67ksqjhc6ge7nrpc6v4mgsku';
	assert.equal(ipfsUrl(`${v1}/a b.png`), `https://ipfs.filebase.io/ipfs/${v1}/a b.png`);
	assert.equal(ipfsUrl(`ipfs://${cid}`, 'https://other/'), `https://other/${cid}`);
	assert.equal(nftUrl(text(`ipfs://${cid}/1.png`)), `${url}/1.png`);
	assert.equal(nftUrl(undefined), '');
});

test('other picture links stay as they are, and what is not one gives nothing', () => {
	const lighthouse = 'https://gateway.lighthouse.storage/ipfs/bafybeigzxnn6lyhxhha2juouwfxgwyqjt32qdwo5wb5zwoaox';
	for (const link of [lighthouse, 'https://example.org/a.png', 'http://arweave.net/abc', 'data:image/png;base64,AA']) {
		assert.equal(ipfsUrl(link), link);
	}
	for (const link of ['', 'a picture', 'javascript:alert(1)', 'data:text/html,x']) assert.equal(ipfsUrl(link), '', link);
});

test('token icons are asked for once, and again after a failure', async () => {
	const answers = [new TypeError('offline'), { items: [{ id: 'a', iconurl: 'https://i/a.svg' }, { id: 'b', iconurl: '' }] }];
	let asked = 0;
	const icons = createTokenIcons(async () => {
		const answer = answers[asked++];
		if (answer instanceof Error) throw answer;
		return { ok: true, json: async () => answer };
	});
	const error = console.error;
	console.error = () => {};
	await icons.loadTokenIcons();
	console.error = error;
	assert.equal(icons.tokenIcons.size, 0);
	await Promise.all([icons.loadTokenIcons(), icons.loadTokenIcons()]);
	await icons.loadTokenIcons();
	assert.equal(asked, 2);
	assert.deepEqual([...icons.tokenIcons], [['a', 'https://i/a.svg']]);
});
