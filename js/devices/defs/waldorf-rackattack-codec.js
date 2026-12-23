// Waldorf RackAttack, OS 1.03: messages and data blocks (docs/devices/waldorf-rackattack.md).
//
// SysEx F0 3E 11 <device ID, 7F = all> <type> ... <sum> F7; sum: everything from the type on, 7 bits; 7F always holds.
// Types: 00 / 10 a sound, 01 / 11 a program's header, 03 / 13 a pattern, 04 / 14 the settings, 05 / 15 an effect
// (0x asks, 1x is the data, 2x changes one value) and 07 a command: 1 store, 2 open a place, 3 the whole program asked
// for, 4 the starting program. A place's first byte: 20 the program playing, 30 a second program in memory, which goes to
// and from the 50 stored ones (07) and is not heard.

import { INIT_SOUND, LABELS } from './waldorf-rackattack-data.js';

export const PADS = 24;
export const PROGRAMS = 50;
export const STEPS = 128;
export const EDIT = 0x20;
export const BUFFER = 0x30;
export const HEAD = 40;          // a program: its header, 24 sounds of 251 bytes, 4 effects of 18
export const SOUND = 251;        // a sound: 108 bytes, then its pattern (15 bytes and the 128 steps)
export const PATTERN_AT = 108;
export const STEPS_AT = 123;
export const LAST = SOUND - 1;   // step 128: the unit leaves it out of every pattern it receives, but takes it as a single change
export const FX = 18;
export const FX_AT = HEAD + PADS * SOUND;
export const PROGRAM = FX_AT + 4 * FX;
export const SETTINGS = 200;     // the first 25 are used
export const FIXED = 0x31;       // the settings' first byte
export const soundAt = (n) => HEAD + n * SOUND;
export const fxAt = (n) => FX_AT + n * FX;
const [SOUND_DUMP, PATTERN_DUMP] = [109, 143]; // a sound's message holds its pattern mode too

export const two = (v) => String(v).padStart(2, '0');
export const slot = (n) => `P${two(n + 1)}`;
export const padName = (n, label) => `${two(n + 1)} ${LABELS[label & 127]}`;

// ------------------------------------------------------------------ messages
const HDR = [0xf0, 0x3e, 0x11];
const sum7 = (b) => b.reduce((a, v) => a + v, 0) & 0x7f;
const wrap = (ctx, ...d) => [...HDR, ctx?.deviceId ?? 0x7f, ...d, sum7(d), 0xf7];
const at14 = (v) => [v >> 7, v & 127];
export const STORE = 1, OPEN = 2, DUMP = 3, INIT = 4;
export const M = {
  askSound: (ctx, loc, n) => wrap(ctx, 0x00, loc, n),
  askHeader: (ctx, loc, n = 0) => wrap(ctx, 0x01, loc, n),
  askPattern: (ctx, loc, n) => wrap(ctx, 0x03, loc, n),
  askSettings: (ctx) => wrap(ctx, 0x04),
  askFx: (ctx, loc, n) => wrap(ctx, 0x05, loc, n),
  /** Everything of a program, asked for piece by piece: 2.5 s, where the unit's own dump (07 03) takes 6.5 s. */
  askProgram: (ctx, loc, n = 0) => [M.askHeader(ctx, loc, n), ...[M.askSound, M.askPattern].flatMap((f) => Array.from({ length: PADS }, (_, i) => f(ctx, loc, i))), ...[0, 1, 2, 3].map((i) => M.askFx(ctx, loc, i))],
  command: (ctx, what, loc, n = 0) => wrap(ctx, 0x07, what, loc, n),
  sound: (ctx, loc, n, d) => wrap(ctx, 0x10, loc, n, ...d.slice(0, SOUND_DUMP)),
  header: (ctx, loc, n, d) => wrap(ctx, 0x11, loc, n, ...d.slice(0, HEAD)),
  pattern: (ctx, loc, n, d) => wrap(ctx, 0x13, loc, n, ...d.slice(PATTERN_AT, SOUND)),
  settings: (ctx, d) => wrap(ctx, 0x14, ...d.slice(0, SETTINGS)),
  fx: (ctx, loc, n, d) => wrap(ctx, 0x15, loc, n, ...d.slice(0, FX)),
  /** One byte of a sound, its pattern's bytes from 108 on. */
  soundByte: (ctx, n, at, v) => (at < PATTERN_AT ? wrap(ctx, 0x20, EDIT, n, ...at14(at), v) : wrap(ctx, 0x23, EDIT, n, ...at14(at - PATTERN_AT), v)),
  headerByte: (ctx, at, v) => wrap(ctx, 0x21, EDIT, 0, ...at14(at), v),
  fxByte: (ctx, n, at, v) => wrap(ctx, 0x25, EDIT, n, ...at14(at), v),
  setting: (ctx, at, v) => wrap(ctx, 0x24, ...at14(at), v),
  /** Any byte of a program, by its place in the 6136. */
  programByte: (ctx, at, v) => {
    if (at < HEAD) return M.headerByte(ctx, at, v);
    return at < FX_AT ? M.soundByte(ctx, Math.floor((at - HEAD) / SOUND), (at - HEAD) % SOUND, v) : M.fxByte(ctx, Math.floor((at - FX_AT) / FX), (at - FX_AT) % FX, v);
  },
  /** To the edit buffer with step 128 on its own; the second program in memory takes no single changes. */
  wholeSound: (ctx, loc, n, d) => [M.sound(ctx, loc, n, d), M.pattern(ctx, loc, n, d), ...(loc === EDIT ? [M.soundByte(ctx, n, LAST, d[LAST])] : [])],
  program: (ctx, loc, n, d) => [
    M.header(ctx, loc, n, d),
    ...Array.from({ length: PADS }, (_, i) => M.sound(ctx, loc, i, d.slice(soundAt(i)))),
    ...Array.from({ length: PADS }, (_, i) => M.pattern(ctx, loc, i, d.slice(soundAt(i)))),
    ...Array.from({ length: 4 }, (_, i) => M.fx(ctx, loc, i, d.slice(fxAt(i)))),
    ...(loc === EDIT ? Array.from({ length: PADS }, (_, i) => M.soundByte(ctx, i, LAST, d[soundAt(i) + LAST])) : []),
  ],
};
/** The messages of the unit's own dump of a program. */
export const PROGRAM_MESSAGES = 1 + 2 * PADS + 4;
/** A pattern of a sound or program that plays step 128. */
export const usesLast = (d) => (d.length === SOUND ? d[109] === 127 : Array.from({ length: PADS }, (_, n) => d[soundAt(n) + 109] === 127).some(Boolean));
/** The same data for the unit: step 128 counts only in a pattern as long as that. */
export const kept = (a, b) => a.length === b.length && a.every((v, i) => v === b[i] || (a.length === SOUND ? i === LAST && a[109] < 127 : i >= HEAD && i < FX_AT && (i - HEAD) % SOUND === LAST && a[i - LAST + 109] < 127));

export const isOurs = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x3e && raw[2] === 0x11 && raw[raw.length - 1] === 0xf7;
const LEN = { 0x00: 2, 0x01: 2, 0x03: 2, 0x04: 0, 0x05: 2, 0x07: 3, 0x10: 2 + SOUND_DUMP, 0x11: 2 + HEAD, 0x13: 2 + PATTERN_DUMP, 0x14: SETTINGS, 0x15: 2 + FX, 0x20: 5, 0x21: 5, 0x23: 5, 0x24: 3, 0x25: 5 };
/** {type, loc, n, data} of a whole message with a good sum, else null. data: what follows the place (the settings: all of it). */
export function parse(raw) {
  if (!isOurs(raw) || raw.length < 7) return null;
  const type = raw[4];
  const d = raw.slice(5, -2);
  const sum = raw[raw.length - 2];
  if (d.length !== LEN[type] || (sum !== 0x7f && sum !== sum7(Array.from(raw.slice(4, -2))))) return null;
  if (type === 0x07) return { type, what: d[0], loc: d[1], n: d[2], data: [] };
  if ([0x04, 0x14, 0x24].includes(type)) return { type, data: d };
  return { type, loc: d[0] === EDIT ? EDIT : BUFFER, n: d[1], data: d.slice(2) };
}
export const isDump = (m) => !!m && m.type >= 0x10 && m.type < 0x20;
/** Where a program message's data goes in the 6136 bytes. */
export const placeOf = ({ type, n }) => ({ 0x10: soundAt(n), 0x11: 0, 0x13: soundAt(n) + PATTERN_AT, 0x15: fxAt(n) })[type];
/** Puts a dump or a change of one value of the program playing into `d`; false when it is not one. */
export function applyTo(d, m) {
  if (!m || m.loc !== EDIT || (m.type & 15) === 7) return false;
  const at = placeOf({ type: 0x10 | (m.type & 15), n: m.n });
  if (m.type >= 0x20) d[at + (m.data[0] << 7 | m.data[1])] = m.data[2];
  else if (m.type >= 0x10) d.set(m.data, at);
  else return false;
  return true;
}

// ------------------------------------------------------------------ data
const u7 = [0, 127];
const RANGE = new Map(Object.entries({
  1: [0, 11], 4: [0, 3], 7: [0, 3], 8: [0, 5], 12: [0, 3], 13: [0, 5], 16: [0, 11], 19: [0, 3], 22: [0, 3], 23: [0, 5], 32: [0, 3], 33: [0, 5], 37: [0, 49], 38: [0, 7],
  45: [0, 3], 46: [0, 5], 49: [0, 3], 50: [0, 5], 56: [0, 3], 57: [0, 5], 61: [0, 3], 62: [0, 5], 76: [0, 5], 77: [0, 24], 78: [0, 1], 80: [0, 5], 81: [0, 24], 83: [0, 5],
  85: [0, 8], 86: [0, 3], 88: [0, 17], 89: [16, 112], 92: [0, 4], 94: [0, 3], 96: [0, 1], 97: [0, 4], 100: [0, 10], 102: [0, 1],
  108: [0, 4], 110: [0, 18], 111: [0, 18], 112: [0, 3], 113: [0, 5], 114: [0, 1], 115: [1, 127], 116: [1, 127], 117: [1, 127], 118: [0, 4],
}).map(([k, v]) => [Number(k), v]));
/** The range of byte i of a sound. */
export const soundRange = (i) => (i >= STEPS_AT ? [0, 3] : RANGE.get(i) ?? u7);
const HEAD_RANGE = { 17: [0, 1], 18: [0, 25], 20: [0, 23], 21: [1, 127], 22: [0, 23], 23: [1, 127], 24: [0, 23], 25: [1, 127], 26: [0, 23], 27: [1, 127], 29: [0, 2] };
export const headRange = (i) => (i > 0 && i < 17 ? [32, 127] : HEAD_RANGE[i] ?? u7);
/** The effect types FX1 and FX2 have; FX3 and FX4 the first five and Lo-Fi (as 5). */
export const FX_TYPES = ['Bypass', 'Chorus', 'Flanger', 'Phaser', 'Overdrive', 'Delay', 'Mod Delay', 'Reverb', 'Lo-Fi'];
export const FX_TYPES_34 = ['Bypass', 'Chorus', 'Flanger', 'Phaser', 'Overdrive', 'Lo-Fi'];
const clampTo = ([lo, hi], v, def) => (v >= lo && v <= hi ? v : def);

export const initSound = () => { const d = new Uint8Array(SOUND); d.set(INIT_SOUND); return d; };
const INIT_DATA = initSound();
/** The FM control source of 107 factory sounds: past the end of the unit's list, and it takes it in a whole sound, so it stays. */
export const FM_31 = 31; // and a crack length above 49, in 73 of them, is endless as 49 is
/** The unit takes any byte of a dump unchecked, so nothing out of range is ever sent: such a byte is the starting sound's. */
export const cleanSound = (d) => Uint8Array.from(INIT_DATA, (def, i) => (i === 13 && d[i] === FM_31 ? FM_31 : i === 37 && d[i] > 49 ? 49 : clampTo(soundRange(i), d[i] ?? def, i === 89 ? 64 : def)));

const headText = (t) => Array.from(t.padEnd(16), (c) => c.charCodeAt(0));
export function initProgram() {
  const d = new Uint8Array(PROGRAM);
  d.set([0x10, ...headText('Ini Program v1.1'), 0, 0, 0, 0, 100, 1, 100, 2, 100, 2, 100]);
  for (let i = 0; i < PADS; i++) {
    d.set(INIT_DATA, soundAt(i));
    // as the unit starts one: sounds 13-24 play tuned from C2 up, on channels 1-12
    d.set(i < 12 ? [1, 64, 36 + i, 36 + i] : [i - 11, 64, 48, 127], soundAt(i) + 88);
  }
  return d;
}
const INIT_HEAD = initProgram().slice(0, HEAD);
export function cleanProgram(d) {
  const o = new Uint8Array(PROGRAM);
  for (let i = 0; i < HEAD; i++) o[i] = clampTo(headRange(i), d[i] ?? 0, i > 0 && i < 17 ? 32 : INIT_HEAD[i]);
  for (let i = 0; i < PADS; i++) o.set(cleanSound(d.slice(soundAt(i), soundAt(i) + SOUND)), soundAt(i));
  for (let f = 0; f < 4; f++) {
    const x = Array.from({ length: FX }, (_, i) => (d[fxAt(f) + i] ?? 0) & 127);
    if (x[0] >= (f < 2 ? FX_TYPES : FX_TYPES_34).length) x[0] = 0;
    if (x[1] > 8) x[1] = 1;
    o.set(x, fxAt(f));
  }
  return o;
}
export const padOf = (d, n) => d.slice(soundAt(n), soundAt(n) + SOUND);

/** The settings of a new unit, by the OS's own list of starting values. */
export const SETTING_RANGES = [[FIXED, FIXED], [0, 15], [1, 127], u7, u7, [0, 3], [54, 74], [0, 16], [0, 126], u7, [0, 7], u7, u7, u7, [0, 25], u7, [0, 1], [0, 1], [0, 1], [0, 1], [0, 1], [0, 1], u7, [0, 1], [0, 1]];
const NEW = [FIXED, 6, 16, 16, 10, 0, 64, 0, 0, 100, 0, 0, 0, 36, 10, 20, 0, 0, 0, 0, 0, 0, 0, 0, 0];
export const initSettings = () => { const d = new Uint8Array(SETTINGS); d.set(NEW); return d; };
export const cleanSettings = (d) => Uint8Array.from({ length: SETTINGS }, (_, i) => (i < 25 ? (i ? clampTo(SETTING_RANGES[i], d[i] ?? NEW[i], NEW[i]) : FIXED) : (d[i] ?? 0) & 127));
