<script>
	// A pop-up window with a button at the bottom that closes it. Its text goes in the slot `btn`.
	export let open = false;
	/** A title above the content. */
	export let title = '';
	/** Classes of the button. */
	export let buttonClass = 'btn-secondary';
	/** Called after the button closed the window. */
	export let onBtnClick = undefined;
	/** A click next to the window closes it too. */
	export let closeOutside = false;

	let dialog;

	$: if (dialog && open !== dialog.open) {
		if (open) dialog.showModal();
		else dialog.close();
	}

	function close() {
		dialog.close();
		onBtnClick?.();
	}
</script>

<!-- svelte-ignore a11y-click-events-have-key-events a11y-no-noninteractive-element-interactions -->
<dialog
	class="border-info"
	bind:this={dialog}
	on:close={() => (open = false)}
	on:click|self={() => closeOutside && dialog.close()}
>
	<div class="mew-window">
		{#if title}<h2>{title}</h2>{/if}
		<slot />
		<div class="actions">
			<button type="button" class="btn {buttonClass}" on:click={close}><slot name="btn">Close</slot></button>
		</div>
	</div>
</dialog>

<style>
	dialog {
		margin: auto;
		padding: 0;
		border-width: 2px;
		border-style: solid;
		border-radius: 0.5rem;
		background: transparent;
		color: var(--window-text, #d1d1d1);
	}
	dialog::backdrop {
		background: rgba(0, 0, 0, 0.3);
		backdrop-filter: blur(2px);
	}
	.mew-window {
		padding: 1.5rem;
		background: var(--forms-bg);
	}
	h2 {
		margin: 0;
		padding-bottom: 0.5rem;
		color: var(--window-title, #fff);
		font-family: inherit;
		font-size: 1.5rem;
		font-weight: 700;
		line-height: 1;
		text-align: center;
	}
	.actions {
		display: flex;
		justify-content: center;
		margin-top: 2rem;
	}
	dialog[open] {
		animation: zoom 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
	}
	dialog[open]::backdrop {
		animation: fade 0.2s ease-out;
	}
	@keyframes zoom {
		from {
			transform: scale(0.95);
		}
	}
	@keyframes fade {
		from {
			opacity: 0;
		}
	}
</style>
