// Chordcat projects and chordsets as bytes: the project as the unit holds it in its memory (its head, then eight tracks with sixteen
// patterns each), the 4096-byte blocks that go over USB and into .chordcat files, and the steps of a pattern.
// Where every byte is: docs/devices/alphatheta-chordcat.md.
import { BLOCK, PATTERN_BYTES, PATTERNS, ascii, textOf } from './alphatheta-chordcat-protocol.js';

export const TRACKS = 8, PLACES = 16, PAGES = 8, STEPS = 16, NOTES = 6, CHORDS = 13, KIT = 10;
export const HEAD = 0x88, TRACK_HEAD = 0x30, TRACK_BYTES = TRACK_HEAD + PLACES * PATTERN_BYTES, RAM_BYTES = HEAD + TRACKS * TRACK_BYTES;
/** The editor's copy: the project, then what its page shows (track, pattern, page, 0). */
export const PROJECT_BYTES = RAM_BYTES + 4, SHOWN = RAM_BYTES, CHORDSET_BYTES = 0x88;
const STEP_BYTES = 0x18, LINK = 0x50, BLOCK_HEAD = 0x310, NAME = 0xfb4, COUNT = 0xffc, SLOT = 0x85, EMPTY_STEP = [255, 255, 255, 255, ...Array(6).fill([3, 60, 100]).flat(), 2, 0];
export const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
export const trackAt = (t) => HEAD + t * TRACK_BYTES, patternAt = (t, p) => trackAt(t) + TRACK_HEAD + p * PATTERN_BYTES;
export const stepAt = (s) => 4 + s * STEP_BYTES;

// ------------------------------------------------------------------ steps
/** { on, notes: [{ note, gate, velocity }], auto: [cutoff, resonance, attack, release; null: no change] } of the step at `at`. */
export function readStep(d, at) {
  const bits = d[at + 22], notes = [];
  for (let n = 0; n < NOTES; n++) if (bits & (2 << n)) notes.push({ gate: d[at + 4 + n * 3], note: d[at + 5 + n * 3], velocity: d[at + 6 + n * 3] });
  return { on: (bits & 1) === 1, notes, auto: [0, 1, 2, 3].map((i) => (d[at + i] === 255 ? null : d[at + i])) };
}
/** Writes the notes in the unit's order: from the lowest up, each pitch once. Without a note the step is off. */
export function writeNotes(d, at, notes, on = true) {
  const list = []; for (const n of notes) if (!list.some((x) => x.note === n.note)) list.push(n);
  list.sort((a, b) => a.note - b.note); list.length = Math.min(NOTES, list.length);
  d.set(EMPTY_STEP.slice(4), at + 4); if (!list.length) return;
  list.forEach((n, i) => d.set([n.gate, n.note, n.velocity], at + 4 + i * 3));
  d[at + 22] = (((1 << list.length) - 1) << 1) | (on ? 1 : 0);
}
export function writeAuto(d, at, i, v) { d[at + i] = v == null ? 255 : v; }

// ------------------------------------------------------------------ new ones
export function newPattern() {
  const d = new Uint8Array(PATTERN_BYTES); d[1] = 0xa0;
  for (let s = 0; s < PAGES * STEPS; s++) d.set(EMPTY_STEP, stepAt(s));
  d.set([1, 0, 0, 0, 0, 1, 100, 5, 0, 0, 1, 50, 0, 1, 100, 15], 0xc04); return d;
}
const EMPTY = newPattern();
const START = [[0, 2], [0, 1], [0, 4], [0, 5], [0, 3], [0, 6], [0, 7], [0, KIT]];
export function writeChord(d, at, notes) { d.fill(0, at, at + 8); notes.filter((n) => n > 0).slice(0, NOTES).forEach((n, i) => { d[at + 6 - i] = n; }); }
export function readChord(d, at) { const out = []; for (let i = 0; i < NOTES && d[at + 6 - i]; i++) out.push(d[at + 6 - i]); return out; }
const firstChords = (d, at) => { for (let c = 0; c < CHORDS; c++) writeChord(d, at + c * 8, [48 + c, 51 + c, 55 + c]); };
export function newProject() {
  const d = new Uint8Array(PROJECT_BYTES); d.set([0, 0x10, 0xb0, 0x04, 0, 0, 0, 0x20, 100, 0x60, 0x2e]); firstChords(d, 0x10); setProjectName(d, 'NEW PROJECT');
  START.forEach(([sound, category], t) => {
    const at = trackAt(t); d.set([sound, category, 64, 64, 64, 64, 0, t === 1 ? 0 : 1], at); d.fill(255, at + 8, at + 0x18); d.fill(100, at + 0x18, at + 0x25);
    d[at + 0x29] = t === 1 ? 0x24 : 0x3c; setU32(d, at + 0x28, 21, 7, 100); d.set([64, 0, (t & 1) << 7, 0x10 | (t >> 1)], at + 0x2c);
    for (let p = 0; p < PLACES; p++) d.set(EMPTY, patternAt(t, p));
  });
  return d;
}
export function newChordset() { const d = new Uint8Array(CHORDSET_BYTES); d[1] = 0x10; firstChords(d, 8); setChordsetName(d, 'NEW CHORDS'); d.fill(255, 0x84); return d; }

/** Bits inside a little-endian 32-bit word. */
const word = (d, at) => (d[at] | (d[at + 1] << 8) | (d[at + 2] << 16) | (d[at + 3] << 24)) >>> 0;
export const getU32 = (d, at, shift, bits) => (word(d, at) >>> shift) & ((1 << bits) - 1);
export function setU32(d, at, shift, bits, v) { const m = ((1 << bits) - 1) << shift, x = (word(d, at) & ~m) | ((v << shift) & m); for (let i = 0; i < 4; i++) d[at + i] = (x >>> (8 * i)) & 255; }

export const projectName = (d) => textOf(d.subarray(0x78, 0x85)).trim();
export function setProjectName(d, t) { d.set(ascii(t, 13), 0x78); return d; }
export const chordsetName = (d) => textOf(d.subarray(0x70, 0x80)).trim();
export function setChordsetName(d, t) { d.set(ascii(t, 16), 0x70); return d; }

/** One pattern of a project; the unit puts the track's Mono / Poly and the tempo over three spare bytes when it sends one. */
export const patternOf = (d, t, p) => d.slice(patternAt(t, p), patternAt(t, p) + PATTERN_BYTES);
export function cleanPattern(d) { const o = Uint8Array.from(d); o.fill(0, 0xc05, 0xc08); return o; }
export const isPattern = (d) => d?.length === PATTERN_BYTES && d[0] === 0 && d[1] === 0xa0 && d[0xc04] >= 1 && d[0xc04] <= PAGES;
export const isEmpty = (d, t, p) => { const at = patternAt(t, p); for (let i = 0; i < PATTERN_BYTES; i++) if (d[at + i] !== EMPTY[i]) return false; return true; };

// ------------------------------------------------------------------ blocks
const count = (b) => b[COUNT] | (b[COUNT + 1] << 8);
const numberAt = (t, p) => 2 + HEAD + t * LINK + p * 2;
export const isProjectBlock = (b) => b?.length === BLOCK && b[0] === 0x83 && b[1] === 0x49 && b[2] === 0 && b[3] === 0x10 && (b[4] | b[5]) !== 0 && !b.subarray(0x312, NAME).some(Boolean);
export const isPatternBlock = (b) => b?.length === BLOCK && b[0] === 0x73 && b[1] === 0x65 && isPattern(b.subarray(2, 2 + PATTERN_BYTES));
/** How many pattern blocks follow a project block; what its table names must agree, else the unit would share patterns of other projects. */
export function patternsOf(b) {
  let n = 0; for (let t = 0; t < TRACKS; t++) for (let p = 0; p < PLACES; p++) { const at = numberAt(t, p), x = b[at] | (b[at + 1] << 8); if (x > PATTERNS) throw new Error('This project is damaged: a pattern number is out of range.'); if (x) n++; }
  if (n !== count(b)) throw new Error('This project is damaged: its patterns do not match its table.');
  return n;
}
/** The blocks of a project: its head, then the patterns that hold something, numbered from 1. */
export function projectBlocks(d) {
  const head = new Uint8Array(BLOCK), out = [head]; head.set([0x83, 0x49]); head.set(d.subarray(0, HEAD), 2); head[2 + SLOT] = 0;
  for (let t = 0; t < TRACKS; t++) {
    head.set(d.subarray(trackAt(t), trackAt(t) + TRACK_HEAD), 2 + HEAD + t * LINK + 0x20);
    for (let p = 0; p < PLACES; p++) if (!isEmpty(d, t, p)) { const b = new Uint8Array(BLOCK); b.set([0x73, 0x65]); b.set(d.subarray(patternAt(t, p), patternAt(t, p) + PATTERN_BYTES), 2); out.push(b); const n = out.length - 1; head.set([n & 255, n >> 8], numberAt(t, p)); }
  }
  head.fill(255, 2 + BLOCK_HEAD - 4, 2 + BLOCK_HEAD); head.set(d.subarray(0x78, 0x84), NAME); const n = out.length - 1; head.set([n & 255, n >> 8], COUNT);
  return out;
}
export function blocksProject(blocks) {
  const [head, ...rest] = blocks; if (!isProjectBlock(head)) throw new Error('This is not a Chordcat project.');
  if (patternsOf(head) !== rest.length || !rest.every(isPatternBlock)) throw new Error('This project is damaged or cut short.');
  const d = newProject(); d.set(head.subarray(2, 2 + HEAD)); d[SLOT] = 0; let k = 0;
  for (let t = 0; t < TRACKS; t++) {
    const at = 2 + HEAD + t * LINK; d.set(head.subarray(at + 0x20, at + LINK), trackAt(t));
    for (let p = 0; p < PLACES; p++) if (head[numberAt(t, p)] | head[numberAt(t, p) + 1]) d.set(rest[k++].subarray(2, 2 + PATTERN_BYTES), patternAt(t, p));
  }
  return d;
}
export function chordsetBlock(d) { const b = new Uint8Array(BLOCK); b.set([0x83, 0x49]); b.set(d, 2); b.fill(0, 2 + 0x80, 2 + 0x84); b.fill(255, 2 + 0x84, 2 + 0x88); b.set(d.subarray(0x70, 0x7f), NAME); return b; }
export const isChordsetBlock = (b) => b?.length === BLOCK && b[0] === 0x83 && b[1] === 0x49 && b[2] === 0 && b[3] === 0x10 && (b[4] | b[5]) === 0 && !b.subarray(2 + CHORDSET_BYTES, NAME).some(Boolean);
export function blockChordset(b) { if (!isChordsetBlock(b)) throw new Error('This is not a Chordcat chordset.'); const d = b.slice(2, 2 + CHORDSET_BYTES); d.fill(0, 0x80, 0x84); d.fill(255, 0x84); return d; }

// ------------------------------------------------------------------ files: the blocks one after the other
export const joinBlocks = (list) => { const o = new Uint8Array(list.length * BLOCK); list.forEach((b, i) => o.set(b, i * BLOCK)); return o; };
export const splitBlocks = (b) => (b?.length && b.length % BLOCK === 0 ? Array.from({ length: b.length / BLOCK }, (_, i) => b.slice(i * BLOCK, (i + 1) * BLOCK)) : []);
/** A project of a file, or null when it is another kind; a damaged one throws. */
export function readProjectFile(b) { const l = splitBlocks(b); return isProjectBlock(l[0]) ? blocksProject(l) : null; }
export function readChordsetFile(b) { const l = splitBlocks(b); return l.length && l.every(isChordsetBlock) ? l.map(blockChordset) : null; }
