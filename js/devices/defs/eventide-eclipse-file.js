// The files that the Eventide Eclipse sends in one message: all user programs (37), the setup with the MIDI maps (16). Bytes as two halves,
// the length in front, a check sum behind. Found with its own OS 4.01 in an emulator (docs/devices/eventide-eclipse.md).
import { MAP_AT, MAP_USED, MAPS, PLACES } from './eventide-eclipse-setup.js';

/** The bytes in such a message without length and check sum, or null when it is damaged. */
export function bytesIn(b) {
  const out = new Uint8Array((b.length - 6) >> 1); for (let i = 0; i < out.length; i++) { const x = b[5 + 2 * i], y = b[6 + 2 * i]; if ((x | y) & 0xf0) return null; out[i] = x << 4 | y; }
  const n = u32(out, 0); return n > 0 && n + 5 === out.length && checkOf(out) === 0 ? out.subarray(4, -1) : null;
}
const u32 = (d, i) => ((d[i] << 24) | (d[i + 1] << 16) | (d[i + 2] << 8) | d[i + 3]) >>> 0, signed24 = (d, i) => ((d[i + 1] << 16 | d[i + 2] << 8 | d[i + 3]) << 8) >> 8;
const checkOf = (d) => { let s = 0; for (const x of d) s += x; return s & 255; }; // all bytes with the check sum: 0

/** The packed text (a zlib stream) from a place on. */
export function inflate(d, at) {
  let p = at + 2, buf = 0, n = 0; const out = [], bits = (k) => { while (n < k) { if (p >= d.length) throw new Error('short'); buf |= d[p++] << n; n += 8; } const v = buf & ((1 << k) - 1); buf >>>= k; n -= k; return v; };
  const tree = (lens) => { const count = Array(16).fill(0), next = [0, 0], map = new Map(); for (const l of lens) if (l) count[l]++; for (let i = 2; i < 16; i++) next[i] = (next[i - 1] + count[i - 1]) << 1; lens.forEach((l, i) => { if (l) map.set(l << 16 | next[l]++, i); }); return map; };
  const word = (t) => { let c = 0; for (let l = 1; l < 16; l++) { c = c << 1 | bits(1); const v = t.get(l << 16 | c); if (v !== undefined) return v; } throw new Error('bad'); };
  const LEN = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258], DIST = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
  for (let last = 0; !last;) {
    last = bits(1); const kind = bits(2); let a, b;
    if (kind === 0) { buf = n = 0; let k = d[p] | d[p + 1] << 8; p += 4; while (k--) out.push(d[p++]); continue; }
    if (kind === 1) { a = tree(Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8))); b = tree(Array(30).fill(5)); } else if (kind === 2) {
      const hl = bits(5) + 257, hd = bits(5) + 1, hc = bits(4) + 4, c = Array(19).fill(0); for (let i = 0; i < hc; i++) c[[16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15][i]] = bits(3);
      const t = tree(c), l = []; while (l.length < hl + hd) { const w = word(t); if (w < 16) l.push(w); else { const v = w === 16 ? l.at(-1) : 0; for (let k = w === 16 ? 3 + bits(2) : w === 17 ? 3 + bits(3) : 11 + bits(7); k--;) l.push(v); } } a = tree(l.slice(0, hl)); b = tree(l.slice(hl));
    } else throw new Error('bad');
    for (;;) { const w = word(a); if (w < 256) out.push(w); else if (w === 256) break; else { const i = w - 257, k = LEN[i] + bits(i < 8 || i === 28 ? 0 : (i >> 2) - 1), j = word(b), back = DIST[j] + bits(j < 4 ? 0 : (j >> 1) - 1); for (let q = 0; q < k; q++) out.push(out[out.length - back]); } if (out.length > 1 << 16) throw new Error('long'); }
  }
  let s = ''; for (const x of out) s += String.fromCharCode(x); return s;
}
/** The user programs in message 37: [[number, program text]], or null when it is none. A chain of blocks: at 4 the way to the next (negative: the last one), at 16 the text. */
export function programsIn(b) {
  const d = bytesIn(b); if (!d || u32(d, 0) !== 0x5555aaaa) return null; const out = [];
  for (let p = u32(d, 4), k = 0; k < 200 && p >= 40 && p + 60 < d.length; k++) {
    let s = ''; for (let i = p + 16; i < p + 140 && d[i] !== undefined; i++) s += String.fromCharCode(d[i]);
    const m = /^(\d+) (\d+\.\d+)( C)?\r\n[^\r\n]*\r\n\d+\r\n\d+\r\n\d+\r\n/.exec(s);
    if (m?.[3]) try { out.push([Number(m[1]), m[0].replace(' C\r\n', '  \r\n') + inflate(d, p + 16 + m[0].length)]); } catch { /* damaged: the others are still good */ }
    const way = signed24(d, p + 4); if (way <= 0) break; p += way;
  }
  return out;
}
/** The three MIDI maps in message 16: { used: 0-2, places: 3 x 128 program numbers }. */
export function mapsIn(b) { const d = bytesIn(b); if (!d || d.length < 2000) return null; const f = (i) => d[i - 4] | d[i - 3] << 8; return { used: Math.min(2, d[MAP_USED - 4]), places: Array.from({ length: MAPS * PLACES }, (_, i) => f(MAP_AT + 2 * i)) }; }
