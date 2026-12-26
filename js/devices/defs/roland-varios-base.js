// Roland VariOS, its own program (base OS 1.07): the sample player with six parts, 14 voices and 128 samples.
//
// Model ID 00 1D, RQ1 / DT1, 4-byte addresses (VariOS_MI.pdf, version 1.00). Every address, range, default and text here
// was compared with the OS itself, run in an emulator (tests/roland-varios-base-emu.test.js, docs/devices/roland-varios.md):
//
//   00 00 00 00  system             10 00 00 00  performance: effects, tempo, knobs      11 00 p0 00  part p (0-5)
//   20 nn 00 00  settings of sample nn (0-127)       30 nn 00 00  wave of sample nn: the first 8 bytes can be written
//
// The document gives only some of the addresses. The others are read with their block and never sent. The names are
// read only. Things the OS does with a DT1, allowed for here:
//   - one address after the other: a voice reserve is limited to what the other parts leave of 14 voices, a key range
//     limit to the other limit. So a whole performance first sets the reserves to 0 and the ranges to C-1 - G9;
//   - Melody Cancel (Robot Voice in the guide) takes 0-127, not 0-1 as in the document: the addendum of OS 1.07 says so too;
//   - the hold pedals take 0-6, not 0-8.
// The parameters of an effect are not on the unit's display. Their names, order and ranges are the V-Synth XT's: they are
// the same as in the VP-9000's OS, and their texts the same as the lists of the VariOS's own OS.
//
// The settings of the samples: sent one sample at a time, by a button, after the unit said by its identity reply that this
// program runs in it, with a copy read first, the changed parameters only, and a read after it. (The VariOS-8 and the
// VariOS 303 damage patches at 20 nn. They have another model ID and do not take these messages.)

import { COMMON_MODEL, unit, emptyReport } from '../../core/mainlib/common.js';
import { readParam, writeParam, readText } from '../../core/model/memmap.js';
import { rq1, dt1, parseDt1, readBlock, addrToInt, checksum } from '../../core/midi/roland.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { programList } from '../generic/program-list.js';
import { optionFeatures, featureIds, placeFeatureReported, hashBytes, clamp, tidy } from './translate-helpers.js';
import { fxSlot, noteName } from './roland-vsynthxt.js';
import { ccLabel } from './roland-vsynthxt-ui.js';

export const MODEL = [0x00, 0x1d];
/** The identity reply of this program: family 1D 01. The last four bytes are the version. */
export const IDENTITY = [0x41, 0x1d, 0x01, 0x00, 0x00];
const ID = 'roland-varios', FAMILY = 'roland-varios-base';
export const SAMPLES = 128, PARTS = 6;
const COMMON = 0x78, PART = 0x6e, SAMPLE = 0x38, WAVE = 0x1d, SYSTEM = 0x23;
const PERF = COMMON + PARTS * PART, SOUND = 1 + SAMPLE + WAVE, S = 1, W = 1 + SAMPLE;
const EMPTY = 'NO WAVE DATA';
const REPLY_MS = 0.32; // a byte of a reply on a MIDI cable
export const sampleNo = (n) => String(n + 1).padStart(3, '0');
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const plus = (v) => (v > 0 ? `+${v}` : String(v));

// ------------------------------------------------------------------ the texts, as the OS has them
const list = (names) => ({ options: names.map((n, i) => [i, n]) });
const onOff = { options: [[0, 'OFF'], [1, 'ON']], control: 'switch' };
const amount = { min: 0, max: 127 };
const depth = { min: 0, max: 127, format: (v) => plus(v - 64) };
const pan = { min: 0, max: 127, format: (v) => (v < 64 ? `L${64 - v}` : v > 64 ? `${v - 64}R` : '0') };
const centre = (max, c, unitText = '') => ({ min: 0, max, format: (v) => `${plus(v - c)}${unitText}` });
const KEYFOLLOW = ['-100', '-70', '-50', '-30', '-10', '0', '+10', '+20', '+30', '+40', '+50', '+70', '+100', '+120', '+150', '+200'];
const PAN_KEYFOLLOW = ['-100', '-70', '-50', '-40', '-30', '-20', '-10', '0', '+10', '+20', '+30', '+40', '+50', '+70', '+100'];
const RANDOM_PITCH = [...range(11, (i) => i), ...range(9, (i) => 20 + 10 * i), ...range(11, (i) => 200 + 100 * i)];
const HOLD = ['OFF', 'PAUSE', 'LOOP', 'EVENT STEP', 'STEP DIRECTION', 'POLY/SOLO', 'LOCK LEGATO'];
const LFO = ['TRI', 'SIN', 'SAW', 'SQR', 'TRP', 'S&H', 'RND', 'CHS'];
export const CONTROLLERS = [2, 3, 4, 5, ...range(25, (i) => 7 + i), ...range(32, (i) => 64 + i)];
/** Fade times in hundredths of a second, from the OS's lists. */
const FADE_IN = '0 1 2 3 4 6 7 8 9 10 11 12 14 15 16 17 18 19 21 22 23 24 26 27 28 29 30 32 33 34 36 37 38 39 41 42 43 45 46 47 49 50 52 53 54 56 57 58 60 61 63 64 66 67 69 70 71 73 74 76 77 79 81 82 84 85 87 88 90 91 93 95 96 98 100 101 103 104 106 108 109 111 113 115 116 118 120 122 123 125 127 129 130 132 134 136 138 140 141 143 145 147 149 151 153 155 157 159 161 163 165 167 169 171 173 175 177 179 181 183 185 187 189 191 194 196 198 200'.split(' ').map(Number);
const FADE_OUT = '0 3 7 10 13 17 20 23 27 30 34 37 41 44 48 51 55 58 62 66 69 73 77 80 84 88 91 95 99 103 107 111 114 118 122 126 130 134 138 142 146 150 155 159 163 167 171 175 180 184 188 193 197 201 206 210 214 219 223 228 232 237 242 246 251 256 260 265 270 274 279 284 289 294 299 303 308 313 318 323 328 334 339 344 349 354 359 365 370 375 381 386 391 397 402 408 413 419 424 430 436 441 447 453 458 464 470 476 482 488 494 500 506 512 518 524 530 536 542 549 555 561 568 574 581 587 593 600'.split(' ').map(Number);
const seconds = (l) => ({ min: 0, max: 127, format: (v) => `${(l[v] / 100).toFixed(2)} s` });
const listed = (names) => ({ ...list(names.map(String)), control: 'knob' });
const outs = list(['MAIN', 'M-FX', 'DIR']);
const bits7 = (d, o, n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 128 + d[o + i]; return v; };
const put7 = (d, o, n, v) => { for (let i = n - 1; i >= 0; i--) { d[o + i] = v % 128; v = Math.floor(v / 128); } };
/** A value of n bytes with 7 bits each. */
const wide = (o, n) => ({ bytes: n, get: (d) => bits7(d, o, n), set: (d, v) => put7(d, o, n, v) });
const lenOf = (p) => p.bytes || p.nibbles || 1;

// ------------------------------------------------------------------ system
const sys = (at, key, group, label, ui, more = {}) => ({ key, section: 'system', group, label, offset: at, at, ...ui, ...more, send: (_v, ctx, d) => dt1(MODEL, ctx.deviceId, [0, 0, 0, at], Array.from(d.slice(at, at + lenOf(ui)))) });
const systemParams = [
  sys(0x00, 'tune', 'Tuning', 'Master Tune', { nibbles: 4, min: 4274, max: 4526, format: (v) => `${(v / 10).toFixed(1)} Hz` }, { help: 'The pitch of A4 (Menu5-1)' }),
  sys(0x1c, 'transpose', 'Tuning', 'Transpose', centre(11, 5), { help: 'Semitones added to each note received (Menu5-3)' }),
  sys(0x1d, 'octave', 'Tuning', 'Octave Shift', centre(6, 3), { help: 'Octaves added to each note received (Menu5-4)' }),
  sys(0x04, 'attenuation', 'Output', 'Master Attenuation', { min: 0, max: 60, format: (v) => `${v - 60} dB` }, { help: 'Lowers all outputs, the digital ones too (Menu7-6)' }),
  sys(0x05, 'mfxOn', 'Effects', 'MFX', onOff, { help: 'Menu4-1' }), sys(0x06, 'choOn', 'Effects', 'Chorus', onOff, { help: 'Menu4-1' }), sys(0x07, 'revOn', 'Effects', 'Reverb', onOff, { help: 'Menu4-1' }),
  sys(0x11, 'control', 'MIDI', 'Control Channel', { options: [...range(16, (i) => [i, String(i + 1)]), [16, 'OFF']] }, { help: 'Messages on this channel act on all parts (Menu7-1). Choose a channel that no part uses: it goes before a part on the same channel' }),
  sys(0x21, 'panic', 'MIDI', 'Panic Key', { ...wide(0x21, 2), options: [[0, 'OFF'], ...range(128, (n) => [n + 1, noteName(n)])] }, { help: 'This note stops all sounds, on every channel (Menu7-4)' }),
];
const initSystem = () => Uint8Array.from([1, 1, 3, 0, 60, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 15, 0, 0, 1, 1, 1, 1, 1, 1, 0, 0, 5, 3, 0, 0, 1, 0, 0]);

// ------------------------------------------------------------------ performance
const common = (at, key, section, group, label, ui, more = {}) => ({ key, section, group, label, offset: at, at, ...ui, ...more, send: more.send || ((_v, ctx, d) => dt1(MODEL, ctx.deviceId, [0x10, 0, 0, at], Array.from(d.slice(at, at + lenOf(ui))))) });
const MFX_TYPES = 'THRU|PARAMETRIC EQ|GRAPHIC EQ|RESONANT FILTER|ISOLATOR & FILTER|OVERDRIVE|GUITAR AMP SIMULATOR|AUTO WAH|HUMANIZER|DYNAMIC PROCESSOR|TAPE ECHO SIMULATOR|STEREO DELAY|MULTI TAP DELAY|REVERSE DELAY|VOCAL ECHO|BAND PASS DELAY|ANALOG DELAY->CHORUS|DIGITAL CHORUS|SPACE CHORUS|HEXA CHORUS|ANALOG FLANGER|BOSS FLANGER|STEP FLANGER|ANALOG PHASER|DIGITAL PHASER|ROTARY|TREMOLO|STEREO PITCH SHIFTER|OVERDRIVE->CHORUS|OVERDRIVE->DELAY|CHORUS->DELAY|ENHANCER->CHORUS|ENHANCER->DELAY|VOCAL MULTI|GUITAR MULTI|BASS MULTI|RHODES MULTI|KEYBOARD MULTI|PHONOGRAPH|RADIO TUNING|BIT RATE CONVERTER'.split('|');
/** The effect blocks: type, its parameters, the V-Synth XT's name of the block and the number of its first type. */
const EFFECTS = {
  mfx: { at: 0x00, count: 32, first: 0, group: 'Multi effects', names: MFX_TYPES.map((x, i) => `${String(i).padStart(2, '0')}: ${x}`) },
  chorus: { at: 0x25, count: 10, first: 1, group: 'Chorus', names: ['CHORUS 1', 'CHORUS 2', 'CHORUS 3', 'CHORUS 4', 'FB CHORUS', 'FLANGER', 'SHORT DELAY', 'FB DELAY'] },
  reverb: { at: 0x32, count: 24, first: 1, group: 'Reverb', names: ['ROOM 1', 'ROOM 2', 'ROOM 3', 'HALL 1', 'HALL 2', 'HALL 3', 'GARAGE', 'PLATE', 'NON-LINEAR'] },
};
/** Parameter n (1...) of an effect: label, range, texts; hidden when the type does not use it. */
export function effectParam(kind, n, type) {
  const s = fxSlot(kind, n, type + EFFECTS[kind].first), label = s.label.replace(/^[^:]*: /, '');
  if (kind === 'reverb' && type === 8) { // NLR: the XT shows the units of its neighbours here
    if (label === 'Feedback Time') return { ...effectParam(kind, 13, type), label, default: s.default };
    if (label === 'Feedback Level') return { hidden: false, label, min: s.min, max: s.max, default: s.default, options: undefined, format: String };
  }
  return { ...s, label };
}
/** A new type comes with that type's start values: the unit itself changes the type only. */
function setType(kind, d, type) {
  const e = EFFECTS[kind];
  if (d[e.at] === type) return;
  d[e.at] = type;
  for (let n = 1; n <= e.count; n++) { const s = effectParam(kind, n, type); d[e.at + n] = s.hidden ? 0 : s.default ?? 0; }
}
function effectParams(kind) {
  const e = EFFECTS[kind];
  return [
    common(e.at, `${kind}Type`, 'fx', e.group, 'Type', list(e.names), {
      get: (d) => d[e.at], set: (d, v) => setType(kind, d, v), help: 'The unit shows the type only. A new type starts with its usual settings',
      send: (_v, ctx, d) => dt1(MODEL, ctx.deviceId, [0x10, 0, 0, e.at], Array.from(d.slice(e.at, e.at + e.count + 1))),
    }),
    ...range(e.count, (i) => common(e.at + 1 + i, `${kind}${i + 1}`, 'fx', e.group, `Parameter ${i + 1}`, amount, { dynamic: (d) => effectParam(kind, i + 1, d ? d[e.at] : 0) })),
  ];
}
const DEPTHS = ['Formant', 'Time', 'Pitch', 'Level', null, 'LFO Rate', 'LFO Formant', 'LFO Pitch', 'LFO Level', 'LFO Pan'];
const BEND = ['Formant', 'Time', 'Level', 'LFO Rate', 'LFO Formant', 'LFO Pitch', 'LFO Level', 'LFO Pan'];
const SOURCES = [['c1', 'Knob C1', 0x14], ['c2', 'Knob C2', 0x1e], ['c3', 'Knob C3', 0x28], ['vc', 'VC controller', 0x32], ['mod', 'Modulation', 0x3c], ['aft', 'Aftertouch', 0x46]];
const partAt = (i) => COMMON + i * PART;
function partParams(i) {
  const base = partAt(i), section = `part${i}`;
  const p = (at, key, group, label, ui, more = {}) => ({ key: `p${i}_${key}`, section, group, label, offset: base + at, at, part: i, ...ui, ...more, send: more.send || ((_v, ctx, d) => dt1(MODEL, ctx.deviceId, [0x11, 0, i << 4, at], Array.from(d.slice(base + at, base + at + lenOf(ui))))) });
  const samples = programList({ object: 'sample', count: SAMPLES, label: sampleNo });
  return [
    p(0x00, 'sample', 'Sample', 'Sample', { ...wide(base, 2), control: 'list', ...samples }, { help: 'A program change on the part\'s channel selects it too' }),
    p(0x03, 'channel', 'Sample', 'Receive Channel', { options: range(16, (n) => [n, String(n + 1)]) }, { help: 'Menu2-8' }),
    p(0x5f, 'map', 'Sample', 'Keyboard Map', list(['Phrase Map', 'Groove Map']), { help: 'Phrase Map: the whole sample at the pitch of each key. Groove Map: a slice of the sample on each key from C3 up (Menu2-1)' }),
    common(0x62 + i, `p${i}_reserve`, section, 'Sample', 'Voice Reserve', { min: 0, max: 14 }, { part: i, help: 'Voices kept for this part. All parts together: 14 (Menu2-2)', dynamic: (d) => ({ max: 14 - range(PARTS, (n) => (n === i ? 0 : d?.[0x62 + n] ?? 0)).reduce((a, b) => a + b, 0) }) }),
    p(0x13, 'tempoSync', 'Sample', 'Tempo Sync', onOff, { help: 'ON: plays at the master tempo. OFF: at the tempo of the sample (Menu2-3)' }),
    p(0x04, 'level', 'Level and tuning', 'Level', amount), p(0x05, 'pan', 'Level and tuning', 'Pan', pan),
    p(0x06, 'coarse', 'Level and tuning', 'Coarse Tune', centre(24, 12), { help: 'Semitones (Menu2-6)' }), p(0x07, 'fine', 'Level and tuning', 'Fine Tune', centre(100, 50), { help: 'Cents' }), p(0x08, 'octave', 'Level and tuning', 'Octave Shift', centre(6, 3)),
    p(0x09, 'pitchSync', 'Level and tuning', 'Pitch Sync', onOff, { help: 'ON: the master coarse and fine tune act on this part (Menu2-4)' }),
    p(0x0a, 'keyLow', 'Level and tuning', 'Key Range Lower', { min: 0, max: 127, format: noteName }, { dynamic: (d) => ({ max: d ? d[base + 0x0b] : 127 }) }),
    p(0x0b, 'keyHigh', 'Level and tuning', 'Key Range Upper', { min: 0, max: 127, format: noteName }, { dynamic: (d) => ({ min: d ? d[base + 0x0a] : 0 }) }),
    p(0x0c, 'output', 'Output', 'Output Assign', outs, { help: 'MAIN: no multi effects. M-FX: with multi effects. DIR: the DIRECT outputs, no effects (Menu4-2)' }),
    p(0x0d, 'mfxSend', 'Output', 'Multi-FX Send', amount), p(0x0e, 'choSend', 'Output', 'Chorus Send', amount), p(0x0f, 'revSend', 'Output', 'Reverb Send', amount),
    p(0x5b, 'bendUp', 'Pitch bend', 'Bend Range Up', { min: 0, max: 12 }, { help: 'Semitones' }), p(0x5c, 'bendDown', 'Pitch bend', 'Bend Range Down', { min: 0, max: 48, format: (v) => String(v ? -v : 0) }, { help: 'Semitones' }),
    ...BEND.map((n, k) => p(0x52 + k, `bend${k}`, 'Pitch bend', n, depth)),
    ...SOURCES.flatMap(([key, group, from]) => DEPTHS.map((n, k) => n && p(from + k, `${key}${k}`, group, n, depth)).filter(Boolean)),
    p(0x50, 'hold1', 'Hold pedals', 'Hold 1', list(HOLD), { help: 'What controller 64 does (Menu3-1-8)' }), p(0x51, 'hold2', 'Hold pedals', 'Hold 2', list(HOLD), { help: 'What controller 69 does' }),
  ];
}
const cc = { options: CONTROLLERS.map((n, i) => [i, ccLabel(n)]) };
const outputMode = list(['OFF', 'INT', 'MIDI', 'INT&MIDI']);
const perfParams = [
  common(0x4c, 'tempo', 'common', 'Tempo and tuning', 'Master Tempo', { nibbles: 4, min: 2000, max: 25000, format: (v) => `${(v / 100).toFixed(2)} BPM` }, { help: 'Used while Clock Source is INT' }),
  common(0x50, 'clock', 'common', 'Tempo and tuning', 'Clock Source', list(['INT', 'MIDI']), { help: 'MIDI: follows MIDI clock' }),
  common(0x55, 'coarse', 'common', 'Tempo and tuning', 'Master Coarse Tune', centre(24, 12), { help: 'Semitones, for the parts with Pitch Sync ON (Menu5-2)' }),
  common(0x56, 'fine', 'common', 'Tempo and tuning', 'Master Fine Tune', centre(100, 50), { help: 'Cents, for the parts with Pitch Sync ON' }),
  common(0x57, 'knobs', 'common', 'Knobs', 'Knob Control', list(['MULTI PART', 'CURRENT PART']), { help: 'The parts that the knobs act on (Menu3-4)' }),
  ...[['C1', 0x58], ['C2', 0x5a], ['C3', 0x5c]].flatMap(([n, a]) => [
    common(a, `${n}cc`, 'common', 'Knobs', `${n} Assign`, cc, { help: 'The controller of this knob (Menu3-2)' }),
    common(a + 1, `${n}out`, 'common', 'Knobs', `${n} Output Mode`, outputMode, { help: 'INT: to the VariOS. MIDI: to MIDI OUT (Menu3-3)' })]),
  common(0x5e, 'VCcc', 'common', 'Knobs', 'VC Assign', cc, { help: 'The controller received as VC. VC has no knob' }),
  ...effectParams('mfx'),
  common(0x21, 'mfxOut', 'fx', 'Effect output', 'MFX Output Assign', list(['MAIN', 'DIR']), { help: 'Menu4-6' }), common(0x22, 'mfxLevel', 'fx', 'Effect output', 'MFX Master Level', amount),
  common(0x23, 'mfxCho', 'fx', 'Effect output', 'MFX to Chorus', amount), common(0x24, 'mfxRev', 'fx', 'Effect output', 'MFX to Reverb', amount),
  common(0x30, 'choLevel', 'fx', 'Effect output', 'Chorus Master Level', amount), common(0x31, 'choRev', 'fx', 'Effect output', 'Chorus to Reverb', amount), common(0x4b, 'revLevel', 'fx', 'Effect output', 'Reverb Master Level', amount),
  ...effectParams('chorus'), ...effectParams('reverb'),
  ...range(PARTS, partParams).flat(),
];
const setText = (d, at, n, text) => { const s = String(text).replace(/[^ -~]/g, ' ').slice(0, n).padEnd(n); for (let i = 0; i < n; i++) d[at + i] = s.charCodeAt(i); };
const COMMON_INIT = { 0x22: 127, 0x30: 127, 0x4b: 127, 0x4c: 2, 0x4d: 14, 0x4e: 14, 0x4f: 0, 0x55: 12, 0x56: 50, 0x58: 12, 0x59: 3, 0x5a: 13, 0x5b: 3, 0x5c: 14, 0x5d: 3, 0x5e: 15, 0x5f: 3, 0x60: 16, 0x61: 7 };
function initPerf() {
  const d = new Uint8Array(PERF);
  d[0] = 255; setType('mfx', d, 1); d[0x25] = 255; setType('chorus', d, 0); d[0x32] = 255; setType('reverb', d, 0);
  for (const [k, v] of Object.entries(COMMON_INIT)) d[k] = v;
  setText(d, 0x68, 16, 'INIT PERFORMANCE');
  for (let i = 0; i < PARTS; i++) {
    const b = partAt(i);
    d.set([0, i, 1, i, 100, 64, 12, 50, 3, 1, 0, 127, 0, 127, 0, 0, 1, 1, 1, 1], b);
    d.fill(64, b + 0x14, b + 0x5b); d[b + 0x50] = 1; d[b + 0x51] = 1; d[b + 0x5b] = 2; d[b + 0x5c] = 2; d[b + 0x5d] = 127;
    d[b + 0x16] = 127; d[b + 0x1f] = 127; d[b + 0x28] = 127; d[b + 0x43] = 127; // C1 pitch, C2 time, C3 formant, modulation LFO pitch
    setText(d, b + 0x62, 12, EMPTY);
  }
  return d;
}
const perfName = (d) => readText(d, 0x68, 16);

/** The data as runs of the addresses that can be written: [[offset in the data, count]], the names not. */
function runsOf(params, from, to) {
  const has = new Uint8Array(to);
  for (const p of params) if (!p.readOnly) has.fill(1, p.offset, p.offset + lenOf(p));
  const out = [];
  for (let i = from; i < to; i++) if (has[i]) { const j = i; while (i < to && has[i]) i++; out.push([j, i - j]); }
  return out;
}
const COMMON_RUNS = runsOf(perfParams, 0, COMMON), PART_RUNS = runsOf(perfParams, COMMON, COMMON + PART).map(([o, n]) => [o - COMMON, n]);
/** The DT1s of a whole performance. names: with the names too, which the unit does not take (for files). */
function writePerf(d, dev, names = false) {
  const out = [dt1(MODEL, dev, [0x10, 0, 0, 0x62], range(PARTS, () => 0))];
  for (const [o, n] of COMMON_RUNS) out.push(dt1(MODEL, dev, [0x10, 0, 0, o], Array.from(d.slice(o, o + n))));
  if (names) out.push(dt1(MODEL, dev, [0x10, 0, 0, 0x68], Array.from(d.slice(0x68, 0x78))));
  for (let i = 0; i < PARTS; i++) {
    const b = partAt(i);
    out.push(dt1(MODEL, dev, [0x11, 0, i << 4, 0x0a], [0, 127]));
    for (const [o, n] of PART_RUNS) out.push(dt1(MODEL, dev, [0x11, 0, i << 4, o], Array.from(d.slice(b + o, b + o + n))));
    if (names) out.push(dt1(MODEL, dev, [0x11, 0, i << 4, 0x62], Array.from(d.slice(b + 0x62, b + 0x6e))));
  }
  return out;
}

// ------------------------------------------------------------------ samples: number, settings (20 nn), wave (30 nn)
const smp = (at, key, group, label, ui, more = {}) => ({ key, section: 'sample', group, label, offset: S + at, at, ...ui, ...more, ...(more.readOnly ? { generator: false } : {}) });
const wav = (at, key, label, ui, more = {}) => ({ ...smp(0, key, 'Wave', label, ui, more), section: 'wave', offset: W + at, at });
const big = (at, n) => ({ ...wide(W + at, n), min: 0, max: 128 ** n - 1, input: 'number', readOnly: true });
const KEYS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const sampleParams = [
  { key: 'number', section: 'sample', group: 'Playback', label: 'Sample', offset: 0, control: 'list', ...programList({ object: 'sample', count: SAMPLES, label: sampleNo }), readOnly: true, generator: false, help: 'Choose another one with Edit in the list of samples' },
  smp(0x25, 'keyAssign', 'Playback', 'Key Assign', list(['POLY', 'SOLO']), { help: 'Menu1-1' }), smp(0x26, 'playback', 'Playback', 'Playback Mode', list(['RETRIGGER', 'TIME SYNC', 'STEP']), { help: 'RETRIGGER: each key starts the sample again. TIME SYNC: a legato key joins at the point where the first one plays. STEP: each key plays to the next event (Menu1-2)' }),
  smp(0x27, 'trigger', 'Playback', 'Trigger Mode', list(['GATE', 'TRIGGER', 'DRUM']), { help: 'GATE: plays while the key is held. TRIGGER: a key starts it, the next one stops it. DRUM: plays to its end (Menu1-3)' }),
  smp(0x24, 'loop', 'Playback', 'Loop', onOff, { help: 'Not used with DRUM (Menu1-4)' }),
  smp(0x29, 'robot', 'Playback', 'Melody Cancel', { min: 0, max: 127, format: (v) => (v === 0 ? 'OFF' : v === 127 ? 'Robot' : String(v)) }, { help: 'Takes the melody out, so that the keys give the pitch. For samples with Encode Type SOLO. Before OS 1.07: OFF or ON only, called Robot Voice (Menu1-5)' }),
  smp(0x00, 'gain', 'Level', 'Wave Gain', { min: 0, max: 18, format: (v) => `${plus(v)} dB` }, { help: 'Menu1-6' }), smp(0x18, 'levelLfo', 'Level', 'LFO Depth', depth),
  smp(0x19, 'velocity', 'Level', 'Velocity', { min: 0, max: 127, format: (v) => (v ? String(v) : 'REAL') }, { help: 'REAL: as played. A number: always this velocity' }), smp(0x1a, 'curve', 'Level', 'Velocity Curve', list(range(7, (i) => `TYPE${i + 1}`))),
  smp(0x1b, 'fadeIn', 'Level', 'Fade In', seconds(FADE_IN), { help: 'Menu1-7' }), smp(0x1c, 'fadeOut', 'Level', 'Fade Out', seconds(FADE_OUT)),
  smp(0x01, 'lfoWave', 'LFO', 'Waveform', list(LFO)), smp(0x03, 'lfoRate', 'LFO', 'Rate', amount), smp(0x04, 'lfoOffset', 'LFO', 'Offset', list(['-100', '-50', '0', '+50', '+100']), { help: 'Percent' }),
  smp(0x05, 'lfoDelay', 'LFO', 'Delay Time', amount), smp(0x06, 'lfoFade', 'LFO', 'Fade Time', amount), smp(0x07, 'lfoFadeMode', 'LFO', 'Fade Mode', list(['ON-IN', 'ON-OUT', 'OFF-IN', 'OFF-OUT'])),
  smp(0x02, 'lfoTrig', 'LFO', 'Key Trigger', onOff), smp(0x08, 'lfoSync', 'LFO', 'External Sync', { options: [[0, 'OFF'], [1, 'CLK']], control: 'switch' }),
  smp(0x09, 'pitchOn', 'Pitch', 'Pitch Control', onOff, { help: 'OFF: controllers do not change the pitch' }), smp(0x0a, 'pitchKey', 'Pitch', 'Key Follow', listed(KEYFOLLOW)), smp(0x0b, 'pitchLfo', 'Pitch', 'LFO Depth', depth), smp(0x0c, 'pitchRandom', 'Pitch', 'Random Depth', listed(RANDOM_PITCH), { help: 'Cents' }),
  smp(0x0d, 'timeOn', 'Time', 'Time Control', onOff, { help: 'OFF: controllers do not change the speed' }), smp(0x0e, 'timeKey', 'Time', 'Key Follow', listed(KEYFOLLOW)), smp(0x0f, 'human', 'Time', 'Human Feel', { min: 0, max: 18 }),
  smp(0x10, 'formantOn', 'Formant', 'Formant Control', onOff, { help: 'For samples with Encode Type SOLO' }), smp(0x11, 'formantKey', 'Formant', 'Key Follow', listed(KEYFOLLOW)), smp(0x12, 'formantLfo', 'Formant', 'LFO Depth', depth),
  smp(0x13, 'panMode', 'Pan', 'Pan Control', list(['OFF', 'CONTINUOUS', 'KEY-ON'])), smp(0x14, 'panKey', 'Pan', 'Key Follow', listed(PAN_KEYFOLLOW)), smp(0x15, 'panRandom', 'Pan', 'Random Depth', { min: 0, max: 63 }), smp(0x16, 'panAlt', 'Pan', 'Alternate Pan', pan), smp(0x17, 'panLfo', 'Pan', 'LFO Depth', pan),
  smp(0x1d, 'porta', 'Portamento', 'Portamento', onOff), smp(0x1e, 'portaMode', 'Portamento', 'Mode', list(['NORMAL', 'LEGATO'])), smp(0x1f, 'portaType', 'Portamento', 'Type', list(['RATE', 'TIME'])), smp(0x20, 'portaStart', 'Portamento', 'Start', list(['PITCH', 'NOTE'])),
  smp(0x21, 'portaTime', 'Portamento', 'Time', amount), smp(0x22, 'portaFormant', 'Portamento', 'Formant', onOff), smp(0x23, 'portaSpeed', 'Portamento', 'Speed', onOff, { help: 'Portamento Time Sw' }),
  wav(0x00, 'tempo', 'Original Tempo', { ...wide(W, 4), min: 200000, max: 2500000, input: 'number', format: (v) => `${(v / 10000).toFixed(4)} BPM`, parse: (t) => { const v = parseFloat(t); return Number.isFinite(v) ? Math.round(v * 10000) : null; } }, { help: 'The tempo of the sample itself. Tempo Sync works from it' }),
  wav(0x05, 'beats', 'Original Numerator', { options: range(16, (i) => [i + 1, String(i + 1)]) }), wav(0x04, 'beatType', 'Original Denominator', list(['2', '4', '8', '16'])),
  wav(0x06, 'root', 'Original Pitch', { min: 0, max: 127, format: noteName }, { help: 'The key that plays the sample at its own pitch' }), wav(0x07, 'rootFine', 'Original Fine Tune', centre(100, 50), { help: 'Cents' }),
  wav(0x08, 'stereo', 'Sample Type', list(['MONO', 'STEREO']), { readOnly: true }), wav(0x09, 'encode', 'Encode Type', list(['NO ENCODE', 'SOLO', 'BACKING', 'ENSEMBLE']), { readOnly: true }),
  wav(0x14, 'length', 'Number of Samples', big(0x14, 4), { readOnly: true }), wav(0x12, 'events', 'Number of Events', big(0x12, 2), { readOnly: true }), wav(0x0a, 'loopStart', 'Loop Start', big(0x0a, 4), { readOnly: true }), wav(0x0e, 'loopEnd', 'Loop End', big(0x0e, 4), { readOnly: true }),
  wav(0x18, 'key', 'Original Key', { options: range(24, (i) => [i < 12 ? i : i + 4, `${KEYS[i % 12]} ${i < 12 ? 'major' : 'minor'}`]) }, { readOnly: true }), wav(0x19, 'tuning', 'Original Tune', { nibbles: 4, min: 4274, max: 4526, format: (v) => `${(v / 10).toFixed(1)} Hz` }, { readOnly: true }),
];
const WRITABLE = sampleParams.filter((p) => !p.readOnly);
const SMP_INIT = [0, 0, 0, 92, 2, 0, 0, 0, 0, 1, 12, 64, 0, 1, 5, 0, 1, 5, 64, 1, 7, 0, 64, 64, 64]; // the OS's own defaults
function initSound(n = 0) {
  const d = new Uint8Array(SOUND);
  d[0] = n; d.set(SMP_INIT, S); d[S + 0x2b] = 64; setText(d, S + 0x2c, 12, EMPTY);
  put7(d, W, 4, 1200000); d.set([1, 4, 60, 50], W + 4); d.set([1, 1, 3, 0], W + 0x19);
  return d;
}
export const soundName = (d) => readText(d, S + 0x2c, 12);
const addrOf = (n, p) => [p.offset >= W ? 0x30 : 0x20, n, 0, p.at];
/** The parameters that differ, as DT1s: whole parameters at addresses that the document gives. */
export function changes(n, from, to, dev) {
  const params = WRITABLE.filter((p) => readParam(from, p) !== readParam(to, p));
  return { params, messages: params.map((p) => dt1(MODEL, dev, addrOf(n, p), Array.from(to.slice(p.offset, p.offset + lenOf(p))))) };
}

// ------------------------------------------------------------------ the messages
/** Where a DT1 of this program belongs: { kind, n (part, sample), at, data }. */
function where(raw) {
  const p = parseDt1(raw, MODEL);
  if (!p?.ok) return null;
  const [a, b, c, e] = p.addr, data = p.data, end = e + data.length;
  if (a === 0 && !b && !c && end <= 128) return { kind: 'system', at: e, data };
  if (a === 0x10 && !b && !c && e < COMMON) return { kind: 'common', at: e, data };
  if (a === 0x11 && !b && !(c & 15) && c >> 4 < PARTS && e < PART) return { kind: 'part', n: c >> 4, at: e, data };
  if (a === 0x20 && !c && e < SAMPLE) return { kind: 'sample', n: b, at: e, data };
  if (a === 0x30 && !c && e < WAVE) return { kind: 'wave', n: b, at: e, data };
  return null;
}
const put = (d, at, size, bytes) => { d.set(bytes.subarray(0, size), at); return d; };
const perfPut = (d, w) => (w.kind === 'common' ? put(d, w.at, COMMON - w.at, w.data) : put(d, partAt(w.n) + w.at, PART - w.at, w.data));
const soundPut = (d, w) => (w.kind === 'sample' ? put(d, S + w.at, SAMPLE - w.at, w.data) : put(d, W + w.at, WAVE - w.at, w.data));
const isPerf = (w) => w?.kind === 'common' || w?.kind === 'part', isSound = (w) => w?.kind === 'sample' || w?.kind === 'wave';
const isOurs = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === MODEL[0] && raw[4] === MODEL[1];
const block = (api, addr, n) => readBlock(api.g.client, MODEL, api.ctx.deviceId, addr, n);

async function readPerf(api) {
  const d = initPerf(), busy = (i) => api.g.setBusy?.(1, `Reading the performance ${i + 1}/${PARTS + 1}`);
  busy(0); d.set(await block(api, [0x10, 0, 0, 0], COMMON), 0);
  for (let i = 0; i < PARTS; i++) { busy(i + 1); d.set(await block(api, [0x11, 0, i << 4, 0], PART), partAt(i)); }
  return d;
}
async function readSound(api, n) {
  const d = new Uint8Array(SOUND);
  d[0] = n; d.set(await block(api, [0x20, n, 0, 0], SAMPLE), S); d.set(await block(api, [0x30, n, 0, 0], WAVE), W);
  return d;
}

// ------------------------------------------------------------------ sending the settings of a sample
/** The settings a sample had before the last send from here: per device page. */
const backups = new WeakMap();
const backupsOf = (g) => { if (!backups.has(g)) backups.set(g, new Map()); return backups.get(g); };
/** Does this program run in the unit? By its identity reply, asked now: the VariOS-8 and the VariOS 303 give another. */
async function isBase(api) {
  const raw = await api.g.client.identity(0x7f, 1500).catch((err) => { if (err?.cancelled) throw err; return null; });
  return !!raw && IDENTITY.every((x, i) => raw[5 + i] === x);
}
const labels = (params) => { const l = params.map((p) => (p.section === 'wave' ? p.label : `${p.group}: ${p.label}`)); return l.length > 8 ? `${l.slice(0, 8).join(', ')} and ${l.length - 8} more` : l.join(', '); };
async function writeSound(api, n, want, ask) {
  try {
    api.g.setBusy?.(1, `Checking sample ${sampleNo(n)}`);
    if (!(await isBase(api))) { api.toast('Not sent: the unit did not say that it is a VariOS with its own program. The VariOS-8 and the VariOS 303 do not take these settings.', 'warn', 9000); return false; }
    const before = await readSound(api, n), c = changes(n, before, want, api.ctx.deviceId);
    api.g.setBusy?.(0);
    if (!c.params.length) { api.toast(`Sample ${sampleNo(n)} has these settings already.`, 'info'); return false; }
    if (!(await api.confirm(ask.title, `${ask.text} Sample ${sampleNo(n)}, "${soundName(before)}": ${labels(c.params)}. A copy of its settings is kept for Put back.`, ask.title))) return false;
    api.g.setBusy?.(1, `Sending sample ${sampleNo(n)}`);
    for (const m of c.messages) await api.g.client.send(Uint8Array.from(m));
    const after = await readSound(api, n), wrong = changes(n, after, want, api.ctx.deviceId).params;
    backupsOf(api.g).set(n, before);
    if (api.data[0] === n) api.setData(after);
    if (wrong.length) api.toast(`The VariOS did not take: ${labels(wrong)}. The page shows what it has now.`, 'warn', 9000);
    else api.toast(`Sent and checked: sample ${sampleNo(n)}.`, 'good');
    return !wrong.length;
  } finally { api.g.setBusy?.(0); }
}
const sendSound = (api) => writeSound(api, api.data[0], Uint8Array.from(api.data), { title: 'Send to sample', text: 'Changes the settings of a sample in the VariOS.' });
async function putBack(api) {
  const n = api.data[0], b = backupsOf(api.g).get(n);
  if (!b) { api.toast(`No copy of sample ${sampleNo(n)}: nothing was sent to it from here.`, 'info'); return; }
  if (await writeSound(api, n, b, { title: 'Put back', text: 'Gives the sample the settings it had before the last send.' })) backupsOf(api.g).delete(n);
}

// ------------------------------------------------------------------ Head Library
const LFO_IDS = featureIds('lfo-wave', list(LFO).options, 'roland-vsynth-xt'), LFO_FEATS = optionFeatures('lfo-wave', list(LFO).options, 'roland-vsynth-xt');
const S_ = new Map(sampleParams.map((p) => [p.key, p])), P_ = new Map(perfParams.map((p) => [p.key, p]));
const bi = (v) => (v - 64) / (v < 64 ? 64 : 63), fromBi = (x) => clamp(64 + (x ?? 0) * (x < 0 ? 64 : 63), 0, 127), u7 = (x) => clamp((x ?? 0) * 127, 0, 127);
function soundToCommon(d) {
  const g = (k) => readParam(d, S_.get(k));
  return {
    model: COMMON_MODEL, kind: 'patch', name: soundName(d),
    voice: { mode: g('keyAssign') ? 'mono' : 'poly', portamento: { on: !!g('porta'), time: unit(g('portaTime')) } },
    osc: [{ wave: `sample:${ID}`, coarse: 0, fine: 50 - g('rootFine') }], mix: { balance: -1 },
    pitch: { lfo1: bi(g('pitchLfo')) },
    amp: { level: 1, lfo1: bi(g('levelLfo')), env: { attack: unit(g('fadeIn')), decay: 0, sustain: 1, release: unit(g('fadeOut')) } },
    lfo: [{ wave: LFO_IDS[g('lfoWave')], rate: unit(g('lfoRate')), fade: unit(g('lfoFade')) }],
    extra: { family: `${FAMILY}-sample`, model: ID, sample: toBase64(d), match: hashBytes(d.subarray(S, S + 0x2a)) },
  };
}
function soundFromCommon(c, base) {
  const d = Uint8Array.from(base?.length === SOUND ? base : initSound()), r = emptyReport(), choices = [];
  const set = (k, v, what) => { if (v === undefined || Number.isNaN(v)) return; writeParam(d, S_.get(k), v); if (what) r.mapped.push(what); };
  if (c.extra?.family === `${FAMILY}-sample` && c.extra.sample) {
    const o = fromBase64(c.extra.sample); // the settings of the sound; the wave stays the unit's own
    for (const p of WRITABLE) if (p.section === 'sample') writeParam(d, p, readParam(o, p));
    r.mapped.push('the settings of the sample (same family)'); return { data: d, report: r };
  }
  const v = c.voice || {}, l = c.lfo?.[0], e = c.amp?.env;
  if (v.mode) set('keyAssign', v.mode === 'poly' || v.mode === 'unison' ? 0 : 1, 'Key assign');
  if (v.portamento) { set('porta', v.portamento.on ? 1 : 0, 'Portamento'); set('portaTime', u7(v.portamento.time)); }
  if (l) { if (l.wave) set('lfoWave', placeFeatureReported(r, choices, 'LFO wave', 'lfo-wave', l.wave, LFO_FEATS, 'triangle', { param: 'lfoWave' })); if (l.rate !== undefined) set('lfoRate', u7(l.rate), 'LFO rate'); if (l.fade !== undefined) set('lfoFade', u7(l.fade), 'LFO fade'); }
  if (typeof c.pitch?.lfo1 === 'number') { set('pitchLfo', fromBi(c.pitch.lfo1), 'Pitch LFO'); if (c.pitch.lfo1) set('pitchOn', 1); }
  if (typeof c.amp?.lfo1 === 'number') set('levelLfo', fromBi(c.amp.lfo1), 'Level LFO');
  if (e) { if (e.attack !== undefined) set('fadeIn', u7(e.attack), 'Fade in'); if (e.release !== undefined) set('fadeOut', u7(e.release), 'Fade out'); if ((e.sustain ?? 1) < 1) r.dropped.push('Decay and sustain (the VariOS has a fade in and a fade out)'); }
  if (c.osc?.length) r.dropped.push('The waves: it plays the samples it holds');
  if (c.filter && (c.filter.cutoff < 1 || c.filter.resonance || c.filter.envDepth)) r.dropped.push('The filter (the VariOS has none, only the multi effects)');
  if (c.effects && Object.values(c.effects).some((x) => x?.level)) r.dropped.push('Effects (they are on the Performance page)');
  return { data: d, report: tidy(r), ...(choices.length ? { choices } : {}) };
}
function perfToCommon(d) {
  const g = (i, k) => readParam(d, P_.get(`p${i}_${k}`));
  return {
    model: COMMON_MODEL, kind: 'performance', name: perfName(d), keyMode: 'multi', tempo: readParam(d, P_.get('tempo')) / 100,
    parts: range(PARTS, (i) => ({ on: true, channel: g(i, 'channel'), program: { type: 'sample', number: g(i, 'sample'), name: readText(d, partAt(i) + 0x62, 12) }, level: unit(g(i, 'level')), pan: bi(g(i, 'pan')), transpose: g(i, 'coarse') - 12 + 12 * (g(i, 'octave') - 3), fine: g(i, 'fine') - 50, low: g(i, 'keyLow'), high: g(i, 'keyHigh') })),
    extra: { family: `${FAMILY}-performance`, model: ID, performance: toBase64(d), match: hashBytes(d) },
  };
}
function perfFromCommon(c, base) {
  const d = Uint8Array.from(base?.length === PERF ? base : initPerf()), r = emptyReport();
  if (c.extra?.family === `${FAMILY}-performance` && c.extra.performance) { d.set(fromBase64(c.extra.performance).subarray(0, PERF)); r.mapped.push('the whole performance (same family)'); return { data: d, report: r }; }
  const parts = (c.parts || []).filter(Boolean);
  parts.forEach((p, i) => {
    if (i >= PARTS) { r.dropped.push(`Part ${i + 1} (the VariOS has ${PARTS})`); return; }
    const set = (k, v, what) => { if (typeof v !== 'number' || Number.isNaN(v)) return; writeParam(d, P_.get(`p${i}_${k}`), v); if (what) r.mapped.push(`Part ${i + 1} ${what}`); };
    if (typeof p.channel === 'number') set('channel', p.channel & 15, 'channel');
    set('level', p.on === false ? 0 : p.level === undefined ? undefined : p.level * 127, 'level'); set('pan', typeof p.pan === 'number' ? fromBi(p.pan) : undefined, 'pan');
    if (typeof p.transpose === 'number') { const o = clamp(Math.trunc(p.transpose / 12), -3, 3); set('octave', 3 + o); set('coarse', clamp(12 + p.transpose - 12 * o, 0, 24), 'transpose'); }
    set('fine', typeof p.fine === 'number' ? 50 + p.fine : undefined);
    const b = partAt(i), lo = clamp(p.low ?? d[b + 0x0a], 0, 127), hi = clamp(p.high ?? d[b + 0x0b], 0, 127);
    if (lo <= hi) { d[b + 0x0a] = lo; d[b + 0x0b] = hi; r.mapped.push(`Part ${i + 1} key range`); }
  });
  if (parts.length) r.approximated.push('Samples left to choose: the parts play the samples that the VariOS holds');
  if (typeof c.tempo === 'number') { writeParam(d, P_.get('tempo'), Math.round(c.tempo * 100)); r.mapped.push('Tempo'); }
  if (c.effects && Object.values(c.effects).some((x) => x?.level)) r.dropped.push('Effects');
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ demo mode: answers as the OS does (compared in the emulator test)
const RULES = { system: systemParams, perf: perfParams, sound: sampleParams.filter((p) => p.key !== 'number') };
const DEMO = ['DEMO VOICE', 'DEMO BEAT', 'DEMO BASS', 'DEMO PAD', 'DEMO HAT'];
export function simulate() {
  const sys0 = initSystem(), perf = initPerf(), sounds = range(SAMPLES, (n) => initSound(n));
  setText(perf, 0x68, 16, 'DEMO PERFORMANCE');
  DEMO.forEach((name, i) => { const d = sounds[i]; setText(d, S + 0x2c, 12, name); d[W + 8] = i & 1; d[W + 9] = [1, 2, 1, 3, 2][i]; put7(d, W + 0x14, 4, 88200 * (i + 1)); put7(d, W + 0x0e, 4, 88200 * (i + 1) - 1); d[W + 0x13] = 4 * (i + 1); d[S + 0x26] = i % 3; });
  const names = () => { for (let i = 0; i < PARTS; i++) perf.set(sounds[perf[partAt(i) + 1]].subarray(S + 0x2c, S + 0x38), partAt(i) + 0x62); };
  for (let i = 0; i < PARTS; i++) perf[partAt(i) + 1] = i < DEMO.length ? i : 0;
  const spot = (a) => {
    const [x, n, c, e] = a;
    if (x === 0 && !n && !c && e < SYSTEM) return { d: sys0, at: e, size: SYSTEM, base: 0, params: RULES.system };
    if (x === 0x10 && !n && !c && e < COMMON) return { d: perf, at: e, size: COMMON, base: 0, params: RULES.perf };
    if (x === 0x11 && !n && !(c & 15) && c >> 4 < PARTS && e < PART) return { d: perf, at: e, size: PART, base: partAt(c >> 4), params: RULES.perf };
    if (x === 0x20 && !c && e < SAMPLE) return { d: sounds[n], at: e, size: SAMPLE, base: S, params: RULES.sound };
    if (x === 0x30 && !c && e < WAVE) return { d: sounds[n], at: e, size: WAVE, base: W, params: RULES.sound };
    return null;
  };
  return {
    perf, sounds, sys: sys0,
    handle(m) {
      if (m[0] !== 0xf0) {
        if ((m[0] & 0xf0) === 0xc0) for (let i = 0; i < PARTS; i++) if (perf[partAt(i) + 3] === (m[0] & 15)) perf[partAt(i) + 1] = m[1];
        return null;
      }
      if (m[2] !== 0x10 && m[2] !== 0x7f) return [];
      if (m[1] === 0x7e && m[3] === 0x06 && m[4] === 0x01) return [[0xf0, 0x7e, 0x10, 0x06, 0x02, ...IDENTITY, 0, 0, 1, 0, 0xf7]];
      if (!isOurs(m) || checksum(Array.from(m.slice(6, -2))) !== m[m.length - 2]) return [];
      const addr = Array.from(m.slice(6, 10)), t = spot(addr);
      if (!t) return [];
      if (m[5] === 0x11) { names(); const n = Math.min(addrToInt(Array.from(m.slice(10, 14))), t.size - t.at); return [dt1(MODEL, 0x10, addr, Array.from(t.d.slice(t.base + t.at, t.base + t.at + n)))]; }
      if (m[5] !== 0x12) return [];
      const data = m.slice(10, -2);
      for (const p of t.params.filter((q) => !q.readOnly && q.offset >= t.base + t.at && q.offset < t.base + t.size).sort((a, b) => a.offset - b.offset)) {
        const from = p.offset - t.base - t.at, n = lenOf(p);
        if (from + n > data.length) continue;
        const tmp = Uint8Array.from(t.d); tmp.set(data.subarray(from, from + n), p.offset);
        const view = p.dynamic && !/^(mfx|chorus|reverb)\d/.test(p.key) ? { ...p, ...p.dynamic(t.d, {}) } : p;
        let v = readParam(tmp, p); // each address limited by what the unit holds at that moment
        const vals = view.options ? view.options.map(([x]) => x) : [view.min, view.max];
        v = Math.max(Math.min(...vals), Math.min(Math.max(...vals), v));
        if (/Type$/.test(p.key)) t.d[p.offset] = v; else writeParam(t.d, { ...p, options: undefined, min: undefined, max: 2 ** 30 }, v);
      }
      return [];
    },
  };
}

// ------------------------------------------------------------------ the definition
const system = {
  key: 'system', page: 'System', icon: '⚙', label: 'System', size: SYSTEM, autoLoad: true, mainlib: false,
  init: initSystem, fetch: (api) => block(api, [0, 0, 0, 0], SYSTEM), params: systemParams, sections: [{ key: 'system', label: 'System' }], cols: 3,
  note: 'The VariOS keeps the tuning, transpose, octave shift and effect switches at power off when you set them on the unit. For changes sent from here this is not checked.',
  receive: (raw, data) => { const w = where(raw); return w?.kind === 'system' && w.at < SYSTEM ? put(Uint8Array.from(data), w.at, SYSTEM - w.at, w.data) : null; },
  sendAll: { memory: true, label: 'Send to VariOS', title: 'Send all system settings', build: (d, ctx) => runsOf(systemParams, 0, SYSTEM).map(([o, n]) => dt1(MODEL, ctx.deviceId, [0, 0, 0, o], Array.from(d.slice(o, o + n)))) },
  toSyx: (d, ctx) => runsOf(systemParams, 0, SYSTEM).flatMap(([o, n]) => dt1(MODEL, ctx.deviceId, [0, 0, 0, o], Array.from(d.slice(o, o + n)))),
  fromSyx: (msgs) => { let d = null; for (const m of msgs) { const w = where(m); if (w?.kind === 'system' && w.at < SYSTEM) d = put(d || initSystem(), w.at, SYSTEM - w.at, w.data); } return d; },
};
const performance_ = {
  key: 'performance', page: 'Performance', icon: '◆', label: 'Performance', size: PERF, autoLoad: true, init: initPerf, fetch: readPerf, params: perfParams, namesFrom: ['sample'],
  sections: [{ key: 'parts', label: 'Parts' }, { key: 'common', label: 'Common' }, { key: 'fx', label: 'Effects' }, ...range(PARTS, (i) => ({ key: `part${i}`, label: `Part ${i + 1}` }))], cols: 3,
  multi: {
    tab: 'parts', label: 'Parts', count: PARTS, section: (i) => `part${i}`, partLabel: (i) => `Part ${i + 1}`,
    columns: [{ label: 'Sample', params: ['Sample'], role: 'patch' }, { label: 'Channel', params: ['Receive Channel'], role: 'channel' }, { label: 'Level', params: ['Level'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Output', params: ['Output Assign'] }, { label: 'Keys', params: ['Key Range Lower', 'Key Range Upper'] }, { label: 'Voices', params: ['Voice Reserve'] }],
    note: 'A part on the Control Channel (System page) does not get its own messages.',
  },
  name: perfName,
  note: 'You hear each change at once. The VariOS holds one performance and loses it at power off: save it on the unit with Menu8-2 Save. Its name can be changed only there.',
  receive: (raw, data) => { const w = where(raw); return isPerf(w) ? perfPut(Uint8Array.from(data), w) : null; },
  toCommon: perfToCommon, fromCommon: perfFromCommon,
  sendAll: { memory: false, label: 'Send to VariOS', title: 'Send the whole performance. The VariOS keeps it until the power is off', build: (d, ctx) => writePerf(d, ctx.deviceId) },
  toSyx: (d, ctx) => writePerf(d, ctx.deviceId, true).flat(),
  fromSyx: (msgs) => { let d = null; for (const m of msgs) { const w = where(m); if (isPerf(w)) d = perfPut(d || initPerf(), w); } return d; },
};
const sample = {
  key: 'sample', page: 'Samples', icon: '∿', label: 'Sample', size: SOUND, notLive: true, init: () => initSound(), params: sampleParams, sections: [{ key: 'sample', label: 'Settings' }, { key: 'wave', label: 'Wave' }], cols: 3,
  fetch: (api) => readSound(api, api.data?.[0] ?? 0), name: soundName, namesFrom: ['sample'],
  note: 'Changes stay here until you use Send to sample. The VariOS loses its samples and these settings at power off: save them on the unit with Menu8-2 Save.',
  toCommon: soundToCommon, fromCommon: soundFromCommon,
  actions: [
    { label: 'Send to sample', title: 'Reads the sample, asks you, sends the settings that differ and checks them', needs: 'sysex', run: sendSound },
    { label: 'Put back', title: 'The settings the sample had before the last send from here', needs: 'sysex', disabled: (g) => (backupsOf(g).has((g.objectData.sample || [0])[0]) ? null : 'Nothing was sent to this sample from here'), run: putBack },
  ],
  toSyx: (d, ctx) => [dt1(MODEL, ctx.deviceId, [0x20, d[0], 0, 0], Array.from(d.slice(S, W))), dt1(MODEL, ctx.deviceId, [0x30, d[0], 0, 0], Array.from(d.slice(W)))].flat(),
  fromSyx: (msgs) => { let d = null; for (const m of msgs) { const w = where(m); if (!isSound(w) || (d && d[0] !== w.n)) continue; d = soundPut(d || initSound(w.n), w); } return d; },
  slots: {
    label: 'Samples', banks: [[0, 'Sample 001-128']], count: SAMPLES, slotLabel: (_b, i) => sampleNo(i), name: soundName, autoNames: [0],
    fetch: (api, _b, i) => readSound(api, i), fetchName: async (api, _b, i) => readText(await block(api, [0x20, i, 0, 0x2c], 12), 0, 12),
    recall: (_b, i, ctx) => [[0xc0 | (ctx.data?.performance?.[partAt(0) + 3] ?? 0), i]], writable: () => false,
    note: () => 'Edit reads the settings of a sample. Play gives the sample to the parts on the channel of part 1. The sound itself comes from a computer over USB or from a card: no MIDI message carries it.',
  },
};
/** Items of a dump: the system, the performance, one per sample. */
function libraryItems(msgs) {
  const items = [], once = new Map();
  const add = (key, label, object, m) => { let it = once.get(key); if (!it) { it = { key, label, object, name: '', msgs: [] }; once.set(key, it); items.push(it); } it.msgs.push(m); return it; };
  for (const m of msgs) {
    const w = where(m);
    if (!w) add('other', 'Other VariOS messages', null, m);
    else if (w.kind === 'system') add('system', 'System', 'system', m);
    else if (isPerf(w)) { const it = add('performance', 'Performance', 'performance', m); if (w.kind === 'common' && w.at <= 0x68 && w.at + w.data.length >= 0x78) it.name = readText(w.data, 0x68 - w.at, 16); }
    else { const it = add(`s${w.n}`, `Sample ${sampleNo(w.n)}`, 'sample', m); if (w.kind === 'sample' && w.at <= 0x2c && w.at + w.data.length >= SAMPLE) it.name = readText(w.data, 0x2c - w.at, 12); }
  }
  return items;
}
const asBytes = (m) => Uint8Array.from(m);

const askPerf = (ctx) => [rq1(MODEL, ctx.deviceId, [0x10, 0, 0, 0], COMMON), ...range(PARTS, (i) => rq1(MODEL, ctx.deviceId, [0x11, 0, i << 4, 0], PART))];
const askSound = (ctx, n) => [rq1(MODEL, ctx.deviceId, [0x20, n, 0, 0], SAMPLE), rq1(MODEL, ctx.deviceId, [0x30, n, 0, 0], WAVE)];
export default {
  unitSetup: [
    { name: 'Program', value: 'The VariOS\'s own program', required: true, need: 'this editor. The VariOS-8 and the VariOS 303 have editors of their own.', where: 'Switch the VariOS on without holding a button' },
    { name: 'Menu7-3 MIDI Mode', value: 'Internal', when: 'on the MIDI sockets', need: 'editing through the MIDI sockets while a USB cable is connected.', where: '[MENU], turn [VALUE] to Menu7 System, press [VALUE], turn it to Menu7-3, press [VALUE]', more: 'In PC mode with USB connected, the MIDI sockets belong to the computer. Over USB, use the port "Roland VariOS MIDI" in either mode.' },
  ],
  coverage: 'Edits the system, the performance with its six parts and effects, and the settings of the 128 samples: all that the MIDI Implementation of the VariOS gives. Checked against OS 1.07 in an emulator, not on hardware. The sound of the samples does not travel over MIDI.',
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
  minGap: 20,
  gapAfter: (b) => (isOurs(b) && b[5] === 0x11 ? Math.ceil((addrToInt(Array.from(b.slice(10, 14))) + 12) * REPLY_MS) + 5 : 0),
  simulate,
  describeIdentity: (raw) => (raw?.[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && IDENTITY.every((x, i) => raw[5 + i] === x) ? 'VariOS (its own program), or a VP-9000: both give the same answer' : null),
  speedTest: { target: { object: 'performance', label: 'Performance (common)', read: (api) => block(api, [0x10, 0, 0, 0], 0x51), write: (data, ctx) => [dt1(MODEL, ctx.deviceId, [0x10, 0, 0, 0], Array.from(data))] } },
  describe: (raw) => {
    if (!isOurs(raw)) return null;
    const w = where(raw), hex = Array.from(raw.slice(6, 10), (x) => x.toString(16).padStart(2, '0')).join(' ');
    if (raw[5] === 0x11) return `VariOS RQ1 ${hex} size ${addrToInt(Array.from(raw.slice(10, 14)))}`;
    if (raw[5] !== 0x12) return null;
    return `VariOS DT1 ${hex} ${!w ? '' : w.kind === 'part' ? `part ${w.n + 1}` : isSound(w) ? `${w.kind} ${sampleNo(w.n)}` : w.kind === 'common' ? 'performance' : 'system'} (${raw.length - 12} bytes)`;
  },
  recognise: (raw) => !!where(raw), isOwn: (raw) => isOurs(raw), isRequest: (raw) => isOurs(raw) && raw[5] === 0x11,
  libraryItems,
  // a dump sent back leaves the samples out: their settings go one at a time, with a copy and a question
  skipOnSend: (b) => (isSound(where(b)) ? 'settings of samples: open them on the Samples page and send them from there' : null),
  fullDump: [
    { label: 'System', bytes: (ctx) => rq1(MODEL, ctx.deviceId, [0, 0, 0, 0], SYSTEM), expect: 1 }, { label: 'Performance', bytes: askPerf, expect: PARTS + 1 },
    ...range(SAMPLES, (n) => ({ label: `Sample ${sampleNo(n)}`, group: 'Samples', entry: 'Samples', slot: n, expect: 2, accept: (raw) => { const w = where(raw); return isSound(w) && w.n === n; }, bytes: (ctx) => askSound(ctx, n) })),
  ],
  // the performance in the order that the unit needs (see writePerf), the system without the addresses that are never sent
  afterFullDump: ({ results, ctx }) => {
    for (const r of results) {
      const o = r.label === 'Performance' ? performance_ : r.label === 'System' ? system : null, d = o && r.count ? o.fromSyx(r.messages.map(asBytes)) : null;
      if (!d) continue;
      r.messages = (o === system ? system.sendAll.build(d, ctx) : writePerf(d, ctx.deviceId, true)).map(asBytes); r.count = r.messages.length;
    }
  },
  requests: [{ label: 'System', bytes: (ctx) => rq1(MODEL, ctx.deviceId, [0, 0, 0, 0], SYSTEM) }, { label: 'Performance', bytes: askPerf }, { label: 'Sample names', bytes: (ctx) => range(SAMPLES, (n) => rq1(MODEL, ctx.deviceId, [0x20, n, 0, 0x2c], 12)) }],
  objects: [performance_, sample, system],
  _test: { where, writePerf, initPerf, initSound, initSystem, partAt, EFFECTS, WRITABLE, COMMON, PART, SAMPLE, WAVE, SYSTEM, S, W },
};
