// The Akai XR10's memory as its BULK DUMP carries it: one message, one RAM layout in OS v1.1, v2.1 and v2.2. Pure
// functions for akai-xr10.js. Read from the unit's own code and checked by running it (tools/akai/check_xr10.mjs);
// docs/devices/akai-xr10.md.
//
//   F0 47 4D 7F <nibbles, low first> F7    short: RAM B645-FEFF (v2.x, the + / Y key)
//   F0 47 4D <nibbles, low first> F7       full: RAM 8000-ACD9, then B645-FEFF (v1.1 always; v2.x with the 0 key)
//
//   8000  preset rhythms 28-50 (full dump only: they are in no ROM)
//   B645  incoming note 0-127 -> sound (97 and up: none)     B6C5  pad banks 6-10, 5 x 15 sounds
//   B710  the source of user sounds 66-97                    B730  its 5-byte sample record (akai-xr10-data.js WAVES)
//   B7D0  97 sounds + the click, 9 bytes each                BB4B  20 songs of 300 bytes
//   D2BB  99 user patterns: start, end (low byte first; 0, 0: empty)
//   D447  99 x tempo - 40, time signature (FF FF: empty)      D50D  first free address
//   D50F  the patterns' streams, in order without gaps        FE80  sound -> outgoing note (80h: none; v2.x)
//
// A sound: b0 bits 2-7 tune + 26; b0 bits 0-1 and b1 bits 6-7 fine + 8; b1 bits 0-5 sweep decay; b2 bit 7 sweep up-down,
//   bit 5 reverse, bits 0-4 sweep depth; b3, b4 worked out by the unit at each start; b5 bits 3-7 volume, bits 1-2 its
//   hidden fine part, bit 0 velocity feel; b6 bits 3-7 pan; b6 bits 0-2 and b7 bits 6-7 effect send; b7 bits 0-4 DCA
//   hold; b8 bits 3-7 DCA decay, bits 0-2 its hidden fine part. b2 bit 6 set makes the unit clear its memory.
// A pattern: events of 2 bytes, bit 7 of the first and bits 5-7 of the second the velocity (0-15), bits 0-6 of the first
//   the sound (7Fh: a rest), bits 0-4 of the second the ticks (96 a quarter) to the next event or the end; 1Fh: more
//   bytes follow and are added, up to the first below FFh.
// A song: tempo - 40, 0, 0 (third byte FFh: empty), then steps of 3 bytes ended by FFh in the third.
import { fromBase64 } from '../../core/mainlib/format.js';
import * as D from './akai-xr10-data.js';

export const HDR = [0xf0, 0x47, 0x4d];
export const TICKS = 96;
export const SOUNDS = 97;
export const REC = 9;
export const PATTERNS = 99;
export const SONGS = 20;
export const MAX_STEPS = 99;
export const MAX_HITS = 300;
export const REST = 0x7f;
const BODY = 0xb645, TOP = 0xff00;
export const BODY_SIZE = TOP - BODY;
export const PRESET_SIZE = 0xacda - 0x8000;
const at = (a) => a - BODY;
const NOTES = at(0xb645), BANKS = at(0xb6c5), SRC = at(0xb710), REFS = at(0xb730), SND = at(0xb7d0), SONG = at(0xbb4b), PTR = at(0xd2bb), HEAD = at(0xd447), FREE = at(0xd50d), OUT = at(0xfe80);
const HEAP = 0xd50f, HEAP_END = 0xfe80;
export const HEAP_SIZE = HEAP_END - HEAP;
/** The unit itself records nothing more once less than this is free. */
export const RECORD_NEEDS = HEAP_END - 0xfc17;
const WAVES = fromBase64(D.WAVES);

// ---------------------------------------------------------------- the message
/** Is it a complete XR10 dump (either form)? */
export function isMemory(raw) {
  if (!raw || raw[0] !== 0xf0 || raw[1] !== 0x47 || raw[2] !== 0x4d || raw[raw.length - 1] !== 0xf7) return false;
  const short = raw[3] === 0x7f, n = raw.length - (short ? 5 : 4);
  if (n !== 2 * (short ? BODY_SIZE : PRESET_SIZE + BODY_SIZE)) return false;
  for (let i = short ? 4 : 3; i < raw.length - 1; i++) if (raw[i] > 15) return false;
  return true;
}
/** Any message that starts as the XR10's dump does. */
export const isUnit = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x47 && raw[2] === 0x4d;
/** The bytes of a dump: BODY_SIZE of them, or the presets before them. */
export function memoryOf(raw) {
  if (!isMemory(raw)) throw new Error('Not a complete XR10 memory.');
  const p = raw[3] === 0x7f ? 4 : 3, out = new Uint8Array((raw.length - 1 - p) / 2);
  for (let i = 0; i < out.length; i++) out[i] = raw[p + 2 * i] | (raw[p + 2 * i + 1] << 4);
  return out;
}
export function memoryMessage(mem) {
  const short = mem.length === BODY_SIZE, h = short ? [...HDR, 0x7f] : HDR, out = new Uint8Array(h.length + 2 * mem.length + 1);
  out.set(h);
  mem.forEach((v, i) => { out[h.length + 2 * i] = v & 15; out[h.length + 2 * i + 1] = v >> 4; });
  out[out.length - 1] = 0xf7;
  return out;
}

// ---------------------------------------------------------------- patterns
/** [{ tick, sound, vel }], ticks -> stream. The hits in time order, at most MAX_HITS. */
export function encodeStream(hits, length) {
  const list = hits.filter((x) => x.tick >= 0 && x.tick < length).sort((a, b) => a.tick - b.tick), out = [];
  if (list.length > MAX_HITS) throw new Error(`A pattern holds at most ${MAX_HITS} hits; this one has ${list.length}.`);
  if (!list.length || list[0].tick > 0) list.unshift({ tick: 0, sound: REST, vel: 0 });
  list.forEach((x, i) => {
    let d = (list[i + 1]?.tick ?? length) - x.tick;
    out.push((x.vel & 8) << 4 | x.sound, (x.vel & 7) << 5 | Math.min(31, d));
    if (d >= 31) { d -= 31; while (d >= 255) { out.push(255); d -= 255; } out.push(d); }
  });
  return out;
}
/** -> { hits, length } (scale: 4 for the presets, whose streams count 24 ticks a quarter). */
export function decodeStream(s, scale = 1) {
  const hits = [];
  let t = 0, i = 0;
  while (i + 1 < s.length) {
    const sound = s[i] & 0x7f, vel = (s[i] >> 7) << 3 | s[i + 1] >> 5;
    let d = s[i + 1] & 31; i += 2;
    if (d === 31) { let x; do { if (i >= s.length) throw new Error('A pattern is cut short.'); x = s[i++]; d += x; } while (x === 255); }
    if (sound !== REST) hits.push({ tick: t * scale, sound, vel });
    t += d;
  }
  if (i !== s.length) throw new Error('A pattern is cut short.');
  return { hits, length: t * scale };
}
/** The time signatures: the denominators the unit has, ticks a beat. */
export const DENOMS = [[4, 96], [6, 64], [8, 48], [12, 32], [16, 24]];
export const sigOf = (b) => { const [d, ticks] = DENOMS[b & 7] ?? DENOMS[0]; return { num: (b >> 4) + 1, den: d, bar: ((b >> 4) + 1) * ticks }; };
export const sigByte = (num, den) => (num - 1) << 4 | Math.max(0, DENOMS.findIndex(([d]) => d === den));
/** A pattern of the editor's copy: tempo - 40, time signature, its stream. */
export const encodePattern = ({ tempo, sig, hits, length }) => Uint8Array.from([Math.max(0, Math.min(255, Math.round(tempo) - 40)), sig, ...encodeStream(hits, length)]);
export const decodePattern = (b) => ({ tempo: b[0] + 40, sig: b[1], ...decodeStream(b.slice(2)) });

// ---------------------------------------------------------------- songs
export const TYPES = ['IN', 'vA', 'Va', 'vB', 'Vb', 'vC', 'Vc', 'FA', 'FB', 'FC', 'BR', 'EN'];
const EMPTY_SONG = Uint8Array.from({ length: 300 }, (_, i) => (i % 3 === 2 ? 255 : 0));
/**
 * A step: { user, no (from 0), type, times 1-8, a: '[' b: '<' c: '(' open before it, x: times of ')', y of '>', z of ']'
 * after it (0: none, else 2-4) }.
 */
export function encodeSong({ tempo, steps }) {
  if (steps.length > MAX_STEPS) throw new Error(`A song holds at most ${MAX_STEPS} steps.`);
  const out = Uint8Array.from(EMPTY_SONG);
  out.set([Math.max(0, Math.min(255, Math.round(tempo) - 40)), 0, 0]);
  const n = (v) => (v > 1 ? v - 1 : 0);
  steps.forEach((s, i) => out.set([(s.a ? 0x80 : 0) | (s.b ? 0x40 : 0) | (s.c ? 0x20 : 0) | (s.times - 1) << 2 | n(s.x), n(s.y) << 6 | n(s.z) << 4 | s.type, (s.user ? 0x80 : 0) | s.no], 3 + 3 * i));
  return out;
}
export function decodeSong(b) {
  const steps = [], n = (v) => (v ? v + 1 : 0);
  for (let i = 3; i + 2 < b.length && b[i + 2] !== 255; i += 3) {
    const [p, q, r] = b.slice(i, i + 3);
    steps.push({ user: !!(r & 0x80), no: r & 0x7f, type: q & 15, times: (p >> 2 & 7) + 1, a: !!(p & 0x80), b: !!(p & 0x40), c: !!(p & 0x20), x: n(p & 3), y: n(q >> 6), z: n(q >> 4 & 3) });
  }
  return { tempo: b[0] + 40, steps };
}
/** What is wrong with a song's repeat marks, as the unit checks them: { step, text } or null. */
export function markFault(steps) {
  let a = false, b = false, c = false;
  for (const [i, s] of steps.entries()) {
    const bad = (text) => ({ step: i, text: `Step ${i + 1}: ${text}` });
    if (s.a) { if (a || b || c) return bad('[ starts where a repeat is still open'); a = true; }
    if (s.b) { if (b || c) return bad('< starts where < or ( is still open'); b = true; }
    if (s.c) { if (c) return bad('( starts where ( is still open'); c = true; }
    if (s.x) { if (!c) return bad(') has no ( before it'); c = false; }
    if (s.y) { if (!b || c) return bad(b ? '> comes before the ) of the repeat inside it' : '> has no < before it'); b = false; }
    if (s.z) { if (!a || b || c) return bad(a ? '] comes before the end of the repeat inside it' : '] has no [ before it'); a = false; }
  }
  return a || b || c ? { step: steps.length - 1, text: `${a ? '[' : b ? '<' : '('} is never closed` } : null;
}
/** The steps in the order the unit plays them (indexes; each step's own times are not spread out). */
export function playOrder(steps) {
  const out = [], start = { a: 0, b: 0, c: 0 };
  steps.forEach((s, i) => {
    if (s.a) start.a = out.length; if (s.b) start.b = out.length; if (s.c) start.c = out.length;
    out.push(i);
    for (const [k, n] of [['c', s.x], ['b', s.y], ['a', s.z]]) if (n > 1) { const seg = out.slice(start[k]); for (let r = 1; r < n && out.length < 5000; r++) out.push(...seg); }
  });
  return out;
}

// ---------------------------------------------------------------- the kit: sounds, sources, notes, pad banks
export const KIT = { sounds: 0, src: SOUNDS * REC, notes: SOUNDS * REC + 32, banks: SOUNDS * REC + 160, out: SOUNDS * REC + 235 };
export const KIT_SIZE = KIT.out + SOUNDS;
/** A kit with only values the unit can hold (bytes it works out itself at 0). */
export function cleanKit(k) {
  const x = Uint8Array.from(k);
  for (let s = 0; s < SOUNDS; s++) {
    const o = s * REC; x[o + 3] = x[o + 4] = 0; x[o + 2] &= 0xbf;
    if (x[o] >> 2 > 51) x[o] = 51 << 2 | (x[o] & 3);
    if (x[o + 6] >> 3 > 30) x[o + 6] = 30 << 3 | (x[o + 6] & 7);
  }
  for (const s of [2, 4]) x[s * REC + 5] &= 0xfe; // KICK 3 and KICK 5 have no VEL FEEL
  for (let i = 0; i < 32; i++) if (x[KIT.src + i] > 64) x[KIT.src + i] = 0;
  for (let i = 0; i < 128; i++) if (x[KIT.notes + i] >= SOUNDS) x[KIT.notes + i] = 255;
  for (let i = 0; i < 75; i++) if (x[KIT.banks + i] >= SOUNDS) x[KIT.banks + i] = 0;
  for (let i = 0; i < SOUNDS; i++) if (x[KIT.out + i] > 127) x[KIT.out + i] = 128;
  return x;
}
function kitOf(b) {
  const k = new Uint8Array(KIT_SIZE);
  k.set(b.slice(SND, SND + SOUNDS * REC)); k.set(b.slice(SRC, SRC + 32), KIT.src); k.set(b.slice(NOTES, NOTES + 128), KIT.notes);
  k.set(b.slice(BANKS, BANKS + 75), KIT.banks); k.set(b.slice(OUT, OUT + SOUNDS), KIT.out);
  return cleanKit(k);
}
function putKit(b, k) {
  for (let i = 0; i < SOUNDS * REC; i++) if (i % REC !== 3 && i % REC !== 4) b[SND + i] = k[i];
  for (let i = 0; i < 32; i++) { b[SRC + i] = k[KIT.src + i]; b.set(WAVES.slice(5 * k[KIT.src + i], 5 * k[KIT.src + i] + 5), REFS + 5 * i); }
  b.set(k.slice(KIT.notes, KIT.banks), NOTES); b.set(k.slice(KIT.banks, KIT.out), BANKS); b.set(k.slice(KIT.out), OUT);
}

// ---------------------------------------------------------------- the whole memory
const word = (b, o) => b[o] | b[o + 1] << 8;
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
/** -> { presets: Uint8Array | null, body, kit, patterns: [bytes | null] x 99, songs: [bytes | null] x 20 }. Throws on damage. */
export function parseMemory(mem) {
  if (mem.length !== BODY_SIZE && mem.length !== PRESET_SIZE + BODY_SIZE) throw new Error('Not a complete XR10 memory.');
  const cut = mem.length - BODY_SIZE, b = Uint8Array.from(mem.slice(cut)), patterns = [];
  for (let i = 0; i < PATTERNS; i++) {
    const s = word(b, PTR + 4 * i), e = word(b, PTR + 4 * i + 2);
    if (!s && !e) { patterns.push(null); continue; }
    if (s < HEAP || e <= s || e > HEAP_END) throw new Error(`User pattern ${i + 1} of this memory is damaged.`);
    const bytes = Uint8Array.from([b[HEAD + 2 * i], b[HEAD + 2 * i + 1], ...b.slice(at(s), at(e))]);
    try { decodePattern(bytes); } catch { throw new Error(`User pattern ${i + 1} of this memory is damaged.`); }
    patterns.push(bytes);
  }
  const songs = Array.from({ length: SONGS }, (_, i) => { const s = b.slice(SONG + 300 * i, SONG + 300 * i + 300); return s[2] === 255 ? null : s; });
  return { presets: cut ? Uint8Array.from(mem.slice(0, cut)) : null, body: b, kit: kitOf(b), patterns, songs };
}
export const used = (m) => m.patterns.reduce((n, p) => n + (p ? p.length - 2 : 0), 0);
export const free = (m) => HEAP_SIZE - used(m);
export function buildMemory(m) {
  if (free(m) < 0) throw new Error(`Too full: the patterns take ${-free(m)} bytes more than the unit has.`);
  const b = Uint8Array.from(m.body);
  if (!same(kitOf(b), m.kit)) putKit(b, cleanKit(m.kit));
  let a = HEAP;
  b.fill(255, at(HEAP), at(HEAP_END));
  m.patterns.forEach((p, i) => {
    const n = p ? p.length - 2 : 0, e = a + n;
    b.set(p ? [a & 255, a >> 8, e & 255, e >> 8] : [0, 0, 0, 0], PTR + 4 * i); b.set(p ? p.slice(0, 2) : [255, 255], HEAD + 2 * i);
    if (p) b.set(p.slice(2), at(a));
    a = e;
  });
  b.set([a & 255, a >> 8], FREE);
  m.songs.forEach((s, i) => b.set(s ?? EMPTY_SONG, SONG + 300 * i));
  if (!m.presets) return b;
  const out = new Uint8Array(PRESET_SIZE + BODY_SIZE); out.set(m.presets); out.set(b, PRESET_SIZE);
  return out;
}
const DIR = fromBase64(D.PRESET_DIR);
/** Preset rhythm no (27-49, from 0), type 0-11, from a full dump: { hits, length }, or null when it is not there. */
export function presetPattern(presets, no, type) {
  if (!presets || no < 27 || no > 49) return null;
  const p = (k) => word(DIR, 26 * (no - 27) + 2 * k) - 0x8000;
  try { const x = decodeStream(presets.slice(p(type), p(type + 1)), 4); return x.length ? x : null; } catch { return null; }
}

/** The start contents (OS v1.1's sounds, notes and banks, the charts of the manual), no patterns, no songs. */
export function startMemory() {
  const body = new Uint8Array(BODY_SIZE), kit = new Uint8Array(KIT_SIZE);
  kit.set(fromBase64(D.START_SOUNDS)); kit.set(fromBase64(D.START_SOURCES), KIT.src); kit.set(fromBase64(D.START_NOTES), KIT.notes); kit.set(fromBase64(D.START_BANKS), KIT.banks); kit.fill(128, KIT.out);
  body.set([0x6a, 0, 0x20, 0, 0, 0xf9, 0x79, 0x1f, 0xff], SND + SOUNDS * REC);
  return { presets: null, body, kit: cleanKit(kit), patterns: Array(PATTERNS).fill(null), songs: Array(SONGS).fill(null) };
}
