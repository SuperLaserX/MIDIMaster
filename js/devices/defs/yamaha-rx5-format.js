// Yamaha RX5: the bytes of its patterns, songs, chains and voices, from its OS. No DOM. docs/devices/yamaha-rx5.md.
//
// The memory it sends: 16,384 bytes (its RAM from 4000h). The editor's image has the three chains behind it, each at a fixed place
// (name, then a song a byte, END after them): in the unit they lie packed.
import { lmBulk } from './yamaha-lm.js';

const each = (n, f) => Array.from({ length: n }, (_, i) => f(i));
export const PPQ = 24, PATTERNS = 100, SONGS = 20, VOICES = 64, CHAINS = 3, STEPS = 90, END = 0xff, SIZE = 0x4000;
export const CHAIN_AT = SIZE, CHAIN_SIZE = 8 + STEPS, IMAGE = SIZE + CHAINS * CHAIN_SIZE;
export const VOICE_AT = 4, VOICE_SIZE = 12, COPY_AT = 0x304, COPY_SIZE = 57, COPIES = 12;
const CH_DIR = 0x33d, CH_USED = 0x343, CH_DATA = 0x345, CH_ROOM = 90;
const S_DIR = 0x39f, S_USED = 0x3c7, S_TEMPO = 0x3c9, S_NAME = 0x3dd, S_DATA = 0x47d;
const P_DIR = 0xc7d, P_USED = 0xd45, P_BEATS = 0xd47, P_UNIT = 0xdab, P_BARS = 0xe0f, P_DATA = 0xe73;
export const SONG_ROOM = 0x800, PATTERN_ROOM = SIZE - P_DATA - 1;
const w = (b, a) => (b[a] << 8) | b[a + 1], put = (b, a, v) => { b[a] = v >> 8; b[a + 1] = v & 255; };

/** The 24 sounds inside, in the unit's order and words; then the 12 copies and the 28 of a wave cartridge. */
export const INTERNAL = ['BD 1', 'BD 2', 'SD 1', 'SD 2', 'Rim 1', 'Rim 2', 'Tom 1', 'E.Tom1', 'Tom 2', 'E.Tom2', 'Tom 3', 'E.Tom3', 'Tom 4', 'E.Tom4', 'HHclos', 'HHopen', 'Cup', 'Edge', 'Crash', 'China', 'Claps', 'Tambrn', 'Cowbel', 'Shaker'];
export const PADS = [...INTERNAL, ...each(COPIES, (i) => `Cp ${i + 1}`), ...each(28, (i) => `Crt ${i + 1}`)];
/** The note of each sound after Initialize Note (MIDI job 5). */
export const NOTES = [45, 44, 52, 49, 51, 46, 53, 43, 50, 42, 48, 41, 47, 40, 57, 59, 62, 63, 60, 61, 54, 58, 55, 56, ...each(12, (i) => 24 + i), ...each(28, (i) => 65 + i)];
const COPY_OUT = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

// ------------------------------------------------------------------ patterns: a list of times and hits
/** The second number of a meter -> ticks of one beat. */
export const UNITS = [[2, 48], [4, 24], [6, 16], [8, 12], [12, 8], [16, 6], [24, 4], [32, 3]];
export const emptyPattern = () => ({ beats: 4, unit: 1, bars: 1, data: null });
export const barTicks = (p) => p.beats * UNITS[p.unit][1];
export const patternTicks = (p) => barTicks(p) * p.bars;
export const meterOf = (p) => [p.beats, UNITS[p.unit][0]];
export const fit = (p, ticks) => ({ ...p, bars: Math.max(1, Math.min(99, Math.ceil(ticks / barTicks(p)))) });
export const GRIDS = [[24, '1/4'], [12, '1/8'], [6, '1/16'], [3, '1/32'], [8, '1/12'], [4, '1/24'], [2, '1/48'], [1, '1/96']], IMPORT_GRID = 1, LONGEST = 99 * 96;
/** The length list of the Pattern page: whole bars of the pattern's meter. */
export const lengths = (m) => { const bar = barTicks(m.shape?.beats ? m.shape : emptyPattern()), n = Math.round(m.length / bar); return each(Math.max(16, n), (i) => i + 1).map((k) => [k * bar, `${k} bar${k > 1 ? 's' : ''}`]); };
export const PATTERN_COST = 'A hit takes 1 byte, with a level 3, each setting more adds 1, a pitch 2; a time without hits 1';
export const HIT = { level: 0, pitch: 0, attack: 0, decay: 0, rev: 0, damp: 0 };
const s7 = (v) => (v & 0x40 ? v - 128 : v), lim = (v, n) => Math.max(-n, Math.min(n, Math.round(v || 0)));
/** A byte from 80h: so many ticks go by. Below: a sound (bits 0-5); bit 6: its own settings follow. */
function walk(b, at, end, total) {
  const hits = [];
  let tick = 0, p = at;
  while (p < end) {
    const c = b[p++];
    if (c & 0x80) { tick += c & 0x7f; continue; }
    const h = { tick, inst: c & 63, ...HIT };
    if (c & 0x40) {
      const f = b[p++]; h.damp = f & 1; h.rev = (f >> 1) & 1;
      if (!h.damp) {
        if (f & 0x20) { h.pitch = ((b[p] & 0x3f) * 120 + b[p + 1]) * (b[p] & 0x40 ? -1 : 1); p += 2; }
        if (f & 0x10) h.level = s7(b[p++]); if (f & 8) h.attack = s7(b[p++]); if (f & 4) h.decay = s7(b[p++]);
      }
    }
    if (p > end) throw new Error('A pattern is cut short.');
    if (tick < total) hits.push(h);
  }
  return hits;
}
export const hitsOf = (p) => (p.data ? walk(p.data, 0, p.data.length, patternTicks(p)) : []);
function hitBytes(h) {
  const v = [h.level, h.attack, h.decay], f = h.damp ? 1 : (h.rev ? 2 : 0) | (h.pitch ? 0x20 : 0) | (v[0] ? 0x10 : 0) | (v[1] ? 8 : 0) | (v[2] ? 4 : 0), a = Math.abs(h.pitch);
  return !f ? [h.inst] : [0x40 | h.inst, f, ...(h.damp ? [] : [...(h.pitch ? [Math.floor(a / 120) | (h.pitch < 0 ? 0x40 : 0), a % 120] : []), ...v.filter(Boolean).map((x) => x & 0x7f)])];
}
export function withHits(p, hits) {
  const total = patternTicks(p), at = new Map();
  for (const h of hits) if (h.tick >= 0 && h.tick < total && h.inst >= 0 && h.inst < VOICES) {
    const m = at.get(h.tick) ?? at.set(h.tick, new Map()).get(h.tick);
    if (!m.has(h.inst)) m.set(h.inst, { inst: h.inst, level: lim(h.level, 31), pitch: lim(h.pitch, 600), attack: lim(h.attack, 63), decay: lim(h.decay, 63), rev: h.rev ? 1 : 0, damp: h.damp ? 1 : 0 });
  }
  if (!at.size) return { ...p, data: null };
  const out = [0x80]; let last = 0;
  const wait = (to) => { for (let d = to - last; d > 0; d -= 127) out.push(0x80 | Math.min(127, d)); last = to; };
  for (const [tick, m] of [...at].sort((a, b) => a[0] - b[0])) { wait(tick); for (const h of m.values()) out.push(...hitBytes(h)); }
  wait(total);
  return { ...p, data: out };
}

// ------------------------------------------------------------------ songs
/** A song's rows: { pattern } | { start } | { times } | { tempo, beats, down } | { volume, down } | { mark }. */
export const emptySong = () => ({ name: '', tempo: 0, rows: [] });
const textOf = (b) => String.fromCharCode(...b), chars = (s, n) => Array.from(String(s ?? '').slice(0, n).padEnd(n), (c) => { const x = c.charCodeAt(0); return x >= 0x20 && x < 0x7f ? x : 0x20; });
export const MARK = 6, NAME = 8;
export const songName = (s) => textOf(chars(s, NAME)).trimEnd(), markText = (s) => textOf(chars(s, MARK)).trimEnd();
function rowsOf(b) {
  const rows = [];
  for (let p = 0; p < b.length;) {
    const c = b[p++];
    if (c < 0x80) rows.push({ pattern: c });
    else if (c === 0x80) rows.push({ start: 1 });
    else if (c < 0xf0) rows.push({ times: c & 0x7f });
    else if (c < 0xf2) { rows.push({ tempo: b[p], beats: b[p + 1], down: c === 0xf1 }); p += 3; }
    else if (c < 0xf4) { rows.push({ volume: b[p], down: c === 0xf3 }); p += 2; }
    else if (c === 0xf4) { const e = b.indexOf(0xf4, p); if (e < 0) throw new Error('A song is damaged.'); rows.push({ mark: textOf(b.slice(p, e)) }); p = e + 1; } else throw new Error('A song is damaged.');
    if (p > b.length) throw new Error('A song is cut short.');
  }
  return rows;
}
export const songBytes = (s) => s.rows.flatMap((r) => {
  if (r.pattern !== undefined) return [r.pattern]; if (r.start) return [0x80]; if (r.times !== undefined) return [0x80 | r.times];
  if (r.tempo !== undefined) { const c = r.down ? 0xf1 : 0xf0; return [c, r.tempo, r.beats, c]; }
  if (r.volume !== undefined) { const c = r.down ? 0xf3 : 0xf2; return [c, r.volume, c]; }
  return [0xf4, ...Array.from(r.mark, (x) => x.charCodeAt(0)), 0xf4];
});

// ------------------------------------------------------------------ the whole memory
/** Parts that lie one after the other: words with 8000h + offset (0: empty), each part ends where the next one starts, the last at `used`. */
function packed(b, dir, n, used, data, room, what) {
  const end = w(b, used) & 0x7fff, at = each(n, (i) => { const x = w(b, dir + 2 * i); return x ? x & 0x7fff : -1; });
  if (end > room) throw new Error(`${what} point outside the memory.`);
  return at.map((a, i) => { if (a < 0) return null; const z = at.slice(i + 1).find((x) => x >= 0) ?? end; if (a > z || z > end) throw new Error(`${what} are damaged.`); return b.slice(data + a, data + z); });
}
function pack(b, dir, used, data, room, list, what) {
  const size = list.reduce((n, x) => n + (x?.length ?? 0), 0);
  if (size > room) throw new Error(`The ${what} do not fit: ${size - room} bytes too many.`);
  b.fill(0, data, data + room); let at = 0;
  list.forEach((x, i) => { put(b, dir + 2 * i, x ? 0x8000 | at : 0); if (x) { b.set(x, data + at); at += x.length; } });
  put(b, used, at); return at;
}
/** The unit's bytes -> the editor's image, and back. */
export function wide(b) {
  const out = new Uint8Array(IMAGE); out.set(b);
  packed(b, CH_DIR, CHAINS, CH_USED, CH_DATA, CH_ROOM, 'The chains').forEach((x, i) => {
    const at = CHAIN_AT + CHAIN_SIZE * i, named = x?.length >= NAME && x[0] >= 0x20;
    out.set(named ? x.slice(0, NAME) : chars('', NAME), at); out.fill(END, at + NAME, at + CHAIN_SIZE); if (x) out.set(x.slice(named ? NAME : 0), at + NAME);
  });
  return out.fill(0, CH_DIR, S_DIR); // (packed again when it goes out)
}
export function narrow(image) {
  const b = image.slice(0, SIZE);
  pack(b, CH_DIR, CH_USED, CH_DATA, CH_ROOM, each(CHAINS, (i) => {
    const x = image.slice(CHAIN_AT + CHAIN_SIZE * i, CHAIN_AT + CHAIN_SIZE * (i + 1)), name = x.slice(0, NAME), e = x.indexOf(END, NAME), all = [...(name.every((c) => c === 0x20 || !c) ? [] : name), ...x.slice(NAME, e < 0 ? CHAIN_SIZE : e)];
    return all.length ? all : null;
  }), 'song chains');
  return b;
}
const RAW = lmBulk({ id: 'LM  8512  ', size: SIZE, plain: true, once: true });
export const BULK = { ...RAW, size: IMAGE, bytesOf: (r) => { const b = RAW.bytesOf(r); try { return b && wide(b); } catch { return null; } }, message: (ctx, image) => RAW.message(ctx, narrow(image)) };

export function parse(b) {
  const pats = packed(b, P_DIR, PATTERNS, P_USED, P_DATA, PATTERN_ROOM, 'The patterns'), songs = packed(b, S_DIR, SONGS, S_USED, S_DATA, SONG_ROOM, 'The songs');
  return {
    patterns: pats.map((d, i) => {
      const p = { beats: b[P_BEATS + i], unit: b[P_UNIT + i], bars: b[P_BARS + i], data: d && Array.from(d) };
      if (!(p.beats > 0 && p.beats < 100 && p.unit < 8 && p.bars > 0 && p.bars < 100)) { if (d) throw new Error(`Pattern ${i} is damaged.`); return emptyPattern(); }
      hitsOf(p); return p;
    }),
    songs: songs.map((d, i) => ({ name: textOf(b.slice(S_NAME + NAME * i, S_NAME + NAME * (i + 1))).replace(/[^ -~]/g, ' ').trimEnd(), tempo: b[S_TEMPO + i], rows: d ? rowsOf(d) : [] })),
    rest: b,
  };
}
export const patternUse = (m) => m.patterns.reduce((n, p) => n + (p.data?.length ?? 0), 0), patternFree = (m) => `${PATTERN_ROOM - patternUse(m)} bytes`, songUse = (m) => m.songs.reduce((n, s) => n + songBytes(s).length, 0);
export function build(m) {
  const b = Uint8Array.from(m.rest);
  m.patterns.forEach((p, i) => { b[P_BEATS + i] = p.beats; b[P_UNIT + i] = p.unit; b[P_BARS + i] = p.bars; });
  const at = pack(b, P_DIR, P_USED, P_DATA, PATTERN_ROOM, m.patterns.map((p) => p.data), 'patterns');
  b[SIZE - 1] = 0; b[P_DATA + at] = 0x81;
  pack(b, S_DIR, S_USED, S_DATA, SONG_ROOM, m.songs.map((s) => (s.rows.length ? songBytes(s) : null)), 'songs');
  m.songs.forEach((s, i) => { b.set(chars(s.name, NAME), S_NAME + NAME * i); b[S_TEMPO + i] = s.tempo; });
  return b;
}
/** A plain voice: no change of the wave, 27 loud. */
export const plainVoice = () => Uint8Array.from([0x42, 0x78, 99, 60, 60, 60, 59, 92, 0, 0, 0, 27]);
export function empty() {
  const b = new Uint8Array(IMAGE);
  for (let i = 0; i < VOICES; i++) b.set(plainVoice(), VOICE_AT + VOICE_SIZE * i);
  for (let i = 0; i < COPIES; i++) b[COPY_AT + i] = i;
  for (let i = 0; i < 40; i++) b[COPY_AT + 17 + i] = COPY_OUT[i % 12];
  for (let i = 0; i < CHAINS; i++) { b.fill(0x20, CHAIN_AT + CHAIN_SIZE * i, CHAIN_AT + CHAIN_SIZE * i + NAME); b.fill(END, CHAIN_AT + CHAIN_SIZE * i + NAME, CHAIN_AT + CHAIN_SIZE * (i + 1)); }
  return { patterns: each(PATTERNS, emptyPattern), songs: each(SONGS, emptySong), rest: b };
}

/** The order a song plays its rows in, as the unit does: a repeat inside a repeat, up to ten; an end without a start does nothing. */
export function playOrder(rows, most = 999) {
  const out = [], stack = [];
  for (let i = 0; i < rows.length && out.length < most; i++) {
    const r = rows[i];
    if (r.pattern !== undefined) out.push(i);
    else if (r.start) { if (stack.length < 10) stack.push([i, null]); } else if (r.times !== undefined && stack.length) { const t = stack.at(-1); t[1] ??= r.times; if (t[1]-- > 0) i = t[0]; else stack.pop(); }
  }
  return out;
}
