// The tape of the DK-600 / Opera 6 and the Expander (their save and load routines, all ROM versions): the whole memory in 36 seconds.
//
//   One wave for each bit, about 1.5 ms: high for 0.47 ms is a 0, high for 1 ms is a 1. About 13 s of 0, a 1, then 1901 bytes, lowest bit
//   first, from the top of the memory down: program 94 from its last byte to program 00, and one byte that is not used. No checksum.
import { SIZE, BANK } from './siel-dk600-data.js';
const ZERO = [0.47e-3, 1.1e-3], ONE = [1e-3, 0.44e-3], LEAD = 8700, BYTES = BANK + 1;

/** 1900 bytes (program 00 first) as samples from -1 to 1. */
export function encodeTape(bank, { rate = 44100, level = 0.8, lead = LEAD } = {}) {
  const bits = [...new Uint8Array(lead), 1]; for (let i = 0; i < BYTES; i++) { const v = i < BANK ? bank[BANK - 1 - i] : 0; for (let k = 0; k < 8; k++) bits.push((v >> k) & 1); }
  const wait = 0.5, edges = []; let t = wait; for (const b of bits) { const [up, down] = b ? ONE : ZERO; edges.push(t, t + up); t += up + down; } edges.push(t, t + ZERO[0]); // a last wave closes the last bit
  const out = new Float32Array(Math.ceil((t + wait) * rate)), soft = 1 - Math.exp(-1 / (rate * 40e-6)); let y = 0, e = 0, high = false;
  for (let i = 0; i < out.length; i++) { while (e < edges.length && edges[e] <= i / rate) { high = !high; e++; } y += ((high ? level : -level) - y) * soft; out[i] = y; }
  return out;
}

/** The bits of a recording: how long each wave is high, against the short waves of the lead before it. null: no wave there. */
function bitsOf(x, rate) {
  const slow = 1 - Math.exp(-1 / (rate * 0.03)), fall = Math.exp(-1 / (rate * 0.05)), out = []; let mid = 0, peak = 0, side = 0, up = 0, down = 0;
  for (let i = 0; i < x.length; i++) {
    mid += (x[i] - mid) * slow; const v = x[i] - mid; peak = Math.max(Math.abs(v), peak * fall); const gate = Math.max(0.12 * peak, 0.004);
    if (side <= 0 && v > gate) { if (up) { const all = (i - up) / rate; out.push(all > 0.8e-3 && all < 2.6e-3 ? (down - up) / (i - up) : null); } up = i; side = 1; } else if (side >= 0 && v < -gate) { down = i; side = -1; }
  }
  return out; // the part of the wave that is high: about 0.3 for a 0, 0.7 for a 1
}
function bankOf(parts) {
  const bit = parts.map((v) => (v === null ? null : v > 0.5 ? 1 : 0)); let run = 0;
  for (let i = 0; i < bit.length; i++) {
    if (bit[i] === 0) { run++; continue; }
    if (bit[i] !== 1 || run < 200) { run = 0; continue; }
    const d = new Uint8Array(BANK); let bad = 0; if (bit.length < i + 1 + 8 * BANK) return null;
    for (let n = 0; n < BANK; n++) { let v = 0, ok = true; for (let k = 0; k < 8; k++) { const b = bit[i + 1 + 8 * n + k]; if (b === null) ok = false; else v |= b << k; } if (!ok) bad++; d[BANK - 1 - n] = v; }
    return { data: d, bad };
  }
  return null;
}
/** {data: 1900 bytes, bad: bytes with a damaged wave} or null. A recorder may turn the wave over. */
export function decodeTape(samples, rate) {
  const a = bankOf(bitsOf(samples, rate)); if (a && !a.bad) return a;
  return [a, bankOf(bitsOf(Float32Array.from(samples, (v) => -v), rate))].filter(Boolean).sort((x, y) => x.bad - y.bad)[0] ?? null;
}
export const programAt = (bank, n) => bank.slice(n * SIZE, (n + 1) * SIZE);
