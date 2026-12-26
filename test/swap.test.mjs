// Swap core (public/js/swap.js): amounts are exact, a mismatched order is refused, and a swap whose result is unknown never reads as "failed, try again".
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { toUnits, fromUnits, getOrder, balances, execute, swap, SOL } from "../public/js/swap.js";
import { tickerKey, visible } from "../public/js/text.js";

const M = "2qEHjDLDLbuBgRYvsxhc5D6uDWAivNFZGan56P1tpump", W = "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg";
const real = globalThis.fetch;
afterEach(() => { globalThis.fetch = real; });
const stub = (...answers) => { const calls = []; globalThis.fetch = async (url, init) => { calls.push([String(url), init]); const a = answers.length > 1 ? answers.shift() : answers[0]; if (a instanceof Error) throw a; return new Response(JSON.stringify(a[1]), { status: a[0] }); }; return calls; };
const order = { inputMint: SOL, outputMint: M, inAmount: "1500000000", outAmount: "42", otherAmountThreshold: "41", taker: W, transaction: btoa("unsigned"), requestId: "r1", lastValidBlockHeight: "9" };

test("amounts convert exactly, and anything ambiguous is refused", () => {
  assert.equal(toUnits("1.5", 9), 1500000000n);
  assert.equal(toUnits(".000000001", 9), 1n);
  assert.equal(toUnits("9007199254740993.123456", 6), 9007199254740993123456n); // past 2^53
  for (const bad of ["", "0", "0.0", ".", "1,5", "1e3", "-1", "1.2.3", "abc", "0x10", "1.0000000001"]) assert.equal(toUnits(bad, 9), null, bad);
  assert.equal(fromUnits(1500000000n, 9), "1.5");
  assert.equal(fromUnits("1", 9), "0.000000001");
  assert.equal(fromUnits(100n, 0), "100");
  assert.equal(fromUnits(1000000n, 6), "1");
  for (const u of [1n, 10n, 123456789n, 10n ** 20n]) for (const d of [0, 6, 9]) assert.equal(toUnits(fromUnits(u, d), d), u);
});

test("an order for another coin, amount or wallet is refused; the fee goes out only when both parts are set", async () => {
  const want = { sell: SOL, buy: M, units: 1500000000n, taker: W };
  let calls = stub([200, order]);
  assert.equal((await getOrder(want)).requestId, "r1");
  assert.ok(!calls[0][0].includes("referral"));
  calls = stub([200, order]);
  await getOrder({ ...want, referralAccount: "Ref", feeBps: 50 });
  assert.match(calls[0][0], /referralAccount=Ref&referralFee=50/);
  for (const wrong of [{ outputMint: W }, { inputMint: M }, { inAmount: "1500000001" }, { taker: M }, { outAmount: "0" }, { outAmount: undefined }, { otherAmountThreshold: undefined }]) {
    stub([200, { ...order, ...wrong }]);
    await assert.rejects(getOrder(want), /different swap/, JSON.stringify(wrong));
  }
});

test("execute: success, refused before sending, and unknown", async () => {
  const ok = { status: "Success", signature: "S", code: 0 }, sig = new Uint8Array([1, 2]);
  let calls = stub([200, ok]);
  assert.equal((await execute(order, sig, 0)).signature, "S");
  assert.deepEqual(JSON.parse(calls[0][1].body), { signedTransaction: "AQI=", requestId: "r1", lastValidBlockHeight: "9" });
  stub([400, { code: -2, error: "bad" }]);
  await assert.rejects(execute(order, sig, 0), (e) => !e.unknown && /Nothing was swapped/.test(e.message));
  for (const answer of [[200, { status: "Failed", code: -1000, error: "failed to land", signature: "S" }], [200, { status: "Failed", code: 6001, error: "slippage" }]]) {
    stub(answer);
    await assert.rejects(execute(order, sig, 0), (e) => e.unknown === true);
  }
  calls = stub(new TypeError("net"));
  await assert.rejects(execute(order, sig, 0), (e) => e.unknown === true);
  assert.equal(calls.length, 3);
  assert.equal(new Set(calls.map((c) => c[1].body)).size, 1, "only ever the same signed transaction");
  // the first answer was lost, the second says "already used": it may have landed
  stub(new TypeError("net"), [400, { code: -1, error: "missing cached order" }]);
  await assert.rejects(execute(order, sig, 0), (e) => e.unknown === true);
  stub(new TypeError("net"), [200, ok]);
  assert.equal((await execute(order, sig, 0)).signature, "S");
});

test("swap signs exactly the order's bytes, and never opens the wallet without a transaction", async () => {
  let signed = 0, bytes;
  const wallet = { features: { "solana:signTransaction": { signTransaction: async (x) => { signed++; bytes = x; return [{ signedTransaction: new Uint8Array([7]) }]; } } } };
  stub([200, { status: "Success", signature: "S" }]);
  await swap(order, { wallet, account: "A" });
  assert.equal(new TextDecoder().decode(bytes.transaction), "unsigned");
  assert.equal(bytes.chain, "solana:mainnet");
  await assert.rejects(swap({ ...order, transaction: "", errorMessage: "Insufficient funds" }, { wallet }), /Insufficient funds/);
  assert.equal(signed, 1);
});

test("balances add up every account of a coin and leave frozen ones and wrapped SOL out", async () => {
  stub([200, { amount: "5", tokens: { [M]: [{ amount: "9007199254740993", decimals: 6 }, { amount: "1", decimals: 6 }, { amount: "50", decimals: 6, isFrozen: true }], [SOL]: [{ amount: "99", decimals: 9 }] } }]);
  assert.deepEqual(await balances(W), { [SOL]: { units: 5n, decimals: 9, wrapped: 99n }, [M]: { units: 9007199254740994n, decimals: 6 } });
});

test("an invisible or full-width character doesn't make a new ticker", () => {
  for (const s of ["PNUT\u200b", "\u202ePNUT", "PNUT\u200d", "P\u00adNUT", "PNUT\u3164", "ＰＮＵＴ", " $pnut ", "PNUT\ufe0f"]) assert.equal(tickerKey(s), "pnut", JSON.stringify(s));
  assert.equal(visible("\u202ePN\u200bUT\u2069"), "PNUT");
  assert.equal(visible("👨\u200d👩\u200d👧"), "👨\u200d👩\u200d👧");
  assert.equal(visible(null), "");
});
