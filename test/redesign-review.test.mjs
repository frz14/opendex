// From the money review of the redesign, 2027-01-01 (the top-bar wallet, the list that stays beside a coin, J K Esc): each test fails on the
// reviewed code and names one finding. The swap box runs for real against a stand-in for the few DOM calls it makes; the wallet and Jupiter
// are fakes, nothing is sent. "visit" is what app.js does on every step: the old coin page is aborted, then the next one mounts.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";

class Node_ {
  constructor(tag) { Object.assign(this, { tag, kids: [], on: {}, dataset: {}, value: "", hidden: false, disabled: false, classList: { toggle() {} } }); }
  setAttribute(k, v) { if (k.startsWith("data-")) this.dataset[k.slice(5)] = v; else if (k === "hidden") this.hidden = true; }
  append(...k) { k.forEach((x) => x instanceof Node_ && (x.parent = this)); this.kids.push(...k); }
  replaceChildren(...k) { this.kids = []; this.append(...k); }
  get textContent() { return this.hidden ? "" : this.kids.map((k) => (k instanceof Node_ ? k.textContent : String(k))).join(""); }
  set textContent(v) { this.kids = [v]; }
  set innerHTML(_) {}
  querySelectorAll(t) { return this.kids.flatMap((k) => (k instanceof Node_ ? [...(k.tag === t ? [k] : []), ...k.querySelectorAll(t)] : [])); }
  closest() { return this; }
  addEventListener(t, f) { (this.on[t] ||= []).push(f); }
  fire(t, e = { target: this }) { (this.on[t] || []).forEach((f) => f(e)); this.parent?.fire(t, e); }
  click() { if (!this.disabled) this.fire("click"); }
}
const bus = new EventTarget(), store = new Map(), g = globalThis, interval = g.setInterval;
g.window = g;
g.addEventListener = bus.addEventListener.bind(bus); g.dispatchEvent = bus.dispatchEvent.bind(bus);
g.location = new URL("https://dex.test/app");
g.document = { hidden: false, createElement: (t) => new Node_(t), addEventListener() {}, querySelectorAll: () => [] };
Object.defineProperty(g, "localStorage", { configurable: true, value: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) } });
g.setInterval = () => 0; // common.js starts a clock on import, which would keep this process alive
const { swapPanel } = await import("../public/js/swap-panel.js");
const { leave } = await import("../public/js/wallet.js");
g.setInterval = interval;

const M = "9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump", A = "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const account = { address: A, chains: ["solana:mainnet"] };
const wallet = { name: "Fake", chains: ["solana:mainnet"], accounts: [], features: {
  "standard:connect": { connect: async () => ({ accounts: [account] }) }, // it trusts this site, so the top bar's reconnect() joins it
  "standard:disconnect": { disconnect: async () => {} },
  "standard:events": { on: () => () => {} },
  "solana:signTransaction": { signTransaction: async () => [{ signedTransaction: new Uint8Array([1]) }] } } };
dispatchEvent(new CustomEvent("wallet-standard:register-wallet", { detail: (api) => api.register(wallet) }));

const holds = (sol, coin) => ({ amount: String(sol), tokens: { [M]: [{ amount: String(coin), decimals: 6 }] } });
/** jup.holdings = Jupiter's answer for the wallet, read at each call; execute = its answer, or a promise of one */
const jup = { holdings: null, execute: null, reads: 0 };
g.fetch = async (url) => {
  const u = new URL(url, g.location), s = u.searchParams;
  const body = u.pathname.includes("/holdings/") ? (jup.reads++, jup.holdings) : u.pathname.endsWith("/execute") ? await jup.execute
    : { inputMint: s.get("inputMint"), outputMint: s.get("outputMint"), inAmount: s.get("amount"), outAmount: "1234567890", otherAmountThreshold: "1222222211", priceImpact: 0, taker: s.get("taker"), requestId: "r", transaction: s.get("taker") ? btoa("tx") : null };
  return new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
};
let ctl;
/** A coin page's swap box, as J, K or a click on another row mounts it. */
function visit() {
  ctl?.abort(); ctl = new AbortController();
  const root = new Node_("div"), btn = (t) => root.querySelectorAll("button").find((b) => t.test(b.textContent)), input = () => root.querySelectorAll("input")[0];
  root.append(swapPanel({ mint: M, symbol: "COIN", decimals: () => 6, signal: ctl.signal }));
  return { btn, input, text: () => root.textContent, type: async (v) => { input().value = v; input().fire("input"); await sleep(400); } };
}
/** Esc: back to the list. No swap box is on screen. */
const close = () => ctl.abort();
afterEach(async () => { jup.holdings = holds(0, 0); jup.execute = {}; visit(); leave(); ctl.abort(); await sleep(10); store.clear(); }); // the box opened here takes any result still waiting

// The wallet is open on coin A. The user walks on (J, a click on another row, or Esc and back): A's box is gone and the next box read the
// wallet before the swap landed. The result is told in that box, beside balances from before it.
test("a swap's result told in the next swap box comes with the balances after it, not before", async () => {
  let answer; jup.execute = new Promise((r) => { answer = r; });
  jup.holdings = holds(2_000_000_000, 1_000_000_000); // 2 SOL and 1,000 COIN
  store.set("opendex.wallet", "Fake");
  let p = visit(); await sleep(30);
  await p.type("1"); p.btn(/^Buy COIN$/).click(); await sleep(10); // signed; Jupiter has not answered yet
  p = visit(); await sleep(30);
  assert.match(p.text(), /You hold 1K COIN/);
  jup.holdings = holds(1_000_000_000, 2_234_567_890); // the swap lands: 1 SOL spent, 1,234.56789 COIN bought
  answer({ status: "Success", signature: "S", code: 0, totalOutputAmount: "1234567890" }); await sleep(60);
  assert.match(p.text(), /Bought 1\.23K COIN/);
  assert.match(p.text(), /You hold 2\.23K COIN/, "beside 'Bought 1.23K COIN' the box still says: " + p.text().match(/You hold [^S]*/)?.[0]);
  p.btn(/^Sell$/).click(); p.btn(/^100%$/).click();
  assert.equal(p.input().value, "2234.56789", "Sell 100% fills in the balance from before the swap");
});

// The wallet is open; Esc closes the coin; the swap is sent and Jupiter can't say whether it landed. With no swap box on screen the warning
// waits in this page's memory for the next coin to be opened. A reload, or a link to /rules or /list (their own documents), drops it unseen.
test("a reload is held back while a swap that may have gone through has not been reported", async () => {
  let answer; jup.execute = new Promise((r) => { answer = r; });
  jup.holdings = holds(2_000_000_000, 0);
  store.set("opendex.wallet", "Fake");
  const p = visit(); await sleep(30);
  await p.type("1"); p.btn(/^Buy COIN$/).click(); await sleep(10);
  close();
  const leaving = () => { const e = new Event("beforeunload", { cancelable: true }); dispatchEvent(e); return e.defaultPrevented; };
  assert.ok(leaving(), "the wallet is open: leaving is held back");
  answer({ status: "Failed", code: -1000, error: "failed to land", signature: "S" }); await sleep(30);
  assert.ok(leaving(), "the page would reload without a word about a swap that may have moved 1 SOL");
});

// J and K open a coin a second. Every coin page reads the connected wallet at Jupiter twice (load(), then the first quote() starts a second
// read while the first is on its way). Jupiter's keyless limit is 30 requests a minute per visitor (swap.js), and quotes come out of the same
// 30: after 15 coins the swap box answers "Too many quotes" and nothing can be bought for up to a minute.
test("opening a coin reads the wallet once, so walking the list leaves requests for the quote", async () => {
  jup.holdings = holds(2_000_000_000, 0);
  store.set("opendex.wallet", "Fake");
  visit(); await sleep(40); jup.reads = 0; // connected
  for (let i = 0; i < 5; i++) { visit(); await sleep(40); }
  assert.ok(jup.reads <= 5, `5 coins walked, ${jup.reads} wallet reads at Jupiter`);
});
