// The JoMoX XBase09's memory and its one SysEx message, from its OS 2.09 (PIC17C4x) and checked against it in an emulator
// (tools/jomox/xbase09.mjs, tests/jomox-xbase09-emu.test.js); docs/devices/jomox-xbase09.md. No DOM, no state of a device here
// but the editor's copy at the end.
//
// The dump is the battery memory from address 8010 on, 32 752 bytes: 64 patterns of 16 steps of 28 bytes, ten songs of 100
// steps, 100 kits of 18 bytes, the settings and a checksum.
export const STEP = 28, STEPS = 16, PATTERN = STEP * STEPS, PATTERNS = 64, BANK = 16;
export const SONG = 200, SONGS = 10, SONG_STEPS = 100;
export const KIT = 18, KITS = 100;
export const MEMORY = 0x7ff0, SONG_AREA = 0x704c, KIT_AREA = 0x7850, SYSTEM = 0x7fe0, SYSTEM_SIZE = 6, SUM = 0x7fee;
const HEAD = [0xf0, 0x31, 0x7f, 0x55, 0x00];
const u8 = (x) => Uint8Array.from(x);

// ------------------------------------------------------------------ the message
export const isOurs = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x31 && raw[2] === 0x7f && raw[3] === 0x55;
export const isDump = (raw) => isOurs(raw) && raw.length === MEMORY * 2 + 6;
/** The memory in a dump (or what is there of it): each byte came as its top bit and its seven others. */
export function memoryOf(raw) {
  if (!isOurs(raw)) return null;
  const end = raw.at(-1) === 0xf7 ? raw.length - 1 : raw.length, d = new Uint8Array((end - 5) >> 1);
  for (let i = 0; i < d.length; i++) d[i] = (raw[5 + 2 * i] & 1) << 7 | (raw[6 + 2 * i] & 127);
  return d;
}
export function dumpOf(d) {
  const out = new Uint8Array(d.length * 2 + 6);
  out.set(HEAD); d.forEach((v, i) => { out[5 + 2 * i] = v >> 7; out[6 + 2 * i] = v & 127; }); out[out.length - 1] = 0xf7;
  return out;
}
/** The checksum the unit keeps: only its own memory test (ACCENT + ENTER) looks at it. */
export function sealed(d) {
  let s = 0;
  for (let i = 0; i < SUM; i++) s += d[i];
  d[SUM] = s & 255; d[SUM + 1] = (s >> 8) & 255;
  return d;
}

// ------------------------------------------------------------------ what is where
export const AREAS = {
  patterns: { count: PATTERNS, size: PATTERN, at: (i) => i * PATTERN, name: (i) => `P${String(i + 1).padStart(2, '0')}` },
  songs: { count: SONGS, size: SONG, at: (i) => SONG_AREA + i * SONG, name: (i) => `So${i}` },
  kits: { count: KITS, size: KIT, at: (i) => KIT_AREA + i * KIT, name: (i) => `F${String(i).padStart(2, '0')}` },
};
const WHAT = Object.keys(AREAS);
export const partFrom = (d, what, i) => d.slice(AREAS[what].at(i), AREAS[what].at(i) + AREAS[what].size);

/** The settings: [what] of the six bytes the unit keeps at the end. */
export const SYS = { flags: 0, channel: 1, kit: 2, pattern: 3, bank: 4, tempo: 5 };
export const tempoOf = (d) => Math.min(254, d[SYSTEM + SYS.tempo]) + 38;

// ------------------------------------------------------------------ a step's 28 bytes
export const S = {
  kick: 0, snare: 8, hat: 13, sample: 17, track: 18, trig: 24, shift: 25, lock: 26, accent: 27,
  // bytes 21-23 hold settings of the whole pattern, in its first steps
  last: 21, scale: 22,
};
/** The pattern's own settings: byte offsets in its 448 bytes. */
export const P = {
  last: 21, scale: 22,
  lfo: [
    { freq: 3 * STEP + 21, amount: 3 * STEP + 22, flags: 3 * STEP + 23, target: 4 * STEP + 21, wave: 4 * STEP + 22 },
    { freq: STEP + 21, amount: STEP + 22, flags: STEP + 23, target: 2 * STEP + 21, wave: 2 * STEP + 22 },
  ],
  tracks: [5 * STEP + 21, 5 * STEP + 22, 5 * STEP + 23],
};
export const TRIG = { bd: 0x80, sd: 0x40, ch: 0x20, oh: 0x10 }, ACCENT = { bd: 1, sd: 2, hh: 4 };
/** The four scales: ticks a step (48 a quarter note), the last step the unit sets with each, and whether it takes two places. */
export const SCALES = [
  { label: '1/16', ticks: 12, last: 16 }, { label: '1/32', ticks: 6, last: 32, pair: true },
  { label: '1/8 T', ticks: 16, last: 12 }, { label: '1/16 T', ticks: 8, last: 24, pair: true },
];
export const TICKS = 48;
export const scaleOf = (d) => d[P.scale] & 3;
export const isSecondHalf = (d) => !!(d[P.scale] & 0x80);
export const lastOf = (d) => d[P.last] || 256; // 0 is never set by the unit; it would run through 256 steps
/** Shuffle: how many 1/192 of a bar a step comes later than its place; the byte counts the other way from half a step. */
export const shiftOf = (d, k, scale = scaleOf(d)) => (SCALES[scale].ticks >> 1) - d[k * STEP + S.shift];
export const setShift = (d, k, v, scale = scaleOf(d)) => { const h = SCALES[scale].ticks >> 1; d[k * STEP + S.shift] = h - Math.max(-h, Math.min(h, v)); };
/** The place that holds step `k` of a pattern that starts at place i: a long pattern goes on in the next places of its
 *  bank, and from the 16th in the first. */
export const placeOf = (i, k) => (i & ~15) | ((i + (k >> 4)) & 15);

// ------------------------------------------------------------------ start contents of our own
export const initKit = () => u8([64, 64, 128, 0, 0, 0, 64, 255, 96, 128, 128, 0, 128, 128, 128, 60, 160, 0]);
export function initPattern() {
  const d = new Uint8Array(PATTERN), k = initKit();
  for (let s = 0; s < STEPS; s++) { d.set(k.subarray(0, 17), s * STEP); d[s * STEP + S.shift] = 6; for (let t = 0; t < 3; t++) d[s * STEP + S.track + t] = 12; }
  d[P.last] = 16;
  P.lfo.forEach((l, n) => { d[l.freq] = 64; d[l.wave] = 2; d[l.target] = n ? 4 : 0; });
  P.tracks.forEach((at, n) => { d[at] = 0x80 | (n + 1); });
  return d;
}
export const initSong = () => new Uint8Array(SONG);
export function initMemory() {
  const d = new Uint8Array(MEMORY);
  for (let i = 0; i < PATTERNS; i++) d.set(initPattern(), AREAS.patterns.at(i));
  for (let i = 0; i < KITS; i++) d.set(initKit(), AREAS.kits.at(i));
  d[SYSTEM + SYS.flags] = 1; d[SYSTEM + SYS.tempo] = 82;
  return sealed(d);
}
const INIT = { patterns: initPattern, songs: initSong, kits: initKit };

/**
 * A pattern with another scale, as the unit leaves it: its last step set, the shuffle kept as far as it goes. The next place
 * is a pattern's second half in the two short scales: withPair makes and frees it.
 */
export function withScale(d, scale) {
  const out = u8(d), was = scaleOf(d);
  if (scale === was) return out;
  for (let k = 0; k < STEPS; k++) setShift(out, k, shiftOf(d, k, was), scale);
  out[P.scale] = (d[P.scale] & 0xfc) | scale; out[P.last] = SCALES[scale].last;
  return out;
}
/** The next place after pattern `d` was put before it: null when it stays as it is. */
export function pairFor(d, next) {
  const scale = scaleOf(d), pair = !!SCALES[scale].pair && !isSecondHalf(d);
  if (pair) {
    if (isSecondHalf(next) && scaleOf(next) === scale && next[P.last] === d[P.last]) return null;
    const out = withScale(next, scale); out[P.scale] = 0x80 | scale; out[P.last] = d[P.last];
    return out;
  }
  if (isSecondHalf(d) || !isSecondHalf(next)) return null;
  const out = withScale(next, 0); out[P.scale] = 0; out[P.last] = 16; // on its own again
  return out;
}

// ------------------------------------------------------------------ songs: a pattern and how often, 100 times; 0 times ends it
export function decodeSong(d) {
  const steps = [];
  for (let k = 0; k < SONG_STEPS && d[2 * k + 1]; k++) steps.push({ pattern: d[2 * k] & 63, repeats: d[2 * k + 1] });
  return steps;
}
/** What stands after the end is kept as it was. */
export function encodeSong(steps, base = initSong()) {
  const d = u8(base), n = Math.min(SONG_STEPS, steps.length);
  for (let k = 0; k < n; k++) { d[2 * k] = steps[k].pattern & 63; d[2 * k + 1] = Math.max(1, Math.min(255, steps[k].repeats ?? 1)); }
  if (n < SONG_STEPS) d[2 * n + 1] = 0;
  return d;
}

// ------------------------------------------------------------------ the editor's copy of the memory, a state per open device
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const states = new WeakMap();
export function stateOf(x) {
  const key = x?.loadedKeys ?? x?.loaded ?? x;
  if (!states.has(key)) states.set(key, { copy: null, at: 0, before: null, patterns: new Map(), songs: new Map(), kits: new Map(), place: { patterns: 0 }, waiting: null, tempo: null });
  return states.get(key);
}
export const itemAt = (st, what, i) => st[what].get(i) ?? (st.copy ? partFrom(st.copy, what, i) : INIT[what]());
/** Keep an edit; one that is as the copy holds it is no edit. */
function put(st, what, i, bytes) {
  if (st.copy && same(partFrom(st.copy, what, i), bytes)) st[what].delete(i); else st[what].set(i, u8(bytes));
}
export function keep(st, what, i, bytes) {
  put(st, what, i, bytes);
  if (what !== 'patterns') return;
  const n = placeOf(i, 16), next = pairFor(bytes, itemAt(st, what, n));
  if (next) put(st, what, n, next);
}
/** The memory `base` with every change on top. */
export function merged(st, base) {
  const d = u8(base);
  for (const what of WHAT) for (const [i, b] of st[what]) d.set(b, AREAS[what].at(i));
  return sealed(d);
}
export const clearEdits = (st) => { for (const what of WHAT) st[what].clear(); };
/** After a read: edits that say the same as the unit are none. */
export const settle = (st) => { for (const what of WHAT) for (const [i, b] of [...st[what]]) put(st, what, i, b); };
/** A pattern without the marks of steps in edit mode, which the unit clears by itself. */
const plain = (what, d) => { if (what === 'patterns') for (let o = 0; o < PATTERN; o += STEP) { d[o + S.trig] &= 0xf0; d[o + S.lock] = 0; } return d; };
/** What two memories differ in, as the unit's own numbers. */
export function differences(a, b) {
  const out = [];
  for (const what of WHAT) for (let i = 0; i < AREAS[what].count; i++) if (!same(plain(what, partFrom(a, what, i)), plain(what, partFrom(b, what, i)))) out.push(AREAS[what].name(i));
  return out;
}
export function pendingItems(st, detail) {
  return WHAT.flatMap((what) => [...st[what]].sort((a, b) => a[0] - b[0]).map(([i, b]) => ({ key: `${what}:${i}`, label: `${{ patterns: 'Pattern', songs: 'Song', kits: 'Kit' }[what]} ${AREAS[what].name(i)}`, detail: detail(what, b, i), undo: () => st[what].delete(i) })));
}
