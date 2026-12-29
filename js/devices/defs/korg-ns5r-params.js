// Korg NS5R: every parameter of its programs, combinations, multis, drum kits, effects and global settings, with the display's names.
//
// What a parameter is in a message: no(d) [msb, lsb] of a change in an edit mode (08); at: an address (12), wire(v) its value there;
// whole: it travels with its record only. The N5 family (korg-n5-params.js) has the same oscillators, timbres, drums and parts: its own places and
// lists come as arguments.

import { programChoices } from '../generic/program-list.js';
import { noteName } from '../../core/music.js';
import { SIZE, MULTI, text } from './korg-ns5r-codec.js';
import { list, named, signed, three, kept, range, nameField, fxParams, OFF_ON, NOTES12 } from './korg-ai2-params.js';
import * as F from './korg-ai2-fx.js';
import { MULTISOUNDS, DRUM_SOUNDS, KITS, EFFECT_NAMES, BANKS } from './korg-ns5r-data.js';
import { COLUMNS, KIT_COLUMNS as KIT_VALUES } from './korg-ns5r-kits.js';

export { list, three, NOTES12 };
export const s8 = (v) => (v > 127 ? v - 256 : v);
const u7 = (offset) => ({ offset, min: 0, max: 127 });
const wide = (offset) => ({ offset, min: -128, max: 127, signed: true, format: signed });
const rel = (offset) => ({ offset, min: -64, max: 63, signed: true, format: signed });
const key = (offset) => ({ offset, min: 0, max: 127, format: noteName });
export const panText = (v) => (v === 64 ? 'CNT' : v < 64 ? `L${64 - v}` : `R${v - 64}`);
const pan = (offset) => ({ offset, min: 0, max: 127, format: (v) => (v ? panText(v) : 'RND') });
const bit = (offset, shift) => ({ offset, shift, bits: 1, options: OFF_ON });
const LFO = named('TRIANGLE', 'SAW UP', 'SAW DOWN', 'SQUARE 1', 'SQUARE 2', 'RANDOM');
const TRACK = named('OFF', 'LOW', 'HIGH', 'ALL');
export const names = (lengthOf, more = {}) => {
  const n = lengthOf;
  return {
    ...nameField(), length: n, help: `${n} characters: letters, digits and signs`, keys: list(n, (i) => `name${i + 1}`),
    get: (d) => text(d, 0, n), set: (d, t) => { for (let i = 0; i < n; i++) d[i] = t.charCodeAt(i) || 32; return d; }, ...more,
  };
};
export const nameKeys = (n, section) => list(n, (i) => ({ key: `name${i + 1}`, label: `Name ${i + 1}`, group: 'Name', section, offset: i, min: 0, max: 255, hidden: true, name: true, generator: false, no: () => [0, i] }));

// ------------------------------------------------------------------ banks
/** A bank's number in the lists: the place in BANKS. */
export const bankAt = (label) => BANKS.findIndex((b) => b.label === label);
const byBytes = new Map(BANKS.map((b, i) => [(b.msb << 7) | b.lsb, i]));
byBytes.set(127 << 7, bankAt('yDr2')); // the second number of this bank
const OWN = ['PrgU', 'PrgA', 'PrgB', 'PrgC', 'CmbU', 'CmbA', 'CmbB', 'CmbC'];
/** The bank that two bank bytes choose: an unknown one is GM-a. */
export const bankOf = (msb, lsb) => byBytes.get((msb << 7) | lsb) ?? (BANKS.some((b) => b.msb === msb && b.msb >= 80 && b.msb <= 91) ? BANKS.findIndex((b) => b.msb === msb) : 0);
export const isCombiBank = (i) => /^Cmb/.test(BANKS[i].label);
const KIT_BANKS = new Set(['rDrm', 'kDrm', 'yDr2']);
/** The kits, by number: the place (bank MSB, LSB, program) that a part plays each from. */
export const KIT_PLACES = [
  ...[0, 8, 16, 24, 25, 26, 32, 40, 48, 49, 50, 56, 127].map((n) => ['rDrm', n]), ...[0, 8, 16, 24, 25, 32, 40, 48].map((n) => ['yDr2', n]), ['PrgB', 127], ['PrgC', 127],
  ...[0, 16, 24, 25, 32, 40, 48, 64].map((n) => ['kDrm', n]), ['PrgA', 9], ['PrgA', 69], ['PrgB', 9], ['PrgB', 19], ['PrgC', 9], ['PrgC', 59], ['kDrm', 72], ['kDrm', 73],
].map(([b, n]) => { const { msb, lsb } = BANKS[bankAt(b)]; return [msb, lsb, n]; });
export const USER_KITS = 37; // the number of User Kit 1
/** Whether a part plays a drum kit there. A kit in a program of the user's own bank is not known here. */
export const playsKit = (msb, lsb, n) => { const i = bankOf(msb, lsb); return KIT_BANKS.has(BANKS[i].label) || (/^Prg[ABC]$/.test(BANKS[i].label) && KIT_PLACES.some((k) => k[0] === msb && k[2] === n)); };
/** The object whose names fill a bank of the unit's own memory. */
const userNames = (i) => ({ PrgU: 'program', CmbU: 'combi' })[BANKS[i].label];
const soundName = (i, n, ctx) => BANKS[i].names?.[n] ?? ctx?.names?.[userNames(i)]?.get?.(`${i}:${n}`)?.trim?.() ?? '';
/** The sounds of a bank as a list: number and name; without the numbers that have none. */
export function soundList(i, ctx, now) {
  const all = programChoices(null, { count: 128, label: (n) => `${three(n + 1)} ${soundName(i, n, ctx)}`.trim() });
  return BANKS[i].names?.includes('') ? all.filter(([n]) => BANKS[i].names[n] || n === now) : all;
}
const BANK_NAMES = { PrgU: 'PrgU (own)', CmbU: 'CmbU (own)' };
const bankLabel = (b) => BANK_NAMES[b.label] ?? b.label;
export const PART_BANKS = BANKS.map((b, i) => [i, bankLabel(b)]);
/** A timbre's banks in the order of the change message. */
export const TIMBRE_BANKS = ['GM-a', 'r:01', 'r:02', 'r:03', 'r:04', 'r:05', 'r:06', 'r:07', 'r:08', 'r:09', 'r:10', 'r:11', 'r:16', 'r:17', 'r:18', 'r:19', 'r:24', 'r:25', 'r:26', 'r:32', 'r:33', 'r:40', 'r:CM',
  'y:01', 'y:03', 'y:06', 'y:08', 'y:12', 'y:14', 'y:16', 'y:17', 'y:18', 'y:19', 'y:20', 'y:24', 'y:25', 'y:27', 'y:28', 'y:32', 'y:33', 'y:34', 'y:35', 'y:36', 'y:37', 'y:38', 'y:39', 'y:40', 'y:41', 'y:42', 'y:43', 'y:45',
  'y:64', 'y:65', 'y:66', 'y:67', 'y:68', 'y:69', 'y:70', 'y:71', 'y:72', 'y:96', 'y:97', 'y:98', 'y:99', 'y100', 'y101', 'ySFX', 'GM-b', 'PrgU', 'PrgA', 'PrgB', 'PrgC', 'yDr2', 'rDrm', 'kDrm'].map(bankAt);
export const wireBank = (i) => (BANKS[i].label === 'yDr2' ? [127, 0] : [BANKS[i].msb, BANKS[i].lsb]); // as the unit writes it

// ------------------------------------------------------------------ effects
export const FX_BANKS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
const FX_MSB = [56, 81, 82, 83, 89, 90, 91, 80];
/** The effect bank of a bank byte: the bank that sounds of the same number use; A for every other. */
export const fxBankOf = (msb) => ({ 81: 1, 82: 2, 83: 3, 89: 4, 90: 5, 91: 6, 80: 7, 88: 7 })[msb] ?? 0;
export const fxBytes = (bank, n) => [FX_MSB[bank], 0, n];
export const FX_BANK_NAMES = FX_BANKS.map((b, i) => [i, i === 7 ? 'H (own)' : b]);
const fxList = (bank, ctx) => programChoices(null, { count: 128, label: (n) => `${FX_BANKS[bank]}:${three(n + 1)} ${EFFECT_NAMES[bank]?.[n] ?? ctx?.names?.effect?.get?.(`7:${n}`)?.trim?.() ?? ''}`.trim() });
/** The effect a record takes along, as bank and number at `at`; more: how it travels. */
const fxChoice = (at, section, group, more) => [
  { key: 'ownfxbank', label: 'Effect Bank', group, section, offset: at, min: 0, max: 7, options: FX_BANK_NAMES, relayout: true, generator: false, get: (d) => fxBankOf(d[at]), set: (d, v) => { if (fxBankOf(d[at]) !== v) { d[at] = FX_MSB[v]; d[at + 1] = 0; } }, ...more },
  { key: 'ownfx', label: 'Effect Program', group, section, offset: at + 2, min: 0, max: 127, options: fxList(0), generator: false, dynamic: (d, ctx) => ({ options: fxList(fxBankOf(d[at]), ctx) }), ...more },
];
export const EFFECT_TYPES = ['No Effect', 'Hall', 'Ens.Hall', 'ConcertHL', 'Room', 'LargeRoom', 'LiveStage', 'Wet Plate', 'Dry Plate', 'Spring', 'EarlyRef 1', 'EarlyRef 2', 'EarlyRef 3', 'StereoDly', 'CrossDelay', 'Dual Delay',
  'M.TapDly 1', 'M.TapDly 2', 'M.TapDly 3', 'Chorus 1', 'Chorus 2', 'Quad.Cho.', 'XOverCho.', 'Harmo.Cho.', 'Sym.Ensmbl', 'Flanger 1', 'Flanger 2', 'XOverFlngr', 'Exciter', 'Enhancer', 'Distortion', 'OverDrive', 'Phaser 1', 'Phaser 2',
  'Rotary Sp.', 'Auto Pan', 'Tremolo', 'Para.EQ.', 'Cho-Delay', 'Flng-Delay', 'Dly/Hall', 'Dly/Room', 'Dly/Chorus', 'Dly/Flang.', 'Dly/Dist.', 'Dly/OvrDrv', 'Dly/Phaser', 'Dly/Rot.Sp'];
const TYPE_LIST = EFFECT_TYPES.map((t, i) => [i, `${String(i).padStart(2, '0')} ${t}`]);
export const FX = 8; // the effect block after the eight letters of its name
/** An effect type with its starting values: the X5 family's, but Chorus 2, whose wave starts as SIN here. */
export function setType(d, at, e, type) {
  F.setType(d, at, e, type);
  if (type === 20) d[F.place(at, e).rows + 11] = 2;
}
const outPan = (v) => (v === 0 ? 'OFF' : v === 1 ? 'R' : v === 101 ? 'L' : `${String(v - 1).padStart(2, '0')}:${String(101 - v).padStart(2, '0')}`);
/** The parameters of the effect block at `at`: the X5 family's, with this unit's names and change numbers. base: of the record. */
export function effectParams(at, section, base = {}) {
  const block = at + FX;
  return fxParams(block, 0).map((p) => {
    const { no: _no, message: _m, ...q } = p;
    const m = /^fx([12])(type|on|balance2?|v(\d)|source|intensity)$/.exec(p.key);
    const e = m ? Number(m[1]) - 1 : 0;
    const spot = F.place(block, e);
    const row = (d) => F.ROWS[d[spot.type]]?.[Number(m[3]) - 1];
    const own = { ...q, ...base, section, fx: true };
    if (!m) {
      if (p.key === 'fxplacement') return { ...own, options: named('SERIAL', 'PARA.1', 'PARA.2', 'PARA.3'), help: 'Outputs 3 and 4 have a pan each; in PARA.3 levels to left and right', whole: true };
      const out = /^fxout([34])$/.exec(p.key);
      if (out) return { ...own, options: [0, ...list(101, (i) => 101 - i)].map((v) => [v, outPan(v)]), no: () => [0, 9 + Number(out[1])] };
      const level = /^fxlevel(\d)$/.exec(p.key);
      return level ? { ...own, label: ['1-L', '1-R', '2-L', '2-R'][level[1]], no: () => [0, 14 + Number(level[1])] } : own;
    }
    if (m[2] === 'type') {
      return { ...own, options: TYPE_LIST, whole: true, help: 'Sym.Ensmbl and a second modulation effect do not go together: the list leaves out what does not fit',
        dynamic: (d) => ({ options: TYPE_LIST.filter(([t]) => t === d[spot.type] || F.fits(t, d[block + 1 - e])) }), set: (d, v) => { if (d[spot.type] !== v) setType(d, block, e, v); } };
    }
    if (m[2] === 'on') return { ...own, no: () => [0, 10 + e] };
    if (m[2] === 'source') return { ...own, options: named('NONE', 'JS(+Y)', 'JS(-Y)', 'AFTR.T', 'PEDAL1', 'PEDAL2', 'VDA-EG'), no: () => [1 + e, 0] };
    if (m[2] === 'intensity') return { ...own, no: () => [1 + e, 1] };
    if (m[2] === 'balance2') return { ...own, no: () => [1 + e, 3] };
    // an effect with one balance keeps it in both bytes
    if (m[2] === 'balance') return { ...own, no: () => [1 + e, 2], get: (d) => d[spot.balance], set: (d, v) => { d[spot.balance] = v; if (!F.halves(d[spot.type])?.[1]) d[spot.balance + 1] = v; } };
    // a wave travels as its whole byte
    return { ...own, no: (d) => { const r = row(d); return r ? [1 + e, r.at - 5] : null; }, message: (v, d) => (row(d)?.bit ? d[spot.rows + row(d).at] : v) };
  });
}
const FX_NOTE = { note: 'A new type starts from its own values.' };
export const FX_GROUPS = { 'Effect 1': FX_NOTE, 'Effect 2': FX_NOTE };
export const EFFECT_SECTIONS = [{ key: 'effects', label: 'Effect' }];
export const EFFECT_PARAMS = [...nameKeys(8, 'effects'), ...effectParams(0, 'effects'), kept('effects', 37)];

// ------------------------------------------------------------------ programs
export const OSC = 14; // oscillator 1's bytes
export const OSC2 = 72; // oscillator 2's after them
export const isDrums = (d) => d[10] === 2;
const WAVE_LIST = MULTISOUNDS.map((x, i) => [i, `${three(i)} ${x}`]);
export const KIT_LIST = KITS.map((x, i) => [i, `${three(i)} ${x}`]);
const SWITCHES = [['AT', 'attack'], ['DT', 'decay'], ['ST', 'slope'], ['RT', 'release']];
const switches = (offset, group, by) => SWITCHES.map(([l, what], k) => ({
  label: `Sw/Pol(${l})`, group, offset, min: 0, max: 2, options: named('OFF', '+', '-'), help: `Whether the ${by} EG time changes the ${what} time, and which way`,
  get: (d) => ((d[offset] >> k) & 1 ? ((d[offset] >> (k + 4)) & 1 ? 2 : 1) : 0), set: (d, v) => { d[offset] = (d[offset] & ~(0x11 << k)) | (v ? (v === 2 ? 0x11 : 1) << k : 0); },
}));
/** The 83 values of an oscillator in the order of their numbers; start: its first byte. */
export function oscRows(o, start = OSC + OSC2 * o, waves = WAVE_LIST) {
  const at = (n) => start + n;
  const lfo = (n, letter, group) => [
    { label: `${letter}.LFO Wave`, group, offset: at(n), min: 0, max: 5, options: LFO }, { label: `${letter}.LFO Freq`, group, ...u7(at(n + 1)) }, { label: 'LFO Delay', group, ...u7(at(n + 2)) },
    { label: 'LFO FadeIn', group, ...u7(at(n + 3)) }, { label: 'Intensity', group, ...u7(at(n + 4)) },
  ];
  const push = (other, dir) => (d, v) => { const self = at(other === 8 ? 7 : 8); d[self] = v; if ((d[at(other)] - v) * dir < 0) d[at(other)] = v; };
  const eg = (n, group, level) => [['AttackTime', u7], ['AttackLvl', level], ['DecayTime', u7], ['BreakPoint', level], ['SlopeTime', u7], ['SustainLvl', level], ['ReleaseTim', u7]].map(([label, f], i) => ({ label, group, ...f(at(n + i)) }));
  return [
    { label: 'MultiSmpl', group: 'Oscillator', offset: at(0), size: 2, min: 0, max: waves.length - 1, options: waves, dynamic: (d) => (isDrums(d) && !o ? { label: 'Drum Kit', options: KIT_LIST, max: 38 } : {}) },
    { label: 'OSC Octave', group: 'Oscillator', offset: at(2), signed: true, min: -24, max: 12, options: [[-24, "32'"], [-12, "16'"], [0, "8'"], [12, "4'"]], message: (v) => (v + 24) / 12, received: (v) => 12 * Math.max(0, Math.min(3, v)) - 24 },
    { label: 'OSC Level', group: 'Oscillator', ...u7(at(3)) }, { label: 'Key Trans', group: 'Oscillator', ...range(at(4), 12) }, { label: 'Fine Tune', group: 'Oscillator', ...range(at(5), 99) },
    { label: 'PitchSlope', group: 'Oscillator', offset: at(6), signed: true, min: -10, max: 20, format: (v) => `${v > 0 ? '+' : ''}${(v / 10).toFixed(1)}`, help: 'How the keys change the pitch: +1.0 is a semitone a key' },
    // the unit moves the other end along when they would cross
    { label: 'VelWin Btm', group: 'Velocity window', offset: at(7), min: 1, max: 127, get: (d) => d[at(7)], set: push(8, 1) }, { label: 'VelWin Top', group: 'Velocity window', offset: at(8), min: 1, max: 127, get: (d) => d[at(8)], set: push(7, -1) },
    { label: 'DelayStart', group: 'Oscillator', ...u7(at(9)) },
    ...lfo(10, 'P', 'Pitch LFO'),
    { label: 'Intensity', group: 'Pitch EG', ...wide(at(15)) }, { label: 'IntVelSens', group: 'Pitch EG', ...wide(at(16)) }, { label: 'TimeVelSns', group: 'Pitch EG', ...wide(at(17)) },
    { label: 'StartLevel', group: 'Pitch EG', ...wide(at(18)) }, { label: 'AttackTime', group: 'Pitch EG', ...u7(at(19)) }, { label: 'AttackLvl', group: 'Pitch EG', ...wide(at(20)) }, { label: 'DecayTime', group: 'Pitch EG', ...u7(at(21)) },
    { label: 'ReleaseTim', group: 'Pitch EG', ...u7(at(22)) }, { label: 'ReleaseLvl', group: 'Pitch EG', ...wide(at(23)) },
    ...lfo(24, 'F', 'VDF LFO'),
    { label: 'CutoffFreq', group: 'VDF', ...u7(at(29)) }, { label: 'K.TRK Key', group: 'VDF keyboard tracking', ...key(at(30)) }, { label: 'K.TRK Mode', group: 'VDF keyboard tracking', offset: at(31), min: 0, max: 3, options: TRACK },
    { label: 'TRK FcInt', group: 'VDF keyboard tracking', ...wide(at(32)) }, { label: 'TRK EGTime', group: 'VDF keyboard tracking', ...wide(at(33)) }, ...switches(at(34), 'VDF keyboard tracking', 'keyboard'),
    { label: 'Color Int', group: 'VDF', ...u7(at(35)) }, { label: 'Col VelSns', group: 'VDF', ...wide(at(36)) }, { label: 'EG Intensity', group: 'VDF', ...wide(at(37)) },
    { label: 'IntVelSens', group: 'VDF velocity', ...wide(at(38)) }, { label: 'TimeVelSns', group: 'VDF velocity', ...u7(at(39)) }, ...switches(at(40), 'VDF velocity', 'velocity'),
    ...eg(41, 'VDF EG', wide), { label: 'ReleaseLvl', group: 'VDF EG', ...wide(at(48)) },
    ...lfo(49, 'A', 'VDA LFO'),
    { label: 'K.TRK Key', group: 'VDA keyboard tracking', ...key(at(54)) }, { label: 'K.TRK Mode', group: 'VDA keyboard tracking', offset: at(55), min: 0, max: 3, options: TRACK }, { label: 'TRK AmpInt', group: 'VDA keyboard tracking', ...wide(at(56)) },
    { label: 'TRK EGTime', group: 'VDA keyboard tracking', ...wide(at(57)) }, ...switches(at(58), 'VDA keyboard tracking', 'keyboard'),
    { label: 'AmpVelSens', group: 'VDA velocity', ...wide(at(59)) }, { label: 'TimeVelSns', group: 'VDA velocity', ...u7(at(60)) }, ...switches(at(61), 'VDA velocity', 'velocity'),
    ...eg(62, 'VDA EG', u7),
    { label: 'OSC Panpot', group: 'Output', offset: at(69), min: 1, max: 127, format: panText }, { label: 'C SendLvl', group: 'Output', ...u7(at(70)), help: 'To the reverb' }, { label: 'D SendLvl', group: 'Output', ...u7(at(71)), help: 'To the chorus' },
  ].map((p, i) => ({ key: `o${o + 1}p${i}`, section: `osc${o + 1}`, no: () => [1 + o, i], ...p, ...(o ? { dynamic: (d) => (d[10] === 1 ? {} : { hidden: true }) } : {}) }));
}
export const PROGRAM_SECTIONS = [{ key: 'common', label: 'Common' }, { key: 'osc1', label: 'OSC 1' }, { key: 'osc2', label: 'OSC 2' }];
export const PROGRAM_PARAMS = [
  ...nameKeys(10, 'common'),
  { key: 'mode', label: 'OSC Mode', group: 'Oscillators', section: 'common', offset: 10, min: 0, max: 2, options: named('SINGLE', 'DOUBLE', 'DRUMS'), whole: true, relayout: true, get: (d) => d[10], set: (d, v) => { if ((v === 2) !== (d[10] === 2)) d[OSC] = d[OSC + 1] = 0; d[10] = v; } },
  ...fxChoice(11, 'common', 'Effect', { whole: true, help: 'The effect that this program brings along when Global > Effect Follow is on' }),
  ...oscRows(0), ...oscRows(1),
];
const env = (group, times, levels, more = {}) => (ps) => {
  const s = ps[0]?.section;
  const k = (label) => PROGRAM_PARAMS.find((p) => p.section === s && p.group === group && p.label === label)?.key;
  return s ? { times: times.map(k), levels: levels.map((l) => (typeof l === 'string' ? k(l) : l)), start: 0, ...more, ...(more.start ? { start: k(more.start) } : {}) } : false;
};
export const PROGRAM_GROUPS = {
  'Pitch EG': { envelope: env('Pitch EG', ['AttackTime', 'DecayTime', 'ReleaseTim'], ['AttackLvl', 0, 'ReleaseLvl'], { start: 'StartLevel', sustain: 1, bipolar: true }) },
  'VDF EG': { envelope: env('VDF EG', ['AttackTime', 'DecayTime', 'SlopeTime', 'ReleaseTim'], ['AttackLvl', 'BreakPoint', 'SustainLvl', 'ReleaseLvl'], { sustain: 2, bipolar: true }) },
  'VDA EG': { envelope: env('VDA EG', ['AttackTime', 'DecayTime', 'SlopeTime', 'ReleaseTim'], ['AttackLvl', 'BreakPoint', 'SustainLvl', 0], { sustain: 2 }) },
};

// ------------------------------------------------------------------ combinations
export const TIMBRES = 8;
export const timbreAt = (t) => 14 + 14 * t;
const TIMBRE_LIST = TIMBRE_BANKS.map((b, i) => [i, bankLabel(BANKS[b])]);
/** A timbre's bank, as its place in TIMBRE_BANKS. */
export const timbreBank = (d, a) => Math.max(0, TIMBRE_BANKS.indexOf(bankOf(d[a], d[a + 1])));
/** own: { at, list, banks, bankOf, wireBank, soundList } of the N5 family. */
export function timbreParams(t, own = {}) {
  const { list: banks = TIMBRE_LIST, banks: order = TIMBRE_BANKS, bankOf: find = bankOf, wireBank: wire = wireBank, soundList: sounds = soundList } = own;
  const a = own.at ?? timbreAt(t);
  const bank = (d) => Math.max(0, order.indexOf(find(d[a], d[a + 1])));
  const window = (off, other, dir) => ({ get: (d) => d[a + off], set: (d, v) => { d[a + off] = v; if ((d[a + other] - v) * dir < 0) d[a + other] = v; } });
  const rows = [
    { label: 'Bank', group: 'Sound', offset: a, min: 0, max: 74, options: banks, relayout: true, generator: false, get: bank, set: (d, v) => { if (bank(d) !== v) [d[a], d[a + 1]] = wire(order[v]); } },
    { label: 'Program', group: 'Sound', offset: a + 2, min: 0, max: 127, options: soundList(0), generator: false, dynamic: (d, ctx) => ({ options: sounds(order[bank(d)], ctx, d[a + 2]) }) },
    { label: 'Volume', group: 'Sound', ...u7(a + 3) }, { label: 'Panpot', group: 'Sound', ...pan(a + 4) }, { label: 'C SendLevel', group: 'Sound', ...u7(a + 5), help: 'To the reverb' }, { label: 'D SendLevel', group: 'Sound', ...u7(a + 6), help: 'To the chorus' },
    { label: 'Note Btm', group: 'Key and velocity', ...key(a + 7), ...window(7, 8, 1) }, { label: 'Note Top', group: 'Key and velocity', ...key(a + 8), ...window(8, 7, -1) },
    { label: 'Vel Btm', group: 'Key and velocity', offset: a + 9, min: 1, max: 127, ...window(9, 10, 1) }, { label: 'Vel Top', group: 'Key and velocity', offset: a + 10, min: 1, max: 127, ...window(10, 9, -1) },
    { label: 'Transpose', group: 'Pitch', ...range(a + 11, 24) }, { label: 'FineTune', group: 'Pitch', ...range(a + 12, 50) },
    ...['Rx.NoteOn', 'Rx.CtrlChg', 'Rx.PitchBnd', 'Rx.AftrTouch', 'Rx.Damper', 'Rx.Portament'].map((label, i) => ({ label, group: 'MIDI filter', ...bit(a + 13, i), ...(i ? {} : { help: 'OFF: this timbre is silent' }) })),
  ];
  return [...rows.map((p, i) => ({ key: `t${t}p${i}`, section: `t${t}`, timbre: t, no: () => [1 + t, i], ...p })), kept(`t${t}`, a + 13, { shift: 6, bits: 2 })];
}
export const COMBI_SECTIONS = list(TIMBRES, (t) => ({ key: `t${t}`, label: `Timbre ${t + 1}` })).concat({ key: 'effect', label: 'Effect' });
export const COMBI_PARAMS = [
  ...nameKeys(10, 't0'), ...list(TIMBRES, timbreParams).flat(), ...fxChoice(10, 'effect', 'Effect', { whole: true, help: 'The effect that this combination brings along when Global > Effect Follow is on' }), kept('effect', 13),
];

// ------------------------------------------------------------------ drum kits
export const KIT_KEYS = [12, 108];
export const drumAt = (note) => 14 * (note - KIT_KEYS[0]);
const DRUM_LIST = DRUM_SOUNDS.map((x, i) => [i, `${three(i)} ${x}`]);
/** [label, place of 14 bytes, number in a change of a kit (08), address in a modify kit (12), added to the value there]. */
const DRUM_ROWS = [
  ['DrumSample', { offset: 0, size: 2, options: DRUM_LIST }, 0, null, 0], ['D.Smpl Level', { ...u7(4) }, 3, 2, 0], ['Transpose', rel(2), 1, 0, 64], ['FineTune', rel(3), 2, 1, 64], ['Panpot', pan(11), 12, 4, 0],
  ['Assign Mode', { offset: 6, shift: 2, bits: 1, options: named('Single', 'Multi') }, 7, 8, 0], ['Excl.Group', { ...u7(5), format: (v) => (v ? String(v) : 'OFF') }, 4, 3, 0, 'Drums of one group cut each other off'],
  ['Rel.RevSend', u7(12), 13, 5, 0], ['Rel.ChoSend', u7(13), 14, 6, 0], ['Rel.Cutoff', rel(7), 8, 11, 64], ['Rel.Color', rel(8), 9, 12, 64], ['Rel.AttackT', rel(9), 10, 13, 64], ['Rel.DecayT', rel(10), 11, 14, 64],
  ['Rx.NoteOn Sw', bit(6, 0), 5, 10, 0], ['Rx.NoteOff Sw', bit(6, 1), 6, 9, 0],
];
export const KIT_COLUMNS = DRUM_ROWS.map(([label, , , , , help]) => ({ key: label, label, ...(help ? { help } : {}), ...(label === 'Rx.NoteOn Sw' ? { dims: true } : {}) }));
export const drumSound = (d, at) => DRUM_SOUNDS[(d[at] << 8) | d[at + 1]] ?? '?';
/** The relative values of a fixed kit: a list for each of the places 2, 3, 7, 8, 9, 10 of its drums. */
const RELATIVE = [2, 3, 7, 8, 9, 10];
const expand = (s) => s.split(' ').flatMap((r) => { const [v, n = 1] = r.split('x').map(Number); return Array(n).fill(v); });
let columns = null;
const fixedValue = (kit, note, at) => { columns ??= COLUMNS.map(expand); return columns[KIT_VALUES[kit][RELATIVE.indexOf(at)]][note - KIT_KEYS[0]]; };
/** A drum's own value in a kit; own: the records of the two user kits, when known. */
export const kitValue = (kit, note, at, own = null) => (kit < 0 ? null : kit < USER_KITS ? fixedValue(kit, note, at) : own?.[kit - USER_KITS] ? s8(own[kit - USER_KITS][drumAt(note) + at]) : null);
/** The number of the kit that the part at `a` plays, or -1. */
export const kitAt = (d, a) => KIT_PLACES.findIndex(([msb, lsb, n]) => n === d[a + 2] && bankOf(msb, lsb) === bankOf(d[a], d[a + 1]));
/** The kits that the modify kits start from when a whole multi comes in: that of the first part in its mode, else STANDARD. */
export const startKits = (d) => list(MULTI.kitCount, (m) => { const a = list(MULTI.parts, partAt).find((x) => d[x + 7] === m + 2); return a === undefined ? 0 : kitAt(d, a); });
/** The kit that modify kit m of a multi that was read started from: the one of its part; of several the one most like it. */
export function modifiedKit(d, m, own = null) {
  let from = list(MULTI.parts, partAt).filter((a) => d[a + 7] === m + 2).map((a) => kitAt(d, a));
  from = from.length && !from.includes(-1) ? [...new Set(from)] : list(KITS.length, (k) => k);
  if (from.length === 1) return from[0];
  const base = MULTI.kits + SIZE.kit * m;
  const like = from.map((k) => { let n = 0; for (let note = KIT_KEYS[0]; note <= KIT_KEYS[1]; note++) for (const at of RELATIVE) if (kitValue(k, note, at, own) === s8(d[base + drumAt(note) + at])) n++; return n; });
  return from[like.indexOf(Math.max(...like))];
}
/** The drums of a kit whose record starts at `base`; m: the modify kit of a multi (0-3). */
export function drumParams(base, section, m = null, sounds = DRUM_LIST) {
  return list(KIT_KEYS[1] - KIT_KEYS[0] + 1, (i) => KIT_KEYS[0] + i).flatMap((note) => [...DRUM_ROWS.map(([label, how, no, addr, add]) => ({
    key: `${m === null ? 'k' : `m${m}k`}${note}n${no}`, label, group: `${m === null ? '' : `MDrm${m + 1} `}${noteName(note)}`, section, note, column: label, ...how, ...(sounds !== DRUM_LIST && label === 'DrumSample' ? { options: sounds } : {}), offset: base + drumAt(note) + how.offset, generator: m === null,
    ...(m === null ? { no: () => [note, no] } : addr === null ? { readOnly: true, map: m, help: 'Comes with the kit that the part plays' } : { map: m, at: [0x30 + m, note, addr], ...(add ? { relative: how.offset } : {}) }), // relative: the change counts from the kit's own value
  })), kept(section, base + drumAt(note) + 6, { shift: 3, bits: 5 })]);
}
export const KIT_PARAMS = drumParams(0, 'keys');

// ------------------------------------------------------------------ the multi
export const partAt = (n) => SIZE.part * n;
export const CHANNELS = [...list(32, (i) => [i, `${i < 16 ? 'A' : 'B'}${String((i % 16) + 1).padStart(2, '0')}`]), [32, 'OFF']];
export const PART_MODES = named('NORM', 'Drum', 'MDrm1', 'MDrm2', 'MDrm3', 'MDrm4');
export const GM_KIT = [61, 0, 0]; // STANDARD
/** A part goes to another kind of sound: the unit changes the part mode with it, and the sound with the mode. */
export function putSound(d, a, [msb, lsb, n]) {
  d[a] = msb; d[a + 1] = lsb; d[a + 2] = n;
  const kit = playsKit(msb, lsb, n);
  if (kit && !d[a + 7]) d[a + 7] = 1;
  if (!kit) d[a + 7] = 0;
}

/** Fine tune: cents in the record, 256 steps in the message. */
export const fineWire = (v) => (v === 0 ? 128 : v < 0 ? Math.floor((v + 50) * 2.54 + 0.5) : Math.min(255, 128 + Math.ceil(v * 2.54)));
const pair = (v) => [v >> 4, v & 15];
const SOURCES = [['MOD', 42, 0x40], ['BEND', 49, 0x48], ['CAf', 56, 0x50], ['PAf', 63, 0x58], ['AC1', 70, 0x60], ['AC2', 77, 0x68]];
const SOURCE_NAMES = { MOD: 'Modulation', BEND: 'Pitch bend', CAf: 'Channel aftertouch', PAf: 'Poly aftertouch', AC1: 'Assignable controller 1', AC2: 'Assignable controller 2' };
const RX = [['Rx Note On', 5, 0, 0x26], ['Rx Control Change', 5, 1, 0x24], ['Rx Pitch Bend', 5, 2, 0x21], ['Rx Channel Aftertouch', 5, 3, 0x22], ['Rx Hold 1', 5, 4, 0x2d], ['Rx Portamento', 5, 5, 0x2e], ['Rx Program Change', 5, 6, 0x23], ['Rx Poly Aftertouch', 5, 7, 0x25],
  ['Rx RPN', 4, 0, 0x27], ['Rx NRPN', 4, 1, 0x28], ['Rx Modulation', 4, 2, 0x29], ['Rx Volume', 4, 3, 0x2a], ['Rx Panpot', 4, 4, 0x2b], ['Rx Expression', 4, 5, 0x2c], ['Rx Sostenuto', 4, 6, 0x2f], ['Rx Soft Pedal', 4, 7, 0x30]];
/** own: { banks, partBanks, bankOf, wireBank, soundList, putSound, playsKit } of the N5 family. */
export function partParams(n, own = {}) {
  const { banks = BANKS, partBanks = PART_BANKS, soundList: sounds = soundList, putSound: put = putSound, playsKit: plays = playsKit, bankOf: find = bankOf, wireBank: wire = wireBank } = own;
  const a = partAt(n);
  const plus = { wire: (v) => v + 64, unwire: (v) => v - 64 };
  const r = (off) => ({ ...rel(a + off), ...plus });
  const semi = (off) => ({ ...range(a + off, 24), ...plus });
  const u = (off) => u7(a + off);
  const sound = { sound: true, generator: false };
  // gate: the receive switch that also stops this change
  const rows = [
    [0x00, 'Bank', 'Sound', { offset: a, min: 0, max: banks.length - 1, options: partBanks, relayout: true, ...sound, get: (d) => find(d[a], d[a + 1]), set: (d, v) => { if (find(d[a], d[a + 1]) !== v) { const l = banks[v].names; put(d, a, [...wire(v), l && !l[d[a + 2]] ? Math.max(0, l.findIndex(Boolean)) : d[a + 2]]); } } }],
    [0x02, 'Program', 'Sound', { offset: a + 2, min: 0, max: 127, options: sounds(0), relayout: true, ...sound, get: (d) => d[a + 2], set: (d, v) => put(d, a, [d[a], d[a + 1], v]), dynamic: (d, ctx) => ({ options: sounds(find(d[a], d[a + 1]), ctx, d[a + 2]) }) }],
    [0x0a, 'Part Mode', 'Sound', { offset: a + 7, min: 0, max: 5, options: PART_MODES, relayout: true, ...sound, help: 'Drum plays a kit as it is; MDrm1-4 play it with the changes of a modify kit', get: (d) => d[a + 7], set: (d, v) => { const kit = plays(d[a], d[a + 1], d[a + 2]); if (v && !kit) put(d, a, GM_KIT); if (!v && kit) put(d, a, [0, 0, 0]); d[a + 7] = v; } }],
    [0x08, 'MIDI Channel', 'Sound', { offset: a + 3, min: 0, max: 32, options: CHANNELS, help: 'A: MIDI IN; B: the second port, over the computer link' }],
    [0x09, 'MONO/POLY', 'Sound', { offset: a + 6, min: 0, max: 1, options: named('MONO', 'POLY') }],
    [0x10, 'Volume', 'Level', { ...u(10), gate: 0x2a }], [0x11, 'Express', 'Level', { ...u(11), gate: 0x2c }], [0x14, 'Panpot', 'Level', { ...pan(a + 14), gate: 0x2b }], [0x18, 'RevSend', 'Level', u(20)], [0x17, 'ChoSend', 'Level', u(19)], [0x12, 'VelSens Depth', 'Level', u(12)], [0x13, 'VelSensOffset', 'Level', u(13)],
    [0x0b, 'K.Shift', 'Pitch', semi(8)], [0x0c, 'FineTune', 'Pitch', { ...range(a + 9, 50), min: -50, max: 50, two: true, wire: (v) => pair(fineWire(v)) }],
    [0x70, 'Portament Sw', 'Pitch', { offset: a + 84, min: 0, max: 1, options: OFF_ON }], [0x71, 'Portament Time', 'Pitch', u(85)],
    [0x72, 'PEG StartLevel', 'Pitch EG', r(86)], [0x73, 'PEG AttackTime', 'Pitch EG', r(87)], [0x75, 'PEG ReleaseTime', 'Pitch EG', r(88)], [0x74, 'PEG ReleaseLvl', 'Pitch EG', r(89)],
    [0x19, 'Vibrato Frequency', 'Vibrato', r(22)], [0x1a, 'Vibrato Intensity', 'Vibrato', r(23)], [0x1b, 'Vibrato Delay', 'Vibrato', r(24)],
    [0x1c, 'Cutoff Freq', 'Filter and EG', r(25)], [0x1d, 'Color', 'Filter and EG', r(26)], [0x1e, 'EG AttackTime', 'Filter and EG', r(27)], [0x1f, 'EG DecayTime', 'Filter and EG', r(28)], [0x20, 'EG ReleaseTime', 'Filter and EG', r(29)],
    [0x15, 'NoteWin Bottom', 'Key and velocity', key(a + 15)], [0x16, 'NoteWin Top', 'Key and velocity', key(a + 16)], [0x76, 'VeloWin Bottom', 'Key and velocity', u(90)], [0x77, 'VeloWin Top', 'Key and velocity', u(91)],
    ...SOURCES.flatMap(([s, at, addr]) => [['Pitch', semi], ['VDF', r], ['VDA', r], ['LFO Freq', r], ['LFO Pitch', u], ['LFO VDF', u], ['LFO VDA', u]].map(([label, f], i) => [addr + i, `${s} ${label}`, SOURCE_NAMES[s], f(at + i)])),
    [0x3e, 'AC1 Number', SOURCE_NAMES.AC1, { offset: a + 17, min: 0, max: 95, control: 'cc' }], [0x3f, 'AC2 Number', SOURCE_NAMES.AC2, { offset: a + 18, min: 0, max: 95, control: 'cc' }],
    ...NOTES12.map((x, i) => [0x32 + i, `Scale ${x}`, 'Scale', { ...r(30 + i), format: (v) => `${signed(v)} cent` }]),
    ...RX.map(([label, off, shift, addr]) => [addr, label, 'MIDI filter', bit(a + off, shift)]), [0x31, 'Rx Bank Select', 'MIDI filter', { offset: a + 21, min: 0, max: 1, options: OFF_ON }],
  ];
  return rows.map(([addr, label, group, how]) => ({ key: `p${n}a${addr}`, label, group, section: `p${n}`, part: n, at: [1, n, addr], ...how }));
}
/** Whether a receive switch of a part (its address) is off. */
export const rxOff = (d, part, addr) => { const [, off, shift] = RX.find((x) => x[3] === addr); return !((d[partAt(part) + off] >> shift) & 1); };
/** Whether the switch that a change of a part needs is off. */
export const gateShut = (p, d) => !!p.gate && rxOff(d, p.part, p.gate);
export const RX_PROGRAM = 0x23;
const PORTS = named('A (Int)', 'B (Int)', 'C (Ext)');
const C = MULTI.common;
const COMMON_PARAMS = [
  { key: 'tune', label: 'Master Tune', group: 'Master', section: 'master', offset: C, size: 2, bias: 1024, min: -1000, max: 1000, format: (v) => `${v > 0 ? '+' : ''}${(v / 10).toFixed(1)} cent`, at: [0, 0, 0], two: true, wire: (v) => [12, 8, 4, 0].map((s) => ((v + 1024) >> s) & 15) },
  { key: 'volume', label: 'Master Volume', group: 'Master', section: 'master', ...u7(C + 2), at: [0, 0, 4] },
  { key: 'keyshift', label: 'Master K.Shift', group: 'Master', section: 'master', ...range(C + 3, 24), at: [0, 0, 5], wire: (v) => v + 64, unwire: (v) => v - 64 },
  { key: 'balance', label: 'Master Balance', group: 'Master', section: 'master', offset: C + 4, min: 1, max: 127, format: panText, at: [0, 0, 6] },
  ...fxChoice(C + 5, 'effect', 'Effect of the multi', { loads: 'effect', at: [0, 0, 7], help: 'Loads this effect into the multi' }),
  ...list(16, (i) => ({ key: `port${i}`, label: `MIDI Ch. ${i + 1}`, group: 'MIDI channel to port', section: 'ports', offset: C + 8 + i, min: 0, max: 2, options: PORTS, at: [0, 1, i] })),
  ...list(128, (i) => ({ key: `prgport${i}`, label: `Program ${i + 1}`, group: 'PROG TO PORT', section: 'ports', offset: C + 24 + i, min: 0, max: 3, options: [...PORTS, [3, 'Ignore']], at: [0, 2, i], generator: false })),
];
export const MULTI_SECTIONS = [{ key: 'parts', label: 'MIDI channels' }, ...list(MULTI.parts, (n) => ({ key: `p${n}`, label: `Part ${n + 1}` })), { key: 'master', label: 'Master' }, { key: 'effect', label: 'Effect' }, { key: 'mdrm', label: 'Modify kits' }, { key: 'ports', label: 'Ports' }];
export const MULTI_PARAMS = [
  ...list(MULTI.parts, partParams).flat(), ...COMMON_PARAMS,
  ...effectParams(MULTI.effect, 'effect', { effect: true }), kept('effect', MULTI.effect + 37), ...list(8, (i) => kept('effect', MULTI.effect + i)), // the effect's name: on the Effect page
  ...list(MULTI.kitCount, (m) => drumParams(MULTI.kits + SIZE.kit * m, 'mdrm', m)).flat(),
];
export const MULTI_GROUPS = { ...FX_GROUPS, 'MIDI channel to port': { table: true }, 'PROG TO PORT': { table: true, note: 'Used when Global > PRG-PORT is Emulate.' } };

// ------------------------------------------------------------------ global
const COLOR = named('Green', 'Orange');
export const GLOBAL_PARAMS = [
  ['PROGRAM', { ...bit(3, 0) }, 'MEM.PROTECT', 'ON also stops editing programs'], ['COMBINATION', bit(3, 1), 'MEM.PROTECT', 'ON also stops editing combinations'], ['DRUM KIT', bit(3, 2), 'MEM.PROTECT', 'ON also stops editing drum kits'], ['EFFECT', bit(3, 3), 'MEM.PROTECT', 'ON also stops editing effects'],
  ['EXCL.CH', { offset: 2, min: 0, max: 15, options: list(16, (i) => [i, `Ch ${i + 1}`]), relayout: true }, 'MIDI', 'The channel of this editor\'s messages: set the same one on the Connect page afterwards'],
  ['BANKMAP', { offset: 1, min: 0, max: 1, options: named('XG/GS', '05R/W') }, 'MIDI', 'What the bank numbers of MIDI choose'], ['PC/IF BPS', { offset: 0, min: 0, max: 1, options: named('31.25', '38.4') }, 'MIDI', 'The speed of the TO HOST socket: the computer must use the same'],
  ['PRG-PORT', { offset: 3, shift: 5, bits: 1, options: named('Native', 'Emulate') }, 'MIDI'], ['Rx.SW GMOn', bit(5, 0), 'MIDI'], ['Rx.SW GSOn', bit(5, 1), 'MIDI'], ['Rx.SW XGOn', bit(5, 2), 'MIDI'],
  ['FX.FOLLOWPART', { offset: 9, min: 0, max: 32, options: [[0, 'OFF'], ...list(32, (i) => [i + 1, `Part ${i + 1}`])] }, 'Sound', 'The part whose program or combination brings its effect along'], ['BOOT OPTION', { offset: 3, shift: 4, bits: 1, options: named('None', 'Multi1') }, 'Sound', 'What it starts with at power on'],
  ['NOTE', { offset: 6, min: 0, max: 11, options: named(...NOTES12) }, 'TONE button'], ['VEL', { offset: 7, min: 1, max: 127 }, 'TONE button'],
  ['LCD', { offset: 8, min: 0, max: 31, format: (v) => String(v + 1), help: 'Contrast' }, 'Display'], ['COLOR GM', { offset: 4, bits: 1, options: COLOR }, 'Display'], ['COLOR GS', { offset: 4, shift: 1, bits: 1, options: COLOR }, 'Display'], ['COLOR XG', { offset: 4, shift: 2, bits: 1, options: COLOR }, 'Display'],
].map(([label, how, group, help], i) => ({ key: `g${i}`, label, group, section: 'global', ...how, ...(help ? { help } : {}) })).concat(kept('global', 3, { shift: 6, bits: 2 }), kept('global', 4, { shift: 3, bits: 5 }), kept('global', 5, { shift: 3, bits: 5 }));
export const GLOBAL_SECTIONS = [{ key: 'global', label: 'Global' }];
export { SIZE, MULTI, KITS, BANKS, EFFECT_NAMES };
