// GeckoTerminal's free public API (candles and trades of a coin's biggest pool), read by the visitor's own browser while
// the indexer has no stream. Cloudflare's shared addresses are refused there, so the Worker can't ask on the visitor's
// behalf: it answers { via: "geckoterminal" } and api() in common.js comes here. Also the mapping the Worker's own
// attempt uses (src/keyless.js). Everything GeckoTerminal sends is untrusted text.
const G = "https://api.geckoterminal.com/api/v2/networks/solana/";
const WSOL = "So11111111111111111111111111111111111111112";
const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/, SIG = /^[1-9A-HJ-NP-Za-km-z]{64,90}$/;
export const RES = { "1m": ["minute", 1], "5m": ["minute", 5], "15m": ["minute", 15], "1h": ["hour", 1] };
const dec = (s) => { const n = typeof s === "string" ? Number.parseFloat(s) : NaN; return Number.isFinite(n) && n >= 0 ? n : null; }; // it sends numbers as strings
const address = (a) => (typeof a === "string" && ADDRESS.test(a) ? a : null);

export function candleRows(j) {
  const list = j?.data?.attributes?.ohlcv_list;
  if (!Array.isArray(list)) throw new Error("no candles");
  const rows = list.filter((r) => Array.isArray(r) && r.length >= 6 && r.slice(0, 6).every(Number.isFinite))
    .map(([t, o, h, l, c, v]) => [t, { t, o, h, l, c, v, buys: null, sells: null }]);
  return [...new Map(rows).values()].sort((a, b) => a.t - b.t); // newest first upstream; the chart needs ascending, one per bucket
}

/** GeckoTerminal's trades as ours, newest first. The side is read from which way the coin moved, whatever the pool calls its base. */
export function tradeRows(j, mint) {
  if (!Array.isArray(j?.data)) throw new Error("no trades");
  return j.data.map((d) => {
    const a = d?.attributes || {};
    const buy = a.to_token_address === mint;
    if (!buy && a.from_token_address !== mint) return null;
    const other = buy ? a.from_token_address : a.to_token_address;
    return {
      sig: typeof a.tx_hash === "string" && SIG.test(a.tx_hash) ? a.tx_hash : null, t: Math.floor(Date.parse(a.block_timestamp) / 1000) || null, side: buy ? "buy" : "sell",
      sol: other === WSOL ? dec(buy ? a.from_token_amount : a.to_token_amount) : null, // a USDC pool moves no SOL
      tokens: dec(buy ? a.to_token_amount : a.from_token_amount), priceUsd: dec(buy ? a.price_to_in_usd : a.price_from_in_usd),
      user: address(a.tx_from_address),
    };
  }).filter((x) => x && x.sig && x.t && x.user && x.tokens != null).sort((a, b) => b.t - a.t);
}

/** The coin's biggest pool (GeckoTerminal lists them biggest first), or null when it has none. */
export function poolRow(j) {
  if (!Array.isArray(j?.data)) throw new Error("no pools list");
  return address(j.data[0]?.attributes?.address);
}
export const urls = {
  pools: (mint) => `${G}tokens/${mint}/pools?page=1`,
  candles: (pool, mint, res) => { const [unit, n] = Object.hasOwn(RES, res) ? RES[res] : RES["1m"]; return `${G}pools/${pool}/ohlcv/${unit}?aggregate=${n}&limit=300&currency=usd&token=${mint}`; },
  trades: (pool, mint) => `${G}pools/${pool}/trades?token=${mint}`,
};

// ---------- the browser's side ----------
const held = new Map(); // url -> { at, v, p }
let restUntil = 0; // after a 429: its free limit is a handful of calls in 20 seconds
// One call at a time, 2.2 s apart (its documented limit is 30 a minute): six charts on one page fill in one by one instead of all being refused.
let GAP_MS = 2200, nextAt = 0;
const turn = () => { const now = performance.now(), wait = Math.max(0, nextAt - now); nextAt = Math.max(now, nextAt) + GAP_MS; return new Promise((ok) => setTimeout(ok, wait)); }; // the first call goes at once
/** tests only: the spacing, and a clean slate */
export const setGap = (ms) => { GAP_MS = ms; nextAt = restUntil = 0; held.clear(); };
/** One call per address per ttl. A refusal or failure gives the last good answer if there is one. */
function get(url, ttl, pick) {
  let e = held.get(url);
  if (!e) { held.set(url, (e = { at: 0 })); if (held.size > 60) held.delete(held.keys().next().value); }
  if (e.p) return e.p;
  const t = Date.now();
  if (e.v !== undefined && (t - e.at < ttl || t < restUntil)) return Promise.resolve(e.v);
  e.p = (async () => {
    try {
      await turn();
      if (Date.now() < restUntil) throw new Error("resting");
      const r = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(8000) });
      if (r.status === 429) restUntil = Date.now() + 20_000;
      if (!r.ok && r.status !== 404) throw new Error("HTTP " + r.status);
      e.v = pick(r.status === 404 ? { data: [] } : await r.json()); // 404: a coin it doesn't know
      e.at = Date.now();
    } catch (x) {
      if (e.v === undefined) { held.delete(url); throw new Error("The chart's data source is busy. Trying again."); }
    } finally { e.p = null; }
    return e.v;
  })();
  return e.p;
}

/** Answers /api/candles/<mint> or /api/trades/<mint> in the API's own shape. hint = the Worker's answer: { pool, creator } when it knows them. */
export async function viaGecko(path, hint = {}) {
  const u = new URL(path, "http://x"), [, , kind, mint] = u.pathname.split("/");
  if (!ADDRESS.test(mint || "")) throw new Error("That isn't a Solana address.");
  const pool = address(hint.pool) || await get(urls.pools(mint), 300_000, poolRow);
  if (kind === "candles") {
    const from = Number(u.searchParams.get("from")) || 0;
    const rows = pool ? await get(urls.candles(pool, mint, u.searchParams.get("res")), 15_000, candleRows) : [];
    return { candles: rows.filter((c) => c.t >= from), source: "geckoterminal" };
  }
  const maker = u.searchParams.get("maker"), dev = address(hint.creator);
  const all = pool ? await get(urls.trades(pool, mint), 10_000, (j) => tradeRows(j, mint)) : [];
  return { trades: all.filter((x) => !maker || x.user === maker).slice(0, 50).map((x) => ({ ...x, dev: dev ? x.user === dev : null })), source: "geckoterminal" }; // unknown creator = unknown, not "no"
}
