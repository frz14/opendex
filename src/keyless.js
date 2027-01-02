// Answers for when the indexer has no live stream: the same JSON shapes, from Jupiter's Tokens API V2 (lite-api.jup.ag) and
// GeckoTerminal's public API, ranked and hidden by the same rules. No key. Everything they send is untrusted text.
import { WINDOWS } from "./agg.js";
import { WSOL } from "./decode.js";
import { cleanMeta, linkKey } from "./chain.js";
import { bondingCurve } from "./pda.js";
import { listed, trendScore, compareRank, suspectSelf, tickerOwners } from "./rules.js";
import { matcher } from "../public/js/filterspec.js";
import { visible, tickerKey } from "../public/js/text.js";
import { candleRows, tradeRows, poolRow, urls } from "../public/js/gecko.js";
export { candleRows, tradeRows };

const JUP = "https://lite-api.jup.ag/tokens/v2/";
const GECKO = "https://api.geckoterminal.com/api/v2/networks/solana/";
const PRICE = `https://lite-api.jup.ag/price/v3?ids=${WSOL}`;
const TTL = { list: 15_000, search: 30_000, coin: 10_000, candles: 10_000, trades: 5_000, pool: 120_000, sol: 60_000 };
const IV = { m5: "5m", h1: "1h", h6: "6h", h24: "24h" };
const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
// GeckoTerminal's free API refused a 6th call in 23 s (1 January 2027). Refreshing what we already hold gets 3 calls a
// minute; the rest stay free for coins nobody has opened yet.
const GECKO_REFRESHES = 3;

export class Unavailable extends Error {
  constructor() { super("Live data is busy right now. Try again in a few seconds."); }
}

// All per Worker isolate.
const cache = new Map(); // url -> { at, v, p, since }
const paused = new Map(); // host -> ms until it may be asked again, after a 429
const known = new Map(); // mint -> what the copy rule needs, for every coin judged lately
const seen = new Map(); // mint -> Jupiter's token, for the coin page, images and the creator's trades
let geckoCalls = []; // start times in the last minute

export function reset() { cache.clear(); paused.clear(); known.clear(); seen.clear(); geckoCalls = []; }

function keep(map, key, value, max) {
  map.delete(key);
  map.set(key, value);
  if (map.size > max) map.delete(map.keys().next().value);
  return value;
}

/** How long a 429 asks us to stay away: Jupiter says when its window resets, GeckoTerminal says nothing useful. */
function pause(h) {
  const reset = Number(h.get("x-ratelimit-reset"));
  return Math.min(60_000, Math.max(1000, reset ? reset * 1000 - Date.now() : Number(h.get("retry-after")) * 1000 || 15_000));
}

/** One upstream call per URL per ttl, however many people ask. On failure the last good answer, else Unavailable.
 *  pick turns the JSON into what we keep, and throws when it isn't the shape we expect. */
function get(url, ttl, pick) {
  const t = Date.now();
  const e = cache.get(url) || keep(cache, url, { at: -Infinity }, 200);
  const held = () => (e.v !== undefined ? Promise.resolve(e.v) : Promise.reject(new Unavailable()));
  // On its way: hand out the answer we hold, or share the call. One older than 9 s was cut off with its request.
  if (e.p && t - e.since < 9000) return e.v !== undefined ? held() : e.p;
  const host = new URL(url).host;
  if (t - e.at < ttl || t < (paused.get(host) || 0)) return held();
  if (url.startsWith(GECKO)) {
    geckoCalls = geckoCalls.filter((x) => x > t - 60_000);
    // over budget: a pool address keeps; candles and trades go stale, so the caller sends the visitor's browser instead
    if (e.v !== undefined && geckoCalls.length >= GECKO_REFRESHES) return ttl >= 60_000 ? held() : Promise.reject(new Unavailable());
    geckoCalls.push(t);
  }
  e.since = t;
  e.p = (async () => {
    try {
      const r = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(8000) });
      if (r.status === 429) paused.set(host, Date.now() + pause(r.headers));
      if (r.status === 403) paused.set(host, Date.now() + 600_000); // this address is blocked there: don't keep knocking
      if (!r.ok && r.status !== 404) throw new Error(`HTTP ${r.status}`);
      e.v = pick(r.status === 404 ? { data: [] } : await r.json()); // GeckoTerminal: 404 = a coin it doesn't know
      keep(cache, url, e, 200);
    } catch (x) {
      console.warn("keyless", host, x.message);
    }
    e.at = Date.now(); // a failure waits out the ttl too
    e.p = null;
    return held();
  })();
  return e.p;
}

// ---------- mapping: pure ----------
const num = (x) => (Number.isFinite(x) ? x : null);
const pos = (x) => (Number.isFinite(x) && x >= 0 ? x : null);
const count = (x) => Math.min(1e12, Math.floor(pos(x) ?? 0));
const secs = (iso) => Math.floor(Date.parse(iso) / 1000) || null;
const address = (a) => (typeof a === "string" && ADDRESS.test(a) ? a : null);
const https = (u) => (typeof u === "string" && u.length <= 500 && u.startsWith("https://") ? u : null);
const text = (s, max) => (typeof s === "string" ? [...visible(s.replace(/\p{Cc}/gu, " "))].slice(0, max).join("") : "") || null;
const isPump = (t) => t.launchpad === "pump.fun";

/** A Jupiter token as a coin summary. Fields starting with _ feed the rules and filters, and are stripped before sending.
 *  What Jupiter can't say is null. solUsd 0 = unknown: then nothing is listed. */
export function coinSummary(t, solUsd, profiled = new Set()) {
  const pump = isPump(t), complete = !!(t.graduatedPool || t.graduatedAt);
  const price = pos(t.usdPrice), liq = pos(t.liquidity), a = t.audit || {};
  const change = {}, vol = {}, txns = {}, makers = {}, _buyVol = {}, _sellVol = {};
  for (const w of Object.keys(WINDOWS)) {
    const s = t["stats" + IV[w]];
    // No block: unknown. NaN fails every filter and goes out as null. Inside a block Jupiter leaves out what is zero.
    const n = (x) => (s ? pos(x) ?? 0 : NaN);
    change[w] = num(s?.priceChange);
    makers[w] = pos(s?.numTraders);
    _buyVol[w] = n(s?.buyVolume);
    _sellVol[w] = n(s?.sellVolume);
    vol[w] = s ? _buyVol[w] + _sellVol[w] : null;
    txns[w] = { buys: n(s?.numBuys), sells: n(s?.numSells) };
  }
  const lamports = (usd) => (solUsd > 0 && usd > 0 ? Math.min(Number.MAX_SAFE_INTEGER, Math.round((usd / solUsd) * 1e9)) : 0);
  // Jupiter's liquidity counts both sides, as ours does; the rules want one side.
  const rs = { vol1h: lamports(vol.h1), buys1h: count(txns.h1.buys), sells1h: count(txns.h1.sells), liq: lamports(liq / 2) };
  const links = Object.fromEntries(cleanMeta({ twitter: t.twitter, telegram: t.telegram, website: t.website }).links.map((x) => [x.kind, linkKey(x.url)]));
  const mintLive = !!t.mintAuthority || a.mintAuthorityDisabled === false, freezeLive = !!t.freezeAuthority || a.freezeAuthorityDisabled === false;
  return {
    mint: t.id, name: text(t.name, 64), symbol: text(t.symbol, 32), image: https(t.icon), source: pump ? "pump" : "pumpswap", complete,
    createdAt: secs(t.createdAt) ?? secs(t.firstPool?.createdAt), firstSeen: null,
    priceSol: price != null && solUsd > 0 ? price / solUsd : null, priceUsd: price, mcapUsd: pos(t.fdv ?? t.mcap), // ours is total supply x price
    // On the curve Jupiter counts virtual SOL, which nobody put in: not shown. The rules still get it (_liq).
    liqUsd: pump && !complete ? null : liq,
    decimals: Number.isInteger(t.decimals) && t.decimals >= 0 && t.decimals <= 18 ? t.decimals : null,
    change, vol, txns, score: trendScore(rs), listed: listed(rs), profile: profiled.has(t.id), makers,
    curvePct: complete ? 100 : null, top10Pct: pos(a.topHoldersPercentage), devPct: pos(a.devBalancePercentage), sniperPct: null, botPct: null,
    devCoins: pos(a.devMints), devGrads: pos(a.devMigrations),
    revoked: mintLive || freezeLive ? false : pump || (a.mintAuthorityDisabled && a.freezeAuthorityDisabled) ? true : null,
    links: { x: links.twitter || null, telegram: links.telegram || null, website: links.website || null },
    originalLinks: null, spark: [], completedAt: complete ? secs(t.graduatedAt) : undefined,
    _rules: rs, _liq: liq, _buyVol, _sellVol,
  };
}

/** The fake-coin filter and the copy rule, as Indexer.buildSums applies them. */
function judge(rows) {
  for (const r of rows) {
    r.suspect = suspectSelf({ ...r, liqUsd: r._liq });
    keep(known, r.mint, { mint: r.mint, symbol: r.symbol, liqUsd: r._liq, suspect: [...r.suspect] }, 2000);
  }
  const owners = tickerOwners(known.values());
  for (const r of rows) {
    const owner = owners.get(tickerKey(r.symbol));
    if (owner && owner !== r.mint) { r.suspect.push("copy"); r.copyOf = owner; }
  }
  return rows;
}

const strip = (s) => Object.fromEntries(Object.entries(s).filter(([k, v]) => k[0] !== "_" && v !== undefined));
const rowsOf = (list, solUsd, gap) => judge([...new Map(list.map((t) => [t.id, t])).values()].map((t) => coinSummary(t, solUsd, gap.profiled)));

// ---------- upstream ----------
const tokenList = (j) => {
  if (!Array.isArray(j)) throw new Error("not a list");
  return j.filter((t) => t && address(t.id));
};
async function tokens(path, ttl) {
  const list = await get(JUP + path, ttl, tokenList);
  for (const t of list) keep(seen, t.id, t, 1000);
  return list;
}
/** The coins the tabs are ranked from: Jupiter's trending and most traded for the window. One of the two is enough. */
async function pool(window) {
  const got = await Promise.allSettled(["toptrending", "toptraded"].map((c) => tokens(`${c}/${IV[window]}?limit=100`, TTL.list)));
  if (got.every((g) => g.status === "rejected")) throw got[0].reason;
  return got.flatMap((g) => g.value || []);
}
/** SOL in USD: the indexer's own reading, else one from Jupiter. */
const solPrice = async (gap) => gap.solUsd > 0 ? gap.solUsd : get(PRICE, TTL.sol, (j) => {
  const p = j?.[WSOL]?.usdPrice;
  if (!(p > 0)) throw new Error("no price");
  return p;
}).catch(() => 0);
/** The coin's biggest pool on GeckoTerminal, or null when it has none. */
const poolOf = (mint) => get(urls.pools(mint), TTL.pool, poolRow);

// ---------- answers ----------
// gap = what the indexer still knows: { solUsd, profiled: Set of mints with a profile, profile: this coin's, or null }.

/** Indexer.list() from Jupiter's lists. */
export async function list({ tab = "trending", window = "h24", limit = 50, offset = 0, filters: f = {}, mints = null }, gap) {
  const t = Math.floor(Date.now() / 1000), solUsd = await solPrice(gap), meta = { solUsd, updatedAt: t, source: "jupiter" };
  if (mints) {
    const found = new Map();
    for (let i = 0; i < mints.length; i += 100) for (const x of await tokens("search?query=" + mints.slice(i, i + 100).join(","), TTL.list)) found.set(x.id, x);
    // pump.fun coins only, here as in every list: anything else would also enter the copy rule and hide real coins with its ticker
    const coins = judge(mints.map((m) => found.get(m)).filter((x) => x && isPump(x)).map((x) => coinSummary(x, solUsd, gap.profiled))).map(strip);
    return { coins, total: coins.length, ...meta };
  }
  if (tab === "graduating") return { coins: [], total: 0, of: 0, hidden: 0, needsIndexer: true, ...meta }; // nobody gives curve progress
  let src = tab === "new" ? await tokens("recent", TTL.list) : await pool(window);
  if (tab === "graduated") src = src.concat(await tokens("recent", TTL.list).catch(() => []));
  let rows = rowsOf(src.filter(isPump), solUsd, gap);
  if (tab === "trending") rows = rows.filter((r) => r.listed).sort((a, b) => compareRank({ mint: a.mint, stats: a._rules }, { mint: b.mint, stats: b._rules }));
  else if (tab === "new") rows = rows.filter((r) => r.createdAt && r.priceUsd != null).sort((a, b) => b.createdAt - a.createdAt || (a.mint < b.mint ? -1 : 1));
  else if (tab === "volume") rows.sort((a, b) => (b.vol[window] ?? -1) - (a.vol[window] ?? -1));
  else if (tab === "gainers") rows = rows.filter((r) => r.listed && r.change[window] != null).sort((a, b) => b.change[window] - a.change[window]);
  else if (tab === "graduated") rows = rows.filter((r) => r.complete).sort((a, b) => (b.completedAt || 0) - (a.completedAt || 0) || (a.mint < b.mint ? -1 : 1));
  const ok = matcher(f, window, t), out = rows.filter((r) => (f.suspect || !r.suspect.length) && ok(r));
  const hidden = f.suspect ? 0 : rows.reduce((n, r) => n + (r.suspect.length > 0), 0);
  return { coins: out.slice(offset, offset + limit).map(strip), total: out.length, of: rows.length - hidden, hidden, ...meta };
}

/** pump.fun coins only: the ones the filter trusts first, then the most liquid. */
export async function search(q, gap) {
  q = String(q || "").trim().slice(0, 64);
  if (!q) return { coins: [], source: "jupiter" };
  const solUsd = await solPrice(gap);
  let found;
  try { found = await tokens("search?query=" + encodeURIComponent(q), TTL.search); } catch (e) {
    // Jupiter is busy (its free limit is 5 calls in 10 seconds): the coins already on our lists can still be found
    const s = q.toLowerCase();
    found = e instanceof Unavailable ? [...seen.values()].filter((t) => t.id === q || String(t.symbol || "").toLowerCase().startsWith(s) || String(t.name || "").toLowerCase().startsWith(s)) : [];
    if (!found.length) throw e;
  }
  const rows = rowsOf(found.filter(isPump), solUsd, gap)
    .sort((a, b) => (a.suspect.length > 0) - (b.suspect.length > 0) || (b._liq ?? 0) - (a._liq ?? 0));
  return { coins: rows.slice(0, 20).map(strip), source: "jupiter" };
}

// the same words as Indexer.coin()
function why(id, s) {
  const usd = (n) => "$" + (n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? Math.round(n / 1e3) + "K" : Math.round(n));
  return {
    seeded: "Its pool holds more than half the supply, so whoever made the pool seeded it. Fake copies are made this way.",
    dust: s.vol.h1 > 20_000 && s._liq < 2_000 ? `${usd(s.vol.h1)} traded in the last hour on ${usd(s._liq)} of liquidity: bots trading with themselves.`
      : `Its pool holds only ${usd(s._liq || 0)}, so its price and market cap mean nothing.`,
    wash: `${(s.txns.h1.buys + s.txns.h1.sells).toLocaleString("en-US")} trades in the last hour from only ${s.makers.h1} wallets.`,
    copy: "Another coin with this ticker has more liquidity. This one may be a copy.",
    holders: `Its 10 biggest holders own ${Math.round(s.top10Pct)}% of the supply, not counting the curve or pool.`,
  }[id];
}

/** Indexer.coin() from one Jupiter search, or null when Jupiter doesn't know the mint. */
export async function coin(mint, gap) {
  const solUsd = await solPrice(gap);
  let t;
  try { t = (await tokens("search?query=" + mint, TTL.coin)).find((x) => x.id === mint); }
  catch (e) { t = seen.get(mint); if (!t) throw e; } // what a list said about it is better than nothing
  if (!t || !isPump(t)) return null; // not ours to show, and it must not reach the copy rule
  const s = judge([coinSummary(t, solUsd, gap.profiled)])[0];
  const mintAuthority = address(t.mintAuthority), freezeAuthority = address(t.freezeAuthority), dev = address(t.dev), a = t.audit || {};
  const flags = [];
  if (mintAuthority || a.mintAuthorityDisabled === false) flags.push({ id: "mintAuthority", level: "warn", text: "Mint authority is live: more supply can be minted." });
  if (freezeAuthority || a.freezeAuthorityDisabled === false) flags.push({ id: "freezeAuthority", level: "warn", text: "Freeze authority is live: holders' tokens can be frozen." });
  if (!gap.profile) flags.push({ id: "noProfile", level: "info", text: "No signed profile yet." });
  if (s.createdAt > Date.now() / 1000 - 3600) flags.push({ id: "new", level: "info", text: "Created less than an hour ago." });
  for (const id of s.suspect) flags.push({ id, level: "warn", text: why(id, s), ...(id === "copy" ? { copyOf: s.copyOf } : {}) });
  const stats = Object.fromEntries(Object.keys(WINDOWS).map((w) => [w, { buys: s.txns[w].buys, sells: s.txns[w].sells, buyVolUsd: s._buyVol[w], sellVolUsd: s._sellVol[w], makers: s.makers[w], buyers: null, sellers: null }]));
  return {
    coin: {
      ...strip(s), stats, supply: s.decimals != null && pos(t.totalSupply) != null ? Math.round(t.totalSupply * 10 ** s.decimals) : null,
      creator: dev, origCreator: dev, updateAuthority: null, mintAuthority, freezeAuthority, pool: address(t.graduatedPool),
      curve: s.source === "pump" ? bondingCurve(mint) : null, reservesSol: null,
    },
    profile: gap.profile ?? null, flags, source: "jupiter",
  };
}

// GeckoTerminal refuses Cloudflare's shared addresses most of the time. When it does, the answer says so and the visitor's
// browser asks it directly (public/js/gecko.js), with the pool and creator we already know.
const askThere = (mint, empty) => (e) => {
  if (!(e instanceof Unavailable)) throw e;
  const t = seen.get(mint);
  return { ...empty, source: "jupiter", via: "geckoterminal", pool: address(t?.graduatedPool), creator: address(t?.dev) };
};

/** 300 candles of the coin's biggest pool. GeckoTerminal doesn't split them into buys and sells. */
export async function candles(mint, res, from) {
  try {
    const p = await poolOf(mint);
    const rows = p ? await get(urls.candles(p, mint, res), TTL.candles, candleRows) : [];
    return { candles: rows.filter((c) => c.t >= (Number(from) || 0)), source: "jupiter" };
  } catch (e) { return askThere(mint, { candles: [] })(e); }
}

export async function trades(mint, maker = null) {
  try {
    const p = await poolOf(mint);
    const all = p ? await get(urls.trades(p, mint), TTL.trades, (j) => tradeRows(j, mint)) : [];
    const dev = seen.get(mint)?.dev; // unknown creator = unknown, not "no"
    return { trades: all.filter((x) => !maker || x.user === maker).slice(0, 50).map((x) => ({ ...x, dev: dev ? x.user === dev : null })), source: "jupiter" };
  } catch (e) { return askThere(mint, { trades: [] })(e); }
}

/** The icon of a coin we have already answered about, for /api/image. */
export const imageUrl = (mint) => https(seen.get(mint)?.icon);
