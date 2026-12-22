// Korg volca nubass: a pattern (960 bytes) as firmware 1.07 keeps it in RAM (current 0x20004D3C, memories
// 0x200054D0 + n * 0x3C0) and in flash, its SysEx and its parameters. docs/devices/korg-volca-nubass.md has the
// map with the code that reads and writes each field.
//
// 0x000 "PTHD"                     0x0C0 + (s * 11 + k) * 4 + j  motion: step s, knob slot k, sample j (0-127)
// 0x004 2 bytes, no reader         0x37C [11] knob slot k has motion      0x387 1 byte, no reader
// 0x006 u16 STEP MODE (steps on)    0x388 [11] u16: the steps with motion of knob slot k
// 0x008 u16 ACTIVE STEP             0x39E bit 0 MOTION on (FUNC + 10)      0x39F 1 byte, no reader
// 0x00A u16 steps with a slide      0x3A0 the panel's memory (pattern 1 only: LFO RATE, LFO INT, ?, SWING, switches)
// 0x00C [16] TRANSPOSE 0, +1, +2    0x3AA [16] the velocity a step was recorded with (no reader)
// 0x01C [16] ACCENT 0, 1, 2         0x3BA 6 bytes, no reader
// 0x02C [16] SLIDE 0, 1 short, 2 long
// 0x03C [16] steps of 8 bytes: note (FF none), slide time (0x48 short, 0xD8 long, 0 off), the step button lit for
//            the note, a byte written 7F when an empty step is switched on; then 4 bytes no 1.07 code reads
//
// The motion knob slots are the panel's order, not the CC order: slot 5 is EG INT (CC 47), 6 ATTACK (CC 45),
// 7 DECAY (CC 46) (recording table 0x08019B5C, playback table 0x0801D7A8).

import { fromBase64 } from '../../core/mainlib/format.js';
import { FACTORY_PATTERNS } from './korg-volca-nubass-fw.js';

export const SIZE = 960;
export const STEPS = 16;
export const O = {
  on: 0x06, active: 0x08, slideMask: 0x0a, trps: 0x0c, acc: 0x1c, slide: 0x2c, steps: 0x3c, motion: 0xbc,
  mFlags: 0x37c, mMasks: 0x388, motionOn: 0x39e, panel: 0x3a0, vel: 0x3aa,
};
// the eleven knobs MIDI reaches, in CC order (CC 40-50); internally a CC value is kept as value * 32
export const KNOBS = [
  ['PITCH', 'VTO PITCH'], ['SATURATION', 'VTO SATURATION'], ['LEVEL', 'VTO LEVEL'], ['CUTOFF', 'VCF CUTOFF'],
  ['PEAK', 'VCF PEAK'], ['ATTACK', 'VCF ATTACK'], ['DECAY', 'VCF DECAY'], ['EG INT', 'VCF EG INT'],
  ['ACCENT', 'VCF ACCENT'], ['LFO RATE', 'LFO RATE'], ['LFO INT', 'LFO INT'],
];
export const CC_FIRST = 40;
/** Motion knob slot -> CC index (playback table 0x0801D7A8). */
export const SLOT_CC = [0, 1, 2, 3, 4, 7, 5, 6, 8, 9, 10];
export const NOTE_ON_EMPTY = [0x28, 0x48, 0x07, 0x7f]; // what switching an empty step on writes (0x080166DC)
export const SLIDE_TIME = [0x00, 0x48, 0xd8]; // slide off, short, long (0x080166BC)
export const NO_MOTION = 128;

const u16 = (d, o) => d[o] | (d[o + 1] << 8);
const put16 = (d, o, v) => { d[o] = v & 0xff; d[o + 1] = (v >> 8) & 0xff; };
const bit = (d, o, s) => (u16(d, o) >> s) & 1;
const setBit = (d, o, s, on) => put16(d, o, on ? u16(d, o) | (1 << s) : u16(d, o) & ~(1 << s));
const step = (s) => O.steps + s * 8;

/** The step button lit for a note: the panel keys A1-C3 are buttons 1-16; other notes (MIDI) by their place from A. */
export const keyOf = (note) => (note >= 0x21 && note <= 0x30 ? note - 0x21 : (note % 12 + 3) % 12);

/** A new pattern as CLEAR ALL makes it (0x080128D2): every step off and empty, all steps active. */
export function initPattern() {
  const d = new Uint8Array(SIZE);
  d.set([0x50, 0x54, 0x48, 0x44]);
  put16(d, O.active, 0xffff);
  for (let s = 0; s < STEPS; s++) d[step(s)] = 0xff;
  return d;
}

/** Factory pattern n (0-15) as FUNC + MEMORY at power-on loads it. */
export const factoryPattern = (n) => (FACTORY_PATTERNS[n] ? fromBase64(FACTORY_PATTERNS[n]) : initPattern());
/** The factory memories that hold no steps (CLEAR ALL's pattern). */
export const FACTORY_EMPTY = FACTORY_PATTERNS.flatMap((x, n) => (x ? [] : [n]));
/** The panel's memory after a reset (0x080125F8): LFO RATE 0xAF0, LFO INT 0, SWING 0, LFO TARGET CUTOFF; 8 bytes as RAM 0x200050FC keeps them. */
export const PANEL_DEFAULT = Uint8Array.from([0xf0, 0x0a, 0, 0, 0, 0, 0x10, 0]);
export const isPattern = (d) => d?.length === SIZE && d[0] === 0x50 && d[1] === 0x54 && d[2] === 0x48 && d[3] === 0x44;

// ------------------------------------------------------------------ editing as the panel edits
/** STEP MODE: a step on or off; switching an empty step on gives it E2 as the panel does (0x080166DC). */
export function setStepOn(d, s, on) {
  setBit(d, O.on, s, on);
  if (on && d[step(s)] === 0xff) d.set(NOTE_ON_EMPTY, step(s));
}
/** A step's note (0-127; NO_MOTION / 128 or more: none), with the lit button as the unit would have it. */
export function setNote(d, s, n) {
  if (n > 127) { d[step(s)] = 0xff; return; }
  if (d[step(s)] === 0xff) d.set(NOTE_ON_EMPTY, step(s));
  d[step(s)] = n;
  d[step(s) + 2] = keyOf(n);
}
/** SLIDE: off, short, long; the slide mask and the slide time follow (SLID mode 0x08012C98, 0x080166BC). */
export function setSlide(d, s, v) {
  d[O.slide + s] = v;
  setBit(d, O.slideMask, s, v !== 0);
  d[step(s) + 1] = SLIDE_TIME[v] ?? 0;
}
const motionAt = (s, k, j) => O.motion + (s * 11 + k) * 4 + j;
/** Motion of knob slot k at step s, sample j: 0-127, or NO_MOTION when the step has none. */
export function getMotion(d, s, k, j) {
  return d[O.mFlags + k] && bit(d, O.mMasks + k * 2, s) ? d[motionAt(s, k, j)] : NO_MOTION;
}
/** As recording does (0x08015828): the mask bit and the knob's flag on; a step new to motion takes the value in all its samples. */
export function setMotion(d, s, k, j, v) {
  const m = O.mMasks + k * 2;
  if (v >= NO_MOTION) {
    setBit(d, m, s, false);
    if (!u16(d, m)) d[O.mFlags + k] = 0;
    return;
  }
  if (!(d[O.mFlags + k] && bit(d, m, s))) for (let i = 0; i < 4; i++) d[motionAt(s, k, i)] = v;
  d[motionAt(s, k, j)] = v;
  setBit(d, m, s, true);
  d[O.mFlags + k] = 1;
}

// ------------------------------------------------------------------ SysEx (Korg ID 42, model 00 01 4F)
export const MODEL = [0x00, 0x01, 0x4f];
const hdr = (ch, fn) => [0xf0, 0x42, 0x30 | (ch & 15), ...MODEL, fn];
export function pack(b) {
  const out = [];
  for (let k = 0; k < b.length; k += 7) {
    const g = Array.from(b.slice(k, k + 7));
    out.push(g.reduce((a, x, i) => a | (((x >> 7) & 1) << i), 0), ...g.map((x) => x & 0x7f));
  }
  return out;
}
export function unpack(b) {
  const out = [];
  for (let k = 0; k < b.length; k += 8) {
    const hi = b[k];
    for (let i = 1; i < 8 && k + i < b.length; i++) out.push(b[k + i] | (((hi >> (i - 1)) & 1) << 7));
  }
  return Uint8Array.from(out);
}
export const PACKED = pack(new Uint8Array(SIZE)).length; // 1098
export const msg = {
  /** Pattern dump 4C: written into pattern memory n (0-15) and saved to flash (0x0800C6FE -> 0x08013CA8). */
  pattern: (ch, n, d) => [...hdr(ch, 0x4c), n & 0x7f, (n >> 7) & 0x7f, ...pack(d), 0xf7],
  /** Current pattern dump 40: taken and acknowledged, but 1.07 never copies it into the current pattern. */
  current: (ch, d) => [...hdr(ch, 0x40), ...pack(d), 0xf7],
  /** Dump requests: the unit answers on a MIDI OUT it does not have. */
  currentRequest: (ch) => [...hdr(ch, 0x10), 0xf7],
  patternRequest: (ch, n) => [...hdr(ch, 0x1c), n & 0x7f, (n >> 7) & 0x7f, 0xf7],
};
/** What a message is: {fn, ch, n, data} for a whole 40 / 4C dump of this model, else null. */
export function parse(raw) {
  if (raw?.[0] !== 0xf0 || raw[1] !== 0x42 || (raw[2] & 0xf0) !== 0x30 || raw[3] !== 0 || raw[4] !== 1 || raw[5] !== 0x4f) return null;
  const fn = raw[6];
  const ch = raw[2] & 15;
  if (fn === 0x4c && raw.length === 10 + PACKED) return { fn, ch, n: raw[7] | (raw[8] << 7), data: unpack(raw.slice(9, -1)) };
  if (fn === 0x40 && raw.length === 8 + PACKED) return { fn, ch, n: null, data: unpack(raw.slice(7, -1)) };
  if (fn === 0x10 && raw.length === 8) return { fn, ch, n: null, data: null };
  if (fn === 0x1c && raw.length === 10) return { fn, ch, n: raw[7] | (raw[8] << 7), data: null };
  return { fn, ch, n: null, data: null, unknown: true };
}

// ------------------------------------------------------------------ parameters
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (n) => `${NOTE_NAMES[n % 12]}${Math.floor(n / 12) - 1}`;
const OFF_ON = [[0, 'Off'], [1, 'On']];
const hex2 = (v) => v.toString(16).toUpperCase().padStart(2, '0');
const raw = (key, label, offset, help, extra = {}) => ({ key, label, group: 'Raw bytes', offset, size: 1, min: 0, max: 255, input: 'number', format: (v) => `${v} (${hex2(v)}h)`, help, ...extra });

export function patternParams() {
  const ps = [];
  for (let s = 0; s < STEPS; s++) {
    const n = s + 1;
    const o = step(s);
    ps.push(
      { key: `s${n}on`, label: `Step ${n}`, group: 'Steps', offset: O.on, size: 2, options: OFF_ON, get: (d) => bit(d, O.on, s), set: (d, v) => setStepOn(d, s, !!v), help: 'STEP MODE: the step plays its note or is a rest. Switching an empty step on gives it E2, as the panel does.' },
      { key: `s${n}note`, label: `Step ${n} Note`, group: 'Steps', offset: o, size: 1, min: 0, max: 128, get: (d) => (d[o] === 0xff ? 128 : d[o]), set: (d, v) => setNote(d, s, v), format: (v) => (v > 127 ? '—' : `${noteName(v)} (${v})`), help: 'The note (before TRANSPOSE). The keys play A1-C3; notes recorded from MIDI can be any.' },
      { key: `s${n}act`, label: `Step ${n} Active`, group: 'Steps', offset: O.active, size: 2, options: [[0, 'Skipped'], [1, 'Active']], get: (d) => bit(d, O.active, s), set: (d, v) => setBit(d, O.active, s, !!v), help: 'ACTIVE STEP (FUNC + STEP MODE): a skipped step is left out of playback and recording.' },
      { key: `s${n}trps`, label: `Step ${n} Transpose`, group: 'Steps', offset: O.trps + s, size: 1, options: [[0, '0'], [1, '+1 octave'], [2, '+2 octaves']], help: 'TRANSPOSE: the octave added to the note (button dark, lit, blinking).' },
      { key: `s${n}acc`, label: `Step ${n} Accent`, group: 'Steps', offset: O.acc + s, size: 1, options: [[0, 'Off'], [1, 'Half'], [2, 'Full']], help: 'ACCENTS: dark = none, lit = half the ACCENT knob\'s amount, blinking = all of it.' },
      { key: `s${n}slide`, label: `Step ${n} Slide`, group: 'Steps', offset: O.slide + s, size: 1, options: [[0, 'Off'], [1, 'Short'], [2, 'Long']], get: (d) => d[O.slide + s], set: (d, v) => setSlide(d, s, v), help: 'SLIDES: glide into the next step, which does not trigger the EG and LFO again.' },
    );
  }
  for (let k = 0; k < 11; k++) {
    const [name] = KNOBS[SLOT_CC[k]];
    for (let s = 0; s < STEPS; s++) {
      for (let j = 0; j < 4; j++) {
        ps.push({ key: `m${k}s${s + 1}j${j}`, label: `${name} Step ${s + 1}.${j + 1}`, group: 'Motion', offset: motionAt(s, k, j), size: 1, min: 0, max: NO_MOTION, get: (d) => getMotion(d, s, k, j), set: (d, v) => setMotion(d, s, k, j, v), format: (v) => (v >= NO_MOTION ? '—' : String(v)) });
      }
    }
  }
  ps.push({ key: 'motion', label: 'Motion', group: 'Motion', offset: O.motionOn, size: 1, options: OFF_ON, get: (d) => d[O.motionOn] & 1, set: (d, v) => { d[O.motionOn] = (d[O.motionOn] & 0xfe) | (v ? 1 : 0); }, help: 'MOTION ON/OFF (FUNC + step 10): the recorded knob moves play back.' });
  // pattern 1's tail: the panel's memory (0x08013C78 writes it, 0x080125F8 reads it at power-on)
  const SW = [['VTO WAVE', 0, ['Saw', 'Square']], ['LFO WAVE', 1, ['Triangle', 'Square']], ['LFO TARGET AMP', 2], ['LFO TARGET PITCH', 3], ['LFO TARGET CUTOFF', 4], ['LFO SYNC', 5], ['SUSTAIN', 6]];
  const pm = { group: 'Panel memory', readOnly: true };
  ps.push(
    { key: 'pmLfoRate', label: 'LFO RATE', offset: O.panel, size: 2, min: 0, max: 0xffff, get: (d) => u16(d, O.panel), set: (d, v) => put16(d, O.panel, v), help: 'FUNC + ATTACK, as the knob left it (a CC value x 32).', ...pm },
    { key: 'pmLfoInt', label: 'LFO INT', offset: O.panel + 2, size: 2, min: 0, max: 0xffff, get: (d) => u16(d, O.panel + 2), set: (d, v) => put16(d, O.panel + 2, v), help: 'FUNC + EG INT, as the knob left it (a CC value x 32).', ...pm },
    { key: 'pmSwing', label: 'SWING', offset: O.panel + 6, size: 2, min: 0, max: 0xffff, get: (d) => u16(d, O.panel + 6), set: (d, v) => put16(d, O.panel + 6, v), help: 'FUNC + TEMPO, the knob\'s raw value (the swing is raw x 76 / 1024, -75 to +75).', ...pm },
    ...SW.map(([label, b, names]) => ({ key: `pmSw${b}`, label, offset: O.panel + 8, size: 2, options: names ? names.map((x, i) => [i, x]) : OFF_ON, get: (d) => (u16(d, O.panel + 8) >> b) & 1, set: (d, v) => put16(d, O.panel + 8, (u16(d, O.panel + 8) & ~(1 << b)) | ((v ? 1 : 0) << b)), help: `FUNC + step ${b + 1}.`, ...pm })),
  );
  // bytes the panel sets with another value, or that no 1.07 code reads: typed values
  for (let s = 0; s < STEPS; s++) {
    const o = step(s);
    ps.push(
      raw(`s${s + 1}time`, `Step ${s + 1} slide time`, o + 1, 'Set with SLIDE: 0 off, 72 (48h) short, 216 (D8h) long; playback reads the previous step\'s.'),
      raw(`s${s + 1}key`, `Step ${s + 1} lit button`, o + 2, 'The step button lit for the note: 0-15 for the keys A1-C3, else the note\'s place from A (set with the note).'),
      raw(`s${s + 1}b3`, `Step ${s + 1} byte 4`, o + 3, 'Written 127 when an empty step is switched on; no 1.07 code reads it.'),
      ...[0, 1, 2, 3].map((i) => raw(`s${s + 1}x${i}`, `Step ${s + 1} second slot byte ${i + 1}`, o + 4 + i, 'A second note slot per step: no 1.07 code reads or writes it (factory pattern 6, step 13 has one).')),
      raw(`s${s + 1}vel`, `Step ${s + 1} velocity`, O.vel + s, 'The velocity the step was recorded with (127 from the keys); no 1.07 code reads it.', { max: 127 }),
    );
  }
  ps.push(
    raw('res4', 'Bytes 5-6 (1)', 4, 'No 1.07 code reads it.'), raw('res5', 'Bytes 5-6 (2)', 5, 'No 1.07 code reads it.'),
    raw('res387', 'Byte 904', 0x387, 'Padding after the motion flags; no 1.07 code reads it.'),
    raw('res39f', 'Byte 928', 0x39f, 'After the MOTION switch; no 1.07 code reads it.'),
    raw('res3a4', 'Panel memory byte 5', 0x3a4, 'In the panel\'s memory but never written or read by 1.07.'), raw('res3a5', 'Panel memory byte 6', 0x3a5, 'In the panel\'s memory but never written or read by 1.07.'),
    ...[0, 1, 2, 3, 4, 5].map((i) => raw(`res3b${i}`, `Byte ${0x3ba + i + 1}`, 0x3ba + i, 'No 1.07 code reads it.')),
  );
  return ps;
}

/** The Steps and Motion cards as step grids (core/ui/stepgrid.js). */
export function stepsGrid({ params }) {
  const by = new Map(params.map((p) => [p.key, p]));
  const lane = (label, f, extra) => ({ label, kind: 'bar', zero: 0, steps: Array.from({ length: STEPS }, (_, s) => by.get(`s${s + 1}${f}`)), ...extra });
  return {
    length: STEPS,
    lanes: [
      lane('Step', 'on', { min: 0, max: 1, height: 24, names: ['Off', 'On'] }),
      lane('Note', 'note', { min: 0, max: 128, names: { 128: '—' }, input: 'note' }),
      lane('Active', 'act', { min: 0, max: 1, height: 24, names: ['Skip', 'Play'] }),
      lane('Transpose', 'trps', { min: 0, max: 2, height: 36, names: ['0', '+1', '+2'] }),
      lane('Accent', 'acc', { min: 0, max: 2, height: 36, names: ['Off', 'Half', 'Full'] }),
      lane('Slide', 'slide', { min: 0, max: 2, height: 36, names: ['Off', 'Short', 'Long'] }),
    ],
  };
}
export function motionGrid({ params, data }) {
  const by = new Map(params.map((p) => [p.key, p]));
  return {
    length: STEPS * 4,
    stepLabel: (i) => `${Math.floor(i / 4) + 1}.${(i % 4) + 1}`,
    groups: SLOT_CC.map((cc, k) => ({ key: `k${k}`, label: KNOBS[cc][0], title: `CC ${CC_FIRST + cc}`, folded: !data?.[O.mFlags + k] })),
    lanes: SLOT_CC.map((cc, k) => ({
      label: KNOBS[cc][0], kind: 'bar', group: `k${k}`, min: 0, max: NO_MOTION, zero: 0, names: { [NO_MOTION]: '—' },
      steps: Array.from({ length: STEPS * 4 }, (_, i) => by.get(`m${k}s${Math.floor(i / 4) + 1}j${i % 4}`)),
    })),
  };
}
