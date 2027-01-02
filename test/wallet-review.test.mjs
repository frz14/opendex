// From the money review of the shared wallet connection and the portfolio, 2026-12-26: each test fails on the reviewed code and names one finding.
// Both pages run for real against a stand-in for the few DOM calls they make; the wallet, Jupiter and the site's API are fakes, nothing is sent.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { makeIndexer, mockFetch, PUMPSWAP, WSOL, frame, data, note, addr } from "./review-helpers.mjs";

class Node_ {
  constructor(tag) { Object.assign(this, { tag, kids: [], on: {}, dataset: {}, value: "", hidden: false, disabled: false, classList: { toggle() {} } }); }
  setAttribute(k, v) { if (k.startsWith("data-")) this.dataset[k.slice(5)] = v; else if (k === "hidden") this.hidden = true; }
  append(...k) { k.forEach((x) => x instanceof Node_ && (x.parent = this)); this.kids.push(...k); }
  replaceChildren(...k) { this.kids = []; this.append(...k); }
  get textContent() { return this.hidden ? "" : this.kids.map((k) => (k instanceof Node_ ? k.textContent : String(k))).join(""); }
  set textContent(v) { this.kids = [v]; }
  set innerHTML(_) {}
  querySelectorAll(t) { return this.kids.flatMap((k) => (k instanceof Node_ ? [...(k.tag === t ? [k] : []), ...k.querySelectorAll(t)] : [])); }
  addEventListener(t, f) { (this.on[t] ||= []).push(f); }
  fire(t, e = { target: this }) { (this.on[t] || []).forEach((f) => f(e)); this.parent?.fire(t, e); }
  click() { if (!this.disabled) this.fire("click"); }
}
const bus = new EventTarget(), store = new Map(), g = globalThis, interval = g.setInterval;
g.window = g;
g.addEventListener = bus.addEventListener.bind(bus); g.dispatchEvent = bus.dispatchEvent.bind(bus);
g.location = new URL("https://dex.test/portfolio");
g.document = { hidden: false, createElement: (t) => new Node_(t), addEventListener() {}, querySelectorAll: () => [] };
Object.defineProperty(g, "localStorage", { configurable: true, value: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) } });
g.setInterval = () => 0; // common.js starts a clock on import, which would keep this process alive
const { swapPanel } = await import("../public/js/swap-panel.js");
const { mount: portfolio, worth } = await import("../public/js/portfolio.js");
const { me } = await import("../public/js/wallet.js");
g.setInterval = interval;

const M = "9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump", A = "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const account = { address: A, chains: ["solana:mainnet"] }, listeners = [], slow = []; // slow: a promise per silent connect that has to wait
const change = (accounts) => [...listeners].forEach((f) => f({ accounts }));
const wallet = { name: "Fake", chains: ["solana:mainnet"], accounts: [], features: {
  "standard:connect": { connect: async (o) => { if (o?.silent) await slow.shift(); return { accounts: [account] }; } }, // it trusts this site
  "standard:disconnect": { disconnect: async () => {} },
  "standard:events": { on: (_, f) => { listeners.push(f); return () => listeners.splice(listeners.indexOf(f), 1); } },
  "solana:signTransaction": { signTransaction: async () => [{ signedTransaction: new Uint8Array([1]) }] } } };
dispatchEvent(new CustomEvent("wallet-standard:register-wallet", { detail: (api) => api.register(wallet) }));

const COIN = { mint: M, symbol: "COIN", priceUsd: 2, decimals: 6, suspect: [], change: {} };
/** holdings = Jupiter's answer; execute = its answer, or a promise of one; coin and solUsd = this site's */
function serve({ holdings = { amount: "1000000000", tokens: {} }, execute, coin = COIN, solUsd = 100 } = {}) {
  g.fetch = async (url) => {
    const u = new URL(url, g.location), s = u.searchParams;
    const body = u.pathname === "/api/health" ? { connected: true, solUsd } : u.pathname === "/api/coins" ? { coins: s.get("mints").split(",").includes(M) ? [coin] : [] }
      : u.pathname.includes("/holdings/") ? holdings : u.pathname.endsWith("/execute") ? await execute
      : { inputMint: s.get("inputMint"), outputMint: s.get("outputMint"), inAmount: s.get("amount"), outAmount: "1234567890", otherAmountThreshold: "1222222211", priceImpact: 0, taker: s.get("taker"), requestId: "r", transaction: s.get("taker") ? btoa("tx") : null };
    return new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
  };
}
let ctl;
/** What app.js does: the old page is aborted, then the next one mounts. */
function visit(path, page = portfolio) {
  ctl?.abort(); ctl = new AbortController(); g.location = new URL(path, g.location);
  const root = new Node_("div"), btn = (t) => root.querySelectorAll("button").find((b) => t.test(b.textContent));
  if (location.pathname === "/portfolio") page(root, { signal: ctl.signal });
  else root.append(swapPanel({ mint: M, symbol: "COIN", decimals: () => 6, signal: ctl.signal }));
  return { btn, text: () => root.textContent, type: async (v) => { const i = root.querySelectorAll("input")[0]; i.value = v; i.fire("input"); await sleep(400); } };
}
const look = async (answers) => { serve(answers); const p = visit("/portfolio?wallet=" + A); await sleep(30); return p.text(); };
afterEach(async () => { serve(); visit("/portfolio").btn(/^Disconnect$/)?.click(); ctl.abort(); await sleep(10); store.clear(); });

// ---------- the connection ----------
test("a swap that may have gone through still says so after the wallet reconnects by itself", async () => {
  let answer; serve({ execute: new Promise((r) => { answer = r; }) });
  store.set("opendex.wallet", "Fake");
  let p = visit("/t/" + M); await sleep(30);
  await p.type("1"); p.btn(/^Buy COIN$/).click(); await sleep(10);
  visit("/portfolio"); await sleep(10); change([]); // the wallet locks while the swap is on its way
  answer({ status: "Failed", code: -1000, error: "failed to land", signature: "S" }); await sleep(20);
  p = visit("/t/" + M);
  assert.match(p.text(), /may still have gone through/);
  await sleep(50);
  assert.match(p.text(), /may still have gone through/, "the warning was wiped, and the box is ready for a second swap: " + p.text());
});

test("Disconnect holds when an earlier page's silent reconnect answers late", async () => {
  let answer; serve(); store.set("opendex.wallet", "Fake"); slow.push(new Promise((r) => { answer = r; }));
  visit("/t/" + M); const p = visit("/portfolio"); await sleep(30); // two silent connects, the second answers first
  p.btn(/^Disconnect$/).click(); assert.equal(me.account, null);
  answer(); await sleep(20);
  assert.equal(me.account, null, "connected again after Disconnect, and remembered: " + store.get("opendex.wallet"));
});

// ---------- what the portfolio says a wallet is worth ----------
test("a coin past the first 200 is not reported as having no price", async () => {
  const dust = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [addr(i + 1), [{ amount: "1", decimals: 0 }]]));
  const t = await look({ holdings: { amount: "0", tokens: { ...dust, [M]: [{ amount: "1000000000", decimals: 6 }] } } }); // 1,000 coins at $2
  assert.doesNotMatch(t, /201 other tokens in this wallet have no price here/, "$2,000 of COIN is missing: " + t.slice(0, 14));
});

test("wrapped SOL is counted, or the page says it isn't", async () => {
  const t = await look({ holdings: { amount: "1000000000", tokens: { [WSOL]: [{ amount: "50000000000", decimals: 9 }] } } });
  assert.match(t, /\$5\.1K|wrapped/i, "1 SOL + 50 wrapped SOL at $100: " + t.slice(0, 14));
});

test("a coin whose decimals the site is still guessing gets no value", async () => {
  const mint = addr(21), pool = addr(40), ts = Math.floor(Date.now() / 1000), f = mockFetch(() => ({ result: [] }));
  try {
    const { ix } = await makeIndexer(); // SOL at $100. The coin has 9 decimals; the site has not read that yet and assumes 6
    ix.ingest(note(frame(PUMPSWAP, data("CreatePoolEvent", { ts, creator: addr(43), baseMint: mint, quoteMint: WSOL, baseDec: 9, quoteDec: 9, pool, coinCreator: addr(44) }),
      data("BuyEvent", { ts, baseOut: 1000e9, poolBase: 100_000e9, poolQuote: 100e9, quoteIn: 1e9, quoteInLp: 1e9, pool, user: addr(45), coinCreator: addr(44) }))));
    const { rows } = worth({ [mint]: { units: 1000_000000000n, decimals: 9 } }, ix.list({ mints: [mint] }).coins, 100); // 1,000 coins, just traded for 1 SOL
    assert.ok(!rows.length || Math.abs(rows[0].value - 100) < 1, `worth $100, shown as $${rows[0]?.value}`);
  } finally { f.restore(); }
});

test("the SOL price keeps moving while the stream sleeps", async () => {
  const f = mockFetch((url) => (url.includes("/price/") ? { [WSOL]: { usdPrice: 40 } } : { result: [] }));
  try {
    const { ix } = await makeIndexer({ STREAM_IDLE_MIN: "15" }); // last known SOL price: $100
    assert.equal(ix.health().resting, "idle");
    await ix.alarm(); // a wallet with only SOL in it asks for /api/health and no coins, so nothing wakes the stream
    assert.equal(ix.health().solUsd, 40);
  } finally { f.restore(); }
});

test("while the SOL price is unknown a coin is not worth $0", async () => {
  const t = await look({ solUsd: 0, coin: { ...COIN, priceUsd: 0 }, holdings: { amount: "0", tokens: { [M]: [{ amount: "5000000", decimals: 6 }] } } }); // the API multiplies by 0 too
  assert.doesNotMatch(t, /COIN5\$0/, t);
});

test("a balance without its decimals is refused, not shown as a different amount", async () => {
  const t = await look({ holdings: { amount: "0", tokens: { [M]: [{ amount: "1000000000" }] } } });
  assert.doesNotMatch(t, /COIN0\.1\$2/, "1,000,000,000 units of a coin with unknown decimals: " + t);
});

test("real balances are not priced with sample data", async () => {
  // a second copy of the page's modules, opened with ?mock=1; the sample module arrives a moment after the page does
  registerHooks({ resolve: (spec, ctx, next) => (spec === "/mock.js" ? { shortCircuit: true, url: "data:text/javascript,await new Promise((r) => setTimeout(r, 20)); export const start = async () => {}; export const api = async (p) => p.includes('health') ? { solUsd: 100 } : { coins: [] };" }
    : ctx.parentURL?.endsWith("?mock") ? { ...next(spec, ctx), url: next(spec, ctx).url + "?mock" } : next(spec, ctx)) });
  g.location = new URL("https://dex.test/portfolio?mock=1"); g.setInterval = () => 0; g.document.querySelector = () => new Node_("main"); g.document.body = new Node_("body"); Node_.prototype.prepend = () => {}; // the sample-data bar goes at the top of the body
  const { mount } = await import("../public/js/portfolio.js?mock").finally(() => { g.setInterval = interval; });
  serve();
  const p = visit("/portfolio?mock=1&wallet=" + A, mount);
  for (let i = 0; i < 100 && !/sample data/.test(p.text()); i++) await sleep(20); // as soon as the page has drawn, however busy the machine is
  assert.match(p.text(), /off while this page shows sample data/, p.text());
});
