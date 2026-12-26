// Kurzweil K2000 objects as the editor keeps them: a fixed-length Uint8Array of HEAD bytes of our own (name, ID, length, as
// kurzweil-k2500-model.js has them), then the object as the unit sends it. The unit edits a stored object in place, so the bytes
// stay as they came: a LOAD's offset is an offset into them. docs/devices/kurzweil-k2000.md.
//
// A program is a list of tagged segments, ended by a zero byte (kurzweil-k2000-program.js). A segment may be missing: its
// settings are not there. The unit refuses a program written without the complete set (it stores an empty one), so a program
// from a file or the library is completed first.

import { segmentLength, TAG } from './kurzweil-k2000-program.js';
import { completeProgram, missingSegments } from './kurzweil-k2000-krz.js';
import { objectIssue } from './kurzweil-k2000-smallobjects.js';
import { T } from './kurzweil-k2000-types.js';
import { HEAD, idOf, lengthOf, put16 } from './kurzweil-k2500-model.js';

export { HEAD, T, idOf, lengthOf, put16 };
export const MASTER_SIZE = 768;
export const SIZE = { [T.PROGRAM]: HEAD + 8192, [T.KEYMAP]: HEAD + 8192, [T.INTONATION]: HEAD + 24, [T.VELMAP]: HEAD + 8, [T.PRESSMAP]: HEAD + 8, [T.QABANK]: HEAD + 32, [T.TABLE]: HEAD + MASTER_SIZE };
/** The most layers a program has: 1 to 3 on every channel, more on the drum channel only. */
export const MAX_LAYERS = 32;

const s16 = (d, a) => ((d[a] << 24) | (d[a + 1] << 16)) >> 16;
/** True when b is laid out as a keymap: its tables lie inside it. */
function keymapFits(b) {
  if (b.length < 28) return false;
  const count = s16(b, 8) + 1, size = b[10] << 8 | b[11], method = b[3], step = size || (method & 16 ? 2 : method & 8 ? 1 : 0) + (method & 4 ? 1 : 0) + (method & 2 ? 2 : 0) + (method & 1);
  if (count < 1 || !step) return false;
  for (let i = 0; i < 8; i++) { const at = 12 + 2 * i + s16(b, 12 + 2 * i); if (at < 28 || at + count * step > b.length) return false; }
  return true;
}

/** An object of the unit as an editor object, or null when it is not laid out as one. */
export function readObject(type, b) {
  if (!SIZE[type] || !b.length || b.length > SIZE[type] - HEAD) return null;
  if (type === T.PROGRAM && b[0] !== TAG.PROGRAM) return null;
  if (type === T.KEYMAP && !keymapFits(b)) return null;
  if (type < 128 && type !== T.TABLE && objectIssue(type, Uint8Array.from(b))) return null;
  const d = new Uint8Array(SIZE[type]);
  d.set(b, HEAD); put16(d, 20, b.length);
  return d;
}
/** The object as the unit holds it. */
export const objectForm = (_type, d) => d.slice(HEAD, HEAD + lengthOf(d));
/** Put other bytes into an editor object. */
export function setForm(d, b) { d.fill(0, HEAD); d.set(b, HEAD); put16(d, 20, b.length); return d; }

/** True when a program lacks segments the unit needs to take it. */
export function isSparse(b) { const m = missingSegments(b); return m.global.length > 0 || m.layers.some((l) => l.length > 0); }
/** The form a WRITE needs: a program with its complete set of segments. */
export function wholeForm(type, b) {
  if (type !== T.PROGRAM || !isSparse(b)) return b;
  try { const c = completeProgram(b).data; return c.length <= SIZE[type] - HEAD ? c : b; } catch { return b; }
}

// ------------------------------------------------------------------ programs
/** f(at, tag, layer) for each segment (layer -1: the program's); a true answer ends the walk. */
function walk(d, f) {
  const end = HEAD + lengthOf(d);
  for (let p = HEAD, layer = -1; p < end && d[p];) {
    const n = segmentLength(d[p]);
    if (!n || p + n > end) return;
    if (d[p] === TAG.LAYER) layer++;
    if (f(p, d[p], layer, n)) return;
    p += n;
  }
}
/** Where a segment starts in the editor object, or -1. layer: -1 for the program's own. */
export function segmentAt(d, layer, tag) { let at = -1; walk(d, (p, t, l) => { if (l > layer) return true; if (l === layer && t === tag) at = p; return at >= 0; }); return at; }
/** [{at, tag, length}] of the program's own segments (layer -1) or a layer's. */
export function segmentsOf(d, layer) { const out = []; walk(d, (at, tag, l, length) => { if (l === layer) out.push({ at, tag, length }); return l > layer; }); return out; }
export function layersOf(d) { let n = 0; walk(d, (_p, t) => { if (t === TAG.LAYER) n++; return false; }); return n; }

const span = (d, layer) => { const s = segmentsOf(d, layer); return s.length ? [s[0].at, s.at(-1).at + s.at(-1).length] : null; };
const count = (d, by) => { d[HEAD + 2] = Math.max(1, d[HEAD + 2] + by); };
/** The program with a copy of a layer behind it, or null when it does not fit. */
export function copyLayer(d, layer) {
  const s = span(d, layer), len = lengthOf(d);
  if (!s || HEAD + len + s[1] - s[0] > d.length || layersOf(d) >= MAX_LAYERS) return null;
  const n = s[1] - s[0], out = Uint8Array.from(d);
  out.copyWithin(s[1] + n, s[1], HEAD + len); out.set(d.subarray(s[0], s[1]), s[1]);
  put16(out, 20, len + n); count(out, 1);
  return out;
}
/** The program without a layer, or null when it is its last one. */
export function deleteLayer(d, layer) {
  const s = span(d, layer), len = lengthOf(d);
  if (!s || layersOf(d) < 2) return null;
  const n = s[1] - s[0], out = Uint8Array.from(d);
  out.copyWithin(s[0], s[1], HEAD + len); out.fill(0, HEAD + len - n);
  put16(out, 20, len - n); count(out, -1);
  return out;
}
