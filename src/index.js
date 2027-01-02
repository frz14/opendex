// opendex Worker: /api/* goes to the one Indexer Durable Object, or to free public sources while it has no live stream
// (src/keyless.js); everything else is static from public/.
export { Indexer } from "./indexer.js";
import { metaJson, cleanMeta, readCapped } from "./chain.js";
import { parseFilters } from "../public/js/filterspec.js";
import * as keyless from "./keyless.js";

const MINT = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const MAX_BODY = 1_500_000; // 1 MB banner as base64 plus fields

const json = (v, status = 200, maxAge = 2) =>
  new Response(JSON.stringify(v), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*", "cache-control": status === 200 ? `public, max-age=${maxAge}` : "no-store" },
  });
const err = (status, error) => json({ error }, status);
const indexer = (env) => env.INDEXER.get(env.INDEXER.idFromName("main"));
const needsIndexer = (what) => async () => ({ status: 503, error: `${what} need the live indexer, which isn't running right now. Try again later.` });

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    // Cloudflare says here which scheme the visitor used; local dev has no such header. Wallets must never connect over plain http.
    if (req.headers.get("cf-visitor")?.includes('"http"')) return Response.redirect("https://" + url.host + url.pathname + url.search, 301);
    // "/" is the landing page. A fork that deletes landing.html gets the app there: missing files fall back to index.html.
    if (url.pathname === "/") return env.ASSETS.fetch(new Request(new URL("/landing", url), req));
    if (url.pathname.startsWith("/embed/")) return env.ASSETS.fetch(new Request(new URL("/embed", url), req));
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(req);
    try {
      return await api(req, env, url, ctx);
    } catch (e) {
      if (e instanceof keyless.Unavailable) return err(503, e.message);
      console.error("api", url.pathname, e.stack || e);
      return err(500, "Something went wrong on our side. Try again in a moment.");
    }
  },
  async scheduled(_e, env) {
    await indexer(env).poke();
  },
};

async function api(req, env, url, ctx) {
  const ix = indexer(env);
  // The indexer's own answer while its stream is live, else the same shape from public sources. Either says which.
  const read = async (name, args, fallback) => {
    const { own, gap } = await ix.read(name, ...args);
    if (!gap) return own && { ...own, source: "indexer" };
    const r = fallback(gap);
    ctx?.waitUntil(r.catch(() => {})); // its upstream calls are shared: a visitor who leaves mustn't cancel them
    return r;
  };
  const p = url.pathname.split("/").filter(Boolean).slice(1); // after "api"
  const q = url.searchParams;
  const ip = req.headers.get("cf-connecting-ip") || "unknown";
  const limited = async (name) => !!env.RL && !(await env.RL.limit({ key: `${name}:${ip}` })).success;
  if (req.method === "OPTIONS") return new Response(null, { headers: { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, POST", "access-control-allow-headers": "content-type" } });

  if (req.method === "POST" && p[0] === "profile" && p.length === 1) {
    if (await limited("profile")) return err(429, "Too many tries. Wait a minute.");
    const len = Number(req.headers.get("content-length"));
    if (!len) return err(411, "Send the request with a Content-Length.");
    if (len > MAX_BODY) return err(413, "That's too big. The banner must be 1 MB or less.");
    const text = await req.text();
    if (text.length > MAX_BODY) return err(413, "That's too big. The banner must be 1 MB or less.");
    let body;
    try { body = JSON.parse(text); } catch { return err(400, "The request wasn't valid JSON."); }
    const r = await ix.saveProfile(body);
    return r.status === 200 ? json(r.profile, 200, 0) : err(r.status, r.error);
  }
  if (req.method !== "GET") return err(405, "Method not allowed.");

  const mint = p[1];
  if (["coin", "candles", "trades", "traders", "holders", "profile", "image", "meta", "signer"].includes(p[0]) && !MINT.test(mint)) return err(400, "That isn't a Solana address.");
  switch (p[0]) {
    case "health": return json(await ix.health(), 200, 1);
    case "coins": {
      const mintsParam = q.get("mints");
      if (mintsParam) {
        const mints = mintsParam.split(",").map((m) => m.trim()).filter(Boolean);
        if (mints.length > 50) return err(400, "Send 50 addresses or fewer.");
        if (!mints.length || !mints.every((m) => MINT.test(m))) return err(400, "mints must be comma-separated Solana addresses.");
        return json(await read("list", [{ mints }], (gap) => keyless.list({ mints }, gap)));
      }
      const tab = ["trending", "new", "volume", "gainers", "graduating", "graduated"].includes(q.get("tab")) ? q.get("tab") : "trending";
      const window = ["m5", "h1", "h6", "h24"].includes(q.get("window")) ? q.get("window") : "h24";
      const limit = Math.min(100, Math.max(1, Number(q.get("limit")) || 50));
      const offset = Math.min(5000, Math.max(0, Number(q.get("offset")) || 0));
      const o = { tab, window, limit, offset, filters: parseFilters(q) };
      return json(await read("list", [o], (gap) => keyless.list(o, gap)));
    }
    case "search": {
      if (await limited("search")) return err(429, "Too many searches. Wait a minute.");
      return json(await read("search", [q.get("q")], (gap) => keyless.search(q.get("q"), gap)), 200, 5);
    }
    case "coin": { const r = await read("coin", [mint], (gap) => keyless.coin(mint, gap)); return r ? json(r) : err(404, "We haven't seen this coin trade yet."); }
    case "candles": {
      const res = q.get("res") || "1m", from = q.get("from");
      return json(await read("candles", [mint, res, from], () => keyless.candles(mint, res, from)), 200, 5);
    }
    case "trades": {
      const maker = q.get("maker");
      if (maker && !MINT.test(maker)) return err(400, "maker must be a Solana address.");
      return json(await read("trades", [mint, maker || null], () => keyless.trades(mint, maker || null)), 200, 2);
    }
    case "traders": {
      const r = await read("traders", [mint], needsIndexer("Top traders"));
      if (r?.error) return err(r.status, r.error);
      return r ? json(r, 200, 5) : err(404, "We haven't seen this coin trade yet.");
    }
    case "holders": {
      if (await limited("holders") || !holderOk(ip)) return err(429, "Too many tries. Wait a minute.");
      const r = await read("holders", [mint], needsIndexer("Holders"));
      return r.error ? err(r.status, r.error) : json(r, 200, 60);
    }
    case "profile": {
      if (p[2] === "banner") {
        const b = await ix.banner(mint);
        if (!b) return err(404, "No banner.");
        const type = b[0] === 0x89 ? "image/png" : b[0] === 0xff ? "image/jpeg" : "image/webp";
        return new Response(b, { headers: { "content-type": type, "cache-control": "public, max-age=60", "x-content-type-options": "nosniff", "access-control-allow-origin": "*" } });
      }
      const r = await ix.profile(mint);
      return r ? json(r, 200, 10) : err(404, "No profile yet.");
    }
    case "image": return image(mint, (await ix.imageUrl(mint)) || keyless.imageUrl(mint));
    case "meta": {
      if (await limited("meta")) return err(429, "Too many tries. Wait a minute.");
      const j = await metaJson(await ix.metaUri(mint));
      return json(cleanMeta(j), 200, j ? 3600 : 60); // a gateway that didn't answer is asked again in a minute
    }
    case "signer": {
      const w = q.get("wallet") || "";
      if (!MINT.test(w)) return err(400, "wallet must be a Solana address.");
      if (await limited("signer")) return err(429, "Too many tries. Wait a minute.");
      try { const r = await ix.signer(mint, w); return r ? json(r, 200, 0) : err(404, "We haven't seen this coin trade yet."); }
      catch { return err(502, "We couldn't read this wallet's balance just now. Try again in a minute."); }
    }
    case "profiles.json": return json(await ix.profiles(), 200, 30);
  }
  return err(404, "Not found.");
}

const IMG_MAX = 512 * 1024;
// The coin's own metadata image, fetched once and cached at the edge for a day. Only raster formats pass (checked by
// magic bytes), so nothing script-capable (SVG, HTML) is ever served from our origin.
async function image(mint, src) {
  const tries = imageSources(mint, src);
  if (!tries.length) return err(404, "No image.");
  let last = err(502, "Image host didn't answer.");
  for (const url of tries) {
    let r;
    try { r = await fetch(url, { cf: { cacheTtl: 86400, cacheEverything: true }, signal: AbortSignal.timeout(6000), headers: { accept: "image/*" } }); } catch { continue; }
    if (!r.ok) continue;
    const buf = await readCapped(r, IMG_MAX).catch(() => new Uint8Array()); // cut off mid-read: not an image
    if (!buf) { last = err(413, "Image too big."); continue; }
    const type = sniff(buf);
    if (!type) { last = err(415, "Not an image we serve."); continue; }
    return new Response(buf, { headers: { "content-type": type, "cache-control": "public, max-age=86400", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'" } });
  }
  return last;
}
// ipfs.io, dweb.link and gateway.pinata.cloud refuse or throttle Cloudflare's egress (429/502 from the preview), so pump coins
// try pump.fun's own small thumbnail first, and IPFS links go through pump's Pinata gateway before the original URL.
export function imageSources(mint, src) {
  const out = [];
  if (mint.endsWith("pump")) out.push(`https://images.pump.fun/coin-image/${mint}?variant=86x86`);
  if (src?.startsWith("https://")) {
    const cid = src.match(/\/ipfs\/([A-Za-z0-9]{46,64})/)?.[1];
    if (cid) out.push(`https://pump.mypinata.cloud/ipfs/${cid}`);
    out.push(src);
  }
  return out;
}
export function sniff(b) {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return "image/gif";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  return null;
}

// Holders cost 2-3 RPC calls a miss, so each IP gets 20 a minute here, on top of the shared 120 binding (best effort: per isolate).
const holderHits = new Map();
function holderOk(ip) {
  const t = Date.now(), hits = (holderHits.get(ip) || []).filter((x) => x > t - 60_000);
  if (hits.length >= 20) return false;
  hits.push(t); holderHits.set(ip, hits);
  if (holderHits.size > 5000) holderHits.delete(holderHits.keys().next().value);
  return true;
}
