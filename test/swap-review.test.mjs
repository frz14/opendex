// From the money review of the swap panel, 2026-12-26: each test failed before its fix and names one finding.
// The panel runs for real against a stand-in for the few DOM calls it makes; the wallet and Jupiter are fakes, nothing is sent.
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
g.location = new URL("http://localhost/t/x");
g.document = { hidden: false, createElement: (t) => new Node_(t), addEventListener() {} };
Object.defineProperty(g, "localStorage", { configurable: true, value: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) } });
g.setInterval = () => 0; // common.js starts a clock on import, which would keep this process alive
const { swapPanel } = await import("../public/js/swap-panel.js");
const { wallets } = await import("../public/js/swap.js");
g.setInterval = interval;

const M = "9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump", A = "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg", B = "9PR7nCP9DpcUotnDPVLUBUZKu5WAYkwrCUx9wDnSpump";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const signed = [], listeners = [];
let signMs = 0;
const account = (address) => ({ address, chains: ["solana:mainnet"] });
const wallet = { name: "Fake", chains: ["solana:mainnet"], accounts: [], features: {
  "standard:connect": { connect: async (o) => ({ accounts: o?.silent ? [] : [account(A)] }) },
  "standard:events": { on: (_, f) => { listeners.push(f); return () => listeners.splice(listeners.indexOf(f), 1); } },
  "solana:signTransaction": { signTransaction: async ({ transaction }) => { signed.push(JSON.parse(new TextDecoder().decode(transaction))); await sleep(signMs); return [{ signedTransaction: new Uint8Array([1]) }]; } } } };
const switchTo = (address) => [...listeners].forEach((f) => f({ accounts: address ? [account(address)] : [] }));
const register = (w) => dispatchEvent(new CustomEvent("wallet-standard:register-wallet", { detail: (api) => api.register(w) }));
register(wallet);

const holds = (units, decimals = 6) => [200, { amount: "2000000000", tokens: { [M]: [{ amount: String(units), decimals }] } }], BUSY = [429, { code: 429 }];
/** jup.holdings(wallet) and jup.execute are [status, body] or a promise of one */
function jupiter({ holdings = () => holds(1000_000000), execute = [200, { status: "Success", signature: "S", code: 0, outputAmountResult: "42", totalOutputAmount: "42" }] } = {}) {
  g.fetch = async (url) => {
    const u = new URL(url), s = u.searchParams;
    const [status, body] = await (u.pathname.includes("/holdings/") ? holdings(u.pathname.split("/").pop()) : u.pathname.endsWith("/execute") ? execute
      : [200, { inputMint: s.get("inputMint"), outputMint: s.get("outputMint"), inAmount: s.get("amount"), outAmount: "1234567890", otherAmountThreshold: "1222222211", priceImpact: -0.05, taker: s.get("taker"), requestId: "r",
        transaction: s.get("taker") ? btoa(JSON.stringify({ sell: s.get("inputMint"), units: s.get("amount"), taker: s.get("taker") })) : null }]);
    return new Response(JSON.stringify(body), { status });
  };
}
const open_ = [];
function mount(decimals = 6) {
  const ctl = new AbortController(), box = swapPanel({ mint: M, symbol: "COIN", decimals: () => decimals, signal: ctl.signal }), btn = (t) => box.querySelectorAll("button").find((b) => b.textContent === t), input = box.querySelectorAll("input")[0];
  const p = { box, ctl, btn, input, go: box.querySelectorAll("button").find((b) => /Connect|Enter|Getting/.test(b.textContent)), text: () => box.textContent,
    connect: async () => { p.go.click(); await sleep(30); }, type: async (v) => { input.value = v; input.fire("input"); await sleep(400); } };
  open_.push(p);
  return p;
}
afterEach(async () => { signMs = 0; switchTo(null); for (const p of open_.splice(0)) { p.ctl.abort(); p.btn("vine…KPTg")?.click(); } await sleep(10); signed.length = listeners.length = 0; });

// The page can have the coin's decimals wrong. This coin has 5, not 6.
test("a sell is never signed in guessed decimals when the balance can't be read", async () => {
  jupiter({ holdings: () => BUSY });
  const p = mount(6);
  await p.connect(); p.btn("Sell").click(); await p.type("1000");
  p.go.click(); await sleep(30);
  assert.notEqual(signed[0]?.units, "1000000000", "typed 1000, signed 10,000 coins");
});

test("when the coin's real decimals arrive after the quote, the old quote can't be signed", async () => {
  let answer; jupiter({ holdings: () => new Promise((r) => { answer = r; }) });
  const p = mount(6);
  await p.connect(); p.btn("Sell").click(); await p.type("1000");
  answer(holds(50_000_00000n, 5)); await sleep(30);
  p.go.click(); await sleep(30);
  assert.ok(!signed.length || signed[0].units === "100000000", `typed 1000 = 100000000 units, signed ${signed[0]?.units}`);
});

test("after an account switch, the last account's balance is not used for the new one", async () => {
  jupiter({ holdings: (who) => (who === A ? holds(1000_000000) : BUSY) });
  const p = mount();
  await p.connect(); p.btn("Sell").click(); await sleep(20);
  switchTo(B); await sleep(30);
  p.btn("100%").click();
  assert.notEqual(p.input.value, "1000", "100% of B filled in A's balance");
  await p.type("3000");
  assert.doesNotMatch(p.go.textContent, /Not enough/);
});

test("leaving the page while the wallet is open doesn't lose the result", async () => {
  jupiter({ execute: [200, { status: "Failed", code: -1000, error: "failed to land", signature: "S" }] });
  const p = mount();
  await p.connect(); await p.type("1"); signMs = 100; p.go.click(); await sleep(10);
  p.ctl.abort(); const back = mount(); // another coin, then back
  await sleep(200);
  assert.equal(signed.length, 1);
  assert.match(back.text(), /gone through|View transaction/, "it may have landed, and the page says nothing: " + back.text());
});

test("a second swap can't start while the first is still open in the wallet", async () => {
  jupiter();
  const p = mount();
  await p.connect(); await p.type("1"); signMs = 900; p.go.click(); await sleep(10);
  p.ctl.abort(); const back = mount();
  await back.type("1"); back.go.click(); await sleep(30);
  assert.equal(signed.length, 1);
  await sleep(600);
});

test("a wallet that locks and unlocks can still swap, or is asked to connect again", async () => {
  jupiter();
  const p = mount();
  await p.connect(); switchTo(null); switchTo(A); await p.type("1");
  if (/Connect/.test(p.go.textContent)) return;
  p.go.click(); await sleep(30);
  assert.doesNotMatch(p.text(), /Cannot read properties/);
  assert.equal(signed.length, 1);
});

test("'Sold for' is what reached the wallet, after the fee", async () => {
  jupiter({ execute: [200, { status: "Success", signature: "S", code: 0, outputAmountResult: "2000000000", totalOutputAmount: "1949000000" }] });
  const p = mount();
  await p.connect(); p.btn("Sell").click(); await p.type("1000"); p.go.click(); await sleep(50);
  assert.match(p.text(), /Sold for 1\.95 SOL/);
});

test("a market maker's refusal is not reported as the user cancelling", async () => {
  jupiter({ execute: [200, { status: "Failed", code: -2004, error: "Swap rejected" }] });
  const p = mount();
  await p.connect(); await p.type("1"); p.go.click(); await sleep(50);
  assert.doesNotMatch(p.text(), /You cancelled/);
});

test("with the coin's decimals unknown, a buy shows no coin amount and a sell can't be quoted", async () => {
  jupiter({ holdings: () => BUSY });
  const p = mount(null);
  await p.connect(); await p.type("1");
  assert.doesNotMatch(p.text(), /1\.23|1,234|1234/);
  p.btn("Sell").click(); await p.type("1"); p.go.click(); await sleep(30);
  assert.equal(signed.length, 0);
});

// last: the broken wallet stays registered
test("one broken wallet extension doesn't hide the others or stop the coin page", () => {
  register({ name: "Broken", get chains() { throw new Error("broken wallet"); } });
  assert.equal(wallets().length, 1);
  assert.equal(wallets()[0].name, "Fake");
});
