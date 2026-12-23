// Waldorf Pulse and Pulse Plus: one editor for both, from their OS 2.01 (68HC11, 32 KB each), run in an emulator of the
// board (tools/waldorf/). See docs/devices/waldorf-pulse.md: every byte, its controller, the text the display shows.
//
// SysEx F0 3E 0B <device ID, 7F = all> <function> ... F7:
//   00 program to the edit buffer   01 program into memory (0-39)   (both: number, 69 bytes, checksum)
//   08 global (5 bytes + checksum)  09 CV / Gate (Plus: 10 + checksum)  0A polyphony (2 bytes, no checksum)
//   40 n / 41 n request a program (7F = edit buffer, 40-98 = factory) / a memory program; 48 / 49 / 4A the settings;
//   4B the edit buffer as controllers
// The checksum is the sum of the data bytes, 7 bits. No reply to a universal identity request, no acknowledge.
//
// The editor's program: the 69 data bytes, then the program number the unit gave with them.

import { named } from '../../core/model/memmap.js';
import { h, svg } from '../../core/ui/dom.js';
import { pulseTranslator } from './waldorf-pulse-translate.js';

export const DATA = 69;
export const SIZE = DATA + 1;
const FIRST = 6; // where the data starts in a program message: byte numbers below are the message's
const at = (byte) => byte - FIRST;
export const ARP = at(56);
export const TUNE1 = at(7);

export const SOURCES = ['Off', 'LFO 1', 'LFO 1 x Mod wheel', 'LFO 1 x Aftertouch', 'LFO 2', 'LFO 2 x Envelope 1', 'Envelope 1', 'Envelope 2',
  'Velocity', 'Keytrack', 'Pitch follow', 'Pitchbend', 'Mod wheel', 'Aftertouch', 'Breath control', 'Control X'];
export const DESTINATIONS = ['Pitch', 'Osc 1 pitch', 'Osc 2 pitch', 'Osc 3 pitch', 'Pulse width 1', 'Pulse width 2', 'Osc 1 level', 'Osc 2 level',
  'Osc 3 level', 'Noise level', 'Cutoff', 'Resonance', 'Volume', 'Panning', 'LFO 1 speed', 'Mod 1 amount'];
const num2 = (v) => String(v).padStart(2, '0');
const srcOpts = SOURCES.map((n, i) => [i, `${num2(i)} ${n}`]);
const dstOpts = DESTINATIONS.map((n, i) => [i, `${num2(i)} ${n}`]);
const ONOFF = named(['Off', 'On']);
// shape 3 is on no knob of Osc 1 and 3 (the display writes "tr2" and "OFF"); a dump can hold it
const SHAPE = ['Pulse', 'Sawtooth', 'Triangle'];
const TRIGGER = named(['Single trigger 1', 'Single trigger 2', 'Retrigger 1', 'Retrigger 2']);
const LFO_SHAPE = named(['Sine', 'Triangle', 'Sawtooth', 'Pulse', 'Sample & hold', 'Triangle, clocked', 'Sawtooth, clocked', 'Pulse, clocked']);

// Arpeggiator clock: MIDI clocks a step takes (ROM table, checked step by step against a MIDI clock); 96 = a 4/4 bar.
export const CLOCK_TICKS = [96, 72, 64, 48, 36, 32, 24, 18, 16, 12, 9, 8, 6, 5, 4, 3];
const CLOCK_NAMES = ['1/1', '1/2 dotted', '2t: 1/1 triplet', '1/2', '1/4 dotted', '4t: 1/2 triplet', '1/4', '1/8 dotted', '8t: 1/4 triplet', '1/8',
  '1/16 dotted', '16t: 1/8 triplet', '1/16', '1/32 dotted', '32t: 1/16 triplet', '1/32'];
const rep = (a, n) => Array.from({ length: n }, () => a).flat();
export const RHYTHMS = [
  rep([12, 6, 6], 4), rep([12, 12, 18, 6], 2), rep([12, 12, 12, 6, 6], 2), rep([12, 6, 6, 12, 12], 2), rep([12, 12, 6, 12, 6], 2),
  rep([6, 12, 12, 6, 12], 2), [12, 12, 12, 12, 6, 12, 12, 12, 6], [12, 12, 12, 6, 12, 12, 6, 12, 12], rep([6, 6, 12], 4),
  [6, 12, 6, 12, 6, 12, 6, 12, 6, 6, 12], [6, 12, 6, 12, 6, 12, 6, 12, 12, 12], rep([6, 12, 6, 12, 12], 2),
  [12, 12, 12, 12, 6, 12, 12, 6, 6, 6], rep([8, 4], 8), rep([7, 5], 8), rep([16, 8], 4),
];
const CLOCKS = [...CLOCK_NAMES.map((n, i) => [i, n]), ...RHYTHMS.map((_, i) => [16 + i, `Rhythm ${i + 1}`])];

// signed amounts: -64..63 stored as 0..127
const signed = (v) => (v - 64 > 0 ? `+${v - 64}` : String(v - 64));
const RANGE = {
  u: { min: 0, max: 127 },
  s: { min: 0, max: 127, format: signed },
  semi: { min: 16, max: 112, format: signed, unit: ' st' },
  tune: { min: 0, max: 63, shift: 1, bits: 6, format: (v) => (v - 32 > 0 ? `+${v - 32}` : String(v - 32)) },
  off: { min: 0, max: 127, format: (v) => (v ? String(v) : 'Off') },
  pan: { min: 0, max: 127, format: (v) => (v === 64 ? 'Center' : v < 64 ? `L${64 - v}` : `R${v - 64}`) },
  bend: { min: 0, max: 24, format: (v) => `${v} st` },
  tempo: { min: 0, max: 127, format: (v) => (v ? `${46 + 2 * v} BPM` : 'MIDI clock') },
  source: { options: srcOpts },
  dest: { options: dstOpts },
};

// [byte in the message, controller, group, label, type or options, help]
const P = 'Pitch and portamento';
const VCF = 'Filter';
const VCA = 'Volume';
const A = 'Arpeggiator';
const MOD = 'Modulation';
const shapes = (third, help) => ({ options: [...named(SHAPE), [3, third]], help });
const ROWS = [
  [6, 32, 'Oscillator 1', 'Semitone', 'semi'], [7, 33, 'Oscillator 1', 'Tune', 'tune', '1/64 semitone a step'],
  [8, 34, 'Oscillator 1', 'Shape', shapes('Triangle 2 (not on the panel)', 'Shown as PLS, SAt, tri; tr2 comes only from a dump')],
  [9, 35, 'Oscillator 1', 'Pulse width', 'u', '0 = 1 %, 64 = 25 %, 127 = 50 % (square)'],
  [10, 36, 'Oscillator 2', 'Semitone', 'semi'], [11, 37, 'Oscillator 2', 'Tune', 'tune', '1/64 semitone a step'],
  [12, 38, 'Oscillator 2', 'Shape', shapes('Cross modulation', 'Shown as PLS, SAt, tri, CrS')],
  [13, 39, 'Oscillator 2', 'Pulse width', 'u', '0 = 1 %, 64 = 25 %, 127 = 50 % (square)'],
  [14, 41, 'Oscillator 2', 'Sync', { options: ONOFF, help: 'Oscillator 2 synced to oscillator 3' }],
  [15, 40, 'Oscillator 2', 'Keytrack', { options: ONOFF, help: 'Off: a fixed pitch, not following the keys' }],
  [16, 42, 'Oscillator 3', 'Semitone', 'semi'], [17, 43, 'Oscillator 3', 'Tune', 'tune', '1/64 semitone a step'],
  [18, 44, 'Oscillator 3', 'Shape', shapes('Off (not on the panel)', 'Shown as PLS, SAt, tri; OFF comes only from a dump')],
  [19, 45, 'Mixer', 'Osc 1', 'u'], [20, 46, 'Mixer', 'Osc 2', 'u'], [21, 47, 'Mixer', 'Osc 3', 'u'], [22, 48, 'Mixer', 'Noise', 'u'],
  [71, 49, 'Mixer', 'External', 'u', 'The audio input of the Pulse Plus'],
  [23, 24, 'LFO 1', 'Speed', 'u'], [24, 25, 'LFO 1', 'Shape', { options: LFO_SHAPE }],
  [25, 26, 'LFO 2', 'Speed', 'u'], [26, 27, 'LFO 2', 'Delay', 'off'],
  [27, 14, 'Envelope 1 (filter)', 'Attack', 'u'], [28, 15, 'Envelope 1 (filter)', 'Decay', 'u'], [29, 16, 'Envelope 1 (filter)', 'Sustain', 'u'],
  [30, 17, 'Envelope 1 (filter)', 'Release', 'u'], [31, 28, 'Envelope 1 (filter)', 'Keytrack', 's'], [32, 29, 'Envelope 1 (filter)', 'Trigger', { options: TRIGGER }],
  [33, 18, 'Envelope 2 (volume)', 'Attack', 'u'], [34, 19, 'Envelope 2 (volume)', 'Decay', 'u'], [35, 20, 'Envelope 2 (volume)', 'Sustain', 'u'],
  [36, 21, 'Envelope 2 (volume)', 'Release', 'u'], [37, 30, 'Envelope 2 (volume)', 'Keytrack', 's'], [38, 31, 'Envelope 2 (volume)', 'Trigger', { options: TRIGGER }],
  [61, 50, VCF, 'Cutoff', 'u'], [67, 56, VCF, 'Resonance', 'u'], [62, 51, VCF, 'Keytrack', 's', '+32 = in tune with the keys'],
  [63, 52, VCF, 'Envelope 1', 's'], [64, 53, VCF, 'Velocity', 's'], [66, 54, VCF, 'Mod source', 'source'], [65, 55, VCF, 'Mod amount', 's'],
  [68, 57, VCA, 'Volume', 'u'], [69, 58, VCA, 'Velocity', 's'], [70, 10, VCA, 'Panning', 'pan'],
  [40, 60, P, 'Mod source', 'source'], [39, 61, P, 'Mod amount', 's'],
  [41, 5, P, 'Portamento time', 'off'], [42, 62, P, 'Portamento mode', { options: named(['Normal', 'Fingered']), help: 'Fingered: only between tied notes' }],
  [43, 63, P, 'Pitchbend range', 'bend'],
  ...[0, 1, 2, 3].flatMap((n) => [[44 + 3 * n, 108 + 3 * n, MOD, 'Source', 'source', '', `mod${n + 1}`], [45 + 3 * n, 109 + 3 * n, MOD, 'Amount', 's', '', `mod${n + 1}`],
    [46 + 3 * n, 110 + 3 * n, MOD, 'Destination', 'dest', '', `mod${n + 1}`]]),
  [72, 22, MOD, 'Source', 'source', 'What the CV 2 output of the Pulse Plus follows', 'cv2'], [73, 23, MOD, 'Amount', 's', '', 'cv2'],
  [56, 102, A, 'Arpeggiator', { options: named(['Off', 'On', 'Hold']), help: 'Hold: goes on after the keys are released' }],
  [57, 103, A, 'Range', { options: Array.from({ length: 10 }, (_, i) => [i, `${i + 1} oct`]) }],
  [60, 106, A, 'Mode', { options: named(['Up', 'Down', 'Alternate', 'Random', 'Assign up', 'Assign down', 'Assign alternate']), help: 'Assign: the notes in the order they were played' }],
  [58, 104, A, 'Clock', { options: CLOCKS, help: 'The length of a step. 1/1 does not run with Tempo at MIDI clock: OS 2.01 skips it' }], [59, 105, A, 'Tempo', 'tempo'],
];
const PLUS_ONLY = new Set([71, 72, 73]);
const KEPT = 'Pulse Plus values';

/** The program parameters: {key: 'b<byte>', byte, cc, ...}. The plain Pulse keeps the Plus's three without using them. */
export function programParams(plus) {
  return ROWS.map(([byte, cc, group, label, type, help, row]) => {
    const spec = typeof type === 'string' ? RANGE[type] : type;
    const kept = !plus && PLUS_ONLY.has(byte);
    return {
      key: `b${byte}`, byte, cc: kept ? null : cc, offset: at(byte), group: kept ? KEPT : group,
      label: kept ? { 71: 'External level', 72: 'CV 2 source', 73: 'CV 2 amount' }[byte] : label, ...spec, ...(help && !kept ? { help } : {}), row: kept ? null : row,
    };
  }).concat([
    { key: 'b74', byte: 74, cc: null, offset: at(74), group: 'Program', label: 'Byte 74', min: 0, max: 127, readOnly: true, hidden: true },
    { key: 'number', offset: DATA, group: 'Program', label: 'Loaded program', readOnly: true, generator: false,
      options: Array.from({ length: 128 }, (_, i) => [i, i < 99 ? String(i + 1) : i === 99 ? 'Random' : 'None']), help: 'The program the unit had loaded when this was read' },
  ]);
}

// ------------------------------------------------------------------ messages
const HDR = [0xf0, 0x3e, 0x0b];
export const sum7 = (bytes) => bytes.reduce((a, b) => a + b, 0) & 0x7f;
export const isPulse = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x3e && raw[2] === 0x0b && raw[raw.length - 1] === 0xf7;
const LEN = { 0x00: 77, 0x01: 77, 0x08: 12, 0x09: 17, 0x0a: 8 };
/** The function of a whole, well-formed Pulse data message with a good checksum (0A has none), or null. */
export function kindOf(raw) {
  if (!isPulse(raw) || raw.length !== LEN[raw[4]]) return null;
  if (raw[4] === 0x0a) return 0x0a;
  const from = raw[4] < 8 ? 6 : 5;
  const ck = raw[raw.length - 2];
  return ck === 0x7f || sum7(Array.from(raw.slice(from, -2))) === ck ? raw[4] : null;
}
const programMsg = (func, dev, n, d) => { const x = Array.from(d.slice(0, DATA)); return [...HDR, dev, func, n, ...x, sum7(x), 0xf7]; };
const dev = (ctx) => ctx?.deviceId ?? 0x7f;

/** A program's bytes as its memory slot keeps them (the OS masks them so when it stores). */
export function memoryForm(d) {
  const o = Uint8Array.from(d);
  for (const [b, m] of Object.entries(MEM_MASK)) o[at(b)] &= m;
  o[at(74)] = 0;
  return o;
}
// what the memory keeps of each byte (7 bits where not listed); the tunes keep 64 steps
export const MEM_MASK = {
  7: 126, 11: 126, 17: 126, 8: 3, 12: 3, 18: 3, 14: 1, 15: 1, 24: 7, 32: 3, 38: 3, 42: 3, 43: 31, 56: 3, 58: 31, 57: 15, 60: 15,
  40: 15, 44: 15, 46: 15, 47: 15, 49: 15, 50: 15, 52: 15, 53: 15, 55: 15, 66: 15, 72: 15,
};

export const msg = {
  request: (func, ctx, n) => [...HDR, dev(ctx), func, ...(n === undefined ? [] : [n]), 0xf7],
  // the number goes on the display with "E.": 99 up are no programs
  toEdit: (d, ctx) => programMsg(0x00, dev(ctx), d[DATA] < 99 ? d[DATA] : 0, d),
  store: (n, d, ctx) => programMsg(0x01, dev(ctx), n, memoryForm(d)),
  global: (d, ctx) => { const x = [d[0], d[1], d[2], channelOut(d[3]), d[4]]; return [...HDR, dev(ctx), 0x08, ...x, sum7(x), 0xf7]; },
  cv: (d, ctx) => { const x = Array.from(d.slice(0, 10)); return [...HDR, dev(ctx), 0x09, ...x, sum7(x), 0xf7]; },
  poly: (d, ctx) => [...HDR, dev(ctx), 0x0a, d[0], d[1], 0xf7],
};

// The OS takes 17 off a channel with arpeggio output twice (8C03: 17 = omni, 18-33 = 1-16 in its own dumps), so such a
// channel goes out 17 higher; 34-50 in a message kept from the editor mean the same.
export const channelOut = (v) => (v >= 17 && v < 34 ? v + 17 : v);
export const channelIn = (v) => (v >= 34 ? v - 17 : v);

/**
 * The program in a 00 / 01 message. A memory dump (01) tells Hold in the lowest bit of the oscillator 1 tune, and its
 * arpeggiator byte may carry the Hold of the edit buffer too: the tune's bit is the slot's own.
 */
export function decodeProgram(raw) {
  const d = new Uint8Array(SIZE);
  d.set(raw.slice(FIRST, FIRST + DATA));
  d[DATA] = raw[5];
  if (raw[4] === 0x01) d[ARP] = d[TUNE1] & 1 ? 2 : d[ARP] & 1;
  d[TUNE1] &= 126; // below a tune step; the unit takes it for Hold when it puts the program aside
  return d;
}

/** A dump message as it can be sent back: a memory program with its own Hold, a global with its channel as the OS takes it. */
export function sendable(raw) {
  const k = kindOf(raw);
  if (k === 0x01) { const d = decodeProgram(raw); return programMsg(0x01, raw[3], raw[5], d); }
  if (k === 0x08) { const d = decodeGlobal(raw); return [...msg.global(d, { deviceId: raw[3] })]; }
  return Array.from(raw);
}
const decodeGlobal = (raw) => { const d = Uint8Array.from(raw.slice(5, 10)); d[3] = channelIn(d[3]); return d; };

/** The channel the unit listens on: its global setting once read (omni: the module's channel). */
export function rxChannel(ctx) {
  const g = ctx?.data?.global;
  if (g && ctx.loaded?.has?.('global')) {
    const c = g[3] > 17 ? g[3] - 17 : g[3];
    if (c >= 1 && c <= 16) return c - 1;
  }
  return ctx?.channel ?? 0;
}

// ------------------------------------------------------------------ starting points
/** One sawtooth, open filter, plain envelopes. */
export function initProgram() {
  const d = new Uint8Array(SIZE);
  const set = (b, v) => { d[at(b)] = v; };
  for (const b of [6, 7, 10, 11, 16, 17, 31, 37, 39, 45, 48, 51, 54, 62, 63, 64, 65, 69, 70, 73]) set(b, 64);
  set(8, 1); set(9, 127); set(12, 1); set(13, 127); set(15, 1); set(18, 1); set(19, 127);
  set(23, 80); set(25, 60); set(28, 64); set(29, 127); set(34, 64); set(35, 127);
  set(43, 2); set(59, 37); set(58, 9); set(61, 127); set(68, 100);
  return d;
}

// ------------------------------------------------------------------ the rhythm drawn
/** The arpeggiator's steps over one 4/4 bar. */
export function barSteps(clock) {
  const list = clock >= 16 ? RHYTHMS[clock - 16] : null;
  const out = [];
  for (let t = 0, i = 0; t < 96; i++) { const n = list ? list[i % list.length] : CLOCK_TICKS[clock & 15]; out.push([t, Math.min(n, 96 - t)]); t += n; }
  return out;
}
function drawRhythm({ data }) {
  const clock = data[at(58)] & 31;
  const steps = barSteps(clock);
  const el = svg('svg', { viewBox: '0 0 392 40', width: '100%', role: 'img', 'aria-label': `Arpeggiator steps over one bar: ${steps.length}`, style: 'max-width:392px;display:block' });
  for (let q = 0; q <= 4; q++) el.append(svg('line', { x1: 4 + q * 96, x2: 4 + q * 96, y1: 2, y2: 38, stroke: 'var(--line)', 'stroke-width': 1 }));
  for (const [t, n] of steps) el.append(svg('rect', { x: 4 + t * 4 + 1, y: 10, width: Math.max(3, n * 4 - 4), height: 20, rx: 3, fill: 'var(--accent)' }));
  return h('div.col', el, h('div.small.muted', 'Steps over one 4/4 bar'));
}

// ------------------------------------------------------------------ settings
// Master tune: the unit keeps every second step and shows these numbers
const TUNES = [[54, 430], [56, 432], [58, 434], [60, 436], [62, 438], [64, 440], [66, 441], [68, 443], [70, 445], [72, 447], [74, 449]].map(([v, hz]) => [v, `${hz} Hz`]);
const channels = (zero) => [[0, zero], ...Array.from({ length: 16 }, (_, i) => [i + 1, String(i + 1)])];
const ARP_OUT = ', arpeggio out';
const arpChannels = [[17, `Omni${ARP_OUT}`], ...Array.from({ length: 16 }, (_, i) => [18 + i, `${i + 1}${ARP_OUT}`])];

// the settings a unit has just been given: it answers a request from its memory, which follows up to 3 s later (the
// OS writes them once its counter comes round: 0.06 to 3.1 s measured)
const settle = { until: 0 };
const now = () => (typeof performance !== 'undefined' ? performance.now() : 0);
const settingsRead = (func, kind, decode) => async (api) => {
  const wait = settle.until - now();
  if (wait > 0) await new Promise((r) => { setTimeout(r, wait); });
  return api.request(msg.request(func, api.ctx), (raw) => kindOf(raw) === kind, decode);
};
const settingsSend = (build) => (_v, ctx, data) => { settle.until = now() + 5000; return build(data, ctx); };

const globalParams = (plus) => [
  { key: 'channel', group: 'MIDI', label: 'Channel', control: 'list', offset: 3, options: [...channels('Omni'), ...arpChannels], help: 'Arpeggio out: the arpeggiator\'s notes go to MIDI Out too' },
  { key: 'deviceId', group: 'MIDI', label: 'Device ID', offset: 4, min: 0, max: 127, input: 'number', readOnly: true, help: 'Set on the unit only: OS 2.01 skips it in a dump it receives' },
  { key: 'controlX', group: 'MIDI', label: 'Control X', offset: 2, min: 0, max: 127, control: 'cc', ...(plus ? { options: [...Array.from({ length: 127 }, (_, i) => [i, `CC ${i}`]), [127, 'CV In']] } : {}), help: 'The controller behind the modulation source Control X' },
  { key: 'tune', group: 'Tuning', label: 'Master tune', offset: 1, options: TUNES },
  { key: 'start', group: 'Program', label: 'Start program', offset: 0, readOnly: true, options: Array.from({ length: 100 }, (_, i) => [i, i < 99 ? String(i + 1) : 'Random']), help: 'The program after power on: the last one selected' },
];
const polyParams = [
  { key: 'count', group: 'Stack', label: 'Units in the stack', offset: 0, options: Array.from({ length: 12 }, (_, i) => [i, String(i + 1)]) },
  { key: 'id', group: 'Stack', label: 'This unit', offset: 1, options: Array.from({ length: 12 }, (_, i) => [i, String(i + 1)]),
    dynamic: (d) => ({ options: Array.from({ length: Math.max(d[0], d[1]) + 1 }, (_, i) => [i, i > d[0] ? `${i + 1} (not in the stack)` : String(i + 1)]) }) },
];
const cvParams = [
  { key: 'cvChannel', group: 'CV and Gate in', label: 'Notes to MIDI Out', control: 'list', offset: 0, options: [...channels('Off'), ...arpChannels], help: 'The channel for notes played through CV In and Gate In' },
  { key: 'cvAdjust', group: 'CV and Gate in', label: 'CV adjust', offset: 1, ...RANGE.s },
  { key: 'cvTranspose', group: 'CV and Gate in', label: 'CV transpose', offset: 2, min: 0, max: 72, unit: ' st', format: (v) => (v - 36 > 0 ? `+${v - 36}` : String(v - 36)) },
  { key: 'gateIn', group: 'CV and Gate in', label: 'Gate polarity', offset: 4, options: named(['Up (rising)', 'Down (falling)']) },
  { key: 'gateOut', group: 'CV and Gate out', label: 'Gate', offset: 5, options: named(['5 V, low', '12 V, low', '5 V, high', '12 V, high']), help: 'Shown as 5L, 12L, 5H, 12H' },
  { key: 'cvCurve', group: 'CV and Gate out', label: 'CV curve', offset: 6, options: named(['Logarithmic', 'Linear']) },
  { key: 'cvOutAdjust', group: 'CV and Gate out', label: 'CV adjust', offset: 7, ...RANGE.s },
  { key: 'cvOffset', group: 'CV and Gate out', label: 'CV offset', offset: 8, ...RANGE.s },
  { key: 'cv3', group: 'CV and Gate in', label: 'Byte 8', offset: 3, min: 0, max: 127, readOnly: true, hidden: true },
  { key: 'cv9', group: 'CV and Gate out', label: 'Byte 14', offset: 9, min: 0, max: 127, readOnly: true, hidden: true },
];
export const initGlobal = () => Uint8Array.of(0, 64, 4, 0, 0);
export const initCv = () => Uint8Array.of(0, 64, 36, 0, 0, 2, 0, 64, 64, 0);

// ------------------------------------------------------------------ demo mode: a Pulse in memory
function simulator(plus, params) {
  const byCc = new Map(params.filter((p) => p.cc != null).map((p) => [p.cc, p]));
  const make = (i) => { const d = initProgram(); d[at(61)] = 40 + ((i * 23) % 88); d[at(8)] = i % 3; d[at(67)] = (i * 31) % 100; d[at(63)] = 64 + ((i * 17) % 60); d[at(16)] = 52 + (i % 3) * 12; d[at(21)] = (i * 13) % 127; d[ARP] = i % 7 === 6 ? 1 : 0; d[at(58)] = i % 32; d[DATA] = i; return d; };
  return () => {
    const st = { mem: Array.from({ length: 99 }, (_, i) => make(i)), current: 0, edit: make(0), global: initGlobal(), cv: initCv(), poly: Uint8Array.of(0, 0) };
    const select = (n) => { st.current = n; st.edit = Uint8Array.from(st.mem[n]); st.global[0] = n; };
    const hears = (ch) => { const c = st.global[3] > 17 ? st.global[3] - 17 : st.global[3]; return c === 0 || c === 17 || c === ch + 1; };
    return {
      state: st,
      handle(m) {
        const s = m[0] & 0xf0;
        if (s === 0xc0) { if (hears(m[0] & 15) && m[1] < 99) select(m[1]); return []; }
        if (s === 0xb0) { const p = hears(m[0] & 15) && byCc.get(m[1]); if (p) st.edit[p.offset] = MEM_MASK[p.byte] && !String(p.label).startsWith('Tune') ? m[2] & MEM_MASK[p.byte] : m[2]; return []; }
        if (!isPulse(m)) return m[0] === 0xf0 && m[1] !== 0x7e ? null : [];
        if (m[3] !== 0x7f && m[3] !== st.global[4]) return [];
        const c = { deviceId: m[3] };
        const n = m[5];
        switch (m[4]) {
          case 0x40: return [programMsg(0x00, m[3], n === 127 ? st.current : n, n === 127 ? st.edit : st.mem[n] || st.edit)];
          case 0x41: { if (n > 39) return []; const d = Uint8Array.from(st.mem[n]); if (d[ARP] === 2) d[TUNE1] |= 1; return [programMsg(0x01, m[3], n, d)]; }
          case 0x48: return [[...HDR, m[3], 0x08, ...st.global, sum7(Array.from(st.global)), 0xf7]];
          case 0x49: return plus ? [msg.cv(st.cv, c)] : [];
          case 0x4a: return [msg.poly(st.poly, c)];
          default: break;
        }
        const k = kindOf(m);
        if (k === 0x00) { st.edit = decodeProgram(m); st.current = n; }
        if (k === 0x01 && n < 40) { st.mem[n] = decodeProgram(m); st.edit = Uint8Array.from(st.mem[n]); }
        if (k === 0x08) { const v = m[8]; st.global.set([m[6] & 126, m[7], v < 17 ? v : v < 34 ? 17 : v - 17], 1); }
        if (k === 0x09 && plus) { st.cv = Uint8Array.from(m.slice(5, 15)); st.cv[3] = 0; st.cv[9] = 0; }
        if (k === 0x0a) st.poly = Uint8Array.from(m.slice(5, 7));
        return [];
      },
    };
  };
}

// ------------------------------------------------------------------ the definition
/** The editor's definition for one model: {plus, id, name}. */
export function pulseDefinition({ plus, id, name }) {
  const params = programParams(plus);
  const byCc = new Map(params.filter((p) => p.cc != null).map((p) => [p.cc, p]));
  const TR = pulseTranslator(params, { modelId: id, unitName: name });
  const slotName = (bank, i) => String(bank * 40 + i + 1).padStart(2, '0');
  const modRows = [1, 2, 3, 4].map((n) => ({ label: `Mod ${n}`, keys: params.filter((p) => p.row === `mod${n}`).map((p) => p.key) }))
    .concat(plus ? [{ label: 'CV 2', keys: ['b72', 'b73'] }] : []);
  const labelOf = (raw) => {
    const k = kindOf(raw);
    if (k === 0x00) return raw[5] < 99 ? `Program ${raw[5] + 1} (edit buffer)` : 'Edit buffer';
    if (k === 0x01) return `Program ${slotName(0, raw[5])}`;
    return { 8: 'Global settings', 9: 'CV and Gate settings', 10: 'Stack settings' }[k] || null;
  };
  const decodeSettings = (from, n) => (raw) => Uint8Array.from(raw.slice(from, from + n));
  const settings = (key, label, page, func, kind, init, list, build, decode, note) => ({
    key, page, icon: '⚙', label, size: init().length, autoLoad: true, init, params: list.map((p) => ({ ...p, send: settingsSend(build) })),
    request: (ctx) => msg.request(func, ctx), match: (raw) => kindOf(raw) === kind, decode, fetch: settingsRead(func, kind, decode), note, cols: 2,
    toSyx: (d, ctx) => build(d, ctx), fromSyx: (msgs) => { const m = msgs.find((r) => kindOf(r) === kind); return m ? decode(m) : null; },
    receive: (raw) => (kindOf(raw) === kind ? decode(raw) : null),
  });
  return {
    coverage: `Edits every value of a ${name} program (three oscillators, mixer, filter, envelopes, LFOs, modulations, arpeggiator)${plus ? ', the CV and Gate settings' : ''}, the global and stack settings, reads the 99 programs and stores the 40 user programs, for OS 2.01.`,
    sysex: { manufacturer: [0x3e], model: 0x0b, deviceIdDefault: 0x7f },
    minGap: 20,
    // a program into memory: the OS needs up to 0.8 s to write its EEPROM and loses programs sent meanwhile
    gapAfter: (m) => (isPulse(m) && m[4] === 0x01 ? 1200 : 0),
    recognise: (raw) => isPulse(raw) && LEN[raw[4]] !== undefined,
    describe: (raw) => {
      if (!isPulse(raw)) return null;
      const f = raw[4];
      if (f >= 0x40) return `${name} request: ${{ 0x40: raw[5] === 127 ? 'edit buffer' : `program ${raw[5] + 1}`, 0x41: `memory program ${raw[5] + 1}`, 0x48: 'global settings', 0x49: 'CV and Gate settings', 0x4a: 'stack settings', 0x4b: 'controllers' }[f] || f.toString(16)}`;
      return `${name} ${labelOf(raw) || 'message (damaged)'}`;
    },
    simulate: simulator(plus, params),
    libraryItems: (msgs) => msgs.filter(isPulse).map((m, i) => {
      const k = kindOf(m);
      const item = { key: String(i), label: labelOf(m) || `Message ${i + 1} (damaged)`, name: '', msgs: [k === null ? m : sendable(m)] };
      if (k === 0x00 || k === 0x01) return { ...item, object: 'program', data: decodeProgram(m) };
      return { ...item, ...(k ? { object: { 8: 'global', 9: 'system', 10: 'setup' }[k] } : {}) };
    }),
    objects: [
      {
        key: 'program', page: 'Program', icon: '◆', label: 'Program', size: SIZE, autoLoad: true,
        init: initProgram, params, cols: 3, name: () => '',
        request: (ctx) => msg.request(0x40, ctx, 0x7f), match: (raw) => kindOf(raw) === 0x00, decode: decodeProgram,
        layout: [
          { group: 'Oscillator 1' }, { group: 'Oscillator 2' }, { group: 'Oscillator 3' }, { group: 'Mixer' }, { group: VCF }, { group: VCA },
          { group: 'Envelope 1 (filter)' }, { group: 'Envelope 2 (volume)' }, { group: P }, { group: 'LFO 1' }, { group: 'LFO 2' }, { group: 'Program' },
          { group: A, wide: true }, { group: MOD, rows: modRows, wide: true }, ...(plus ? [] : [{ group: KEPT }]),
        ],
        groupInfo: {
          [A]: { draw: drawRhythm },
          ...(plus ? {} : { [KEPT]: { note: 'Kept in a program for the Pulse Plus. The Pulse has no audio input or CV outputs.' } }),
        },
        note: 'Changes are heard at once and are not stored: use Store on a program 01-40 to keep them. Programs have no names.',
        // each value has its controller; the unit takes it on its own channel
        sendParam: (p, _v, d, ctx) => (p.cc == null ? msg.toEdit(d, ctx) : [0xb0 | rxChannel(ctx), p.cc, d[p.offset]]),
        sendAll: { label: 'Send to the Pulse', title: 'Send the whole program to the edit buffer (heard at once, not stored)', build: (d, ctx) => msg.toEdit(d, ctx) },
        toSyx: (d, ctx) => msg.toEdit(d, ctx),
        fromSyx: (msgs) => { const m = msgs.find((r) => [0, 1].includes(kindOf(r))); return m ? decodeProgram(m) : null; },
        // the unit's knobs send their controllers, its Dump function the program
        receive: (raw, d, ctx) => {
          if (kindOf(raw) === 0x00) return decodeProgram(raw);
          if ((raw[0] & 0xf0) !== 0xb0 || (raw[0] & 15) !== rxChannel(ctx)) return null;
          const p = byCc.get(raw[1]);
          if (!p) return null;
          const o = Uint8Array.from(d);
          o[p.offset] = raw[2];
          return o;
        },
        actions: [{ label: 'Init', title: 'Start from a basic sound (not sent until you change something or press Send)', run: (api) => { const d = initProgram(); d[DATA] = api.data[DATA]; api.setData(d); } }],
        slots: {
          label: 'Programs', banks: [[0, 'User 01-40'], [1, 'Factory 41-99']], count: (bank) => (bank ? 59 : 40), slotLabel: slotName, names: () => [],
          note: (bank) => (bank ? 'Factory programs, read only.' : 'Store replaces the program and takes about a second.'),
          writable: (bank) => bank === 0,
          recall: (bank, i, ctx) => [0xc0 | rxChannel(ctx), bank * 40 + i],
          // 41 gives a program as stored; 40 would give the edited one. It also goes to the edit buffer, so that the unit
          // plays what the editor shows
          fetch: async (api, bank, i) => {
            const n = bank * 40 + i;
            const d = await api.request(msg.request(bank ? 0x40 : 0x41, api.ctx, n), (raw) => kindOf(raw) === (bank ? 0 : 1) && raw[5] === n, decodeProgram);
            api.send(msg.toEdit(d, api.ctx));
            return d;
          },
          store: (bank, i, ctx, d) => msg.store(i, d, ctx),
        },
        generator: true,
        toCommon: (d) => TR.toCommon(d),
        fromCommon: (c, base) => TR.fromCommon(c, base),
      },
      settings('global', 'Global settings', 'Global', 0x48, 0x08, initGlobal, globalParams(plus), msg.global, decodeGlobal, 'Changes work at once. The unit stores them itself a few seconds later.'),
      ...(plus ? [settings('system', 'CV and Gate', 'CV and Gate', 0x49, 0x09, initCv, cvParams, msg.cv, decodeSettings(5, 10), 'The inputs and outputs of the Pulse Plus. The unit stores changes itself a few seconds later.')] : []),
      settings('setup', 'Stack', 'Stack', 0x4a, 0x0a, () => new Uint8Array(2), polyParams, msg.poly, decodeSettings(5, 2),
        'Up to 12 units share the notes of one channel. Give each unit its own Device ID first and choose it on the Connect page: ID 127 sets every unit alike.'),
    ],
    requests: [
      { label: 'Edit buffer', bytes: (ctx) => msg.request(0x40, ctx, 0x7f) },
      { label: 'Global settings', bytes: (ctx) => msg.request(0x48, ctx) },
      ...(plus ? [{ label: 'CV and Gate settings', bytes: (ctx) => msg.request(0x49, ctx) }] : []),
      { label: 'Stack settings', bytes: (ctx) => msg.request(0x4a, ctx) },
      { label: 'Edit buffer as controllers', bytes: (ctx) => msg.request(0x4b, ctx) },
    ],
    fullDump: [
      ...Array.from({ length: 40 }, (_, n) => ({ label: `Program ${slotName(0, n)}`, entry: 'Programs 01-40', group: 'Programs 01-40', bytes: (ctx) => msg.request(0x41, ctx, n), expect: 1, timeout: 3000, seconds: 0.1, accept: (raw) => kindOf(raw) === 1 && raw[5] === n })),
      { request: 'Global settings', expect: 1, accept: (raw) => kindOf(raw) === 8 },
      ...(plus ? [{ request: 'CV and Gate settings', expect: 1, accept: (raw) => kindOf(raw) === 9 }] : []),
      { request: 'Stack settings', expect: 1, accept: (raw) => kindOf(raw) === 10 },
    ],
    // saved as they can be sent back (see sendable)
    afterFullDump: async ({ results }) => { for (const r of results) r.messages = (r.messages || []).map((m) => Uint8Array.from(sendable(m))); },
  };
}

export const _test = { ROWS, at, decodeGlobal, globalParams, cvParams, polyParams, settle };
