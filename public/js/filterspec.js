// Every list filter, read by both the API (src/index.js, src/indexer.js) and the screener's panel, so they can't drift.
// Ranges go in the URL as min<Key> / max<Key>. w: measured over the chosen time window. signed: may be negative.
// A coin with no value for a range (not read yet, or not watched since launch) never passes that range.

export const GROUPS = [["metrics", "Metrics"], ["audit", "Audit"], ["socials", "Socials"]];

export const RANGES = [
  { g: "metrics", k: "Liq", label: "Liquidity", unit: "$", tip: "SOL in the curve or pool, both sides, in USD" },
  { g: "metrics", k: "Mcap", label: "Market cap", unit: "$" },
  { g: "metrics", k: "Vol", label: "Volume", unit: "$", w: true },
  { g: "metrics", k: "Net", label: "Net buying", unit: "$", w: true, signed: true, tip: "USD bought minus USD sold" },
  { g: "metrics", k: "Txns", label: "Trades", w: true },
  { g: "metrics", k: "Buys", label: "Buys", w: true },
  { g: "metrics", k: "Sells", label: "Sells", w: true },
  { g: "metrics", k: "Makers", label: "Traders", w: true, tip: "Wallets that traded. Unknown for windows the indexer hasn't watched in full" },
  { g: "metrics", k: "Change", label: "Change", unit: "%", w: true, signed: true },
  { g: "metrics", k: "Curve", label: "Curve progress", unit: "%", tip: "How far along its pump.fun bonding curve. Graduated coins are 100" },
  { g: "metrics", k: "Age", label: "Age", unit: "min", tip: "Minutes since the coin was created. 2h and 1d work too" },
  { g: "metrics", k: "Grad", label: "Graduated", unit: "min ago", tip: "Minutes since it left the bonding curve. 2h and 1d work too" },
  { g: "audit", k: "Top10", label: "Top 10 holders", unit: "%", tip: "Share of supply held by the 10 biggest wallets, curve and pool left out. Read in the background for coins on the lists, every hour" },
  { g: "audit", k: "Dev", label: "Dev holding", unit: "%", tip: "Share of supply the creator holds" },
  { g: "audit", k: "Snipers", label: "Snipers holding", unit: "%", tip: "Share of supply still held by wallets that bought in the first 15 seconds. Known for coins the indexer watched since launch" },
  { g: "audit", k: "Bot", label: "Bot volume", unit: "%", tip: "Share of volume from wallets that buy and sell the same amount over and over. Judged once a coin has traded 100 SOL" },
  { g: "audit", k: "DevCoins", label: "Dev's coins", tip: "Coins by this creator that traded in the last 7 days, this one included" },
  { g: "audit", k: "DevGrads", label: "Dev's graduated", tip: "How many of the creator's coins left the bonding curve" },
];

// On/off filters: ?<key>=1
export const FLAGS = [
  { g: "audit", k: "revoked", label: "Mint and freeze revoked", tip: "Nobody can mint more or freeze wallets" },
  { g: "socials", k: "social", label: "At least one social" },
  { g: "socials", k: "x", label: "Has X" },
  { g: "socials", k: "tg", label: "Has Telegram" },
  { g: "socials", k: "web", label: "Has a website" },
  { g: "socials", k: "original", label: "Original socials", tip: "No other coin uses the same X, Telegram or website link" },
  { g: "socials", k: "profile", label: "Signed profile", tip: "The creator or a holder signed a profile here" },
  { g: null, k: "suspect", label: "Show likely fakes" },
];

// One-of choices: ?<key>=<value>
export const CHOICES = [
  { g: "metrics", k: "launch", label: "Launched on", options: [["", "Any"], ["pump", "pump.fun"], ["other", "Other"]] },
  { g: "metrics", k: "venue", label: "Trading on", options: [["", "Any"], ["curve", "Curve"], ["amm", "PumpSwap"]] },
];

// Keyword lists, comma-separated, matched against name and symbol
export const WORDS = [{ k: "q", label: "Search keywords" }, { k: "ex", label: "Exclude keywords" }];

const MAX_WORDS = 10;
const LIMIT = 1e15;

/** URLSearchParams -> filter object. The API and the screener both read the URL through this. */
export function parseFilters(q) {
  const f = {};
  for (const r of RANGES) for (const side of ["min", "max"]) {
    const raw = q.get(side + r.k);
    const n = raw === null || raw.trim() === "" ? NaN : Number(raw);
    if (Number.isFinite(n)) f[side + r.k] = Math.min(LIMIT, Math.max(r.signed ? -LIMIT : 0, n));
  }
  for (const x of FLAGS) if (q.get(x.k) === "1") f[x.k] = true;
  for (const c of CHOICES) { const v = q.get(c.k); if (v && c.options.some(([o]) => o && o === v)) f[c.k] = v; }
  for (const w of WORDS) {
    const list = String(q.get(w.k) || "").toLowerCase().split(",").map((s) => s.trim().slice(0, 32)).filter(Boolean).slice(0, MAX_WORDS);
    if (list.length) f[w.k] = list;
  }
  return f;
}

/** filter object -> URLSearchParams entries, in a stable order */
export function filterQuery(f, u = new URLSearchParams()) {
  for (const w of WORDS) if (f[w.k]?.length) u.set(w.k, f[w.k].join(","));
  for (const r of RANGES) for (const side of ["min", "max"]) if (f[side + r.k] != null) u.set(side + r.k, String(f[side + r.k]));
  for (const c of CHOICES) if (f[c.k]) u.set(c.k, f[c.k]);
  for (const x of FLAGS) if (f[x.k]) u.set(x.k, "1");
  return u;
}

/** How many filters are on, per group and in all ("suspect" counts in all only). */
export function countFilters(f) {
  const n = { all: 0 };
  const add = (g) => { n.all++; if (g) n[g] = (n[g] || 0) + 1; };
  for (const w of WORDS) if (f[w.k]?.length) add(null);
  for (const r of RANGES) if (f["min" + r.k] != null || f["max" + r.k] != null) add(r.g);
  for (const c of CHOICES) if (f[c.k]) add(c.g);
  for (const x of FLAGS) if (f[x.k]) add(x.g);
  return n;
}

// How each range reads a coin summary (row, window, now). null = unknown, which never passes.
export const GET = {
  Liq: (r) => r.liqUsd, Mcap: (r) => r.mcapUsd, Vol: (r, w) => r.vol[w], Net: (r, w) => r._buyVol[w] - r._sellVol[w],
  Txns: (r, w) => r.txns[w].buys + r.txns[w].sells, Buys: (r, w) => r.txns[w].buys, Sells: (r, w) => r.txns[w].sells, Makers: (r, w) => r.makers[w],
  Change: (r, w) => r.change[w], Curve: (r) => r.curvePct, Age: (r, w, t) => (r.createdAt ? (t - r.createdAt) / 60 : null),
  Grad: (r, w, t) => (r.completedAt ? (t - r.completedAt) / 60 : null), Top10: (r) => r.top10Pct, Dev: (r) => r.devPct, Snipers: (r) => r.sniperPct,
  Bot: (r) => r.botPct, DevCoins: (r) => r.devCoins, DevGrads: (r) => r.devGrads,
};
const FLAG_OK = {
  revoked: (r) => r.revoked === true, profile: (r) => r.profile,
  social: (r) => !!(r.links && (r.links.x || r.links.telegram || r.links.website)), x: (r) => !!r.links?.x, tg: (r) => !!r.links?.telegram, web: (r) => !!r.links?.website,
  original: (r) => r.originalLinks === true && !!(r.links.x || r.links.telegram || r.links.website),
};

/** (row) => does it pass every filter in f. The API and the sample data both filter with this. */
export function matcher(f, window, now) {
  const ranges = RANGES.map((s) => [GET[s.k], f["min" + s.k], f["max" + s.k]]).filter(([, lo, hi]) => lo != null || hi != null);
  const flags = FLAGS.filter((x) => f[x.k] && FLAG_OK[x.k]).map((x) => FLAG_OK[x.k]);
  return (r) => {
    for (const [get, lo, hi] of ranges) { const v = get(r, window, now); if (v == null || !(lo == null || v >= lo) || !(hi == null || v <= hi)) return false; }
    for (const ok of flags) if (!ok(r)) return false;
    if (f.venue && (f.venue === "curve") !== (r.source === "pump" && !r.complete)) return false;
    if (f.launch && (f.launch === "pump") !== (r.source === "pump")) return false;
    if (!f.q && !f.ex) return true;
    const hay = ((r.name || "") + " " + (r.symbol || "")).toLowerCase();
    return !(f.q && !f.q.some((w) => hay.includes(w))) && !f.ex?.some((w) => hay.includes(w));
  };
}

// ---------- one-tap filters above each list ----------
const Q = {
  organic: { label: "Few bots", set: { maxBot: 20 }, tip: "At most 20% of the volume is wallets trading back and forth with themselves. Judged once a coin has traded 100 SOL" },
  spread: { label: "Spread holders", set: { maxTop10: 25 }, tip: "The 10 biggest wallets hold 25% of the supply or less, leaving out the curve and pool" },
  snipers: { label: "Few snipers", set: { maxSnipers: 5 }, tip: "Wallets that bought in the first 15 seconds still hold 5% or less. Known for coins watched since launch" },
  dev: { label: "Dev under 5%", set: { maxDev: 5 }, tip: "The creator holds 5% of the supply or less" },
  social: { label: "Has socials", set: { social: true }, tip: "It links an X account, a Telegram or a website" },
  liq: { label: "$25K+ liquidity", set: { minLiq: 25000 }, tip: "Enough in the pool to sell a normal position without crashing the price" },
  buying: { label: "More buying", set: { minNet: 1 }, tip: "More USD bought than sold in the chosen window" },
  day: { label: "Under a day old", set: { maxAge: 1440 }, tip: "Created in the last 24 hours" },
  close: { label: "Over 80% there", set: { minCurve: 80 }, tip: "More than 80% of the bonding curve is sold" },
  hour: { label: "In the last hour", set: { maxGrad: 60 }, tip: "Left the bonding curve in the last 60 minutes" },
};
export const QUICK = {
  trending: [Q.organic, Q.spread, Q.dev, Q.liq, Q.buying, Q.day, Q.social],
  new: [Q.social, Q.dev, Q.snipers, Q.buying, Q.organic],
  graduating: [Q.close, Q.dev, Q.spread, Q.snipers, Q.buying, Q.social],
  graduated: [Q.hour, Q.liq, Q.organic, Q.spread, Q.buying, Q.social],
  gainers: [Q.liq, Q.organic, Q.spread, Q.day, Q.buying],
};
export const isOn = (f, quick) => Object.entries(quick.set).every(([k, v]) => f[k] === v);

/** "10K", "2.5M", "2h": a filter's number the way people type it. */
export function fmtIn(r, n) {
  if (r.unit === "min" || r.unit === "min ago") return n && n % 1440 === 0 ? n / 1440 + "d" : n && n % 60 === 0 ? n / 60 + "h" : String(n);
  const a = Math.abs(n);
  return (n < 0 ? "-" : "") + (a >= 1e9 && a % 1e7 === 0 ? a / 1e9 + "B" : a >= 1e6 && a % 1e4 === 0 ? a / 1e6 + "M" : a >= 1e3 && a % 10 === 0 ? a / 1e3 + "K" : a);
}
/** The filters that are on, in words, each with the keys that switch it off. Ones a lit quick filter already says are left out. */
export function describe(f, windowLabel, tab) {
  const said = new Set((QUICK[tab] || []).filter((x) => isOn(f, x)).flatMap((x) => Object.keys(x.set))), out = [];
  const add = (keys, text) => { if (!keys.every((k) => said.has(k))) out.push({ keys, text }); };
  if (f.q) add(["q"], "Name has " + f.q.join(" or "));
  if (f.ex) add(["ex"], "Not " + f.ex.join(", "));
  for (const c of CHOICES) if (f[c.k]) add([c.k], `${c.label} ${c.options.find(([v]) => v === f[c.k])[1]}`);
  for (const r of RANGES) {
    const lo = f["min" + r.k], hi = f["max" + r.k];
    if (lo == null && hi == null) continue;
    const time = r.unit?.startsWith("min"), unit = (n) => (r.unit === "$" ? (n < 0 ? "-$" + fmtIn(r, -n) : "$" + fmtIn(r, n)) : fmtIn(r, n) + (r.unit === "%" ? "%" : time && /\d$/.test(fmtIn(r, n)) ? "m" : ""));
    add([lo != null && "min" + r.k, hi != null && "max" + r.k].filter(Boolean),
      `${r.label}${r.w ? " " + windowLabel : ""} ${lo != null && hi != null ? unit(lo) + " to " + unit(hi) : lo != null ? (time ? "over " : "from ") + unit(lo) : (time ? "under " : "up to ") + unit(hi)}`);
  }
  for (const x of FLAGS) if (f[x.k] && x.k !== "suspect") add([x.k], x.label);
  return out;
}
