# Build your own

From a clone to a live site under your own name. You need Node 22.15 or later. A Solana RPC and a Cloudflare account come in at step 3.

## 1. Run it on sample data

```sh
git clone https://github.com/frz14/opendex my-dex
cd my-dex && npm install
npm run dev
```

http://localhost:8787/app?mock=1 is the whole app with simulated prices. Swapping is off there.

## 2. Make it yours

| Change | Where |
|---|---|
| Name, logo, menu links, swap fee | `public/opendex.config.js` |
| Colours for light and dark, font, radius | the variables at the top of `public/css/base.css` (`DESIGN.md` explains the system) |
| Page titles and link previews | the `<head>` of `public/index.html`, `list.html`, `rules.html` |
| Icons and share image | `public/icon.svg`, `icon.png`, `apple-touch-icon.png`, `og.png` |
| Front page | edit `public/landing.html`, or delete it and the app opens at `/` |

The opendex name and logo are the flagship's. Please give your site its own.

## Without an RPC key

Skip step 3 and the site still shows real coins: lists, search, coin pages, charts and trades come from Jupiter and GeckoTerminal, free and without a key, ranked by the same rules. Graduating, holders and top traders need your own indexer, and a few figures are blank. [API.md](API.md) says which.

Their free limits are small. Measured on 1 January 2027, Jupiter allowed 5 calls in 10 seconds and GeckoTerminal refused a 6th in 23 seconds, per IP address. Answers are shared between visitors, so lists hold up, but charts and trades for many different coins at once will lag or ask the visitor to try again. This is a way to start, not a replacement for step 3. `node scripts/keyless-check.mjs` shows what the two sources answer right now.

## 3. Turn on live data

The indexer needs a Solana RPC URL that supports `logsSubscribe` over websockets, such as Helius, Triton or your own node.

```sh
echo 'SOLANA_RPC_URL=https://your-rpc-url' > .dev.vars
npm run dev
```

Open `/app` without `?mock=1`. Coins appear as they trade.

**This costs money.** The stream carries every pump.fun and PumpSwap transaction, about 14,000 trades a minute when we measured it, and most providers bill by the message or the megabyte. On 26 December 2026 it used about 150 MB a minute, and Helius charged [20 credits per MB](https://www.helius.dev/docs/billing/credits): about 180,000 credits an hour, or 4.4 million a day if it never stops. Two settings in `wrangler.jsonc` keep it in hand:

| Setting | Default | What it does |
|---|---|---|
| `STREAM_IDLE_MIN` | `5` | Stops the stream when nobody has opened a list or a coin for this many minutes, and starts it again when someone does. `0` = always on |
| `STREAM_MB_PER_DAY` | `15000` | Stops the stream for the rest of the day (UTC) after this many megabytes, about 100 minutes of live data. `0` = no limit |

`/api/health` shows the day's use as `streamMbToday`. While the stream sleeps no trades are recorded, so volume and trade counts miss that time, and a price change is left blank when its window starts inside the sleep: after waking, 1H changes come back an hour later. Set `STREAM_IDLE_MIN` to `0` once you have steady visitors.

`.dev.vars` is in `.gitignore`; keep it there.

## 4. Deploy

Set your own `name` in `wrangler.jsonc`, then:

```sh
npx wrangler deploy
npx wrangler secret put SOLANA_RPC_URL
```

Cloudflare's free plan runs the site, but the live stream writes far more rows than its daily limit, so live data needs the paid plan. To use a domain that is on your Cloudflare account, run `npx wrangler deploy --domain my-dex.com`. To stop the stream, run `npx wrangler secret delete SOLANA_RPC_URL`: the site stays up and goes back to the keyless sources.

## Swaps and your fee

`public/js/swap.js` asks Jupiter for a route, hands the transaction to the user's wallet and sends the signed result back to Jupiter. Your site never sees a key and never holds funds.

```js
import { SOL, toUnits, getOrder, swap, wallets, connect } from "opendex/swap";

const wallet = wallets()[0];                 // any Wallet Standard wallet: Phantom, Solflare, Backpack…
const account = await connect(wallet);
const order = await getOrder({ sell: SOL, buy: mint, units: toUnits("0.1", 9), taker: account.address });
const { signature } = await swap(order, { wallet, account });
```

Show the user `order.outAmount`, `order.otherAmountThreshold` and `order.priceImpact` before you call `swap`. When `swap` throws an error with `unknown: true`, the swap may still have landed: say so, and don't offer a plain "try again".

To earn a fee, make a referral account at [referral.jup.ag](https://referral.jup.ag), then set both values in `opendex.config.js`:

```js
swap: { enabled: true, referralAccount: "YOUR_REFERRAL_ACCOUNT", feeBps: 50 }, // 0.5%
```

Jupiter accepts 50 to 255 basis points and keeps 20% of it. Your referral account needs a token account for each coin you take fees in; start with SOL and USDC. If one is missing, the swap still goes through and you earn nothing on it. The panel shows whatever fee Jupiter says applies.

Jupiter's terms ask for a visible "Powered by Jupiter", and put screening wallets and following your local law on you. Read [them](https://developers.jup.ag/docs/legal/sdk-api-license-agreement) before you go live.

## Use another front end

Every list and coin page is public JSON with open CORS, so any site or bot can read it: [API.md](API.md). [`examples/tiny-dex.html`](../examples/tiny-dex.html) is a list and a buy button in one file.

## Put a chart on any site

```html
<iframe src="https://opendex.bid/embed/MINT" width="100%" height="420" style="border:0" title="Live price chart"></iframe>
```

Every coin page has "Copy chart embed" in its ··· menu. Add `?res=1m`, `5m`, `15m` or `1h` to pick the candle size. `/embed` is the only page other sites may frame, because it has no wallet and no swap in it. Keep it that way in your fork.

## Change the rules

`src/rules.js` decides what is listed, how Trending ranks and what looks fake.

The listing bar, the score, the rank order and the profile rules are also in `lean/Opendex/Rules.lean`. Change both, run `cd lean && lake build`, then `npm test`: it runs 20,000 cases through each and fails on any difference. If a proof breaks, your rule no longer has that property. That is the proof doing its job. The likely-fake checks have no proofs, only tests.

If your lists follow different rules, change `public/rules.html` too. It is where users look them up.

## Add a venue

Today opendex reads pump.fun and PumpSwap. To add another exchange:

1. **Decode it.** In `src/decode.js`, add the program id, its events to `DISC` (the first 8 bytes of `sha256("event:Name")`) and their fields to `SPECS`, in the order of the program's IDL.
2. **Turn events into trades.** In `parseNotification`, push a trade shaped like the others: `{ sig, slot, t, mint, side, sol, tokens, reserveSol, reserveTokens, liqSol, user, creator, source, pool }`. Amounts are whole base units, and reserves are those after the trade.
3. **Subscribe to it.** Add the program to the list in `connect()` in `src/indexer.js`.
4. **Decide which pool sets the price.** `isMain()` in `src/indexer.js` picks one pool per coin, so an empty pool can't fake a price. Say how your venue's pools compare.
5. **Prove it on real data.** Record real notifications with `scripts/record-fixture.mjs`, add them to `test/fixtures/`, and test the decoded trades against what an explorer shows.
