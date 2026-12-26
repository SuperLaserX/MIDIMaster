// The older sound format of Korg's volca updates (volca modular): one channel, a bit is a whole cycle, short for 1 and long
// for 0. A frame: at least 300 ones, a zero, then bytes with the lowest bit first: A9h with a 32-byte header or a block of 512
// bytes, a sum, or 4Eh n ~n for 512 bytes of n. Read here only.
const BLOCK = 512, WAIT = 300;
/** The image an update's sound holds, up to the first block whose sum fails (the sound ends with a short one), or null. */
export function fskImage(b) {
  const text = (at, s) => [...s].every((c, i) => b[at + i] === c.charCodeAt(0)); if (!(b?.length > 1000) || !text(0, 'RIFF') || !text(8, 'WAVE')) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength); let at = 12, good = false;
  while (at + 8 < b.length && !text(at, 'data')) { if (text(at, 'fmt ')) good = v.getUint16(at + 10, true) === 1 && v.getUint16(at + 22, true) === 16 && v.getUint32(at + 12, true) === 44100; const n = v.getUint32(at + 4, true); at += 8 + n + (n & 1); }
  if (!good || at + 8 >= b.length) return null;
  // half waves between the points where the sound crosses zero, two of a kind to a bit
  const frames = Math.min(b.length - at - 8, v.getUint32(at + 4, true)) >> 1, bits = []; let was = v.getInt16(at + 8, true), last = null, half = null;
  for (let i = 1; i < frames; i++) {
    const x = v.getInt16(at + 8 + 2 * i, true);
    if (x < 0 !== was < 0) { const z = i - 1 + was / (was - x); if (last !== null) { const short = z - last < 7.5; if (half === short) { bits.push(short ? 1 : 0); half = null; } else half = short; } last = z; }
    was = x;
  }
  const byte = (s) => { let n = 0; for (let k = 0; k < 8; k++) n |= (bits[s + k] ?? 1) << k; return n; }, out = []; let run = 0, first = true;
  for (let i = 0; i < bits.length;) {
    if (bits[i]) { run++; i++; continue; } if (run < WAIT) { run = 0; i++; continue; }
    run = 0; const kind = byte(i + 1), take = (n) => Uint8Array.from({ length: n }, (_, k) => byte(i + 9 + 8 * k));
    if (kind === 0xa9 && first) { first = false; i += 34 * 8; } else if (kind === 0xa9) { const d = take(BLOCK); if ((d.reduce((a, x) => a + x, 0) & 255) !== byte(i + 1 + 8 * 516)) break; out.push(d); i += 517 * 8; } else if (kind === 0x4e && (byte(i + 9) ^ byte(i + 17)) === 255) { out.push(new Uint8Array(BLOCK).fill(byte(i + 9))); i += 24; } else return null;
  }
  if (!out.length) return null; const image = new Uint8Array(out.length * BLOCK); out.forEach((d, i) => image.set(d, i * BLOCK)); return image;
}
