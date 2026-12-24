// Loops and base note of a WAV file (its 'smpl' chunk) kept when the sound is written again: at another rate they move along.
//   loopInfo(bytes)            WAV or AIFF -> { note, cents, frames, loops: [{ type, start, end, count }], own } or null
//   carry(out, source, whole)  the new WAV `out` with the loops and note of the file it was made from. whole = false: its length was
//                              edited, so only the note is kept.
// `own`: the 18 bytes Akai's S5000, S6000, Z4, Z8 and MPC4000 add (play mode, tuning, start and end); docs/devices/samples-as-wav.md.

import { aiffToWav } from '../wav.js';

const AKAI = 0x01000047;
const tag = (b, o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);

export function loopInfo(bytes) {
  let b = bytes;
  if (b.length > 12 && tag(b, 0) === 'FORM') { try { b = aiffToWav(b); } catch { return null; } }
  if (b.length < 12 || tag(b, 0) !== 'RIFF') return null;
  const v = view(b); let align = 0; let data = 0; let at = -1; let size = 0;
  for (let p = 12; p + 8 <= b.length;) {
    const id = tag(b, p); const n = v.getUint32(p + 4, true); const left = Math.min(n, b.length - p - 8);
    if (id === 'fmt ' && left >= 16) align = v.getUint16(p + 20, true);
    else if (id === 'data') data = left;
    else if (id === 'smpl' && left >= 36) { at = p + 8; size = left; }
    p += 8 + n + (n & 1);
  }
  if (at < 0 || !align) return null;
  const frames = Math.floor(data / align); const loops = [];
  const count = Math.min(v.getUint32(at + 28, true), Math.floor((size - 36) / 24));
  for (let i = 0; i < count; i++) {
    const o = at + 36 + 24 * i; const l = { type: v.getUint32(o + 4, true), start: v.getUint32(o + 8, true), end: v.getUint32(o + 12, true), count: v.getUint32(o + 20, true) };
    if (l.start <= l.end && l.end < frames) loops.push(l);
  }
  const rest = at + 36 + 24 * count;
  const own = v.getUint32(at, true) === AKAI && v.getUint32(at + 32, true) === 18 && at + size >= rest + 18 ? b.slice(rest, rest + 18) : null;
  return { note: Math.min(127, v.getUint32(at + 12, true)), cents: v.getUint32(at + 16, true), frames, loops, own };
}

export function carry(out, source, whole = true) {
  const s = loopInfo(source); if (!s) return out;
  const v = view(out); const rate = v.getUint32(24, true); const size = v.getUint32(40, true); const frames = Math.floor(size / v.getUint16(32, true));
  const scale = (x) => Math.min(frames, Math.round((x * frames) / s.frames)); const at = (x) => Math.min(frames - 1, scale(x));
  const loops = whole ? s.loops : []; const own = whole ? s.own : null;
  const n = 36 + 24 * loops.length + (own ? 18 : 0); const res = new Uint8Array(out.length + 8 + n); res.set(out);
  const w = view(res); const o = out.length;
  w.setUint32(4, res.length - 8, true); for (let i = 0; i < 4; i++) res[o + i] = 'smpl'.charCodeAt(i); w.setUint32(o + 4, n, true);
  const b = o + 8; if (own) { w.setUint32(b, AKAI, true); w.setUint32(b + 4, 0x5e, true); }
  w.setUint32(b + 8, Math.round(1e9 / rate), true); w.setUint32(b + 12, s.note, true); w.setUint32(b + 16, s.cents, true); w.setUint32(b + 28, loops.length, true); w.setUint32(b + 32, own ? 18 : 0, true);
  loops.forEach((l, i) => { const q = b + 36 + 24 * i; w.setUint32(q, i, true); w.setUint32(q + 4, l.type, true); w.setUint32(q + 8, at(l.start), true); w.setUint32(q + 12, Math.max(at(l.start), scale(l.end + 1) - 1), true); w.setUint32(q + 20, l.count, true); });
  if (own) { const q = b + 36 + 24 * loops.length; res.set(own, q); const u = view(own); w.setUint32(q + 10, at(u.getUint32(10, true)), true); const e = u.getUint32(14, true); w.setUint32(q + 14, e >= s.frames ? frames : at(e), true); }
  return res;
}
