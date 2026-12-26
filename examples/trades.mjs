// The decoder and the candle builder on their own: no Worker, no database, no website.
//   npm run example                              trades recorded from the chain, no key needed
//   SOLANA_RPC_URL=https://… npm run example     live trades, until Ctrl+C (most RPC providers charge for this stream)
import { readFileSync } from "node:fs";
import { parseNotification, PUMP } from "opendex/decode";
import { Minutes, priceSol } from "opendex/candles";

const minutes = new Minutes();
function show(notification) {
  for (const t of parseNotification(notification).trades) {
    minutes.add(t);
    console.log(t.side.padEnd(4), (t.sol / 1e9).toFixed(3).padStart(9), "SOL  at", priceSol(t).toExponential(3), "SOL each ", t.mint);
  }
}

const rpc = process.env.SOLANA_RPC_URL;
if (!rpc) {
  JSON.parse(readFileSync(new URL("../test/fixtures/stream.json", import.meta.url), "utf8")).forEach(show);
  console.log("\n" + minutes.close(Infinity).length, "one-minute candles built from them");
} else {
  const ws = new WebSocket(rpc.replace(/^http/, "ws"));
  ws.onopen = () => ws.send(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "logsSubscribe", params: [{ mentions: [PUMP] }, { commitment: "confirmed" }] }));
  ws.onmessage = (e) => {
    const r = JSON.parse(e.data).params?.result;
    if (r && !r.value.err) show({ signature: r.value.signature, slot: r.context.slot, logs: r.value.logs });
  };
  ws.onclose = () => { console.error("The RPC closed the stream."); process.exit(1); };
}
