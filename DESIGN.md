# opendex UI design, version 2 ("the open list")

Redesigned on 2027-01-01 at the owner's request: unique, professional, new, seamless, very minimal. Version 1 (a copy of
DexScreener's layout, 2026-12-07) is in git history. This file is the system every page in `public/` follows.

## The idea in one paragraph
Every other DEX is a dense dark terminal: a sidebar, a wall of columns, and a separate page for each coin. opendex is one
calm list that you never leave. A coin opens **beside** the list, the list stays live and keeps its place, and the arrow keys
walk through coins. There is no sidebar. The only lines on the page are the ones that mean something: under each Trending
row, a line whose length is that coin's score, so you can see why it ranks where it does. It works in daylight and at night.

## What is new here (and what research said nobody does)
From a study of 14 rival products on 2027-01-01.
1. **Open in place.** List and coin side by side, same live list, no page change. Esc closes, ↑ ↓ or J K move.
2. **Why it ranks.** The score line under each row, and the formula with this coin's own numbers on its page.
3. **Plain words.** One short note per row only when something deserves it ("Top 10 hold 36%"). Empty is good news.
4. **Calm by default.** Seven columns, not fourteen. A Columns menu brings back the rest, and a Compact switch the density.
5. **Keyboard.** Ctrl K or / opens one box that searches coins, jumps to pages and runs actions.
6. **Light and dark**, following the system, with a switch.

## References and what we take from each
| Reference | What we take |
|---|---|
| Linear, Superhuman (mail-style split view) | List on the left, the open item on the right, keyboard first, one command box |
| Hyperliquid's app | Restraint: few colours, numbers carry the page |
| The owner's Depth v2 and carrypools picks | Novice-first: every big number explained where it sits; one accent; only buttons shine |
| opendex v1 | Data rules kept as they were: one number in one place, unknown shows "–" with a reason, lists pause under the pointer |

## Layout
```
≥1280px, list                                      ≥1280px, coin open
┌──────────────────────────────────────────────┐  ┌───────────┬──────────────────────────────────┐
│ ◖ opendex  Markets Pulse Portfolio ···  ⌕ ◐ ▣ │  │ top bar                                      │
│                                              │  ├───────────┼──────────────────────┬───────────┤
│ Trending New Graduating …        5M 1H 6H 24H │  │ ← Trending│ ◉ neet  name   ☆ ··· ✕│  Buy Sell │
│ Ranked by a public formula. How it works      │  │ 1 ◉ a +9% │ $34.2M  $0.0342  liq │  [0.1 SOL]│
│ Filters  Few bots  Spread holders …  Columns  │  │ 2 ◉ b −4% │ ┌──────────────────┐ │  Buy neet │
│ #  Coin        Price  1H   Vol   Liq   Mcap   │  │▸3 ◉ neet  │ │      chart       │ │ 1H stats  │
│ 1  ◉ swarms    …     +9.7% …     …     …      │  │ 4 ◉ d +1% │ └──────────────────┘ │ Audit     │
│ ▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔ (score line)            │  │           │ Trades Traders Holders│ About     │
└──────────────────────────────────────────────┘  └───────────┴──────────────────────┴───────────┘
```
- **Top bar**, 56 px: mark and wordmark; Markets, Pulse, Portfolio; a ··· menu (Multichart, List your coin, Rules, Build your
  own, GitHub, theme); then the search box (opens the command box), and the wallet button. Nothing else.
- **Phones**: the top bar keeps the mark, search and wallet. A bottom tab bar holds Markets, Pulse, Watchlist, Portfolio and More.
- **Markets** (`/app`, `/new`, `/graduating`, `/graduated`, `/gainers`, `/watchlist`): the list names are the heading, set
  large as words (no pills, no underline bar); one sentence saying how this list is ordered; the filter row; the table.
  Left-aligned, full width, 24 px side padding (16 on phones).
- **Coin** (`/t/:mint`): from 1280 px it opens beside the list, which narrows to a 288 px rail (coin, change). The rail can
  be folded away (`[`). From 1100 px the coin itself is two columns: chart and tabs, then a 340 px column with the swap box,
  the window's numbers, Audit, About and Details. Below 1100 px one column, and the side column becomes the Info tab.
- **Pulse, Multichart, Portfolio, `/list`, `/rules`**: same top bar, same type, content left-aligned on the same margins.
- **Landing** (`/`) keeps its own files and may move and sell; the app may not.

## Type
One family, **Host Grotesk** (Google Fonts, variable 300–800). Tabular figures on every number that changes.
Sentence case everywhere. No uppercase labels.

| Role | Size / weight |
|---|---|
| List names (the heading) | 22 px / 650, −0.02em; the ones not open in `--muted` |
| Market cap on the coin | 34 px / 650, −0.03em (28 px on phones) |
| Coin symbol on its page | 20 px / 700 |
| Section headings | 14 px / 650 |
| Body, buttons, inputs | 14 px / 500 |
| Table body | 14 px / 500 numbers, symbol 600 |
| Labels and meta | 12.5 px / 450, `--muted` |
| Wordmark | 19 px / 700, −0.04em, lowercase |

## Colour
Two themes from the same tokens. `data-theme` on `<html>` is `light` or `dark`; with none, the system decides.

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | `#f7f7f8` | `#0d0e10` | page |
| `--panel` | `#ffffff` | `#141518` | top bar, popovers, the swap box |
| `--raise` | `#efeff1` | `#1b1c20` | inputs, segmented controls |
| `--raise-2` | `#e6e6e9` | `#24262b` | selected segment, pressed |
| `--hover` | `rgba(13,15,20,.045)` | `rgba(255,255,255,.05)` | row and button hover |
| `--line` | `rgba(13,15,20,.09)` | `rgba(255,255,255,.08)` | the few hairlines |
| `--line-2` | `rgba(13,15,20,.16)` | `rgba(255,255,255,.14)` | input borders |
| `--text` | `#0e1014` | `#eeeeec` | primary |
| `--body` | `#3c4048` | `#c2c2bf` | secondary |
| `--muted` | `#5f646e` | `#8f9098` | labels, meta (≥4.5:1 on `--bg` and `--panel`) |
| `--accent` | `#f2b441` | `#f2b441` | the mark, the main button, score lines, a filled star |
| `--accent-ink` | `#1b1300` | `#1b1300` | text on amber |
| `--accent-text` | `#8a5a00` | `#f2b441` | amber used as text (hovered coin name, links in notes) |
| `--up` | `#0a7841` | `#2fc774` | price up, buys |
| `--down` | `#c62a38` | `#f2616b` | price down, sells |

Green and red mean direction only. A warning is words in `--text` with an alert icon, never a colour.

## Shape, space, depth
- Spacing steps 4, 8, 12, 16, 24, 32, 48.
- Radius by rank: 8 px controls, 10 px rows and menus, 16 px the swap box and dialogs, round coin images. Not one radius for all.
- No boxed cards. The swap box and popovers are the only raised surfaces. Sections are separated by space and a heading.
- Shadows only on popovers, the command box and dialogs.
- The main button is the only thing that shines: amber, lit from above, presses in by 1 px.
- Row heights: list 52 px (40 px in Compact), rail 44 px, trades 36 px, phone list 60 px. Fixed, so live updates never move the page.
- Icons: Lucide, 1.5 px stroke, 16/18 px.

## Behaviour
- Lists refresh every 5 s and hold still under the pointer or keyboard focus ("Paused").
- A changed price flashes its colour for 0.9 s. Rows that move slide there. Opening a coin cross-fades, 160 ms. Nothing else moves.
- The score line: Trending = score against the top score; Gainers = change against the top change; Graduating = curve
  progress. Other lists have none. Its `title` says the numbers.
- The note column says at most one thing per coin, the most serious first; nothing when there is nothing to say.
- The command box: coins first, then places, then actions. With nothing typed: the coins you opened last.
- Filters, the window, the sort and the columns live in the URL or in this browser, as before.
- Unknown values show "–" with a title saying why. Numbers keep three significant figures.
- The swap box signs exactly the quote on screen (unchanged from version 1; see `swap-panel.js`).
- Reduced motion: no flashes, slides or fades.
- Production shows only API data. Sample data runs only on localhost or with `?mock=1`, under a hatched bar.

## Banned
Sidebars, boxed cards in rows, badge pills, pulsing live dots, uppercase labels, eyebrow text, "A · B · C" meta strings,
icons in coloured circles, glow and gradient decoration, toasts, emoji, a moving ticker, grey text under 4.5:1, numbers not
from the API, a second accent colour.
