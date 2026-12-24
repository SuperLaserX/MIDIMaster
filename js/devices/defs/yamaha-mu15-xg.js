// Yamaha MU15 (V1.01): the XG tone generator over MIDI (model 4C): the MU50's (yamaha-mu50-xg.js) with the MU15's own names, kit
// settings, effect start values and ranges, measured on its operating system in the project's H8S interpreter
// (docs/devices/yamaha-mu15.md).
//
// "System" data: 0-6 XG system (00 00 00-06), 7 sound module (the editor's; the MU15 has no message that tells it).

import { xgCore, xgSet, PART_SIZE } from './yamaha-xg-core.js';
import { MODE, TONE, modeOf, otherModes, toneParams, freeReserves } from './yamaha-mu50-xg.js';
import * as data from './yamaha-mu15-data.js';

export * from './yamaha-xg-core.js';
export { MODE, modeOf, moduleMessages, isModuleChange, shareKit } from './yamaha-mu50-xg.js';

export const MODES = [[MODE.XG, 'XG'], [MODE.TG300B, 'TG300B']];
const MODE_AT = 7;
const { SOUNDS, kitOf } = otherModes(data);
export { kitOf };
const sounds = (ctx) => SOUNDS[modeOf(ctx)] ?? null;
const KIT_PROGRAMS = new Set(Object.keys(data.TG_KITS).map(Number));

// ------------------------------------------------------------------ effect parameters
// PitchCng is not in the MU50: names and texts of the MU100R, ranges of the MU15's OS
const PITCH_DELAY = '0.1|3.2|6.4|9.5|12.7|15.8|19.0|22.1|25.3|28.4|31.6|34.7|37.9|41.0|44.2|47.3|50.5|53.6|56.8|59.9|63.1|66.2|69.4|72.5|75.7|78.8|82.0|85.1|88.3|91.4|94.6|97.7|100.9|104.0|107.2|110.3|113.5|116.6|119.8|122.9|126.1|129.2|132.4|135.5|138.6|141.8|144.9|148.1|151.2|154.4|157.5|160.7|163.8|167.0|170.1|173.3|176.4|179.6|182.7|185.9|189.0|192.2|195.3|198.5|201.6|204.8|207.9|211.1|214.2|217.4|220.5|223.7|226.8|230.0|233.1|236.3|239.4|242.6|245.7|248.9|252.0|255.2|258.3|261.5|264.6|267.7|270.9|274.0|277.2|280.3|283.5|286.6|289.8|292.9|296.1|299.2|302.4|305.5|308.7|311.8|315.0|318.1|321.3|324.4|327.6|330.7|333.9|337.0|340.2|343.3|346.5|349.6|352.8|355.9|359.1|362.2|365.4|368.5|371.7|374.8|378.0|381.1|384.3|387.4|390.6|393.7|396.9|400.0'.split('|');
const signed = (v) => (v > 64 ? `+${v - 64}` : String(v - 64));
const panText = (v) => (v === 64 ? 'C' : v < 64 ? `L${64 - v}` : `R${v - 64}`);
const PITCH = {
  0: ['Pitch', { min: 40, max: 88, format: (v) => `${signed(v)} semitones` }],
  1: ['InitDelay', { min: 0, max: 127, format: (v) => `${PITCH_DELAY[v]}ms` }],
  2: ['Fine 1', { min: 14, max: 114, format: (v) => `${signed(v)} cent` }], 3: ['Fine 2', { min: 14, max: 114, format: (v) => `${signed(v)} cent` }],
  4: ['FB Level', { min: 1, max: 127, format: signed }],
  10: ['Pan 1', { min: 1, max: 127, format: panText }], 11: ['Output Level 1', { min: 0, max: 127 }], 12: ['Pan 2', { min: 1, max: 127, format: panText }], 13: ['Output Level 2', { min: 0, max: 127 }],
};
const SWITCHED = { options: [[0, 'Mono'], [1, 'Stereo']] };
/** An effect parameter the MU15 treats in its own way: it holds more of them to their range than the MU50 does. */
function ownFx(kind, type, i, list) {
  const [msb, lsb] = type;
  if (msb === 0x50) {
    if (i === 9) return { label: 'Dry/Wet', panel: false, ...list('dryWet', 1) };
    return PITCH[i] ? { label: PITCH[i][0], panel: false, ...PITCH[i][1] } : null;
  }
  if (msb >= 0x41 && msb <= 0x47) {
    if (i === 10) return { label: 'EQ Mid Frequency', panel: false, ...list('eqMid', 28) };
    if (i === 11) return { label: 'EQ Mid Gain', panel: false, ...list('gain', -12) };
    if (i === 12) return { label: 'EQ Mid Width', panel: false, ...list('width', 10) };
  }
  if (msb === 0x48 && i === 10) return { label: 'Stage', panel: false, min: lsb === 8 ? 3 : 6, max: lsb === 8 ? 5 : 10 };
  if (msb === 0x48 && !lsb && i === 11) return { label: 'Diffusion', panel: false, ...SWITCHED };
  if (msb === 0x4c && i === 14) return { label: 'Input Mode', panel: false, ...SWITCHED };
  return TONE.fxParam(kind, type, i, list);
}
// ------------------------------------------------------------------ the tables
const CORE = xgCore({ data, sounds, ...TONE, fxParam: ownFx });
export const {
  BANK_OPTIONS, EFFECT_TYPES, KITS, PARTS, PART_MODES, drumsInit, effectsInit: typesInit, kitNotes, loadType, partsInit, placeOf, typeOf, voiceName, voiceOptions, BLOCKS, applyMessages, fxParam,
} = CORE;

/** Put a kit's own settings into drum setup s, as the unit does when the kit is chosen (X.loadKit of the shared code: the mode by the bank). */
export const loadKit = (d, s, msb, pgm) => CORE.loadKit(d, s, msb, pgm);
export const loadKitIn = (mode, d, s, msb, pgm) => { if (mode === MODE.TG300B) CORE.loadKit(d, s, 0, KIT_PROGRAMS.has(pgm) ? pgm : 0); else CORE.loadKit(d, s, msb, pgm); };

// what the OS starts with, where it is not the shared tables': "place:value"
const patch = (d, text) => { for (const x of text.split(' ')) { const [k, v] = x.split(':').map(Number); d[k] = v; } return d; };
const XG_EFFECTS = '11:127 43:127 48:48 50:20';
const TG_EFFECTS = '1:1 11:127 43:127 48:48 50:20 77:127';
const TG_PARTS = '0:6 1152:2 1153:0 1158:0 1280:0 1408:0 1536:0 1664:0 1792:0 1920:0';
/** The parts as read. TG300B starts its drum part with the bank MSB 127, and has 0 there once a kit was chosen, for the same kits: 0. */
export function asShown(d, mode) {
  if (mode === MODE.TG300B) for (let p = 0; p < PARTS; p++) if (d[p * PART_SIZE + 7] && d[p * PART_SIZE + 1] === 127) d[p * PART_SIZE + 1] = 0;
  return d;
}
/** The data of an object right after the message for a mode. */
export function startOf(key, mode) {
  if (key === 'system') return systemInit();
  const tg = mode === MODE.TG300B;
  if (key === 'effects') return patch(typesInit(), tg ? TG_EFFECTS : XG_EFFECTS);
  if (key === 'parts') return tg ? patch(partsInit(), TG_PARTS) : partsInit();
  const d = drumsInit();
  if (tg) { loadKitIn(mode, d, 0, 0, 0); loadKitIn(mode, d, 1, 0, 0); }
  return d;
}
export const effectsInit = () => startOf('effects', MODE.XG);

// ------------------------------------------------------------------ the panel's own names for what it can change (Play/Edit + a key)
const PANEL_PART = { 0x08: 'NoteShft', 0x0b: 'Volume', 0x0e: 'Pan', 0x11: 'DryLevel', 0x12: 'ChoSend', 0x13: 'RevSend', 0x14: 'VarSend', 0x15: 'VibRate', 0x16: 'VibDepth', 0x17: 'VibDelay', 0x18: 'Cutoff', 0x19: 'Reso', 0x1a: 'AtckTime', 0x1c: 'RelsTime', 0x35: 'Mute' };
const PANEL_FX = { 0: 'RevType', 0x20: 'ChoType', 0x40: 'VarType', 0x5a: 'VarCnct (INS, SYS)' };
const onPanel = (p, name) => (name ? { ...p, help: `${p.help ? `${p.help} ` : ''}On the unit: ${name}.` } : p);

const { parts, drums } = toneParams(CORE, sounds);
export const SYSTEM_SIZE = 8;
export const systemInit = () => Uint8Array.from([...CORE.systemInit(), MODE.XG]);
export const SYSTEM = [
  {
    key: 'module', label: 'Sound module', offset: MODE_AT, min: 0, max: 1, options: MODES, group: 'Sound module', readOnly: true, relayout: true,
    help: 'The mode the MU15 was in when it was read. Change it with the button Sound module.',
  },
  ...CORE.SYSTEM.map((p) => onPanel(p, p.key === 'tune' ? 'MstrTune' : '')),
];
export const PARAMS = {
  ...CORE.PARAMS, system: SYSTEM, drums,
  // no effect parameter has a page on the MU15, so all of a type's stand in one group
  effects: CORE.PARAMS.effects.map((p) => (/P\d+$/.test(p.key) ? { ...p, dynamic: (d, ctx) => { const v = p.dynamic(d, ctx); return v.hidden ? v : { ...v, group: 'Parameters', help: v.label }; } } : onPanel(p, PANEL_FX[p.offset]))),
  // its note limits do not take each other along, as the MU50's do
  parts: parts.map((p) => (p.kind === 'voice' ? p : onPanel([0x0f, 0x10].includes(p.addr[2]) ? { ...p, after: undefined } : p, PANEL_PART[p.addr[2]]))),
};
export const INIT = { system: systemInit, effects: effectsInit, parts: partsInit, drums: drumsInit };
export const { sendParam } = CORE;

/** An object as bulk dumps, as the unit takes them. */
export function objectMessages(key, d, ctx) {
  const msgs = CORE.objectMessages(key, key === 'system' ? d.subarray(0, MODE_AT) : d, ctx);
  if (key !== 'parts') return msgs;
  // in TG300B a bulk of a part sets its Key Assign to Multi: Single is sent again
  const single = modeOf(ctx) === MODE.TG300B ? Array.from({ length: PARTS }, (_, p) => p).filter((p) => !d[p * PART_SIZE + 6]) : [];
  return [...freeReserves(ctx), ...msgs, ...single.map((p) => xgSet(ctx, [8, p, 6], [0]))];
}

/** Notes that tell the mode: silent in every TG300B kit, with their filter and EG values at 0; in XG these are around 64. Three, in case
 *  one was edited. */
export const MODE_BLOCKS = [[0x31, 14, 0], [0x31, 15, 0], [0x31, 16, 0]];
export const modeOfNote = (bytes) => (bytes.slice(11, 16).every((v) => v === 0) ? MODE.TG300B : MODE.XG);
