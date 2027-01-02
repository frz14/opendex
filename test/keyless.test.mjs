// Keyless answers (src/keyless.js): same shapes as the indexer, our rules, one upstream call for everyone, and nothing
// from outside is trusted. Fixtures are trimmed from real answers of 1 January 2027.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeIndexer, mockFetch, addr, WSOL } from "./review-helpers.mjs";
const K = await import("../src/keyless.js");
const { default: worker } = await import("../src/index.js");

const fixture = (f) => JSON.parse(readFileSync(new URL(`fixtures/keyless-${f}.json`, import.meta.url)));
const [NEET, LM, FRONTIER, CURVE, BARE] = fixture("tokens");
const GECKO = fixture("gecko");
const GAP = { solUsd: 100, profiled: new Set(), profile: null };
const wire = (v) => JSON.parse(JSON.stringify(v)); // what a client gets

// a graduated pump.fun coin, listed with an hourly score of isqrt(vol) x trades
const tok = (n, o = {}) => ({
  id: addr(n), name: "Coin " + n, symbol: "C" + n, decimals: 6, totalSupply: 1e9, launchpad: "pump.fun", usdPrice: 0.001, mcap: 1e6, liquidity: 50_000,
  graduatedPool: addr(n + 100), graduatedAt: "2027-01-01T00:00:00Z", createdAt: "2026-12-31T00:00:00Z",
  stats1h: { priceChange: 1, buyVolume: 500, sellVolume: 500, numBuys: 50, numSells: 50, numTraders: 60 },
  audit: { mintAuthorityDisabled: true, freezeAuthorityDisabled: true, topHoldersPercentage: 10 }, ...o,
});
const hour = (o) => ({ priceChange: 1, buyVolume: 500, sellVolume: 500, numBuys: 50, numSells: 50, numTraders: 60, ...o });

let net, feed, down, clock, realNow;
beforeEach(() => {
  K.reset();
  realNow = Date.now;
  clock = realNow();
  Date.now = () => clock;
  down = null;
  feed = { trending: [], traded: [], recent: [], pools: GECKO.pools, ohlcv: GECKO.ohlcv, trades: GECKO.trades };
  net = mockFetch((url) => {
    const failed = down?.(url);
    if (failed) return failed;
    const u = new URL(url);
    if (u.pathname.startsWith("/price/")) return { [WSOL]: { usdPrice: 100 } };
    if (u.pathname.includes("/toptrending/")) return feed.trending;
    if (u.pathname.includes("/toptraded/")) return feed.traded;
    if (u.pathname.endsWith("/recent")) return feed.recent;
    if (u.pathname.endsWith("/search")) {
      const q = u.searchParams.get("query"), all = [...feed.trending, ...feed.traded, ...feed.recent];
      return all.filter((t) => q.split(",").includes(t.id) || t.symbol?.toLowerCase() === q.toLowerCase());
    }
    if (u.pathname.includes("/ohlcv/")) return feed.ohlcv;
    if (u.pathname.endsWith("/trades")) return feed.trades;
    if (u.pathname.endsWith("/pools")) return feed.pools;
    throw new Error("unexpected " + url);
  });
});
afterEach(() => { net.restore(); Date.now = realNow; });
const later = (ms) => { clock += ms; };
const symbols = (r) => r.coins.map((c) => c.symbol);
const boom = () => new Response("nope", { status: 500 });

test("a Jupiter token becomes the indexer's coin summary, field for field", async () => {
  const { ix } = await makeIndexer();
  const mint = addr(21), t = Math.floor(clock / 1000);
  ix.addTrade({ sig: "s", slot: 1, t, mint, side: "buy", sol: 1e9, tokens: 1e12, reserveSol: 30e9, reserveTokens: 1e15, liqSol: 30e9, user: addr(80), creator: null, source: "pump", pool: null });
  ix.sql.exec("UPDATE coins SET complete = 1, completed_at = ? WHERE mint = ?", t, mint);
  ix.coins.delete(mint);
  const ours = ix.list({ mints: [mint] }).coins[0];
  feed.recent = [tok(1)];
  const theirs = (await K.list({ mints: [addr(1)] }, GAP)).coins[0];
  assert.deepEqual(Object.keys(theirs).sort(), Object.keys(ours).sort());
  for (const k of ["change", "vol", "txns", "makers"]) assert.deepEqual(Object.keys(theirs[k]), Object.keys(ours[k]), k);
});

test("mapping a real graduated coin: units, windows, audit", () => {
  const s = wire(K.coinSummary(NEET, 59.3, new Set([NEET.id])));
  assert.equal(s.source, "pump");
  assert.equal(s.complete, true);
  assert.equal(s.curvePct, 100);
  assert.equal(s.priceUsd, NEET.usdPrice);
  assert.equal(s.priceSol, NEET.usdPrice / 59.3);
  assert.equal(s.mcapUsd, NEET.fdv);
  assert.equal(s.liqUsd, NEET.liquidity);
  assert.equal(s.createdAt, Date.parse("2025-04-27T00:31:59Z") / 1000);
  assert.equal(s.completedAt, Date.parse("2025-04-27T00:58:11Z") / 1000);
  assert.equal(s.change.h1, NEET.stats1h.priceChange);
  assert.equal(s.vol.h24, NEET.stats24h.buyVolume + NEET.stats24h.sellVolume);
  assert.deepEqual(s.txns.m5, { buys: 23, sells: 14 });
  assert.equal(s.makers.h6, 372);
  assert.equal(s.top10Pct, NEET.audit.topHoldersPercentage);
  assert.equal(s.devPct, NEET.audit.devBalancePercentage);
  assert.equal(s.devCoins, 18);
  assert.equal(s.devGrads, 5);
  assert.equal(s.revoked, true);
  assert.equal(s.profile, true);
  assert.equal(s.listed, true);
  assert.ok(s.score > 0);
  assert.deepEqual([s.sniperPct, s.botPct, s.originalLinks, s.firstSeen, s.spark], [null, null, null, null, []]);
  const lm = K.coinSummary(LM, 59.3);
  assert.deepEqual(lm.links, { x: "https://x.com/theblueprint99/status/2139056024250188076", telegram: null, website: "https://sir.computer" });
});

test("on the curve Jupiter's virtual liquidity is not shown, and what it doesn't say is null", () => {
  const s = wire(K.coinSummary(CURVE, 59.3));
  assert.deepEqual([s.complete, s.curvePct, s.liqUsd, "completedAt" in s], [false, null, null, false]);
  const bare = wire(K.coinSummary(BARE, 59.3)); // no stats blocks at all
  assert.deepEqual([bare.vol.h1, bare.txns.h1, bare.change.h1, bare.makers.h1, bare.priceUsd, bare.priceSol], [null, { buys: null, sells: null }, null, null, null, null]);
  assert.equal(bare.listed, false);
  // inside a block Jupiter leaves zeros out
  assert.deepEqual(K.coinSummary(tok(1, { stats1h: { buyVolume: 5, numBuys: 1 } }), 100).txns.h1, { buys: 1, sells: 0 });
});

test("a busy curve coin is judged on the virtual figure, not on the blank we show", async () => {
  feed.recent = [tok(1, { graduatedAt: null, graduatedPool: null, liquidity: 5_000, stats1h: hour({ buyVolume: 30_000 }) })];
  const [c] = (await K.list({ tab: "new" }, GAP)).coins;
  assert.deepEqual([c.liqUsd, c.suspect], [null, []]);
});

test("no SOL price: nothing is listed or priced in SOL", () => {
  const s = K.coinSummary(tok(1), 0);
  assert.deepEqual([s.listed, s.score, s.priceSol], [false, 0, null]);
});

test("trending and gainers: pump.fun only, listed only, ranked by our rules", async () => {
  feed.trending = [
    tok(1, { stats1h: hour({ priceChange: 50 }) }),
    tok(3, { stats1h: hour({ numBuys: 5, numSells: 5 }) }), // 10 trades: under the bar
    tok(4, { launchpad: "met-dbc" }),
  ];
  feed.traded = [tok(2, { stats1h: hour({ buyVolume: 2000, sellVolume: 2000, priceChange: 5 }) }), tok(1, { stats1h: hour({ priceChange: 50 }) })];
  const r = await K.list({ tab: "trending", window: "h1" }, GAP);
  assert.deepEqual(symbols(r), ["C2", "C1"]);
  assert.deepEqual([r.total, r.of, r.hidden, r.source, r.solUsd], [2, 2, 0, "jupiter", 100]);
  assert.deepEqual(symbols(await K.list({ tab: "gainers", window: "h1" }, GAP)), ["C1", "C2"]);
  assert.deepEqual(symbols(await K.list({ tab: "volume", window: "h1" }, GAP))[0], "C2");
});

test("new is newest first; graduated takes recent too, newest graduation first; graduating needs the indexer", async () => {
  feed.trending = [tok(1, { graduatedAt: "2027-01-01T01:00:00Z" }), tok(2, { graduatedAt: "2027-01-01T03:00:00Z" })];
  feed.recent = [tok(3, { graduatedAt: "2027-01-01T02:00:00Z", createdAt: "2027-01-01T00:00:00Z" }), tok(4, { graduatedAt: null, graduatedPool: null, createdAt: "2027-01-01T00:10:00Z" })];
  assert.deepEqual(symbols(await K.list({ tab: "new" }, GAP)), ["C4", "C3"]);
  assert.deepEqual(symbols(await K.list({ tab: "graduated" }, GAP)), ["C2", "C3", "C1"]);
  const before = net.calls.length;
  const g = await K.list({ tab: "graduating" }, GAP);
  assert.deepEqual([g.coins, g.total, g.needsIndexer, g.source], [[], 0, true, "jupiter"]);
  assert.equal(net.calls.length, before);
});

test("copy rule: one coin per ticker, the most liquid; the rest only with suspect=1", async () => {
  feed.trending = [tok(1, { symbol: "PNUT", liquidity: 20_000 }), tok(2, { symbol: "$pnut\u200b", liquidity: 90_000 })];
  const r = await K.list({ tab: "trending" }, GAP);
  assert.deepEqual(r.coins.map((c) => c.mint), [addr(2)]);
  assert.deepEqual([r.of, r.hidden], [1, 1]);
  const all = await K.list({ tab: "trending", filters: { suspect: true } }, GAP);
  const copy = all.coins.find((c) => c.mint === addr(1));
  assert.deepEqual([copy.suspect, copy.copyOf, all.hidden], [["copy"], addr(2), 0]);
});

test("the list filters apply, and an unknown value never passes one", async () => {
  feed.trending = [tok(1, { name: "Dog" }), tok(2, { name: "Cat", graduatedAt: null, graduatedPool: null })];
  feed.recent = [tok(3, { stats1h: undefined })];
  assert.deepEqual(symbols(await K.list({ tab: "trending", filters: { q: ["cat"] } }, GAP)), ["C2"]);
  assert.deepEqual(symbols(await K.list({ tab: "trending", filters: { minLiq: 1 } }, GAP)), ["C1"]); // C2 is on the curve: liquidity unknown
  assert.deepEqual((await K.list({ tab: "new", window: "h1", filters: { minTxns: 0 } }, GAP)).total, 0);
  assert.deepEqual((await K.list({ tab: "new", window: "h1", filters: { minNet: -10 } }, GAP)).total, 0);
});

test("mints: asked order, unknown ones skipped, likely fakes kept", async () => {
  feed.recent = [tok(1), tok(2, { audit: { topHoldersPercentage: 90 } })];
  const r = await K.list({ mints: [addr(2), addr(9), addr(1)] }, GAP);
  assert.deepEqual(r.coins.map((c) => c.mint), [addr(2), addr(1)]);
  assert.deepEqual(r.coins[0].suspect, ["holders"]);
  assert.equal(net.calls.length, 1);
});

test("search: pump.fun only, coins the filter trusts first, then the most liquid", async () => {
  feed.recent = [tok(1, { symbol: "DOG", liquidity: 5_000, audit: {} }), tok(2, { symbol: "dog", liquidity: 70_000 }), tok(3, { symbol: "dog", launchpad: "met-dbc", liquidity: 1e6 })];
  const r = await K.search("dog", GAP);
  assert.deepEqual(r.coins.map((c) => c.mint), [addr(2), addr(1)]);
  assert.equal(r.source, "jupiter");
  assert.deepEqual(await K.search("  ", GAP), { coins: [], source: "jupiter" });
  assert.equal(net.calls.length, 1);
});

test("the coin page: stats, raw supply, pool, curve, creator and flags from the audit", async () => {
  feed.recent = [tok(1, { dev: addr(7), mintAuthority: addr(8), audit: { freezeAuthorityDisabled: true, topHoldersPercentage: 60 } })];
  const { coin, profile, flags, source } = wire(await K.coin(addr(1), GAP));
  assert.equal(source, "jupiter");
  assert.equal(profile, null);
  assert.deepEqual([coin.supply, coin.creator, coin.origCreator, coin.mintAuthority, coin.freezeAuthority, coin.pool, coin.reservesSol], [1e15, addr(7), addr(7), addr(8), null, addr(101), null]);
  assert.equal(typeof coin.curve, "string");
  assert.equal(coin.revoked, false);
  assert.deepEqual(coin.stats.h1, { buys: 50, sells: 50, buyVolUsd: 500, sellVolUsd: 500, makers: 60, buyers: null, sellers: null });
  assert.deepEqual(flags.map((f) => f.id), ["mintAuthority", "noProfile", "holders"]);
  assert.equal(await K.coin(addr(9), GAP), null);
});

test("a coin page over the limit falls back to what a list said", async () => {
  feed.trending = [tok(1)];
  await K.list({ tab: "trending" }, GAP);
  down = (url) => url.includes("/search") && new Response("slow down", { status: 429 });
  assert.equal((await K.coin(addr(1), GAP)).coin.symbol, "C1");
});

test("candles: the biggest pool, ascending, from= honoured, no buy/sell split", async () => {
  const mint = NEET.id;
  const { candles, source } = await K.candles(mint, "1h", null);
  assert.equal(source, "jupiter");
  assert.equal(candles.length, 5);
  assert.ok(candles.every((c, i) => !i || c.t > candles[i - 1].t));
  const [t, o, h, l, c, v] = GECKO.ohlcv.data.attributes.ohlcv_list[0];
  assert.deepEqual(candles.at(-1), { t, o, h, l, c, v, buys: null, sells: null });
  assert.match(net.calls.at(-1).url, new RegExp(`pools/${GECKO.pools.data[0].attributes.address}/ohlcv/hour\\?aggregate=1&limit=300&currency=usd&token=${mint}$`));
  assert.equal((await K.candles(mint, "1h", candles[3].t)).candles.length, 2);
  await K.candles(mint, "constructor", 0);
  assert.match(net.calls.at(-1).url, /ohlcv\/minute\?aggregate=1&/);
  assert.deepEqual(K.candleRows({ data: { attributes: { ohlcv_list: [[1, "2", 3, 4, 5, 6], null, [60, 1, 1, 1, 1, 1], [60, 2, 2, 2, 2, 2]] } } }).map((x) => x.o), [2]);
});

test("trades: side from where the coin went, SOL only against SOL, newest first, maker filter", async () => {
  const mint = NEET.id;
  const { trades } = await K.trades(mint);
  assert.deepEqual(trades.map((x) => x.side), ["sell", "buy", "buy", "sell"]);
  assert.ok(trades.every((x, i) => !i || x.t <= trades[i - 1].t));
  const raw = GECKO.trades.data[0].attributes;
  assert.deepEqual(trades[0], { sig: raw.tx_hash, t: Date.parse(raw.block_timestamp) / 1000, side: "sell", sol: Number(raw.to_token_amount), tokens: Number(raw.from_token_amount), priceUsd: Number(raw.price_from_in_usd), user: raw.tx_from_address, dev: null });
  assert.equal((await K.trades(mint, raw.tx_from_address)).trades.every((x) => x.user === raw.tx_from_address), true);
  const usdc = { data: [{ attributes: { ...raw, to_token_address: addr(3) } }] };
  assert.equal(K.tradeRows(usdc, mint)[0].sol, null);
  assert.deepEqual(K.tradeRows({ data: [{ attributes: { ...raw, tx_hash: "<script>" } }, { attributes: { ...raw, from_token_address: addr(3) } }, null] }, mint), []);
});

test("trades mark the creator once we know who it is", async () => {
  const raw = GECKO.trades.data[0].attributes;
  feed.recent = [{ ...NEET, dev: raw.tx_from_address }];
  await K.coin(NEET.id, GAP);
  const { trades } = await K.trades(NEET.id);
  assert.equal(trades[0].dev, true);
  assert.ok(trades.some((x) => x.dev === false));
});

test("no pool yet: empty chart and trades", async () => {
  down = (url) => url.includes("/pools?") && new Response("{}", { status: 404 });
  assert.deepEqual((await K.candles(addr(1), "1m")).candles, []);
  assert.deepEqual((await K.trades(addr(1))).trades, []);
});

test("one upstream call however many ask, until the ttl runs out", async () => {
  feed.trending = [tok(1)];
  await Promise.all(Array.from({ length: 20 }, () => K.list({ tab: "trending", window: "h1" }, GAP)));
  await K.list({ tab: "gainers", window: "h1" }, GAP);
  await K.list({ tab: "volume", window: "h1" }, GAP);
  assert.equal(net.calls.length, 2);
  later(16_000);
  await K.list({ tab: "trending", window: "h1" }, GAP);
  assert.equal(net.calls.length, 4);
});

test("upstream down: the last good answer, else Unavailable, and no hammering", async () => {
  down = boom;
  await assert.rejects(K.list({ tab: "new" }, GAP), K.Unavailable);
  await assert.rejects(K.list({ tab: "new" }, GAP), K.Unavailable);
  assert.equal(net.calls.length, 1, "a failure waits out the ttl too");
  later(16_000);
  down = null;
  feed.recent = [tok(1)];
  await K.list({ tab: "new" }, GAP);
  for (const failure of [boom, () => { throw new TypeError("network"); }, () => ({ not: "a list" })]) {
    later(16_000);
    down = failure;
    assert.deepEqual(symbols(await K.list({ tab: "new" }, GAP)), ["C1"]);
  }
});

test("one of the two trending lists is enough", async () => {
  feed.traded = [tok(1)];
  down = (url) => url.includes("/toptrending/") && boom();
  assert.deepEqual(symbols(await K.list({ tab: "trending" }, GAP)), ["C1"]);
});

test("after a 429 nothing is asked until the window resets", async () => {
  feed.recent = [tok(1)];
  down = () => new Response("", { status: 429, headers: { "x-ratelimit-reset": String(Math.ceil(clock / 1000) + 8) } });
  await assert.rejects(K.list({ tab: "new" }, GAP), K.Unavailable);
  down = null;
  await assert.rejects(K.search("dog", GAP), K.Unavailable);
  assert.equal(net.calls.length, 1);
  later(10_000);
  await K.search("cat", GAP);
  assert.equal(net.calls.length, 2);
});

test("GeckoTerminal: refreshes stop at 3 calls a minute, a new coin still gets through", async () => {
  await K.candles(addr(1), "1m"); // pools + candles
  await K.trades(addr(1)); // 3rd call
  later(11_000);
  assert.equal((await K.candles(addr(1), "1m")).via, "geckoterminal", "over budget: the browser is sent there, not handed old candles");
  assert.equal((await K.trades(addr(1))).via, "geckoterminal");
  assert.equal(net.calls.length, 3);
  await K.candles(addr(2), "1m");
  assert.equal(net.calls.length, 5);
});

test("untrusted text: invisible characters, links, images and ids", async () => {
  const evil = tok(1, { name: "Good\u200b\u202e\n\u0007Name" + "x".repeat(500), symbol: "\u3164", icon: "javascript:alert(1)", website: "javascript:alert(1)", twitter: "http://x.com/a", telegram: "https://evil.test/t", usdPrice: "1", liquidity: -5, decimals: 99 });
  const s = K.coinSummary(evil, 100);
  assert.ok(s.name.startsWith("Good  Name") && s.name.length === 64, JSON.stringify(s.name));
  assert.deepEqual([s.symbol, s.image, s.priceUsd, s.decimals], [null, null, null, null]);
  assert.deepEqual(s.links, { x: null, telegram: null, website: null });
  assert.equal(K.coinSummary(tok(1, { liquidity: 1e300, stats1h: hour({ buyVolume: 1e300, numBuys: 1e300 }) }), 100).listed, true, "huge numbers are capped, not thrown on");
  feed.recent = [{ ...tok(2), id: "../../x" }, null, tok(3, { icon: "https://img.test/a.png" })];
  assert.deepEqual(symbols(await K.list({ tab: "new" }, GAP)), ["C3"]);
  assert.equal(K.imageUrl(addr(3)), "https://img.test/a.png");
  feed.pools = { data: [{ attributes: { address: "../../../simple/price" } }] };
  assert.deepEqual((await K.candles(addr(3), "1m")).candles, []);
  assert.ok(net.calls.every((c) => !c.url.includes("simple/price")));
});

const connected = (ix, secs) => { ix.h.connected = true; ix.h.connectedAt = Math.floor(clock / 1000) - secs; };

test("live = a URL and a stream at least 2 minutes old", async () => {
  const { ix } = await makeIndexer();
  assert.equal(ix.isLive(), false);
  connected(ix, 60);
  assert.equal(ix.isLive(), false);
  connected(ix, 120);
  assert.equal(ix.isLive(), true);
  assert.equal(ix.health().source, "indexer");
  ix.h.connected = false;
  assert.equal(ix.health().source, "jupiter");
  const none = (await makeIndexer({ SOLANA_RPC_URL: "" })).ix;
  connected(none, 500);
  assert.equal(none.isLive(), false);
});

test("reading a list or a coin while not live still wakes the stream", async () => {
  const { ix } = await makeIndexer({ STREAM_IDLE_MIN: "5" });
  await ix.read("candles", addr(1), "1m", 0);
  assert.equal(ix.askedAt, 0);
  const r = await ix.read("list", {});
  assert.equal(r.own, undefined);
  assert.equal(r.gap.solUsd, 100);
  assert.equal(ix.askedAt, Math.floor(clock / 1000));
});

async function site() {
  const { ix } = await makeIndexer();
  const env = { INDEXER: { idFromName: () => "main", get: () => ix } };
  const get = async (path) => {
    const r = await worker.fetch(new Request("https://dex.test" + path), env, { waitUntil() {} });
    return { status: r.status, body: await r.json() };
  };
  return { ix, get };
}

test("the Worker answers from outside while the indexer is not live, and says so", async () => {
  feed.trending = [tok(1)];
  const { get } = await site();
  const coins = await get("/api/coins?tab=trending&window=h1");
  assert.deepEqual([coins.status, coins.body.source, coins.body.coins.length], [200, "jupiter", 1]);
  for (const path of [`/api/coins?mints=${addr(1)}`, "/api/search?q=c1", `/api/coin/${addr(1)}`, `/api/candles/${addr(1)}`, `/api/trades/${addr(1)}`, "/api/health"]) {
    const r = await get(path);
    assert.deepEqual([r.status, r.body.source], [200, "jupiter"], path);
  }
  for (const path of [`/api/holders/${addr(1)}`, `/api/traders/${addr(1)}`]) {
    const r = await get(path);
    assert.equal(r.status, 503, path);
    assert.match(r.body.error, /need the live indexer/);
  }
  assert.equal((await get(`/api/coin/${addr(9)}`)).status, 404);
  assert.equal((await get("/api/candles")).status, 400);
});

test("upstream down with nothing held is a 503 with a plain message, never a 500", async () => {
  down = boom;
  const { get } = await site();
  for (const path of ["/api/coins", "/api/search?q=a", `/api/coin/${addr(1)}`]) {
    const r = await get(path);
    assert.equal(r.status, 503, path);
    assert.match(r.body.error, /Try again/);
  }
  // charts and trades have somewhere else to go: the visitor's browser asks GeckoTerminal itself
  for (const path of [`/api/candles/${addr(1)}`, `/api/trades/${addr(1)}`]) { const r = await get(path); assert.deepEqual([r.status, r.body.via], [200, "geckoterminal"], path); }
});

test("a live indexer answers itself, and nothing is asked outside", async () => {
  const { ix, get } = await site();
  connected(ix, 300);
  for (const path of ["/api/coins", "/api/search?q=a", `/api/candles/${addr(1)}`, `/api/trades/${addr(1)}`, "/api/health"]) assert.equal((await get(path)).body.source, "indexer", path);
  assert.equal((await get(`/api/coin/${addr(1)}`)).status, 404);
  assert.equal((await get(`/api/traders/${addr(1)}`)).status, 404);
  assert.equal(net.calls.length, 0);
});

test("when GeckoTerminal refuses the Worker, the answer sends the visitor's browser there with what we know", async () => {
  K.reset();
  const real = globalThis.fetch;
  globalThis.fetch = async (u) => (String(u).includes("geckoterminal") ? new Response("", { status: 403 }) : real(u));
  try {
    const c = await K.candles(addr(7), "5m", null), t = await K.trades(addr(7));
    assert.deepEqual([c.candles, c.via, t.trades, t.via], [[], "geckoterminal", [], "geckoterminal"]);
    assert.equal(c.pool, null, "a coin nobody asked about yet has no pool to pass on");
  } finally { globalThis.fetch = real; }
});

test("the browser's own GeckoTerminal reads: the API's shapes, one call per address, the last good answer when refused", async () => {
  const { viaGecko, setGap } = await import("../public/js/gecko.js");
  setGap(0);
  const real = globalThis.fetch, calls = [], mint = GECKO.trades.data[0].attributes.from_token_address, dev = GECKO.trades.data[0].attributes.tx_from_address;
  let refuse = false;
  globalThis.fetch = async (u) => { calls.push(String(u)); if (refuse) return new Response("", { status: 429 }); const p = new URL(u).pathname; return Response.json(p.endsWith("/pools") ? GECKO.pools : p.endsWith("/trades") ? GECKO.trades : GECKO.ohlcv); };
  try {
    const a = await viaGecko(`/api/candles/${mint}?res=1h`, {});
    assert.equal(a.candles.length, 5);
    assert.ok(a.candles.every((c, i) => !i || c.t > a.candles[i - 1].t));
    const b = await viaGecko(`/api/candles/${mint}?res=1h&from=${a.candles[3].t}`, {});
    assert.equal(b.candles.length, 2);
    assert.equal(calls.length, 2, "pools once, candles once");
    const t = await viaGecko(`/api/trades/${mint}`, { creator: dev });
    assert.equal(t.trades[0].dev, true);
    assert.equal(calls.length, 3, "the pool was remembered");
    await assert.rejects(viaGecko("/api/candles/not-an-address", {}), /address/);
    refuse = true;
    assert.equal((await viaGecko(`/api/trades/${mint}`, {})).trades.length, t.trades.length, "held through a refusal");
    await assert.rejects(viaGecko(`/api/candles/${addr(9)}`, { pool: addr(10) }), /busy/);
  } finally { globalThis.fetch = real; }
});

test("New leaves out a coin that has not traded yet (no price)", async () => {
  K.reset();
  feed.recent = [tok(1), tok(2, { usdPrice: undefined, mcap: undefined })];
  const { coins } = await K.list({ tab: "new", window: "h1" }, GAP);
  assert.deepEqual(coins.map((c) => c.mint), [tok(1).id]);
});

test("the browser's GeckoTerminal calls go out one at a time, spaced", async () => {
  const { viaGecko, setGap } = await import("../public/js/gecko.js");
  const real = globalThis.fetch, at = [];
  globalThis.fetch = async (u) => { at.push(performance.now()); const p = new URL(u).pathname; return Response.json(p.endsWith("/trades") ? GECKO.trades : GECKO.ohlcv); }; // this file holds Date.now still
  setGap(60);
  try {
    await Promise.all([11, 12, 13].map((n) => viaGecko(`/api/candles/${addr(n)}`, { pool: addr(n + 20) })));
    assert.equal(at.length, 3);
    assert.ok(at[1] - at[0] >= 30 && at[2] - at[0] >= 80, at.map((x) => Math.round(x - at[0])).join()); // 60 and 120 ms after the first, give or take Windows' 16 ms timer tick
  } finally { globalThis.fetch = real; setGap(0); }
});

test("a token that is not a pump.fun coin gets no page, no watchlist row, and cannot hide a real coin with its ticker", async () => {
  K.reset();
  const real = tok(1, { symbol: "USDC" }), other = tok(2, { symbol: "USDC", liquidity: 9e9, launchpad: "met-dbc" });
  feed.trending = [real];
  feed.recent = [other]; // the search stub answers from every feed
  assert.equal(await K.coin(other.id, GAP), null);
  assert.deepEqual((await K.list({ mints: [other.id, real.id] }, GAP)).coins.map((c) => c.mint), [real.id]);
  const { coins, hidden } = await K.list({ tab: "trending", window: "h1" }, GAP);
  assert.deepEqual([coins.map((c) => c.mint), hidden], [[real.id], 0]);
});

test("search while Jupiter is busy still finds the coins already on the lists", async () => {
  K.reset();
  feed.trending = [tok(1, { symbol: "Fartcoin" }), tok(2, { symbol: "OTHER" })];
  await K.list({ tab: "trending", window: "h1" }, GAP);
  down = (url) => (String(url).includes("/search") ? new Response("", { status: 429 }) : null);
  assert.deepEqual((await K.search("fart", GAP)).coins.map((c) => c.mint), [tok(1).id]);
  await assert.rejects(K.search("nothing-like-it", GAP), K.Unavailable);
});
