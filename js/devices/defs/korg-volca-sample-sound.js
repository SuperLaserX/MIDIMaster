// The volca sample takes samples and patterns into its memory as sound through SYNC IN (SYRO, korg-syro.js). No MIDI message
// carries a sample and none stores a pattern. The data in the sound is that of the volca sample SDK Korg published (BSD
// licence), checked against the unit's own program: docs/devices/korg-volca-sample.md.
import { syroWav, SYRO_RATE } from './korg-syro.js';
import { PATTERN, SAMPLES, PATTERNS } from './korg-volca-sample-data.js';

export const RATE = 31250, ROOM = 1020, SECTOR = 2047; // its rate; blocks of its memory, samples in a block
/** Blocks of memory a sample takes (000061a4), and the seconds that fit in all of it. */
export const blocksOf = (frames) => (frames ? (frames + 10 < 0x801 ? 1 : Math.floor((frames + 8) / SECTOR) + 1) : 0);
export const SECONDS = ROOM * SECTOR / RATE;

// ------------------------------------------------------------------ packed samples
const PIECE = 2048;
/** One piece packed with 4 lengths of bits (0-3) and the full one (4). Each sample: itself, or its distance from the line through the two before it. */
function packPiece(v, bits, line) {
  const n = v.length, need = new Uint8Array(n), low = -(1 << bits - 1), dist = new Int32Array(n);
  for (let i = 0; i < n; i++) { const x = line ? v[i] - 2 * (v[i - 1] ?? 0) + (v[i - 2] ?? 0) : v[i], a = Math.abs(x); dist[i] = x; let b = 1; while (b < bits && a >= 1 << b - 1) b++; need[i] = b; }
  // the cheapest way through: a change costs the mark that ends the run (its length, one more for the full one) and two bits
  const way = (sizes) => {
    const k = sizes.length, cost = new Float64Array(k).fill(Infinity), from = new Uint8Array(n * k), at = (j, i) => (sizes[j] === bits ? bits + (v[i] === low ? 1 : 0) : sizes[j] >= need[i] ? sizes[j] : Infinity), off = sizes.map((s) => s + (s === bits ? 1 : 0) + 2);
    cost[k - 1] = 0;
    for (let i = 0; i < n; i++) {
      let best = Infinity, who = 0; for (let j = 0; j < k; j++) if (cost[j] + off[j] < best) { best = cost[j] + off[j]; who = j; }
      for (let j = 0; j < k; j++) { const stay = cost[j] <= best; from[i * k + j] = stay ? j : who; cost[j] = (stay ? cost[j] : best) + at(j, i); }
    }
    let j = cost.indexOf(Math.min(...cost)); const total = cost[j] + off[j] + 16, path = new Uint8Array(n); for (let i = n - 1; i >= 0; i--) { path[i] = j; j = from[i * k + j]; } return { total, path };
  };
  const all = Array.from({ length: bits }, (_, i) => i + 1), count = new Float64Array(bits + 1); for (const j of way(all).path) count[all[j]]++;
  const sizes = all.slice(0, -1).sort((a, b) => count[b] - count[a] || a - b).slice(0, 4).sort((a, b) => a - b), { total, path } = way([...sizes, bits]);
  return { total, make() {
    const out = new Uint8Array((total + 7 >> 3) + 1); let p = 0, now = 4;
    const put = (x, b) => { for (let i = b - 1; i >= 0; i--, p++) if (x >> i & 1) out[p >> 3] |= 128 >> (p & 7); }, end = () => { const b = now < 4 ? sizes[now] : bits; put(1 << b - 1, b); if (now === 4) put(1, 1); };
    for (const s of sizes) put(s - 1, 4); put(3, 2);
    path.forEach((j, i) => { if (j !== now) { end(); put(j === 4 ? 3 : j > now ? j - 1 : j, 2); now = j; } if (j === 4) { put(v[i], bits); if (v[i] === low) put(0, 1); } else put(dist[i], sizes[j]); });
    end(); return out.subarray(0, p + 7 >> 3);
  } };
}
/** 16-bit samples packed for the unit, with 8 to 16 bits kept. */
export function packSamples(pcm, bits = 16) {
  const parts = [], step = 1 << 16 - bits, top = (1 << bits - 1) - 1;
  for (let i = 0; i < pcm.length; i += PIECE) {
    const v = Int32Array.from(pcm.subarray(i, i + PIECE), (x) => Math.min(top, Math.round(x / step))), [a, b] = [packPiece(v, bits, false), packPiece(v, bits, true)], best = b.total < a.total ? b : a, plain = v.length * bits;
    let kind = best === b ? 2 : 0, data; if (best.total < plain) data = best.make(); else { kind = 7; data = new Uint8Array(plain + 7 >> 3); let p = 0; for (const x of v) for (let k = bits - 1; k >= 0; k--, p++) if (x >> k & 1) data[p >> 3] |= 128 >> (p & 7); }
    let sum = 0; for (const x of v) sum = sum + x * step & 0xffff;
    parts.push(Uint8Array.from([kind << 5 | v.length >> 8, v.length & 255, data.length >> 8, data.length & 255, sum >> 8, sum & 255]), data);
  }
  const out = new Uint8Array(parts.reduce((n, x) => n + x.length, 0)); let o = 0; for (const x of parts) { out.set(x, o); o += x.length; } return out;
}

// ------------------------------------------------------------------ the sound
const HEAD = 'KORG SYSTEM FILE', BLOCK = 256, SUB = 4094;
function header(code, n, size, speed = 0, bits = 0) {
  const h = new Uint8Array(32), v = new DataView(h.buffer); for (let i = 0; i < 16; i++) h[i] = HEAD.charCodeAt(i);
  v.setUint32(16, 0xff0033b8, true); h[20] = code; h[21] = n; h[22] = bits; v.setUint32(24, size, true); if (speed) { v.setUint16(28, 0xffff, true); v.setUint16(30, speed, true); } return h;
}
/**
 * The steps of the sound for korg-syro.js. items, in the order they go: { sample: number 0-99, pcm (Int16Array), rate, bits }
 * (bits: packed, 8 to 16 kept; without it: as it is), { sample, clear: true }, { pattern: number 0-9, data }.
 */
export function soundSteps(items) {
  const steps = [];
  items.forEach((x, i) => {
    const more = i < items.length - 1 ? 1 : 0, blocks = (d, gapOf) => { for (let o = 0; o < d.length; o += BLOCK) { const block = new Uint8Array(BLOCK); block.set(d.subarray(o, o + BLOCK)); steps.push({ gap: gapOf(o) }, { block }); } }, open = (h) => steps.push({ gap: 10000 }, { block: h });
    if (x.data) { if (x.data.length !== PATTERN || !(x.pattern >= 0 && x.pattern < PATTERNS)) throw new Error('Not a pattern of the volca sample.'); open(header(0x20 | more, x.pattern, PATTERN)); blocks(x.data, () => 35); return; }
    if (!(x.sample >= 0 && x.sample < SAMPLES)) throw new Error('The volca sample has samples 0 to 99.');
    if (x.clear || !x.pcm?.length) { open(header(0x10 | more, x.sample, 0, 0x4000)); return; }
    const speed = Math.round(x.rate * 0x4000 / RATE), size = x.pcm.length * 2;
    if (speed < 1 || speed > 0xffff) throw new Error('This sample rate does not fit the volca sample.');
    if (!x.bits) { const d = new Uint8Array(size), v = new DataView(d.buffer); x.pcm.forEach((s, k) => v.setInt16(2 * k, s, true)); open(header(0x10 | more, x.sample, size, speed)); blocks(d, (o) => (o % SUB ? 35 : 1000)); return; }
    // the unit clears its memory while it takes the data: a longer gap before each piece that brings it to a new part
    const d = packSamples(x.pcm, x.bits); let wait = Math.ceil(size / SUB), next = 0; open(header(0x30 | more, x.sample, size, speed, x.bits));
    blocks(d, (o) => { if (!wait || next >= Math.min(d.length, o + BLOCK)) return 35; wait--; let got = 0; do { next += (d[next + 2] << 8 | d[next + 3]) + 6; got += 2 * PIECE; } while (next < d.length && got < SUB); return 1000; });
  });
  steps.push({ gap: 3000 }); return steps;
}
const cycles = (steps) => steps.reduce((n, x) => n + (x.gap ?? 2 + Math.ceil((1 + x.block.length + (x.block.length === BLOCK ? 3 : 0) + 2) * 8 / 6)), 0);
export const secondsOf = (steps) => cycles(steps) * 8 / SYRO_RATE;
export const soundWav = (items) => syroWav(soundSteps(items));
