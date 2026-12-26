// Yamaha RX21: the bytes of its patterns and songs, from its OS 1.0. No DOM. docs/devices/yamaha-rx21.md.
import { lmBulk } from './yamaha-lm.js';

const each = (n, f) => Array.from({ length: n }, (_, i) => f(i));
export const BULK = lmBulk({ id: 'LM  8499  ', size: 1755, plain: true });
/** Its cassette recordings hold the same memory (yamaha-rx-tape.js): the ones and zeros after the leader. */
export const TAPE = { size: 1755, marks: [21, 21] };
/** The pads, in the order of the bits of a step. */
export const PADS = ['BASS', 'TOM 1', 'SNARE', 'TOM 3', 'TOM 2', 'OPEN', 'CYMBAL', 'CLOSED', 'CLAPS'];
export const PATTERNS = 100, OWN = 56, SONGS = 4, PPQ = 48;
export const BLOCK = 20;
const DIR = 1, SONG_DIR = 0x71, SONG_END = 0x79, PAT_AT = 0x7b, BLOCKS = 56, SONG_AT = 0x4db, CELL = 12;
export const PATTERN_ROOM = BLOCKS, SONG_ROOM = 512, LONGEST = 16 * CELL;
/** Quantize as the unit names it, and the ticks of a step. */
export const QUANTIZE = [['1/16', 12], ['1/32', 6], ['1/12', 16], ['1/24', 8]];
export const GRIDS = [[12, '1/16'], [6, '1/32'], [16, '1/12'], [8, '1/24']];
/** MIDI files: withHits finds the quantize. */
export const IMPORT_GRID = 1;
export const lengths = each(16, (i) => [CELL * (i + 1), `${i + 1}/16`]);
export const PATTERN_COST = 'A pattern takes one of 56 blocks, a fine one (1/32, 1/24) longer than 8/16 takes two';

/** A pattern: cells of 1/16 (1-16), its quantize, and steps [accent, sounds as bits]. */
export const emptyPattern = () => ({ cells: 16, q: 0, steps: null });
export const patternTicks = (p) => p.cells * CELL;
export const meterOf = (p) => (p.cells % 4 ? [p.cells, 16] : [p.cells / 4, 4]);
const stepTicks = (p) => QUANTIZE[p.q][1], stepCount = (p) => Math.ceil(patternTicks(p) / stepTicks(p)), blocksOf = (p) => (p.q & 1 && p.cells > 8 ? 2 : 1);
export const hitsOf = (p) => (p.steps ?? []).slice(0, stepCount(p)).flatMap(([acc, bits], i) => each(PADS.length, (n) => n).filter((n) => bits & (1 << n)).map((inst) => ({ tick: i * stepTicks(p), inst, acc: !!acc })));
/** The hits on the steps of the pattern's quantize; when they do not fit it, on those of the quantize that moves them least. */
export function withHits(p, hits) {
  const list = hits.filter((h) => h.tick >= 0 && h.tick < patternTicks(p) && h.inst >= 0 && h.inst < PADS.length);
  const moved = (q) => list.reduce((n, h) => { const t = QUANTIZE[q][1], r = h.tick % t; return n + Math.min(r, t - r); }, 0);
  if (!list.length) return { ...p, steps: null };
  const q = [p.q, 0, 1, 2, 3].reduce((a, b) => (moved(b) < moved(a) ? b : a)), next = { ...p, q }, n = stepCount(next), steps = each(8 * 2 * blocksOf(next), () => [0, 0]);
  for (const h of list) { const s = steps[Math.min(n - 1, Math.round(h.tick / stepTicks(next)))]; s[1] |= 1 << h.inst; if (h.acc) s[0] = 1; }
  return { ...next, steps };
}
export const fit = (p, ticks) => ({ ...p, cells: Math.max(1, Math.min(16, Math.ceil(ticks / CELL))) });
/** `n` blocks: eight steps are a byte of accents, one of CLAPS and eight of the other sounds. */
const readBlocks = (b, at, n) => each(16 * n, (i) => { const g = at + 10 * (i >> 3), bit = 1 << (i & 7); return [b[g] & bit ? 1 : 0, b[g + 2 + (i & 7)] | (b[g + 1] & bit ? 256 : 0)]; });
function writeBlocks(b, at, steps) { steps.forEach(([acc, bits], i) => { const g = at + 10 * (i >> 3), bit = 1 << (i & 7); if (acc) b[g] |= bit; if (bits & 256) b[g + 1] |= bit; b[g + 2 + (i & 7)] = bits & 255; }); }
/** A pattern of a directory word; at: its first block. */
export function patternIn(b, hi, block, at) {
  const p = { cells: 16 - (hi & 15), q: (hi >> 4) & 3, steps: null };
  if (hi & 0x80) p.steps = readBlocks(b, at + BLOCK * block, blocksOf(p));
  return p;
}

// ------------------------------------------------------------------ songs: rows { pattern } | { start } | { times }
export const emptySong = () => ({ rows: [] });
export const songBytes = (s) => s.rows.map((r) => (r.pattern !== undefined ? r.pattern : r.start ? 0xf0 : 0x80 | r.times));
const readSong = (b) => ({ rows: Array.from(b, (c) => { if (c < PATTERNS) return { pattern: c }; if (c === 0xf0) return { start: 1 }; if (c > 0x80 && c < 0xe4) return { times: c & 0x7f }; throw new Error('A song is damaged.'); }) });

// ------------------------------------------------------------------ the whole memory
export function parse(b) {
  const patterns = each(OWN, (i) => { const hi = b[DIR + 2 * i], lo = b[DIR + 2 * i + 1]; if (hi & 0x80 && lo >= BLOCKS) throw new Error(`Pattern ${i} points outside the memory.`); return patternIn(b, hi, lo, PAT_AT); });
  const w = (a) => (b[a] << 8) | b[a + 1], starts = each(SONGS, (i) => w(SONG_DIR + 2 * i)), end = w(SONG_END);
  if (end > SONG_ROOM) throw new Error('The songs point outside the memory.');
  const songs = starts.map((s) => {
    if (!(s & 0x8000)) return emptySong();
    const from = s & 0x7fff, to = Math.min(end, ...starts.filter((x) => x & 0x8000 && (x & 0x7fff) > from).map((x) => x & 0x7fff));
    return readSong(b.slice(SONG_AT + from, SONG_AT + to));
  });
  return { patterns, songs };
}
export const patternUse = (m) => m.patterns.reduce((n, p) => n + (p.steps ? blocksOf(p) : 0), 0), songUse = (m) => m.songs.reduce((n, s) => n + s.rows.length, 0);
export const patternFree = (m) => `${BLOCKS - patternUse(m)} of ${BLOCKS} blocks`;
export function build(m) {
  const b = new Uint8Array(BULK.size), p = patternUse(m), s = songUse(m);
  if (p > BLOCKS) throw new Error(`The patterns do not fit: ${p - BLOCKS} blocks too many.`);
  if (s > SONG_ROOM) throw new Error(`The songs do not fit: ${s - SONG_ROOM} bytes too many.`);
  b[0] = p; let at = 0;
  m.patterns.forEach((x, i) => { b[DIR + 2 * i] = (x.steps ? 0x80 : 0) | (x.q << 4) | (16 - x.cells); if (!x.steps) return; b[DIR + 2 * i + 1] = at; writeBlocks(b, PAT_AT + BLOCK * at, x.steps); at += blocksOf(x); });
  at = 0;
  m.songs.forEach((x, i) => { const d = songBytes(x); if (!d.length) return; b[SONG_DIR + 2 * i] = 0x80 | (at >> 8); b[SONG_DIR + 2 * i + 1] = at & 255; b.set(d, SONG_AT + at); at += d.length; });
  b[SONG_END] = at >> 8; b[SONG_END + 1] = at & 255;
  return b;
}
export const empty = () => ({ patterns: each(OWN, emptyPattern), songs: each(SONGS, emptySong) });
/** The order a song plays its rows in: a repeat goes back to the start before it `times` times; repeats do not nest. */
export function playOrder(rows, most = 999) {
  const out = []; let from = -1, left = -1;
  for (let i = 0; i < rows.length && out.length < most; i++) {
    const r = rows[i];
    if (r.pattern !== undefined) out.push(i); else if (r.start) { from = i; left = -1; } else if (from >= 0) { if (left < 0) left = r.times; if (left-- > 0) i = from; else from = -1; }
  }
  return out;
}
