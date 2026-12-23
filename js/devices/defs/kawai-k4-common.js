// Kawai K4 (1989) and K4r (its rack version): one operating system in two builds, one memory format, one SysEx protocol.
// Everything here is read from the units' own code (K4 1.4 and K4r 1.4; addresses are the K4's) and checked by running that
// code in an emulator (tools/kawai/upd78k3.mjs, k4_machine.mjs, check_k4.mjs). See docs/devices/kawai-k4.md.
//
// SysEx: F0 40 <channel> <function> 00 04 ... F7; the channel must be the unit's RCV CH (there is no "all").
//   00 s1 s2  request one block        20 s1 s2 data  one block, to the memory
//   01 s1 s2  request a bank           21 s1 s2 data  a bank, to the memory
//   02 00 00  request everything       22 s1 00 data  everything, to the memory
//                                      23 s1 s2 data  one block, to the EDIT buffer (in no Kawai document; 7AE0...)
//   10 00 04 number (source << 1 | value bit 7) (value & 7F)   one parameter of the edit buffers
//   30 00 04 s1   INT (0) or EXT (2) for the program changes that follow; it also loads the current sound again
//   40 done, 41 error, 42 protected, 43 no card: the unit's answers to 20-23
//   s1 0 INT / 2 EXT: s2 00-3F singles, 40-7F multis; s1 1 INT / 3 EXT: s2 00-1F effects, 20 the drum section.
// The checksum of a block is (A5h + its bytes) & 7Fh. The drum section is 62 blocks of 10 bytes, each with its own.
//
// What the OS does with a block sent to the edit buffer (found running it):
//   - a single is taken in SINGLE mode only, a multi in MULTI mode only (else answer 41)
//   - the sound's effect patch is not loaded with it: parameter 0B loads one, and only when its value changes
//   - an effect block gets the default parameters of its type, and its pans reach the output only when a pan message changes one
// so loadSingle, loadMulti and loadEffect below send what completes them.

import { readParam, writeParam } from '../../core/model/memmap.js';
import { toast } from '../../core/ui/dom.js';
import { charRange } from '../generic/namefield.js';
import { programList } from '../generic/program-list.js';
import { WAVES, EFFECTS, INIT_SINGLE, INIT_MULTI, INIT_DRUM_COMMON, INIT_DRUM_KEY } from './kawai-k4-data.js';
import { k4Translator } from './kawai-k4-translate.js';

export const SINGLE_SIZE = 130;
export const MULTI_SIZE = 76;
export const EFFECT_SIZE = 34;
export const DRUM_SIZE = 682; // 62 blocks of 11 bytes, their checksums included
export const DRUM_KEYS = 61;
export const FIRST_KEY = 36; // C1
const SIZES = { single: SINGLE_SIZE, multi: MULTI_SIZE, effect: EFFECT_SIZE };
const COUNTS = { single: 64, multi: 64, effect: 32 };

const hex = (s) => Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16));
export const checksum = (b) => Array.from(b).reduce((a, x) => a + x, 0xa5) & 0x7f;
const dev = (ctx) => (ctx?.deviceId ?? 0) & 15;

export const initSingle = () => hex(INIT_SINGLE);
export const initMulti = () => hex(INIT_MULTI);
/** A new effect patch: type 1 with its own parameters, pans in the middle, sends full (the ROM's is a counting pattern). */
export const initEffect = () => { const d = new Uint8Array(EFFECT_SIZE); EFFECTS[0].slice(1).forEach((p, i) => { d[1 + i] = p[1]; }); for (let s = 0; s < 8; s++) d.set([7, 100, 100], 10 + 3 * s); return d; };
export const initDrum = () => {
  const d = new Uint8Array(DRUM_SIZE);
  d.set(hex(INIT_DRUM_COMMON), 0);
  for (let k = 0; k < DRUM_KEYS; k++) d.set(hex(INIT_DRUM_KEY), 11 * (k + 1));
  return drumSums(d);
};
/** The drum section with the checksum of every block. */
export function drumSums(d) {
  const x = Uint8Array.from(d, (v) => v & 0x7f);
  for (let i = 0; i < DRUM_SIZE; i += 11) x[i + 10] = checksum(x.subarray(i, i + 10));
  return x;
}

// ------------------------------------------------------------------ messages
const head = (ctx, fn) => [0xf0, 0x40, dev(ctx), fn, 0x00, 0x04];
/** Where an object's slot is in the protocol: [s1, s2] (card: the card's memory). */
export function place(object, card, i = 0) {
  const ext = card ? 2 : 0;
  if (object === 'single') return [ext, i & 63];
  if (object === 'multi') return [ext, 0x40 | (i & 63)];
  if (object === 'effect') return [ext | 1, i & 31];
  return [ext | 1, 0x20];
}
export const requestBlock = (object, card, i, ctx) => [...head(ctx, 0x00), ...place(object, card, i), 0xf7];
export const requestBank = (object, card, ctx) => [...head(ctx, 0x01), ...place(object, card, 0), 0xf7];
export const requestAll = (card, ctx) => [...head(ctx, 0x02), card ? 2 : 0, 0x00, 0xf7];
const body = (object, d) => {
  if (object === 'drum') return Array.from(drumSums(d));
  const b = Array.from(d, (x) => x & 0x7f);
  return [...b, checksum(b)];
};
/** One block to the memory (edit false) or to the edit buffer. */
export const block = (object, d, { card = 0, slot = 0, edit = false } = {}, ctx) => [...head(ctx, edit ? 0x23 : 0x20), ...place(object, edit ? 0 : card, slot), ...body(object, d), 0xf7];
/** One parameter; sel: the source (0-3), the submix (0-7) or the drum key (0-60). */
export const param = (n, v, sel, ctx) => [...head(ctx, 0x10), n, (sel << 1) | ((v >> 7) & 1), v & 0x7f, 0xf7];
/** INT or EXT, then the program change: 0-63 singles, 64-127 multis. */
export const select = (object, card, i, ctx) => [[...head(ctx, 0x30), card ? 2 : 0, 0xf7], [0xc0 | dev(ctx), (object === 'multi' ? 64 : 0) + i]];

const FX = 0x0b; // the effect patch: byte 0B of a single and of a multi, parameter 0B
/**
 * A whole single or multi into the edit buffer, then its effect patch: the block does not load it, a parameter 0B that
 * changes the single's byte does (in MULTI mode it loads the multi's patch), and one of the two always changes it. The
 * block itself holds the sound as it is, so a file of it reads back whole.
 */
const withPatch = (object, d, ctx) => [block(object, d, { edit: true }, ctx), param(FX, (d[FX] + 1) & 31, 0, ctx), param(FX, d[FX] & 31, 0, ctx)];
export const loadSingle = (d, ctx) => withPatch('single', d, ctx);
export const loadMulti = (d, ctx) => withPatch('multi', d, ctx);
/**
 * A whole effect into the edit buffer, then its three parameters. A pan reaches the output only when a pan message changes
 * it, and then all eight do (K4 always; K4r 7C76-7CD2 when it goes to or from an individual output): so submix 1 goes to
 * another value and back.
 */
export const loadEffect = (d, ctx, rack) => {
  const pan = d[10], other = rack ? (pan === 20 ? 19 : 20) : pan === 14 ? 13 : 14;
  return [
    block('effect', d, { edit: true }, ctx),
    ...[1, 2, 3].map((i) => param(0x52 + i, d[i], 0, ctx)),
    param(0x56, other, 0, ctx), param(0x56, pan, 0, ctx),
  ];
};
export const loadDrum = (d, ctx) => [block('drum', d, { edit: true }, ctx)];
const LOAD = { single: loadSingle, multi: loadMulti, effect: loadEffect, drum: loadDrum };

const isK4 = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x40 && raw[4] === 0x00 && raw[5] === 0x04 && raw[raw.length - 1] === 0xf7;
export const statusOf = (raw) => (isK4(raw) && raw.length === 7 && raw[3] >= 0x40 && raw[3] <= 0x43 ? raw[3] : null);
export const STATUS_TEXT = {
  0x41: 'refused the data. A single is taken in SINGLE mode only, a multi in MULTI mode only.',
  0x42: 'did not store it: its memory is protected (INTERNAL or CARD PROTECT, SYSTEM).',
  0x43: 'has no card in its slot.',
};

function split(object, card, bytes) {
  const n = SIZES[object];
  const out = [];
  for (let i = 0; i * (n + 1) < bytes.length; i++) {
    const b = bytes.subarray(i * (n + 1), (i + 1) * (n + 1));
    if (checksum(b.subarray(0, n)) !== b[n]) return null;
    out.push({ object, card, slot: i, data: Uint8Array.from(b.subarray(0, n)) });
  }
  return out;
}
const drumItem = (card, bytes) => {
  const same = drumSums(bytes);
  return same.every((v, i) => v === bytes[i]) ? [{ object: 'drum', card, slot: 0, data: same }] : null;
};
/** The blocks a dump holds: [{object, card, slot, data, edit}], or null when it is no (whole) K4 dump. */
export function decode(raw) {
  if (!isK4(raw) || raw[3] < 0x20 || raw[3] > 0x23) return null;
  const r = raw instanceof Uint8Array ? raw : Uint8Array.from(raw);
  const [fn, s1, s2] = [r[3], r[6], r[7]];
  const card = s1 & 2 ? 1 : 0;
  const b = r.subarray(8, -1);
  if (s1 > 3) return null;
  if (fn === 0x20 || fn === 0x23) {
    if (s1 & 1 && s2 === 0x20) return b.length === DRUM_SIZE ? drumItem(card, b)?.map((x) => ({ ...x, edit: fn === 0x23 })) ?? null : null;
    const object = s1 & 1 ? 'effect' : s2 & 0x40 ? 'multi' : 'single';
    if ((s1 & 1 && s2 > 0x1f) || b.length !== SIZES[object] + 1) return null;
    return split(object, card, b)?.map((x) => ({ ...x, slot: s2 & (COUNTS[object] - 1), edit: fn === 0x23 })) ?? null;
  }
  if (fn === 0x21) {
    const object = s1 & 1 ? 'effect' : s2 & 0x40 ? 'multi' : 'single';
    return b.length === COUNTS[object] * (SIZES[object] + 1) ? split(object, card, b) : null;
  }
  // everything: the singles, the multis, the drum section, the effects
  const [s, m] = [64 * (SINGLE_SIZE + 1), 64 * (MULTI_SIZE + 1)];
  const e = 32 * (EFFECT_SIZE + 1);
  if (b.length !== s + m + DRUM_SIZE + e) return null;
  const parts = [split('single', card, b.subarray(0, s)), split('multi', card, b.subarray(s, s + m)), drumItem(card, b.subarray(s + m, s + m + DRUM_SIZE)), split('effect', card, b.subarray(s + m + DRUM_SIZE))];
  return parts.every(Boolean) ? parts.flat() : null;
}

// ------------------------------------------------------------------ texts, as the display writes them
const signed = (v) => (v > 50 ? `+${v - 50}` : String(v - 50));
const list = (texts, from = 0) => texts.map((t, i) => [i + from, t]);
const numbers = (n, first = 1) => Array.from({ length: n }, (_, i) => [i, String(i + first)]);
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteText = (n, octave) => `${NOTES[n % 12]}${Math.floor(n / 12) + octave}`;
const FIXED_KEYS = Array.from({ length: 116 }, (_, n) => [n, noteText(n, -1)]);
const ZONE_KEYS = Array.from({ length: 128 }, (_, n) => [n, noteText(n, -2)]);
const SHAPES = list(['TRI', 'SAW', 'SQR', 'RND']);
const ON_OFF = list(['OFF', 'ON']);
const SUBMIX = list([...'ABCDEFGH']);
const SEMITONES = Array.from({ length: 49 }, (_, v) => [v, v > 24 ? `+${v - 24}` : String(v - 24)]);
export const WAVE_OPTIONS = WAVES.map((n, i) => [i, `${i + 1} ${n}`]);
export const slotText = (card, i) => `${card ? 'E' : 'I'}${'ABCD'[i >> 4]}-${(i & 15) + 1}`;
const PANS = Array.from({ length: 15 }, (_, v) => [v, v > 7 ? `+${v - 7}` : String(v - 7)]);
const effectName = (d) => EFFECTS[d[0] & 15][0];
const nameOf = (d) => String.fromCharCode(...d.subarray(0, 10)).replace(/[^\x20-\x7e]/g, ' ').trimEnd();

const CURVES = numbers(8);
const CURVE_HELP = 'Level over velocity. 1 even, 2 quick to rise, 3 and 4 slow to rise, 5 silent when played hard, 6 sounds only when played hard, 7 steep at both ends, 8 low, then a jump';
const amount = { min: 0, max: 100, bits: 7 };
const plusMinus = { ...amount, format: signed };

// ------------------------------------------------------------------ the single
// num: the parameter's number in a parameter message, sel its source (a filter: 0 for the first, 2 for the second)
const modeOf = (d) => d[0x0d] & 3; // 0 NORM, 1 TWIN, 2 DBL
const NORM_HIDES = (d) => (modeOf(d) === 0 ? { hidden: true } : {});
const ONLY_TWIN = (d) => (modeOf(d) === 1 ? {} : { hidden: true });

function singleParams(rack) {
  const C = (num, offset, label, group, extra) => ({ key: `c${num.toString(16)}`, section: 'common', group, label, offset, num, sel: 0, ...extra });
  const common = [
    C(0x0a, 0x0a, 'Volume', 'Single', amount),
    C(FX, FX, rack ? 'Output patch' : 'Effect patch', 'Single', { bits: 5, ...effectList(rack), help: rack ? 'The output patch the single plays through: the pan or individual output of its submix' : 'The effect patch the single plays through' }),
    C(0x0c, 0x0c, 'Submix', 'Single', { bits: 3, options: SUBMIX, help: rack ? 'The channel of the output patch the single goes to' : 'The channel of the effect patch the single goes to (its pan and effect sends)' }),
    C(0x0d, 0x0d, 'Source mode', 'Common', { bits: 2, options: list(['NORM', 'TWIN', 'DBL']), relayout: true, help: 'NORM: sources 1 and 2 through one filter, 16 notes. TWIN: sources 1 and 2 through filter 1, 3 and 4 through filter 2, 8 notes. DBL: all four through filter 1, 8 notes' }),
    C(0x0e, 0x0d, 'Poly mode', 'Common', { shift: 2, bits: 2, options: list(['PLY1', 'PLY2', 'SOL1', 'SOL2']), help: 'PLY1: a repeated note cuts off the one before. PLY2: it overlaps it. SOL1, SOL2: one note at a time' }),
    C(0x0f, 0x0d, 'AM 1>2', 'Common', { shift: 4, bits: 1, options: ON_OFF, help: 'Source 1 modulates the level of source 2 (ring modulation)' }),
    C(0x10, 0x0d, 'AM 3>4', 'Common', { shift: 5, bits: 1, options: ON_OFF, dynamic: NORM_HIDES, help: 'Source 3 modulates the level of source 4' }),
    C(0x12, 0x0f, 'Bender range', 'Common', { bits: 4, min: 0, max: 12, help: 'Semitones' }),
    C(0x21, 0x1d, 'Press > freq', 'Common', { ...plusMinus, help: 'Pitch by key pressure, for the sources with Press on' }),
    ...[0, 1, 2, 3].map((s) => ({ key: `mute${s}`, section: 'common', group: 'Sources on', label: `S${s + 1}`, offset: 0x0e, shift: s, bits: 1, whole: true,
      options: [[1, 'OFF'], [0, 'ON']], control: 'switch', ...(s > 1 ? { dynamic: NORM_HIDES } : {}), help: 'A source switched off is silent (the S1-S4 buttons)' })),
    C(0x13, 0x0f, 'Wheel assign', 'Wheel', { shift: 4, bits: 2, options: list(['VIB', 'LFO', 'DCF']), help: 'What the modulation wheel moves: the vibrato, the LFO on the filter, or the cutoff' }),
    C(0x15, 0x11, 'Wheel depth', 'Wheel', plusMinus),
    C(0x16, 0x12, 'Time', 'Auto bend', { ...amount, help: 'How long the bend takes; also the delay before the vibrato' }),
    C(0x17, 0x13, 'Depth', 'Auto bend', { ...plusMinus, help: 'Where the pitch starts: above (+) or below (-) the note, for the sources with Vib / a.bend on' }),
    C(0x18, 0x14, 'KS > time', 'Auto bend', plusMinus),
    C(0x19, 0x15, 'Vel > depth', 'Auto bend', plusMinus),
    C(0x11, 0x0e, 'Shape', 'Vibrato', { shift: 4, bits: 2, options: SHAPES }),
    C(0x14, 0x10, 'Speed', 'Vibrato', amount),
    C(0x1b, 0x17, 'Depth', 'Vibrato', plusMinus),
    C(0x1a, 0x16, 'Press depth', 'Vibrato', plusMinus),
    C(0x1c, 0x18, 'Shape', 'LFO', { bits: 2, options: SHAPES }),
    C(0x1d, 0x19, 'Speed', 'LFO', amount),
    C(0x1e, 0x1a, 'Delay', 'LFO', amount),
    C(0x1f, 0x1b, 'Depth', 'LFO', { ...plusMinus, help: 'The LFO moves the filter, where its LFO switch is on' }),
    C(0x20, 0x1c, 'Press depth', 'LFO', plusMinus),
  ];
  const source = (s) => {
    const S = (num, offset, label, group, extra) => ({ key: `s${s + 1}_${num.toString(16)}`, section: `s${s + 1}`, group, label, offset: offset + s, num, sel: s, ...extra, ...(s > 1 ? { dynamic: (d, ctx) => (modeOf(d) === 0 ? { hidden: true } : extra.dynamic?.(d, ctx) || {}) } : {}) });
    return [
      S(0x24, 0x26, 'Wave', 'DCO', { options: WAVE_OPTIONS, help: 'The K4 shows the number; the names are Kawai\'s wave list',
        get: (d) => ((d[0x22 + s] & 1) << 7) | (d[0x26 + s] & 0x7f), set: (d, v) => { d[0x22 + s] = (d[0x22 + s] & 0x7e) | (v >> 7); d[0x26 + s] = v & 0x7f; } }),
      S(0x25, 0x2a, 'Coarse', 'DCO', { bits: 6, options: SEMITONES, control: 'knob', min: 0, max: 48, format: (v) => (v > 24 ? `+${v - 24}` : String(v - 24)), help: 'Semitones, while Key track is on' }),
      S(0x28, 0x32, 'Fine', 'DCO', plusMinus),
      S(0x26, 0x2a, 'Key track', 'DCO', { shift: 6, bits: 1, options: ON_OFF, help: 'Off: every key plays the Fixed key' }),
      S(0x27, 0x2e, 'Fixed key', 'DCO', { bits: 7, options: FIXED_KEYS, dynamic: (d) => (d[0x2a + s] & 0x40 ? { hidden: true } : {}), help: 'The pitch of every key while Key track is off' }),
      S(0x29, 0x36, 'Press', 'DCO', { bits: 1, options: ON_OFF, help: 'Key pressure bends this source (Press > freq, Common)' }),
      S(0x2a, 0x36, 'Vib / a.bend', 'DCO', { shift: 1, bits: 1, options: ON_OFF, help: 'The vibrato and the auto bend reach this source' }),
      S(0x22, 0x1e, 'Delay', 'Source', { ...amount, help: 'Time before the source sounds. Source 1 also sets the delay and the curves of filter 1, source 3 those of filter 2' }),
      S(0x2b, 0x36, 'Vel curve', 'Source', { shift: 2, bits: 3, options: CURVES, help: CURVE_HELP }),
      S(0x23, 0x22, 'KS curve', 'Source', { shift: 4, bits: 3, options: CURVES, help: 'Key scaling from C1 to C6. 1 even, 2 mostly high keys, 3 mostly low keys, 4 rises from F#2 to F#4, 5 a split at F#3, 6 a peak at F#3, 7 only above E4, 8 rises up to C3' }),
      S(0x2c, 0x3a, 'Level', 'DCA', amount),
      S(0x2d, 0x3e, 'Attack', 'DCA', amount),
      S(0x2e, 0x42, 'Decay', 'DCA', amount),
      S(0x2f, 0x46, 'Sustain', 'DCA', amount),
      S(0x30, 0x4a, 'Release', 'DCA', amount),
      S(0x31, 0x4e, 'Vel depth', 'DCA mod', plusMinus),
      S(0x32, 0x52, 'Press depth', 'DCA mod', plusMinus),
      S(0x33, 0x56, 'KS depth', 'DCA mod', plusMinus),
      S(0x34, 0x5a, 'Vel', 'DCA time mod', { ...plusMinus, help: 'Attack time by velocity' }),
      S(0x35, 0x5e, 'Release vel', 'DCA time mod', { ...plusMinus, help: 'Release time by release velocity' }),
      S(0x36, 0x62, 'KS', 'DCA time mod', { ...plusMinus, help: 'Attack and decay time by the key' }),
    ];
  };
  const filter = (f) => {
    const F = (num, offset, label, group, extra) => ({ key: `f${f + 1}_${num.toString(16)}`, section: `f${f + 1}`, group, label, offset: offset + f, num, sel: f * 2, ...extra, ...(f ? { dynamic: ONLY_TWIN } : {}) });
    return [
      F(0x37, 0x66, 'Cutoff', 'DCF', amount),
      F(0x38, 0x68, 'Resonance', 'DCF', { bits: 3, min: 0, max: 7, help: 'In NORM and TWIN 0 and 1 sound the same, as do 2 and 3, 4 and 5, 6 and 7' }),
      F(0x39, 0x68, 'LFO', 'DCF', { shift: 3, bits: 1, options: ON_OFF, help: 'The LFO moves the cutoff (LFO, Common)' }),
      F(0x3a, 0x6a, 'Vel depth', 'DCF', plusMinus),
      F(0x3b, 0x6c, 'Press depth', 'DCF', plusMinus),
      F(0x3c, 0x6e, 'KS depth', 'DCF', plusMinus),
      F(0x3d, 0x70, 'Env depth', 'DCF mod', plusMinus),
      F(0x3e, 0x72, 'Env vel depth', 'DCF mod', plusMinus),
      F(0x3f, 0x74, 'Attack', 'DCF envelope', amount),
      F(0x40, 0x76, 'Decay', 'DCF envelope', amount),
      F(0x41, 0x78, 'Sustain', 'DCF envelope', plusMinus),
      F(0x42, 0x7a, 'Release', 'DCF envelope', amount),
      F(0x43, 0x7c, 'Vel', 'DCF time mod', { ...plusMinus, help: 'Attack time by velocity' }),
      F(0x44, 0x7e, 'Release vel', 'DCF time mod', { ...plusMinus, help: 'Release time by release velocity' }),
      F(0x45, 0x80, 'KS', 'DCF time mod', { ...plusMinus, help: 'Attack and decay time by the key' }),
    ];
  };
  return [...common, ...[0, 1, 2, 3].flatMap(source), ...[0, 1].flatMap(filter)];
}

/** The effect patches 1-32 as a list, with the names read (their types). */
const effectList = () => programList({ object: 'effect', count: 32, label: (v) => String(v + 1) });

// ------------------------------------------------------------------ the multi
function multiParams(rack, state) {
  const singles = programList({ object: 'single', count: 64, label: (v) => slotText(state.multiCard, v), bankOf: () => state.multiCard });
  const out = [
    { key: 'vol', section: 'common', group: 'Multi', label: 'Volume', offset: 0x0a, ...amount },
    { key: 'fx', section: 'common', group: 'Multi', label: rack ? 'Output patch' : 'Effect patch', offset: FX, bits: 5, loads: true, ...effectList(rack), help: rack ? 'The output patch the multi plays through' : 'The effect patch the multi plays through' },
  ];
  for (let n = 0; n < 8; n++) {
    const M = (key, rel, label, extra) => ({ key: `p${n + 1}${key}`, section: `p${n + 1}`, group: `Section ${n + 1}`, label, offset: 0x0c + 8 * n + rel, ...extra });
    out.push(
      M('on', 3, 'On', { shift: 6, bits: 1, options: [[1, 'OFF'], [0, 'ON']], help: 'A section switched off is silent' }),
      M('single', 0, 'Single', { bits: 6, ...singles, help: 'A single of the multi\'s own memory: internal for an internal multi, the card\'s for a card multi' }),
      M('ch', 3, 'RCV CH', { bits: 4, options: numbers(16) }),
      M('lo', 1, 'Zone lo', { bits: 7, options: ZONE_KEYS }),
      M('hi', 2, 'Zone hi', { bits: 7, options: ZONE_KEYS }),
      M('vel', 3, 'Vel sw', { shift: 4, bits: 2, options: list(['SOFT', 'LOUD', 'ALL']), help: 'Plays only below (SOFT) or above (LOUD) the VELSW POINT of the SYSTEM pages, or at every velocity' }),
      ...(rack ? [] : [M('mode', 4, 'Mode', { shift: 3, bits: 2, options: list(['KYBD', 'MIDI', 'MIX']), help: 'What plays the section: the K4\'s keyboard, MIDI, or both' })]),
      M('level', 5, 'Level', amount),
      M('trans', 6, 'Trans', { bits: 7, options: SEMITONES, help: 'Semitones' }),
      M('tune', 7, 'Tune', plusMinus),
      M('submix', 4, 'Submix', { bits: 3, options: SUBMIX }),
    );
  }
  return out;
}

// ------------------------------------------------------------------ the drum section
function drumParams() {
  const wave = (k, s) => ({ options: WAVE_OPTIONS, get: (d) => ((d[at(k) + s] & 1) << 7) | (d[at(k) + 2 + s] & 0x7f), set: (d, v) => { d[at(k) + s] = (d[at(k) + s] & 0x7e) | (v >> 7); d[at(k) + 2 + s] = v & 0x7f; } });
  const at = (k) => 11 * (k + 1);
  const out = [
    { key: 'ch', section: 'common', group: 'Drum', label: 'RCV CH', offset: 0, bits: 4, options: numbers(16), num: 0x46, sel: 0, help: 'The MIDI channel that plays the drum section (in MULTI mode)' },
    { key: 'vol', section: 'common', group: 'Drum', label: 'Volume', offset: 1, ...amount, num: 0x47, sel: 0 },
    { key: 'vel', section: 'common', group: 'Drum', label: 'Vel depth', offset: 2, ...plusMinus, num: 0x48, sel: 0 },
  ];
  for (let k = 0; k < DRUM_KEYS; k++) {
    const K = (key, num, rel, label, extra) => ({ key: `k${k}.${key}`, section: 'keys', group: 'Keys', label: `${noteText(FIRST_KEY + k, -2)} ${label}`, offset: at(k) + rel, num, sel: k, control: extra.options ? 'list' : 'number', ...extra });
    out.push(
      K('w1', 0x4a, 2, 'wave S1', wave(k, 0)), K('l1', 0x50, 8, 'level S1', amount), K('t1', 0x4e, 6, 'tune S1', plusMinus), K('d1', 0x4c, 4, 'decay S1', amount),
      K('w2', 0x4b, 3, 'wave S2', wave(k, 1)), K('l2', 0x51, 9, 'level S2', amount), K('t2', 0x4f, 7, 'tune S2', plusMinus), K('d2', 0x4d, 5, 'decay S2', amount),
      K('sub', 0x49, 0, 'submix', { shift: 4, bits: 3, options: SUBMIX }),
    );
  }
  return out;
}
const DRUM_COLUMNS = [
  ...[1, 2].flatMap((s) => [
    { key: `w${s}`, label: `Wave S${s}`, help: `The wave of the key's source ${s}` },
    { key: `l${s}`, label: `Level S${s}`, help: '0-100' },
    { key: `t${s}`, label: `Tune S${s}`, help: '-50 to +50' },
    { key: `d${s}`, label: `Decay S${s}`, help: '0-100' },
  ]),
  { key: 'sub', label: 'Submix', help: 'The channel of the effect / output patch the key goes to' },
];

// ------------------------------------------------------------------ the effect (K4) or output (K4r) patch
// types 1-9 are one effect: send 2 does nothing then (found running the OS)
const ONE_EFFECT = (d) => ((d[0] & 15) < 9 ? { hidden: true } : {});
function effectParams(rack) {
  const type = { key: 'type', section: 'all', group: 'Effect', label: 'Type', offset: 0, bits: 4, num: 0x52, sel: 0, options: list(EFFECTS.map((e, i) => `${i + 1} ${e[0]}`)), relayout: true,
    help: 'Choosing a type loads its own parameter values, as on the K4', after: (d, v) => { EFFECTS[v].slice(1).forEach((p, i) => { d[1 + i] = p[1]; }); } };
  const value = (i) => ({ key: `p${i}`, section: 'all', group: 'Effect', label: `Parameter ${i}`, offset: i, num: 0x52 + i, sel: 0, min: 0, max: i === 3 ? 31 : 7, bits: 7, dynamic: (d) => ({ label: EFFECTS[d[0] & 15][i][0] }) });
  const PAN = rack ? { bits: 5, options: [...PANS, ...[1, 2, 3, 4, 5, 6].map((n) => [14 + n, `I ${n}`])], help: '-7 to +7: the stereo outputs. I 1 to I 6: an individual output' } : { bits: 4, options: PANS, control: 'knob', min: 0, max: 14, format: (v) => (v > 7 ? `+${v - 7}` : String(v - 7)) };
  const channel = (s) => {
    const X = (key, num, rel, label, extra) => ({ key: `${key}${s + 1}`, section: 'all', group: `Submix ${'ABCDEFGH'[s]}`, label, offset: 10 + 3 * s + rel, num, sel: s, ...extra });
    return [X('pan', 0x56, 0, rack ? 'Pan / indiv' : 'Pan', PAN), ...(rack ? [] : [X('send1', 0x57, 1, 'Send 1', amount), X('send2', 0x58, 2, 'Send 2', { ...amount, dynamic: ONE_EFFECT, help: 'To the second effect of the type' })])];
  };
  return [...(rack ? [] : [type, value(1), value(2), value(3)]), ...Array.from({ length: 8 }, (_, s) => channel(s)).flat()];
}

const nameBox = (object) => ({
  length: 10, get: (d) => nameOf(d),
  set: (d, t) => { const s = String(t).padEnd(10).slice(0, 10); for (let i = 0; i < 10; i++) d[i] = s.charCodeAt(i) & 0x7f; return d; },
  chars: charRange(32, 126), help: 'Ten characters: letters, digits, space and signs',
  send: object === 'single'
    ? (d, ctx, before) => Array.from({ length: 10 }, (_, i) => i).filter((i) => !before || before[i] !== d[i]).map((i) => param(i, d[i], 0, ctx))
    : (d, ctx) => block('multi', d, { edit: true }, ctx),
});

// ------------------------------------------------------------------ demo mode: a unit in memory, answering as its OS does
export function simulator(rack) {
  const singles = singleParams(rack), effects = [...effectParams(false).filter((p) => p.num !== 0x56), ...effectParams(rack).filter((p) => p.num === 0x56)], drums = drumParams();
  const demo = [['SOFT BRASS', 0, [73, 73, 9, 9], 48], ['PIANO STRG', 1, [139, 145, 139, 145], 70], ['VIBE BELLS', 0, [86, 131, 0, 0], 62], ['FRETLESS B', 0, [159, 48, 0, 0], 55], ['VOICE PAD ', 2, [190, 190, 145, 191], 60], ['ORGAN 16  ', 2, [35, 37, 38, 59], 100]];
  const single = (i) => {
    const d = initSingle();
    const x = demo[i % demo.length];
    if (i < demo.length) for (let k = 0; k < 10; k++) d[k] = x[0].charCodeAt(k);
    if (i < demo.length) { d[0x0d] = (d[0x0d] & 0x7c) | x[1]; x[2].forEach((w, s) => { d[0x22 + s] = (d[0x22 + s] & 0x7e) | (w >> 7); d[0x26 + s] = w & 127; }); d[0x66] = x[3]; d[0x0b] = i; }
    return d;
  };
  const memory = () => ({
    single: Array.from({ length: 64 }, (_, i) => single(i)),
    multi: Array.from({ length: 64 }, () => initMulti()),
    effect: Array.from({ length: 32 }, (_, i) => { const d = initEffect(); d[0] = i & 15; EFFECTS[i & 15].slice(1).forEach((p, k) => { d[1 + k] = p[1]; }); return d; }),
    drum: [initDrum()],
  });
  const st = { mem: memory(), channel: 0, multi: false, slot: 0, protect: false, edit: {} };
  st.edit = { single: single(0), multi: initMulti(), effect: Uint8Array.from(st.mem.effect[0]), drum: initDrum() };
  const loadFx = (n) => { st.edit.effect = Uint8Array.from(st.mem.effect[n & 31]); };
  const choose = () => { const o = st.multi ? 'multi' : 'single'; st.edit[o] = Uint8Array.from(st.mem[o][st.slot]); loadFx(st.edit[o][FX]); };
  const defaults = (d) => EFFECTS[d[0] & 15].slice(1).forEach((p, k) => { d[1 + k] = p[1]; });
  const answer = (code) => [[0xf0, 0x40, st.channel, code, 0x00, 0x04, 0xf7]];
  const dump = (fn, s1, s2, bytes) => [[0xf0, 0x40, st.channel, fn, 0x00, 0x04, s1, s2, ...bytes, 0xf7]];
  const bank = (object) => st.mem[object].flatMap((d) => body(object, d));
  const objectOf = (s1, s2) => (s1 & 1 ? (s2 === 0x20 ? 'drum' : 'effect') : s2 & 0x40 ? 'multi' : 'single');
  return {
    state: st,
    handle(raw) {
      const b = Array.from(raw);
      if (b[0] === 0xf0 && b[1] === 0x7e && b[2] === st.channel && b[3] === 6 && b[4] === 1) return [[0xf0, 0x7e, st.channel, 0x06, 0x02, 0x40, 0, 0, 0x04, 0, 0, 0, 0, 0, 0xf7]];
      if ((b[0] & 0xf0) === 0xc0 && (b[0] & 15) === st.channel) {
        st.multi = b[1] > 63; st.slot = b[1] & 63;
        choose();
        return [];
      }
      if (!isK4(b) || b[2] !== st.channel) return null;
      const [fn, s1, s2] = [b[3], b[6], b[7]];
      if (fn <= 0x02 && s1 & 2) return []; // no card in the demo: the display says so, nothing is sent
      const o = objectOf(s1, s2);
      if (fn === 0x00) return dump(0x20, s1, s2, body(o, st.mem[o][o === 'drum' ? 0 : s2 & (COUNTS[o] - 1)]));
      if (fn === 0x01) return dump(0x21, s1, s2, bank(o));
      if (fn === 0x02) return dump(0x22, 0, 0, [...bank('single'), ...bank('multi'), ...bank('drum'), ...bank('effect')]);
      if (fn === 0x30) { if (!(s1 & 2)) choose(); return []; } // INT also loads the current sound again
      if (fn === 0x10) {
        const [num, hi, lo] = [b[6], b[7], b[8]];
        const sel = hi >> 1, v = ((hi & 1) << 7) | lo;
        if (num < 10) { st.edit.single[num] = v; return []; }
        const [lib, d] = num < 0x46 ? [singles, st.edit.single] : num < 0x52 ? [drums, st.edit.drum] : [effects, st.edit.effect];
        const one = num < 0x22 || (num >= 0x46 && num <= 0x48) || (num >= 0x52 && num <= 0x55); // no source, key or submix
        const at = num >= 0x37 && num <= 0x45 ? sel & 2 : one ? 0 : sel;
        const p = lib.find((x) => x.num === num && x.sel === at);
        if (!p) return [];
        const was = readParam(d, p);
        writeParam(d, p, v);
        if (num === FX && was !== v) loadFx(st.multi ? st.edit.multi[FX] : v);
        if (num === 0x52) defaults(d);
        return [];
      }
      if (fn >= 0x20 && fn <= 0x22) {
        const got = decode(b);
        if (s1 & 2) return answer(0x43);
        if (st.protect) return answer(0x42);
        if (!got) return answer(0x41);
        for (const x of got) st.mem[x.object][x.slot] = Uint8Array.from(x.data);
        return answer(0x40);
      }
      if (fn === 0x23) {
        const x = decode(b)?.[0];
        if (!x || (x.object === 'single' && st.multi) || (x.object === 'multi' && !st.multi)) return answer(0x41);
        st.edit[x.object] = Uint8Array.from(x.data);
        if (x.object === 'effect') defaults(st.edit.effect);
        return answer(0x40);
      }
      return [];
    },
  };
}

// ------------------------------------------------------------------ the definition
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
/** Time the unit needs after a message before the next one (measured in the emulator, check_k4.mjs). */
export function gapAfter(b) {
  if ((b[0] & 0xf0) === 0xc0) return 300; // it loads the sound and its effect: up to 284 ms
  if (!isK4(b)) return 0;
  if (b[3] === 0x10) return b[6] === 0x0b || b[6] === 0x52 ? 100 : 10; // the K4 fades its effects for up to 100 ms when they change; the others take 11 with the wire
  if (b[3] === 0x23) return !(b[6] & 1) && b[7] >= 0x40 ? 100 : b[6] & 1 ? 100 : 40; // a multi keeps it busy for 90 ms, a new effect up to 100
  return b[3] === 0x22 ? 400 : b[3] === 0x21 ? 200 : b[3] === 0x20 ? 30 : 0;
}

/** model: 'K4' or 'K4r'; rack: the K4r's differences (no effects, individual outputs, no keyboard). */
export function kawaiK4({ id, model, rack }) {
  const state = { multiCard: 0 };
  const P = { single: singleParams(rack), multi: multiParams(rack, state), drum: drumParams(), effect: effectParams(rack) };
  const TR = k4Translator({ id, rack, P, init: { single: initSingle, multi: initMulti, drum: initDrum, effect: initEffect }, slotText });
  const what = rack ? 'Output' : 'Effect';

  const receive = (raw) => { // the answer to a Store or a send that went wrong
    const s = statusOf(raw);
    if (s === 0x40) return null;
    if (s) toast(`The ${model} ${STATUS_TEXT[s]}`, 'warn', 7000);
    return null;
  };
  /** Ask for a dump; without a reply for the card, say what the unit shows. */
  async function ask(api, bytes, take, card) {
    try {
      return await api.request(bytes, (raw) => { const d = decode(raw); return !!d && take(d, raw); }, (raw) => decode(raw));
    } catch (err) {
      if (card && !err.cancelled) throw new Error(`No reply for the card: look at the ${model}'s display (NO CARD, ID ERROR).`);
      throw err;
    }
  }
  const fetchBlock = async (api, object, card, i) => (await ask(api, requestBlock(object, card, i, api.ctx), (d) => d.length === 1 && d[0].object === object && !d[0].edit, card))[0].data;
  /** Put a block in the edit buffer and wait for the unit's answer. */
  async function load(api, object, d) {
    const msgs = LOAD[object](d, api.ctx, rack);
    const code = await api.request(msgs[0], (raw) => statusOf(raw) !== null, statusOf);
    if (code !== 0x40) throw new Error(`The ${model} ${STATUS_TEXT[code] || 'refused the data.'}${object === 'single' || object === 'multi' ? ' Its RCV PGM must be NORM for it to follow the program change.' : ''}`);
    if (msgs.length > 1) api.send(msgs.slice(1));
  }
  const slots = (object, label) => ({
    label, banks: [[0, 'Internal'], [1, 'Card']], count: COUNTS[object],
    slotLabel: object === 'effect' ? (card, i) => `${card ? 'E' : 'I'}${i + 1}` : slotText,
    autoNames: [0],
    name: object === 'effect' ? (rack ? () => '' : effectName) : nameOf,
    scanBank: async (api, card, onName) => {
      const all = await ask(api, requestBank(object, card, api.ctx), (d) => d.length === COUNTS[object] && d[0].object === object, card);
      for (const x of all) onName(x.slot, object === 'effect' ? (rack ? '' : effectName(x.data)) : nameOf(x.data));
    },
    fetch: async (api, card, i) => {
      const d = await fetchBlock(api, object, card, i);
      if (object !== 'effect') { api.send(select(object, card, i, api.ctx)); await wait(api.g?.demo ? 20 : 350); }
      if (object === 'multi') state.multiCard = card ? 1 : 0;
      await load(api, object, d);
      return d;
    },
    ...(object === 'effect' ? {} : { recall: (card, i, ctx) => select(object, card, i, ctx) }),
    store: (card, i, ctx, d) => block(object, d, { card, slot: i }, ctx),
    note: object === 'effect'
      ? `Edit reads the patch and puts it on the sound now playing. ${model} memory changes only with Store.`
      : `Edit reads the sound and selects it on the ${model} (RCV PGM on NORM). What is being edited there is lost unless stored.`,
  });
  const common = (object) => ({
    size: object === 'drum' ? DRUM_SIZE : SIZES[object],
    params: P[object],
    match: (raw) => decode(raw)?.length === 1 && decode(raw)[0].object === object,
    decode: (raw) => decode(raw)[0].data,
    receive,
    sendAll: { label: `Send to ${model}`, title: `Send all of it to the ${model}'s edit buffer: it plays, and is not stored`, build: (d, ctx) => LOAD[object](d, ctx, rack) },
    toSyx: (d, ctx) => LOAD[object](d, ctx, rack).flat(),
    fromSyx: (msgs) => { for (const m of msgs) { const x = decode(m)?.find((y) => y.object === object); if (x) return x.data; } return null; },
  });
  const live = (p, v, _d, ctx) => param(p.num, v, p.sel, ctx);
  const itemLabel = (x) => (x.object === 'drum' ? 'Drum section' : `${{ single: 'Single', multi: 'Multi', effect: what }[x.object]}${x.edit ? '' : ` ${x.object === 'effect' ? `${x.card ? 'E' : 'I'}${x.slot + 1}` : slotText(x.card, x.slot)}`}`);
  const step = (label, object, card, extra) => ({
    label, bytes: (ctx) => (object === 'drum' ? requestBlock('drum', card, 0, ctx) : requestBank(object, card, ctx)),
    accept: (raw) => { const d = decode(raw); return !!d && d[0].object === object && d[0].card === card && d.length === (COUNTS[object] || 1); },
    expect: 1, gap: 100, ...extra,
  });
  const bankSteps = (card, extra = {}) => [
    step(`64 singles${card ? ' of the card' : ''}`, 'single', card, { timeout: 6000, seconds: 3, ...extra }),
    step(`64 multis${card ? ' of the card' : ''}`, 'multi', card, { timeout: 4500, seconds: 2, ...extra }),
    step(`Drum section${card ? ' of the card' : ''}`, 'drum', card, { timeout: 2500, seconds: 0.5, ...extra }),
    step(`32 ${what.toLowerCase()} patches${card ? ' of the card' : ''}`, 'effect', card, { timeout: 2500, seconds: 0.7, ...extra }),
  ];

  const def = {
    coverage: `Edits the ${model}'s singles, multis, drum section and ${rack ? 'output' : 'effect'} patches: every value as the display writes it, changes heard at once. Internal and card memory. Checked with the ${model}'s own OS 1.4 in an emulator.`,
    sysex: { manufacturer: [0x40], deviceIdDefault: 0 },
    unitSetup: [
      { name: 'RCV EXCL', value: 'ON', where: 'SYSTEM, choose RCV with +YES / -NO, then SYSTEM until RCV EXCL', need: 'everything this editor reads and sends.', required: true },
      { name: 'RCV CH', value: 'the device ID set here, plus 1', where: 'SYSTEM, choose RCV with +YES / -NO, then SYSTEM until RCV CH', need: 'everything this editor reads and sends.', required: true, more: `The ${model} takes SysEx only on its receive channel. Device ID 0 is channel 1.` },
      { name: 'RCV PGM', value: 'NORM', where: 'SYSTEM, choose RCV with +YES / -NO, then SYSTEM until RCV PGM', need: 'choosing singles and multis from here.' },
      { name: 'INTERNAL PROTECT', value: 'OFF', where: 'WRITE until INTERNAL PROTECT, then -NO', need: 'Store, and sending banks to the memory.' },
    ],
    // DIN MIDI only. The receive buffer holds 813 bytes; one block fits it whole
    minGap: 5,
    gapAfter,
    // nothing reads the edit buffers (a dump is always the memory's), so no page has Get from device and the speed test
    // only reads; the identity request is answered on the unit's own channel, not on 7F
    speedTest: { read: { probe: { label: `${what.toLowerCase()} patch request`, bytes: (ctx) => requestBlock('effect', 0, 0, ctx), match: (raw) => decode(raw)?.[0].object === 'effect' } } },
    deviceIds: ['kawai-k4', 'kawai-k4r'],
    recognise: (raw) => decode(raw) !== null,
    isOwn: isK4,
    isRequest: (raw) => isK4(raw) && raw[3] <= 0x02,
    simulate: () => simulator(rack),
    describe: (raw) => {
      if (!isK4(raw)) return null;
      const d = decode(raw);
      if (d) return d.length === 1 ? `${model} ${itemLabel(d[0]).toLowerCase()}${d[0].edit ? ' (edit buffer)' : ''}${d[0].object === 'single' || d[0].object === 'multi' ? ` "${nameOf(d[0].data)}"` : ''}` : `${model} ${raw[3] === 0x22 ? 'whole memory' : `${d.length} ${d[0].object === 'effect' ? `${what.toLowerCase()} patches` : `${d[0].object}s`}`}`;
      const s = statusOf(raw);
      if (s) return `${model}: ${{ 0x40: 'done', 0x41: 'error', 0x42: 'memory protected', 0x43: 'no card' }[s]}`;
      if (raw[3] <= 0x02) return `${model} dump request`;
      if (raw[3] === 0x10) return `${model} parameter ${raw[6]}`;
      if (raw[3] === 0x30) return `${model} ${raw[6] ? 'external' : 'internal'} memory for program changes`;
      return `${model} message ${raw[3].toString(16)}`;
    },
    libraryItems: (msgs, ctx) => msgs.flatMap((m, i) => {
      const d = decode(m);
      if (!d) return [{ key: String(i), label: `Message ${i + 1}`, name: '', msgs: [m] }];
      return d.map((x, k) => ({ key: `${i}:${k}`, label: itemLabel(x), name: x.object === 'drum' ? '' : x.object === 'effect' ? (rack ? '' : effectName(x.data)) : nameOf(x.data), object: x.object, data: x.data, msgs: x.edit ? LOAD[x.object](x.data, ctx, rack) : [block(x.object, x.data, { card: x.card, slot: x.slot }, ctx)] }));
    }),
    sendQuestion: (msgs) => { // whole banks overwrite the unit's memory
      const what2 = { single: 'all 64 singles', multi: 'all 64 multis', effect: `all 32 ${what.toLowerCase()} patches`, drum: 'the drum section' };
      const hit = new Set();
      for (const m of msgs) if (isK4(m) && (m[3] === 0x21 || m[3] === 0x22)) for (const x of decode(m) || []) hit.add(`${what2[x.object]}${x.card ? ' (card)' : ''}`);
      return hit.size ? { title: `Overwrite the ${model}'s memory`, text: `This replaces ${[...hit].join(', ')} in the ${model}.`, ok: 'Replace' } : null;
    },
    fullDump: [...bankSteps(0), ...bankSteps(1, { group: 'Card', optional: true, silentOk: true })],
    requests: [
      { label: '64 singles', bytes: (ctx) => requestBank('single', 0, ctx) },
      { label: '64 multis', bytes: (ctx) => requestBank('multi', 0, ctx) },
      { label: 'Drum section', bytes: (ctx) => requestBlock('drum', 0, 0, ctx) },
      { label: `32 ${what.toLowerCase()} patches`, bytes: (ctx) => requestBank('effect', 0, ctx) },
      { label: 'The whole internal memory', bytes: (ctx) => requestAll(0, ctx) },
    ],
    objects: [
      {
        key: 'single', page: 'Single', icon: '◆', label: 'Single', ...common('single'),
        init: initSingle, name: nameOf, cols: 3, namesFrom: ['effect'],
        sections: [
          { key: 'common', label: 'Common' }, ...[1, 2, 3, 4].map((s) => ({ key: `s${s}`, label: `Source ${s}` })),
          { key: 'f1', label: 'Filter 1' }, { key: 'f2', label: 'Filter 2' },
        ],
        sendParam: (p, v, d, ctx) => (p.whole ? block('single', d, { edit: true }, ctx) : live(p, v, d, ctx)),
        note: `Choose a single below to edit it: the ${model} cannot send the sound being edited. Changes are heard at once; Store keeps them.`,
        nameField: nameBox('single'),
        setName: (d, name) => nameBox('single').set(d, String(name ?? '')),
        actions: [{ label: 'Init', title: `The ${model}'s own INIT single, into the editor and the edit buffer`, run: async (api) => { const d = initSingle(); api.setData(d); api.send(loadSingle(d, api.ctx)); } }],
        toCommon: TR.singleToCommon, fromCommon: TR.singleFromCommon,
      },
      {
        key: 'multi', page: 'Multi', icon: '▤', label: 'Multi', ...common('multi'),
        init: initMulti, name: nameOf, cols: 3, namesFrom: ['single', 'effect'],
        sections: [{ key: 'common', label: 'Common' }, ...Array.from({ length: 8 }, (_, n) => ({ key: `p${n + 1}`, label: `Section ${n + 1}` }))],
        multi: {
          page: 'MIDI channels', label: 'Sections', count: 8, section: (n) => `p${n + 1}`, partLabel: (n) => `Section ${n + 1}`,
          on: (n, d) => !(d[0x0c + 8 * n + 3] & 0x40),
          columns: [
            { label: 'On', params: ['On'], role: 'on' },
            { label: 'Single', params: ['Single'], role: 'patch' },
            { label: 'RCV CH', params: ['RCV CH'], role: 'channel' },
            ...(rack ? [] : [{ label: 'Mode', params: ['Mode'] }]),
            { label: 'Level', params: ['Level'] },
            { label: 'Zone', params: ['Zone lo', 'Zone hi'] },
            { label: 'Vel sw', params: ['Vel sw'] },
            { label: 'Trans', params: ['Trans'] },
            { label: 'Tune', params: ['Tune'] },
            { label: 'Submix', params: ['Submix'] },
          ],
          note: `Each section plays its single on its own channel. ${rack ? '' : 'MIDI reaches the sections with Mode on MIDI or MIX. '}The drum section has its own channel (Drum page).`,
        },
        // no parameter message reaches a multi: each change sends it whole; a new effect patch also has to be loaded
        sendParam: (p, _v, d, ctx) => (p.loads ? loadMulti(d, ctx) : block('multi', d, { edit: true }, ctx)),
        note: `Choose a multi below to edit it: the ${model} cannot send the multi being edited. Changes are heard at once; Store keeps them.`,
        nameField: nameBox('multi'),
        setName: (d, name) => nameBox('multi').set(d, String(name ?? '')),
        actions: [{ label: 'Init', title: `The ${model}'s own INIT multi, into the editor and the edit buffer`, run: async (api) => { const d = initMulti(); api.setData(d); api.send(loadMulti(d, api.ctx)); } }],
        toCommon: TR.multiToCommon, fromCommon: TR.multiFromCommon,
      },
      {
        key: 'drum', page: 'Drum', icon: '▦', label: 'Drum section', ...common('drum'),
        init: initDrum, cols: 3, patchKinds: ['rhythm'],
        match: (raw) => { const d = decode(raw); return d?.length === 1 && d[0].object === 'drum' && !d[0].edit; },
        sections: [{ key: 'keys', label: 'Keys' }, { key: 'common', label: 'Common' }],
        sendParam: live,
        kit: {
          label: 'Keys', section: 'keys', octave: -2, columns: DRUM_COLUMNS,
          maps: (d) => [{ key: 'drum', label: 'C1 to C6', title: 'The drum section\'s 61 keys', kit: { label: 'Drum section', title: 'The one drum section of the memory', notes: Array.from({ length: DRUM_KEYS }, (_, k) => ({ note: FIRST_KEY + k, label: WAVES[((d[11 * (k + 1)] & 1) << 7) | d[11 * (k + 1) + 2]] })) } }],
          param: (_m, col, note) => drumByKey.get(`k${note - FIRST_KEY}.${col}`),
          channel: (_m, g) => (g?.objectData?.drum?.[0] ?? 9) & 15,
          playTitle: `Play a key on the ${model} when its name is clicked (in MULTI mode)`,
        },
        note: 'Choose the internal or the card drum section to edit it; it plays in MULTI mode. Changes are heard at once; Store keeps them.',
        slots: {
          label: 'Memory', banks: [[0, 'Drum section']], count: 2, slotLabel: (_b, i) => (i ? 'Card' : 'Internal'), names: () => ['Drum section', 'Drum section'],
          fetch: async (api, _b, i) => { const d = await fetchBlock(api, 'drum', i, 0); await load(api, 'drum', d); return d; },
          store: (_b, i, ctx, d) => block('drum', d, { card: i }, ctx),
          note: () => 'Edit reads that memory\'s drum section into the edit buffer.',
        },
        toCommon: TR.drumToCommon, fromCommon: TR.drumFromCommon,
      },
      {
        key: 'effect', page: rack ? 'Outputs' : 'Effects', icon: '≋', label: `${what} patch`, ...common('effect'),
        init: initEffect, name: rack ? () => '' : effectName, cols: 4,
        sections: [{ key: 'all', label: what }],
        sendParam: live,
        note: rack
          ? 'Where the eight submix channels go. Choose one of the 32 patches below; the changes work on the sound now playing. Store keeps them.'
          : 'One effect, and the pan and sends of the eight submix channels. Choose one of the 32 patches below; the changes work on the sound now playing. Store keeps them.',
        toCommon: TR.effectToCommon, fromCommon: TR.effectFromCommon,
      },
    ],
  };
  const slotsOf = { single: slots('single', 'Singles'), multi: slots('multi', 'Multis'), effect: slots('effect', `${what} patches`) };
  for (const o of def.objects) if (slotsOf[o.key]) o.slots = slotsOf[o.key];
  const drumByKey = new Map(P.drum.map((p) => [p.key, p]));
  return def;
}
