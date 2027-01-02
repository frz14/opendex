// The site's front door and the examples people copy.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import "./review-helpers.mjs";
const { default: worker } = await import("../src/index.js");
const root = fileURLToPath(new URL("..", import.meta.url));

test("/ serves the landing page, every other path is left to the assets", async () => {
  const asked = [], env = { ASSETS: { fetch: async (r) => { asked.push(new URL(r.url).pathname); return new Response("x"); } } };
  for (const p of ["/", "/app", "/t/abc", "/?x=1", "/embed/abc"]) await worker.fetch(new Request("https://my-dex.com" + p), env);
  assert.deepEqual(asked, ["/landing", "/app", "/t/abc", "/landing", "/embed"]);
});

test("the offline example runs, through the package's own import names", () => {
  const { SOLANA_RPC_URL, ...env } = process.env; // never the live stream
  const out = execFileSync(process.execPath, ["examples/trades.mjs"], { cwd: root, env, encoding: "utf8" });
  assert.match(out, /^(buy|sell) +\d+\.\d{3} SOL/m);
  assert.match(out, /[1-9]\d* one-minute candles/);
});

test("every import name in package.json points at a file", () => {
  for (const f of Object.values(JSON.parse(readFileSync(root + "/package.json", "utf8")).exports)) assert.ok(readFileSync(root + "/" + f, "utf8").includes("export"), f);
});

test("the page that may be framed carries no wallet or swap code", () => {
  const seen = new Set();
  const walk = (f) => {
    if (seen.has(f)) return;
    seen.add(f);
    for (const [, dep] of readFileSync(root + "/public/js/" + f, "utf8").matchAll(/from "\.\/([\w-]+\.js)"/g)) walk(dep);
  };
  walk("embed.js");
  assert.ok(seen.has("chart.js") && !seen.has("swap.js") && !seen.has("swap-panel.js"), [...seen].join());
});

test("plain http is sent to https on the live site, and left alone in local dev", async () => {
  const env = { ASSETS: { fetch: async () => new Response("x") } };
  const go = (scheme) => worker.fetch(new Request("http://my-dex.com/t/abc?x=1", { headers: scheme ? { "cf-visitor": `{"scheme":"${scheme}"}` } : {} }), env);
  const r = await go("http");
  assert.deepEqual([r.status, r.headers.get("location")], [301, "https://my-dex.com/t/abc?x=1"]);
  assert.equal((await go("https")).status, 200);
  assert.equal((await go()).status, 200);
});

test("the Trending bar the coin page shows is the one the rules enforce", async () => {
  const { LIQ_MIN, TRADES_MIN, BUYS_MIN } = await import("../src/rules.js");
  const bar = readFileSync(root + "/public/js/coin.js", "utf8").match(/const BAR = \{ liqSol: (\d+), trades: (\d+), buys: (\d+) \}/);
  assert.deepEqual(bar.slice(1).map(Number), [LIQ_MIN / 1e9, TRADES_MIN, BUYS_MIN]);
});
