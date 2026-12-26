// Change % needs a true starting price: a coin first seen mid-life shows null for windows we didn't watch.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeIndexer, addr } from "./review-helpers.mjs";

const MINT = addr(21);
const trade = (t, sol) => ({ sig: "s" + t, slot: 1, t, mint: MINT, side: "buy", sol, tokens: 1e12, reserveSol: 30e9, reserveTokens: 1e15, liqSol: 30e9, user: addr(80), creator: null, source: "pump", pool: null });

test("a coin first seen mid-life has no 24h change; a coin launched in the window has one", async () => {
  const { ix, ctx } = await makeIndexer();
  const T0 = Math.floor(Date.now() / 1000 / 60) * 60 - 1800;
  ix.addTrade(trade(T0, 1e9));
  ix.addTrade(trade(T0 + 600, 2e9));
  ix.closeMinutes(T0 + 700);
  ix.recomputeSome(T0 + 700, 10);
  let s = ix.summary(MINT, T0 + 700);
  assert.equal(s.change.h24, null, "unknown start price shown as a change");
  assert.equal(s.createdAt, null);
  assert.ok(Math.abs(s.change.m5 - 100) < 1e-6, "a candle before the 5m window is a true start: +100%, got " + s.change.m5);
  ctx.storage.sql.exec("UPDATE coins SET created_at = ? WHERE mint = ?", T0 - 10, MINT);
  ix.coins.delete(MINT);
  s = ix.summary(MINT, T0 + 700);
  assert.ok(Math.abs(s.change.h24 - 100) < 1e-6, "since-launch change should be +100%, got " + s.change.h24);
});

test("after a sleep, a change is blank when its window starts inside it, also after a restart", async () => {
  const { ix, ctx } = await makeIndexer();
  const t = Math.floor(Date.now() / 1000), real = Date.now, ping = JSON.stringify({ params: { result: { value: { err: {} } } } });
  let clock = t - 30000;
  Date.now = () => clock * 1000;
  try {
    ix.connect = async () => {};
    ix.onMessage(ping); // watching 8 hours ago
    ix.sql.exec("INSERT INTO coins (mint, source, first_seen, decimals, price_sol, liq_sol, last_t) VALUES ('Z', 'pump', ?, 6, 4, 5, ?)", t - 90000, t);
    const candle = (at, p) => ix.sql.exec("INSERT INTO candles (mint, t, o, h, l, c, v, bv, buys, sells) VALUES ('Z', ?, ?, ?, ?, ?, 1, 1, 1, 0)", Math.floor(at / 60) * 60, p, p, p, p);
    candle(t - 90000, 1); candle(t - 30000, 2); candle(t - 900, 4);
    ix.h.lastEventAt = t - 30000;
    ix.gaps = []; // the first ping above opened one from zero
    clock = t - 1000;
    ix.onMessage(ping); // back 1,000 seconds ago
    clock = t;
    const read = (x) => { x.recompute.add("Z"); x.recomputeSome(t, 10); return x.summary("Z", t).change; };
    const c = read(ix);
    assert.equal(c.h1, null, "an hour ago we were asleep");
    assert.equal(c.h6, null);
    assert.ok(Math.abs(c.h24 - 300) < 1e-6, "a day ago we were watching: 1 -> 4, got " + c.h24);
    assert.ok(Math.abs(c.m5) < 1e-6, "five minutes ago we were watching");
    const again = new ix.constructor(ctx, {});
    await ctx.ready;
    assert.equal(read(again).h1, null, "the gap survives a restart");
  } finally { Date.now = real; }
});
