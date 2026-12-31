<script>
	// Connecting a wallet: choose one, sign in with a phone, or take another address of it.
	import { isMobileDevice } from '../helpers.js';
	import { walletExtension } from '../wallet.js';
	import ErgoPayWindow from './ErgoPayWindow.svelte';
	import Window from './Window.svelte';

	/** What createWallet() returned. */
	export let wallet;
	/** Set to true to show the wallets. */
	export let choosing = false;
	/** Set to true to show the addresses of the connected wallet. */
	export let changing = false;
	/** Cardano wallets to offer in a tab of their own: ['eternl', 'lace']. */
	export let cardano = [];

	// The icons are in static/wallets of the dApp.
	const STORE = 'https://chromewebstore.google.com/detail/';
	const EXTENSIONS = {
		nautilus: { label: 'Nautilus', icon: 'nautilus.svg', install: 'gjlmehlldlphhljhpnlddaodbjjcchai' },
		eternl: { label: 'Eternl', icon: 'eternl.png', install: 'kmhcihpebfmpgmihbkipmjlmmioameka' },
		lace: { label: 'Lace', icon: 'lace.png', install: 'gafhhkghbfjjkeiendhlofajokpaflmk' },
		nami: { label: 'Nami', icon: 'nami.svg', install: 'lpfcbjknijpeeillifnkikgncikgfhdo' }
	};

	const { address, addresses } = wallet.app();
	const mobile = isMobileDevice();

	let chain = 'Ergo';
	let signingIn = false;
	let picked = '';
	let installed = {};

	$: names = chain === 'Cardano' ? cardano : ['nautilus'];
	// Looked up when the window opens: an extension can arrive after the page.
	$: if (choosing) installed = Object.fromEntries(names.map((name) => [name, Boolean(walletExtension(name))]));
	$: if (changing) picked = $address;

	function choose(walletName) {
		choosing = false;
		if (walletName === 'ergopay') signingIn = true;
		else wallet.connectWallet(walletName);
	}
</script>

{#if choosing}
	<Window bind:open={choosing} title="Select Wallet" closeOutside>
		{#if cardano.length}
			<div class="tabs">
				{#each ['Ergo', 'Cardano'] as name}
					<button type="button" class:on={chain === name} on:click={() => (chain = name)}>{name}</button>
				{/each}
			</div>
		{/if}
		<div class="wallets">
			{#each names as name}
				{#if installed[name]}
					<button type="button" class="btn btn-primary" on:click={() => choose(name)}>
						<img src="/wallets/{EXTENSIONS[name].icon}" alt="" />
						{EXTENSIONS[name].label}
					</button>
				{:else if !mobile}
					<a class="btn btn-primary" href={STORE + EXTENSIONS[name].install} target="_blank" rel="noopener">
						<img src="/wallets/{EXTENSIONS[name].icon}" alt="" />
						Install {EXTENSIONS[name].label}
					</a>
				{/if}
			{/each}
			{#if chain === 'Ergo'}
				<button type="button" class="btn btn-primary" on:click={() => choose('ergopay')}>
					<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
						<path
							d="M16 1H8C6.34 1 5 2.34 5 4v16c0 1.66 1.34 3 3 3h8c1.66 0 3-1.34 3-3V4c0-1.66-1.34-3-3-3zm-2 20h-4v-1h4v1zm3.25-3H6.75V4h10.5v14z"
						/>
					</svg>
					Ergopay
				</button>
			{:else if mobile && !Object.values(installed).includes(true)}
				<p>No supported wallet found.</p>
			{/if}
		</div>
		<slot />
	</Window>
{/if}

{#if signingIn}
	<ErgoPayWindow bind:open={signingIn} {wallet} signIn />
{/if}

{#if changing}
	<Window
		bind:open={changing}
		title="Select Address"
		buttonClass="btn-primary"
		closeOutside
		onBtnClick={() => wallet.changeAddress(picked)}
	>
		<label>
			Address:
			<select bind:value={picked}>
				{#each $addresses as option}
					<option value={option}>{option}</option>
				{/each}
			</select>
		</label>
		<svelte:fragment slot="btn">Confirm</svelte:fragment>
	</Window>
{/if}

<style>
	.wallets {
		display: flex;
		flex-direction: column;
		gap: 1rem;
		width: 13rem;
		margin-top: 1.5rem;
	}
	.wallets .btn {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.35rem;
		width: 100%;
		min-height: 42px;
		white-space: nowrap;
	}
	img,
	svg {
		width: 1.4em;
		height: 1.4em;
	}
	.tabs {
		display: flex;
		margin-top: 0.75rem;
		overflow: hidden;
		border-radius: 0.5rem;
	}
	.tabs button {
		flex: 1;
		padding: 0.5rem 1.5rem;
		border: 0;
		background: rgba(255, 255, 255, 0.07);
		color: #d1d1d1;
		font-weight: 500;
	}
	.tabs .on {
		background: var(--footer);
		color: var(--main-color);
	}
	label {
		display: block;
		margin-top: 1.5rem;
	}
	select {
		display: block;
		width: 100%;
		max-width: 24rem;
		margin-top: 0.25rem;
		padding: 0.625rem;
		border: 0;
		border-radius: 0.5rem;
		background: rgba(255, 255, 255, 0.07);
		color: #fff;
		font-size: 0.875rem;
	}
	option {
		background: var(--forms-bg);
	}
</style>
