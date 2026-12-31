# Fees in your own app

Every Mew app asks our server what to charge. Yours can ask the same address, and then it charges the same fees, with
the same tier discount, and follows when we change one.

## Ask for the fees

```
GET https://api.mewfinance.com/fees?address=<the wallet's address>
```

No key and no extra headers; it works from any website. For a wallet without a tier it answered on 31 December 2026:

```json
{
	"tier": 0,
	"usdPerErg": 0.152135,
	"fees": {
		"mint": { "usd": 1, "nanoErg": 6573100000 },
		"burn": { "usd": 0.3, "nanoErg": 1972000000 },
		"airdrop": { "usd": 1, "nanoErg": 6573100000, "perAddressUsd": 0.01, "perAddressNanoErg": 65800000 },
		"merge": { "usd": 0.1, "nanoErg": 657400000 },
		"list": { "usd": 0.1, "nanoErg": 657400000 },
		"cancel": { "usd": 0, "nanoErg": 0 },
		"sale": { "percent": 3, "minUsd": 0.1, "minNanoErg": 657400000 },
		"bankSwap": { "percent": 0.1, "minUsd": 0.3, "minNanoErg": 1972000000 },
		"dexSwap": { "percent": 0.5, "minUsd": 0.3, "minNanoErg": 1972000000 },
		"campaign": { "usd": 15, "nanoErg": 98596400000 },
		"withdrawDelegation": { "usd": 0.3, "nanoErg": 1972000000 }
	}
}
```

- `nanoErg` is what to charge: 1,000,000,000 nanoERG is 1 ERG. `usd` is the same amount to show.
- Without `?address=` you get the fees of a wallet without a tier.
- The ERG amounts move with the ERG price, so ask again when it matters (see below).

## The tier discount is already in it

Pass the address and the answer has the discount of that wallet's MEOW Tier: 10% off per tier, and Tier 6 pays
nothing. Don't take anything off yourself. `tier` is there if you want to show it.

One exception: the percentage of a Mart sale goes from 3% down to 2%, never to 0.

To show the fees of every tier on one page, ask for `https://api.mewfinance.com/fees?tiers=all`. `tiers[0]` is no tier,
`tiers[1]` to `tiers[6]` are the tiers.

## Which fee is which

| Name | For | What to charge |
|---|---|---|
| `mint` | Minting a token or an NFT | `nanoErg` |
| `burn` | Burning tokens, once per transaction | `nanoErg` |
| `airdrop` | An airdrop | `nanoErg`, plus `perAddressNanoErg` for each address |
| `merge` | Merging the boxes of a wallet | `nanoErg` |
| `campaign` | A new campaign or token launch | `nanoErg` |
| `withdrawDelegation` | Withdrawing a delegation | `nanoErg` |
| `list` | Listing on Mew Mart | `nanoErg` |
| `cancel` | Cancelling a listing | free |
| `sale` | A sale on Mew Mart | `percent` of the price, at least `minNanoErg` |
| `dexSwap` | A swap on the DEX | `percent` of the ERG side, at least `minNanoErg` |
| `bankSwap` | Minting or redeeming at the SigmaUSD bank | `percent` of the ERG side, at least `minNanoErg` |

## Pay it

Add one output with that amount to the transaction:

| Fee | Pays to |
|---|---|
| `dexSwap` | `9gvvy8e3Mj6LBJeomJnszw1tDsFeewZ122YK3PTJRpdkpuADDPB` |
| everything else | `9hMRoSfXZJs83S2hLqxZZ8ivw1L8FFgSk7RJB7eq2qXyxU2paED` |

```js
const FEE_ADDRESS = '9hMRoSfXZJs83S2hLqxZZ8ivw1L8FFgSk7RJB7eq2qXyxU2paED';

const { fees } = await (await fetch(`https://api.mewfinance.com/fees?address=${address}`, { cache: 'no-store' })).json();

const outputs = [new OutputBuilder(SAFE_MIN_BOX_VALUE, address).mintToken({ amount: 1000n, name: 'Test' })];
if (fees.mint.nanoErg > 0) outputs.push(new OutputBuilder(BigInt(fees.mint.nanoErg), FEE_ADDRESS));
```

When the amount is 0, leave the output out: a box can't hold 0 ERG.

A percentage, in whole nanoERG:

```js
const share = (amount * BigInt(Math.round(fees.dexSwap.percent * 1000))) / 100_000n;
const least = BigInt(fees.dexSwap.minNanoErg);
const fee = share > least ? share : least;
```

## Four rules

1. **Ask when the page opens, to show the fee, and again right before you build the transaction.** An answer is good
   for about a minute.
2. **No answer means no transaction.** Show "The fee couldn't be loaded. Please try again." and stop. Don't fall back to
   an old or built-in amount. The server answers 503 when it doesn't know the ERG price or the tier, and 400 when the
   address is wrong.
3. **Keep the fee address in your own code.** It is not in the answer on purpose: nobody who gets at the server can send
   your users' ERG somewhere else.
4. **Refuse an amount that can't be right.** Our apps stop at 1,000 ERG.

## Campaigns and launches

`mew/fund/insertCampaign` checks the fee in the transaction you send it. It looks up the tier of the wallet that paid,
so ask for the fees with that wallet's address. It accepts up to a fifth less than the fee, for a price that moved while
the user was signing. A Tier 6 wallet needs no fee output.

## With this package

In a Svelte app, `mew-shared-ui/fees` does all of the above:

```js
import { createFees, feeText, percentFee } from 'mew-shared-ui/fees';

export const fees = createFees(connected_wallet_address); // a store with the address
```

```svelte
<p>Mint fee: {feeText($fees?.mint)}</p> <!-- 6.5731 ERG ($1.00), or Free -->
```

```js
const { mint } = await fees.now(); // throws the message to show when there is no answer
```

`loadFees(address)` is the same without a store, for any other JavaScript. `percentFee` does the percentage, and
`saleFee` works out a Mew Mart sale.
