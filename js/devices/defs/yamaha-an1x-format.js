// Yamaha AN1x (OS 1.04): a voice, a step pattern and the system settings as editor data, and the messages for them (docs/devices/yamaha-an1x.md).
//   voice:   1942 bytes, the unit's own voice memory: common 0-103, the Free EG's four tracks at 104 (192 points of two bytes each),
//            scene 1 at 1640, scene 2 at 1756 (116 each), the voice's step pattern at 1872 (70)
//   pattern: 70 bytes; system: 28 bytes
// Values of two bytes are 7 bits each, high first.

import * as D from './yamaha-an1x-data.js';
import { programList } from '../generic/program-list.js';

export const YAMAHA = 0x43, MODEL = 0x5c, NAME_LEN = 10;
export const COMMON_SIZE = 104, POINTS = 192, TRACK_SIZE = 2 * POINTS, FEG = COMMON_SIZE, HEAD_SIZE = COMMON_SIZE + 4 * TRACK_SIZE, SCENE_SIZE = 116, SEQ_SIZE = 70, SYSTEM_SIZE = 28;
export const SCENE = [HEAD_SIZE, HEAD_SIZE + SCENE_SIZE], SEQ = HEAD_SIZE + 2 * SCENE_SIZE, VOICE_SIZE = SEQ + SEQ_SIZE;
export const CATEGORY = 10, SCENE_SELECT = 11, LAYER = 12, VARI = 0x1a, DELAY = 0x30, REVERB = 0x40, ARP_SEQ = 0x51, ARP_TYPE = 0x52, KBD_MODE = 0x53, HOLD = 0x54, ALGORITHM = 0x0f, WAVE1 = 0x17, MTX = 0x44;
/** The blocks a voice in the edit buffer is made of: [address, place in the voice, bytes]. */
export const BLOCKS = [[[0x10, 0, 0], 0, HEAD_SIZE], [[0x10, 0x10, 0], SCENE[0], SCENE_SIZE], [[0x10, 0x11, 0], SCENE[1], SCENE_SIZE], [[0x10, 0x0e, 0], SEQ, SEQ_SIZE]];
const SIZES = { system: SYSTEM_SIZE, pattern: SEQ_SIZE, voice: VOICE_SIZE };
export const addressOf = { system: () => [0, 0, 0], pattern: (n) => [1, n, 0], voice: (n) => [0x11, n, 0] };

// ------------------------------------------------------------------ messages
const dev = (ctx) => (ctx?.deviceId ?? 0) & 15;
/** The four Free EG tracks' scene switches, two bytes apart. */
export const FEG_SCENE = 0x61;
export const askDump = (ctx, a) => [0xf0, YAMAHA, 0x20 | dev(ctx), MODEL, ...a, 0xf7];
export const change = (ctx, a, bytes) => [0xf0, YAMAHA, 0x10 | dev(ctx), MODEL, ...a, ...bytes, 0xf7];
export function dumpMsg(ctx, a, data) {
  const body = [data.length >> 7, data.length & 127, ...a, ...Array.from(data, (b) => b & 127)];
  return [0xf0, YAMAHA, dev(ctx), MODEL, ...body, -body.reduce((x, y) => x + y, 0) & 127, 0xf7];
}
/** A dump taken apart: { kind: 'system' | 'pattern' | 'voice' | 'edit' | 'control', no, at (its place in the voice, 'edit'), data }; null: another message, a wrong length or checksum. */
export function parseDump(raw) {
  if (raw?.[0] !== 0xf0 || raw[1] !== YAMAHA || (raw[2] & 0xf0) !== 0 || raw[3] !== MODEL || raw.at(-1) !== 0xf7) return null;
  const n = raw[4] * 128 + raw[5], [h, m, l] = [raw[6], raw[7], raw[8]];
  if (raw.length !== n + 11 || l !== 0) return null;
  let sum = 0;
  for (let i = 4; i < raw.length - 1; i++) { if (raw[i] > 127) return null; sum += raw[i]; }
  if (sum & 127) return null;
  const data = Uint8Array.from(raw.slice(9, 9 + n)), is = (kind, more = {}) => (n === (SIZES[kind] ?? more.size) ? { kind, no: 0, at: 0, data, ...more } : null);
  if (h === 0 && m === 0) return is('system');
  if (h === 1) return is('pattern', { no: m });
  if (h === 0x11) return is('voice', { no: m });
  if (h !== 0x10) return null;
  if (m === 0x12) return is('control', { size: 68 });
  const b = BLOCKS.find(([a]) => a[1] === m);
  return b ? is('edit', { size: b[2], at: b[1] }) : null;
}
/** A parameter change: { system: true, at } or { at } (its place in the voice; -1 the scene control mix), bytes. */
export function parseChange(raw) {
  if (raw?.[0] !== 0xf0 || raw[1] !== YAMAHA || (raw[2] & 0xf0) !== 0x10 || raw[3] !== MODEL || raw.length < 9 || raw.length > 10 || raw.at(-1) !== 0xf7) return null;
  const [h, m, l] = [raw[4], raw[5], raw[6]], bytes = Array.from(raw.slice(7, -1));
  if (h === 0 && m === 0) return l + bytes.length <= SYSTEM_SIZE ? { system: true, at: l, bytes } : null;
  if (h !== 0x10) return null;
  if (m === 0x12) return { at: -1, bytes };
  const b = BLOCKS.find(([a]) => a[1] === m);
  return b && l + bytes.length <= Math.min(b[2], COMMON_SIZE + SCENE_SIZE) ? { at: b[1] + l, bytes } : null;
}
/** The address of byte at of a voice (not a point of the Free EG: those go in a dump only). */
export function addressAt(at) {
  const b = BLOCKS.findLast(([, from]) => at >= from);
  return [b[0][0], b[0][1], at - b[1]];
}
/** The whole voice into the edit buffer: its four blocks. */
export const editDumps = (ctx, d) => settleTracks(d) && BLOCKS.map(([a, at, n]) => dumpMsg(ctx, a, d.subarray(at, at + n)));

/** ms from the start of a message until the unit takes the next one: it forgets a request that comes while it answers one, and an effect type keeps it busy. */
export function gapAfter(b) {
  if (b[0] >= 0xc0 && b[0] < 0xd0) return 120; // a voice is chosen: a request within 50 ms goes unanswered
  if (b[0] !== 0xf0 || b[1] !== YAMAHA || b[3] !== MODEL) return 0;
  const wire = Math.ceil(b.length * 0.32), kind = b[2] & 0xf0;
  if (kind === 0x20) return wire + (b[4] === 0x11 ? 800 : b[4] === 0x10 && b[5] === 0 ? 700 : 160);
  if (kind === 0x10) return wire + (b[4] !== 0x10 ? 10 : b[5] === 0 && [VARI, DELAY, REVERB].includes(b[6]) ? 100 : (b[5] === 0 && (b[6] === LAYER || (b[6] >= FEG_SCENE - 1 && b[6] < COMMON_SIZE))) || ((b[5] & 0x7e) === 0x10 && b[6] >= MTX) ? 30 : 8);
  return wire + 30;
}

// ------------------------------------------------------------------ parameters
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (v) => `${NOTES[v % 12]}${Math.floor(v / 12) - 2}`;
const plus = (v) => (v > 0 ? `+${v}` : String(v));
const list = (names, from = 0) => names.map((n, i) => [from + i, n]);
const range = (a, b, f = String) => Array.from({ length: b - a + 1 }, (_, i) => [a + i, f(a + i)]);
const two = (at, bias = 0) => ({ size: 2, get: (d) => d[at] * 128 + d[at + 1] - bias, set: (d, v) => { d[at] = (v + bias) >> 7; d[at + 1] = (v + bias) & 127; } });
const SIGNED = { bias: 64, min: -64, max: 63, format: plus };
const AMOUNT = { min: 0, max: 127 };
const NOTE = { options: range(0, 127, noteName) };
const p = (key, label, group, offset, more = {}) => ({ key, label, group, offset, size: 1, ...more });
const inSection = (section, params) => params.map((x) => ({ ...x, section }));

const controller = (v) => (v === 0 ? 'off' : v === 96 ? 'Aftertouch' : D.CONTROLLERS[v] ? `CC ${v} ${D.CONTROLLERS[v]}` : `CC ${v}`);
const CONTROLLER = { options: range(0, 96, controller), control: 'list' };
const DEVICES = ['Aftertouch', 'Pitch Bend', 'Key Track', 'Velocity', 'Random', 'Modulation Wheel', 'Foot Volume', 'Foot Controller', 'Foot Switch', 'Ribbon X', 'Ribbon Z', ...Array.from({ length: 8 }, (_, i) => `Knob ${i + 1}`)];
/** Sources of the control matrix: controller numbers, then what the unit names by itself. */
const SOURCE = { options: range(0, 114, (v) => (v < 96 ? controller(v) : DEVICES[v - 96])), control: 'list' };

/** The settings of an effect: what they are follows its type. */
function effect(prefix, group, typeAt, at, n, types) {
  return [
    p(`${prefix}type`, 'Type', group, typeAt, { options: list(types.map((t) => t[0])), relayout: true }),
    ...Array.from({ length: n }, (_, i) => {
      const view = (d) => { const s = types[d[typeAt]]?.[1][i]; if (!s) return { hidden: true }; const [min, max, f] = D.KINDS[s[1]]; return Array.isArray(f) ? { label: s[0], options: list(f, min), min, max } : { label: s[0], min, max, format: f }; };
      return p(`${prefix}${i + 1}`, `${group} setting ${i + 1}`, group, at + 2 * i, { ...two(at + 2 * i), min: 0, max: 6599, dynamic: view });
    }),
  ];
}
/** Our own start values of an effect type (the unit loads its own when a type is chosen, and the page reads them). */
export function effectStart(d, typeAt) {
  const [types, at] = typeAt === VARI ? [D.VARIATIONS, 0x1c] : typeAt === DELAY ? [D.DELAYS, 0x32] : [D.REVERBS, 0x42];
  d.fill(0, at, at + (typeAt === VARI ? 12 : 14)); // what a type does not use is 0
  (types[d[typeAt]]?.[1] ?? []).forEach(([, k], i) => {
    const [min, max] = D.KINDS[k], v = { hz: 6, fb: 99, db: 64, semi: 24, cent: 50, pan: 64, diff: 64, hpf: 0, lpf: 60, dly: 2499, dly3: 2499, ini: 199, ini10: 199, er: 64, time: 17, ref: 4, damp: 7 }[k] ?? Math.round((min + max) / 2);
    d[at + 2 * i] = v >> 7; d[at + 2 * i + 1] = v & 127;
  });
}

const isSeq = (d) => d[ARP_SEQ] === 1, picks = (d) => isSeq(d) && d[KBD_MODE] >= 2;
/** What the unit makes of the arpeggio settings when the kind or the keyboard mode changes. */
function fixArp(d) {
  if (!isSeq(d)) { d[KBD_MODE] = Math.min(1, d[KBD_MODE]); d[ARP_TYPE] = Math.min(D.ARPEGGIOS.length - 1, d[ARP_TYPE]); }
  if (!picks(d)) d[HOLD] = Math.min(1, d[HOLD]);
}
const setting = (at, fix) => ({ get: (d) => d[at], set: (d, v) => { d[at] = v; fix(d); } });
const lengthText = (v) => (v < 10 ? `${{ 2: '1/2', 3: '1', 4: '3/2', 5: '2', 6: '3', 7: '4', 8: '6', 9: '8' }[v]} bar` : `${(v <= 80 ? v / 10 : 8 + (v - 80) / 2).toFixed(1)} s`);
/** Seconds of the Free EG's length; null: bars. */
export const lengthSeconds = (v) => (v < 10 ? null : v <= 80 ? v / 10 : 8 + (v - 80) / 2);
export const trackAt = (t) => FEG + t * TRACK_SIZE;
export const getPoint = (d, t, i) => d[trackAt(t) + 2 * i] * 128 + d[trackAt(t) + 2 * i + 1];
export const setPoint = (d, t, i, v) => { const x = Math.max(0, Math.min(255, Math.round(v))); d[trackAt(t) + 2 * i] = x >> 7; d[trackAt(t) + 2 * i + 1] = x & 127; };
/** Curves drawn and not yet in the voice: voice data -> { track, points }. */
export const DRAWN = new WeakMap();
const curveHash = (d, t) => { let h = 7; for (let i = trackAt(t); i < trackAt(t + 1); i++) h = (h * 31 + d[i]) % 1000003; return h; };

const COMMON = [
  ...inSection('voice', [
    p('cat', 'Category', 'Voice', CATEGORY, { options: list(D.CATEGORIES.map(([a, b]) => (a === '--' ? b : `${a} ${b}`))), control: 'list' }),
    p('scene', 'Scene', 'Voice', SCENE_SELECT, { options: list(['Scene 1', 'Scene 2', 'Scene Control'], 1), help: 'Which scene plays. Scene Control: the controller set in System moves between the two.' }),
    p('tempo', 'Tempo', 'Voice', 0x10, { ...two(0x10), min: 39, max: 240, control: 'number', format: (v) => (v === 39 ? 'MIDI clock' : String(v)), help: '39 follows the MIDI clock; 40-240 beats a minute.' }),
    p('porta', 'Portamento', 'Voice', 0x13, { options: list(['off', 'on']), control: 'switch' }),
    p('layer', 'Layer Mode', 'Layer', LAYER, { options: list(D.LAYERS), relayout: true }), p('pan', 'Layer Pan', 'Layer', 0x0d, { options: list(['off', 'alternate', 'random']) }),
    p('sep', 'Separation', 'Layer', 0x0e, { min: 0, max: 32 }), p('det', 'Unison Detune', 'Layer', 0x0f, { min: 1, max: 32 }), p('split', 'Split Point', 'Layer', 0x12, NOTE),
    ...[0, 1].flatMap((i) => [
      p(`cm${i}s`, `Source ${i + 1}`, 'Common control matrix', 0x14 + 3 * i, SOURCE), p(`cm${i}p`, `Parameter ${i + 1}`, 'Common control matrix', 0x15 + 3 * i, { options: list(D.COMMON_MATRIX) }), p(`cm${i}d`, `Depth ${i + 1}`, 'Common control matrix', 0x16 + 3 * i, SIGNED),
    ]),
  ]),
  ...inSection('fx', [
    ...effect('v', 'Variation', VARI, 0x1c, 6, D.VARIATIONS),
    ...[1, 2].map((s) => p(`s${s}wet`, `Dry:Wet, scene ${s}`, 'Variation', SCENE[s - 1] + 0x42, { min: 1, max: 127, dynamic: (d) => {
      const kind = D.VARIATIONS[d[VARI]]?.[2];
      if (kind) return { format: (v) => (v < 64 ? 'dry' : v > 64 || kind === 2 ? 'wet' : 'both') };
      return { format: (v) => (v === 64 ? 'D=W' : v < 64 ? `D${64 - v}>W` : `D<W${v - 64}`) };
    } })),
    p('eq0', 'Low Freq', 'Equalizer', 0x28, { min: 4, max: 40, format: D.KINDS.low[2] }), p('eq1', 'Low Gain', 'Equalizer', 0x29, { min: 52, max: 76, format: D.KINDS.db[2] }),
    p('eq2', 'Mid Freq', 'Equalizer', 0x2a, { min: 14, max: 54, format: D.KINDS.mid[2] }), p('eq3', 'Mid Gain', 'Equalizer', 0x2b, { min: 52, max: 76, format: D.KINDS.db[2] }), p('eq4', 'Mid Resonance', 'Equalizer', 0x2c, { min: 10, max: 120, format: (v) => (v / 10).toFixed(1) }),
    p('eq5', 'High Freq', 'Equalizer', 0x2d, { min: 28, max: 58, format: D.KINDS.ex[2] }), p('eq6', 'High Gain', 'Equalizer', 0x2e, { min: 52, max: 76, format: D.KINDS.db[2] }),
    ...effect('d', 'Delay', DELAY, 0x32, 7, D.DELAYS), p('dret', 'Delay Return', 'Delay', 0x31, AMOUNT),
    ...effect('r', 'Reverb', REVERB, 0x42, 7, D.REVERBS), p('rret', 'Reverb Return', 'Reverb', 0x41, AMOUNT),
    p('conn', 'Delay and reverb', 'Reverb', 0x2f, { options: list(['serial', 'parallel']) }),
  ]),
  ...inSection('feg', [
    p('ftrig', 'Trigger', 'Free EG', 0x5c, { options: list(['free', 'keyboard', 'all']), help: 'free: starts with the first key after the voice is selected. keyboard: with each key or MIDI note. all: also with the arpeggio\'s notes.' }),
    p('floop', 'Loop Type', 'Free EG', 0x5d, { options: list(['off', 'forward', 'forward half', 'alternate', 'alternate half']) }),
    p('flen', 'Length', 'Free EG', 0x5e, { options: range(2, 96, lengthText), control: 'list', help: 'Bars follow the voice\'s tempo.' }), p('fkey', 'Key Track', 'Free EG', 0x5f, { ...SIGNED, help: 'How much the length follows the key.' }),
    ...[0, 1, 2, 3].flatMap((t) => [
      p(`f${t}p`, 'Parameter', `Track ${t + 1}`, 0x60 + 2 * t, { options: list(D.TRACKS), control: 'list', set: (d, v) => setTrackParam(d, t, v) }),
      p(`f${t}s`, 'Scene', `Track ${t + 1}`, 0x61 + 2 * t, { options: list(['off', 'Scene 1', 'Scene 2', 'both']), get: (d) => d[0x61 + 2 * t] & 3, set: (d, v) => setTrackScene(d, t, v), help: 'The scene whose setting the track moves. Of tracks with the same parameter only one moves it in a scene: the one set last.' }),
      p(`f${t}c`, `Track ${t + 1} curve`, `Track ${t + 1}`, trackAt(t), { size: TRACK_SIZE, hidden: true, generator: false, min: 0, max: 1e9, curve: t, get: (d) => curveHash(d, t),
        set: (d) => { const x = DRAWN.get(d); if (x?.track === t) x.points.forEach((v, i) => setPoint(d, t, i, v)); DRAWN.delete(d); } }),
    ]),
  ]),
  ...inSection('arp', [
    p('aon', 'Arpeggio / Sequencer', 'Arpeggio / Step sequencer', 0x50, { options: list(['off', 'on']), control: 'switch' }),
    p('asel', 'Plays', 'Arpeggio / Step sequencer', ARP_SEQ, { options: list(['Arpeggio', 'Step sequencer']), relayout: true, ...setting(ARP_SEQ, fixArp) }),
    p('atype', 'Type', 'Arpeggio / Step sequencer', ARP_TYPE, { min: 0, max: 127, dynamic: (d, ctx) => (!isSeq(d) ? { options: list(D.ARPEGGIOS), min: 0, max: 29 } : picks(d)
      ? { label: 'Pattern of key C#1', help: 'The next keys play the next patterns.', ...programList({ object: 'pattern', count: 128, label: patternText }).dynamic(d, ctx) } : { hidden: true }) }),
    p('amode', 'Keyboard Mode', 'Arpeggio / Step sequencer', KBD_MODE, { min: 0, max: 3, relayout: true, ...setting(KBD_MODE, fixArp), dynamic: (d) => (isSeq(d) ? { options: list(['normal', 'shift & normal', 'select & normal', 'select & shift']), min: 0, max: 3 } : { options: list(['chord', 'chord & normal']), min: 0, max: 1 }),
      help: 'normal: a key starts the pattern. shift: keys left of the Split Point transpose it. select: they select a pattern.' }),
    p('ahold', 'Hold', 'Arpeggio / Step sequencer', HOLD, { min: 0, max: 2, dynamic: (d) => (picks(d) ? { options: list(['off', 'mode 1', 'mode 2']), min: 0, max: 2, help: 'mode 1: a pattern starts with each key. mode 2: after the one that plays has ended.' } : { options: list(['off', 'on']), min: 0, max: 1 }) }),
    p('ascene', 'Scene Switch', 'Arpeggio / Step sequencer', 0x55, { options: list(['Scene 1', 'Scene 2', 'both'], 1) }),
    p('adiv', 'Subdivide', 'Arpeggio / Step sequencer', 0x56, { options: list(D.DIVISIONS), help: 'The note length of an arpeggio step.', dynamic: (d) => ({ hidden: isSeq(d) }) }),
    p('aswing', 'Swing', 'Play effects', 0x57, { min: 50, max: 83, format: (v) => `${v} %`, dynamic: (d) => ({ hidden: !isSeq(d) }) }),
    p('avel', 'Velocity', 'Play effects', 0x58, { ...two(0x58), min: 0, max: 200, format: (v) => (v ? `${v} %` : 'as played') }), p('agate', 'Gate Time', 'Play effects', 0x5a, { ...two(0x5a), min: 1, max: 200, format: (v) => `${v} %`, dynamic: (d) => ({ hidden: !isSeq(d) }) }),
  ]),
];
export const patternText = (n) => `Usr${String(n + 1).padStart(3, '0')}`;

const SOURCES = ['fixed', 'PEG', 'FEG', 'LFO1', 'LFO2'], PWM = [...SOURCES, 'LFO2 phase', 'LFO2 fast'];
/** Scene s (1, 2): its settings, in the groups of the unit's CONTROL knobs. */
function sceneParams(s) {
  const at = SCENE[s - 1], k = (o) => `s${s}_${o.toString(16).padStart(2, '0')}`, q = (label, group, o, more = AMOUNT) => p(k(o), label, group, at + o, more), wide = (o, bias, min, max, format = plus) => ({ ...two(at + o, bias), min, max, format });
  const sync = (d) => d[at + ALGORITHM] > 0;
  const vco = (n, o) => [
    q('Wave', `VCO ${n}`, o, n === 1 ? { min: 0, max: 4, dynamic: (d) => ({ options: list(sync(d) ? D.SYNC_WAVES : D.WAVES), min: 0, max: sync(d) ? 4 : 3 }) } : { options: list(D.WAVES) }),
    q('Pitch', `VCO ${n}`, o + 1, { ...SIGNED, help: 'Semitones.' }), q('Fine', `VCO ${n}`, o + 2, { ...SIGNED, min: -50, max: 50, help: 'Cents.' }), q('Edge', `VCO ${n}`, o + 3), q('Pulse Width', `VCO ${n}`, o + 4),
    q('PWM Depth', `VCO ${n}`, o + 5, SIGNED), q('PWM Source', `VCO ${n}`, o + 6, { options: list(PWM) }), q('Pitch Mod Depth', `VCO ${n}`, o + 7, { ...wide(o + 7, 128, -127, 127), help: 'By LFO 1.' }),
  ];
  const eg = (group, o) => ['Attack', 'Decay', 'Sustain', 'Release'].map((n, i) => q(n, group, o + i));
  return [
    ...inSection(`s${s}osc`, [
      q('Algorithm', 'Sync / FM', ALGORITHM, { options: list(['FM only', 'Sync, FM both', 'Sync, FM master', 'Sync, FM slave']), relayout: true, ...setting(at + ALGORITHM, (d) => { if (!d[at + ALGORITHM]) d[at + WAVE1] = Math.min(3, d[at + WAVE1]); }) }),
      q('Sync Pitch', 'Sync / FM', 0x10, SIGNED), q('Sync Pitch Depth', 'Sync / FM', 0x11, SIGNED), q('Sync Pitch Source', 'Sync / FM', 0x12, { options: list(SOURCES) }), q('Pitch Mod to', 'Sync / FM', 0x13, { options: list(['master', 'slave', 'both'], 1) }),
      q('FM Depth', 'Sync / FM', 0x14, SIGNED), q('FM Source 1', 'Sync / FM', 0x15, { options: list(SOURCES) }), q('FM Source 2', 'Sync / FM', 0x16, { options: list(['VCO2', 'VCO1', 'VCO1 sub', 'PEG', 'FEG', 'LFO1', 'LFO2']) }),
      ...vco(1, WAVE1), ...vco(2, 0x20),
      q('VCO1 Level', 'Mixer', 0x29), q('VCO2 Level', 'Mixer', 0x2a), q('Ring Mod', 'Mixer', 0x2b), q('Noise Level', 'Mixer', 0x2c),
      q('LFO1 Wave', 'LFO', 9, { options: list(D.LFO_WAVES) }), q('LFO1 Speed', 'LFO', 0x0a, wide(0x0a, -1, 1, 256, String)), q('LFO1 Delay', 'LFO', 0x0c), q('LFO2 Speed', 'LFO', 0x0d, wide(0x0d, -1, 1, 256, String)), q('LFO Reset', 'LFO', 8, { options: list(['off', 'key on']) }),
      q('PEG Decay', 'Pitch EG', 3, SIGNED), q('PEG Depth', 'Pitch EG', 4, SIGNED), q('PEG Switch', 'Pitch EG', 5, { options: list(['VCO1', 'VCO2', 'both'], 1) }),
    ]),
    ...inSection(`s${s}vcf`, [
      q('Type', 'VCF', 0x32, { options: list(D.FILTERS) }), q('Cutoff', 'VCF', 0x33), q('Resonance', 'VCF', 0x34, { bias: 25, min: -12, max: 102, format: plus }), q('HPF Cutoff', 'VCF', 0x31), q('Key Track', 'VCF', 0x38, { ...SIGNED, min: -32 }), q('Mod Depth', 'VCF', 0x39, { ...SIGNED, help: 'By LFO 1.' }),
      ...eg('Filter EG', 0x2d), q('Depth', 'Filter EG', 0x35, wide(0x35, 128, -128, 127)), q('Velocity Sens', 'Filter EG', 0x37, SIGNED),
      ...eg('Amp EG', 0x3a), q('Velocity Sens', 'Amp EG', 0x40, SIGNED), q('Volume', 'VCA', 0x3f), q('Feedback', 'VCA', 0x3e), q('Mod Depth', 'VCA', 0x41, { ...SIGNED, help: 'By LFO 1.' }),
      q('Poly Mode', 'Play', 0, { options: list(['poly', 'mono', 'legato']), relayout: true }), q('Pitch Bend Up', 'Play', 1, { ...SIGNED, min: -24, max: 24 }), q('Pitch Bend Down', 'Play', 2, { ...SIGNED, min: -24, max: 24 }),
      q('Portamento Mode', 'Play', 6, { min: 0, max: 1, dynamic: (d) => ({ options: list(d[at] ? ['full time', 'fingered'] : ['normal', 'sustain key']) }) }), q('Portamento Time', 'Play', 7),
    ]),
    ...inSection(`s${s}mtx`, Array.from({ length: 16 }, (_, i) => {
      const o = MTX + 3 * i, bend = (d) => d[at + o + 1] === 2 || d[at + o + 1] === 3;
      return [
        q(`Source ${i + 1}`, `Control matrix, scene ${s}`, o, SOURCE),
        q(`Parameter ${i + 1}`, `Control matrix, scene ${s}`, o + 1, { options: list(D.MATRIX), control: 'list', ...setting(at + o + 1, (d) => { if (bend(d)) d[at + o + 2] = Math.max(40, Math.min(88, d[at + o + 2])); }) }),
        q(`Depth ${i + 1}`, `Control matrix, scene ${s}`, o + 2, { ...SIGNED, dynamic: (d) => (bend(d) ? { min: -24, max: 24 } : { min: -64, max: 63, format: (v) => (!v && d[at + o + 1] > 3 ? 'direct' : plus(v)) }) }),
      ];
    }).flat()),
  ];
}

// ------------------------------------------------------------------ the Free EG tracks' scenes: bits 0-1 what a track moves, bits 2-3 what it is set to
const eachTrack = (d, t, f) => [0, 1, 2, 3].filter((o) => o !== t).forEach((o) => f(FEG_SCENE + 2 * o, d[FEG_SCENE + 2 * o - 1]));
/** A dump ends the waiting: the unit keeps only what each track moves. */
export function settleTracks(d) { eachTrack(d, -1, (at) => { d[at] = (d[at] & 3) * 5; }); return d; }
/** Another track with the parameter that waits for this scene gets it. */
function passOn(d, t, param, bit) {
  let free = param !== 0;
  eachTrack(d, t, (at, its) => { if (free && its === param && d[at] & (bit << 2)) { d[at] |= bit; free = false; } });
}
const takeOver = (d, t, param, bit) => { if (param) eachTrack(d, t, (at, its) => { if (its === param) d[at] &= ~bit; }); };
function setTrackScene(d, t, v) {
  const at = FEG_SCENE + 2 * t, param = d[at - 1];
  for (const bit of [1, 2]) {
    if ((d[at] & bit) === (v & bit)) continue;
    if (v & bit) { takeOver(d, t, param, bit); d[at] |= bit * 5; } else { d[at] &= ~(bit * 5); passOn(d, t, param, bit); }
  }
}
function setTrackParam(d, t, v) {
  const at = FEG_SCENE + 2 * t, was = d[at - 1];
  if (was === v) return;
  const held = d[at] & 3;
  d[at - 1] = v;
  for (const bit of [1, 2]) {
    if (held & bit) passOn(d, t, was, bit);
    if (d[at] & (bit << 2)) { takeOver(d, t, v, bit); d[at] |= bit; }
  }
}

// ------------------------------------------------------------------ the step pattern (of a voice: base SEQ; of a user pattern: base 0)
const gateText = (v) => `${v === 127 ? 200 : Math.round((v * 100) / 64) || 1}%`;
function patternParams(base) {
  const q = (key, label, group, o, more) => p(`q${key}`, label, group, base + o, more), steps = (key, name, o, more) => Array.from({ length: 16 }, (_, i) => q(`${key}${i + 1}`, `Step ${i + 1} ${name}`, 'Steps', o + i, more));
  return [
    q('unit', 'Base Unit', 'Pattern', 0, { options: list(D.DIVISIONS), help: 'The note length of a step.' }), q('len', 'Length', 'Pattern', 1, { options: range(1, 16, (v) => `${v} step${v > 1 ? 's' : ''}`), control: 'list' }),
    q('loop', 'Loop Type', 'Pattern', 2, { options: list(['forward', 'backward', 'alternate A', 'alternate B']) }), q('cc', 'Control Number', 'Pattern', 3, { ...CONTROLLER, help: 'What the Control lane sends.' }),
    ...steps('n', 'Note', 6, NOTE), ...steps('v', 'Velocity', 0x16, { min: 0, max: 127, format: (v) => (v ? String(v) : 'rest') }), ...steps('g', 'Gate Time', 0x26, { min: 0, max: 127, format: gateText }), ...steps('c', 'Control', 0x36, AMOUNT),
  ];
}
export const PATTERN_PARAMS = patternParams(0);
export const VOICE_PARAMS = [...COMMON.filter((x) => x.section === 'voice'), ...sceneParams(1), ...sceneParams(2), ...COMMON.filter((x) => x.section !== 'voice'), ...inSection('arp', patternParams(SEQ))];
export const SECTIONS = [['voice', 'Voice'], ...[1, 2].flatMap((s) => [[`s${s}osc`, `Scene ${s}: VCO, LFO`], [`s${s}vcf`, `Scene ${s}: VCF, VCA`], [`s${s}mtx`, `Scene ${s}: matrix`]]), ['fx', 'Effects'], ['feg', 'Free EG'], ['arp', 'Arpeggio / Sequencer']].map(([key, label]) => ({ key, label }));

/** What a changed setting sends: its bytes; a curve goes with its whole block, a new kind of arpeggio with the type it can have. */
export function sendVoiceParam(x, _v, d, ctx) {
  if (x.curve !== undefined) return dumpMsg(ctx, BLOCKS[0][0], settleTracks(d).subarray(0, HEAD_SIZE));
  const bytes = (at, n = 1) => change(ctx, addressAt(at), Array.from(d.subarray(at, at + n)));
  if (x.key === 'asel' && !d[ARP_SEQ]) return [bytes(ARP_SEQ), bytes(ARP_TYPE)];
  return bytes(x.offset, x.size);
}

// ------------------------------------------------------------------ system
const CHANNEL = { options: [...range(0, 15, (v) => String(v + 1)), [127, 'off']] };
const SYS = (key, label, group, o, more) => p(key, label, group, o, more);
export const DEVICE_AT = 10;
export const SYSTEM_PARAMS = [
  SYS('tune', 'Master Tune', 'Keyboard', 0, { ...two(0, 512), min: -342, max: 342, format: (v) => `${v > 0 ? '+' : ''}${((v * 100) / 342).toFixed(1)} cent` }), SYS('trans', 'Transpose', 'Keyboard', 2, { ...SIGNED, min: -36, max: 36 }),
  SYS('curve', 'Velocity Curve', 'Keyboard', 3, { options: list(['normal', 'soft 1', 'soft 2', 'easy', 'wide', 'hard']) }), SYS('fix', 'Fixed Velocity', 'Keyboard', 4, { ...AMOUNT, format: (v) => (v ? String(v) : 'off') }),
  SYS('bypass', 'Effect Bypass', 'Keyboard', 5, { options: list(['off', 'reverb', 'delay', 'delay & reverb', 'all']) }),
  { ...SYS('rx1', 'Receive Channel', 'MIDI', 8, CHANNEL), section: 'scene1', dynamic: () => ({ label: 'Receive Channel, scene 1' }) }, { ...SYS('rx2', 'Receive Channel', 'MIDI', 9, CHANNEL), section: 'scene2', dynamic: () => ({ label: 'Receive Channel, scene 2', help: 'Used by voices whose Layer Mode is dual or split.' }) },
  SYS('tx', 'Transmit Channel', 'MIDI', 6, CHANNEL), SYS('atx', 'Pattern Transmit Channel', 'MIDI', 7, { ...CHANNEL, help: 'The notes of the arpeggio and the step sequencer.' }),
  SYS('dev', 'Device Number', 'MIDI', DEVICE_AT, { options: [...range(0, 15, (v) => String(v + 1)), [16, 'all'], [17, 'off']], readOnly: true, help: 'Set on the unit: with another number it stops answering this editor.' }), SYS('local', 'Local', 'MIDI', 11, { options: list(['off', 'on']), control: 'switch' }),
  ...['Scene Control', 'Modulation Wheel', 'Foot Volume', 'Foot Controller', 'Foot Switch', 'Ribbon X', 'Ribbon Z'].map((n, i) => SYS(`c${i}`, n, 'Controllers', 12 + i, CONTROLLER)),
  ...Array.from({ length: 8 }, (_, i) => SYS(`k${i + 1}`, `Knob ${i + 1}`, 'Assignable knobs', 19 + i, { options: range(0, 98, (v) => (v < 97 ? controller(v) : v < 98 ? 'Data Entry' : 'Tempo')), control: 'list' })),
];
export const sendSystemParam = (x, _v, d, ctx) => change(ctx, [0, 0, x.offset], Array.from(d.subarray(x.offset, x.offset + x.size)));
/** The system settings as they may be sent: with the unit's own device number. */
export function systemToSend(d, ctx) {
  const own = ctx?.data?.system, out = Uint8Array.from(d);
  out[DEVICE_AT] = own?.length === SYSTEM_SIZE ? own[DEVICE_AT] : 16;
  return out;
}

// ------------------------------------------------------------------ names, start contents
const clean = (c) => (c >= 32 && c < 127 ? c : 32);
export const nameOf = (d) => String.fromCharCode(...Array.from(d.subarray(0, NAME_LEN), clean)).trimEnd();
export const setName = (d, s) => { for (let i = 0; i < NAME_LEN; i++) d[i] = clean(String(s ?? '').charCodeAt(i)); return d; };
export const nameChanges = (ctx, d, before) => Array.from({ length: NAME_LEN }, (_, i) => i).filter((i) => d[i] !== before?.[i]).map((i) => change(ctx, [0x10, 0, i], [d[i]]));

export function patternInit() {
  const d = new Uint8Array(SEQ_SIZE);
  d[0] = 7; d[1] = 16;
  d.fill(60, 6, 0x16); d.fill(100, 0x16, 0x26); d.fill(0x3c, 0x26, 0x36);
  return d;
}
export function sceneInit() {
  const d = new Uint8Array(SCENE_SIZE).fill(0), put = (o, ...v) => d.set(v, o);
  put(1, 66, 62, 64, 64, 3, 0, 30, 0, 0, 0, 120, 0, 0, 80); // bends of 2, no pitch envelope, triangle LFOs of a middle speed
  put(0x10, 64, 64, 0, 3, 64, 0, 0, 0, 64, 64, 127, 64, 64, 0, 1, 0);
  put(0x20, 0, 64, 64, 127, 64, 64, 0, 1, 0);
  put(0x29, 100, 0, 0, 0, 0, 64, 127, 40, 0, 0, 110, 25, 1, 16, 64, 64, 64, 0, 64, 127, 30, 0, 100, 64, 64, 1);
  for (let i = 0; i < 16; i++) d[MTX + 3 * i + 2] = 64;
  d[0x43] = 90; // reserved: the unit always has 90 here
  put(MTX, 101, 18, 74); // the wheel: vibrato
  return d;
}
export function voiceInit() {
  const d = new Uint8Array(VOICE_SIZE);
  setName(d, 'Init');
  d[SCENE_SELECT] = 1; d[0x0f] = 6; d[0x10] = 0; d[0x11] = 120; d[0x12] = 60; d[0x16] = d[0x19] = 64;
  d.set([17, 64, 40, 64, 10, 52, 64], 0x28);
  for (const t of [VARI, DELAY, REVERB]) effectStart(d, t);
  d[0x55] = 3; d[0x56] = 7; d[0x57] = 50; d[0x59] = 100; d[0x5b] = 100; d[0x5c] = 1; d[0x5d] = 1; d[0x5e] = 40; d[0x5f] = 64;
  for (let t = 0; t < 4; t++) for (let i = 0; i < POINTS; i++) setPoint(d, t, i, 128);
  for (const at of SCENE) d.set(sceneInit(), at);
  d.set(patternInit(), SEQ);
  return d;
}
export const systemInit = () => Uint8Array.from([4, 0, 64, 4, 0, 0, 0, 0, 0, 0, 16, 1, 1, 1, 7, 4, 64, 13, 12, 41, 42, 43, 44, 45, 46, 47, 48, 0]);
