// Novation A-Station and K-Station: one editor for both, from their operating systems (A 2.1.02, K 2.1.01: H8/300H), run
// in an emulator of the board (tools/novation/h8/stations.mjs). They share one engine and one 128-byte program.
// See docs/devices/novation-kstation.md: every byte, its controller, the text the display shows.
//
// SysEx F0 00 20 29 01 <model: 40 A-Station, 41 K-Station> <7F or the receive channel> <type> <control> <version, 2 bytes>
// <bank 1-4> <program 0-99> [data] F7. Each unit takes the other's messages.
//   00 program to the edit buffer (128 bytes)   01 program into memory   02 two programs into memory (an even number)
//   03 global settings (256 bytes, written to memory)   40-43 the requests for them
// Control 0 makes the unit use its current bank instead of the one in the message: sent as 1.
// Stores and the global settings are refused while Memory protect is on. No acknowledge.
//
// Every program byte also has a controller or an NRPN (CC 98 number, CC 6 value) that carries the raw byte.

import { named } from '../../core/model/memmap.js';
import { stationTranslator } from './novation-station-translate.js';

export const SIZE = 128;
export const GSIZE = 256;
export const BANKS = [1, 2, 3, 4];

const ONOFF = named(['Off', 'On']);
const WAVES = named(['Sine', 'Triangle', 'Sawtooth', 'Square / pulse']);
const LFO_WAVES = named(['Triangle', 'Sawtooth', 'Square', 'Random S/H']);
const TRIG = named(['Single', 'Multi']);
// the unit's own words (OS table; the A-Station shows two characters of them)
export const SYNC = ['32nd T', '32nd', '16th T', '16th', '8th T', '16th D', '8th', '4th T', '8th D', '4th', '2nd T', '4th D', '2nd', '1 bar T', '2 bar D', '1 bar',
  '2 bar T', '1 bar D', '2 bars', '4 bar T', '3 bars', '5 bar T', '4 bars', '3 bar D', '7 bar T', '5 bars', '8 bar T', '6 bars', '7 bars', '5 bar D', '8 bars',
  '9 bars', '7 bar D', '12 bars'];
const syncOff = (n) => named(['Off', ...SYNC.slice(0, n - 1)]);
const signed = (v) => (v > 64 ? `+${v - 64}` : String(v - 64));
const signedIn = (unit) => (v) => `${signed(v)} ${unit}`;
const T = {
  u: { min: 0, max: 127 },
  s: { min: 0, max: 127, format: signed },
  st12: { min: 52, max: 76, format: signedIn('st') },
  cents: { min: 14, max: 114, format: signedIn('ct') },
  off: { min: 0, max: 127, format: (v) => (v ? String(v) : 'Off') },
  bpm: { min: 0, max: 127, format: (v) => `${v + 64} BPM` },
  pan: { min: 0, max: 127, format: (v) => (v === 64 ? 'Center' : v < 64 ? `L${64 - v}` : `R${v - 64}`) },
  sync: { options: syncOff(35) },
};
const bit = (shift, bits, options, help) => ({ shift, bits, options, ...(help ? { help } : {}) });

// controller number of each byte; n(x) = NRPN x (transmit table of both systems: K BB2A, A A33A)
const n = (x) => 0x80 | x;
export const CTL = [67, 68, 69, 5, 8, 70, 71, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63,
  n(5), n(6), n(7), n(8), n(9), n(10), 72, 73, 74, 75, 76, 77, 104, 106, 103, 105, n(11), n(12), n(13), n(14), 102, 107, n(15), n(16), n(17),
  n(0), n(1), n(2), n(3), n(4), 112, 108, 109, 110, 111, 118, 114, 115, 116, 117, 113, 80, 81, 82, 83, 84, 85, 78, 79, 65, n(18), n(19), n(20),
  9, 87, 88, 3, 89, 95, 14, 15, 33, 34, 35, 36, 37, 90, 16, 17, 92, 18, 19, 20, 21, 22, 23, 91, 24, 25, 93, 26, 27, 28, 29, 30, 31, 10, 12, 13, 94,
  n(21), n(22), n(23), n(24), 119, n(25), n(26)];

const RESERVED = 'Reserved';
const MODS = 'Wheel, aftertouch, breath';
const osc = (i) => {
  const b = 7 + 8 * i;
  const g = `Oscillator ${i + 1}`;
  return [
    [5, 'osc', g, 'Wave', bit(2 * i, 2, WAVES)],
    [6, 'osc', g, 'Octave', bit(2 * i, 2, named(['-1', '0', '+1', '+2']))],
    [b, 'osc', g, 'Semitone', 'st12'], [b + 1, 'osc', g, 'Detune', 'cents'],
    [b + 5, 'osc', g, 'Pulse width', 's'], [b + 6, 'osc', g, 'PWM from LFO 2', 's'], [b + 7, 'osc', g, 'PWM from Mod envelope', 's'],
    [b + 3, 'osc', g, 'Pitch from LFO 1', 's'], [b + 4, 'osc', g, 'Pitch from Mod envelope', 's'],
    [b + 2, 'osc', g, 'Pitchbend range', 'st12'],
  ];
};
const lfo = (i) => {
  const b = 0x48 + 3 * i;
  const g = `LFO ${i + 1}`;
  return [
    [0x4e, 'lfo', g, 'Wave', bit(2 + 2 * i, 2, LFO_WAVES)], [b, 'lfo', g, 'Speed', 'u'], [b + 1, 'lfo', g, 'Sync', 'sync', 'Off: the Speed knob'], [b + 2, 'lfo', g, 'Delay', 'u'],
    [0x4e, 'lfo', g, 'Delay trigger', bit(i, 1, TRIG)],
    [0x4f, 'lfo', g, 'Key sync', bit(1 + 3 * i, 1, ONOFF)], [0x4f, 'lfo', g, 'Key sync phase shift', bit(3 * i, 1, ONOFF)],
    [0x4f, 'lfo', g, 'Common', bit(2 + 3 * i, 1, ONOFF, 'On: all voices share one phase')],
  ];
};
const SRC = [['Wheel', 0], ['Aftertouch', 1], ['Breath', 2]];
const RATIO = named(['1/1', '4/3', '3/4', '3/2', '2/3', '2/1', '1/2', '3/1', '1/3', '4/1', '1/4', '1/Off', 'Off/1']);
const POSITION = named(['Off', 'Left', 'Middle', 'Right']);
// [byte, section, group, label, type, help, row]
export const ROWS = [
  ...osc(0), ...osc(1), ...osc(2),
  [6, 'osc', 'Oscillators', 'Sync 1 > 2', bit(6, 1, ONOFF, 'Oscillator 2 synced to oscillator 1')],
  [0x50, 'osc', 'Oscillators', 'Start phase', { shift: 3, bits: 4, options: [[0, 'Off (free running)'], ...Array.from({ length: 15 }, (_, i) => [i + 1, `${i + 1} (${i * 24}°)`])] }],
  [2, 'osc', 'Oscillators', 'VCO drift', 'u'],
  [0x38, 'osc', 'FM, oscillator 3 > 2', 'Level', 'u'], [0x39, 'osc', 'FM, oscillator 3 > 2', 'Envelope depth', 's'], [0x3b, 'osc', 'FM, oscillator 3 > 2', 'Attack', 'u'],
  [0x3c, 'osc', 'FM, oscillator 3 > 2', 'Decay', 'u'], [0x3a, 'osc', 'FM, oscillator 3 > 2', 'Velocity', 's'], [0x50, 'osc', 'FM, oscillator 3 > 2', 'Trigger', bit(2, 1, TRIG)],
  [0x25, 'filter', 'Mixer', 'Osc 1', 'u'], [0x26, 'filter', 'Mixer', 'Osc 2', 'u'], [0x27, 'filter', 'Mixer', 'Osc 3', 'u'], [0x28, 'filter', 'Mixer', 'Noise', 'u'],
  [0x29, 'filter', 'Mixer', 'Ring 1 x 2', 'u'], [0x2a, 'filter', 'Mixer', 'Audio input', 'u'], [0x7d, 'filter', 'Mixer', 'Program level', { min: 52, max: 76, format: signed }],
  [0x2e, 'filter', 'Filter', 'Frequency', 'u'], [0x2c, 'filter', 'Filter', 'Resonance', 'u'], [0, 'filter', 'Filter', 'Slope', bit(5, 1, named(['12 dB', '24 dB']))],
  [0x2b, 'filter', 'Filter', 'Drive', 'u'], [0x2d, 'filter', 'Filter', 'Q normalise', 'u', '127: no drive at full resonance'], [0x2f, 'filter', 'Filter', 'Key track', 'u', '127: follows the keys exactly'],
  [0x34, 'filter', 'Filter', 'Mod envelope', 's'], [0x33, 'filter', 'Filter', 'LFO 2', 's'],
  [0x3e, 'env', 'Amp envelope', 'Attack', 'u'], [0x3f, 'env', 'Amp envelope', 'Decay', 'u'], [0x40, 'env', 'Amp envelope', 'Sustain', 'u'], [0x41, 'env', 'Amp envelope', 'Release', 'u'],
  [0x3d, 'env', 'Amp envelope', 'Velocity', 's'], [0x50, 'env', 'Amp envelope', 'Trigger', bit(0, 1, TRIG)],
  [0x43, 'env', 'Mod envelope', 'Attack', 'u'], [0x44, 'env', 'Mod envelope', 'Decay', 'u'], [0x45, 'env', 'Mod envelope', 'Sustain', 'u'], [0x46, 'env', 'Mod envelope', 'Release', 'u'],
  [0x42, 'env', 'Mod envelope', 'Velocity', 's'], [0x50, 'env', 'Mod envelope', 'Trigger', bit(1, 1, TRIG)],
  [0x7b, 'env', 'Audio input', 'Triggers the envelopes', bit(5, 1, ONOFF)], [0x7b, 'env', 'Audio input', 'To the effects', bit(6, 1, ONOFF)],
  ...lfo(0), ...lfo(1),
  ...SRC.flatMap(([name, i]) => [[0x1f + i, 'lfo', MODS, 'Pitch', 's', '', name], [0x22 + i, 'lfo', MODS, 'Pitch, LFO 1', 's', '', name],
    [0x30 + i, 'lfo', MODS, 'Filter', 's', '', name], [0x35 + i, 'lfo', MODS, 'Filter, LFO 2', 's', '', name], [0x51 + i, 'lfo', MODS, 'Volume', 's', '', name]]),
  [0, 'voice', 'Voice', 'Mode', bit(3, 2, named(['Mono', 'Mono autoglide', 'Poly 1', 'Poly 2']), 'Poly 2: a repeated note takes the same voice')],
  [0, 'voice', 'Voice', 'Unison', bit(0, 3, [[0, 'Off'], ...Array.from({ length: 7 }, (_, i) => [i + 1, `${i + 2} voices`])])],
  [1, 'voice', 'Voice', 'Unison detune', 'u'],
  [3, 'voice', 'Voice', 'Portamento', 'u', '0: off'], [5, 'voice', 'Voice', 'Portamento curve', bit(6, 1, named(['Exponential', 'Linear']))], [4, 'voice', 'Voice', 'Pre-glide', 'st12'],
  [0x58, 'voice', 'Arpeggiator', 'Arpeggiator', bit(2, 1, ONOFF)], [0x57, 'voice', 'Arpeggiator', 'Pattern', { options: named(['Up', 'Down', 'Up / down 1', 'Up / down 2', 'Order played', 'Random']) }],
  [0x58, 'voice', 'Arpeggiator', 'Octaves', bit(0, 2, named(['1', '2', '3', '4']))], [0x54, 'voice', 'Arpeggiator', 'Tempo', 'bpm', 'Also the clock of every Sync setting'],
  [0x55, 'voice', 'Arpeggiator', 'Step', { options: named(SYNC.slice(0, 16)) }], [0x56, 'voice', 'Arpeggiator', 'Gate time', 'u', '100 and up: tied notes in the mono modes'],
  [0x58, 'voice', 'Arpeggiator', 'Latch', bit(4, 1, ONOFF)], [0x58, 'voice', 'Arpeggiator', 'Key sync', bit(3, 1, ONOFF)],
  [0x58, 'voice', 'Arpeggiator', 'Notes', bit(5, 2, named(['INT', 'EXT', 'I+E', 'E+PLAY']), 'As the unit shows it: internal, external, both')],
  [0x64, 'fx', 'Delay', 'Send', 'u'], [0x66, 'fx', 'Delay', 'Time', 'u'], [0x67, 'fx', 'Delay', 'Sync', { options: syncOff(20) }, 'Off: the Time setting'], [0x68, 'fx', 'Delay', 'Feedback', 'u'],
  [0x69, 'fx', 'Delay', 'Stereo width', 'u'], [0x6a, 'fx', 'Delay', 'Left / right ratio', { options: RATIO }], [0x65, 'fx', 'Delay', 'Wheel', 's'],
  [0x6b, 'fx', 'Reverb', 'Send', 'u'], [0x79, 'fx', 'Reverb', 'Type', bit(0, 3, named(['Chamber', 'Small room', 'Large room', 'Small hall', 'Large hall', 'Great hall']))],
  [0x6d, 'fx', 'Reverb', 'Decay', 'u'], [0x6c, 'fx', 'Reverb', 'Wheel', 's'],
  [0x6e, 'fx', 'Chorus', 'Send', 'u'], [0x79, 'fx', 'Chorus', 'Type', bit(3, 1, named(['Chorus', 'Phaser']))], [0x70, 'fx', 'Chorus', 'Rate', 'u'], [0x71, 'fx', 'Chorus', 'Sync', 'sync', 'Off: the Rate setting'],
  [0x72, 'fx', 'Chorus', 'Feedback', 's'], [0x73, 'fx', 'Chorus', 'Mod depth', 'u'], [0x74, 'fx', 'Chorus', 'Mod centre', 's'],
  [0x7a, 'fx', 'Chorus', 'Start position', bit(0, 2, POSITION)], [0x6f, 'fx', 'Chorus', 'Wheel', 's'],
  [0x61, 'fx', 'Distortion', 'Level', 'u'], [0x63, 'fx', 'Distortion', 'Level comp.', 'u', 'Compensation for the louder sound'], [0x62, 'fx', 'Distortion', 'Wheel', 's'],
  [0x5c, 'fx', 'EQ', 'Depth', 's', 'Below 0: low pass, above 0: high pass'], [0x5d, 'fx', 'EQ', 'Frequency', 'u'], [0x60, 'fx', 'EQ', 'Mod depth', 'u'], [0x5e, 'fx', 'EQ', 'Mod rate', 'u'],
  [0x5f, 'fx', 'EQ', 'Sync', 'sync', 'Off: the Mod rate setting'], [0x7a, 'fx', 'EQ', 'Start position', bit(4, 2, named(['Off', 'Low', 'Middle', 'High']))],
  [0x75, 'fx', 'Panning', 'Position', 'pan'], [0x78, 'fx', 'Panning', 'Mod depth', 'u'], [0x76, 'fx', 'Panning', 'Rate', 'u'], [0x77, 'fx', 'Panning', 'Sync', 'sync', 'Off: the Rate setting'],
  [0x7a, 'fx', 'Panning', 'Start position', bit(2, 2, POSITION)],
  [0x59, 'fx', 'Vocoder', 'Balance', 'off', '64: vocoder only, 127: modulator only'], [0x5a, 'fx', 'Vocoder', 'Stereo width', 'u'], [0x5b, 'fx', 'Vocoder', 'Sibilance level', 'u'],
  [0x7b, 'fx', 'Vocoder', 'Sibilance type', bit(3, 1, named(['High pass', 'Noise']))],
  [0x7f, 'panel', 'Panel selection', 'Oscillator', bit(0, 2, named(['1', '2', '3']))], [0x7f, 'panel', 'Panel selection', 'Mixer', bit(2, 2, named(['Noise', 'Ring 1 x 2', 'Audio input']))],
  [0x7f, 'panel', 'Panel selection', 'Pulse width', bit(4, 2, named(['Position', 'LFO 2', 'Mod envelope']))], [0x7f, 'panel', 'Panel selection', 'LFO', bit(6, 1, named(['1', '2']))],
  [0x7e, 'panel', 'Panel selection', 'Effect', bit(0, 3, named(['Delay', 'Reverb', 'Chorus', 'Distortion', 'EQ', 'Panning', 'Vocoder']))],
  [0x7e, 'panel', 'Keyboard', 'Octave', { shift: 3, bits: 4, signed: true, options: Array.from({ length: 10 }, (_, i) => [i - 4, i > 4 ? `+${i - 4}` : String(i - 4)]) }],
  // values neither system reads: not shown, kept in the data, so a backup restores exactly
  [0x47, 'panel', RESERVED, 'Byte 71', 'u'], [0x7c, 'panel', RESERVED, 'Byte 124', 'u'], [0, 'panel', RESERVED, 'Byte 0, bit 6', { shift: 6, bits: 1 }],
  [0x4e, 'panel', RESERVED, 'Byte 78, bit 6', { shift: 6, bits: 1 }], [0x4f, 'panel', RESERVED, 'Byte 79, bit 6', { shift: 6, bits: 1 }],
  [0x79, 'panel', RESERVED, 'Byte 121, bits 4-6', { shift: 4, bits: 3 }], [0x7a, 'panel', RESERVED, 'Byte 122, bit 6', { shift: 6, bits: 1 }],
  [0x7b, 'panel', RESERVED, 'Byte 123, bits 0-2', { shift: 0, bits: 3 }], [0x7b, 'panel', RESERVED, 'Byte 123, bit 4', { shift: 4, bits: 1 }],
];
const hex = (v) => v.toString(16).padStart(2, '0');

/** The program parameters: {key: 'b<byte>' or 'b<byte>.<shift>', byte, ctl}. */
export function programParams(kbd) {
  return ROWS.map(([byte, section, group, label, type, help, row]) => {
    const spec = typeof type === 'string' ? T[type] : type;
    const kept = !kbd && byte === 0x7e; // the A-Station has neither
    const reserved = group === RESERVED || kept;
    return {
      key: `b${hex(byte)}${spec.bits ? `.${spec.shift}` : ''}`, byte, ctl: CTL[byte], offset: byte, section, group: kept ? RESERVED : group,
      label: kept ? `K-Station: ${label === 'Octave' ? 'keyboard octave' : 'effect selected'}` : label, ...spec, ...(spec.options ? { control: 'list' } : {}), ...(help ? { help } : {}), row,
      ...(reserved ? { readOnly: true, hidden: true, generator: false } : {}), ...(section === 'panel' ? { generator: false } : {}),
    };
  });
}

// ------------------------------------------------------------------ messages
const HEAD = [0xf0, 0x00, 0x20, 0x29, 0x01];
const LEN = { 0x00: 142, 0x01: 142, 0x02: 270, 0x03: 270 };
const DATA = 13; // where the data starts
/** A message of either model: its type for a whole data message or a request, or null. */
export function kindOf(raw) {
  if (!raw || raw.length < 14 || HEAD.some((b, i) => raw[i] !== b) || (raw[5] !== 0x40 && raw[5] !== 0x41) || raw[raw.length - 1] !== 0xf7) return null;
  const t = raw[7];
  if (t >= 0x40 && t <= 0x43) return raw.length === 14 ? t : null;
  if (raw.length !== LEN[t]) return null;
  return (t === 1 || t === 2) && (raw[12] > 99 || (t === 2 && raw[12] & 1)) ? null : t;
}
const dev = (ctx) => ctx?.deviceId ?? 0x7f;

/** The messages for a model: {model, version: [2 bytes]} (sent with the data; both systems change data of OS 1). */
export function messages({ model, version }) {
  const m = (ctx, type, control, bank, prog, data = []) => [...HEAD, model, dev(ctx), type, control, ...version, bank, prog, ...Array.from(data, (x) => x & 0x7f), 0xf7];
  return {
    request: (type, ctx, bank = 0, prog = 0) => m(ctx, type, bank ? 1 : 0, bank, prog),
    program: (d, ctx) => m(ctx, 0x00, 0, 0, 0, d.slice(0, SIZE)),
    store: (bank, prog, d, ctx) => m(ctx, 0x01, 1, bank, prog, d.slice(0, SIZE)),
    pair: (bank, prog, d, ctx) => m(ctx, 0x02, 1, bank, prog, d.slice(0, 2 * SIZE)),
    global: (d, ctx) => m(ctx, 0x03, 0, 0, 0, d.slice(0, GSIZE)),
  };
}

/** The program(s) of a data message. A program from OS 8.07 or older has no filter drive (as both systems load it). */
export function decodePrograms(raw) {
  const out = [];
  for (let o = DATA; o + SIZE < raw.length; o += SIZE) {
    const d = Uint8Array.from(raw.slice(o, o + SIZE));
    if (raw[9] * 128 + raw[10] <= 8 * 128 + 7) d[0x2b] = 0;
    out.push(d);
  }
  return out;
}
export const decodeProgram = (raw) => decodePrograms(raw)[0];
export const decodeGlobal = (raw) => Uint8Array.from(raw.slice(DATA, DATA + GSIZE));
/** A memory dump as it can be sent back: with the control byte that makes the unit take the bank in the message. */
export function sendable(raw) {
  const o = Array.from(raw);
  if ([1, 2].includes(kindOf(raw)) && raw[11] >= 1 && raw[11] <= 4) o[8] = 1;
  return o;
}

const heard = new WeakMap(); // global data whose receive channel was changed here: the channel the unit listens on
const globalOf = (ctx) => (ctx?.data?.global && ctx.loaded?.has?.('global') ? ctx.data.global : null);
/** The channel the unit listens on: its global setting once read, else the module's channel. */
export function rxChannel(ctx) {
  const g = globalOf(ctx);
  return g ? (heard.get(g) ?? g[4]) & 15 : ctx?.channel ?? 0;
}
const control = (ch, c, v) => (c & 0x80 ? [[0xb0 | ch, 98, c & 0x7f], [0xb0 | ch, 6, v]] : [[0xb0 | ch, c, v]]);

// ------------------------------------------------------------------ starting points
const INIT = '30190000403a054040424040404040404042404040404040404240404040404040404940407f00000000000000407f7f4040404040404040004040003c40025a7f28'
  + '40024100410044003244003200093f4040403803400000007f4040400a000000406400404000407f0000405a004014004a40404014000004000000400000';
/** The basic program both systems hold (one sawtooth, open filter). */
export const initProgram = () => Uint8Array.from(INIT.match(/../g), (x) => parseInt(x, 16));
export function initGlobal() {
  const d = new Uint8Array(GSIZE);
  d.set([1, 0, 1, 127, 0, 0, 3, 3, 3, 3, 0, 1, 64, 1, 0, 64, 64, 0, 64]);
  return d;
}

// ------------------------------------------------------------------ settings
const CHANNELS = Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]);
export const slotName = (bank, i) => String(bank * 100 + i);
const START = BANKS.flatMap((b) => Array.from({ length: 100 }, (_, i) => [b * 100 + i, slotName(b, i)]));
/** Global settings: byte, group, label, spec. Each from byte 4 on has the NRPN 28 above its place; the K-Station has three more. */
function globalParams(kbd) {
  const rows = [
    [4, 'MIDI', 'Receive channel', { options: CHANNELS }], [5, 'MIDI', 'Transmit channel', { options: CHANNELS, help: 'For the knobs and buttons' }],
    ...(kbd ? [[20, 'MIDI', 'Keyboard transmit channel', { options: CHANNELS, help: 'For the keys and wheels' }]] : []),
    [3, 'MIDI', 'Local control', { options: [[0, 'Off'], [127, 'On']] }],
    [10, 'Clock', 'MIDI clock', { options: named(['Auto', 'Internal', 'External', 'Internal, sent', 'External, sent']) }],
    [17, 'Clock', 'Global sync', { options: named(['Note, all notes off', 'Note after a program change', 'Song start']), help: 'What restarts the LFOs and effects set to Common or a start position' }],
    [12, 'Sound', 'Master tune', { ...T.s, format: signedIn('ct') }], [13, 'Sound', 'Velocity curve', { options: named(['Soft', 'Hard']) }],
    [14, 'Audio input', 'Sensitivity', { options: named(['Line', 'Mic']) }], [15, 'Audio input', 'Trim', { min: 54, max: 84, format: signedIn('dB') }],
    [16, 'Audio input', 'Trigger level', { ...T.u, help: '0 is the most sensitive' }],
    [18, 'Display', 'Value display time', { ...T.u, help: '0: not shown. How long a moved control stays on the display' }], [19, 'Display', 'Menus open at', { options: named(['The first page', 'The page last used']) }],
    ...(kbd ? [[21, 'Display', 'Values in program mode', { options: named(['For the display time', 'Permanent']) }],
      [22, 'Keyboard', 'Octave buttons', { options: named(['Stop held notes', 'Keep held notes']) }]] : []),
    ...[6, 7, 8, 9, 11].map((b) => [b, RESERVED, `Byte ${b}`, { ...T.u, readOnly: true, hidden: true }]),
  ];
  return [
    ...rows.map(([offset, group, label, spec]) => ({
      key: `g${offset}`, offset, group, label, ...spec, ...(spec.options ? { control: 'list' } : {}), ...(offset === 4 ? { set: (d, v) => { if (!heard.has(d)) heard.set(d, d[4]); d[4] = v; } } : {}),
      send: (v, ctx, d) => {
        if (spec.readOnly) return null;
        const out = control(rxChannel(ctx), offset === 3 ? 122 : 0x80 | (offset + 28), v);
        if (offset === 4) heard.set(d, v);
        return out;
      },
    })),
    { key: 'start', offset: 0, size: 2, group: 'Start', label: 'Program at power on', options: START, get: (d) => d[0] * 100 + d[1],
      set: (d, v) => { d[0] = Math.max(1, Math.floor(v / 100)); d[1] = v % 100; }, send: () => null, help: 'Taken with Store settings' },
    { key: 'protect', offset: 2, group: 'Start', label: 'Memory protect', options: [[0, 'On'], [1, 'Off']], readOnly: true, send: () => null, help: 'Can only be changed on the unit' },
  ];
}

// ------------------------------------------------------------------ demo mode: a unit in memory
function simulator(M, model) {
  const ccByte = new Map(CTL.map((c, b) => [c, b]));
  const make = (i) => { const d = initProgram(); d[0x2e] = 40 + ((i * 23) % 88); d[0x2c] = (i * 31) % 100; d[5] = (i % 4) | ((i % 3) << 2) | 0x20; d[0x26] = (i * 13) % 127; d[0x34] = 64 + ((i * 17) % 60); d[0x6b] = (i * 7) % 100; return d; };
  return () => {
    const st = { mem: Array.from({ length: 400 }, (_, i) => make(i)), bank: 1, edit: make(0), global: initGlobal(), nrpn: -1 };
    const at = (bank, prog) => (bank - 1) * 100 + prog;
    return {
      state: st,
      handle(m) {
        const s = m[0] & 0xf0;
        if (s === 0xc0 || s === 0xb0) {
          if ((m[0] & 15) !== st.global[4]) return [];
          if (s === 0xc0) { if (m[1] < 100) st.edit = Uint8Array.from(st.mem[at(st.bank, m[1])]); return []; }
          let c = m[1];
          if (c === 32) { if (m[2] >= 1 && m[2] <= 4) st.bank = m[2]; return []; }
          if (c === 122) { st.global[3] = m[2]; return []; }
          if (c === 98) { st.nrpn = m[2]; return []; }
          if (c === 6) c = 0x80 | st.nrpn;
          if (ccByte.has(c)) st.edit[ccByte.get(c)] = m[2];
          else if (c >= 0xa0 && c <= (model === 0x41 ? 0xb2 : 0xaf)) st.global[c - 0x80 - 28] = m[2];
          return [];
        }
        const k = kindOf(m);
        if (k === null) return m[0] === 0xf0 && m[1] !== 0x7e ? null : [];
        if (m[6] !== 0x7f && m[6] !== st.global[4]) return [];
        const ctx = { deviceId: 0x7f };
        const bank = m[8] ? m[11] : st.bank;
        const prog = m[12];
        const valid = bank >= 1 && bank <= 4 && prog < 100;
        if (k === 0x40) return [M.program(st.edit, ctx)];
        if (k === 0x41) return valid ? [M.store(bank, prog, st.mem[at(bank, prog)], ctx)] : [];
        if (k === 0x42) return valid && !(prog & 1) ? [M.pair(bank, prog, [...st.mem[at(bank, prog)], ...st.mem[at(bank, prog + 1)]], ctx)] : [];
        if (k === 0x43) return [M.global(st.global, ctx)];
        if (k === 0x00) { st.edit = decodeProgram(m); return []; }
        if (st.global[2] === 0) return []; // Memory protect
        if (k === 0x03) st.global = decodeGlobal(m);
        else if (valid) decodePrograms(m).forEach((d, i) => { st.mem[at(bank, prog + i)] = d; });
        return [];
      },
    };
  };
}

// ------------------------------------------------------------------ the definition
/** {id, name, model, version, kbd (the K-Station), unitSetup} */
export function stationDefinition({ id, name, model, version, kbd, unitSetup }) {
  const M = messages({ model, version });
  const params = programParams(kbd);
  const byCtl = new Map(CTL.map((c, b) => [c, b]));
  const TR = stationTranslator(params, { modelId: id, unitName: name });
  const labelOf = (raw) => {
    const k = kindOf(raw);
    if (k === 0) return 'Current program';
    if (k === 1) return `Program ${slotName(raw[11], raw[12])}`;
    if (k === 2) return `Programs ${slotName(raw[11], raw[12])} and ${slotName(raw[11], raw[12] + 1)}`;
    return k === 3 ? 'Global settings' : null;
  };
  let nrpn = -1;
  return {
    coverage: `Edits every value of an ${kbd ? 'K-Station' : 'A-Station'} program and the global settings, reads and stores the 400 programs, for OS 2.1. Checked against the unit's own OS in an emulator, not on hardware.`.replace('an K', 'a K'),
    sysex: { manufacturer: [0x00, 0x20, 0x29], model, deviceIdDefault: 0x7f },
    unitSetup,
    minGap: 20,
    // a program into memory: a 256-byte page of the flash is erased and written
    gapAfter: (m) => ([1, 2, 3].includes(kindOf(m)) ? 100 : 0),
    // each unit takes the other's messages; the model byte tells which one sent them
    recognise: (raw) => kindOf(raw) !== null && raw[5] === model,
    describe: (raw) => {
      const k = kindOf(raw);
      if (k === null) return null;
      const who = raw[5] === 0x40 ? 'A-Station' : 'K-Station';
      if (k < 0x40) return `${who} ${labelOf(raw)}`;
      return `${who} request: ${{ 0x40: 'current program', 0x41: `program ${slotName(raw[11], raw[12])}`, 0x42: `programs ${slotName(raw[11], raw[12])} and ${slotName(raw[11], raw[12] + 1)}`, 0x43: 'global settings' }[k]}`;
    },
    simulate: simulator(M, model),
    libraryItems: (msgs) => msgs.filter((m) => kindOf(m) !== null && kindOf(m) < 0x40).flatMap((m, i) => {
      const k = kindOf(m);
      if (k === 2) return decodePrograms(m).map((d, j) => ({ key: `${i}.${j}`, label: `Program ${slotName(m[11], m[12] + j)}`, name: '', object: 'program', data: d, msgs: [M.store(m[11], m[12] + j, d, {})] }));
      return [{ key: String(i), label: labelOf(m), name: '', msgs: [sendable(m)], ...(k === 3 ? { object: 'global' } : { object: 'program', data: decodeProgram(m) }) }];
    }),
    objects: [
      {
        key: 'program', page: 'Program', icon: '◆', label: 'Program', size: SIZE, autoLoad: true,
        init: initProgram, params, cols: 3, name: () => '',
        sections: [{ key: 'osc', label: 'Oscillators' }, { key: 'filter', label: 'Mixer and filter' }, { key: 'env', label: 'Envelopes' }, { key: 'lfo', label: 'LFOs and controllers' },
          { key: 'voice', label: 'Voice and arpeggiator' }, { key: 'fx', label: 'Effects' }, { key: 'panel', label: 'Panel' }],
        layout: [...new Set(params.map((p) => p.group))].filter((g) => g !== RESERVED).map((group) => (group === MODS
          ? { group, wide: true, rows: SRC.map(([label]) => ({ label, keys: params.filter((p) => p.row === label).map((p) => p.key) })) } : { group })).concat([{ group: RESERVED }]),
        groupInfo: {
          'Panel selection': { note: 'What the panel\'s select buttons point at. Stored with the program, no effect on the sound.' },
        },
        note: 'Changes are heard at once and are not stored: use Store on a program to keep them. Programs have no names.',
        request: (ctx) => M.request(0x40, ctx), match: (raw) => kindOf(raw) === 0x00, decode: decodeProgram,
        sendParam: (p, _v, d, ctx) => (p.readOnly ? null : control(rxChannel(ctx), p.ctl, d[p.byte])),
        sendAll: { label: `Send to the ${name}`, title: 'Send the whole program to the edit buffer (heard at once, not stored)', build: (d, ctx) => M.program(d, ctx) },
        toSyx: (d, ctx) => M.program(d, ctx),
        fromSyx: (msgs) => { const m = msgs.find((r) => [0, 1, 2].includes(kindOf(r))); return m ? decodeProgram(m) : null; },
        // the unit's knobs send the same controllers, on its transmit channel
        receive: (raw, d, ctx) => {
          if (kindOf(raw) === 0x00) return decodeProgram(raw);
          const g = globalOf(ctx);
          if ((raw[0] & 0xf0) !== 0xb0 || (raw[0] & 15) !== (g ? g[5] : ctx?.channel ?? 0)) return null;
          if (raw[1] === 98) { nrpn = raw[2]; return null; }
          if (raw[1] === 99) { nrpn = -1; return null; }
          const b = byCtl.get(raw[1] === 6 && nrpn >= 0 ? 0x80 | nrpn : raw[1]);
          if (b === undefined) return null;
          const o = Uint8Array.from(d);
          o[b] = raw[2];
          return o;
        },
        actions: [{ label: 'Init', title: 'Start from the unit\'s basic sound (not sent until you change something or press Send)', run: (api) => api.setData(initProgram()) }],
        slots: {
          label: 'Programs', banks: BANKS.map((b) => [b, `Bank ${b} (${b}00-${b}99)`]), count: () => 100, slotLabel: slotName, names: () => [],
          note: () => 'Store needs Memory protect off on the unit.',
          recall: (bank, i, ctx) => [[0xb0 | rxChannel(ctx), 32, bank], [0xc0 | rxChannel(ctx), i]],
          // the stored program; it goes to the edit buffer too, so that the unit plays what the editor shows
          fetch: async (api, bank, i) => {
            const d = await api.request(M.request(0x41, api.ctx, bank, i), (raw) => kindOf(raw) === 1 && raw[11] === bank && raw[12] === i, decodeProgram);
            api.send(M.program(d, api.ctx));
            return d;
          },
          store: (bank, i, ctx, d) => M.store(bank, i, d, ctx),
        },
        generator: true,
        toCommon: (d) => TR.toCommon(d),
        fromCommon: (c, base) => TR.fromCommon(c, base),
      },
      {
        key: 'global', page: 'Global', icon: '⚙', label: 'Global settings', size: GSIZE, autoLoad: true, init: initGlobal, params: globalParams(kbd), cols: 3,
        layout: ['MIDI', 'Clock', 'Sound', 'Audio input', 'Display', ...(kbd ? ['Keyboard'] : []), 'Start', RESERVED].map((group) => ({ group })),
        note: 'Changes work at once and are lost at power off. Store settings keeps them: it needs Memory protect off on the unit.',
        request: (ctx) => M.request(0x43, ctx), match: (raw) => kindOf(raw) === 0x03, decode: decodeGlobal,
        sendAll: { label: 'Store settings', title: 'Write all global settings into the unit\'s memory', build: (d, ctx) => M.global(d, ctx) },
        toSyx: (d, ctx) => M.global(d, ctx),
        fromSyx: (msgs) => { const m = msgs.find((r) => kindOf(r) === 3); return m ? decodeGlobal(m) : null; },
        receive: (raw) => (kindOf(raw) === 3 ? decodeGlobal(raw) : null),
      },
    ],
    requests: [
      { label: 'Current program', bytes: (ctx) => M.request(0x40, ctx) },
      { label: 'Global settings', bytes: (ctx) => M.request(0x43, ctx) },
    ],
    fullDump: [
      ...BANKS.flatMap((b) => Array.from({ length: 50 }, (_, i) => ({
        label: `Programs ${slotName(b, 2 * i)} and ${slotName(b, 2 * i + 1)}`, entry: `Programs, bank ${b}`, group: `Programs, bank ${b}`, bytes: (ctx) => M.request(0x42, ctx, b, 2 * i),
        expect: 1, timeout: 3000, seconds: 0.15, accept: (raw) => kindOf(raw) === 2 && raw[11] === b && raw[12] === 2 * i,
      }))),
      { request: 'Global settings', expect: 1, accept: (raw) => kindOf(raw) === 3 },
    ],
    // saved as they can be sent back (see sendable)
    afterFullDump: async ({ results }) => { for (const r of results) r.messages = (r.messages || []).map((m) => Uint8Array.from(sendable(m))); },
  };
}
