// Generalmusic RP200 / RP220 / GRP300: a preset (128 bytes) as parameters, and the SysEx message that carries it. Read from the operating system
// (v1.02) and checked by running it: docs/devices/gem-rp200.md, tests/gem-rp200-emu.test.js.
//
//   F0 2F 30 11 04 04 00 00 nn 00 01 18 <19 groups of 8> cs F7    User preset nn (0-63), sent by the unit and stored by it
//   a group is 7 bytes halved, then a byte with their low bits; 133 bytes of which 128 are the preset; cs: XOR of 2F to the last group

import { noteName } from '../../core/music.js';

const upTo = (n) => Array.from({ length: n }, (_, i) => i), signed = (v) => (v > 0 ? `+${v}` : String(v)), numbered = (list) => list.map((n, i) => [i, `${String(i + 1).padStart(2, '0')} ${n}`]);
export const MAKER = 0x2f, SIZE = 128, PRESETS = 64;

// ------------------------------------------------------------------ the message
const HEAD = [0xf0, MAKER, 0x30, 0x11, 4, 4, 0, 0], AFTER = [0, 1, 0x18], GROUPS = 19, DATA = HEAD.length + 1 + AFTER.length;
export const LENGTH = DATA + GROUPS * 8 + 2;
const xor = (m) => m.reduce((a, b) => a ^ b, 0);
export function buildPreset(d, n) {
  const m = [...HEAD, n & 63, ...AFTER];
  for (const g of upTo(GROUPS)) { let low = 0; for (const j of upTo(7)) { const v = d[g * 7 + j] ?? 0; low |= (v & 1) << j; m.push(v >> 1); } m.push(low); }
  return [...m, xor(m.slice(1)), 0xf7];
}
/** {n, data} of a whole preset message, else null. */
export function parsePreset(raw) {
  if (raw?.length !== LENGTH || HEAD.some((b, i) => raw[i] !== b) || raw[LENGTH - 1] !== 0xf7 || xor(Array.from(raw.slice(1, LENGTH - 1))) || raw[HEAD.length] > 63) return null;
  const data = new Uint8Array(SIZE); for (const i of upTo(SIZE)) { const g = DATA + 8 * Math.floor(i / 7); data[i] = (raw[g + (i % 7)] << 1) | ((raw[g + 7] >> i % 7) & 1); }
  return { n: raw[HEAD.length], data };
}
export const isMaker = (raw) => raw?.[0] === 0xf0 && raw[1] === MAKER;

// ------------------------------------------------------------------ lists, as the unit shows them
export const SOUNDS = ['Grand P1', 'Grand P2', 'Upright', 'RockPian', 'Honky T.', 'ElGrand1', 'ElGrand2', 'Rhodex 1', 'Rhodex 2', 'Wurlitz', 'SynWurli', 'FMPiano1', 'FMPiano2', 'Harpsi 1', 'Harpsi 2', 'Clavinet', 'SynClavi', 'Celesta1', 'Celesta2', 'Harp', 'Vibes 1', 'Vibes 2', 'Marimba', 'Pipe Org', 'PopOrg 1', 'PopOrg 2', 'JazzOrg1', 'JazzOrg2', 'Strings', 'Slow Str', 'MellowSt', 'Choir', 'AtkChoir', 'PadChoir', 'TapPad', 'AtkPad', 'DarkPad', 'IceRain', 'ChimePad', 'NylonGtr', 'SteelGtr', 'JazzGtr', 'StratGtr', 'Ac.Bass', 'RideBass', 'El.Bass', 'Fretless', 'SlapBass', 'Marcato', 'SynChoir', 'ElGrand3', 'Organ3', 'RockPipe', 'PercVox', 'Rhodex 3', 'SynWurli', 'Xylophon', 'Analog', 'Pipe2', 'Clavin20', 'E.Bass2', 'MuteSynt', 'Marcato2', 'Rhodex4'];
export const REVERBS = ['No effect', 'Room 1', 'Stage 1', 'Hall 1', 'Small Room 1', 'Church 1', 'Plate 1', 'Slap 1', 'Concert 1', 'Room 2', 'Stage 2', 'Hall 2', 'Small Room 2', 'Church 2', 'Plate 2', 'Slap 2', 'Concert 2'];
/** Time a reverb type starts with when it is chosen on the unit. */
const REVERB_START = [0, 4, 3, 4, 4, 6, 4, 3, 7, 4, 3, 4, 3, 6, 4, 3, 7];
const depth = ['Depth', 0, 11], rate = ['Rate', 0, 11], delay = ['Delay', 1, 20, (v) => `${25 * v} ms`];
/** name, the two values it starts with, its two settings as [label, min, max, format]. */
export const EFFECTS = [
  ['No effect', [0, 0], []], ['Chorus 1', [11, 1], [depth, rate]], ['Tremolo 1', [11, 3], [depth, rate]], ['Phaser 1', [9, 3], [depth, rate]], ['Flanger', [5, 2], [depth, rate]],
  ['PitchShift', [0, 1], [['Coarse', -12, 12, (v) => `${signed(v)} st`], ['Fine', -10, 10, (v) => `${signed(10 * v)} ct`]]], ['Delay 1', [19, 3], [delay, ['Feedback', 0, 10]]], ['Delay 2', [19, 6], [delay, ['Feedback', 0, 10]]],
  ['Chorus Tremolo', [5, 7], [depth, rate]], ['Rotary', [6, 0], [['Speed', 1, 11], ['Filter', 0, 10]]], ['Ensemble 1', [9, 2], [depth, rate]], ['Ensemble 2', [9, 2], [depth, rate]], ['Chorus 2', [4, 11], [depth, rate]],
  ['Tremolo 2', [11, 5], [depth, rate]], ['Phaser 2', [10, 5], [depth, rate]], ['Phaser Tremolo', [5, 0], [depth, rate]], ['Chorus Delay', [11, 6], [depth, delay]],
].map(([name, start, settings]) => ({ name, start, settings }));
export const EQS = ['Flat', 'Brillance', 'Presence', 'Bass Boost', 'Exciter', 'Warm', 'Combo', 'Orchestra'];
export const TUNINGS = ['Equal', 'Piano 1', 'Piano 2', 'Meantone', 'Kirnberger', 'User'];
export const BUTTONS = ['Piano', 'El. Piano', 'Keyboard', 'Organ', 'Strings', 'Choir/Pad', 'Guitar', 'Vibes'];
/** The panel's name of a preset place: a sound group button, then 1 to 8. */
export const placeLabel = (n) => `${BUTTONS[n >> 3]} ${(n & 7) + 1}`;

// ------------------------------------------------------------------ names and the start preset
const AT = { mode: 0, detune: 9, detuneSplit: 10, whawha: 11, layerDelay: 12, lowTop: 14, highFrom: 15, eq: 25, name: 27, reverb: 44, effect: 45, reverbTime: 46, a: 47, on: 49, tuning: 66, damper: 67 };
export const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789,._`!/?<>-$* ', NAME_LENGTH = 16;
export const nameOf = (d) => String.fromCharCode(...d.slice(AT.name, AT.name + NAME_LENGTH)).replace(/[^ -~]/g, ' ').trimEnd();
export function putName(d, name) { const s = [...String(name ?? '').toUpperCase()].map((c) => (CHARS.includes(c) ? c : ' ')).join('').slice(0, NAME_LENGTH).padEnd(NAME_LENGTH); for (const i of upTo(NAME_LENGTH)) d[AT.name + i] = s.charCodeAt(i); d[AT.name + NAME_LENGTH] = 0; return d; }
export const typeOf = (d) => (d[AT.effect] < EFFECTS.length ? d[AT.effect] : 0);
const reverbOf = (d) => (d[AT.reverb] < REVERBS.length ? d[AT.reverb] : 0);
const SPLIT = 54;
/** Our own start: the first piano with a room. */
export function init() {
  const d = new Uint8Array(SIZE); d.set([1, 28, 43], 1); d.set([21, SPLIT - 1, SPLIT, 108], 13); d.set([127, 90, 100], 21);
  putName(d, 'Init'); d.set([1, 0, REVERB_START[1], 0, 0, 0x10], AT.reverb); d.set([0, 40, 0, 40, 0, 0], 58); d[AT.damper] = 3; d.fill(255, 72); return d;
}

// ------------------------------------------------------------------ parameters
export const PARTS = [['main', 'Main'], ['layer', 'Layer'], ['split', 'Split']];
/** Is part k heard: Layer and Split only in their own mode. */
export const plays = (d, k) => k === 0 || d[AT.mode] === k;
const G = { preset: 'Preset', reverb: 'Reverb', effect: 'Effect' };
export const LAYOUT = [G.preset, ...PARTS.map((p) => p[1]), G.reverb, G.effect];
const OFF_ON = [[0, 'Off'], [1, 'On']];
const bit = (offset, k) => ({ offset, options: OFF_ON, control: 'switch', get: (d) => (d[offset] >> k) & 1, set: (d, v) => { d[offset] = (d[offset] & ~(1 << k)) | (v << k); } });
/** Detune: the unit's panel writes both bytes and reads the one of the mode. */
const detune = (offset) => ({ label: 'Detune', offset, min: 0, max: 12, format: (v) => `${v} ct`, set: (d, v) => { d[AT.detune] = d[AT.detuneSplit] = v; } });
const part = ([key, group], k) => [
  { key: 'sound', label: 'Sound', offset: 1 + k, options: numbered(SOUNDS), get: (d) => (d[1 + k] < 64 ? d[1 + k] : 0) },
  { key: 'volume', label: 'Volume', offset: 21 + k, min: 0, max: 127, control: 'fader', ...(k ? {} : { cc: 7 }) },
  { key: 'reverb', label: 'Reverb send', offset: 59 + 2 * k, min: 0, max: 127, ...(k ? {} : { cc: 91 }) },
  { key: 'effect', label: 'Effect send', offset: 58 + 2 * k, min: 0, max: 127, ...(k ? {} : { cc: 93 }) },
  { key: 'transpose', label: 'Transpose', offset: 17 + k, signed: true, min: -24, max: 24, format: signed, help: 'Semitones' },
  ...(k ? [{ key: 'detune', ...detune(k === 1 ? AT.detune : AT.detuneSplit), help: 'Cents against Main' }] : []),
  ...(k === 1 ? [{ key: 'delay', label: 'Delay', offset: AT.layerDelay, min: 0, max: 100, format: (v) => `${8 * v} ms`, help: 'The layer starts this much later' }] : []),
  { key: 'damper', label: 'Damper pedal', ...bit(AT.damper, k) },
  { key: 'whawha', label: 'Auto whawha', ...bit(AT.whawha, k) },
].map((p) => ({ ...p, key: `${key}.${p.key}`, group, ...(k ? { dynamic: (d) => ({ hidden: !plays(d, k) }) } : {}) }));
const s8 = (v) => (v > 127 ? v - 256 : v);
const setting = (w) => ({
  key: w ? 'effectB' : 'effectA', label: w ? 'Setting 2' : 'Setting 1', group: G.effect, offset: AT.a + w, signed: true, min: -12, max: 20,
  get: (d) => { const x = EFFECTS[typeOf(d)].settings[w]; return x ? Math.max(x[1], Math.min(x[2], s8(d[AT.a + w]))) : 0; },
  dynamic: (d) => { const x = EFFECTS[typeOf(d)].settings[w]; return x ? { label: x[0], min: x[1], max: x[2], format: x[3] ?? String } : { hidden: true }; },
});
export const PARAMS = [
  { key: 'mode', label: 'Mode', group: G.preset, offset: AT.mode, options: [[0, 'Single'], [1, 'Layer'], [2, 'Split']], get: (d) => (d[AT.mode] < 3 ? d[AT.mode] : 0), relayout: true },
  { key: 'splitPoint', label: 'Split point', group: G.preset, offset: AT.highFrom, min: 22, max: 108, format: noteName, set: (d, v) => { d[AT.highFrom] = v; d[AT.lowTop] = v - 1; }, help: 'The lowest key of Main. Split plays below it', dynamic: (d) => ({ hidden: !plays(d, 2) }) },
  { key: 'eq', label: 'Equalizer', group: G.preset, offset: AT.eq, options: EQS.map((n, i) => [i, n]), get: (d) => (d[AT.eq] < 8 ? d[AT.eq] : 0) },
  { key: 'tuning', label: 'Microtuning', group: G.preset, offset: AT.tuning, options: TUNINGS.map((n, i) => [i, n]), get: (d) => (d[AT.tuning] < 6 ? d[AT.tuning] : 0), help: 'User: the tuning made on the unit' },
  ...PARTS.flatMap(part),
  { key: 'reverbType', label: 'Type', group: G.reverb, offset: AT.reverb, options: REVERBS.map((n, i) => [i, n]), get: reverbOf, set: (d, v) => { d[AT.reverb] = v; d[AT.reverbTime] = REVERB_START[v]; d[AT.on] = (d[AT.on] & 0x0f) | (v ? 0x10 : 0); }, relayout: true },
  { key: 'reverbTime', label: 'Time', group: G.reverb, offset: AT.reverbTime, min: 0, max: 19, format: (v) => (v ? ((v + 1) / 2).toFixed(1) : '0'), dynamic: (d) => ({ hidden: !reverbOf(d) }) },
  { key: 'effectType', label: 'Type', group: G.effect, offset: AT.effect, options: EFFECTS.map((x, i) => [i, x.name]), get: typeOf, set: (d, v) => { d[AT.effect] = v; d.set(EFFECTS[v].start, AT.a); d[AT.on] = (d[AT.on] & 0xf0) | (v ? 1 : 0); }, relayout: true },
  setting(0), setting(1),
];
