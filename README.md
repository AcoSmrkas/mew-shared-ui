# mew-shared-ui

Code, styles and Svelte components shared by the Mew dApps.
Source only: no build, no install scripts. Components use Svelte 4 syntax and work in Svelte 4 and 5.

```sh
npm i github:AcoSmrkas/mew-shared-ui#v0.5.0
```

## Styles

Import once in the root `+layout.svelte`, before the app's own CSS:

```js
import 'mew-shared-ui/styles.css'; // tokens.css + bootstrap.css + base.css
import '../app.css'; // @tailwind directives and app-only rules
```

Override a token after the import, e.g. `:root { --main-color: #8830f8; }`.
`tokens.css`, `base.css` and `bootstrap.css` can also be imported separately.

## Tailwind 3

```js
import mew from 'mew-shared-ui/tailwind-preset';

export default {
	presets: [mew],
	content: ['./src/**/*.{html,js,svelte,ts}']
};
```

The preset turns off Tailwind's `container` (base.css defines it) and adds `mew-*` colours
mapped to the tokens (`bg-mew-bg`, `text-mew-main`, …).

## Components

```svelte
<script>
	import { Navbar, Footer, PrimaryButton, Spinner, SpinnerBar } from 'mew-shared-ui';
</script>

<Navbar links={[{ label: 'Home', href: '/', key: '' }]} active={pageName}>
	<WalletButton slot="actions" />
</Navbar>

<Footer columns={[{ title: 'Links', links: [{ label: 'FAQ', href: '/faq' }] }]}>
	<svelte:fragment slot="copyright">Mew Finance</svelte:fragment>
</Footer>

<PrimaryButton text="Confirm" big on:click={confirm} />
<Spinner size={40} />
<SpinnerBar size={8} />
```

| Component | Props | Slots |
|---|---|---|
| `Navbar` | `links`, `active`, `logoSrc`, `logoAlt`, `logoHref`, `logoTarget` | `actions`, `menu-icon` |
| `Footer` | `columns`, `copyright`, `year` | default (extra column), `copyright` |
| `PrimaryButton` | `text`, `type`, `disabled`, `big`, `full`, `class`, any button attribute; forwards `click` | default |
| `Spinner` | `size`, `thickness`, `label` | |
| `SpinnerBar` | `size` (colour = `currentColor`) | |

The Navbar's default menu icon uses Font Awesome (`fa-solid fa-bars`); pass `menu-icon` if the app doesn't load it.

Navbar spacing can be tuned per app with CSS variables (defaults in brackets, so leaving them unset changes nothing):
`--mew-nav-gap` (`1rem`, gap between desktop links), `--mew-nav-mobile-pad-top` (`1.5rem`, space above the mobile
menu rows), `--mew-nav-mobile-border` (`#374151`, mobile row border). Set them on `:root` in the app's CSS.
The menu button has no colour of its own; set `.navbar-toggler { color: ... }` in the app's CSS if it should differ.

The Footer renders the link-columns block only when `columns` is non-empty or the default slot is used, so
`<Footer />` alone is just the copyright strip.

## Code

Plain JavaScript modules, each imported on its own. A fix here reaches a dApp when its version of this package goes up.

| Module | What it does |
|---|---|
| `mew-shared-ui/chain` | Reads the chain through chain.mewfinance.com: `createExplorer({ parse })` for a wallet's spendable boxes, a contract's boxes, a transaction, a balance and the height; `createWalletClient` for the boxes alone |
| `mew-shared-ui/wallet` | `createWallet(app)`: connect, restore after a reload, change address, disconnect. Nautilus, ErgoPay and Cardano wallets |
| `mew-shared-ui/ergopay` | `createErgoPay({ onAddress, onTx, onError })`: sign in or pay with a phone; `drawQrCode` |
| `mew-shared-ui/fees` | `createFees(address)`: what we charge, in ERG, for the connected wallet; `feeText` to show it; `percentFee` and `saleFee` for a swap and a Mew Mart sale. [How to use the fees in any app](docs/fees.md) |
| `mew-shared-ui/names` | Mew Names in lists and address fields |
| `mew-shared-ui/prices` | ERG and token prices to show; `createPriceList` for lookups while drawing |
| `mew-shared-ui/tier` | `loadMewTier(address)` |
| `mew-shared-ui/tokenImages` | Token icons, placeholders, links to pictures on IPFS |
| `mew-shared-ui/toast` | `showToast(html, ms, type)` in the page's `#customToast` |
| `mew-shared-ui/helpers` | Number format, short addresses, hex, stores that survive a reload, a guard for address changes |

Rules for this code:

- The chain is read from chain.mewfinance.com only. It picks its own sources, so no other address belongs in a dApp.
- A failed read is an error or `null`, never an empty list, a zero balance or tier 0.
- A module never reads the dApp's own values while it loads: pass them in, or a function that returns them.
- Amounts can exceed what a number holds. `parse` is the dApp's `json-bigint` parser.

`names` needs `@fleet-sdk/core` in the dApp.

```js
import JSONbig from 'json-bigint-native';
import { createExplorer } from 'mew-shared-ui/chain';
import { createWallet } from 'mew-shared-ui/wallet';

export const { fetchBoxes, updateTempBoxes, getBlockHeight } = createExplorer({ parse: JSONbig.parse });

export const wallet = createWallet(() => ({
	selected: selected_wallet_ergo,
	address: connected_wallet_address,
	addresses: connected_wallet_addresses,
	ready: wallet_init,
	toast: showCustomToast
}));
```

The windows for it. They take their colours and buttons from the dApp:

```svelte
<WalletWindows {wallet} bind:choosing bind:changing />
<ErgoPayWindow {wallet} bind:open {unsignedTx} onTx={(id) => ...} />
```

`choosing` shows the wallets, `changing` the addresses of the connected one, `cardano={['eternl', 'lace']}` adds a tab
with Cardano wallets. The icons are the dApp's `static/wallets/*`. `onReady` runs when the ErgoPay code is on screen.
`Window` is the empty window under both; a light theme sets `--window-title` (`#fff`) and `--window-text` (`#d1d1d1`).

## Tests

```sh
npm install --ignore-scripts
npm test
```
