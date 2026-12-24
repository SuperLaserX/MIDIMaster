// Yamaha VL70-m (V1.11): its voice and system settings as editor data, and the messages for them. Addresses, ranges, couplings and
// texts from its operating system run in the project's interpreter (docs/devices/yamaha-vl70m.md). The VL element is the EX5's
// (yamaha-vl.js), the effects are the MU80's (yamaha-xg-mu.js) with a few differences.
//
// Messages: model 57 in both sound module modes (requests and changes); the unit answers with 57 in VOICE, with 4C in VL-XG.
//
// Object data (the editor's own layout):
//   system: 00-17 00 00 00-17, 18 sound module (0 VOICE, 1 VL-XG), 19 part number (VL-XG)
//   voice:  000 effects: 02 01 00-75 at 000, distortion 03 00 00-11 at 0A0, 03 00 20-25 at 0B8 (as yamaha-xg-mu.js)
//           0E0 part 08 pp 00-73, 160 part 09 pp 00-1C, 180 voice 10 00 00-0E, 190 VL element 20 00 00-0A 6A (1387 bytes)
//           6FB 1: an Internal memory read from a file: of the element only its number and bytes 0A-3C are known

import { YAMAHA, checksum, parseXg, signed, panText, noteText } from './yamaha-xg-core.js';
import { muTables, SWITCH } from './yamaha-xg-mu.js';
import * as MU80 from './yamaha-mu80-data.js';
import { PRESETS, XG_BANKS } from './yamaha-vl70m-data.js';
import { vlParams, vlName, setVlName, ctlName, VL_SECTIONS, VL_SIZE } from './yamaha-vl.js';
import { initVl } from './yamaha-ex-vl.js';

export { VL_SECTIONS, VL_SIZE, vlName, setVlName, YAMAHA };
export const MODEL = 0x57, XG_MODEL = 0x4c;
export const VOICE = 0, VLXG = 1;

// ------------------------------------------------------------------ messages
const dev = (ctx) => (ctx?.deviceId ?? 0) & 15;
export const setMsg = (ctx, addr, bytes) => [0xf0, YAMAHA, 0x10 | dev(ctx), MODEL, ...addr, ...bytes, 0xf7];
export const askBulk = (ctx, addr) => [0xf0, YAMAHA, 0x20 | dev(ctx), MODEL, ...addr, 0xf7];
export const askParam = (ctx, addr) => [0xf0, YAMAHA, 0x30 | dev(ctx), MODEL, ...addr, 0xf7];
export function bulkMsg(ctx, addr, data, model = MODEL) {
  const body = [data.length >> 7, data.length & 127, ...addr, ...data];
  return [0xf0, YAMAHA, dev(ctx), model, ...body, checksum(body), 0xf7];
}
export const isVl = (raw) => raw?.length > 7 && raw[0] === 0xf0 && raw[1] === YAMAHA && (raw[3] === MODEL || raw[3] === XG_MODEL);
/** A bulk dump or parameter change of either model: { bulk, addr, data, model } (a bad checksum, a request: null). */
export function parse(raw) {
  if (!isVl(raw)) return null;
  const r = Array.from(raw);
  r[3] = XG_MODEL;
  const m = parseXg(r);
  return m && { ...m, model: raw[3] };
}
/** The change of the sound module: VOICE with its own message, VL-XG with XG System On. */
export const modeMsg = (ctx, mode) => (mode === VLXG ? [0xf0, YAMAHA, 0x10 | dev(ctx), XG_MODEL, 0, 0, 0x7e, 0, 0xf7] : setMsg(ctx, [0, 0, 0x7e], [1]));
export const isModeChange = (b) => b.length === 9 && b[1] === YAMAHA && (b[2] & 0xf0) === 0x10 && !b[4] && !b[5] && b[6] === 0x7e;

// ------------------------------------------------------------------ places
export const SYSTEM_BYTES = 24, SYSTEM_SIZE = 26, MODE_AT = 24, PART_AT = 25;
export const DIST = 0xa0, PART = 0xe0, PART9 = 0x160, NAME = 0x180, ELEMENT = 0x190;
export const PARTIAL = ELEMENT + VL_SIZE, VOICE_SIZE = PARTIAL + 1;
export const NAME_LEN = 8;
export const modeOf = (ctx) => ctx?.data?.system?.[MODE_AT] ?? VOICE;
export const partOf = (ctx) => ctx?.data?.system?.[PART_AT] ?? 0;
const inXg = (ctx) => modeOf(ctx) === VLXG;

/** The blocks of the current voice, in the order the unit's own dump sends them. mode: only there in that sound module. */
export const BLOCKS = [
  { addr: [8, 0, 0], size: 41, at: PART }, { addr: [8, 0, 0x30], size: 63, at: PART + 0x30 }, { addr: [8, 0, 0x70], size: 4, at: PART + 0x70 },
  { addr: [9, 0, 0], size: 23, at: PART9 }, { addr: [9, 0, 0x17], size: 6, at: PART9 + 0x17, mode: VOICE },
  { addr: [2, 1, 0], size: 14, at: 0 }, { addr: [2, 1, 0x10], size: 6, at: 0x10 }, { addr: [2, 1, 0x20], size: 15, at: 0x20 }, { addr: [2, 1, 0x30], size: 6, at: 0x30 }, { addr: [2, 1, 0x40], size: 33, at: 0x40 }, { addr: [2, 1, 0x70], size: 6, at: 0x70 },
  { addr: [3, 0, 0], size: 18, at: DIST }, { addr: [3, 0, 0x20], size: 6, at: DIST + 0x18 },
  { addr: [0x10, 0, 0], size: 15, at: NAME, mode: VOICE }, { addr: [0x20, 0, 0], size: VL_SIZE, at: ELEMENT },
];
/** An address with the part number the unit has now (08 pp, 09 pp). */
export const onPart = (addr, ctx) => (addr[0] === 8 || addr[0] === 9 ? [addr[0], partOf(ctx), addr[2]] : addr);
/** Where an address of the current voice lies in the data, or -1. */
export function placeOf([h, m, l]) {
  if (h === 0x20) { const o = m * 128 + l; return o < VL_SIZE ? ELEMENT + o : -1; }
  const b = BLOCKS.find((x) => x.addr[0] === h && (h === 8 || h === 9 || x.addr[1] === m) && l >= x.addr[2] && l < x.addr[2] + x.size);
  return b ? b.at + l - b.addr[2] : -1;
}
const addrAt = (o) => {
  if (o >= ELEMENT) return [0x20, (o - ELEMENT) >> 7, (o - ELEMENT) & 127];
  if (o >= NAME) return [0x10, 0, o - NAME];
  if (o >= PART9) return [9, 0, o - PART9];
  if (o >= PART) return [8, 0, o - PART];
  if (o >= DIST + 0x18) return [3, 0, 0x20 + o - DIST - 0x18];
  return o >= DIST ? [3, 0, o - DIST] : [2, 1, o];
};

// the memories: what an Internal (163 bytes) and a Custom (163 bytes and its element) voice keep, in their order
const run = (from, ...at) => at.flatMap((x) => (Array.isArray(x) ? Array.from({ length: x[1] - x[0] + 1 }, (_, i) => from + x[0] + i) : [from + x]));
const PART_KEPT = run(PART, 5, [8, 0x1c], 0x20, 0x21, 0x23, 0x26, 0x4e, 0x50, 0x59, 0x5b, 0x5c, 0x5d, 0x67, 0x68, 0x69, 0x6a, 0x6b, 0x6c, 0x70, 0x71, 0x72, 0x73);
const REST_KEPT = [...run(0, [0, 6], 0x0c, 0x0d, [0x20, 0x25], 0x2c, 0x2d, 0x2e, [0x40, 0x4b], [0x54, 0x5b], 0x5e, 0x5f), ...run(DIST, [0, 6], 0x0b, 0x0c, 0x0f, 0x10), ...run(ELEMENT, [0x0a, 0x3c])];
export const INTERNAL = [...run(NAME, [0, 7], [9, 0x0d]), ...PART_KEPT, ...run(PART9, [0x17, 0x1c]), ...REST_KEPT];
// a Custom memory: more of the part and the effects, nothing of the filter, EG, vibrato and scaling (those take fixed values when it is chosen)
export const CUSTOM = [...run(NAME, [0, 0x0e]), ...run(PART, 5, [8, 0x14], [0x1d, 0x21], [0x23, 0x27], [0x41, 0x51], [0x59, 0x5e], 0x67, 0x68, 0x70),
  ...run(0, [0, 0x0d], [0x10, 0x15], [0x20, 0x2e], [0x30, 0x35], [0x40, 0x5b], 0x5e, 0x5f, [0x70, 0x75]), ...run(DIST, [0, 0x0c], 0x0f, 0x10, [0x18, 0x1d])];
/** Bytes of a memory that the unit always keeps at 7F: the parts of the variation (insertion) and the distortion. */
export const OFF_IN_MEMORY = [0x5b, DIST + 0x0c];
export const MEMORY = { 3: { count: 64, addr: (i) => [0x40, 0, i], places: INTERNAL }, 2: { count: 6, addr: (i) => [0x30, 0, i], element: (i) => [0x31, 0, i], places: CUSTOM } };

// ------------------------------------------------------------------ effects: the MU80's, with this unit's differences
const HELD = { 0x4c: [14], 0x51: [9], 0x53: [9] }; // one value only: 3-BAND EQ Input Mode, AURAL EXCT and COMPRESSOR Dry/Wet
const UNNAMED = { 0x41: [13, 0, 127], 0x42: [13, 0, 127], 0x43: [14, 0, 1], 0x48: [12, 4, 124], 0x14: [10, 0, 2], 0x52: [10, 0, 127], 0x54: [10, 0, 7] };
function effectTypes() {
  const fit = (t) => {
    const more = UNNAMED[t[0]], list = t[5].filter((p) => !HELD[t[0]]?.includes(p[0]));
    if (more && !list.some((p) => p[0] === more[0])) list.push([more[0], `Parameter ${more[0] + 1}`, more[1], -1, more[2], 0]);
    return [...t.slice(0, 5), list, t[6]];
  };
  const E = MU80.EFFECTS;
  return {
    reverb: E.reverb.filter((t) => t[0] !== 0x40).map(fit), chorus: E.chorus.filter((t) => t[0] !== 0x40).map(fit), variation: E.variation.map(fit),
    insertion: E.insertion.filter((t) => t[0]).map(fit),
  };
}
const FX = muTables({ name: 'VL70-m', data: { ...MU80, EFFECTS: effectTypes() }, insertions: 1, insertName: 'Distortion', insertPart: 'Dist Part', eqType5: 'Classic', parts: 16 });
export const { typeOf, loadType, loadInsertion, insType, EFFECT_TYPES } = FX;
export const fxParam = FX.fxParam;
const VARIATION_ON = { insert1Part: DIST + 0x0c, variationPart: 0x5b };
const FX_LABELS = {
  reverbReturn: ['Reverb Return', 'RevRtn'], reverbPan: ['Reverb Pan', 'Rev Pan'], chorusReturn: ['Chorus Return', 'ChoRtn'], chorusPan: ['Chorus Pan', 'Cho Pan'], chorusToReverb: ['Send Chorus to Reverb', 'SendCho~Rev'],
  variationReturn: ['Variation Return', 'VarRtn'], variationPan: ['Variation Pan', 'Var Pan'], variationToReverb: ['Send Variation to Reverb', 'SendVar~Rev'], variationToChorus: ['Send Variation to Chorus', 'SendVar~Cho'],
  variationMode: ['Variation Connection', 'VarConnect'], variationCat: ['After Touch Control', 'AT VarCtrl'], variationAc1: ['AC1 Control', 'AC1VarCtrl'], insert1Cat: ['After Touch Control', 'AT DstCtrl'], insert1Ac1: ['AC1 Control', 'AC1DstCtrl'],
};
// bytes without use here: the unit holds modulation wheel, pitch bend and AC2 control of both effects at one value
const NO_CONTROL = /^(variation|insert1)(Mw|Bend|Ac2)$/;
const onUnit = (label) => `On the unit: ${label}.`;
const effects = FX.PARAMS.effects.filter((p) => p.section !== 'eq' && !NO_CONTROL.test(p.key)).map((p) => {
  const q = { ...p, section: p.section === 'insert1' ? 'distortion' : p.section };
  const at = VARIATION_ON[p.key];
  if (at !== undefined) {
    const label = p.key === 'insert1Part' ? 'Distortion' : 'Variation';
    return { ...q, label: `${label} on the voice`, options: [[127, 'off'], [0, 'on']], control: 'switch', get: (d) => (d[at] === 127 ? 127 : 0), set: (d, v) => { d[at] = v === 127 ? 127 : 0; }, dynamic: undefined, onSwitch: true,
      help: `${label === 'Variation' ? 'Used with the connection INS. ' : ''}${onUnit(label === 'Variation' ? 'VarSend' : 'Dist Part')} Not kept in the memories.` };
  }
  if (p.key === 'insert1Type') return { ...q, help: 'The unit\'s own list has THRU, DISTORTION, OVERDRIVE and 3-BAND EQ; it keeps the others too.' };
  if (p.key === 'variationMode') return { ...q, label: FX_LABELS[p.key][0], options: [[0, 'INS'], [1, 'SYS']], help: `INS: inside the voice\'s signal. SYS: a send effect, as reverb and chorus. ${onUnit('VarConnect')}` };
  return FX_LABELS[p.key] ? { ...q, label: FX_LABELS[p.key][0], help: `${p.help ? `${p.help} ` : ''}${onUnit(FX_LABELS[p.key][1])}` } : q;
});

// ------------------------------------------------------------------ voice and part parameters
const semis = (v) => `${signed(v)} semitones`;
const list = (a) => a.map((t, i) => [i, t]);
const only = (mode) => (_d, ctx) => (modeOf(ctx) === mode ? {} : { hidden: true });
const n3 = (v) => String(v + 1).padStart(3, '0');
const S64 = { format: signed }, NOTE = { format: noteText, control: 'list' }, SEMI = { min: 40, max: 88, format: semis };
const CTL = { min: 0, max: 98, options: Array.from({ length: 99 }, (_, v) => [v, v === 97 ? 'VEL' : ctlName(v)]) };
const NOT_SHOWN = 'The unit keeps this value but has no screen for it (name from Yamaha\'s XG format).';
const HIDDEN = 'Not on the unit\'s screens';

// [address, label, the unit's own label (null: no screen), group, extra]
const VOICE_LIST = [
  [0x10, 0x09, 'Voice Level', 'VoiceLevel', 'Voice', { only: VOICE }],
  [8, 0x05, 'Mono/Poly', 'Mono/Poly', 'Voice', { options: [[0, 'mono'], [1, 'poly']] }],
  [0x10, 0x0a, 'Assign Mode', 'AssignMode', 'Voice', { only: VOICE, options: [[0, 'Botm'], [1, 'Top'], [2, 'Last']], more: 'Which of the held notes sounds: lowest, highest or last.' }],
  [8, 0x0b, 'Volume', 'Volume', 'Mix', {}],
  [8, 0x0e, 'Pan', 'Pan', 'Mix', { format: panText }],
  [8, 0x11, 'Dry Level', 'Dry Level', 'Mix', {}],
  [8, 0x13, 'Reverb Send', 'RevSend', 'Mix', {}],
  [8, 0x12, 'Chorus Send', 'ChoSend', 'Mix', {}],
  [8, 0x14, 'Variation Send', 'VarSend', 'Mix', { more: 'Used with the variation connection SYS.' }],
  [8, 0x08, 'Note Shift', 'NoteSft', 'Pitch and range', SEMI],
  [8, 0x09, 'Detune', 'Detune', 'Pitch and range', { nibbles: 2, min: 0, max: 255, format: (v) => `${v >= 128 ? '+' : ''}${((v - 128) / 10).toFixed(1)} Hz` }],
  [8, 0x0f, 'Note Limit Low', 'NoteLimitL', 'Pitch and range', NOTE],
  [8, 0x10, 'Note Limit High', 'NoteLimitH', 'Pitch and range', NOTE],
  [8, 0x0c, 'Velocity Depth', 'VelSensDpt', 'Pitch and range', {}],
  [8, 0x0d, 'Velocity Offset', 'VelSensOfs', 'Pitch and range', {}],
  [8, 0x67, 'Portamento Sw', 'Porta Sw', 'Portamento', SWITCH],
  [8, 0x68, 'Portamento Time', 'Porta Time', 'Portamento', {}],
  [0x10, 0x0d, 'Portamento Mode', 'Porta Mode', 'Portamento', { only: VOICE, options: [[0, 'Full'], [1, 'Fngr']], more: 'Fngr: only between notes played legato.' }],
];
const TONE_LIST = [
  [8, 0x18, 'Cutoff Frequency', 'CutoffFreq', 'Filter', S64], [8, 0x19, 'Resonance', 'Resonance', 'Filter', S64], [8, 0x71, 'Filter EG Depth', 'FilEG Dept', 'Filter', S64],
  [9, 0x19, 'Cutoff Scaling Break Point', 'CutoffScBP', 'Filter', { only: VOICE, ...NOTE }], [9, 0x1a, 'Cutoff Scaling Depth', 'CutoffScDpt', 'Filter', { only: VOICE, ...S64 }],
  [8, 0x72, 'Bass', 'Bass', 'Filter', S64], [8, 0x73, 'Treble', 'Treble', 'Filter', S64],
  [8, 0x1a, 'Attack Time', 'Attack Time', 'EG', S64], [8, 0x1b, 'Decay Time', 'Decay Time', 'EG', S64], [8, 0x1c, 'Release Time', 'ReleaseTime', 'EG', S64],
  [9, 0x17, 'Level Scaling Break Point', 'AmpLvlScBP', 'EG', { only: VOICE, ...NOTE }], [9, 0x18, 'Level Scaling Depth', 'AmpLvlScDpt', 'EG', { only: VOICE, ...S64 }],
  [8, 0x69, 'Pitch EG Initial Level', 'PEGInitLvl', 'Pitch EG', S64], [8, 0x6a, 'Pitch EG Attack Time', 'PEGAtakTime', 'Pitch EG', S64], [8, 0x6b, 'Pitch EG Release Level', 'PEGReleLvl', 'Pitch EG', S64], [8, 0x6c, 'Pitch EG Release Time', 'PEGReleTime', 'Pitch EG', S64],
  [8, 0x15, 'Vibrato Rate', 'Vib Rate', 'Vibrato', S64], [8, 0x16, 'Vibrato Depth', 'Vib Depth', 'Vibrato', S64], [8, 0x17, 'Vibrato Delay', 'Vib Delay', 'Vibrato', S64],
];
const PAIRS = [['Prs', 'Pressure'], ['Emb', 'Embouchure'], ['Tng', 'Tonguing'], ['Scr', 'Scream'], ['Bnz', 'Breath Noise'], ['Grl', 'Growl'], ['Thr', 'Throat Formant'], ['Hrm', 'Harmonic Enhancer'], ['Dmp', 'Damping'], ['Abs', 'Absorption']];
const CONTROL_LIST = [
  [8, 0x23, 'Pitch Bend Up', 'PB Ctrl', 'Pitch bend', { ...SEMI, more: 'Sets Pitch Bend Down to its mirror.' }], [8, 0x70, 'Pitch Bend Down', 'PB LowCtrl', 'Pitch bend', SEMI], [8, 0x26, 'Pitch Bend Vibrato', 'PBLFO PMod', 'Pitch bend', {}],
  [8, 0x24, 'Pitch Bend Filter Control', null, 'Pitch bend', S64], [8, 0x25, 'Pitch Bend Amplitude Control', null, 'Pitch bend', S64], [8, 0x27, 'Pitch Bend FMod Depth', null, 'Pitch bend', {}],
  [8, 0x20, 'Mod Wheel Vibrato', 'MWLFO PMod', 'Modulation wheel', {}], [8, 0x21, 'Mod Wheel Filter LFO', 'MWLFO FMod', 'Modulation wheel', {}],
  [8, 0x1d, 'Mod Wheel Pitch Control', null, 'Modulation wheel', SEMI], [8, 0x1e, 'Mod Wheel Filter Control', null, 'Modulation wheel', S64], [8, 0x1f, 'Mod Wheel Amplitude Control', null, 'Modulation wheel', S64],
  [8, 0x4e, 'After Touch Filter Control', 'ATFil Ctrl', 'After touch', S64], [8, 0x50, 'After Touch Vibrato', 'ATLFO PMod', 'After touch', {}],
  [8, 0x4d, 'After Touch Pitch Control', null, 'After touch', SEMI], [8, 0x4f, 'After Touch Amplitude Control', null, 'After touch', S64], [8, 0x51, 'After Touch FMod Depth', null, 'After touch', {}],
  [8, 0x59, 'AC1 Controller', 'AC1 CC No.', 'Assignable controller 1', { max: 95, control: 'cc' }], [8, 0x5b, 'AC1 Filter Control', 'AC1FilCtrl', 'Assignable controller 1', S64], [8, 0x5c, 'AC1 Amplitude Control', 'AC1AmpCtrl', 'Assignable controller 1', S64], [8, 0x5d, 'AC1 Vibrato', 'AC1LFOPMod', 'Assignable controller 1', {}],
  [8, 0x5a, 'AC1 Pitch Control', null, 'Assignable controller 1', SEMI], [8, 0x5e, 'AC1 FMod Depth', null, 'Assignable controller 1', {}],
  ...PAIRS.flatMap(([k, name], i) => [
    [9, 3 + i * 2, `${name} Controller`, `${k} CC No.`, 'VL controllers', { only: VLXG, ...CTL }], [9, 4 + i * 2, `${name} Depth`, `${k}CtrlDpt`, 'VL controllers', { only: VLXG, ...S64 }],
  ]),
];
const RECEIVE = ['Pitch Bend', 'Channel After Touch', 'Program Change', 'Control Change', null, 'Note Message', 'RPN', 'NRPN', 'Modulation', 'Volume', 'Pan', 'Expression', 'Hold 1', 'Portamento', null, 'Soft Pedal', 'Bank Select'];
const SCALE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const MIDI_LIST = [
  [9, 0x02, 'Note Filter', 'NoteFilter', 'Receive', { options: [...Array.from({ length: 16 }, (_, v) => [v, `ch${String(v + 1).padStart(2, '0')}`]), [127, 'Thru']], control: 'list', more: 'The channel whose notes are taken; Thru: all that come in.' }],
  [8, 0x04, 'Part Channel', 'Rcv CH', 'Receive', { only: VLXG, options: [...Array.from({ length: 16 }, (_, v) => [v, String(v + 1)]), [127, 'off']], control: 'list' }],
  [8, 0x07, 'Part Mode', null, 'Receive', { max: 5 }],
  ...RECEIVE.map((n, i) => n && [8, 0x30 + i, `Receive ${n}`, null, 'Receive', SWITCH]).filter(Boolean),
  ...SCALE.map((n, i) => [8, 0x41 + i, `Tuning ${n}`, null, 'Scale tuning', { format: (v) => `${signed(v)} cent` }]),
];
const BASE = { 8: PART, 9: PART9, 0x10: NAME };
const hex2 = (v) => v.toString(16).padStart(2, '0');
const spec = (section) => ([h, l, label, own, group, { only: mode, more, ...extra }]) => ({
  key: `v${hex2(h)}_${hex2(l)}`, label, offset: BASE[h] + l, min: 0, max: 127, section, group, addr: [h, 0, l], ...extra,
  ...(mode === undefined ? {} : { dynamic: only(mode), mode }),
  help: [more, own ? onUnit(own) : NOT_SHOWN].filter(Boolean).join(' '),
});

// ------------------------------------------------------------------ choosing a voice and an element
export const BANK_NAMES = ['Pr1', 'Pr2', 'Custom', 'Internal'];
/** The memory banks, by their Bank Select LSB. */
export const CUS = 2, INT = 3;
const COUNT = [128, 128, 6, 64];
const slotNames = (ctx, b) => (i) => (b < 2 ? PRESETS[b][i] : ctx?.names?.voice?.get?.(`${b}:${i}`)) ?? '';
const numbered = (n, name) => Array.from({ length: n }, (_, p) => [p, `${n3(p)} ${name(p)}`.trim()]);
const BANKS_OWN = BANK_NAMES.map((n, l) => [33 * 128 + l, n]);
const BANKS_XG = [...BANKS_OWN.map(([v, n]) => [v, `033/${String(v & 127).padStart(3, '0')} ${n}`]), ...[...XG_BANKS.keys()].map((l) => [81 * 128 + l, `081/${l}`])];
const bankOf = (d) => d[PART + 1] * 128 + d[PART + 2];
/** The bank of VOICE mode a voice comes from (0-3); VL-XG: null outside bank 33. */
export const ownBank = (d, ctx) => (!inXg(ctx) || d[PART + 1] === 33 ? (d[PART + 2] < 4 ? d[PART + 2] : inXg(ctx) ? null : 0) : null);
function voiceList(d, ctx) {
  const own = ownBank(d, ctx);
  if (own !== null) return numbered(COUNT[own], slotNames(ctx, own));
  const names = d[PART + 1] === 81 && XG_BANKS.get(d[PART + 2]);
  return numbered(128, (p) => (names ? names[p] : 'Silence'));
}
const withNow = (options, v, text) => (options.some(([x]) => x === v) ? options : [...options, [v, text]]);
const RELOAD = 'Loads it: the page reads the voice again.';
const CHOICE = [
  { key: 'bank', label: 'Bank', offset: PART + 1, size: 2, min: 0, max: 0x3fff, group: 'Voice', section: 'voice', control: 'list', kind: 'voice', options: BANKS_OWN, get: (d) => bankOf(d), set: (d, v) => { d[PART + 1] = v >> 7; d[PART + 2] = v & 127; },
    dynamic: (d, ctx) => {
      if (!inXg(ctx)) return { get: (e) => 33 * 128 + Math.min(3, e[PART + 2]) }; // the bank MSB does not count
      return { options: withNow(BANKS_XG, bankOf(d), `${String(d[PART + 1]).padStart(3, '0')}/${String(d[PART + 2]).padStart(3, '0')} (silent)`) };
    }, help: RELOAD },
  { key: 'program', label: 'Voice', offset: PART + 3, min: 0, max: 127, group: 'Voice', section: 'voice', control: 'list', kind: 'voice', options: numbered(128, () => ''), dynamic: (d, ctx) => ({ options: withNow(voiceList(d, ctx), d[PART + 3], n3(d[PART + 3])) }), help: RELOAD },
  { key: 'elementBank', label: 'Element Bank', offset: PART9 + 0x1b, min: 0, max: 2, group: 'VL element', section: 'voice', control: 'list', kind: 'element', options: list(BANK_NAMES.slice(0, 3)), dynamic: only(VOICE), mode: VOICE, help: `Whose VL element the voice plays. ${RELOAD}` },
  { key: 'element', label: 'Element', offset: PART9 + 0x1c, min: 0, max: 127, group: 'VL element', section: 'voice', control: 'list', kind: 'element', options: numbered(128, () => ''), mode: VOICE,
    dynamic: (d, ctx) => (inXg(ctx) ? { hidden: true } : { options: withNow(numbered(COUNT[d[PART9 + 0x1b]] ?? 128, slotNames(ctx, d[PART9 + 0x1b])), d[PART9 + 0x1c], n3(d[PART9 + 0x1c])) }), help: `The voice whose VL element this one plays. ${RELOAD}` },
];
const units = (d) => d[NAME + 0x0b], unit = (d) => d[NAME + 0x0c];
const POLY = [
  { key: 'polyUnits', label: 'Poly Expand Units', offset: NAME + 0x0b, min: 0, max: 31, section: 'voice', group: 'Voice', kind: 'poly', control: 'list', options: [[0, 'off'], ...Array.from({ length: 31 }, (_, i) => [i + 1, String(i + 2)])], relayout: true, dynamic: only(VOICE), mode: VOICE,
    get: units, set: (d, v) => { d[NAME + 0x0b] = v; if (unit(d) > v) d[NAME + 0x0c] = v; }, help: `How many VL70-m share the notes. ${onUnit('PolyExpnd, first number')}` },
  { key: 'polyUnit', label: 'Poly Expand This Unit', offset: NAME + 0x0c, min: 0, max: 31, section: 'voice', group: 'Voice', kind: 'poly', control: 'list', options: Array.from({ length: 32 }, (_, i) => [i, String(i + 1)]), mode: VOICE,
    dynamic: (d, ctx) => (inXg(ctx) || !units(d) ? { hidden: true } : { options: Array.from({ length: units(d) + 1 }, (_, i) => [i, String(i + 1)]), max: units(d) }), help: `Which of them this one is. ${onUnit('PolyExpnd, second number')}` },
];
// a note limit takes the other with it (measured)
const LIMITS = { v08_0f: { after: (d, v) => { d[PART + 0x10] = Math.max(d[PART + 0x10], v); } }, v08_10: { after: (d, v) => { d[PART + 0x0f] = Math.min(d[PART + 0x0f], v); } } };
const mirror = { after: (d, v) => { d[PART + 0x70] = 128 - v; } };
const parts = [...CHOICE, ...VOICE_LIST.map(spec('voice')), ...POLY, ...CONTROL_LIST.map(spec('control')), ...TONE_LIST.map(spec('tone')), ...MIDI_LIST.map(spec('midi'))].map((p) => (p.key === 'v08_23' ? { ...p, ...mirror } : { ...p, ...LIMITS[p.key] })).map((p) => (p.help?.endsWith(NOT_SHOWN) && p.section === 'control' ? { ...p, group: HIDDEN } : p));

// the element, with the unit's names for the controllers its panel edits
const KEPT_ELEMENT = [0x0a, 0x3c];
const element = vlParams({ base: ELEMENT, sectionPrefix: '' }).map((p) => {
  const o = p.vl.offset, extra = {};
  // the OS stores a fixed value for most single breakpoint changes (measured: 104 of the 317), so each goes with the whole element (0.5 s)
  if (p.whole) extra.help = 'Between the breakpoints before and after it: the unit keeps it there. Sent with the whole VL element.';
  if (p.label === 'Interpolate Speed') extra.max = 50;
  if (o >= KEPT_ELEMENT[0] && o <= KEPT_ELEMENT[1]) extra.help = 'Kept in every memory.';
  return { ...p, ...extra, kind: 'vl' };
});
export const VOICE_PARAMS = [...parts, ...effects, ...element];
export const SECTIONS = [
  ['voice', 'Voice'], ['control', 'Controllers'], ['tone', 'Filter and EG'], ['midi', 'Receive and tuning'], ['reverb', 'Reverb'], ['chorus', 'Chorus'], ['variation', 'Variation'], ['distortion', 'Distortion'],
  ...VL_SECTIONS.map(([k, l]) => [k, k === 'vlCtrl' ? 'Element controllers' : l]),
];

// ------------------------------------------------------------------ system
const sys = (l, label, own, group, extra = {}) => ({ key: `s${hex2(l)}`, label, offset: l, min: 0, max: 127, group, addr: [0, 0, l], ...extra, help: [extra.help, own ? onUnit(own) : null].filter(Boolean).join(' ') });
const NO_SCREEN = 'No screen on the unit; read from its operating system.';
export const SYSTEM = [
  { key: 'module', label: 'Sound module', offset: MODE_AT, min: 0, max: 1, options: [[VOICE, 'VOICE'], [VLXG, 'VL-XG']], group: 'Sound module', readOnly: true, relayout: true, help: 'The mode the VL70-m was in when it was read. Change it with the button Sound module.' },
  { key: 'part', label: 'Part number', offset: PART_AT, min: 0, max: 15, options: Array.from({ length: 16 }, (_, v) => [v, String(v + 1).padStart(2, '0')]), group: 'Sound module', readOnly: true, dynamic: only(VLXG), help: 'Set on the unit with PART - and PART +.' },
  { ...sys(0, 'Master Tune', 'M.Tune', 'Sound module'), nibbles: 4, max: 0x7ff, min: 0, format: (v) => `${v > 1024 ? '+' : ''}${((v - 1024) / 10).toFixed(1)} cent` },
  sys(4, 'Master Volume', null, 'Sound module', { help: NO_SCREEN }),
  sys(6, 'System Transpose', 'SysTran', 'Sound module', SEMI),
  sys(0x0a, 'Receive Channel', null, 'MIDI', { options: [...Array.from({ length: 16 }, (_, v) => [v, String(v + 1)]), [16, 'all']], control: 'list', dynamic: only(VOICE), help: 'In the sound module VOICE.' }),
  sys(9, 'Transmit Channel', 'TransmitCH', 'MIDI', { options: Array.from({ length: 16 }, (_, v) => [v, String(v + 1)]), control: 'list', help: 'For what a wind controller at the WX input plays.' }),
  sys(7, 'Dump Interval', 'DumpIntrval', 'MIDI', { options: [50, 100, 150, 200, 300].map((ms, v) => [v, `${ms} ms`]), help: 'The pause between the messages of a dump from its panel.' }),
  sys(0x10, 'Breath Mode', 'Breath Mode', 'Breath', { options: list(['BC/WX', 'Velocity', 'Touch EG']), help: 'What blows the voice: a breath or wind controller, the velocity, or after touch.' }),
  sys(0x0b, 'Breath Control', 'Breath Control', 'Breath', { options: list(['BC', 'Exp']) }),
  sys(0x0c, 'Breath Curve', 'Breath Curve', 'Breath', { min: 48, max: 80, format: signed }),
  sys(0x0e, 'Breath Set Lock', 'Breath Set Lock', 'Breath', SWITCH),
  sys(0x0f, 'WX Lip', 'WX Lip', 'Breath', { options: list(['Norm', 'Expd']) }),
  sys(0x0d, 'WX Lip Lock', 'WX LipLock', 'Breath', SWITCH),
  ...[[0x11, 'Velocity Depth', 'Breath from the velocity: how much.'], [0x12, 'Velocity Offset', 'Breath from the velocity: the start.'], [0x13, 'Touch EG Time', 'How fast the breath follows after touch.'],
    [0x14, 'Level Depth, No Touch', 'Touch EG: the level without after touch, from the velocity.'], [0x15, 'Level Offset, No Touch', 'Touch EG: the level without after touch.'],
    [0x16, 'Level Depth, Full Touch', 'Touch EG: the level at full after touch, from the velocity.'], [0x17, 'Level Offset, Full Touch', 'Touch EG: the level at full after touch.']]
    .map(([l, label, help]) => sys(l, label, null, 'Velocity and Touch EG', { help: `${help} ${NO_SCREEN}` })),
];
/** The addresses of the system that the unit changes one by one: [low address, bytes]. */
export const SYSTEM_ADDR = SYSTEM.filter((p) => p.addr).map((p) => [p.addr[2], p.nibbles ?? 1]).sort((a, b) => a[0] - b[0]);
export const systemInit = () => Uint8Array.from([0, 4, 0, 0, 0x7f, 0, 0x40, 2, 0, 0, 0x10, 0, 0x40, 0, 0, 0, 1, 0x30, 0x50, 0x2a, 0x1b, 0x50, 0x25, 0x65, VOICE, 0]);

// ------------------------------------------------------------------ a plain voice
const from = (s) => s.split(' ').flatMap((x) => { const m = /^(\d+)x(..)$/.exec(x); return m ? Array(Number(m[1])).fill(parseInt(m[2], 16)) : [parseInt(x, 16)]; });
// what the unit starts with in VL-XG (its parts, effects and distortion)
const PART_START = from('02 21 00 00 00 01 01 00 40 08 00 64 40 40 40 00 7f 7f 00 28 00 11x40 0a 00 00 42 40 40 00 00 00 7x00 17x01 15x40 00 00 00 40 40 40 00 00 00 10 40 40 40 00 00 00 11 40 40 40 00 00 00 00 00 40 40 40 40 00 7f 00 3e 40 40 40');
export function voiceInit() {
  const d = new Uint8Array(VOICE_SIZE);
  d.set(FX.effectsInit().subarray(0, 0x76), 0);
  d[1] = 0; // reverb HALL 1
  for (const [kind, a, b] of [['reverb', 1, 0], ['chorus', 0x41, 0], ['variation', 5, 0]]) { const at = { reverb: 0, chorus: 0x20, variation: 0x40 }[kind]; d[at] = a; d[at + 1] = b; loadType(kind, typeOf(kind, d), d); }
  d.set([64, 64], 0x0c); d.set([64, 64, 0], 0x2c); d.set([64, 64, 0, 0, 0, 127, 64, 64, 64, 64, 64], 0x56);
  d.set([0x49, 0], DIST); loadInsertion(0, insType(0, d), d); // DISTORTION, off
  d.set([127, 64, 64, 64, 64, 64], DIST + 12);
  d.set(PART_START, PART);
  d.set([1, 0, 127, ...Array(10).fill([0, 64]).flat(), 60, 64, 60, 64, 0, 0], PART9);
  setName(d, 'Init VL');
  d.set([0, 100, 2, 0, 0, 0, 0], NAME + 8);
  d.set(initVl(), ELEMENT);
  for (const [o, v] of [[61, 127], [62, 0], [64, 0], [68, 0], [69, 127]]) d[ELEMENT + o] = v; // reserve bytes
  return d;
}
export const voiceName = (d) => String.fromCharCode(...Array.from(d.subarray(NAME, NAME + NAME_LEN), (c) => (c < 32 || c > 126 ? 32 : c))).trimEnd();
export function setName(d, name) {
  for (let i = 0; i < NAME_LEN; i++) { const c = String(name ?? '').charCodeAt(i); d[NAME + i] = c >= 32 && c <= 126 ? c : 32; }
  return d;
}

// ------------------------------------------------------------------ data and messages
const bytesOf = (d, p) => Array.from(d.subarray(p.offset, p.offset + (p.nibbles || p.size || 1)));
/** The message(s) for one changed parameter (its value already in d). */
export function sendVoiceParam(p, _v, d, ctx) {
  if (p.whole) return bulkMsg(ctx, [0x20, 0, 0], Array.from(d.subarray(ELEMENT, ELEMENT + VL_SIZE)));
  if (p.kind === 'vl') return setMsg(ctx, [0x20, p.vl.offset >> 7, p.vl.offset & 127], bytesOf(d, p));
  if (p.kind === 'voice') return [1, 2, 3].map((l) => setMsg(ctx, onPart([8, 0, l], ctx), [d[PART + l]]));
  if (p.kind === 'element') return [0x1b, 0x1c].map((l) => setMsg(ctx, onPart([9, 0, l], ctx), [d[PART9 + l]]));
  if (p.kind === 'poly') return setMsg(ctx, [0x10, 0, 0x0b], [d[NAME + 0x0b], d[NAME + 0x0c]]);
  if (p.onSwitch) return setMsg(ctx, p.addr, [d[p.offset] === 127 ? 127 : partOf(ctx)]);
  return setMsg(ctx, onPart(p.addr, ctx), bytesOf(d, p));
}
export const sendSystemParam = (p, _v, d, ctx) => setMsg(ctx, p.addr, bytesOf(d, p));
/** Messages that set stretches of the data one value at a time, as single changes. */
export function singles(places, d, ctx) {
  const out = [];
  const pairs = new Set([PART + 9, NAME + 0x0b, 0, 0x20, 0x40, DIST, ...Array.from({ length: 10 }, (_, i) => 0x42 + i * 2), ...element.filter((p) => p.size === 2).map((p) => p.offset)]);
  for (let i = 0; i < places.length; i++) {
    const o = places[i], two = pairs.has(o);
    if (OFF_IN_MEMORY.includes(o)) continue;
    out.push(setMsg(ctx, onPart(addrAt(o), ctx), two ? [d[o], d[o + 1]] : [d[o]]));
    if (two && places[i + 1] === o + 1) i++;
  }
  return out;
}
const withPart = (b, d, ctx) => {
  const bytes = Array.from(d.subarray(b.at, b.at + b.size));
  for (const at of OFF_IN_MEMORY) if (at >= b.at && at < b.at + b.size && bytes[at - b.at] !== 127) bytes[at - b.at] = partOf(ctx);
  return bytes;
};
const blockMsg = (b, d, ctx) => bulkMsg(ctx, onPart(b.addr, ctx), withPart(b, d, ctx));
const blockAt = (at) => BLOCKS.find((b) => b.at === at);
/** The whole voice into what plays now: first the choice of the voice and the element (each loads values of its own), then the rest. */
export function voiceMessages(d, ctx) {
  const own = !inXg(ctx), there = BLOCKS.filter((b) => b.mode === undefined || (b.mode === VOICE && own));
  if (d[PARTIAL]) {
    return own ? [...[0x1b, 0x1c].map((l) => setMsg(ctx, onPart([9, 0, l], ctx), [d[PART9 + l]])), ...singles(INTERNAL.filter((o) => o !== PART9 + 0x1b && o !== PART9 + 0x1c), d, ctx)]
      : singles(INTERNAL.filter((o) => o < PART9 + 0x17 && (o < NAME || o >= ELEMENT)), d, ctx);
  }
  const choice = [blockAt(PART), ...(own ? [blockAt(PART9 + 0x17)] : [])];
  return [...choice, ...there.filter((b) => b !== choice[1])].map((b) => blockMsg(b, d, ctx));
}
/** The voice as a file: every block, for VOICE mode and part 1. */
export const voiceFile = (d, ctx) => (d[PARTIAL] ? [memoryMessage(INT, 0, d, ctx)] : BLOCKS.map((b) => bulkMsg(ctx, b.addr, Array.from(d.subarray(b.at, b.at + b.size)))));
const memoryMessage = (bank, slot, d, ctx) => bulkMsg(ctx, MEMORY[bank].addr(slot), MEMORY[bank].places.map((o) => (OFF_IN_MEMORY.includes(o) ? 127 : d[o])));
/** The voice into a memory: Internal (settings and the element's number) or Custom (with its element). */
export function storeMessages(bank, slot, d, ctx) {
  if (bank === CUS && d[PARTIAL]) throw new Error('This voice came from an Internal memory in a file, without its VL element: send it to the VL70-m and read it back first.');
  return [memoryMessage(bank, slot, d, ctx), ...(bank === CUS ? [bulkMsg(ctx, MEMORY[CUS].element(slot), Array.from(d.subarray(ELEMENT, ELEMENT + VL_SIZE)))] : [])];
}
/** Put messages into a voice's data: { data, count }. Memories (30, 31, 40) count as the voice. */
export function applyVoice(msgs, base) {
  const d = Uint8Array.from(base);
  let count = 0;
  for (const raw of msgs) {
    const m = parse(raw);
    if (!m) continue;
    const h = m.addr[0];
    if (h === 0x40 || h === 0x30) { const l = h === 0x40 ? INTERNAL : CUSTOM; if (m.data.length === l.length) { l.forEach((o, i) => { d[o] = m.data[i] & 127; }); d[PARTIAL] = h === 0x40 ? 1 : 0; if (h === 0x30) d.set([2, m.addr[2]], PART9 + 0x1b); count++; } continue; }
    if (h === 0x31) { if (m.data.length === VL_SIZE) { d.set(m.data, ELEMENT); d[PARTIAL] = 0; count++; } continue; }
    const at = placeOf(m.addr);
    if (at < 0) continue;
    const types = m.bulk ? null : ['reverb', 'chorus', 'variation'].find((_k, i) => at === i * 0x20);
    m.data.forEach((v, i) => { if (at + i < VOICE_SIZE) d[at + i] = v & 127; });
    if (types) { const t = typeOf(types, d); if (t) loadType(types, t, d); } else if (!m.bulk && at === DIST) { const t = insType(0, d); if (t) loadInsertion(0, t, d); }
    if (h === 0x20) d[PARTIAL] = 0;
    count++;
  }
  return { data: d, count };
}
export function applySystem(msgs, base) {
  const d = Uint8Array.from(base);
  let count = 0;
  for (const raw of msgs) {
    const m = parse(raw);
    if (!m || m.addr[0] || m.addr[1] || m.addr[2] >= SYSTEM_BYTES) continue;
    m.data.forEach((v, i) => { if (m.addr[2] + i < SYSTEM_BYTES) d[m.addr[2] + i] = v & 127; });
    count++;
  }
  return { data: d, count };
}
/** The system in single changes (a bulk of it holds places the unit does not change). */
export const systemMessages = (d, ctx) => SYSTEM_ADDR.map(([l, n]) => setMsg(ctx, [0, 0, l], Array.from(d.subarray(l, l + n))));

// ------------------------------------------------------------------ reading: every value one request of its own (8 ms each; a dump of a block takes 1.8 s)
const TWO = new Set([0, 0x20, 0x40, DIST, PART + 9, NAME + 0x0b, ...Array.from({ length: 10 }, (_, i) => 0x42 + i * 2)]);
const FIXED = new Set([...run(PART, 0, 6, 0x22, 0x28, 0x34, 0x3e, [0x52, 0x58], [0x5f, 0x66], 0x6d, 0x6e), PART9, PART9 + 1, NAME + 8, NAME + 0x0e, ...run(0, 0x5c, 0x5d, 0x60), ...run(DIST, 0x0d, 0x0e, 0x11)]);
export const UNUSED = FIXED;
/** [address, place, bytes, mode] of each value of the voice outside the element. */
export const VOICE_READ = BLOCKS.filter((b) => b.at !== ELEMENT).flatMap((b) => {
  const out = [];
  for (let o = b.at; o < b.at + b.size; o++) { if (FIXED.has(o)) continue; const n = TWO.has(o) ? 2 : 1; out.push([[...b.addr.slice(0, 2), b.addr[2] + o - b.at], o, n, b.mode]); o += n - 1; }
  return out;
});
