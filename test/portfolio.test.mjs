// What a wallet is worth: exact amounts, no value from coins with made-up prices.
import { test } from "node:test";
import assert from "node:assert/strict";
globalThis.location = new URL("http://localhost/portfolio");
globalThis.addEventListener ||= () => {};
globalThis.document = { hidden: false, addEventListener() {}, querySelectorAll: () => [] };
const interval = globalThis.setInterval;
globalThis.setInterval = () => 0; // common.js starts a clock on import
const { worth } = await import("../public/js/portfolio.js");
globalThis.setInterval = interval;
const SOL = "So11111111111111111111111111111111111111112";

test("worth: real decimals, biggest first, fakes last and out of the total, unpriced coins left out", () => {
  const held = { [SOL]: { units: 1_500_000_000n, decimals: 9 }, A: { units: 2_000_000n, decimals: 6 }, B: { units: 500n, decimals: 2 }, F: { units: 10n ** 15n, decimals: 6 }, X: { units: 1n, decimals: 0 } };
  const r = worth(held, [{ mint: "F", priceUsd: 1000, decimals: 6, suspect: ["seeded"] }, { mint: "A", priceUsd: 3, decimals: 6, suspect: [] }, { mint: "B", priceUsd: 10, decimals: 2, suspect: [] }, { mint: "Z", priceUsd: 1, suspect: [] }, { mint: "X", priceUsd: null }], 100);
  assert.deepEqual(r.rows.map((x) => [x.coin.mint, x.amount, x.value]), [["B", 5, 50], ["A", 2, 6], ["F", 1e9, 1e12]]);
  assert.equal(r.total, 150 + 56);
  assert.equal(worth({ [SOL]: { units: 1n, decimals: 9 } }, [], 0).solValue, null, "no SOL price is not $0");
});
