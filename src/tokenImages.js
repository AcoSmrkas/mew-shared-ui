// Pictures of tokens and NFTs.
import { hex2a } from './helpers.js';

// These ask for a human first, which a picture can't answer, or are gone.
const CLOSED = /^https?:\/\/(ipfs\.io|dweb\.link|nftstorage\.link|w3s\.link|ipfs\.infura\.io|cloudflare-ipfs\.com)\/ipfs\//;
const CID = /^(Qm[1-9A-Za-z]{44}|b[a-z2-7]{50,})/;

/**
 * The link a browser can show for a picture on IPFS. Other web links stay as they are, also those
 * to gateway.lighthouse.storage: what our own tools upload is only there. '' for anything else.
 */
export function ipfsUrl(link, gateway = 'https://ipfs.filebase.io/ipfs/') {
	link = link.trim();
	const path = link.replace(/^ipfs:\/\/(ipfs\/)?/, '').replace(CLOSED, '');
	if (path !== link || CID.test(path)) return gateway + path;
	return /^(https?:\/\/|data:image\/)/i.test(link) ? link : '';
}

/** The picture an NFT names in its R9 register. */
export const nftUrl = (r9) => (r9 ? ipfsUrl(hex2a(r9)) : '');

export function placeholderImage(asset) {
	if (asset?.isVideo) return '/default/nft-video.png';
	if (asset?.isAudio) return '/default/nft-audio.png';
	if (asset?.isImage) return '/default/nft-image.png';
	return '/default/token.png';
}

/** For on:error of a picture. */
export function setPlaceholderImage({ target }, asset) {
	const placeholder = placeholderImage(asset);
	// A placeholder that fails too would be tried forever.
	if (target.getAttribute('src') !== placeholder) target.src = placeholder;
}

export function createTokenIcons(fetchImpl = (...args) => fetch(...args)) {
	const tokenIcons = new Map();
	let loading;

	async function load() {
		const response = await fetchImpl('https://api.ergexplorer.com/tokens/getTokenIcons');
		if (!response.ok) throw new Error(`HTTP ${response.status}`);
		for (const { id, iconurl } of (await response.json()).items ?? []) {
			if (id && iconurl) tokenIcons.set(id, iconurl);
		}
	}

	return {
		/** Token id → address of its icon. Empty until loadTokenIcons() is done. */
		tokenIcons,
		/** Asks once, however many parts of a page need icons; again after a failure. */
		loadTokenIcons() {
			loading ??= load().catch((error) => {
				console.error('Token icons unavailable:', error);
				loading = undefined;
			});
			return loading;
		}
	};
}

export const { tokenIcons, loadTokenIcons } = createTokenIcons();
