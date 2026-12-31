<script>
	// ErgoPay in a window: sign in with a phone, or have it sign a transaction.
	import { onDestroy } from 'svelte';
	import { get } from 'svelte/store';
	import { createErgoPay, drawQrCode } from '../ergopay.js';
	import Window from './Window.svelte';

	export let open = false;
	/** What createWallet() returned. */
	export let wallet;
	/** true to sign in, false to sign unsignedTx. */
	export let signIn = false;
	export let unsignedTx = undefined;
	/** Per input who signs it (null for nobody), for a transaction ErgoPay can't work out itself. */
	export let signers = undefined;
	/** The code is on screen: the phone can sign from now on. */
	export let onReady = undefined;
	/** Gets the id of the sent transaction. */
	export let onTx = undefined;
	export let onBtnClick = undefined;

	const { address, toast } = wallet.app();
	const ergopay = createErgoPay({
		async onAddress(phone) {
			await wallet.connectWallet('ergopay', phone);
			open = false;
		},
		onTx(id) {
			toast?.(
				`Transaction submitted successfully. TX ID: <a target="_new" href="https://ergexplorer.com/transactions/${id}">${id}</a>`,
				10000,
				'success'
			);
			open = false;
			onTx?.(id);
		},
		onError(message) {
			toast?.(message, 5000, 'danger');
			open = false;
		}
	});
	onDestroy(ergopay.stop);

	let qr;
	let running = false;

	$: if (open !== running) {
		running = open;
		if (!open) ergopay.stop();
		else if (signIn) ergopay.signIn();
		else ergopay.pay({ sender: get(address), unsignedTx, signers });
	}
	$: if (qr && $ergopay.link) drawQrCode(qr, $ergopay.link);
	$: if (open && $ergopay.link) onReady?.();
</script>

<Window bind:open title="Ergopay" {onBtnClick}>
	{#if $ergopay.loading}
		<p class="loading">Loading...</p>
	{:else}
		<div class="qr" bind:this={qr}></div>
		<p>Scan the QR code or follow this <a href={$ergopay.link}>LINK</a></p>
	{/if}
	<slot />
	<svelte:fragment slot="btn"><slot name="btn">Close</slot></svelte:fragment>
</Window>

<style>
	.qr {
		width: 294px;
		max-width: 100%;
		margin: 0.5rem auto;
		border: 2px solid var(--main-color);
	}
	.qr :global(img),
	.qr :global(canvas) {
		max-width: 100%;
	}
	p {
		margin: 0;
		text-align: center;
	}
	.loading {
		padding: 3rem;
	}
	a {
		color: var(--main-color);
		font-weight: 700;
	}
</style>
