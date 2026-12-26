// Solana findProgramAddress: sha256 from node:crypto (nodejs_compat in Workers), ed25519 on-curve check with BigInt. Synchronous, for the per-trade path.
import { createHash } from "node:crypto";
import { b58decode, b58encode } from "./profile.js";
import { PUMP, PUMPSWAP, WSOL } from "./decode.js";

const P = 2n ** 255n - 19n;
const pw = (b, e) => { let r = 1n; b %= P; while (e) { if (e & 1n) r = (r * b) % P; b = (b * b) % P; e >>= 1n; } return r; };
const D = (P - (121665n * pw(121666n, P - 2n)) % P) % P;

export function onCurve(bytes) {
  let y = 0n;
  for (let i = 31; i >= 0; i--) y = (y << 8n) | BigInt(i === 31 ? bytes[i] & 0x7f : bytes[i]);
  if (y >= P) return false;
  const u = (y * y - 1n + P) % P, v = (D * y * y + 1n) % P;
  const x = (u * pw(v, 3n) % P) * pw(u * pw(v, 7n), (P - 5n) / 8n) % P;
  const vx2 = (v * x * x) % P;
  return vx2 === u || vx2 === (P - u) % P;
}

function findPda(seeds, program) {
  const prog = b58decode(program);
  for (let bump = 255; bump >= 0; bump--) {
    const h = createHash("sha256");
    for (const s of seeds) h.update(s);
    h.update(Uint8Array.of(bump)).update(prog).update("ProgramDerivedAddress");
    const out = new Uint8Array(h.digest());
    if (!onCurve(out)) return b58encode(out);
  }
  return null;
}
const enc = (s) => new TextEncoder().encode(s);
/** The pump.fun bonding curve account of a mint. */
export const bondingCurve = (mint) => findPda([enc("bonding-curve"), b58decode(mint)], PUMP);
/** The PumpSwap pool pump.fun migrates a coin into: index 0, owned by pump's ["pool-authority", mint] PDA, base = mint, quote = WSOL. */
export function canonicalPool(mint) {
  const auth = findPda([enc("pool-authority"), b58decode(mint)], PUMP);
  return findPda([enc("pool"), Uint8Array.of(0, 0), b58decode(auth), b58decode(mint), b58decode(WSOL)], PUMPSWAP);
}
