// Swaps without a server: Jupiter finds the route and builds the transaction, the user's own wallet signs it, Jupiter sends it.
// No key, no custody, no dependency, and nothing here touches the page, so it works under any front end (js/swap-panel.js is ours).
// API: developers.jup.ag/docs/swap, read 2026-12-26. Keyless, 30 requests a minute per visitor. Its terms ask for a visible "Powered by Jupiter".
import { b64encode, b64decode } from "./bytes.js";

const JUP = "https://api.jup.ag";
export const SOL = "So11111111111111111111111111111111111111112";

// ---------- amounts: whole base units as BigInt, so nothing is rounded on the way to a signature ----------
/** "1.5" with 9 decimals -> 1500000000n. null for anything that isn't a plain positive amount ("1,5" is refused, not guessed). */
export function toUnits(text, decimals) {
  const m = /^(\d*)(?:\.(\d*))?$/.exec(String(text).trim());
  if (!m || (m[2] || "").length > decimals) return null;
  const n = BigInt((m[1] || "0") + (m[2] || "").padEnd(decimals, "0"));
  return n > 0n ? n : null;
}
/** 1500000000n with 9 decimals -> "1.5" */
export function fromUnits(units, decimals) {
  const s = String(units).padStart(decimals + 1, "0"), cut = s.length - decimals, part = s.slice(cut).replace(/0+$/, "");
  return s.slice(0, cut) + (part && "." + part);
}

// ---------- Jupiter ----------
export class SwapError extends Error {
  /** unknown = the swap may have gone through, so nobody should be told to simply try again */
  constructor(message, { unknown = false, signature = null, busy = false } = {}) { super(message); Object.assign(this, { unknown, signature, busy }); }
}

async function jup(path, init) {
  let r;
  try { r = await fetch(JUP + path, init); } catch (e) { if (e.name === "AbortError") throw e; throw new SwapError("Can't reach Jupiter. Check your connection."); }
  const body = await r.json().catch(() => null);
  if (r.status === 429) throw new SwapError("Too many quotes from this connection. Wait a few seconds.", { busy: true });
  if (!r.ok || !body) throw new SwapError(/not a valid token mint|not tradable/i.test(body?.error) ? "Jupiter can't trade this coin yet." : body?.error || `Jupiter answered ${r.status}.`);
  return body;
}

/**
 * A quote, and with `taker` the transaction for it. sell/buy are mints, units is a BigInt of the coin sold.
 * order.transaction is null without a taker, and "" when Jupiter can't build one (order.errorMessage says why).
 */
export async function getOrder({ sell, buy, units, taker, referralAccount, feeBps, signal }) {
  const q = new URLSearchParams({ inputMint: sell, outputMint: buy, amount: String(units) });
  if (taker) q.set("taker", taker);
  if (referralAccount && feeBps) { q.set("referralAccount", referralAccount); q.set("referralFee", String(feeBps)); }
  if (!referralAccount !== !feeBps) console.warn("Swap fee is off: opendex.config.js needs both referralAccount and feeBps.");
  const o = await jup("/swap/v2/order?" + q, { signal });
  if (o.inputMint !== sell || o.outputMint !== buy || o.inAmount !== String(units) || (taker && o.taker !== taker) || !/^[1-9]\d*$/.test(o.outAmount) || !/^\d+$/.test(o.otherAmountThreshold)) throw new SwapError("Jupiter answered for a different swap. Try again.");
  if (referralAccount && feeBps && o.feeBps < feeBps) console.warn("Jupiter didn't apply your swap fee. Your referral account needs a token account for", o.feeMint);
  return o;
}

/** { [mint]: { units: BigInt, decimals } } for a wallet, SOL under SOL. Wrapped SOL is apart, in [SOL].wrapped: a swap can't spend it. */
export async function balances(wallet, signal) {
  const h = await jup("/ultra/v1/holdings/" + wallet, { signal });
  const out = { [SOL]: { units: BigInt(h.amount), decimals: 9 } };
  for (const [mint, accounts] of Object.entries(h.tokens || {})) {
    if (mint === SOL) { out[SOL].wrapped = accounts.reduce((n, a) => n + (a.isFrozen ? 0n : BigInt(a.amount)), 0n); continue; } // not what a swap spends
    out[mint] = { units: accounts.reduce((n, a) => n + (a.isFrozen ? 0n : BigInt(a.amount)), 0n), decimals: accounts[0].decimals };
  }
  return out;
}

// Codes that mean the transaction never reached the chain. Any other failure may have, so it is reported as unknown.
const NOT_SENT = new Set([-1, -2, -3, -1002, -1003, -1004, -2002, -2003, -2004]);
/** Sends a signed order. Resolves only when Jupiter saw it succeed on chain; throws SwapError otherwise. */
export async function execute(order, signedBytes, wait = 1500) {
  const init = { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ signedTransaction: b64encode(signedBytes), requestId: order.requestId, lastValidBlockHeight: order.lastValidBlockHeight }) };
  for (let i = 0; ; i++) {
    let r, body;
    try { r = await fetch(JUP + "/swap/v2/execute", { ...init, signal: AbortSignal.timeout(45_000) }); body = await r.json(); } catch { r = body = null; }
    if (body?.status === "Success" && body.signature) return body;
    if (body && NOT_SENT.has(body.code)) {
      // an earlier try whose answer was lost may still have been sent
      if (i) throw new SwapError("The swap was sent, but its result didn't come back.", { unknown: true, signature: body.signature });
      throw new SwapError(body.code === -2003 ? "The price expired before you signed. Nothing was swapped." : `Jupiter refused it: ${body.error || "no reason given"}. Nothing was swapped.`);
    }
    if (body?.status === "Failed" || i === 2) throw new SwapError(body?.error ? `Jupiter reported: ${body.error}.` : "The swap was sent, but its result didn't come back.", { unknown: true, signature: body?.signature });
    await new Promise((done) => setTimeout(done, wait)); // the same signed transaction can only land once, so sending it again is safe
  }
}

/** Signs exactly this order in the wallet, then sends it. */
export async function swap(order, { wallet, account, onSigned }) {
  if (!order.transaction) throw new SwapError(order.errorMessage || "Jupiter couldn't build this swap.");
  const [out] = await wallet.features["solana:signTransaction"].signTransaction({ account, transaction: b64decode(order.transaction), chain: "solana:mainnet" });
  onSigned?.();
  return execute(order, out.signedTransaction);
}

// ---------- wallets: the Wallet Standard, which Phantom, Solflare, Backpack and the rest announce themselves through ----------
const found = new Set(), watchers = new Set();
const usable = (w) => { try { return !!(w.chains.includes("solana:mainnet") && w.features["standard:connect"] && w.features["solana:signTransaction"]); } catch { return false; } }; // a broken extension must not take the page down
const register = (...ws) => { ws.forEach((w) => found.add(w)); watchers.forEach((f) => f()); return () => ws.forEach((w) => found.delete(w)); };
if (typeof window !== "undefined") {
  const api = Object.freeze({ register });
  addEventListener("wallet-standard:register-wallet", (e) => { try { e.detail(api); } catch { /* one broken wallet must not hide the rest */ } });
  dispatchEvent(new CustomEvent("wallet-standard:app-ready", { detail: api }));
}
/** Every installed wallet that can sign a Solana transaction. */
export const wallets = () => [...found].filter(usable);
export const onWallets = (fn, signal) => { watchers.add(fn); signal?.addEventListener("abort", () => watchers.delete(fn)); };
const mainnet = (accounts) => accounts?.find((a) => !a.chains?.length || a.chains.includes("solana:mainnet")) || null;
/** Asks the wallet for an account. silent = only if it already trusts this site, without a prompt. */
export async function connect(wallet, silent = false) {
  const r = await wallet.features["standard:connect"].connect(silent ? { silent } : undefined);
  return mainnet(r?.accounts) || mainnet(wallet.accounts);
}
/** Calls fn(account or null) when the user switches account or disconnects in the wallet. Returns the unsubscribe. */
export const onAccount = (wallet, fn) => wallet.features["standard:events"]?.on("change", (c) => { if (c.accounts) fn(mainnet(c.accounts)); }) || (() => {});
