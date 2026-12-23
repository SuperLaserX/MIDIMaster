// Yamaha TG33 (vector synthesis: two AWM and two FM elements mixed by a joystick, 1990): MIDI implementation and
// every value from its OS 1.05 (Hitachi H8/523; the two EPROMs XI117 / XI118, re/tg33), run in an H8/500 emulator
// (tools/yamaha/h8500.mjs, tg33_machine.mjs): the OS's own parser takes the editor's messages, its own pages draw
// every value (tools/yamaha/tg33_texts.mjs, tg33_gen.mjs -> yamaha-tg33-fw.js), its own edit calls give the limits
// (tools/yamaha/tg33_ranges.py). Checked on the user's TG33. See docs/devices/yamaha-tg33.md.
//
// SysEx (yamaha-tg33-bulk.js): bulks "F0 43 0n 7E cc cc 'LM  0012' tt data cs F7" (tt VE voice edit buffer, VC the 64
// internal voices, ME multi edit buffer, MU the 16 multis, SY system); requests "F0 43 2n 7E 'LM  0012' tt F7";
// a parameter change "F0 43 1n 26 gg st tt f1 f2 b1 b2 v1 v2 F7" writes value v into the edit buffer byte f, keeping
// the bits b: gg 0 voice common, 1 vector, 2 element, 3 element envelope, 4 multi, 5 master, 6 MIDI; st the page the
// TG33 then shows; tt the element (0-3: A AWM, B FM, C AWM, D FM) or the multi part.
//
// The data is the OS's own RAM layout (a voice 444 bytes: common 00-19, A 1A, B 30, C 54, D 6A, vector 8E;
// a multi 176 bytes: common 00-1F, part n at 20 + 9n; the system 6 bytes).

import { readParam, writeParam } from '../../core/model/memmap.js';
import * as B from './yamaha-tg33-bulk.js';
import { tg33Translator } from './yamaha-tg33-translate.js';
import { AWM_WAVES, FM_WAVES, EFFECTS, PRESET_VOICES, STORED, TEXTS, INIT_VOICE, INIT_MULTI, WAVE_AWM, WAVE_FM, EG_AWM, EG_FM, PRESET_AWM, PRESET_FM } from './yamaha-tg33-fw.js';
import { charRange } from '../generic/namefield.js';
import { SHAPES, vectorWrites } from './yamaha-tg33-vector-data.js';

const hex = (s) => Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16));
const dev = (ctx) => (ctx?.deviceId ?? 0) & 15;
const opts = (list, ok = () => true) => list.map((t, i) => [i, t]).filter(([i, t]) => ok(i, t));
const numbered = (list) => list.map((t, i) => [i, `${String(i).padStart(3, '0')} ${t}`]);
// the 0-99 the TG33 shows for its 0-127 bytes (EG delay rate, LFO delay): the byte the OS stores for each shown value
const SCALED = STORED.map((raw, d) => [raw, String(d)]);
const SCALED_INV = STORED.map((_raw, d) => [STORED[99 - d], String(d)]); // LFO rate: shown as 99 less what the byte shows as a delay
const notBang = (_i, t) => !t.endsWith('!');
const signedOpts = (texts, lo, hi) => { const out = []; for (let v = lo; v <= hi; v++) out.push([v & 0xff, texts[v & 0xff]]); return out; };
const SENS = (texts, n, wrap) => Array.from({ length: 2 * n + 1 }, (_, k) => k - n).map((v) => { const f = v < 0 ? wrap + v : v; return [f, texts[f]]; });
// levels are 0-127 bytes the TG33 shows as 99-0 through its own scale (two bytes can show the same number)
const LEVEL = opts(TEXTS.level);
const ON_OFF = [[0, 'off'], [1, 'on']];
const LFO_WAVES = [[0, 'Saw down'], [1, 'Triangle'], [2, 'Square'], [3, 'S/H'], [4, 'Saw up']]; // the LFO page's glyphs
const EG_TYPES = opts(['USER', 'PRESET', 'PIANO', 'GUITAR', 'PLUCK', 'BRASS', 'STRINGS', 'ORGAN']);

// ------------------------------------------------------------------ voice parameters
// pc: the parameter change {group, st, tone, addr}; whole: no parameter change reaches the byte (the voice is sent)
const P = (offset, label, extra = {}) => ({ offset, label, ...extra });
const C = (offset, label, st, extra = {}) => P(offset, label, { section: 'common', pc: { group: 0, st, tone: 0, addr: offset }, ...extra });

const COMMON = [
  C(0x00, 'Configuration', 0, { bits: 1, options: [[0, 'A-B'], [1, 'A-B-C-D']], group: 'Voice', relayout: true, help: 'Two elements (A AWM, B FM) or four (C AWM, D FM too).' }),
  C(0x01, 'Effect Type', 1, { options: opts(EFFECTS), group: 'Voice Effect' }),
  C(0x02, 'Balance', 2, { min: 0, max: 127, group: 'Voice Effect', help: 'Bal: effect balance (VOICE EFFECT page).' }),
  C(0x06, 'Send', 2, { min: 0, max: 127, group: 'Voice Effect', help: 'Snd: effect send level.' }),
  C(0x14, 'Range', 3, { min: 0, max: 12, group: 'Pitch Bend', help: 'Pitch bend range in semitones.' }),
  C(0x15, 'Bend type', 3, { shift: 2, bits: 1, options: [[0, '-'], [1, '!']], group: 'Pitch Bend', help: 'Shown as "!" after Range on the PITCH BEND page; Yamaha\'s voice data calls it PIT (WHEEL) TYP. No page changes it.' }),
  C(0x15, 'Wheel AM', 4, { shift: 0, bits: 1, options: ON_OFF, group: 'Wheel' }),
  C(0x15, 'Wheel PM', 4, { shift: 1, bits: 1, options: ON_OFF, group: 'Wheel' }),
  C(0x15, 'After Touch AM', 5, { shift: 4, bits: 1, options: ON_OFF, group: 'After Touch' }),
  C(0x15, 'After Touch PM', 5, { shift: 5, bits: 1, options: ON_OFF, group: 'After Touch' }),
  C(0x15, 'After Touch Level', 6, { shift: 6, bits: 1, options: ON_OFF, group: 'After Touch', help: 'Lev.' }),
  C(0x16, 'After Touch Pitch', 6, { options: signedOpts(TEXTS.atPitch, -12, 12), group: 'After Touch', help: 'Pit: pitch bias by after touch, semitones.' }),
  C(0x17, 'EG Delay Rate', 8, { options: SCALED, group: 'Envelope', help: 'The DELAY page\'s Rate: one rate for every element whose delay is on.' }),
  C(0x18, 'Attack Rate', 7, { options: signedOpts(TEXTS.ar, -63, 63).filter(([v]) => notBang(0, TEXTS.ar[v])), group: 'Envelope', help: 'AR: offset to every element\'s attack rate (ENVELOPE page).' }),
  C(0x19, 'Release Rate', 7, { options: signedOpts(TEXTS.rr, -63, 63).filter(([v]) => notBang(0, TEXTS.rr[v])), group: 'Envelope', help: 'RR: offset to every element\'s release rate.' }),
  // bytes no page shows: always 0 in the factory voices and the OS's INIT VOICE
  ...[0x03, 0x04, 0x05, 0x07, 0x08, 0x09, 0x0a, 0x0b].map((o) => C(o, `Reserved ${o.toString(16).toUpperCase().padStart(2, '0')}h`, 8, { readOnly: true, group: 'Reserved', help: 'No TG33 page shows this byte; 0 in every factory voice.' })),
];

// element pairs: A / B at 1Ah, C / D at 54h (B and D 16h after their pair); the AWM elements 22 bytes, FM 36
const PAIR = (el) => (el >= 2 ? 0x54 : 0x1a);
const BASE = (el) => PAIR(el) + (el & 1 ? 0x16 : 0);
const NAMES = ['A', 'B', 'C', 'D'];
// the bytes of the element block a parameter change reaches (OS B9E5C / B9F1D / B9FE5 / BA0B8)
const reachable = (el, group, rel) => {
  const a = rel + (el & 1 ? 0x16 : 0);
  if (group === 2) return el & 1 ? (a >= 0x16 && a <= 0x1f) || a === 0x21 || a === 0x2d : a <= 9;
  return el & 1 ? a === 0x1e || (a >= 0x2f && a <= 0x37) : a === 0x08 || (a >= 0x0b && a <= 0x13);
};

function element(el) {
  const fm = !!(el & 1);
  const b = BASE(el);
  const sec = `el${NAMES[el]}`;
  const E = (rel, label, st, extra = {}, group = 2) => {
    const pc = reachable(el, group, rel) ? { group, st, tone: el, addr: b + rel - PAIR(el) } : null;
    return P(b + rel, label, { section: sec, el, ...(pc ? { pc } : { whole: true }), ...extra });
  };
  const EG = (rel, label, st, extra = {}) => E(rel, label, st, { group: extra.group || 'Envelope', ...extra }, 3);
  const list = [
    E(0, 'Wave', 0, { options: numbered(fm ? FM_WAVES : AWM_WAVES), group: 'Wave', help: fm ? 'The FM wave (WAVE page): choosing one loads its operator settings, LFO and detune, as on the TG33.' : 'The AWM wave (WAVE page): choosing one loads its LFO and detune settings, as on the TG33.', after: (d, w) => waveLoads(d, el, w) }),
    E(1, 'Shift', 1, { options: signedOpts(TEXTS.shift, -12, 12), group: 'Freq.', help: 'Frequency shift in semitones.' }),
    // signed in their bits: velocity -5..+5 (-1 is 10), after touch -3..+3 (-1 is 7), as the pages draw them
    E(2, 'Velocity', 4, { bits: 4, options: SENS(TEXTS.velType, 5, 11), group: 'Sensitivity', help: 'VELOCITY Type: the curve (the page draws it).' }),
    E(2, 'After Touch', 5, { shift: 4, bits: 3, options: SENS(TEXTS.atType, 3, 8), group: 'Sensitivity', help: 'A.TOUCH Type.' }),
    E(3, 'LFO Wave', 7, { shift: 5, bits: 3, options: LFO_WAVES, group: 'LFO', help: 'The LFO page draws the wave; the names are the shapes it draws.' }),
    E(3, 'Speed', 9, { bits: 5, min: 0, max: 31, group: 'LFO' }),
    E(4, 'Delay', 8, { options: SCALED, group: 'LFO', help: 'Dly.' }),
    E(5, 'Rate', 8, { options: SCALED_INV, group: 'LFO', help: 'The LFO delay rate (Rate on the Dly page).' }),
    E(6, 'AM', 7, { bits: 4, min: 0, max: 15, group: 'LFO', help: 'Amplitude modulation depth (the TG33 also switches the element\'s AM on).', after: (d) => { d[b + 6] |= fm ? 0x20 : 0x10; } }),
    E(7, 'PM', 7, { bits: 5, min: 0, max: 31, group: 'LFO', help: 'Pitch modulation depth.' }),
    E(8, 'Pan', 3, { bits: 3, options: opts(TEXTS.pan).slice(0, 5), group: 'Pan', help: 'The PAN page\'s marker position, L to R (0-4: the TG33 takes no more).' }),
    EG(8, 'EG Type', 0, { shift: 4, bits: 3, options: EG_TYPES, help: 'TYPE: USER or one of the preset envelopes. Choosing one loads it into the envelope, as on the TG33.', after: (d, t) => egTypeLoads(d, el, t) }),
  ];
  if (!fm) {
    list.push(
      E(9, 'Level', 2, { options: LEVEL, group: 'Volume', help: 'VOLUME Level.' }),
      E(10, 'Detune (DT1 / DT2)', 0, { readOnly: true, group: 'Not on a TG33 page', help: 'Yamaha\'s voice data: DT1 (bits 0-3) and DT2 (bits 4-5). No TG33 page shows it.' }),
      ...egBlock(EG, 11, el),
      E(20, 'Reserved 1', 0, { readOnly: true, group: 'Not on a TG33 page', help: 'TG33 only; 0 in every factory voice.' }),
      E(21, 'Reserved 2', 0, { readOnly: true, group: 'Not on a TG33 page', help: 'TG33 only; 0 in every factory voice.' }),
    );
  } else {
    list.push(
      E(9, 'Feedback', 6, { bits: 3, min: 0, max: 7, group: 'Tone', help: 'FB (TONE page).' }),
      E(9, 'Connection', 6, { shift: 4, bits: 1, readOnly: true, group: 'Not on a TG33 page', help: 'Yamaha\'s voice data: CONNECT. No TG33 page shows it.' }),
      E(10, 'Modulator Multi / Wave', 0, { readOnly: true, group: 'Not on a TG33 page', help: 'Yamaha\'s voice data: M MULTI (bits 0-3), M WAVE (bits 4-6), MFX (bit 7). The TG33 has no page for the modulator.' }),
      E(11, 'Tone Level', 6, { options: LEVEL, group: 'Tone', help: 'Lev (TONE page): the modulator\'s level.' }),
      ...[12, 13, 14, 15, 16, 17, 18, 19, 20, 21].map((r) => E(r, `Modulator ${['DT1 / DT2', 'Scaling', 'AR', 'D1R', 'D2R', 'RR', 'IL', 'AL', 'D1L', 'D2L'][r - 12]}`, 0, { readOnly: true, group: 'Not on a TG33 page', help: 'The modulator\'s envelope and scaling in Yamaha\'s voice data; no TG33 page shows them.' })),
      E(22, 'Carrier Multi / Wave', 0, { readOnly: true, group: 'Not on a TG33 page', help: 'Yamaha\'s voice data: C MULTI (bits 0-3), C WAVE (bits 4-6), CFX (bit 7).' }),
      E(23, 'Level', 2, { options: LEVEL, group: 'Volume', help: 'VOLUME Level.' }),
      E(24, 'Carrier DT1 / DT2', 0, { readOnly: true, group: 'Not on a TG33 page', help: 'Yamaha\'s voice data: C DT1 / DT2.' }),
      ...egBlock(EG, 25, el),
      E(34, 'Reserved 1', 0, { readOnly: true, group: 'Not on a TG33 page', help: 'TG33 only; 0 in every factory voice.' }),
      E(35, 'Reserved 2', 0, { readOnly: true, group: 'Not on a TG33 page', help: 'TG33 only; 0 in every factory voice.' }),
    );
  }
  return list;
}

/** The envelope of an element (its carrier for FM): scaling, rates, levels and the delay switch. */
function egBlock(EG, at, el) {
  const b = BASE(el);
  const maxBits = (d) => setMax(d, b + at);
  const level = (rel, label, st, help) => EG(rel, label, st, { bits: 7, options: opts(TEXTS.egLevel), help, after: maxBits });
  return [
    EG(at, 'Level Scaling', 7, { shift: 4, bits: 4, options: opts(TEXTS.levType), help: 'Lev Type (SCALING page): the level scaling curve.' }),
    EG(at, 'Rate Scaling', 8, { bits: 4, options: opts(TEXTS.rateType).slice(0, 8), help: 'Rate Type (SCALING page): 1-8, the TG33 takes no more.' }),
    // an FM element's DELAY switches both operators (the TG33 sets the modulator's delay bit with the carrier's)
    EG(at + 1, 'Delay', 1, { shift: 7, bits: 1, options: ON_OFF, help: 'DELAY on / off (the delay rate is the voice\'s EG Delay Rate).', ...(el & 1 ? { after: (d, v) => { d[b + 14] = (d[b + 14] & 0x7f) | (v << 7); } } : {}) }),
    EG(at + 1, 'AR', 3, { bits: 6, options: opts(TEXTS.egRate), help: 'Attack rate.' }),
    EG(at + 2, 'D1R', 4, { bits: 6, options: opts(TEXTS.egRate), help: 'Decay 1 rate.' }),
    EG(at + 3, 'D2R', 5, { bits: 6, options: opts(TEXTS.egRate), help: 'Decay 2 rate.' }),
    EG(at + 4, 'RR', 6, { bits: 6, options: opts(TEXTS.egRate), help: 'Release rate.' }),
    level(at + 5, 'IL', 2, 'INITIAL Level.'),
    level(at + 6, 'AL', 3, 'Attack level.'),
    level(at + 7, 'D1L', 4, 'Decay 1 level.'),
    level(at + 8, 'D2L', 5, 'Decay 2 level.'),
  ];
}

// the D1R byte's top bits (Yamaha's voice data: MAX): which of IL, AL, D1L, D2L is the highest level, the first on a
// tie (a lower byte is a higher level); the TG33 sets them on every level change (found running its OS)
function setMax(d, eg) {
  const lv = [d[eg + 5] & 0x7f, d[eg + 6] & 0x7f, d[eg + 7] & 0x7f, d[eg + 8] & 0x7f];
  let best = 0;
  for (let i = 1; i < 4; i++) if (lv[i] < lv[best]) best = i;
  d[eg + 2] = (d[eg + 2] & 0x3f) | (best << 6);
}

/** A wave change: the element takes the wave's own settings (LFO, detune; an FM wave its operators), as the TG33 does. */
function waveLoads(d, el, w) {
  const b = BASE(el);
  const set = (el & 1 ? WAVE_FM : WAVE_AWM)[w] || {};
  for (const [rel, v] of Object.entries(set)) d[b + Number(rel)] = v;
}

/** An EG type change: a preset envelope (or, for PRESET, the wave's own) goes into the element's envelope. */
function egTypeLoads(d, el, t) {
  const b = BASE(el);
  const fm = !!(el & 1);
  const eg = fm ? [25, 33] : [11, 19];
  const set = t === 1 ? (fm ? PRESET_FM : PRESET_AWM)[d[b]] || {} : (fm ? EG_FM : EG_AWM)[t] || {};
  for (const [rel, v] of Object.entries(set)) {
    const r = Number(rel);
    if ((r >= eg[0] && r <= eg[1]) || r >= (fm ? 34 : 20)) d[b + r] = v;
  }
}

// the vector: speeds, then 50 steps of the level vector and 50 of the detune vector (time, X, Y). The steps are edited
// on the Vector page (yamaha-tg33-vector.js: joystick, timeline, step table, play, record, tools); hidden here
const V = (offset, label, st, extra = {}) => P(offset, label, { section: 'vector', pc: { group: 1, st, tone: 0, addr: offset - 0x8e }, ...extra });
const STEP_TIME = opts(TEXTS.vecTime);
const STEP_XY = Array.from({ length: 63 }, (_, v) => [v, TEXTS.vecX[v]]); // -31..+31
function steps(kind, first, st) {
  return Array.from({ length: 50 }, (_, i) => [
    // the 50th step always ends the vector (the TG33 keeps its time at End)
    V(first + i * 3, `${kind} ${i + 1} Time`, st, { options: STEP_TIME, group: `${kind} vector`, hidden: true, vectorStep: { kind, i, field: 'time' }, ...(i === 49 ? { readOnly: true } : {}) }),
    V(first + i * 3 + 1, `${kind} ${i + 1} X`, st, { bits: 6, options: STEP_XY, group: `${kind} vector`, hidden: true, vectorStep: { kind, i, field: 'x' } }),
    V(first + i * 3 + 2, `${kind} ${i + 1} Y`, st, { bits: 6, options: STEP_XY, group: `${kind} vector`, hidden: true, vectorStep: { kind, i, field: 'y' } }),
  ]).flat();
}
const VECTOR = [
  V(0x8e, 'Level Rate', 0, { bits: 4, options: opts(TEXTS.vecRate), group: 'Level vector', help: 'Vector Rate: the time unit of the level vector\'s steps.' }),
  V(0x8f, 'Detune Rate', 3, { bits: 4, options: opts(TEXTS.vecRate), group: 'Detune vector', help: 'Vector Rate of the detune vector.' }),
  ...steps('Level', 0x90, 2),
  ...steps('Detune', 0x126, 5),
];

export const VOICE = finish([...COMMON, ...[0, 1, 2, 3].flatMap(element), ...VECTOR]);

function finish(list) {
  const seen = new Map();
  return list.map((p) => {
    let key = `v${p.offset.toString(16)}${p.shift ? `_${p.shift}` : ''}`;
    if (seen.has(key)) key = `${key}_${seen.get(key)}`;
    seen.set(key, (seen.get(key) || 0) + 1);
    return { key, group: 'Other', ...p };
  });
}

// ------------------------------------------------------------------ multi and system
const MP = (offset, label, st, extra = {}) => P(offset, label, { section: 'common', pc: { group: 4, st, tone: 0, addr: offset }, ...extra });
// the two groups of parts (ASSIGN MODE, byte 15h: G1/G2 = 32/0, 24/8, 16/16): with 32/0 every part is in group 1 and
// the TG33 shows the group and G2 settings as * (found drawing its pages with each mode); a group sent to out2 skips
// the effect, and its send shows *** (OUTPUT SELECT byte 7: bit 0 G1, bit 1 G2)
const ONE_GROUP = (d) => (d[0x15] === 0 ? { readOnly: true, help: 'Not used while Assign is 32/0 (every part is in group 1): the TG33 shows *.' } : {});
const NO_EFFECT = (bit) => (d) => (bit && d[0x15] === 0 ? ONE_GROUP(d) : d[7] & (1 << bit) ? { readOnly: true, help: `Group ${bit + 1} goes to out2, which has no effect: the TG33 shows ***.` } : {});
const voiceNo = (i) => `${(i >> 3) + 1}${(i & 7) + 1}`;
/** The 64 voices of a bank as options: number and name (Internal: the names read from the TG33; Preset: its ROM). */
export function voiceOptions(preset, names) {
  return Array.from({ length: 64 }, (_, i) => {
    const name = preset ? PRESET_VOICES[i] : names?.get?.(`0:${i}`);
    return [i, `${preset ? 'P' : 'I'}${voiceNo(i)}${name ? ` ${name.trim()}` : ''}`];
  });
}
// bytes no multi page reads (every stored multi of the unit holds 0 there, part byte 7 holds 2): kept as they are
const MRES = (offset, label) => P(offset, label, { section: offset < 0x20 ? 'common' : `p${(offset - 0x20) / 9 | 0}`, group: 'Reserved', readOnly: true, hidden: true });
function part(n) {
  const b = 0x20 + 9 * n;
  const R = (rel, label, st, extra = {}) => P(b + rel, label, { section: `p${n}`, part: n, pc: { group: 4, st, tone: n, addr: rel }, group: `Part ${n + 1}`, ...extra });
  return [
    R(0, 'On', 0, { shift: 3, bits: 1, options: ON_OFF }),
    R(0, 'Group', 6, { shift: 2, bits: 1, options: [[0, '1'], [1, '2']], dynamic: ONE_GROUP, help: 'The group this part plays in (SEND page): the notes, output and effect send of group 1 or 2.' }),
    // choosing Preset also clears bit 0 of the byte (no page shows it; the TG33 does it, found running its OS)
    R(1, 'Bank', 0, { shift: 1, bits: 1, options: [[0, 'Internal'], [1, 'Preset']], after: (d, v) => { if (v) d[b + 1] &= 0xfe; } }),
    R(2, 'Voice', 0, { options: voiceOptions(false), dynamic: (d, ctx) => ({ options: voiceOptions((d[b + 1] >> 1) & 1, ctx?.names?.voice) }), help: 'Voice 11-88 of the bank (Internal names come from the TG33 once its voices are read).' }),
    R(3, 'Level', 1, { options: opts(TEXTS.partLevel).slice(0, 128) }),
    R(4, 'Detune', 2, { options: signedOpts(TEXTS.partDetune, -16, 16) }),
    R(5, 'Note Shift', 3, { options: signedOpts(TEXTS.partShift, -24, 24) }),
    R(6, 'Pan', 4, { options: opts(TEXTS.partPan.slice(0, 6)), help: 'The PAN page\'s marker position (0-5).' }),
    MRES(b + 7, 'Reserved 7'), MRES(b + 8, 'Reserved 8'),
  ];
}
export const MULTI = finish([
  MP(0x00, 'Effect Type', 8, { options: opts(EFFECTS), group: 'Effect' }),
  MP(0x01, 'Balance', 9, { min: 0, max: 127, group: 'Effect' }),
  MP(0x05, 'Send G1', 10, { min: 0, max: 127, group: 'Effect', dynamic: NO_EFFECT(0), help: 'How much of group 1 goes to the effect.' }),
  MP(0x06, 'Send G2', 10, { min: 0, max: 127, group: 'Effect', dynamic: NO_EFFECT(1), help: 'How much of group 2 goes to the effect.' }),
  MP(0x07, 'Output G1', 7, { bits: 1, options: [[0, 'out1'], [1, 'out2']], group: 'Output', help: 'The output group 1 plays from (out2 has no effect).' }),
  MP(0x07, 'Output G2', 7, { shift: 1, bits: 1, options: [[0, 'out1'], [1, 'out2']], group: 'Output', dynamic: ONE_GROUP, help: 'The output group 2 plays from (out2 has no effect).' }),
  MP(0x15, 'Assign Mode', 5, { options: [[0, '32/0'], [1, '24/8'], [2, '16/16']], group: 'Assign', help: 'G1/G2: how many of the 32 notes group 1 and group 2 get.' }),
  ...[2, 3, 4, 8, 9, 10, 11, 12, ...Array.from({ length: 10 }, (_, i) => 0x16 + i)].map((o) => MRES(o, `Reserved ${o.toString(16).toUpperCase().padStart(2, '0')}h`)),
  ...Array.from({ length: 16 }, (_, n) => part(n)).flat(),
]);

export const SYSTEM = finish([
  P(0, 'Device Number', { pc: { group: 6, st: 3, tone: 0, addr: 0 }, options: opts(TEXTS.device.slice(0, 16)).concat([[16, 'all']]), group: 'MIDI' }),
  P(1, 'Bulk Receive', { pc: { group: 6, st: 3, tone: 0, addr: 1 }, shift: 2, bits: 1, options: ON_OFF, group: 'MIDI', help: 'MIDI BULK: off ignores bulk dumps.' }),
  P(1, 'Program Change', { pc: { group: 6, st: 2, tone: 0, addr: 1 }, shift: 0, bits: 1, options: ON_OFF, group: 'MIDI' }),
  P(1, 'Controller Reset', { pc: { group: 5, st: 2, tone: 0, addr: 1 }, shift: 3, bits: 1, options: [[0, 'hold'], [1, 'reset']], group: 'Master', help: 'CONT RESET.' }),
  P(2, 'Receive Channel', { pc: { group: 6, st: 0, tone: 0, addr: 2 }, options: opts(TEXTS.rxCh.slice(0, 17)), group: 'MIDI' }),
  P(3, 'Vector Channel', { pc: { group: 6, st: 1, tone: 0, addr: 3 }, options: opts(TEXTS.vecCh.slice(0, 16)), group: 'MIDI', help: 'The channel the vector joystick moves are sent and received on.' }),
  P(4, 'Transpose', { pc: { group: 5, st: 1, tone: 0, addr: 4 }, options: signedOpts(TEXTS.transpose, -12, 12), group: 'Master' }),
  P(5, 'Master Tune', { pc: { group: 5, st: 0, tone: 0, addr: 5 }, options: signedOpts(TEXTS.masterTune, -16, 16), group: 'Master' }),
]);

// ------------------------------------------------------------------ messages
/** The parameter change for param p (its field moved to value v), keeping the byte's other bits. */
export function paramChange(p, v, ctx) {
  const { group, st, tone, addr } = p.pc;
  const shift = p.shift || 0;
  const mask = ((1 << (p.bits || 8)) - 1) << shift;
  const keep = ~mask & 0xff;
  const val = ((v << shift) & mask) & 0xff;
  return [0xf0, 0x43, 0x10 | dev(ctx), 0x26, group, st, tone, (addr >> 7) & 0x7f, addr & 0x7f, keep >> 7, keep & 0x7f, val >> 7, val & 0x7f, 0xf7];
}

const voiceName = (d) => String.fromCharCode(...d.subarray(0x0c, 0x14)).replace(/[^\x20-\x7e]/g, ' ');
const multiName = (d) => String.fromCharCode(...d.subarray(0x0d, 0x15)).replace(/[^\x20-\x7e]/g, ' ');
const isTg = (raw) => B.bulkType(raw) !== null;
const typeOf = (raw) => B.bulkType(raw);
export const initVoice = () => Uint8Array.from(hex(INIT_VOICE));
export const initMulti = () => Uint8Array.from(hex(INIT_MULTI));

// the name box: 8 characters (the VOICE NAME / NAME pages: space to 7Fh as the LCD draws them)
const nameBox = (at) => ({
  length: 8, get: (d) => String.fromCharCode(...d.subarray(at, at + 8)).trimEnd(),
  set: (d, t) => { const s = t.padEnd(8).slice(0, 8); for (let i = 0; i < 8; i++) d[at + i] = s.charCodeAt(i); return d; },
  chars: charRange(32, 126),
  help: 'Eight characters: letters, digits, space and the ASCII signs (32-126), as the TG33 takes them',
  send: (d, ctx) => Array.from({ length: 8 }, (_, i) => paramChange({ pc: { group: 0, st: 9, tone: 0, addr: at + i } }, d[at + i], ctx)),
});

function sendVoiceParam(p, v, data, ctx) {
  if (p.whole || !p.pc) {
    const d = Uint8Array.from(data);
    writeParam(d, p, v);
    return B.bulk('VE', B.pack(d, B.VOICE_TWO), dev(ctx));
  }
  return paramChange(p, v, ctx);
}

// ------------------------------------------------------------------ the voices of the TG33's memory
// Internal I11-I88 come in one VC bank message (37 631 bytes, 14.8 s on the unit): read once for the names, kept for
// the session (a name read refreshes it). Edit: with Program Change on (the System page; the user keeps it on) and
// the TG33 in voice mode, a program change selects the voice and its edit buffer is read back; otherwise (Program
// Change off, or Multi mode, where a program change would set a part's voice) the voice from the bank read goes to
// the edit buffer as a VE bulk. Preset P11-P88: names from the OS; a program change reaches only the
// internal voices (0-63 = I11-I88, 64-127 select nothing; checked on the unit), so a preset is chosen on the panel
// and read from the edit buffer.
const VC_TIMEOUT = 30000;
const VC_ACCEPT = (raw) => typeOf(raw) === 'VC';
/** The TG33's own Program Change switch and receive channel, once the System page is read (else null). */
function programChange(g) {
  const sys = g.loadedKeys?.has('system') ? g.objectData?.system : null;
  return sys && sys[1] & 1 ? { channel: sys[2] < 16 ? sys[2] : 0 } : null;
}
/** True when the TG33 is in Multi mode: only then does it answer the multi edit buffer request (checked on the
 *  unit both ways). There a program change on channel n sets part n's voice instead (checked on the unit). */
async function inMultiMode(g, ctx) {
  try {
    await g.client.request(Uint8Array.from(B.request('ME', dev(ctx))), { match: (_m, r) => typeOf(r) === 'ME', timeout: 800 });
    return true;
  } catch (err) {
    if (err.cancelled || g.client.hold) throw err;
    return false;
  }
}
/** The 64 internal voices from the TG33 (kept on the editor context as g.tg33Voices). */
export async function readVoices(api) {
  const g = api.g;
  const reply = await g.client.request(Uint8Array.from(B.request('VC', dev(api.ctx))), { match: (_m, r) => VC_ACCEPT(r), timeout: VC_TIMEOUT });
  const voices = B.decode(reply.raw ?? reply)?.voices;
  if (!voices || voices.length !== 64) throw new Error('The TG33 sent no voice bank.');
  g.tg33Voices = voices.map((v) => Uint8Array.from(v));
  return g.tg33Voices;
}
export const voiceSlot = (bank, i) => `${bank ? 'P' : 'I'}${voiceNo(i)}`;
const VOICE_SLOTS = {
  label: 'Voices',
  banks: [[0, 'Internal'], [1, 'Preset']],
  count: 64,
  slotLabel: voiceSlot,
  names: (bank) => (bank === 1 ? PRESET_VOICES : null),
  autoNames: [0],
  name: voiceName,
  scanBank: async (api, bank, onName) => { if (bank === 0) (await readVoices(api)).forEach((v, i) => onName(i, voiceName(v))); },
  fetch: async (api, bank, i) => {
    if (bank === 1) throw new Error('Choose a preset voice on the TG33 itself (its program changes reach the internal voices only), then Get from device.');
    const pc = programChange(api.g);
    if (pc && !(await inMultiMode(api.g, api.ctx))) {
      // voice mode: the TG33 selects the voice (its display shows the number), then its edit buffer is read
      api.send([0xc0 | pc.channel, i]);
      await new Promise((r) => setTimeout(r, 300));
      const d = await api.request(B.request('VE', dev(api.ctx)), (raw) => typeOf(raw) === 'VE', (raw) => B.decode(raw).voice);
      if (api.g.tg33Voices) api.g.tg33Voices[i] = Uint8Array.from(d);
      return Uint8Array.from(d);
    }
    const d = Uint8Array.from((api.g.tg33Voices || (await readVoices(api)))[i]);
    api.send(B.bulk('VE', B.pack(d, B.VOICE_TWO), dev(api.ctx)));
    return d;
  },
  note: (bank) => (bank ? 'Choose presets on the TG33 itself, then Get from device: its program changes reach the internal voices only.'
    : 'Edit selects the voice on the TG33 (Program Change on, System page) or sends it to the edit buffer. The names come in one read of the 64 voices (about 15 s).'),
};

// ------------------------------------------------------------------ demo mode: a TG33 in memory
// answers the requests, takes bulks, parameter changes and program changes; 64 demo voices, a few with vector shapes
function simulate() {
  const shaped = (i) => {
    const d = initVoice();
    nameBox(0x0c).set(d, `Demo ${voiceSlot(0, i)}`);
    const s = SHAPES[i % SHAPES.length].vec();
    for (const [o, v] of vectorWrites(d, 'level', s.steps, s.loop)) d[o] = v;
    return d;
  };
  const st = { voices: Array.from({ length: 64 }, (_, i) => shaped(i)), multis: Array.from({ length: 16 }, () => initMulti()), multi: initMulti(), system: Uint8Array.from([0x10, 0xfd, 0x00, 0x01, 0x00, 0x00]), multiMode: false };
  st.edit = Uint8Array.from(st.voices[0]);
  // a parameter change: the parameter it names (group, element / part, address, the bits it keeps)
  const byMsg = new Map();
  for (const [list, area] of [[VOICE, 'edit'], [MULTI, 'multi'], [SYSTEM, 'system']]) {
    for (const p of list) {
      if (!p.pc) continue;
      const keep = ~(((1 << (p.bits || 8)) - 1) << (p.shift || 0)) & 0xff;
      byMsg.set(`${p.pc.group}:${p.pc.tone}:${p.pc.addr}:${keep}`, [area, p]);
    }
  }
  return {
    state: st, // tests: multiMode (the TG33's mode), the memory
    handle(b) {
      // a program change (Program Change on): voice mode selects I11-I88; Multi mode sets the voice of the channel's part
      if ((b[0] & 0xf0) === 0xc0) {
        if (!(st.system[1] & 1) || b[1] >= 64) return null;
        if (st.multiMode) st.multi[0x20 + 9 * (b[0] & 15) + 2] = b[1];
        else st.edit = Uint8Array.from(st.voices[b[1]]);
        return null;
      }
      if (b[0] !== 0xf0 || b[1] !== 0x43) return null;
      if ((b[2] & 0xf0) === 0x20 && b[3] === 0x7e) {
        const t = String.fromCharCode(b[12], b[13]);
        if (t === 'VE') return [B.bulk('VE', B.pack(st.edit, B.VOICE_TWO))];
        if (t === 'VC') return [B.bankMessage(st.voices)];
        if (t === 'ME') return st.multiMode ? [B.bulk('ME', B.pack(st.multi, B.MULTI_TWO))] : null; // Multi mode only
        if (t === 'MU') return [B.bulk('MU', st.multis.flatMap((m) => B.pack(m, B.MULTI_TWO)))];
        if (t === 'SY') return [B.bulk('SY', B.pack(st.system, B.SYSTEM_TWO))];
        return null;
      }
      if ((b[2] & 0xf0) === 0x10 && b[3] === 0x26) {
        const [group, , tone, a1, a2, k1, k2, v1, v2] = b.slice(4, 13);
        const addr = (a1 << 7) | a2, keep = (k1 << 7) | k2, val = (v1 << 7) | v2;
        const hit = byMsg.get(`${group}:${tone}:${addr}:${keep}`);
        if (hit) {
          const [area, p] = hit;
          writeParam(st[area], p, val >> (p.shift || 0));
          p.after?.(st[area], readParam(st[area], p), {});
        } else if (group === 0 || group === 4) { const d = group ? st.multi : st.edit; d[addr] = (d[addr] & keep) | val; }
        return null;
      }
      const d = B.decode(b);
      if (d?.voice) st.edit = Uint8Array.from(d.voice);
      if (d?.voices) st.voices = d.voices.map((v) => Uint8Array.from(v));
      if (d?.multi) st.multi = Uint8Array.from(d.multi);
      if (d?.multis) st.multis = d.multis.map((m) => Uint8Array.from(m));
      if (d?.system) st.system = Uint8Array.from(d.system);
      return null;
    },
  };
}

export default {
  simulate,
  unitSetup: [
    { name: 'MULTI PLAY mode', value: 'on', where: 'MULTI key (its light on)', need: 'the Multi page: the TG33 sends its multi only then.' },
  ],
  coverage: 'Edits the TG33 voices (both AWM and both FM elements with their envelopes and LFOs, the common settings and the vector data), the multis and the system settings, read from and sent to the TG33 (each change at once). Every value as the TG33 OS 1.05 draws it; the 64 internal voices and 16 multis in the Branch Library. Checked on a TG33.',
  sysex: { manufacturer: [0x43], deviceIdDefault: 0 },
  minGap: 30,
  recognise: isTg,
  isOwn: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x43 && raw[3] === 0x7e,
  isRequest: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x43 && (raw[2] & 0xf0) === 0x20 && raw[3] === 0x7e,
  deviceIds: ['yamaha-tg33'],
  // the Vector page: the steps of both vectors (yamaha-tg33-vector.js, loaded when opened)
  pages: [{
    key: 'vector', label: 'Vector', icon: '✛',
    view: (root, g, params) => {
      let v = null;
      import('./yamaha-tg33-vector.js').then((m) => { v = m.vectorView(root, g, params); }).catch((err) => g.error(err, 'Vector page'));
      return { destroy: () => v?.destroy?.() };
    },
  }],
  describe: (raw) => {
    const t = typeOf(raw);
    if (t) return `TG33 ${({ VE: 'voice', VC: '64 voices', ME: 'multi', MU: '16 multis', SY: 'system' })[t] || t} bulk`;
    if (raw?.[1] === 0x43 && (raw[2] & 0xf0) === 0x10 && raw[3] === 0x26) return `TG33 parameter change (group ${raw[4]}, ${raw[7] * 128 + raw[8]})`;
    if (raw?.[1] === 0x43 && (raw[2] & 0xf0) === 0x20) return 'TG33 dump request';
    return null;
  },
  libraryItems: (msgs) => msgs.flatMap((m, i) => {
    const d = B.decode(m);
    if (d?.voices) return d.voices.map((v, k) => ({ key: `${i}:${k}`, label: `Voice I${(k >> 3) + 1}${(k & 7) + 1}`, name: voiceName(v), object: 'voice', data: v, msgs: [B.bulk('VE', B.pack(v, B.VOICE_TWO))] }));
    if (d?.voice) return [{ key: String(i), label: 'Voice', name: voiceName(d.voice), object: 'voice', data: d.voice, msgs: [m] }];
    if (d?.multis) return d.multis.map((v, k) => ({ key: `${i}:${k}`, label: `Multi ${k + 1}`, name: multiName(v), object: 'multi', data: v, msgs: [B.bulk('ME', B.pack(v, B.MULTI_TWO))] }));
    if (d?.multi) return [{ key: String(i), label: 'Multi', name: multiName(d.multi), object: 'multi', data: d.multi, msgs: [m] }];
    if (d?.system) return [{ key: String(i), label: 'System', name: '', object: 'system', data: d.system, msgs: [m] }];
    return [{ key: String(i), label: `Message ${i + 1}`, name: '', msgs: [m] }];
  }),
  objects: [
    {
      key: 'voice', page: 'Voice', icon: '◆', label: 'Voice', size: B.VOICE_SIZE, autoLoad: true,
      init: initVoice, params: VOICE, name: voiceName, cols: 3,
      sections: [
        { key: 'common', label: 'Common' },
        { key: 'elA', label: 'A (AWM)' }, { key: 'elB', label: 'B (FM)' }, { key: 'elC', label: 'C (AWM)' }, { key: 'elD', label: 'D (FM)' },
        { key: 'vector', label: 'Vector' },
      ],
      groupInfo: {
        'Level vector': { note: 'The steps of the level vector: the Vector page.' },
        'Detune vector': { note: 'The steps of the detune vector: the Vector page.' },
      },
      emptySection: (section, d) => ((section === 'elC' || section === 'elD') && !(d[0] & 1) ? 'This voice uses elements A and B only (Configuration A-B, Common).' : null),
      request: (ctx) => B.request('VE', dev(ctx)),
      match: (raw) => typeOf(raw) === 'VE',
      decode: (raw) => B.decode(raw).voice,
      sendParam: sendVoiceParam,
      note: 'Each change is sent to the TG33 at once: a parameter change, or the whole voice for the bytes no TG33 page edits (the FM modulators). Store on the TG33 (or the 64 voices from the Branch Library) keeps it.',
      sendAll: { label: 'Send to TG33', title: 'Send the whole voice to the edit buffer', build: (data, ctx) => B.bulk('VE', B.pack(data, B.VOICE_TWO), dev(ctx)) },
      toSyx: (data, ctx) => B.bulk('VE', B.pack(data, B.VOICE_TWO), dev(ctx)),
      fromSyx: (msgs) => { for (const m of msgs) { const d = B.decode(m); if (d?.voice) return d.voice; } return null; },
      nameField: nameBox(0x0c),
      slots: VOICE_SLOTS,
      // Head Library: the shared model (yamaha-tg33-translate.js)
      toCommon: (d) => TR.voiceToCommon(d),
      fromCommon: (c, base) => TR.voiceFromCommon(c, base),
      setName: (d, name) => nameBox(0x0c).set(d, String(name ?? '')),
      actions: [
        { label: 'Init', title: 'The TG33\'s INIT VOICE (from its OS), into the editor and the edit buffer', run: async (api) => { const d = initVoice(); api.setData(d); api.send(B.bulk('VE', B.pack(d, B.VOICE_TWO), dev(api.ctx))); } },
      ],
    },
    {
      key: 'multi', page: 'Multi', icon: '▤', label: 'Multi', size: B.MULTI_SIZE,
      init: initMulti, params: MULTI, name: multiName, cols: 3,
      sections: [{ key: 'common', label: 'Common' }, ...Array.from({ length: 16 }, (_, n) => ({ key: `p${n}`, label: `Part ${n + 1}` }))],
      namesFrom: ['voice'], // the parts' voice lists show the voice names (redrawn when they arrive)
      groupInfo: {
        Assign: {
          note: 'Splits the 32 notes between two groups of parts. 32/0: every part is in group 1 and shares all 32 notes. ' +
            '24/8: group 1 gets 24 notes, group 2 gets 8; 16/16: 16 each. A part\'s Group (its own page) says which group it ' +
            'plays in, so a part in group 2 (a bass line, say) keeps its notes however many the group 1 parts play. Each group has its ' +
            'own output (out1 or out2) and effect send; a group on out2 skips the effect. With 32/0 the group and G2 settings ' +
            'do nothing (the TG33 shows *). Four-element voices use more of the notes than two-element ones.',
        },
      },
      // the MIDI channels page: part n plays MIDI channel n (no setting: the TG33's multi mode is fixed so)
      multi: {
        page: 'MIDI channels', label: 'Parts', count: 16, section: (n) => `p${n}`, partLabel: (n) => `Part ${n + 1} (ch ${n + 1})`,
        columns: [
          { label: 'On', params: ['On'], role: 'on' },
          { label: 'Group', params: ['Group'] },
          { label: 'Voice', params: ['Bank', 'Voice'], role: 'patch' },
          { label: 'Level', params: ['Level'] },
          { label: 'Detune', params: ['Detune'] },
          { label: 'Note Shift', params: ['Note Shift'] },
          { label: 'Pan', params: ['Pan'] },
        ],
        note: 'In multi mode part n plays MIDI channel n. Changes go to the multi edit buffer (the TG33 takes them in Multi mode only); store the multi on the TG33 to keep it.',
      },
      request: (ctx) => B.request('ME', dev(ctx)),
      match: (raw) => typeOf(raw) === 'ME',
      decode: (raw) => B.decode(raw).multi,
      sendParam: (p, v, data, ctx) => paramChange(p, v, ctx),
      note: 'The TG33 answers and takes the multi edit buffer in Multi mode only (MULTI on the panel).',
      sendAll: { label: 'Send to TG33', title: 'Send the whole multi to the multi edit buffer', build: (data, ctx) => B.bulk('ME', B.pack(data, B.MULTI_TWO), dev(ctx)) },
      toSyx: (data, ctx) => B.bulk('ME', B.pack(data, B.MULTI_TWO), dev(ctx)),
      fromSyx: (msgs) => { for (const m of msgs) { const d = B.decode(m); if (d?.multi) return d.multi; } return null; },
      // Head Library: the shared model (another instrument's performance sets the parts' layout)
      toCommon: (d) => TR.multiToCommon(d),
      fromCommon: (c, base) => TR.multiFromCommon(c, base),
      setName: (d, name) => nameBox(0x0d).set(d, String(name ?? '')),
      nameField: { ...nameBox(0x0d), send: (d, ctx) => Array.from({ length: 8 }, (_, i) => paramChange({ pc: { group: 4, st: 11, tone: 0, addr: 0x0d + i } }, d[0x0d + i], ctx)) },
    },
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System', size: B.SYSTEM_SIZE, autoLoad: true,
      init: () => Uint8Array.from([0x10, 0xfc, 0x00, 0x01, 0x00, 0x00]), params: SYSTEM, cols: 3,
      request: (ctx) => B.request('SY', dev(ctx)),
      match: (raw) => typeOf(raw) === 'SY',
      decode: (raw) => B.decode(raw).system,
      sendParam: (p, v, data, ctx) => paramChange(p, v, ctx),
      toSyx: (data, ctx) => B.bulk('SY', B.pack(data, B.SYSTEM_TWO), dev(ctx)),
      fromSyx: (msgs) => { for (const m of msgs) { const d = B.decode(m); if (d?.system) return d.system; } return null; },
    },
  ],
  // Branch Library "Complete dump": both edit buffers and the whole memory (checked on the unit, 2026-12-07). The
  // 64 voices are one 37 631-byte message (14.8 s; the browser hands it over whole, so the wait covers all of it).
  // The TG33 drops a request that comes while it is sending, or the moment its multis end: each request goes 100 ms
  // after the last reply (gap) and once more if nothing came (retry), and each step takes only its own bulk type
  // (accept), so a late bank is kept with its step (fulldump.js). The multi edit buffer answers in Multi mode only.
  fullDump: [
    { request: 'Voice edit buffer', type: 'VE' },
    { request: 'Multi edit buffer (Multi mode)', type: 'ME', timeout: 1500, silentOk: true },
    { request: '64 internal voices', type: 'VC', timeout: VC_TIMEOUT, seconds: 15 },
    { request: '16 multis', type: 'MU', timeout: 10000, seconds: 2 },
    { request: 'System', type: 'SY' },
  ].map(({ type, ...s }) => ({ expect: 1, gap: 100, retry: 1, accept: (raw) => typeOf(raw) === type, ...s })),
  requests: [
    { label: 'Voice edit buffer', bytes: (ctx) => B.request('VE', dev(ctx)) },
    { label: '64 internal voices', bytes: (ctx) => B.request('VC', dev(ctx)) },
    { label: 'Multi edit buffer (Multi mode)', bytes: (ctx) => B.request('ME', dev(ctx)) },
    { label: '16 multis', bytes: (ctx) => B.request('MU', dev(ctx)) },
    { label: 'System', bytes: (ctx) => B.request('SY', dev(ctx)) },
  ],
};

const TR = tg33Translator(VOICE, MULTI);

export const _test = { reachable, BASE, PAIR, voiceName, multiName, PRESET_VOICES };
