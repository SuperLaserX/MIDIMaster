// Akai S3000 family (1992 on): the CD3000, S2800, S3000 and S3200 with OS 2.00. Their protocol is the S1000's
// (akai-s1000-common.js, whose family() makes these editors too) with records of 192 bytes, and one set of messages more,
// for parts of records. Read from the CD3000's and the S3000's own code and checked by running it (tools/akai/s3000_machine.mjs,
// check_s1000.mjs); docs/devices/akai-s3000.md.
//
//   F0 47 cc op 48 [item: low 7 bits, high 7] ss [offset: low 7, high 7] [count: low 7, high 7] {each byte: low, high nibble} F7
//     27 / 29 / 2D ask, without data -> 28 / 2A / 2E, which are also what the unit takes     answered by 16 like all else
//     28 a program's own bytes    2A its keygroup ss    2E effects: ss 1 the effect of each program number, ss 2 effect `item` (64 bytes)
//   Not used: 2C samples, 30 cue list, 32 take list, 34 (reaches past the settings into its memory), 36 and 38 disk
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, paramIO, clamp, tidy, adsr } from './translate-helpers.js';
import { ask, sleep } from './akai-sampler-common.js';
import { family, SETUP, CHARS, S8, s16, w16, put16, nameAt, putName, clean, plus, OFFON, NOTES, keys, channels, panText, tuneOf, tuneWord, isUnit } from './akai-s1000-common.js';
import { demoScreen, keyMsg, dialMsg, screenPageOf } from './akai-s1100-screen.js';
import { EFFECT_NAMES, REVERB_NAMES } from './akai-s3000-effects.js';

const REC = 192, FAMILY = 'akai-s3000', FX = 64, FX_COUNT = 50, NUMBERS = 128;

// ------------------------------------------------------------------ parts of records
const b7 = (n) => [n & 127, n >> 7];
const partHead = (op, item, sel, at, n, ch) => [0xf0, 0x47, ch, op, 0x48, ...b7(item), sel, ...b7(at), ...b7(n)];
export const askPart = (op, item, sel, at, n, ch = 0) => Uint8Array.from([...partHead(op, item, sel, at, n, ch), 0xf7]);
export const partMsg = (op, item, sel, at, d, ch = 0) => Uint8Array.from([...partHead(op, item, sel, at, d.length, ch), ...[...d].flatMap((v) => [v & 15, v >> 4]), 0xf7]);
/** What a message with part of a record says, or null. */
export function partOf(b, op) {
  if (!isUnit(b) || b[3] !== op || b.length < 13) return null; const u = (o) => b[o] | (b[o + 1] << 7), p = b.subarray(12, -1); if (p.length !== 2 * u(10) || p.some((v) => v > 15)) return null;
  return { item: u(5), sel: b[7], at: u(8), data: Uint8Array.from({ length: u(10) }, (_, i) => p[2 * i] | (p[2 * i + 1] << 4)) };
}

// ------------------------------------------------------------------ a program and its keygroups
export const SOURCES = ['No source', 'Mod wheel', 'Bend', 'Pressure', 'External', 'Velocity', 'Key', 'LFO 1', 'LFO 2', 'Envelope 1', 'Envelope 2', '!Mod wheel', '!Bend', '!External', 'Envelope 3'];
const WAVES = ['Triangle', 'Sawtooth', 'Square', 'Random'].map((t, i) => [i, t]);
/** The models one OS serves: outputs = individual outputs; board = the second filter board of the S3200, with its tone control, envelope 3 and reverbs.
 *  xl = the later family (akai-s3000xl-common.js): programs go to the effects by a bus, not by the individual output; option: the board is an extra there. */
export const UNITS = { s3000xl: { outputs: 8, xl: true, board: true, option: true }, s3200xl: { outputs: 8, xl: true, board: true, effects: true }, cd3000xl: { outputs: 8, xl: true, board: true, option: true }, s2000: { outputs: 8, xl: true, board: true, option: true, small: true }, cd3000: { outputs: 8 }, cd3000i: { outputs: 8, follow: 12 }, s3000: { outputs: 8 }, s2800: { outputs: 2 }, s3200: { outputs: 8, board: true } };
/** Where the individual output can lead; past the last one the unit shows the last. */
const outputs = (u) => [...Array.from({ length: u.outputs }, (_, i) => [i, String(i + 1)]), ...(u.xl ? [] : [[u.outputs, 'Effects']]), ...(u.board && !u.xl ? [[9, 'Reverb'], [10, 'Effects and reverb']] : [])];
const SOURCE_HELP = 'External: the controller chosen on its MIDI page. With "!": as it stands when the note starts';
const BUS = ['Effects 1', 'Effects 2', 'Reverb 3', 'Reverb 4'];
const headTable = (u) => ({ P, amount, both, tune, once, b }) => {
  const OUT = outputs(u), LAST = OUT.at(-1)[0], FROM = SOURCES.slice(0, u.board ? 15 : 14);
  const source = (group, key, label, at) => P(group, key, label, at, { options: FROM.map((t, i) => [i, t]), control: 'list', help: SOURCE_HELP, get: (d) => Math.min(d[b + at], FROM.length - 1), ...once });
  const step = (group, key, label, at, lo, hi, unit, help) => P(group, key, label, at, { min: lo, max: hi, signed: lo < 0, format: (v) => `${lo < 0 ? plus(v) : v} ${unit}`, help, ...once });
  return [
    P('MIDI response', 'number', 'Program number', 15, { options: Array.from({ length: NUMBERS }, (_, i) => [i, String(i + 1)]), control: 'list', help: 'The program change that chooses it. Programs that share a number play together', ...once }),
    P('MIDI response', 'channel', 'MIDI channel', 16, { options: [...channels, [255, 'Omni']], control: 'list', ...once }),
    P('MIDI response', 'low', 'Low key', 19, { options: keys(), control: 'list', ...once }), P('MIDI response', 'high', 'High key', 20, { options: keys(), control: 'list', ...once }), step('MIDI response', 'shift', 'Transpose', 75, -50, 50, 'st'),
    P('MIDI response', 'poly', 'Polyphony', 17, { min: 0, max: 31, format: (v) => String(v + 1), parse: (t) => Math.round(Number(t)) - 1, ...once }), P('MIDI response', 'priority', 'Priority', 18, { options: [[0, 'Low'], [1, 'Normal'], [2, 'High'], [3, 'Hold']], help: 'Which programs give up voices first', ...once }),
    P('MIDI response', 'reassign', 'Reassignment', 61, { options: [[0, 'Oldest'], [1, 'Quietest']], help: 'The note that gives up its voice', ...once }), P('MIDI response', 'legato', 'Mono legato', 72, { options: OFFON, ...once }),
    amount('Output', 'loudness', 'Loudness', 25), amount('Output', 'level', 'Stereo level', 23, 'Level at the left and right outputs', once), both('Output', 'pan', 'Stereo pan', 24, undefined, { format: panText }),
    P('Output', 'mono', 'Individual output', 22, { options: [[255, 'Off'], ...OUT], control: 'list', help: u.xl ? 'The output it also plays through' : 'The output it also plays through, or the effects', get: (d) => (d[b + 22] > 126 ? 255 : Math.min(d[b + 22], LAST)), ...once }), amount('Output', 'send', 'Individual level', 70, u.xl ? 'Level at that output' : 'Level at that output, or to the effects', once),
    ...(u.xl ? [P('Effects', 'fxBus', 'Send to', 113, { options: ['Off', ...BUS].map((t, i) => [i, t]), help: 'Which effects are on the four: Effect choice', get: (d) => Math.min(d[b + 113], 4), ...once }), amount('Effects', 'fxSend', 'Level', 114, undefined, once)] : []),
    both('Loudness modulation', 'velLoud', 'Velocity', 26), source('Loudness modulation', 'loudSrc1', 'Source 1', 79), both('Loudness modulation', 'loudMod1', 'Amount 1', 92), source('Loudness modulation', 'loudSrc2', 'Source 2', 80), both('Loudness modulation', 'loudMod2', 'Amount 2', 93),
    ...[1, 2, 3].flatMap((n) => [source('Pan modulation', `panSrc${n}`, `Source ${n}`, 75 + n), both('Pan modulation', `panMod${n}`, `Amount ${n}`, 88 + n)]),
    P('Pitch', 'trans', 'Tune', 65, { min: -50, max: 50, format: (v) => `${plus(v)} st`, bytes: 2, ...tune(0) }), P('Pitch', 'fine', 'Fine', 65, { min: -50, max: 49, format: (v) => `${plus(v)} ct`, bytes: 2, ...tune(1) }),
    step('Pitch', 'bend', 'Bend up', 39, 0, 24, 'st'), step('Pitch', 'bendDown', 'Bend down', 73, 0, 24, 'st'), P('Pitch', 'bendMode', 'Bend mode', 74, { options: [[0, 'Normal'], [1, 'Held']], help: 'Held: only notes whose keys are down bend', ...once }), step('Pitch', 'pressPitch', 'Pressure', 40, -12, 12, 'st'),
    P('Portamento', 'porta', 'Portamento', 112, { options: OFFON, help: u.xl ? undefined : 'Needs OS 1.50 or later', ...once }), amount('Portamento', 'portaRate', 'Rate', 110, undefined, once), P('Portamento', 'portaType', 'Type', 111, { options: [[0, 'Rate'], [1, 'Time']], ...once }),
    P('LFO 1', 'lfoWave', 'Waveform', 97, { options: WAVES }), amount('LFO 1', 'lfoRate', 'Speed', 33), amount('LFO 1', 'lfoDepth', 'Depth', 34), amount('LFO 1', 'lfoDelay', 'Delay', 35), P('LFO 1', 'desync', 'Desync', 59, { options: OFFON, help: 'Each note has an LFO of its own' }),
    amount('LFO 1', 'lfoWheel', 'Mod wheel', 36, 'Depth the modulation wheel adds'), amount('LFO 1', 'lfoPress', 'Pressure', 37, 'Depth key pressure adds'), amount('LFO 1', 'lfoVel', 'Velocity', 38, 'Depth that playing harder adds'),
    ...[['Rate', 'speed'], ['Depth', 'depth'], ['Delay', 'delay']].flatMap(([k, t], i) => [source('LFO 1', `lfoSrc${k}`, `Source > ${t}`, 81 + i), both('LFO 1', `lfoMod${k}`, `Amount > ${t}`, 94 + i)]),
    P('LFO 2', 'lfo2Wave', 'Waveform', 98, { options: WAVES, help: u.xl ? undefined : 'Random needs OS 1.50 or later' }), amount('LFO 2', 'lfo2Rate', 'Speed', 29), amount('LFO 2', 'lfo2Depth', 'Depth', 30), amount('LFO 2', 'lfo2Delay', 'Delay', 31), P('LFO 2', 'lfo2Trig', 'Retrigger', 102, { options: [[0, 'On'], [1, 'Off']], help: `On: starts anew with each note${u.xl ? '' : '. Needs OS 1.50 or later'}` }),
    source('Sources in the keygroups', 'filtSrc1', 'Filter 1', 84), source('Sources in the keygroups', 'filtSrc2', 'Filter 2', 85), source('Sources in the keygroups', 'filtSrc3', 'Filter 3', 86), ...(u.board ? [1, 2, 3].map((n) => source('Sources in the keygroups', `filt2Src${n}`, `Second filter ${n}`, 98 + n)) : []), source('Sources in the keygroups', 'pitchSrc', 'Pitch', 87), source('Sources in the keygroups', 'ampSrc', 'Loudness', 88),
    amount('Soft pedal', 'softLoud', 'Loudness reduction', 62, undefined, once), amount('Soft pedal', 'softAttack', 'Attack stretch', 63, undefined, once), amount('Soft pedal', 'softFilter', 'Filter close', 64, undefined, once),
    P('Keygroups', 'keygroups', 'Keygroups', 42, { readOnly: true, options: Array.from({ length: 256 }, (_, i) => [i, String(i)]), set: () => {}, ...once }), P('Keygroups', 'xfade', 'Keygroup crossfade', 41, { options: OFFON, help: 'Keygroups that share keys fade into one another', ...once }),
    ...NOTES.map((n, i) => P('Temperament', `temper${i}`, n, 44 + i, { min: -50, max: 50, signed: true, format: (v) => `${plus(v)} ct`, ...once })),
  ];
};
const MUTE = [[255, 'Off'], ...Array.from({ length: 32 }, (_, i) => [i, String(i + 1)])];
const keygroupTable = (u) => ({ P, amount, both, tune, env, once, zones }) => {
  const E1 = 'Envelope 1 (loudness)', E2 = 'Envelope 2', part = (key, label, at) => amount(E2, key, label, at), source = (n) => `By the source chosen for it on the Program tab (Sources in the keygroups, ${n})`;
  return [
    P('Keys', 'kLow', 'Low key', 3, { options: keys(), control: 'list', ...once }), P('Keys', 'kHigh', 'High key', 4, { options: keys(), control: 'list', ...once }),
    P('Keys', 'kTrans', 'Transpose', 5, { min: -50, max: 50, format: (v) => `${plus(v)} st`, bytes: 2, ...tune(5, 0) }), P('Keys', 'kFine', 'Fine', 5, { min: -50, max: 49, format: (v) => `${plus(v)} ct`, bytes: 2, ...tune(5, 1) }), both('Keys', 'beat', 'Beat', 130, 'Detune by a fixed beat, the same on every key'),
    P('Keys', 'mute', 'Mute group', 160, { options: MUTE, control: 'list', help: `Keygroups of one group cut each other off${u.xl ? '' : '. Needs OS 1.50 or later'}`, ...once }), P('Keys', 'zXfade', 'Velocity crossfade', 30, { options: OFFON, help: 'Samples whose velocities overlap fade into one another', ...once }),
    ...(u.xl ? [P('Effects', 'kFx', 'Send to', 161, { options: ['As program', 'Off', ...BUS].map((t, i) => [i, t]), ...once }), amount('Effects', 'kFxSend', 'Level', 162, undefined, once)] : []),
    ...zones(),
    amount('Filter', 'cutoff', 'Frequency', 7), P('Filter', 'resonance', 'Resonance', 149, { min: 0, max: 15 }), P('Filter', 'keyFilter', 'Key follow', 8, { min: -24, max: 24, signed: true, format: plus, help: '+12: an octave for each octave' }),
    both('Filter', 'filtMod1', 'Amount 1 > frequency', 151, source('Filter 1')), both('Filter', 'filtMod2', 'Amount 2 > frequency', 152, source('Filter 2')), both('Filter', 'filtMod3', 'Amount 3 > frequency', 153, source('Filter 3')),
    both('Pitch and loudness', 'lfoPitch', 'LFO 1 > pitch', 150), both('Pitch and loudness', 'pitchMod', 'Amount > pitch', 154, source('Pitch')), both('Pitch and loudness', 'ampMod', 'Amount > loudness', 155, source('Loudness')),
    ...env(E1, 'amp', 12), P(E1, 'hold', 'Attack hold', 131, { options: OFFON, help: 'The attack is played to its end when the key is let go early' }),
    both(E1, 'velAttack', 'Velocity > attack', 16), both(E1, 'velRelease', 'Velocity > release', 17), both(E1, 'offRelease', 'Release velocity > release', 18), both(E1, 'keyDecay', 'Key > decay, release', 19),
    part('modR1', 'Rate 1', 20), part('modL1', 'Level 1', 156), part('modR2', 'Rate 2', 157), part('modL2', 'Level 2', 158), part('modR3', 'Rate 3', 21), part('modL3', 'Level 3 (held)', 22), part('modR4', 'Rate 4 (release)', 23), part('modL4', 'Level 4', 159),
    both(E2, 'velAttackB', 'Velocity > rate 1', 24), both(E2, 'velReleaseB', 'Velocity > rate 4', 25), both(E2, 'offReleaseB', 'Release velocity > rate 4', 26), both(E2, 'keyDecayB', 'Key > rates 2, 4', 27), both(E2, 'velMod', 'Velocity > envelope', 28),
    ...(u.board ? boardTable({ P, amount, both, option: u.option }) : []),
  ];
};
/** The S3200's second filter with its tone control and envelope 3. */
const boardTable = ({ P, amount, both, option }) => {
  const F2 = 'Second filter', E3 = 'Envelope 3', mod = (n) => `By the source chosen for it on the Program tab (Sources in the keygroups, Second filter ${n})`;
  return [
    P(F2, 'on2', 'Filter and tone', 168, { options: OFFON, help: option ? 'Second filter, tone and envelope 3 need the second filter board, an option' : undefined }), P(F2, 'mode2', 'Mode', 170, { options: [[0, 'Low-pass'], [1, 'Band-pass'], [2, 'High-pass'], [3, 'Equaliser']] }), amount(F2, 'cutoffB', 'Frequency', 177), P(F2, 'resonanceB', 'Resonance', 171, { min: 0, max: 31 }), P(F2, 'keyFilterB', 'Key follow', 178, { min: -24, max: 24, signed: true, format: plus, help: '+12: an octave for each octave' }),
    ...[1, 2, 3].map((n) => both(F2, `filt2Mod${n}`, `Amount ${n} > frequency`, 173 + n, mod(n))), P(F2, 'atten2', 'Attenuator', 169, { options: [[0, '-6 dB'], [1, '0 dB']] }), amount('Tone', 'toneFreq', 'Centre frequency', 172), both('Tone', 'toneSlope', 'Slope', 173, 'Raises the highs and lowers the lows, or the other way'),
    ...[['Rate 1', 'Level 1'], ['Rate 2', 'Level 2'], ['Rate 3', 'Level 3 (held)'], ['Rate 4 (release)', 'Level 4']].flatMap(([r, l], i) => [amount(E3, `auxR${i + 1}`, r, 179 + 2 * i), amount(E3, `auxL${i + 1}`, l, 180 + 2 * i)]),
    both(E3, 'velAttackC', 'Velocity > rate 1', 187), both(E3, 'velReleaseC', 'Velocity > rate 4', 188), both(E3, 'offReleaseC', 'Release velocity > rate 4', 189), both(E3, 'keyDecayC', 'Key > rates 2, 4', 190), both(E3, 'velModC', 'Velocity > envelope', 191),
  ];
};
const HEAD = { 0: 1, 17: 31, 18: 1, 19: 24, 20: 127, 22: 255, 23: 99, 25: 80, 26: 20, 29: 1, 30: 99, 33: 50, 36: 30, 39: 2, 42: 1, 43: 1, 62: 10, 63: 10, 64: 10, 70: 50, 73: 2, 76: 8, 77: 6, 78: 12, 79: 6, 80: 3, 81: 6, 82: 6, 83: 6, 84: 5, 85: 8, 86: 10, 87: 10, 88: 5, 99: 5, 100: 8, 101: 14, 103: 8, 104: 8 };
const KEYGROUP = { 0: 2, 3: 24, 4: 127, 7: 99, 12: 25, 13: 50, 14: 99, 15: 45, 21: 50, 22: 99, 23: 45, 28: 25, 30: 1, 31: 4, 32: 255, 33: 255, 150: 50, 156: 99, 157: 50, 158: 99, 160: 255, 168: 1, 169: 1, 177: 99, 180: 99, 181: 50, 182: 99, 184: 99, 185: 45, 191: 25 };
const bytes = (o) => { const d = new Uint8Array(REC); for (const [i, v] of Object.entries(o)) d[i] = v; return d; };

// ------------------------------------------------------------------ the settings that MIDI reaches
const miscTable = () => {
  const p = (group, key, label, offset, o) => ({ group, key, label, offset, size: 1, sendKey: 'all', ...o }), flag = (group, key, label, offset, help) => ({ ...p(group, key, label, offset, { options: OFFON, help }), get: (d) => (d[offset] ? 1 : 0), set: (d, v) => { d[offset] = v; } });
  const off = (group, key, label, offset, mid, reach, o) => p(group, key, label, offset, { min: -reach, max: reach, get: (d) => clamp(d[offset] - mid, -reach, reach), set: (d, v) => { d[offset] = v + mid; }, ...o });
  return [
    flag('Program select', 'pc', 'Program change', 2, 'Whether program changes choose the program number that plays'), p('Program select', 'pcCh', 'Channel', 0, { options: channels, control: 'list', dynamic: (d) => ({ hidden: !!d[1] }) }), flag('Program select', 'pcOmni', 'Omni', 1, 'On: program changes on every channel count'),
    p('Program select', 'selected', 'Program number', 3, { options: Array.from({ length: NUMBERS }, (_, i) => [i, String(i + 1)]), control: 'list', help: 'The programs of this number play' }),
    flag('Play', 'omni', 'Omni', 4, 'On: every program hears every channel'), p('Exclusive', 'excl', 'Exclusive channel', 5, { options: Array.from({ length: 128 }, (_, i) => [i, String(i + 1)]), control: 'list', help: 'The editor follows it' }),
    off('Tuning and level', 'mTrans', 'Transpose', 7, 9, 9, { format: (v) => `${plus(v)} st` }), off('Tuning and level', 'mFine', 'Fine tune', 6, 50, 50, { format: (v) => `${plus(v)} ct` }),
    p('Tuning and level', 'mLevel', 'Master level', 8, { options: [-18, -12, -6, 0, 6, 12, 18].map((v, i) => [9 + i, `${plus(v)} dB`]), get: (d) => clamp(d[8], 9, 15) }),
    p('Tuning and level', 'fxOn', 'Effects', 9, { options: OFFON, get: (d) => d[9] & 1, set: (d, v) => { d[9] = v ? 255 : 0; }, help: 'Off: all effects are silent' }),
  ];
};

// ------------------------------------------------------------------ the effects: 50 of 64 bytes, and which one goes with each program number
/** Plain records of our own, for the lists before a read, Init and the demo; the unit's own are read from it. */
const FX_PLAIN = { 12: 1, 14: 1, 15: 99, 17: 99, 24: 99, 36: 20, 37: 25, 63: 20 }, FX_KIND = [8, 6, 7, 9, 9];
function plainEffect(name, type) {
  const d = putName(bytes(FX_PLAIN).slice(0, FX), name, 0); d[13] = type; put16(d, 27, 400); d[26] = 30; put16(d, 39, tuneWord(0, 8)); put16(d, 41, tuneWord(0, -8));
  for (const [i, t] of [[45, 10], [47, 20], [49, 120], [51, 240], [53, 360]]) put16(d, i, t); for (const [i, v] of [[55, 30], [56, 20], [57, 10], [58, -25 & 255], [60, 25]]) d[i] = v; return d;
}
const records = (list) => { const o = new Uint8Array(FX * FX_COUNT); list.forEach((r, i) => o.set(r, FX * i)); return o; };
const plainEffects = () => records(EFFECT_NAMES.map((n, i) => plainEffect(n, FX_KIND[Math.floor(i / 10)])));
export const effectAt = (n) => plainEffects().slice(FX * n, FX * (n + 1));
const TYPES = [[6, 'Chorus'], [7, 'Pitch shift'], [8, 'Echo'], [9, 'Delay']], MS = [[27, 999], [29, 999], [45, 180], [47, 180], [49, 360], [51, 360], [53, 360], [61, 180]];
const LEVELS = [15, 17, 24, 26, 31, 36, 37, 38, 43, 44, 55, 56, 57, 63], PANS = [16, 58, 59, 60];
/** Values its display can live with: larger times stop it with an error. */
export function fixEffect(d) {
  const o = Uint8Array.from(d); o[13] = clamp(o[13], 6, 9); for (const i of LEVELS) o[i] = Math.min(o[i], 99); for (const i of PANS) o[i] = clamp(S8(o[i]), -50, 50) & 255; for (const [i, m] of MS) put16(o, i, Math.min(w16(o, i), m)); for (const i of [39, 41]) put16(o, i, clamp(s16(o, i), -12800, 12800)); return o;
}
function effectParams() {
  const P = (types, group, key, label, at, o) => ({ group, key, label, offset: at, size: 1, sendKey: 'all', get: (d) => d[at], set: (d, v) => { d[at] = v & 255; }, ...o, dynamic: (d) => ({ hidden: !!types && !types.includes(d[13]) }) });
  const level = (types, group, key, label, at, help) => P(types, group, key, label, at, { min: 0, max: 99, help }), pan = (types, group, key, label, at) => P(types, group, key, label, at, { min: -50, max: 50, format: panText, get: (d) => S8(d[at]) });
  const ms = (types, group, key, label, at, help) => P(types, group, key, label, at, { min: 0, max: MS.find((x) => x[0] === at)[1], format: (v) => `${v} ms`, control: 'number', bytes: 2, help, get: (d) => w16(d, at), set: (d, v) => put16(d, at, v) });
  const tune = (group, key, at) => [P([7], group, `${key}Trans`, 'Pitch', at, { min: -50, max: 50, format: (v) => `${plus(v)} st`, bytes: 2, get: (d) => tuneOf(s16(d, at))[0], set: (d, v) => put16(d, at, tuneWord(v, tuneOf(s16(d, at))[1])) }), P([7], group, `${key}Fine`, 'Fine', at, { min: -50, max: 49, format: (v) => `${plus(v)} ct`, bytes: 2, get: (d) => tuneOf(s16(d, at))[1], set: (d, v) => put16(d, at, tuneWord(tuneOf(s16(d, at))[0], v)) })];
  return [
    P(null, 'Effect', 'type', 'Type', 13, { options: TYPES, get: (d) => clamp(d[13], 6, 9), generator: false }), level(null, 'Effect', 'output', 'Output', 15), pan(null, 'Effect', 'fxPan', 'Pan', 16), level([6, 7, 8], 'Effect', 'width', 'Width', 17), level([6, 7, 9], 'Effect', 'cut', 'High cut', 24, '99: nothing is cut'),
    level([6], 'Chorus', 'speed', 'Speed', 36), level([6], 'Chorus', 'depth', 'Depth', 37), level([6], 'Chorus', 'feedback', 'Feedback', 38),
    ...tune('Pitch shift, left', 'left', 39), level([7], 'Pitch shift, left', 'leftBack', 'Feedback', 43), ms([7], 'Pitch shift, left', 'leftDelay', 'Delay', 45), ...tune('Pitch shift, right', 'right', 41), level([7], 'Pitch shift, right', 'rightBack', 'Feedback', 44), ms([7], 'Pitch shift, right', 'rightDelay', 'Delay', 47),
    ...[1, 2, 3].flatMap((n, i) => [ms([8], `Echo ${n}`, `d${n}`, 'Delay', 49 + 2 * i), level([8], `Echo ${n}`, `b${n}`, 'Feedback', 55 + i), pan([8], `Echo ${n}`, `p${n}`, 'Pan', 58 + i)]),
    ms([8], 'Echo', 'spread', 'Left delay', 61, 'Holds the left side back'), level([8], 'Echo', 'damp', 'Damping', 63),
    ms([9], 'Delay', 'time', 'Delay', 27), level([9], 'Delay', 'back', 'Feedback', 26), level([9], 'Delay', 'rate', 'LFO speed', 31), ms([9], 'Delay', 'swing', 'LFO depth', 29),
  ];
}
/** The reverbs of the S3200, records like the effects'. */
const ROOMS = ['Large hall', 'Medium hall', 'Large room', 'Small room', 'Plate 1', 'Plate 2'].map((t, i) => [i, t]);
const ODD = 222; // the high damping of SNARE PLATE (26) as Akai made it; the unit shows its last two digits, 22
export function fixReverb(d) { const o = Uint8Array.from(d); o[13] = Math.min(o[13], 5); if (o[32] !== ODD) o[32] = Math.min(o[32], 99); for (const i of [15, 17, 24, 33, 35]) o[i] = Math.min(o[i], 99); o[16] = clamp(S8(o[16]), -50, 50) & 255; put16(o, 21, Math.min(w16(o, 21), 360)); return o; }
function reverbParams() {
  const P = (key, label, at, o) => ({ group: 'Reverb', key, label, offset: at, size: 1, sendKey: 'all', get: (d) => d[at], set: (d, v) => { d[at] = v & 255; }, ...o }), level = (key, label, at, help) => P(key, label, at, { min: 0, max: 99, help });
  return [P('room', 'Type', 13, { options: ROOMS, get: (d) => Math.min(d[13], 5) }), level('decay', 'Decay', 33), P('damping', 'High damping', 32, { min: 0, max: 99, format: (v) => (v === ODD ? '222 (shown as 22)' : String(v)), help: 'How much faster the highs die away' }), P('before', 'Delay', 21, { min: 0, max: 360, control: 'number', bytes: 2, format: (v) => `${v} ms`, help: 'Before the reverb begins', get: (d) => w16(d, 21), set: (d, v) => put16(d, 21, v) }), level('diffuse', 'Diffusion', 35), level('rvCut', 'High cut', 24), level('rvOut', 'Output', 15), P('rvPan', 'Pan', 16, { min: -50, max: 50, format: panText, get: (d) => S8(d[16]) }), level('rvWidth', 'Width', 17)];
}
const plainReverb = (name) => { const d = putName(bytes({ 14: 1, 15: 99, 17: 99, 24: 80, 32: 30, 33: 50, 35: 90 }).slice(0, FX), name, 0); put16(d, 21, 10); return d; };
const plainReverbs = () => records(REVERB_NAMES.map(plainReverb));
export const reverbAt = (n) => plainReverbs().slice(FX * n, FX * (n + 1));

const FXNAME = { length: 12, upper: true, chars: CHARS, help: '12 characters: capitals, digits, # + - and a full stop' };
const isFx = (sel, n) => (b) => { const p = partOf(b, 0x2e); return p && p.sel === sel && !p.at && p.data.length === n && p.item < (n === FX ? FX_COUNT : 1) ? p : null; };
/** The effects and the reverbs: 50 records each, and a table that says which one goes with each program number. */
const KINDS = [
  { key: 'effect', map: 'fxmap', p: 'fx', sel: 2, mapSel: 1, all: 'effects', n: 'fx', one: 'Effect', many: 'Effects', plain: plainEffects, start: () => plainEffect('NEW EFFECT', 8), params: effectParams, fix: fixEffect, icon: '≋' },
  { key: 'reverb', map: 'rvmap', p: 'rv', sel: 4, mapSel: 3, all: 'reverbs', n: 'rv', one: 'Reverb', many: 'Reverbs', plain: plainReverbs, start: () => plainReverb('NEW REVERB'), params: reverbParams, fix: fixReverb, icon: '⌂' },
].map((k) => ({ ...k, whole: isFx(k.sel, FX), wholeMap: isFx(k.mapSel, NUMBERS) }));

/** The pages and dump steps for one of them. */
function bank(K, { model, cur, T, chan, busy }) {
  const { whole, wholeMap, fix } = K, low = K.one.toLowerCase(), lows = K.many.toLowerCase(); cur[K.n] = 0; cur[K.all] = null; // all 50 as last read
  const names = () => Array.from({ length: FX_COUNT }, (_, i) => nameAt(cur[K.all] ?? K.plain(), FX * i)), list = () => names().map((n, i) => [i, `${i + 1} ${n}`]), item = (g) => cur[K.all].slice(FX * g, FX * (g + 1));
  const part = async (api, item_, sel, at, n) => { const r = await ask(api, askPart(0x2d, item_, sel, at, n, chan(api.g)), (b) => { const p = partOf(b, 0x2e); return !!p && p.sel === sel && p.item === item_ && p.at === at; }, 2500); if (!r) throw new Error(`The ${model} does not send its ${lows}. This needs OS 1.50 or later.`); return partOf(r, 0x2e).data; };
  const readAll = async (api) => { // four at a time; between two effects lies a reverb, or room for one
    await T.ready(api); const d = new Uint8Array(FX * FX_COUNT); for (let i = 0; i < FX_COUNT; i += 4) { api.g.setBusy?.(1, `Reading the ${lows}: ${2 * i}%`); const n = Math.min(4, FX_COUNT - i), r = await part(api, i, K.sel, 0, 128 * n - FX); for (let k = 0; k < n; k++) d.set(r.subarray(128 * k, 128 * k + FX), FX * (i + k)); } cur[K.all] = d;
  };
  const keep = (d, n = cur[K.n]) => { if (cur[K.all]) cur[K.all].set(d, FX * n); };
  const fxMsg = (d, n, ch) => partMsg(0x2e, n, K.sel, 0, fix(d), ch), mapMsg = (d, ch) => partMsg(0x2e, 0, K.mapSel, 0, d.map((v) => Math.min(v, FX_COUNT - 1)), ch);
  const effect = {
    key: K.key, page: K.many, icon: K.icon, label: K.one, size: FX, mainlib: false, init: K.start, params: K.params(), cols: 3, name: (d) => nameAt(d, 0),
    target: { label: K.one, title: `The ${low} of the ${model} edited here`, options: list, value: () => cur[K.n], set: (v) => { cur[K.n] = Number(v); } },
    nameField: { ...FXNAME, get: (d) => nameAt(d, 0), set: (d, t) => putName(Uint8Array.from(d), t, 0), send: (d, ctx) => { keep(d); return partMsg(0x2e, cur[K.n], K.sel, 0, d.subarray(0, 12), chan(ctx)); } },
    fetch: (api) => busy(api, async () => { await readAll(api); return item(cur[K.n]); }),
    note: `A program goes through the ${lows} when its individual output is ${K.many}. Changes are heard at once if the program number playing has this ${low}. The ${model} forgets them when it is switched off.`,
    sendParam: (p, v, d, ctx) => { keep(d); return partMsg(0x2e, cur[K.n], K.sel, p.offset, d.subarray(p.offset, p.offset + (p.bytes || 1)), chan(ctx)); },
    sendAll: { label: 'Send', title: `Send this ${low} to the ${model}, over the one chosen`, question: () => `Replaces ${low} ${cur[K.n] + 1}, "${names()[cur[K.n]]}", in the ${model}.`, build: (d, ctx) => { keep(fix(d)); return fxMsg(d, cur[K.n], chan(ctx)); } },
    toSyx: (d) => fxMsg(d, cur[K.n], 0), fromSyx: (l) => { const p = l.map(whole).find(Boolean); return p ? fix(p.data) : null; },
  };
  const MAP = `${K.one} of each program number`;
  const choice = {
    key: K.map, page: `${K.one} choice`, icon: '⇄', label: MAP, size: NUMBERS, mainlib: false, generator: false, init: () => new Uint8Array(NUMBERS), cols: 4, name: () => '',
    params: Array.from({ length: NUMBERS }, (_, i) => ({ group: `Program numbers ${16 * (i >> 4) + 1} to ${16 * (i >> 4) + 16}`, key: `${K.p}${i}`, label: `Number ${i + 1}`, offset: i, size: 1, sendKey: 'all', control: 'list', options: [[0, '1']], get: (d) => Math.min(d[i], FX_COUNT - 1), set: (d, v) => { d[i] = v; }, dynamic: () => ({ options: list() }) })),
    fetch: (api) => busy(api, async () => { if (!cur[K.all]) await readAll(api); return part(api, 0, K.mapSel, 0, NUMBERS); }),
    note: `The ${low} that plays is the one of the program number selected.`,
    sendParam: (p, v, d, ctx) => partMsg(0x2e, 0, K.mapSel, p.offset, [v], chan(ctx)),
    sendAll: { label: 'Send', title: 'Send all 128 choices', build: (d, ctx) => mapMsg(d, chan(ctx)) }, toSyx: (d) => partMsg(0x2e, 0, K.mapSel, 0, d), fromSyx: (l) => l.map(wholeMap).find(Boolean)?.data ?? null,
  };
  return {
    objects: [effect, choice], readers: [whole, wholeMap],
    dump: () => [
      { label: MAP, entry: K.many, group: K.many, index: 0, bytes: (ctx) => askPart(0x2d, 0, K.mapSel, 0, NUMBERS, chan(ctx)), accept: (b) => !!wholeMap(b), expect: 1, timeout: 1500, seconds: 0.3 },
      ...names().map((n, i) => ({ label: `${K.one} ${i + 1} ${n}`, entry: K.many, group: K.many, index: i + 1, bytes: (ctx) => askPart(0x2d, i, K.sel, 0, FX, chan(ctx)), accept: (b) => whole(b)?.item === i, expect: 1, timeout: 1500, seconds: 0.2 })),
    ],
    items: (msgs) => msgs.flatMap((m, i) => { const e = whole(m), c = wholeMap(m); return e ? [{ key: `${K.p}e${i}`, label: `${K.one} ${e.item + 1}`, name: nameAt(e.data, 0), object: K.key, data: fix(e.data), msgs: [m] }] : c ? [{ key: `${K.p}c${i}`, label: MAP, name: '', object: K.map, data: c.data, msgs: [m] }] : []; }),
    rewrite: (b, ch) => { const e = whole(b), c = wholeMap(b); if (!e && !c) return null; cur[K.all] = null; return [e ? fxMsg(e.data, e.item, ch) : mapMsg(c.data, ch)]; },
    describe: (b) => { const e = whole(b); return e ? `${low} ${e.item + 1} "${nameAt(e.data, 0)}"` : null; },
  };
}
const effects = (u) => (o) => {
  const l = KINDS.slice(0, u.board ? 2 : 1).map((K) => bank(K, o)), flat = (k) => (...a) => l.flatMap((x) => x[k](...a));
  return {
    objects: l.flatMap((x) => x.objects), readers: l.flatMap((x) => x.readers), dump: flat('dump'), items: flat('items'), rewrite: (b, ch) => l.reduce((r, x) => r ?? x.rewrite(b, ch), null),
    describe: (b) => { const k = { 0x27: 'ask for part of a program', 0x28: 'part of a program', 0x29: 'ask for part of a keygroup', 0x2a: 'part of a keygroup', 0x2d: 'ask for effects', 0x2e: l.reduce((r, x) => r ?? x.describe(b), null) ?? 'effects' }[b[3]]; return k ? `${o.model}: ${k}` : null; },
  };
};

// ------------------------------------------------------------------ the shared synth model
/** A program of the S1000 family as this one plays it. */
export function fromS1000(o, h, u = UNITS.s3000) {
  const n = Math.floor(o.length / 150) - 1, a = bytes(HEAD), s = o.subarray(0, 150); a.set(s.subarray(3, 21), 3); a[17] = clamp(s[17], 0, 31); a[75] = 12 * S8(s[21]) & 255; a.set(s.subarray(22, 27), 22); a[92] = s[27]; a[93] = s[28]; a.set(s.subarray(29, 32), 29);
  a[89] = s[30] ? 50 : 0; a[77] = 6; a[90] = s[32]; a[78] = 1; a[91] = s[57]; a.set(s.subarray(33, 42), 33); a[73] = s[39]; a.set(s.subarray(44, 56), 44); a[59] = s[59] ? 1 : 0; a[61] = s[61]; a.set(s.subarray(62, 67), 62); a.set(s.subarray(67, 70), 94); a[84] = 5; a[85] = 3; a[86] = 10; a[70] = 99;
  if (u.xl) { a[114] = 25; if (s[56]) { a[113] = 1; a[114] = s[56] > 1 ? Math.round((99 * s[56]) / 7) : 99; } if (a[22] < 127) a[22] = Math.min(a[22], u.outputs - 1); }
  else if (s[56] && s[22] > 7) { a[22] = u.outputs; a[70] = s[56] > 1 ? Math.round((99 * s[56]) / 7) : 99; }
  else if (a[22] < 127) a[22] = Math.min(a[22], u.outputs - 1);
  return h.fixProgram(h.joinProgram(a, Array.from({ length: n }, (_, i) => {
    const k = bytes(KEYGROUP), z = o.subarray(150 * (i + 1), 150 * (i + 2)); k.set(z.subarray(0, 9), 0); k.set(z.subarray(12, 29), 12); k.set(z.subarray(30, 148), 30); k[151] = z[9]; k[152] = z[10]; k[153] = z[11]; k[154] = z[29]; k[155] = z[148]; k[157] = 0; k[159] = 0; if (u.xl) k[162] = 25; return k;
  })));
}
/** Between the two ways to the effects: the individual output (before) and a bus with a level of its own (XL). A sample's own output is a distance
 *  from the program's, round through all choices, so it is counted anew. */
function crossBus(d, was, u, n, base) {
  if (!was.xl === !u.xl) return; const from = outputs(was).length + 1, to = outputs(u).length + 1, at = d[22] > 126 ? from - 1 : Math.min(d[22], from - 2);
  const place = (v) => (v === from - 1 ? to - 1 : v < was.outputs ? Math.min(v, u.outputs - 1) : u.xl ? to - 1 : u.outputs), spots = Array.from({ length: n }, (_, k) => [0, 1, 2, 3].map((z) => (d[base(k) + 136 + z] ? (at + d[base(k) + 136 + z]) % from : -1)));
  let now = place(at);
  if (u.xl) { d[113] = at < was.outputs || at === from - 1 ? 0 : at === was.outputs + 1 ? 3 : 1; d[114] = d[113] ? d[70] : 25; for (let k = 0; k < n; k++) { d[base(k) + 161] = 0; d[base(k) + 162] = 25; } }
  else { if (at === from - 1 && d[113]) { now = u.board && d[113] > 2 ? u.outputs + 1 : u.outputs; d[70] = d[114]; } d[113] = d[114] = 0; for (let k = 0; k < n; k++) d[base(k) + 161] = d[base(k) + 162] = 0; }
  d[22] = now === to - 1 ? 255 : now; spots.forEach((l, k) => l.forEach((v, z) => { d[base(k) + 136 + z] = v < 0 ? 0 : (place(v) - now + to) % to; }));
}
const translator = (u) => (id, params, h) => {
  const { count, base, fixProgram, newProgram, isPointer } = h, { get } = paramIO(params.filter((p) => p.section === 'common' || p.section === 'kg1')), part = (d, k) => get(d, k) / 99, two = (d, k) => get(d, k) / 50;
  /** The amount a source has among its three places; places: [source key, amount key]. */
  const by = (d, want, places) => places.reduce((s, [a, b]) => (get(d, a) === want ? clamp(s + two(d, b), -1, 1) : s), 0), FILT = [['filtSrc1', 'filtMod11'], ['filtSrc2', 'filtMod21'], ['filtSrc3', 'filtMod31']];
  const LFO = ['triangle', 'saw', 'square', 'random'];
  return {
    toCommon: (d) => ({
      model: COMMON_MODEL, kind: 'patch', name: nameAt(d), voice: { mode: d[17] ? 'poly' : 'mono', octave: 0 }, osc: [{ wave: 'sample:akai-s3000', coarse: get(d, 'shift') + get(d, 'trans') + get(d, 'kTrans1') + get(d, 'z1Trans1'), fine: clamp(get(d, 'fine') + get(d, 'kFine1') + get(d, 'z1Fine1'), -100, 100) }], mix: { balance: -1 },
      pitch: { lfo1: part(d, 'lfoDepth') * two(d, 'lfoPitch1'), env: get(d, 'pitchSrc') === 10 ? two(d, 'pitchMod1') : 0 }, filter: { type: 'lpf', cutoff: part(d, 'cutoff1'), resonance: get(d, 'resonance1') / 15, keyFollow: get(d, 'keyFilter1') / 12, envDepth: by(d, 10, FILT), env: adsr(part(d, 'modR11'), part(d, 'modR31'), part(d, 'modL31'), part(d, 'modR41')) },
      amp: { level: part(d, 'loudness'), env: adsr(part(d, 'ampAttack1'), part(d, 'ampDecay1'), part(d, 'ampSustain1'), part(d, 'ampRelease1')) }, lfo: [{ wave: LFO[get(d, 'lfoWave')], rate: part(d, 'lfoRate'), fade: part(d, 'lfoDelay') }, { wave: LFO[get(d, 'lfo2Wave')], rate: part(d, 'lfo2Rate'), fade: part(d, 'lfo2Delay') }],
      velocity: { on: true, depths: { amp: two(d, 'velLoud'), filter: by(d, 5, FILT) } }, extra: { family: FAMILY, model: id, program: toBase64(d), match: hashBytes(Uint8Array.from(d).filter((_, i) => i > 14 && !isPointer(i))) },
    }),
    fromCommon(c, from) {
      const r = emptyReport(), x = c.extra;
      if (x?.family === FAMILY && x.program) { r.mapped.push('the whole program with its keygroups'); r.approximated.push('its samples by name: send them too'); const d = fixProgram(fromBase64(x.program)), was = UNITS[x.model?.slice(5)] ?? UNITS.s3000;
        crossBus(d, was, u, count(d), base); if (!was.xl && !u.xl && d[22] < 127 && was.outputs !== u.outputs) d[22] = d[22] >= was.outputs ? u.outputs : Math.min(d[22], u.outputs - 1); if (was.board && !u.board) { if (!was.xl && d[22] > u.outputs && d[22] < 127) d[22] = u.outputs; r.dropped.push('the second filter, tone and envelope 3: this unit has none'); } return { data: d, report: r }; }
      if (x?.family === 'akai-s1000' && x.program) { r.mapped.push('the whole program with its keygroups'); r.approximated.push('its samples by name: send them too', 'filter and envelope 2: this unit\'s own filter sounds different'); return { data: fromS1000(fromBase64(x.program), h, u), report: r }; }
      const d = fixProgram(from?.length >= 2 * REC ? from : newProgram()), o = (c.osc || []).find(Boolean) || {}, e = c.amp?.env || {}, f = c.filter || {}, z = c.velocity?.on === false ? {} : c.velocity?.depths || {}; if (c.name) putName(d, clean(c.name) || 'NEW');
      const put = (set, k, val, what, m = 99, lo = 0) => { if (Number.isFinite(val)) set(d, k, clamp(val * m, lo, m), what); }, common = paramIO(params.filter((p) => p.section === 'common'), r).set, wave = (k, l) => { const i = LFO.indexOf({ sine: 'triangle', tri: 'triangle', sawtooth: 'saw', pulse: 'square', 's&h': 'random' }[l?.wave] ?? l?.wave); if (i >= 0) common(d, k, i, 'LFO wave'); };
      put(common, 'loudness', c.amp?.level, 'level'); put(common, 'lfoDepth', Math.abs(c.pitch?.lfo1 ?? NaN), 'vibrato depth'); put(common, 'lfoRate', c.lfo?.[0]?.rate, 'LFO rate'); put(common, 'lfoDelay', c.lfo?.[0]?.fade, 'LFO delay'); wave('lfoWave', c.lfo?.[0]); put(common, 'lfo2Rate', c.lfo?.[1]?.rate, 'LFO 2 rate'); put(common, 'lfo2Delay', c.lfo?.[1]?.fade, 'LFO 2 delay'); wave('lfo2Wave', c.lfo?.[1]); put(common, 'velLoud', z.amp, 'velocity to loudness', 50, -50);
      if (Number.isFinite(o.coarse) || Number.isFinite(o.fine)) { put16(d, 65, tuneWord(clamp((Number(o.coarse) || 0) + 12 * (c.voice?.octave || 0), -50, 50), clamp(Number(o.fine) || 0, -50, 50))); d[75] = 0; for (let i = 0; i < count(d); i++) { put16(d, base(i) + 5, 0); put16(d, base(i) + 48, 0); } r.mapped.push('tuning'); }
      if (c.voice?.mode === 'mono') { d[17] = 0; r.mapped.push('mono, as a polyphony of 1'); } else if (c.voice?.mode === 'poly' && !d[17]) d[17] = 31;
      if (Number.isFinite(f.envDepth)) d[86] = 10; if (Number.isFinite(z.filter)) d[84] = 5; if (Number.isFinite(c.pitch?.env)) d[87] = 10;
      for (let i = 1; i <= count(d); i++) {
        const { set } = paramIO(params.filter((p) => p.section === `kg${i}`), i === 1 ? r : emptyReport()), v = (k, ...a) => put(set, `${k}${i}`, ...a), fe = f.env || {};
        for (const k of ['Attack', 'Decay', 'Sustain', 'Release']) v(`amp${k}`, e[k.toLowerCase()], `amp ${k.toLowerCase()}`);
        v('modR1', fe.attack, 'filter attack'); v('modR3', fe.decay, 'filter decay'); v('modL3', fe.sustain, 'filter sustain'); v('modR4', fe.release, 'filter release'); if (Number.isFinite(fe.decay)) { const k = base(i - 1); d[k + 156] = d[k + 158] = 99; d[k + 157] = d[k + 159] = 0; }
        v('cutoff', f.cutoff, 'filter cutoff'); v('resonance', f.resonance, 'resonance', 15); v('keyFilter', Number.isFinite(f.keyFollow) ? f.keyFollow / 2 : NaN, 'filter key follow', 24, -24); v('filtMod3', f.envDepth, 'filter envelope amount', 50, -50); v('filtMod1', z.filter, 'velocity to filter', 50, -50); v('pitchMod', c.pitch?.env, 'envelope to pitch', 50, -50);
      }
      r.dropped.push('the waves: it plays the samples of the program it starts from'); if (f.type && f.type !== 'lpf') r.approximated.push(`filter type ${f.type} as low-pass`); if (c.effects?.modulation?.level || c.effects?.delay?.level) r.dropped.push('effects'); return { data: d, report: tidy(r) };
    },
  };
};

// ------------------------------------------------------------------ demo mode
const spaced = (e) => { const o = new Uint8Array(2 * e.length); for (let i = 0; i < FX_COUNT; i++) o.set(e.subarray(FX * i, FX * (i + 1)), 2 * FX * i); return o; };
/** Its answers to messages the S1000 has not. */
export function answers(st, b, ch, h) {
  const ok = (yes) => [Uint8Array.from([0xf0, 0x47, ch, 0x16, 0x48, yes ? 0 : 1, 0xf7])], op = b[3]; if (op < 0x27 || op > 0x2e) return null; const own = op & 1, n = b[5] | (b[6] << 7), sel = b[7], at = b[8] | (b[9] << 7), len = b[10] | (b[11] << 7);
  const all = op < 0x29 ? st.programs[n]?.subarray(0, REC) : op < 0x2b ? (sel < h.count(st.programs[n] ?? []) ? st.programs[n].subarray(h.base(sel), h.base(sel) + REC) : null) : op < 0x2d ? st.samples[n]?.subarray(0, REC) : sel === 1 ? st.fxMap.subarray(n) : sel === 3 ? st.rvMap?.subarray(n) : sel === 2 ? spaced(st.effects).subarray(2 * FX * n) : sel === 4 && st.reverbs ? spaced(st.reverbs).subarray(2 * FX * n) : null;
  if (!all || at + len > all.length) return ok(false); if (own) return [partMsg(op + 1, n, sel, at, all.subarray(at, at + len), ch)]; const p = partOf(b, op); if (p && op === 0x2e && (sel === 2 || sel === 4)) (sel === 2 ? st.effects : st.reverbs).set(p.data, FX * n + at); else if (p) all.set(p.data, at); return ok(!!p);
}

// ------------------------------------------------------------------ the family
const Tuning = ({ T, chan, busy, model }) => ({
  note: `The ${model} plays by a new tuning or level only after Apply tuning.`,
  actions: [{ label: 'Apply tuning', title: `Opens the TUNE page on the ${model} and has it take the tuning and level sent`, run: (api) => busy(api, async () => {
    await T.ready(api); const ch = chan(api.g), y = await T.misc(api), up = y[6] < 100, key = async (k) => { await api.g.client.send(keyMsg(ch, k, false)); await sleep(80); await api.g.client.send(keyMsg(ch, k, true)); await sleep(350); }; await key(20);
    for (const n of up ? [1, -1] : [-1, 1]) { await api.g.client.send(dialMsg(ch, true, n)); await sleep(120); } api.toast(`The ${model} plays by it now.`, 'good', 3000);
  }) }],
});
/** What family() needs to make the editors of one of UNITS. */
export const config = (u) => ({
  name: FAMILY, rec: REC, misc: 48, maxKeygroups: 99, maxPrograms: 254, maxSamples: 255, newItem: [127, 127], loops: 4, headTable: headTable(u), keygroupTable: keygroupTable(u), miscTable, misc0: [0, 1, 1, 0, 0, 0, 50, 9, 12, 255], head0: bytes(HEAD), keygroup0: bytes({ ...KEYGROUP, ...(u.follow ? { 8: u.follow, 150: 80 } : {}) }), translator: translator(u), answers, waits: true,
  zoneOut: { options: [[0, 'As program']], control: 'list', help: 'Stored as a distance from the program\'s own individual output, and moves with it', dyn: (d) => { const l = [...outputs(u).map((x) => x[1]), 'Off'], n = l.length; return { options: l.map((_, v) => { const t = l[((d[22] > 126 ? -1 : d[22]) + v + n) % n]; return [v, v ? t : `As program (${t})`]; }) }; } }, // it goes round, Off between the last and the first
  list: ['number', 'channel', 'low', 'high', 'shift', 'poly', 'priority', 'loudness', 'level', 'pan', 'mono', 'send'],
  version: (major, minor) => ({ major, version: `${major - 10}.${minor}` }), leavesHole: (info) => info?.version < '1.50', other: (s) => (s.major > 9 ? null : s.major > 4 ? 'S1100' : 'S1000'),
  /** ms it works on a record: a keygroup 168 (of 1) to 445 (of 99); on a sample's settings 721. Parts of records queue up, 10 ms each. */
  workMs: (_kind, kgs = 0) => 180 + 0.03 * kgs * kgs, partMs: 20, sampleMs: 760,
  unit: () => ({ blocks: 1022, words: 0x400000, screen: demoScreen(-1), version: [0, 12], effects: plainEffects(), fxMap: new Uint8Array(NUMBERS), ...(u.board ? { reverbs: plainReverbs(), rvMap: new Uint8Array(NUMBERS) } : {}) }),
  /** A single value of a program or keygroup, as the part of the record that holds it. OS 1.00 knows whole records only. */
  part: (p, d, n, ch, info) => { if (p.whole || (info && info.version < '1.50')) return null; const kg = p.kg, at = kg === undefined ? 0 : REC * (kg + 1); if (d.length < at + REC) return []; return partMsg(kg === undefined ? 0x28 : 0x2a, n, kg ?? 0, p.offset - at, d.subarray(p.offset, p.offset + (p.bytes || 1)), ch); },
  /** A part of no length has it load the effect anew: it does not by itself when the program number or the switch changes here. */
  afterMisc: (p, ch, info) => (info?.version < '1.50' ? null : !p || p.key === 'fxOn' || p.key === 'selected' ? partMsg(0x2e, 0, 1, 0, [], ch) : null),
  more: effects(u), midi: Tuning, waves: { 'akai-s1000-wave': 150 },
  coverage: (model) => `Edits every value the ${model} sends over MIDI: programs with their keygroups, sample settings with 4 loops, the 50 effects${u.board ? ' and 50 reverbs' : ''}, drum input and MIDI settings, tuning; reads, sends and deletes programs and samples, WAV files too. The rest (receive filters, external controller, disk) is worked through its own screen, shown on the Screen page. Checked against its own OS running in an emulator, not yet on a real ${model}.`,
});
const PAGES = [['Programs', 0], ['Samples', 4], ['Edit program', 8], ['MIDI', 12], ['Disk', 16], ['Tune', 20], ['Utilities', 24]];
export const pages = (o) => screenPageOf(o, { pages: PAGES, turn: -1, single: (g) => (o.stateOf(g).info?.version ?? '9') < '1.50', text: 'Use it for what no other message carries: receive filters, the external controller, templates, time stretch, disk.' });
const made = {};
export const familyOf = (k) => (made[k] ??= family(config(UNITS[k])));
export const S3000 = familyOf('cd3000');
export const makeDef = ({ id, model }) => familyOf(id.slice(5)).makeDef({ id, model, kind: id.slice(5), pages });
