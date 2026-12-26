// Findings of the 2026-12-26 audit. Each test failed on the code before the fix.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeIndexer, addr, wallet, signProfile, mockFetch } from "./review-helpers.mjs";

const nowS = () => Math.floor(Date.now() / 1000);
const COIN = addr(33), POOL = addr(34);
const swap = (t, v = {}) => ({ sig: "s" + t, slot: 1, t, mint: COIN, side: "buy", sol: 1e9, tokens: 1e12, reserveSol: 80e9, reserveTokens: 80e12, liqSol: 80e9, user: addr(80), creator: null, source: "pumpswap", pool: POOL, ...v });
const minute = (ago) => Math.floor(nowS() / 60) * 60 - ago;

test("a coin restored from candles after a restart still takes PumpSwap trades", async () => {
  const { ix } = await makeIndexer();
  ix.addTrade(swap(minute(300)));
  ix.closeMinutes(nowS());
  ix.live.clear(); // what a restart does to memory
  ix.recompute.add(COIN);
  ix.recomputeSome(nowS(), 100);
  ix.addTrade(swap(minute(0)));
  assert.equal(ix.live.get(COIN).ring.length, 1);
});

test("a fill of a few lamports counts as a trade but can't set the price", async () => {
  const { ix } = await makeIndexer();
  const T = minute(0);
  ix.addTrade(swap(T));
  const before = ix.summary(COIN, T).priceSol;
  ix.addTrade(swap(T + 1, { sol: 1, tokens: 1 })); // one raw unit always costs at least 1 lamport: 1000x this coin's price
  const s = ix.summary(COIN, T + 1);
  assert.equal(s.priceSol, before);
  assert.equal(ix.minutes.open(COIN).h, before / 1e6, "the candle's high");
  assert.equal(s.txns.m5.buys, 2);
  const M = addr(35);
  ix.addTrade(swap(T, { mint: M, pool: addr(36), sol: 1, tokens: 1 })); // first trade ever seen: the pool's own ratio
  assert.equal(ix.summary(M, T).priceSol, before);
});

test("a failed metadata batch is retried, and a restart picks up coins still waiting", async () => {
  const { ix, ctx } = await makeIndexer();
  ix.addTrade(swap(minute(0)));
  ix.closeMinutes(nowS() + 60);
  const f = mockFetch(() => ({ error: { message: "max usage reached" } }));
  try { await ix.fetchMeta().catch(() => {}); } finally { f.restore(); }
  assert.ok(ix.metaQueue.has(COIN), "lost on a failed call");
  const { Indexer } = await import("../src/indexer.js");
  const again = new Indexer(ctx, {});
  await ctx.ready;
  assert.ok(again.metaQueue.has(COIN), "lost on a restart");
});

test("a stale signed update is refused without an RPC call", async () => {
  const { ix } = await makeIndexer();
  ix.addTrade(swap(minute(0)));
  const f = mockFetch(() => ({ result: null }));
  try {
    const r = await ix.saveProfile(await signProfile(await wallet(), COIN, nowS() - 3600));
    assert.equal(r.status, 403);
    assert.match(r.error, /stale/);
    assert.equal(f.calls.length, 0);
  } finally { f.restore(); }
});

test("a coin without a metadata link costs at most 3 reads, however often its page is opened", async () => {
  const { ix } = await makeIndexer();
  ix.addTrade(swap(minute(0)));
  const f = mockFetch(() => ({ result: [] }));
  try { for (let i = 0; i < 10; i++) assert.equal(await ix.metaUri(COIN), null); } finally { f.restore(); }
  assert.ok(f.calls.length <= 3, f.calls.length + " RPC calls");
});

test("strangers can't make the indexer read wallet balances without limit", async () => {
  const { ix } = await makeIndexer();
  ix.addTrade(swap(minute(0)));
  const f = mockFetch((_u, _i, b) => ({ result: b.method === "getTokenSupply" ? { value: { amount: "1000" } } : { value: [] } }));
  let refused = 0;
  try { for (let i = 0; i < 100; i++) await ix.signer(COIN, addr(90)).catch(() => refused++); } finally { f.restore(); }
  assert.ok(refused > 0 && f.calls.length <= 80, f.calls.length + " RPC calls");
});

test("search finds the biggest coin even when hundreds share its ticker", async () => {
  const { ix, ctx } = await makeIndexer();
  const T = minute(0);
  for (let i = 0; i < 300; i++) ctx.storage.sql.exec("INSERT INTO coins (mint, symbol, source, first_seen, liq_sol) VALUES (?, 'PEPE', 'pump', ?, 0.1)", "A" + String(i).padStart(5, "0"), T);
  const big = "zzz" + addr(33).slice(3);
  ix.addTrade(swap(T, { mint: big }));
  ctx.storage.sql.exec("UPDATE coins SET symbol = 'PEPE' WHERE mint = ?", big);
  ix.closeMinutes(T + 60);
  ix.coins.clear();
  assert.equal(ix.search("pepe").coins[0]?.mint, big);
});

test("a refused stream is retried with longer and longer waits, not every 5 seconds", async () => {
  const { ix } = await makeIndexer();
  const real = Date.now, t0 = real();
  const f = mockFetch(() => new Response("", { status: 429 }));
  try { for (let i = 0; i < 720; i++) { Date.now = () => t0 + i * 5000; await ix.connect().catch(() => {}); } } finally { Date.now = real; f.restore(); }
  assert.ok(f.calls.length >= 10 && f.calls.length <= 25, f.calls.length + " tries in an hour");
});

test("pools of coins that left the table are forgotten", async () => {
  const { ix, ctx } = await makeIndexer();
  const put = (pool, base) => { ix.pools.set(pool, { baseMint: base, quoteMint: "w" }); ctx.storage.sql.exec("INSERT INTO pools (pool, base, quote) VALUES (?, ?, 'w')", pool, base); };
  ix.addTrade(swap(minute(0)));
  put(POOL, COIN);
  put(addr(41), addr(42)); // its coin isn't in the coins table
  ix.sweep(nowS());
  assert.deepEqual([...ix.pools.keys()], [POOL]);
  assert.equal(ctx.storage.sql.exec("SELECT count(*) AS n FROM pools").toArray()[0].n, 1);
});

test("an image is cut off at the size cap instead of being read whole", async () => {
  const worker = (await import("../src/index.js")).default;
  let sent = 0;
  const huge = () => new Response(new ReadableStream({ pull(c) { sent += 65536; if (sent > 50e6) c.close(); else c.enqueue(new Uint8Array(65536)); } }));
  const f = mockFetch(huge);
  const env = { INDEXER: { idFromName: () => 1, get: () => ({ imageUrl: async () => "https://evil.example/huge.png" }) } };
  try { assert.equal((await worker.fetch(new Request("https://x/api/image/" + COIN), env)).status, 413); } finally { f.restore(); }
  assert.ok(sent < 1e6, sent + " bytes read");
});

test("the API doesn't pass a guess off as a coin's decimals", async () => {
  const { ix } = await makeIndexer(), M = addr(77);
  ix.sql.exec("INSERT INTO coins (mint, source, first_seen, decimals) VALUES (?, 'pumpswap', 1, 6)", M);
  assert.equal(ix.coin(M).coin.decimals, null, "nobody has read this coin yet");
  ix.sql.exec("UPDATE coins SET meta_at = 1, decimals = 9 WHERE mint = ?", M);
  ix.coins.clear();
  assert.equal(ix.coin(M).coin.decimals, 9);
});

test("the stream sleeps when nobody looks, wakes when someone does, and never passes the day's limit", async () => {
  const { ix, ctx } = await makeIndexer({ STREAM_IDLE_MIN: "15", STREAM_MB_PER_DAY: "1" });
  const real = Date.now, t0 = Math.floor(real() / 86400e3) * 86400e3 + 3600e3;
  let opened = 0, closed = 0, clock = t0;
  Date.now = () => clock;
  ix.connect = async () => { if (ix.ws) return; opened++; ix.ws = { close: () => closed++ }; ix.h.connected = true; ix.h.connectedAt = Math.floor(clock / 1000); };
  for (const k of ["resolvePools", "fetchImages", "fetchMeta", "refreshSolUsd", "backfillLinks", "holderCheck"]) ix[k] = async () => {};
  try {
    await ix.alarm();
    assert.deepEqual([opened, ix.health().resting], [0, "idle"], "a deploy alone doesn't start it");
    assert.equal((await ctx.storage.getAlarm()) - clock, 60_000);
    ix.list({});
    assert.ok((await ctx.storage.getAlarm()) - clock < 1000, "woken at once");
    await ix.alarm();
    assert.deepEqual([opened, ix.health().resting], [1, null]);
    clock += 16 * 60e3;
    await ix.alarm();
    assert.deepEqual([closed, ix.health().connected, ix.health().resting], [1, false, "idle"]);
    ix.coin(addr(1));
    await ix.alarm();
    assert.equal(opened, 2);
    const big = JSON.stringify({ params: { result: { value: { err: {}, pad: "x".repeat(400_000) } } } });
    for (let i = 0; i < 3; i++) ix.onMessage(big);
    assert.equal(ix.ws, null, "hung up the moment the limit was passed");
    ix.list({});
    await ix.alarm();
    assert.deepEqual([opened, ix.health().resting, ix.health().streamMbToday], [2, "limit", 1.2]);
    const again = new ix.constructor(ctx, { STREAM_MB_PER_DAY: "1" });
    await ctx.ready;
    assert.equal(again.resting(), "limit", "a restart doesn't hand out a second allowance");
    clock += 86400e3;
    ix.list({});
    await ix.alarm();
    assert.equal(opened, 3, "a new day");
  } finally { Date.now = real; }
});

test("after a gap in the stream, makers aren't counted over time nobody watched", async () => {
  const { ix } = await makeIndexer();
  const t = nowS();
  ix.wallets.startedAt = ix.makers.startedAt = t - 7200;
  ix.h.lastEventAt = t - 20;
  const ping = JSON.stringify({ params: { result: { value: { err: {} } } } });
  ix.onMessage(ping);
  assert.ok(ix.health().makersWindow >= 7199, "a quiet 20 seconds is not a gap");
  ix.h.lastEventAt = t - 600;
  ix.onMessage(ping);
  assert.ok(ix.health().makersWindow <= 1 && ix.health().tradersWindow <= 1);
});

test("a dropped stream is opened again at once; one we hung up stays closed", async () => {
  const { ix } = await makeIndexer();
  const real = globalThis.fetch, sockets = [], realNow = Date.now;
  let clock = realNow();
  Date.now = () => clock;
  const signals = [], timed = new Set(), timeout = AbortSignal.timeout;
  AbortSignal.timeout = (ms) => { const s = timeout.call(AbortSignal, ms); timed.add(s); return s; };
  globalThis.fetch = async (_, o) => { signals.push(o.signal); const on = {}, ws = { accept() {}, send() {}, close() { on.close?.({ code: 1000 }); }, addEventListener: (k, f) => (on[k] = f), on }; sockets.push(ws); return { status: 101, webSocket: ws }; };
  try {
    await ix.connect();
    sockets[0].on.message({ data: JSON.stringify({ params: { result: { value: { err: {} } } } }) }); // it worked: no back-off
    clock += 54_000;
    sockets[0].on.close({ code: 1006 });
    sockets[0].on.error({ message: "same drop, told twice" });
    await new Promise((r) => setTimeout(r, 5));
    assert.deepEqual([sockets.length, ix.h.connected], [2, true]);
    clock += 60_000;
    ix.hangUp();
    await new Promise((r) => setTimeout(r, 5));
    assert.deepEqual([sockets.length, ix.h.connected], [2, false]);
    assert.ok(!signals.some((s) => timed.has(s)) && !process.getActiveResourcesInfo().includes("Timeout"), "no timer is left that could cut the open stream");
  } finally { AbortSignal.timeout = timeout; globalThis.fetch = real; Date.now = realNow; }
});
