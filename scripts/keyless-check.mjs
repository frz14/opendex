// Calls the real keyless sources once through src/keyless.js and prints what each tab, one coin, its chart and its trades
// come back with. No key, no Worker: node scripts/keyless-check.mjs
import { list, coin, candles, trades } from "../src/keyless.js";

const gap = { solUsd: 0, profiled: new Set(), profile: null }; // no indexer: SOL comes from Jupiter, nobody has a profile
const short = (e) => "failed: " + e.message;
let first;
for (const tab of ["trending", "gainers", "new", "volume", "graduated", "graduating"]) {
  try {
    const r = await list({ tab, window: "h1", limit: 100 }, gap);
    first ??= r.coins[0]?.mint;
    console.log(`${tab.padEnd(10)} ${String(r.total).padStart(3)} coins, ${r.hidden} hidden${r.needsIndexer ? ", needs the indexer" : ""}  ${r.coins.slice(0, 5).map((c) => c.symbol).join(", ")}`);
  } catch (e) { console.log(tab, short(e)); process.exitCode = 1; }
}
if (!first) { console.log("no coin to look at"); process.exitCode = 1; }
else {
  await new Promise((r) => setTimeout(r, 11_000)); // Jupiter allows 5 calls in 10 s
  try {
    const r = await coin(first, gap), c = r.coin;
    console.log(`coin       ${c.symbol} ${first}\n           price $${c.priceUsd}, mcap $${Math.round(c.mcapUsd)}, liq ${c.liqUsd == null ? "unknown" : "$" + Math.round(c.liqUsd)}, top10 ${c.top10Pct?.toFixed(1)}%, flags ${r.flags.map((f) => f.id).join(" ") || "none"}`);
  } catch (e) { console.log("coin", short(e)); process.exitCode = 1; }
  try {
    const { candles: k } = await candles(first, "1m");
    console.log(`candles    ${k.length} of 1m, last close $${k.at(-1)?.c}`);
  } catch (e) { console.log("candles", short(e)); process.exitCode = 1; }
  try {
    const { trades: x } = await trades(first);
    console.log(`trades     ${x.length} (${x.filter((t) => t.side === "buy").length} buys), newest ${x[0] ? Math.round(Date.now() / 1000 - x[0].t) + " s ago" : "none"}`);
  } catch (e) { console.log("trades", short(e)); process.exitCode = 1; }
}
