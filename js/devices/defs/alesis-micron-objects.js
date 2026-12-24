// Setups (the Miniak's multis), patterns (sequences) and rhythms of the Alesis Micron and the Akai Miniak: from what the unit
// sends to an image of fixed places that the pages edit, and back. An object names every program, pattern and rhythm it uses in
// a table at its end; the unit looks them up by that name, and by number when it has none of the name. The images keep each
// name beside its number, so the table is made again when an object is sent.
// Checked with every factory object and by the OS (docs/devices/alesis-micron.md).
import { word, put } from './alesis-ion-common.js';

export const PROGRAM = 1, SETUP = 2, PATTERN = 3, RHYTHM = 4;
export const MAX_PARTS = 26, MAX_DRUMS = 10, NAME = 16;
const PART = 20, BEAT = 12, FX = 28, half = (d, i) => (d[i] << 8) | d[i + 1];
/** A reference: the number of an object in the place of a reference (0: none), and the other way round. */
export const refOf = (type, n) => ((type << 16) | (0x2000 + n)) >>> 0;
export const numberOf = (id) => (id & 0xffff ? (id & 0xffff) - 0x2000 : 0);

// ---------------------------------------------------------------- places in the images
const PART_IMAGE = PART + 2 * NAME, BEAT_IMAGE = BEAT + NAME;
export const setupAt = { word: 16, parts: 20, beats: 22, part: (i) => 24 + PART_IMAGE * i, beat: (i) => 24 + PART_IMAGE * MAX_PARTS + BEAT_IMAGE * i, fx: 24 + (PART_IMAGE + BEAT_IMAGE) * MAX_PARTS };
const SETUP_ID = setupAt.fx + FX;
export const SETUP_SIZE = SETUP_ID + 4;
export const patternAt = { program: 16, word: 20, notes: 24, controls: 28, id: 32, programName: 36, events: 52 };
const DRUM_IMAGE = 8 + NAME + 32;
export const rhythmAt = { word: 16, count: 20, id: 24, drum: (i) => 28 + DRUM_IMAGE * i, events: 28 + DRUM_IMAGE * MAX_DRUMS };
const events = (notes, controls) => 8 * notes + 4 * controls;

// ---------------------------------------------------------------- the table at the end
class Out {
  constructor() { this.b = []; this.table = []; }
  bytes(d, a, n) { for (let i = 0; i < n; i++) this.b.push(d[a + i]); }
  word(v) { this.b.push(v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255); }
  half(v) { this.b.push(v >> 8, v & 255); }
  /** An object by number and name: in the table without its category. */
  entry(id, d, at) { if (id & 0xffff) this.table.push([id & 0xffffff, Array.from(d.subarray(at, at + NAME))]); }
  done() { this.word(this.table.length); for (const [id, name] of this.table) { this.word(id); this.b.push(...name); } return Uint8Array.from(this.b); }
}
function table(d, at) {
  const n = word(d, at), names = [];
  if (n > 200 || at + 4 + 20 * n !== d.length) return null;
  for (let i = 0; i < n; i++) names.push([word(d, at + 4 + 20 * i), d.subarray(at + 8 + 20 * i, at + 24 + 20 * i)]);
  return names;
}
const lookUp = (names, out, at, id) => { const e = id & 0xffff ? names.find(([x]) => x === (id & 0xffffff)) : null; if (e) out.set(e[1], at); };

/** What the unit sent as an image, or null when it does not hold together. */
export function toImage(type, d) {
  if (type === PROGRAM) return d.length === 315 ? Uint8Array.from(d) : null;
  if (type === SETUP) {
    if (d.length < 56) return null;
    const parts = half(d, 20), beats = half(d, 22), end = 24 + PART * parts + BEAT * beats + FX;
    if (parts > MAX_PARTS || beats > MAX_PARTS || end + 4 > d.length) return null;
    const names = table(d, end), out = new Uint8Array(SETUP_SIZE);
    if (!names?.length) return null;
    out.set(d.subarray(0, 24));
    for (let i = 0; i < parts; i++) { const a = 24 + PART * i, x = setupAt.part(i); out.set(d.subarray(a, a + PART), x); lookUp(names, out, x + PART, word(d, a)); lookUp(names, out, x + PART + NAME, word(d, a + 4)); }
    for (let i = 0; i < beats; i++) { const a = 24 + PART * parts + BEAT * i, x = setupAt.beat(i); out.set(d.subarray(a, a + BEAT), x); lookUp(names, out, x + BEAT, word(d, a)); }
    out.set(d.subarray(end - FX, end), setupAt.fx); put(out, SETUP_ID, names[0][0]);
    return out;
  }
  if (type === PATTERN) {
    if (d.length < 36) return null;
    const size = events(word(d, 24), word(d, 28));
    if (32 + size + 4 > d.length) return null;
    const names = table(d, 32 + size), out = new Uint8Array(patternAt.events + size);
    if (!names?.length) return null;
    out.set(d.subarray(0, 32)); put(out, patternAt.id, names[0][0]); lookUp(names, out, patternAt.programName, word(d, 16)); out.set(d.subarray(32, 32 + size), patternAt.events);
    return out;
  }
  const count = d.length < 28 ? 99 : word(d, 20), blocks = [];
  let at = 24;
  if (count > MAX_DRUMS) return null;
  for (let i = 0; i < count; i++) { if (at + 40 > d.length) return null; const size = events(word(d, at + 32), word(d, at + 36)); blocks.push([at, size]); at += 40 + size; }
  const names = at + 4 > d.length ? null : table(d, at), out = new Uint8Array(rhythmAt.events + blocks.reduce((s, [, n]) => s + n, 0));
  if (!names?.length) return null;
  out.set(d.subarray(0, 24)); put(out, rhythmAt.id, names[0][0]);
  let to = rhythmAt.events;
  blocks.forEach(([a, size], i) => { const x = rhythmAt.drum(i); out.set(d.subarray(a, a + 8), x); lookUp(names, out, x + 8, word(d, a)); out.set(d.subarray(a + 8, a + 40), x + 8 + NAME); out.set(d.subarray(a + 40, a + 40 + size), to); to += size; });
  return out;
}

/** An image as the unit takes it. */
export function fromImage(type, d) {
  if (type === PROGRAM) return Uint8Array.from(d);
  const out = new Out();
  if (type === SETUP) {
    const parts = half(d, setupAt.parts), beats = half(d, setupAt.beats);
    out.bytes(d, 0, 24); out.entry(word(d, SETUP_ID) || refOf(SETUP, 1), d, 0);
    for (let i = 0; i < parts; i++) { const x = setupAt.part(i); out.bytes(d, x, PART); out.entry(word(d, x), d, x + PART); out.entry(word(d, x + 4), d, x + PART + NAME); }
    for (let i = 0; i < beats; i++) { const x = setupAt.beat(i); out.bytes(d, x, BEAT); out.entry(word(d, x), d, x + BEAT); }
    out.bytes(d, setupAt.fx, FX);
  } else if (type === PATTERN) {
    out.bytes(d, 0, 32); out.entry(word(d, patternAt.id) || refOf(PATTERN, 1), d, 0); out.entry(word(d, 16), d, patternAt.programName);
    out.bytes(d, patternAt.events, events(word(d, 24), word(d, 28)));
  } else {
    const count = word(d, 20); let at = rhythmAt.events;
    out.bytes(d, 0, 24); out.entry(word(d, rhythmAt.id) || refOf(RHYTHM, 1), d, 0);
    for (let i = 0; i < count; i++) { const x = rhythmAt.drum(i), size = events(word(d, x + 48), word(d, x + 52)); out.bytes(d, x, 8); out.entry(word(d, x), d, x + 8); out.bytes(d, x + 24, 32); out.bytes(d, at, size); at += size; }
  }
  return out.done();
}
export const isImage = (type, d) => { try { return !!toImage(type, fromImage(type, d)); } catch { return false; } };

// ---------------------------------------------------------------- notes and controllers
export const BAR = 0x800; // steps of time in a bar
/** The events of one pattern: notes [{ time, length, note (steps from the key played), velocity }], controls [{ time, kind, value }]. */
export function readEvents(d, at, notes, controls) {
  const s16 = (i) => (half(d, i) << 16) >> 16, out = { notes: [], controls: [] };
  for (let i = 0; i < notes; i++, at += 8) out.notes.push({ time: half(d, at), length: half(d, at + 2), note: s16(at + 4), velocity: half(d, at + 6) });
  for (let i = 0; i < controls; i++, at += 4) { const w = word(d, at); out.controls.push({ time: w >>> 17, kind: (w >> 14) & 7, value: w & 0x3fff }); }
  return out;
}
export function writeEvents({ notes, controls }) {
  const d = new Uint8Array(events(notes.length, controls.length)); let at = 0;
  for (const e of notes) { put(d, at, ((e.time & 0xffff) * 65536 + (e.length & 0xffff)) >>> 0); put(d, at + 4, (((e.note & 0xffff) * 65536) + (e.velocity & 0xffff)) >>> 0); at += 8; }
  for (const e of controls) { put(d, at, (e.time * 131072 + (e.kind << 14) + e.value) >>> 0); at += 4; }
  return d;
}
/** The events of drum i of a rhythm's image: [place, notes, controls]. */
export function drumEvents(d, i) { let at = rhythmAt.events; for (let k = 0; ; k++) { const x = rhythmAt.drum(k), n = word(d, x + 48), c = word(d, x + 52); if (k === i) return [at, n, c]; at += events(n, c); } }

/** A number of `width` bits, `bit` bits from the start of the object's words (big-endian words, the lowest bit first). */
export const field = (bit, width, signed = false) => {
  const at = (bit >> 5) * 4, shift = bit & 31, mask = 2 ** width - 1;
  return {
    at, get: (d, from = 0) => { const v = (word(d, from + at) >>> shift) & mask; return signed && v > mask >> 1 ? v - mask - 1 : v; },
    set: (d, v, from = 0) => { const w = word(d, from + at); put(d, from + at, ((w & ~((mask << shift) >>> 0)) | ((v & mask) << shift)) >>> 0); },
  };
};
