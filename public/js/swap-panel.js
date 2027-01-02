// The swap box on a coin page: SOL to the coin and back. What it shows is the order it signs: the button signs the quote on
// screen, never a newer one, and quoting stops while the wallet is open.
import { $$, el, sample, amount, usd, sol, solMark, short, every, icon } from "./common.js";
import { SOL, SwapError, toUnits, fromUnits, getOrder, balances, swap } from "./swap.js";
import { me, onMe, leave, reconnect, connector } from "./wallet.js";
import site from "../opendex.config.js";

const QUOTE_MS = 10_000, OLD_MS = 25_000; // a quote older than this is not signed
// One swap at a time across every coin page. Its result goes to whichever swap box is on screen, or to the next one opened.
let open = false, tell = null, untold = null;
if (typeof window !== "undefined") addEventListener("beforeunload", (e) => { if (open || untold) e.preventDefault(); }); // a reload would lose the result, also one still waiting to be told
const said = (e) => (e instanceof SwapError ? e.message : e?.code === 4001 || /reject|cancel|denied|declin/i.test(e?.message || "") ? "You cancelled in your wallet. Nothing was swapped." : e?.message || "Something went wrong. Nothing was swapped.");
const tx = (sig) => el("a", { class: "lnk", href: "https://solscan.io/tx/" + sig, target: "_blank", rel: "noopener", text: "View transaction" });

/** decimals() is the coin's decimals, or null while nobody has read them: nothing is quoted or shown on a guess. */
export function swapPanel({ mint, symbol, decimals, signal }) {
  if (sample) return el("section", { class: "i-sec i-swap", id: "swap" }, el("p", { class: "i-note", text: "Swapping is off while this page shows sample data." }));
  if ([...symbol].length > 14) symbol = [...symbol].slice(0, 13).join("") + "…";
  let side = "buy", order = null, at = 0, worseAt = 0, held = null, busy = false, asking = null, quoteErr = "";
  const dec = () => held?.[mint]?.decimals ?? decimals() ?? null; // the chain's own number once a wallet is connected
  const inDec = () => (side === "buy" ? 9 : dec()), outDec = () => (side === "buy" ? dec() : 9);
  const units = () => (inDec() == null ? null : toUnits(input.value, inDec()));
  /** A sell needs the wallet's own word on the balance and decimals first. */
  const blind = () => side === "sell" && (dec() == null || (!!me.account && !held));
  const have = () => held && (held[side === "buy" ? SOL : mint]?.units ?? 0n);

  const seg = el("div", { class: "seg up-dn sw-side", role: "group", "aria-label": "Buy or sell" },
    [["buy", "Buy"], ["sell", "Sell"]].map(([v, t]) => el("button", { type: "button", "data-v": v, "aria-pressed": String(v === side), text: t })));
  const walletBtn = el("button", { class: "sw-me", type: "button", hidden: true, title: "Disconnect" });
  const input = el("input", { class: "input", inputmode: "decimal", autocomplete: "off", placeholder: "0", "aria-label": "Amount to swap" });
  const unit = el("span", { class: "sw-unit" }), chips = el("div", { class: "sw-chips" });
  const get = el("dd"), rows = el("dl", { class: "facts sw-facts", hidden: true });
  const go = el("button", { class: "btn sw-go", type: "button" });
  const hold = el("p", { class: "sw-hold", hidden: true }); // what this wallet has of the coin
  const note = el("p", { class: "i-note", role: "status", hidden: true });
  const say = (...kids) => { note.replaceChildren(...kids); note.hidden = !kids.length || !kids[0]; };
  const { pick, choose } = connector(say);
  const box = el("section", { class: "i-sec i-swap", id: "swap", "aria-label": "Swap" },
    el("div", { class: "i-row" }, seg, walletBtn),
    el("div", { class: "sw-in" }, input, unit), chips, rows, go, pick, note, hold,
    el("p", { class: "sw-by" }, "Signed in your wallet. ", el("a", { href: "https://jup.ag", target: "_blank", rel: "noopener", text: "Powered by Jupiter" })));

  function paint() {
    const u = units(), bal = have(), over = u != null && bal != null && u > bal;
    $$("button", seg).forEach((b) => { b.setAttribute("aria-pressed", String(b.dataset.v === side)); b.disabled = busy; });
    input.disabled = busy;
    $$("button", chips).forEach((b) => (b.disabled = busy || (side === "sell" && !bal)));
    unit.replaceChildren(side === "buy" ? solMark(12) : symbol);
    walletBtn.hidden = !me.account;
    if (me.account) walletBtn.textContent = short(me.account.address, 4);
    walletBtn.disabled = busy;
    const mine = me.account && held && dec() != null ? held[mint]?.units ?? 0n : null;
    hold.hidden = !(mine > 0n);
    if (mine > 0n) hold.replaceChildren("You hold ", el("b", { text: amount(Number(fromUnits(mine, dec()))) }), " ", symbol);

    rows.hidden = !order;
    const loss = order ? -Number(order.priceImpact || 0) : 0; // percent of value given up between what goes in and what comes out
    const worst = order ? 100 - (100 - loss) * Math.min(1, Number(order.otherAmountThreshold) / Number(order.outAmount)) : 0; // and if the price moves as far as the swap allows
    if (order) {
      const shown = (u) => (outDec() == null ? null : Number(fromUnits(u, outDec()))), out = shown(order.outAmount), min = shown(order.otherAmountThreshold);
      const coin = (n) => (n == null ? [symbol] : side === "buy" ? [amount(n), " ", symbol] : [sol(n), " ", solMark(11)]);
      const row = (label, title, ...v) => el("div", { title }, el("dt", { text: label }), el("dd", {}, ...v));
      get.replaceChildren(...coin(out), ...(order.outUsdValue ? [el("small", { text: usd(order.outUsdValue) })] : []));
      const net = ["signatureFee", "prioritizationFee", "rentFee"].reduce((n, k) => n + (order[k + "Payer"] === order.taker ? order[k + "Lamports"] || 0 : 0), 0) / 1e9; // someone else pays on a gasless swap
      rows.replaceChildren(...[
        el("div", { class: "sw-get" }, el("dt", { text: "You get about" }), get),
        order.transaction ? row("At least", "If the price moves past this before the swap lands, it fails and nothing is swapped.", ...coin(min)) : null,
        order.priceImpact == null ? row("Price impact", "Jupiter has no market price to compare this with.", el("span", { class: "down" }, "Not known")) : loss >= 1 ? row("Price impact", "How much of the value is lost to moving the price of a small pool.", el("span", { class: loss >= 5 ? "down" : "" }, "−" + loss.toFixed(1) + "%")) : null,
        row("Swap fee", "Already taken off the amount above.", (order.feeBps || 0) / 100 + "%"),
        order.transaction && net ? row("Network cost", "Paid to Solana. Part of it is rent for a new token account, which you get back when you close it.", sol(net), " ", solMark(11)) : null].filter(Boolean));
    }
    go.classList.toggle("ghost", !me.account);
    if (busy) return;
    const ready = !!order?.transaction && !over;
    go.disabled = me.account ? !ready : false;
    go.textContent = !me.account ? "Connect wallet" : blind() ? "Reading your balance…" : u == null ? "Enter an amount" : over ? `Not enough ${side === "buy" ? "SOL" : symbol}` : quoteErr ? "No price right now"
      : !order ? "Getting a price…" : !order.transaction ? order.errorMessage || "Can't swap this amount" : worst >= 10 ? `Swap anyway, could lose ${Math.round(worst)}%` : side === "buy" ? `Buy ${symbol}` : `Sell ${symbol}`;
  }

  async function quote() {
    if (busy) return;
    asking?.abort();
    if (me.account && !held) load(); // the last read failed
    const u = units();
    if (u == null || blind()) { order = null; quoteErr = ""; return paint(); }
    const my = (asking = new AbortController());
    try {
      const o = await getOrder({ sell: side === "buy" ? SOL : mint, buy: side === "buy" ? mint : SOL, units: u, taker: me.account?.address, ...site.swap, signal: my.signal });
      if (my.signal.aborted || busy) return;
      if (quoteErr) say(); // only its own message: what happened to the last swap stays until the next one starts
      if (order && BigInt(o.outAmount) * 100n < BigInt(order.outAmount) * 98n) worseAt = Date.now();
      order = o; at = Date.now(); quoteErr = "";
    } catch (e) {
      if (my.signal.aborted || busy) return;
      if (e.busy && order && Date.now() - at < OLD_MS) return; // keep the quote on screen; the next one is seconds away
      order = null; quoteErr = e.message;
      say(e.message);
    }
    paint();
  }
  let reading = null, again = false;
  /** Reads the wallet. One read at a time: walking from coin to coin must not use up Jupiter's small free limit. fresh = what is on its way may already be out of date. */
  async function load(fresh) {
    const who = me.account?.address;
    if (!who) return paint();
    if (reading === who) { again ||= !!fresh; return; }
    reading = who;
    let h;
    try { h = await balances(who, signal); } catch { h = null; /* asked again with the next quote */ }
    reading = null;
    if (again) { again = false; return load(); }
    if (!h || signal.aborted || who !== me.account?.address) return;
    held = h;
    // it may bring the coin's real decimals: the number in the box then means another amount than the one quoted
    if (!busy && units() != null && order?.inAmount !== String(units())) changed(); else paint();
  }
  /** Anything that changes the swap throws the old quote away at once, so it can't be signed. */
  let typing;
  const changed = (wait = 0, keep = false) => { asking?.abort(); if (!keep || quoteErr) say(); order = null; quoteErr = ""; paint(); clearTimeout(typing); typing = setTimeout(quote, wait); };
  function drawChips() {
    chips.replaceChildren(...(side === "buy" ? ["0.1", "0.5", "1"].map((v) => [v, v]) : [[25, "25%"], [50, "50%"], [100, "100%"]]).map(([v, t]) =>
      el("button", { type: "button", onclick: () => { input.value = side === "buy" ? v : fromUnits((have() * BigInt(v)) / 100n, dec()); changed(); } }, t)));
  }

  seg.addEventListener("click", (e) => { const v = e.target.closest("button")?.dataset.v; if (!v || v === side) return; side = v; input.value = ""; drawChips(); changed(); });
  input.addEventListener("input", () => { if (input.value.includes(",")) input.value = input.value.replace(",", "."); changed(350); }); // many phone keypads only have a comma
  input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !go.disabled) go.click(); });
  walletBtn.addEventListener("click", leave);

  go.addEventListener("click", async () => {
    if (!me.account) return choose();
    if (busy || !order?.transaction || Date.now() - worseAt < 700) return; // the price just got worse under the pointer
    if (open) return say("A swap is still open in your wallet. Finish or cancel it there first.");
    if (Date.now() - at > OLD_MS) return changed(); // the tab slept: get a new price first
    const mine = order, wallet = { ...me }, selling = side === "sell";
    if (mine.taker !== wallet.account.address || mine.inAmount !== String(units())) return changed();
    busy = open = true;
    asking?.abort();
    paint();
    go.disabled = true;
    go.textContent = "Waiting for your wallet…";
    say();
    let done = null;
    try {
      const r = await swap(mine, { ...wallet, onSigned: () => { go.textContent = "Swapping…"; } });
      const n = Number(fromUnits(r.totalOutputAmount || r.outputAmountResult || mine.outAmount, outDec() ?? 0)); // total is after fees: what reached the wallet
      input.value = "";
      done = [el("span", { html: icon("check", 14, 2) }), selling ? ` Sold for ${sol(n)} SOL. ` : ` Bought ${outDec() == null ? "" : amount(n) + " "}${symbol}. `, tx(r.signature)];
    } catch (e) {
      if (e.unknown) input.value = ""; // one more click must not swap twice
      done = e.unknown ? [`${e.message} It may still have gone through, so look at your wallet before you try again. `, e.signature ? tx(e.signature) : ""] : [said(e)];
    }
    busy = open = false;
    order = null;
    if (signal.aborted) return tell ? tell(...done) : void (untold = done);
    paint();
    load();
    await quote();
    say(...done);
  });

  onMe(() => { held = null; load(); changed(0, true); }, signal);
  signal.addEventListener("abort", () => { asking?.abort(); clearTimeout(typing); });
  reconnect(signal);
  drawChips();
  load();
  every(QUOTE_MS, quote, signal);
  // a swap that finished while another coin was open is told here, and changed this wallet: read it again
  const told = (...kids) => { say(...kids); held = null; load(true); };
  tell = told;
  signal.addEventListener("abort", () => { if (tell === told) tell = null; });
  if (untold) { const kids = untold; untold = null; told(...kids); }
  return box;
}
