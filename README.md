<a href="https://opendex.bid"><img src="public/og.png" alt="opendex: open-source DEX infrastructure for Solana"></a>

# opendex

**An open-source DEX framework for Solana.** Fork it and you have your own trading site: every pump.fun and PumpSwap coin, live charts, a Trending list nobody can buy, and swaps signed in the user's own wallet. Or take one part and use it in something else.

[Open the flagship app](https://opendex.bid/app) · [Build your own](docs/BUILD.md) · [API](docs/API.md) · [The rules](https://opendex.bid/rules)

[![MIT licence](https://img.shields.io/badge/licence-MIT-blue)](LICENSE)

## Start

```sh
git clone https://github.com/frz14/opendex my-dex
cd my-dex && npm install
npm run dev
```

Open http://localhost:8787/app. You get real coins straight away, with no key and no account: until you add an RPC key, prices come from Jupiter's and GeckoTerminal's free public data, ranked by the same rules. Add `?mock=1` for offline sample data. [docs/BUILD.md](docs/BUILD.md) takes it from there to your own indexer, your own name and your own domain.

## The parts

| Part | File | On its own |
|---|---|---|
| **Indexer** | [`src/indexer.js`](src/indexer.js) | One Durable Object: reads the chain, stores candles, serves every list |
| **Decoder** | [`src/decode.js`](src/decode.js) | Raw program logs in, trades out. No I/O, runs anywhere |
| **Candles** | [`src/agg.js`](src/agg.js) | One-minute candles and rolling windows from trades |
| **Rules** | [`src/rules.js`](src/rules.js), [`lean/`](lean/) | What is listed, how Trending ranks, what looks fake. Proofs in Lean 4 |
| **Signed profiles** | [`src/profile.js`](src/profile.js) | A coin's creator or a holder signs its page. Free, and anyone can verify it |
| **Charts** | [`public/js/chart.js`](public/js/chart.js) | Live candles on TradingView Lightweight Charts |
| **Swap** | [`public/js/swap.js`](public/js/swap.js) | Quote, sign, send. No server, no key, no dependency |
| **Embed** | [`public/js/embed.js`](public/js/embed.js) | A coin's live chart on any site, in one line of HTML |
| **Portfolio** | [`public/js/portfolio.js`](public/js/portfolio.js) | What a wallet holds and what it's worth. Reads only |
| **Keyless data** | [`src/keyless.js`](src/keyless.js) | The same API from free public sources while the indexer has no stream |
| **App** | [`public/`](public/) | The whole site in plain HTML, CSS and JS, light and dark. A coin opens beside the list. No build step |
| **Config** | [`public/opendex.config.js`](public/opendex.config.js) | Name, logo, links and your swap fee |

```js
import { parseNotification } from "opendex/decode";     // logs -> trades
import { trendScore, suspectSelf } from "opendex/rules"; // the ranking and the fake checks
import { getOrder, swap } from "opendex/swap";           // quote, sign, send
```

Install the parts with `npm install github:frz14/opendex`. Two examples to copy: [`examples/trades.mjs`](examples/trades.mjs) decodes real trades in a terminal (`npm run example`, no key needed), and [`examples/tiny-dex.html`](examples/tiny-dex.html) is a list and a buy button in one file.

## How it fits together

```mermaid
flowchart LR
  chain[Solana logs] --> decode[Decoder] --> candles[Candles] --> store[(SQLite)]
  candles --> rules[Rules] --> api[Open API]
  store --> api --> app[App or your own front end]
  app -->|quote| jup[Jupiter]
  jup -->|unsigned transaction| wallet[User's wallet]
  wallet -->|signed| jup
```

One Cloudflare Worker with one Durable Object runs all of it. There is no database server and no queue.

- **A fake trade can't get in.** An event counts only if pump.fun or PumpSwap itself emitted it, checked against the transaction's call stack.
- **A fake pool can't set a price.** A pump.fun coin is priced from its curve, then only from the pool pump.fun moved it to.
- **Trending can't be bought.** The score reads on-chain volume, trades and liquidity. The code has no input for money.
- **Fakes are hidden, not deleted.** Copies, wash trading, seeded pools and coins held by a few wallets drop out of the lists by published rules. One switch shows them.
- **The rules are proved.** Listing, ranking and who may edit a profile are written in JavaScript and again in Lean 4. A test runs 20,000 cases through both and fails on any difference. The proofs cover those rules, not the rest of the code.

## What it doesn't do

- It has no pools or order book of its own. Swaps go through [Jupiter](https://jup.ag), which charges its own fee; opendex adds none unless you set one.
- It covers pump.fun and PumpSwap pools quoted in SOL. [Adding a venue](docs/BUILD.md#add-a-venue) is the contribution we'd like most.
- It has no history from before your indexer started. Candles are kept for 3 days.
- Without an RPC key it leans on two free public APIs with small limits, and the Graduating list, holders and top traders stay empty.
- Makers, top traders and recent trades live in memory, so a restart clears them.
- By default the indexer sleeps when nobody is using the site, to save on RPC costs. Trades made while it sleeps are not recorded. [You can turn that off](docs/BUILD.md).
- It has not had an outside security audit.

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) has the ground rules. Report security problems [privately](SECURITY.md).

[MIT](LICENSE). Charts by [TradingView Lightweight Charts](https://github.com/tradingview/lightweight-charts) (Apache-2.0).
