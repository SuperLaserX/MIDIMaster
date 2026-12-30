// Novation KS4, KS5 and KS Rack: one editor for the three, from their operating system (one image for all, 2.1.02, H8S),
// run in an emulator of the board (tools/novation/h8/ks_board.mjs). See docs/devices/novation-ks.md: every byte, its
// controller, the text the display shows.
//
// SysEx F0 00 20 29 01 42 <7F or the global channel> <type> <control> <version, 2 bytes> <bank> <program> [data] F7.
//   00 program to the edit buffer (256 bytes)   01 program into memory   02 performance to the edit buffer (1024)
//   03 performance into memory   04 global settings (256, written to memory)
//   40 current program   41 stored program (banks 1-4)   44 global settings: the requests the OS answers
// Performances, and the programs of the drum banks 5-8 by number, cannot be requested: a performance comes from the unit's
// own Dump menu; a drum program is selected (CC 32, program change) and read from the edit buffer.
// 00 is taken in program mode only, 02 in performance mode only. CC 32 = 21h-28h: program mode and bank 1-8, 41h:
// performance mode. Stores and the global settings are refused while Memory Protect is on. No acknowledge.
//
// Program bytes 00-B2 and B4-BA also have a controller or an NRPN (CC 98 number, CC 6 value) carrying the raw byte.

import { named } from '../../core/model/memmap.js';
import { programList } from '../generic/program-list.js';
import { SYNC } from './novation-station-common.js';
import { ksTranslator, programCategory, setProgramCategory } from './novation-ks-translate.js';

export const PSIZE = 256; // a program or one part of a performance
export const PERF_SIZE = 1024;
export const GSIZE = 256;
export const USED = 0xd1; // the bytes of a program that are stored; the edit buffer holds other values behind them
export const BANKS = [1, 2, 3, 4, 5, 6, 7, 8];
export const NAME_AT = 0x97;
export const PERF_NAME = 0xc0;
export const countOf = (bank) => (bank <= 4 ? 100 : 50);
export const range = (n, from = 0) => Array.from({ length: n }, (_, i) => i + from);
const two = (n) => String(n).padStart(2, '0');

export const ONOFF = named(['Off', 'On']);
const TRIG = named(['Single', 'Multi']);
const WAVES = named(['Sine', 'Triangle', 'Sawtooth', 'Square / pulse', 'White noise', 'High pass noise', 'Band pass noise', 'High + band pass noise', 'Organ', 'Harpsichord', 'Electric piano',
  'Slap bass', 'Rhodes piano', 'Rhodes tine', 'Wurly EP', 'Clavinet', 'Analogue bass', 'Kick 1', 'Kick 2', 'Kick 3', 'Snare 1', 'Snare 2', 'Snare 3', 'Tom start', 'Rimshot', 'Sticks',
  'Closed hi-hat', 'Open hi-hat', 'Tambourine', 'Conga', 'Cowbell', 'Cymbal']);
const LFO_WAVES = named(['Sine', 'Triangle', 'Sawtooth', 'Square', 'Random S/H', 'Quantised S/H', 'Crossfade', 'Exp decay 1', 'Exp decay 2', 'Exp decay 3', 'Exp attack 1', 'Exp attack 2', 'Exp attack 3',
  'Exp sustain 1', 'Exp sustain 2', 'Exp sustain 3', 'Piano envelope 1', 'Piano envelope 2', 'Piano envelope 3', 'Blipper', 'Chromatic', 'Major modes', 'Major 7', ...range(9, 1).map((i) => `Pattern ${i}`)]);
const ARP_PATTERNS = named(['Off', ...range(32, 1).map((i) => `Pattern ${i}`)]);
export const DRUM_PATTERNS = ['BALLAD1', 'BALLAD2', 'BOSSNOVA', 'BREAK', 'BUNGLE', 'DYNAMO', 'ELECTRO', 'FUNK', 'GARAGE1', 'GARAGE2', 'GARAGE3', 'GROOVE80', 'HAT', 'HOUSE1', 'HOUSE2', 'HOUSE3',
  'INDALOOP', 'KICK', 'KICKNHAT', 'MUSESICK', 'OH808OH', 'PASTLIFE', 'POP', 'REGAL', 'REGGAE', 'RONNIE', 'RULER', 'SLOBREAK', 'SLOGRUVE', 'SMACKED', 'SNARE', 'TRANCE', 'UMMM'];
export const CATEGORIES = ['Bass', 'Arpeggio', 'Motion', 'Dance', 'Pad', 'EP / Clav', 'Strings', 'Brass', 'Organ', 'Sweeps', 'Soft lead', 'Hard lead', 'Bells', 'SFX', 'Vocoder', 'Audio trigger', 'Drums',
  ...range(6, 1).map((i) => `User ${i}`), 'Init'];
const RATIO = named(['1/1', '4/3', '3/4', '3/2', '2/3', '2/1', '1/2', '3/1', '1/3', '4/1', '1/4', '1/Off', 'Off/1']);
const POSITION = named(['Off', 'Left', 'Middle', 'Right']);
const VELOCITY = named(['Normal', 'Inverse', 'Crossfade high', 'Crossfade low', ...[60, 70, 80, 90, 100, 110].flatMap((v) => [`Switch: up to ${v}`, `Switch: ${v + 1} and up`])]);
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (v) => `${NOTES[v % 12]}${Math.floor(v / 12) - 2}`;
export const NOTE_LIST = range(128).map((v) => [v, noteName(v)]);
export const CHANNELS = range(16).map((i) => [i, String(i + 1)]);
const syncOff = (n) => named(['Off', ...SYNC.slice(0, n - 1)]);
export const signed = (v) => (v > 64 ? `+${v - 64}` : String(v - 64));
export const signedIn = (unit) => (v) => `${signed(v)} ${unit}`;
export const T = {
  u: { min: 0, max: 127 },
  s: { min: 0, max: 127, format: signed },
  st12: { min: 52, max: 76, format: signedIn('st') },
  cents: { min: 14, max: 114, format: signedIn('ct') },
  off: { min: 0, max: 127, format: (v) => (v ? String(v) : 'Off') },
  bpm: { min: 0, max: 127, format: (v) => `${v + 64} BPM` },
  pan: { min: 0, max: 127, format: (v) => (v === 64 ? 'Center' : v < 64 ? `L${64 - v}` : `R${v - 64}`) },
  sync: { options: syncOff(35) },
  onoff: { options: ONOFF },
  note: { options: NOTE_LIST },
};
export const bit = (shift, bits, options, help) => ({ shift, bits, options, ...(help ? { help } : {}) });

// controller number of each byte 00-BA; n(x) = NRPN x (the OS's transmit table, 116A2); 0: none
const n = (x) => 0x80 | x;
export const CTL = [...'43 44 45 05 08 46 47 28 29 2a 2b 2c 2d 2e 2f 30 31 32 33 34 35 36 37 38 39 3a 3b 3c 3d 3e 3f 85 86 87 88 89 8a 48 49 4a 4b 4c 4d 68 6a 67 69 8b 8c 8d 8e 66 6b 8f 90 91 80 81 82 83 84 70 6c 6d 6e 6f 76 72 73 74 75 71 50 51 52 53 54 55 4e 4f 41 92 93 94 09 57 58 03 59 5f 0e 0f 21 22 23 24 25 5a 10 11 5c 12 13 14 15 16 17 5b 18 19 5d 1a 1b 1c 1d 1e 1f 0a 0c 0d 5e 95 96 97 98 77 99 9a'
  .split(' ').map((x) => parseInt(x, 16)), ...range(23, n(50)), ...range(16).map(() => 0), ...range(12, n(73)), 7, ...range(7, n(85))];
export const VOCODER_PART_CTL = n(100); // byte D0

export const RESERVED = 'Reserved';
export const MODS = 'Wheel, aftertouch, breath';
const osc = (i) => {
  const b = 7 + 8 * i;
  const g = `Oscillator ${i + 1}`;
  return [
    [0x80 + i, 'osc', g, 'Wave', { options: WAVES }], [6, 'osc', g, 'Octave', bit(2 * i, 2, named(['-1', '0', '+1', '+2']))],
    [b, 'osc', g, 'Semitone', 'st12'], [b + 1, 'osc', g, 'Detune', 'cents'],
    [b + 5, 'osc', g, 'Pulse width', 's'], [b + 6, 'osc', g, 'PWM from LFO 2', 's'], [b + 7, 'osc', g, 'PWM from Mod envelope', 's'],
    [b + 3, 'osc', g, 'Pitch from LFO 1', 's'], [b + 4, 'osc', g, 'Pitch from Mod envelope', 's'], [b + 2, 'osc', g, 'Pitchbend range', 'st12'],
    ...(i === 0 ? [[0xab, 'osc', g, 'Pitch from LFO 2', 's']] : []),
  ];
};
const lfo = (i) => {
  const b = 0x48 + 3 * i;
  const g = `LFO ${i + 1}`;
  return [
    [0x83 + i, 'lfo', g, 'Wave', { options: LFO_WAVES }], [b, 'lfo', g, 'Speed', 'u'], [b + 1, 'lfo', g, 'Sync', 'sync', 'Off: the Speed knob'], [b + 2, 'lfo', g, 'Delay', 'u'],
    [0x89 + i, 'lfo', g, 'Delay sync', 'sync', 'Off: the Delay setting'], [0x4e, 'lfo', g, 'Delay trigger', bit(i, 1, TRIG)], [0x85 + i, 'lfo', g, 'Unipolar', 'onoff'],
    [0x4f, 'lfo', g, 'One shot', bit(3 * i, 1, ONOFF)], [0x4f, 'lfo', g, 'Key sync', bit(1 + 3 * i, 1, ONOFF)], [0x87 + i, 'lfo', g, 'Start phase', 'u'],
    [0x4f, 'lfo', g, 'Common', bit(2 + 3 * i, 1, ONOFF, 'On: all voices share one phase')], [0xa9 + i, 'lfo', g, 'Velocity', 's'],
  ];
};
export const SRC = [['Wheel', 0], ['Aftertouch', 1], ['Breath', 2]];
export const GROUP = { mixer: 'Mixer', mix: 'Mixer modulation', filter: 'Filter', amp: 'Amp envelope', mod: 'Mod envelope', voice: 'Voice', arp: 'Arpeggiator', keys: 'Level and keys', fm: 'FM, oscillator 3 > 2' };
// [byte, section, group, label, type, help, row]
export const ROWS = [
  ...osc(0), ...osc(1), ...osc(2),
  [6, 'osc', 'Oscillators', 'Sync 1 > 2', bit(6, 1, ONOFF, 'Oscillator 2 synced to oscillator 1')], [0x93, 'osc', 'Oscillators', 'Start phase', 'off', 'Off: free running'], [2, 'osc', 'Oscillators', 'VCO drift', 'u'],
  [0x38, 'osc', GROUP.fm, 'Level', 'u'], [0x39, 'osc', GROUP.fm, 'Envelope depth', 's'], [0x3b, 'osc', GROUP.fm, 'Attack', 'u'], [0x3c, 'osc', GROUP.fm, 'Decay', 'u'], [0x3a, 'osc', GROUP.fm, 'Velocity', 's'],
  [0xac, 'osc', GROUP.fm, 'LFO 1', 's'], [0x50, 'osc', GROUP.fm, 'Trigger', bit(2, 1, TRIG)],
  [0x25, 'filter', GROUP.mixer, 'Osc 1', 'u'], [0x26, 'filter', GROUP.mixer, 'Osc 2', 'u'], [0x27, 'filter', GROUP.mixer, 'Osc 3', 'u'], [0x28, 'filter', GROUP.mixer, 'Noise', 'u'],
  [0x94, 'filter', GROUP.mixer, 'Noise type', { options: named(['White', 'High pass', 'Band pass', 'High + band pass']) }],
  [0x29, 'filter', GROUP.mixer, 'Ring 1 x 2', 'u'], [0x2a, 'filter', GROUP.mixer, 'Audio input', 'u'], [0x7d, 'filter', GROUP.mixer, 'Program boost', { min: 0, max: 30, format: (v) => `${v} dB` }],
  [0x8d, 'filter', GROUP.mix, 'Osc 1, LFO 1', 's'], [0x8e, 'filter', GROUP.mix, 'Osc 2, LFO 2', 's'], [0x8f, 'filter', GROUP.mix, 'Osc 3, FM envelope', 's'], [0x90, 'filter', GROUP.mix, 'Noise, LFO 1', 's'],
  [0x91, 'filter', GROUP.mix, 'Ring, LFO 1', 's'], [0x92, 'filter', GROUP.mix, 'Audio, LFO 1', 's'],
  [0x8c, 'filter', GROUP.filter, 'Type', { options: named(['Low pass', 'Band pass', 'High pass']) }], [0x2e, 'filter', GROUP.filter, 'Frequency', 'u'], [0x2c, 'filter', GROUP.filter, 'Resonance', 'u'],
  [0, 'filter', GROUP.filter, 'Slope', bit(5, 1, named(['12 dB', '24 dB']))], [0x2b, 'filter', GROUP.filter, 'Drive', 'u'], [0x2d, 'filter', GROUP.filter, 'Q normalise', 'u', '127: no drive at full resonance'],
  [0x2f, 'filter', GROUP.filter, 'Key track', 'u', '127: follows the keys exactly'], [0x34, 'filter', GROUP.filter, 'Mod envelope', 's'], [0x33, 'filter', GROUP.filter, 'LFO 2', 's'], [0x96, 'filter', GROUP.filter, 'Velocity', 's'],
  [0x3e, 'env', GROUP.amp, 'Attack', 'u'], [0x3f, 'env', GROUP.amp, 'Decay', 'u'], [0x40, 'env', GROUP.amp, 'Sustain', 'u'], [0x41, 'env', GROUP.amp, 'Release', 'u'], [0x3d, 'env', GROUP.amp, 'Velocity', 's'],
  [0x50, 'env', GROUP.amp, 'Trigger', bit(0, 1, TRIG)],
  [0x43, 'env', GROUP.mod, 'Attack', 'u'], [0x44, 'env', GROUP.mod, 'Decay', 'u'], [0x45, 'env', GROUP.mod, 'Sustain', 'u'], [0x46, 'env', GROUP.mod, 'Release', 'u'], [0x42, 'env', GROUP.mod, 'Velocity', 's'],
  [0x50, 'env', GROUP.mod, 'Trigger', bit(1, 1, TRIG)],
  [0x7b, 'env', 'Audio input', 'Triggers the envelopes', bit(5, 1, ONOFF)], [0x7b, 'env', 'Audio input', 'To the effects', bit(6, 1, ONOFF)],
  ...lfo(0), ...lfo(1),
  ...SRC.flatMap(([name, i]) => [[0x1f + i, 'lfo', MODS, 'Pitch', 's', '', name], [0x22 + i, 'lfo', MODS, 'Pitch, LFO 1', 's', '', name],
    [0x30 + i, 'lfo', MODS, 'Filter', 's', '', name], [0x35 + i, 'lfo', MODS, 'Filter, LFO 2', 's', '', name], [0x51 + i, 'lfo', MODS, 'Volume', 's', '', name]]),
  [0, 'voice', GROUP.voice, 'Mode', bit(3, 2, named(['Mono', 'Mono autoglide', 'Poly 1', 'Poly 2']), 'Poly 2: a repeated note takes the same voice')],
  [0, 'voice', GROUP.voice, 'Unison', bit(0, 3, [[0, 'Off'], ...range(7, 1).map((i) => [i, `${i + 1} voices`])])], [1, 'voice', GROUP.voice, 'Unison detune', 'u'],
  [3, 'voice', GROUP.voice, 'Portamento', 'u', '0: off'], [5, 'voice', GROUP.voice, 'Portamento curve', { options: named(['Exponential', 'Linear']) }], [4, 'voice', GROUP.voice, 'Pre-glide', 'st12'],
  [0xa8, 'voice', GROUP.voice, 'Fixed note', { options: [[0, 'Off'], ...NOTE_LIST.slice(1)] }, 'Every key plays this note'], [0xb0, 'voice', GROUP.voice, 'Category', { options: named(CATEGORIES) }],
  [0xb1, 'voice', 'Pedals', 'Expression pedal', { min: 1, max: 119, control: 'cc' }, 'The controller the pedal acts as'], [0xb2, 'voice', 'Pedals', 'Footswitch', { options: named(['Sustain', 'Arpeggiator latch']) }],
  [0x58, 'voice', GROUP.arp, 'Arpeggiator', bit(2, 1, ONOFF)], [0x57, 'voice', GROUP.arp, 'Mode', { options: named(['Up', 'Down', 'Up / down 1', 'Up / down 2', 'Order played', 'Random', 'Chord', 'Drum']) }],
  [0x95, 'voice', GROUP.arp, 'Pattern', { options: ARP_PATTERNS, control: 'list', drums: true }], [0xa7, 'voice', GROUP.arp, 'Pattern velocity', 'onoff'], [0xad, 'voice', GROUP.arp, 'Drum note time', 'off'],
  [0x58, 'voice', GROUP.arp, 'Octaves', bit(0, 2, named(['1', '2', '3', '4']))], [0x54, 'voice', GROUP.arp, 'Tempo', 'bpm', 'Also the clock of every Sync setting'],
  [0x55, 'voice', GROUP.arp, 'Step', { options: named(SYNC.slice(0, 16)) }], [0x56, 'voice', GROUP.arp, 'Gate time', 's'], [0x58, 'voice', GROUP.arp, 'Latch', bit(4, 1, ONOFF)], [0x58, 'voice', GROUP.arp, 'Key sync', bit(3, 1, ONOFF)],
  [0x58, 'voice', GROUP.arp, 'Notes', bit(5, 2, named(['INT', 'EXT', 'I+E']), 'As the unit shows it: internal, external, both')],
  [0xb3, 'voice', GROUP.keys, 'Volume', 'u'], [0xb4, 'voice', GROUP.keys, 'Output', { options: named(['1 + 2', '3 + 4', '1', '2', '3', '4']) }],
  [0xb6, 'voice', GROUP.keys, 'Low note', 'note'], [0xb7, 'voice', GROUP.keys, 'High note', 'note'], [0xb8, 'voice', GROUP.keys, 'Transpose', { min: 0, max: 127, format: signedIn('st') }],
  [0xb9, 'voice', GROUP.keys, 'Fine tune', { min: 0, max: 127, format: signedIn('ct') }], [0xba, 'voice', GROUP.keys, 'Velocity function', { options: VELOCITY }],
  [0x64, 'fx', 'Delay', 'Send', 'u'], [0x66, 'fx', 'Delay', 'Time', 'u'], [0x67, 'fx', 'Delay', 'Sync', { options: syncOff(20) }, 'Off: the Time setting'], [0x68, 'fx', 'Delay', 'Feedback', 'u'],
  [0x69, 'fx', 'Delay', 'Stereo width', 'u'], [0x6a, 'fx', 'Delay', 'Left / right ratio', { options: RATIO }], [0x65, 'fx', 'Delay', 'Wheel', 's'],
  [0x6b, 'fx', 'Reverb', 'Send', 'u'], [0x79, 'fx', 'Reverb', 'Type', bit(0, 3, named(['Chamber', 'Small room', 'Large room', 'Small hall', 'Large hall', 'Great hall']))],
  [0x6d, 'fx', 'Reverb', 'Decay', 'u'], [0x6c, 'fx', 'Reverb', 'Wheel', 's'],
  [0x6e, 'fx', 'Chorus', 'Send', 'u'], [0x79, 'fx', 'Chorus', 'Type', bit(3, 1, named(['Chorus', 'Phaser']))], [0x70, 'fx', 'Chorus', 'Rate', 'u'], [0x71, 'fx', 'Chorus', 'Sync', 'sync', 'Off: the Rate setting'],
  [0x72, 'fx', 'Chorus', 'Feedback', 's'], [0x73, 'fx', 'Chorus', 'Mod depth', 'u'], [0x74, 'fx', 'Chorus', 'Mod centre', 's'], [0x7a, 'fx', 'Chorus', 'Start position', bit(0, 2, POSITION)], [0x6f, 'fx', 'Chorus', 'Wheel', 's'],
  [0x61, 'fx', 'Distortion', 'Level', 'u'], [0x63, 'fx', 'Distortion', 'Level comp.', 'u', 'Compensation for the louder sound'], [0x62, 'fx', 'Distortion', 'Wheel', 's'],
  [0x5c, 'fx', 'EQ', 'Depth', 's', 'Below 0: low pass, above 0: high pass'], [0x5d, 'fx', 'EQ', 'Frequency', 'u'], [0x60, 'fx', 'EQ', 'Mod depth', 'u'], [0x5e, 'fx', 'EQ', 'Mod rate', 'u'],
  [0x5f, 'fx', 'EQ', 'Sync', 'sync', 'Off: the Mod rate setting'], [0x7a, 'fx', 'EQ', 'Start position', bit(4, 2, named(['Off', 'Low', 'Middle', 'High']))],
  [0x75, 'fx', 'Panning', 'Position', 'pan'], [0x78, 'fx', 'Panning', 'Mod depth', 'u'], [0x76, 'fx', 'Panning', 'Rate', 'u'], [0x77, 'fx', 'Panning', 'Sync', 'sync', 'Off: the Rate setting'],
  [0x7a, 'fx', 'Panning', 'Start position', bit(2, 2, POSITION)],
  [0x59, 'fx', 'Vocoder', 'Balance', 'off', '64: vocoder only, 127: modulator only'], [0x5a, 'fx', 'Vocoder', 'Stereo width', 'u'], [0x5b, 'fx', 'Vocoder', 'Sibilance level', 'u'],
  [0x7c, 'fx', 'Vocoder', 'Sibilance type', { options: named(['High pass', 'Noise']) }],
  [0x7f, 'panel', 'Panel selection', 'Oscillator', bit(0, 2, named(['1', '2', '3']))], [0x7f, 'panel', 'Panel selection', 'Mixer', bit(2, 2, named(['Noise', 'Ring 1 x 2', 'Audio input']))],
  [0x7f, 'panel', 'Panel selection', 'Pulse width', bit(4, 2, named(['Position', 'LFO 2', 'Mod envelope']))], [0x7f, 'panel', 'Panel selection', 'LFO', bit(6, 1, named(['1', '2']))],
  [0x8b, 'panel', 'Panel selection', 'Mixer knobs', { options: named(['Levels', 'Modulation']) }],
  [0x7e, 'panel', 'Panel selection', 'Effect', bit(0, 3, named(['Delay', 'Reverb', 'Chorus', 'Distortion', 'EQ', 'Panning', 'Vocoder']))],
  [0x7e, 'panel', 'Keyboard', 'Octave', { shift: 3, bits: 4, signed: true, octave: true }],
  // values the OS does not read: not shown, kept in the data, so a backup restores exactly
  [0, 'panel', RESERVED, 'Byte 0, bit 6', { shift: 6, bits: 1 }], [0x47, 'panel', RESERVED, 'Byte 71', 'u'], [0x4e, 'panel', RESERVED, 'Byte 78, bits 2-6', { shift: 2, bits: 5 }],
  [0x4f, 'panel', RESERVED, 'Byte 79, bit 6', { shift: 6, bits: 1 }], [0x50, 'panel', RESERVED, 'Byte 80, bits 3-6', { shift: 3, bits: 4 }], [0x79, 'panel', RESERVED, 'Byte 121, bits 4-6', { shift: 4, bits: 3 }],
  [0x7a, 'panel', RESERVED, 'Byte 122, bit 6', { shift: 6, bits: 1 }], [0x7b, 'panel', RESERVED, 'Byte 123, bits 0-4', { shift: 0, bits: 5 }], [0xae, 'panel', RESERVED, 'Byte 174', 'u'], [0xaf, 'panel', RESERVED, 'Byte 175', 'u'],
];
const PART_BYTES = [0xb5, 0xbb, 0xbc, 0xbd, 0xbe, 0xbf, ...range(16, 0xc0), 0xd0]; // of a performance: kept in a program
const hex = (v) => v.toString(16).padStart(2, '0');
const COMMON = new Set([0x54, 0x59, 0x5a, 0x5b, 0x7c, 0xd0]); // one value for the whole performance, kept in block 0

export function toParam([byte, section, group, label, type, help, row], octaves) {
  let spec = typeof type === 'string' ? T[type] : type;
  if (spec.octave) {
    const list = octaves ? range(octaves[1] - octaves[0] + 1, octaves[0]) : null;
    spec = { shift: spec.shift, bits: spec.bits, signed: true, ...(list ? { options: list.map((v) => [v, v > 0 ? `+${v}` : String(v)]) } : { hidden: true, readOnly: true }) };
    if (!list) group = RESERVED;
  }
  const { drums, ...rest } = spec;
  const reserved = group === RESERVED;
  return {
    key: `b${hex(byte)}${spec.bits ? `.${spec.shift}` : ''}`, byte, ctl: byte === 0xd0 ? VOCODER_PART_CTL : CTL[byte], offset: byte, section, group, label, ...rest,
    ...(spec.options ? { control: 'list' } : {}), ...(help ? { help } : {}), row,
    ...(reserved ? { readOnly: true, hidden: true, generator: false } : {}), ...(section === 'panel' ? { generator: false } : {}),
    drums,
  };
}
const drumNames = (d, at) => (d[at + 0x57] === 7 ? { options: named(DRUM_PATTERNS) } : { options: ARP_PATTERNS });
/** The program parameters: {key: 'b<byte>' or 'b<byte>.<shift>', byte, ctl}. octaves: [lowest, highest] of the keyboard, or null (the rack). */
export function programParams(octaves) {
  return [
    ...ROWS.map((r) => toParam(r, octaves)).map(({ drums, ...p }) => (drums ? { ...p, dynamic: (d) => drumNames(d, 0) } : p)),
    ...PART_BYTES.map((b) => ({ key: `b${hex(b)}`, byte: b, offset: b, section: 'panel', group: RESERVED, label: `Byte ${b}`, min: 0, max: 127, readOnly: true, hidden: true, generator: false })),
  ];
}

// ------------------------------------------------------------------ performance parameters
export const PARTS = [0, 1, 2, 3];
const SOURCES = BANKS.flatMap((b) => range(countOf(b)).map((i) => b * 128 + i));
export const slotName = (bank, i) => String(bank * 100 + i);
/** Which section of a part a program group goes to: the sound, or its modulation and effects. */
const secondPage = (section) => section === 'lfo' || section === 'fx' || section === 'panel';
export function perfParams(octaves) {
  const out = [
    // the unit plays BF (checked on a KS4: in its stored performances 54 often differs); both are written
    { key: 'c54', byte: 0x54, offset: 0xbf, copy: 0x54, group: 'Common', label: 'Tempo', ...T.bpm, help: 'The clock of every part' },
    { key: 'cd0', byte: 0xd0, offset: 0xd0, group: 'Vocoder', label: 'Part', options: named(['1', '2', '3', '4']), control: 'list', help: 'The part the vocoder works on' },
    ...ROWS.filter((r) => COMMON.has(r[0]) && r[0] !== 0x54).map((r) => ({ ...toParam(r, octaves), key: `c${hex(r[0])}`, group: 'Vocoder' })),
  ].map(({ drums, row, ...p }) => ({ ...p, section: 'common', common: true }));
  for (const k of PARTS) {
    const at = k * PSIZE;
    out.push({ key: `p${k}on`, byte: 0xbe, offset: 0xbe, shift: k, bits: 1, options: ONOFF, control: 'list', section: `part${k}`, group: 'Part', label: 'On', common: true },
      { key: `p${k}sel`, byte: 0xbd, offset: 0xbd, shift: k, bits: 1, options: ONOFF, control: 'list', section: `part${k}`, group: 'Part', label: 'Selected on the panel', common: true, generator: false, help: 'The panel\'s knobs edit the selected parts' },
      { key: `p${k}b5`, byte: 0xb5, offset: at + 0xb5, part: k, options: CHANNELS, control: 'list', section: `part${k}`, group: 'Part', label: 'MIDI channel' },
      { key: `p${k}from`, byte: 0xbb, offset: at + 0xbb, size: 2, part: k, section: `part${k}`, group: 'Part', label: 'Loaded from program', control: 'list', readOnly: true, generator: false,
        help: 'The program this sound was loaded from. Use Load a program into a part to change it', get: (d) => d[at + 0xbb] * 128 + d[at + 0xbc], set: (d, v) => { d[at + 0xbb] = v >> 7; d[at + 0xbc] = v & 127; },
        ...programList({ values: SOURCES, label: (v) => slotName(v >> 7, v & 127), slot: (v) => [v >> 7, v & 127] }) });
    for (const r of ROWS) {
      const { drums, ...p } = toParam(r, octaves);
      const ignored = COMMON.has(p.byte);
      const partSetting = r[2] === GROUP.keys;
      out.push({
        ...p, key: `p${k}${p.key}`, offset: at + p.offset, part: k, section: secondPage(p.section) ? `part${k}m` : `part${k}`, group: ignored ? RESERVED : partSetting ? 'Part' : p.group,
        ...(ignored && k === 0 ? { skip: true } : {}), ...(ignored ? { hidden: true, readOnly: true, generator: false } : {}), ...(drums ? { dynamic: (d) => drumNames(d, at) } : {}),
      });
    }
    // block 0 holds the performance's name and settings there; the other blocks a filler text
    const kept = k === 0 ? [] : [0xbd, 0xbe, 0xbf, ...range(16, 0xc0), 0xd0];
    for (const b of kept) out.push({ key: `p${k}b${hex(b)}`, byte: b, offset: at + b, part: k, section: `part${k}m`, group: RESERVED, label: `Part ${k + 1}, byte ${b}`, min: 0, max: 127, readOnly: true, hidden: true, generator: false });
  }
  out.push({ key: 'c-masks', byte: 0xbd, offset: 0xbd, shift: 4, bits: 3, section: 'part0m', group: RESERVED, label: 'Byte 189, bits 4-6', readOnly: true, hidden: true, generator: false },
    { key: 'c-play', byte: 0xbe, offset: 0xbe, shift: 4, bits: 3, section: 'part0m', group: RESERVED, label: 'Byte 190, bits 4-6', readOnly: true, hidden: true, generator: false });
  return out.filter((p) => !p.skip).map((p) => (p.copy !== undefined ? { ...p, set: (d, v) => { d[p.offset] = v; d[p.copy] = v; } } : p));
}

// ------------------------------------------------------------------ names: 16 characters, padded with spaces
export const textAt = (d, at) => String.fromCharCode(...d.subarray(at, at + 16)).replace(/[^\x20-\x7e]/g, ' ').trimEnd();
export const putText = (d, at, t) => { const o = Uint8Array.from(d); for (let i = 0; i < 16; i++) o[at + i] = i < t.length ? t.charCodeAt(i) & 0x7f : 32; return o; };
export const nameBox = (at, send, extra = {}) => ({ length: 16, get: (d) => textAt(d, at), set: (d, t) => putText(d, at, t), send, help: 'Letters, digits, spaces and the usual punctuation', ...extra });
export const programName = (d) => textAt(d, NAME_AT);
export const perfName = (d) => textAt(d, PERF_NAME);

// ------------------------------------------------------------------ messages
const HEAD = [0xf0, 0x00, 0x20, 0x29, 0x01, 0x42];
const LEN = { 0: 270, 1: 270, 2: 1038, 3: 1038, 4: 270 };
const DATA = 13; // where the data starts
/** A message of the KS: its type for a whole data message or a request, or null. */
export function kindOf(raw) {
  if (!raw || raw.length < 14 || HEAD.some((b, i) => raw[i] !== b) || raw[raw.length - 1] !== 0xf7) return null;
  const t = raw[7];
  if (t >= 0x40 && t <= 0x44) return raw.length === 14 ? t : null;
  return raw.length === LEN[t] ? t : null;
}
/** A sound of the XioSynth or X-Station: the same message, with version 10 00 and the marker 7F at byte D1. */
export const xioSound = (raw) => raw[7] < 2 && raw[9] === 0x10 && raw[10] === 0 && raw[DATA + 0xd1] === 0x7f;
const dev = (ctx) => ctx?.deviceId ?? 0x7f;
const msg = (ctx, type, control, bank, prog, data = []) => [...HEAD, dev(ctx), type, control, 0x11, 0x02, bank, prog, ...Array.from(data, (x) => x & 0x7f), 0xf7];
export const M = {
  request: (type, ctx, bank = 0, prog = 0) => msg(ctx, type, bank ? 1 : 0, bank, prog),
  program: (d, ctx) => msg(ctx, 0x00, 0, 0, 0, cleanProgram(d)),
  store: (bank, prog, d, ctx) => msg(ctx, 0x01, 1, bank, prog, cleanProgram(d)),
  perf: (d, ctx) => msg(ctx, 0x02, 0, 0, 0, cleanPerf(d)),
  storePerf: (prog, d, ctx) => msg(ctx, 0x03, 1, 1, prog, cleanPerf(d)),
  global: (d, ctx) => msg(ctx, 0x04, 0, 0, 0, d.slice(0, GSIZE)),
};
/** The stored bytes; behind them the edit buffer holds unpacked copies of others and the global settings. */
export function cleanProgram(d) { const o = new Uint8Array(PSIZE); o.set(Array.from(d).slice(0, USED)); return o; }
export function cleanPerf(d) { const o = new Uint8Array(PERF_SIZE); for (const k of PARTS) o.set(Array.from(d).slice(k * PSIZE, k * PSIZE + USED), k * PSIZE); return o; }
/** A program as the unit stores it: in a drum bank a mono one becomes Poly 2, the last (49) Poly 1 without a keyboard octave (64E4). */
export function asStored(bank, prog, d) {
  const o = cleanProgram(d);
  if (bank <= 4) return o;
  if (prog === 49) { o[0] = (o[0] & 0x67) | 0x10; o[0x7e] &= 7; } else if (!(o[0] & 0x10)) o[0] |= 0x18;
  return o;
}
export const decodeProgram = (raw) => cleanProgram(raw.slice(DATA, DATA + PSIZE));
export const decodePerf = (raw) => cleanPerf(raw.slice(DATA, DATA + PERF_SIZE));
export const decodeGlobal = (raw) => Uint8Array.from(raw.slice(DATA, DATA + GSIZE));
// The reply to a settings request (44) holds the settings as stored. The ones in use, with the changes since power on,
// stand behind the program in the reply to 40, in Performance mode too (checked on a KS4)
const LIVE_GLOBAL = 0xea;
const GUSED = 21;
export function decodeLiveGlobal(raw) { const o = new Uint8Array(GSIZE); o.set(Uint8Array.from(raw.slice(DATA + LIVE_GLOBAL, DATA + LIVE_GLOBAL + GUSED))); return o; }

const TRIES = 6;
const REPLY_MS = 1000; // a reply takes about 95 ms
/** A read, asked for again when nothing comes: while the unit sends MIDI clock, about a third of its replies are cut off at byte 240. */
export async function readAgain(api, bytes, match, decode) {
  const client = api.g?.client;
  if (!client) return api.request(bytes, match, decode);
  for (let i = 1; ; i++) {
    try {
      const reply = await client.request(Uint8Array.from(bytes), { match: (_m, raw) => match(raw), timeout: REPLY_MS });
      return decode(reply.raw ?? reply, api.ctx);
    } catch (e) { if (i >= TRIES || e?.cancelled || client.closed || client.hold) throw e; }
  }
}
/** A memory dump as it can be sent back: with the control byte that makes the unit take the bank in the message. */
export function sendable(raw) {
  const o = Array.from(raw);
  if ([1, 3].includes(kindOf(raw)) && raw[11] >= 1 && raw[11] <= 8) o[8] = 1;
  return o;
}

const G = { channel: 8 };
const heard = new WeakMap(); // global data whose channel was changed here: the channel the unit listens on
const globalOf = (ctx) => (ctx?.data?.global && ctx.loaded?.has?.('global') ? ctx.data.global : null);
/** The global channel: from the settings once read, else the module's channel. */
export function globalChannel(ctx) {
  const g = globalOf(ctx);
  return g ? (heard.get(g) ?? g[G.channel]) & 15 : ctx?.channel ?? 0;
}
export const control = (ch, c, v) => (c & 0x80 ? [[0xb0 | ch, 98, c & 0x7f], [0xb0 | ch, 6, v]] : [[0xb0 | ch, c, v]]);
export const selectProgram = (ch, bank, i) => [[0xb0 | ch, 32, 0x20 | bank], [0xc0 | ch, i]];
export const selectPerf = (ch, i) => [[0xb0 | ch, 32, 0x41], [0xc0 | ch, i]];

/** A change on the performance page: a controller on the part's channel when the part is on and no other has the channel, else the whole performance. */
export function perfEdit(p, d, ctx) {
  if (p.readOnly) return null;
  const ch = p.part === undefined ? null : d[p.part * PSIZE + 0xb5] & 15;
  if (p.common || p.byte === 0xb5 || !p.ctl || !((d[0xbe] >> p.part) & 1) || PARTS.some((k) => k !== p.part && (d[k * PSIZE + 0xb5] & 15) === ch)) return M.perf(d, ctx);
  return control(ch, p.ctl, d[p.offset]);
}

// ------------------------------------------------------------------ starting points
const INIT = '301900004000154040424040404040404042404040404040404240404040404040404940407f00000000000000407f7f4040404040404040004040003c40025a7f28'
  + '40024100410044003244003200003f4040403803400000007f4040400a000000406400404000407f0000405a004014004a4040401400000400000000000002020201010000000000000000'
  + '4040404040401c000040494e49542050524f47202020202020200000404040400000001702007f0000007f4040000000000000000000000000000000000000000000';
/** The OS's basic program (INIT PROG: three sawtooths, one of them on). */
export const initProgram = () => { const d = new Uint8Array(PSIZE); d.set(Uint8Array.from(INIT.match(/../g), (x) => parseInt(x, 16)).subarray(0, USED)); return d; };
/** Four basic programs on channels 1-4, the first part on. */
export function initPerf() {
  const d = new Uint8Array(PERF_SIZE);
  for (const k of PARTS) {
    const p = initProgram();
    p[0xb5] = k; p[0xbb] = 1; p[0xbc] = k;
    d.set(putText(p, PERF_NAME, k ? 'PERFORMANCE' : 'INIT PERF'), k * PSIZE);
  }
  d[0xbd] = 1; d[0xbe] = 1; d[0xbf] = d[0x54];
  return d;
}
export function initGlobal() {
  const d = new Uint8Array(GSIZE);
  d.set([1, 0, 1, 0, 0, 1, 0, 127, 0, 0, 64, 1, 0, 64, 64, 0, 64, 0, 0, 0, 0]);
  return d;
}

// ------------------------------------------------------------------ settings
const START = BANKS.flatMap((b) => range(countOf(b)).map((i) => [b * 100 + i, slotName(b, i)]));
/** Global settings: byte, group, label, spec. Byte 7 is CC 122, bytes 8-20 are NRPN 113-125. */
function globalParams() {
  const rows = [
    [8, 'MIDI', 'Global channel', { options: CHANNELS, help: 'Program mode, bank select and program changes' }], [7, 'MIDI', 'Local control', { options: [[0, 'Off'], [63, 'Sequencer'], [127, 'On']] }],
    [9, 'Clock', 'MIDI clock', { options: named(['Auto', 'Internal', 'External', 'Internal, sent', 'External, sent']), help: 'While the unit sends clock, some of its replies are cut off: the editor then asks again, and a complete dump takes longer' }],
    [15, 'Clock', 'Global sync', { options: named(['Note, all notes off', 'Note after a program change', 'Song start']), help: 'What restarts the LFOs and effects set to Common or a start position' }],
    [10, 'Sound', 'Master tune', { ...T.s, format: signedIn('ct') }], [11, 'Sound', 'Velocity curve', { options: named(['Soft', 'Hard']) }],
    [12, 'Audio input', 'Sensitivity', { options: named(['Line', 'Mic']) }], [13, 'Audio input', 'Trim', { min: 54, max: 84, format: signedIn('dB') }],
    [14, 'Audio input', 'Trigger level', { ...T.u, help: '0 is the most sensitive' }],
    [16, 'Display', 'Value display time', { ...T.u, help: '0: not shown. How long a moved control stays on the display' }], [17, 'Display', 'Menus open at', { options: named(['The first page', 'The page last used']) }],
    [18, 'Display', 'Control values', { options: named(['For the display time', 'Permanent']) }], [19, 'Panel', 'Knobs', { options: named(['Jump', 'Pick up']), help: 'Pick up: a knob works once it passes the stored value' }],
    [20, 'Panel', 'Sustain pedal', { options: named(['Normally open', 'Normally closed']) }],
    [6, RESERVED, 'Byte 6', { ...T.u, readOnly: true, hidden: true }],
  ];
  const start = (key, at, group, label, options, value, set) => ({ key, offset: at, size: 2, group, label, options, control: 'list', get: value, set, send: () => null, help: 'Taken with Store settings' });
  return [
    ...rows.map(([offset, group, label, spec]) => ({
      key: `g${offset}`, offset, group, label, ...spec, ...(spec.options ? { control: 'list' } : {}), ...(offset === G.channel ? { set: (d, v) => { if (!heard.has(d)) heard.set(d, d[offset]); d[offset] = v; } } : {}),
      send: (v, ctx, d) => {
        if (spec.readOnly) return null;
        const out = control(globalChannel(ctx), offset === 7 ? 122 : 0x80 | (offset + 105), v);
        if (offset === G.channel) heard.set(d, v);
        return out;
      },
    })),
    { key: 'mode', offset: 4, group: 'Start', label: 'Mode at power on', options: named(['Program', 'Performance']), control: 'list', send: () => null, help: 'Taken with Store settings' },
    start('start', 2, 'Start', 'Program at power on', START, (d) => d[2] * 100 + d[3], (d, v) => { d[2] = Math.max(1, Math.floor(v / 100)); d[3] = v % 100; }),
    start('startperf', 0, 'Start', 'Performance at power on', range(100).map((i) => [i, slotName(1, i)]), (d) => d[1], (d, v) => { d[0] = 1; d[1] = v; }),
    { key: 'protect', offset: 5, group: 'Start', label: 'Memory protect', options: [[0, 'On'], [1, 'Off']], control: 'list', readOnly: true, send: () => null, help: 'Can only be changed on the unit' },
  ];
}

// ------------------------------------------------------------------ demo mode: a unit in memory
function simulator() {
  const ccByte = new Map(CTL.map((c, b) => [c, b]).filter(([c]) => c));
  ccByte.set(VOCODER_PART_CTL, 0xd0);
  const DEMO = ['Warm Pad', 'Deep Bass', 'Soft Lead', 'Arp Pulse', 'Glass Bells', 'Hollow Organ', 'Sweep Up', 'Brass Stab'];
  const make = (i) => {
    let d = initProgram();
    d[0x2e] = 40 + ((i * 23) % 88); d[0x2c] = (i * 31) % 100; d[0x80] = i % 4; d[0x81] = i % 3; d[0x26] = (i * 13) % 127; d[0x34] = 64 + ((i * 17) % 60); d[0x6b] = (i * 7) % 100; d[0xb0] = i < 400 ? [4, 0, 10, 1, 12, 8, 9, 7][i % 8] : 16;
    if (i >= 400) d[0x80] = 17 + (i % 15);
    d = putText(d, NAME_AT, i < 400 ? `${DEMO[i % 8]} ${1 + (i >> 3)}` : i % 50 === 49 ? 'Drum effects' : `Drum ${(i % 50) + 1}`);
    return d;
  };
  const makePerf = (i) => {
    const d = initPerf();
    for (const k of PARTS) { d.set(make((i * 4 + k) % 400).subarray(0, 0xb3), k * PSIZE); d[k * PSIZE + 0xbb] = 1 + Math.floor(((i * 4 + k) % 400) / 100); d[k * PSIZE + 0xbc] = (i * 4 + k) % 100; }
    d[0xbe] = d[0xbd] = 1 + (i % 15);
    return putText(d, PERF_NAME, `Performance ${i + 1}`);
  };
  const at = (bank, prog) => (bank <= 4 ? (bank - 1) * 100 : 400 + (bank - 5) * 50) + prog;
  const valid = (bank, prog) => bank >= 1 && bank <= 8 && prog < countOf(bank);
  return () => {
    const st = { mem: range(600).map(make), perfs: range(100).map(makePerf), bank: 1, prog: 0, edit: make(0), perf: makePerf(0), mode: 0, global: initGlobal(), stored: initGlobal(), nrpn: -1 };
    const load = (bank, prog) => {
      const d = Uint8Array.from(st.mem[at(bank, prog)]);
      if (bank > 4 && prog !== 49) { const fx = st.mem[at(bank, 49)]; d.set(fx.subarray(0x54, 0x7d), 0x54); d[0x7e] = fx[0x7e]; }
      return d;
    };
    return {
      state: st,
      handle(m) {
        const s = m[0] & 0xf0;
        const ch = m[0] & 15;
        if (s === 0xc0 || s === 0xb0) {
          const own = ch === st.global[G.channel];
          const parts = st.mode ? PARTS.filter((k) => st.perf[k * PSIZE + 0xb5] === ch) : [];
          if (s === 0xc0) {
            if (own && st.mode) { if (m[1] < 100) st.perf = Uint8Array.from(st.perfs[m[1]]); } else if (own && valid(st.bank, m[1])) { st.prog = m[1]; st.edit = load(st.bank, m[1]); }
            return [];
          }
          let c = m[1];
          if (c === 32) { if (own) { if (m[2] & 0x40) st.mode = 1; else if (m[2] & 0x20) st.mode = 0; if (!(m[2] & 0x40) && (m[2] & 15) >= 1 && (m[2] & 15) <= 8) st.bank = m[2] & 15; } return []; }
          if (c === 122) { st.global[7] = m[2]; return []; }
          if (c === 98) { st.nrpn = m[2]; return []; }
          if (c === 6) c = 0x80 | st.nrpn;
          if (own && c >= n(113) && c <= n(125)) { st.global[c - 0x80 - 105] = m[2]; return []; }
          if (!ccByte.has(c)) return [];
          if (st.mode) for (const k of parts) st.perf[k * PSIZE + ccByte.get(c)] = m[2];
          else if (own) st.edit[ccByte.get(c)] = m[2];
          return [];
        }
        const k = kindOf(m);
        if (k === null) return m[0] === 0xf0 && m[1] !== 0x7e ? null : [];
        if (m[6] !== 0x7f && m[6] !== st.global[G.channel]) return [];
        const ctx = { deviceId: 0x7f };
        const bank = m[8] ? m[11] : st.bank;
        if (k === 0x40) { const r = M.program(st.edit, ctx); for (let i = 0; i < GUSED; i++) r[DATA + LIVE_GLOBAL + i] = st.global[i]; return [r]; }
        if (k === 0x41) return bank <= 4 && valid(bank, m[12]) ? [M.store(bank, m[12], st.mem[at(bank, m[12])], ctx)] : [];
        if (k === 0x44) return [M.global(st.stored, ctx)];
        if (k > 0x40) return [];
        if (k === 0x00) { if (!st.mode) st.edit = decodeProgram(m); return []; }
        if (k === 0x02) { if (st.mode) st.perf = decodePerf(m); return []; }
        if (st.global[5] === 0) return []; // Memory Protect
        if (k === 0x04) { st.global = decodeGlobal(m); st.stored = decodeGlobal(m); }
        else if (k === 0x01 && valid(bank, m[12])) st.mem[at(bank, m[12])] = asStored(bank, m[12], decodeProgram(m));
        else if (k === 0x03 && m[12] < 100) st.perfs[m[12]] = decodePerf(m);
        return [];
      },
    };
  };
}

// ------------------------------------------------------------------ the definition
const DUMP_MENU = 'Global menu > Dump';
/** The performance the unit sends from its Dump menu: it cannot be asked for it. */
function receivePerf(api) {
  const tr = api.g?.transport;
  if (!tr?.on) return Promise.reject(new Error('No MIDI input is open to receive the performance.'));
  const steps = `On the unit, in Performance mode, choose ${DUMP_MENU} > CURRENT SOUND.`;
  if (api.g?.demo) return Promise.reject(new Error(`The unit sends a performance from its own menu, which the demo has not. ${steps}`));
  api.toast?.(`${steps} Waiting for it...`, 'info', 20000);
  return new Promise((resolve, reject) => {
    let off = null;
    const timer = setTimeout(() => { off?.(); reject(new Error(`No performance arrived. ${steps}`)); }, 60000);
    off = tr.on('sysex', (raw) => { if (![2, 3].includes(kindOf(raw))) return; clearTimeout(timer); off(); resolve(decodePerf(raw)); });
  });
}
// The stored performances: the unit answers no request for one, nor for its name, in either mode. Dump > ALL BANKS sends, straight from
// memory and in this order, programs 100-499, drums 500-849 and the 100 performances (700 messages, 85 s; AE96), not the global settings
const PERFS = 100, ALL_MENU = `${DUMP_MENU} > ALL BANKS`;
const FIRST_MS = 120000, HALF_MS = 60000, QUIET_MS = 5000;
const placeOf = (m) => (kindOf(m) === 3 ? `p${m[12]}` : `${m[11]}:${m[12]}`);
const isStored = (m) => (kindOf(m) === 3 ? m[12] < PERFS && m.length === DATA + PERF_SIZE + 1 : kindOf(m) === 1 && m[11] >= 1 && m[11] <= 8 && m[12] < countOf(m[11]) && m.length === DATA + PSIZE + 1);
/** Waits for what the Dump menu sends. next(match, ms) -> message | null; each(message). Over with the last performance, or when none came
 *  for a while (PERFS 100-149 and PERFS 150-199 one after the other do as well). -> Map place -> message */
export async function takeBanks(next, each = () => {}, over = () => false) {
  const got = new Map();
  let perfs = 0, last = null;
  while (perfs < PERFS && !over()) {
    const half = last && perfs === got.size && last[12] === PERFS / 2 - 1;
    const raw = await next(isStored, !last ? FIRST_MS : half ? HALF_MS : QUIET_MS);
    if (!raw) break;
    if (kindOf(raw) === 3 && !got.has(placeOf(raw))) perfs++;
    got.set(placeOf(raw), raw); last = raw; each(raw);
  }
  return got;
}
const nameSlot = (g, m) => { if (kindOf(m) === 1) g?.setSlotName?.('program', m[11], m[12], programName(decodeProgram(m))); else if (kindOf(m) === 3) g?.setSlotName?.('performance', 1, m[12], perfName(decodePerf(m))); };
/** "Read names" of the performances: the names as they arrive, those of the programs too. */
async function perfNames(api, _bank, onName, stop = () => false) {
  const tr = api.g?.transport;
  if (api.g?.demo || !tr?.on) throw new Error('the unit sends them from its own menu, which the demo has not');
  api.toast?.(`Now on the unit: ${ALL_MENU}.`, 'info', 30000);
  const next = (match, ms) => new Promise((resolve) => {
    const t0 = Date.now(), end = (v) => { clearInterval(poll); off?.(); resolve(v); }, poll = setInterval(() => { if (stop() || Date.now() - t0 > ms) end(null); }, 200), off = tr.on('sysex', (d) => { if (match(d)) end(Uint8Array.from(d)); });
  });
  let n = 0;
  await takeBanks(next, (m) => { if (kindOf(m) === 3) { n++; onName(m[12], perfName(decodePerf(m)), m); } else nameSlot(api.g, m); }, stop);
  if (!n && !stop()) throw new Error(`no performance arrived. On the unit: ${ALL_MENU}`);
}
// The complete dump: ALL BANKS from the unit, then each bank as an entry. A program that did not come whole is asked for; a performance
// cannot be. "Read the missing parts" runs a bank's step alone: nothing was caught for it then.
const caught = new WeakMap(); // the dump (its signal) -> what ALL BANKS sent
const dumpOf = (io) => io.signal ?? io.ctx;
const waitBanks = async (io) => { caught.set(dumpOf(io), io.demo ? new Map() : await takeBanks(io.waitFor)); return []; };
/** One program by request. io: send(message), waitFor(match, ms), wait(ms), ctx. -> the message to keep, or null */
export async function askProgram(io, b, i) {
  const drum = b > 4, match = (raw) => (drum ? kindOf(raw) === 0 : kindOf(raw) === 1 && raw[11] === b && raw[12] === i);
  if (drum) for (const m of selectProgram(globalChannel(io.ctx), b, i)) { io.send(m); await io.wait(20); }
  for (let n = 0; n < TRIES; n++) {
    const answer = io.waitFor(match, REPLY_MS);
    io.send(drum ? M.request(0x40, io.ctx) : M.request(0x41, io.ctx, b, i));
    const raw = await answer;
    if (raw) return drum ? M.store(b, i, decodeProgram(raw), { deviceId: raw[6] }) : raw; // sent back, it goes to its own place
  }
  return null;
}
async function bankStep(io, b) {
  const all = caught.get(dumpOf(io)), out = [];
  let asked = false, silent = 0;
  try {
    for (let i = 0; i < countOf(b) && silent < 3; i++) {
      let m = all?.get(`${b}:${i}`);
      if (!m) { asked = true; m = await askProgram(io, b, i); silent = m ? 0 : silent + 1; }
      if (m) out.push(m);
      io.progress();
    }
  } finally { if (asked && b > 4) for (const m of selectProgram(globalChannel(io.ctx), 1, 0)) io.last(m); } // back to a program bank
  return out;
}
async function perfStep(io) {
  if (io.demo) throw new Error('the demo has no Dump menu');
  const all = caught.get(dumpOf(io)) ?? await takeBanks(io.waitFor);
  const out = range(PERFS).map((i) => all.get(`p${i}`)).filter(Boolean);
  if (!out.length) throw new Error(`none came: choose ${ALL_MENU} on the unit`);
  return out;
}
const PERF_GROUPS = ['Common', 'Vocoder', 'Part'];

// Memory Protect is the first item of the Global menu (the OS's menu table, 105A9); the buttons that open the menu are not in it
export const KS_SETUP = [
  { name: 'Memory Protect', value: 'OFF', where: 'Global menu, first item', need: 'Store and Store settings.', more: 'It can only be changed on the unit.' },
];

/** {id, name, octaves: [lowest, highest] or null for the rack, unitSetup} */
export function ksDefinition({ id, name, octaves, unitSetup }) {
  const params = programParams(octaves);
  const pParams = perfParams(octaves);
  const byCtl = new Map(CTL.map((c, b) => [c, b]).filter(([c]) => c));
  const TR = ksTranslator(params, { modelId: id, unitName: name, initProgram, initPerf });
  const labelOf = (raw) => ({ 0: () => 'Current program', 1: () => `Program ${slotName(raw[11], raw[12])}`, 2: () => 'Current performance', 3: () => `Performance ${slotName(1, raw[12])}`, 4: () => 'Global settings' }[kindOf(raw)]?.() ?? null);
  const groups = [...new Set(params.map((p) => p.group))].filter((g) => g !== RESERVED);
  const rowsOf = (prefix, list) => SRC.map(([label]) => ({ label, keys: list.filter((p) => p.row === label && p.key.startsWith(prefix)).map((p) => p.key) }));
  const panelInfo = { 'Panel selection': { note: 'What the panel\'s select buttons point at. Stored with the sound, no effect on it.' } };
  let nrpn = -1;
  const readStored = async (api, bank, i) => {
    if (bank <= 4) return readAgain(api, M.request(0x41, api.ctx, bank, i), (raw) => kindOf(raw) === 1 && raw[11] === bank && raw[12] === i, decodeProgram);
    api.send(selectProgram(globalChannel(api.ctx), bank, i));
    return readAgain(api, M.request(0x40, api.ctx), (raw) => kindOf(raw) === 0, decodeProgram);
  };
  return {
    deviceIds: ['novation-ks4', 'novation-ks5', 'novation-ks-rack'],
    coverage: `Edits every value of a ${name} program and performance and the global settings, for OS 2.1. Reads the 600 programs; stores programs and performances. The unit cannot be asked for performances or their names: one choice in its own Dump menu (ALL BANKS) sends everything. Checked on a KS4 and with its own OS in an emulator.`,
    sysex: { manufacturer: [0x00, 0x20, 0x29], model: 0x42, deviceIdDefault: 0x7f },
    unitSetup,
    minGap: 20,
    // into memory: a flash page of 256 bytes is erased and written, four for a performance
    gapAfter: (m) => ({ 1: 100, 3: 300, 4: 100 }[kindOf(m)] ?? 0),
    recognise: (raw) => kindOf(raw) !== null && !xioSound(raw),
    describe: (raw) => {
      const k = kindOf(raw);
      if (k === null) return null;
      if (k < 0x40) return `KS ${labelOf(raw)}`;
      return `KS request: ${{ 0x40: 'current program', 0x41: `program ${slotName(raw[11], raw[12])}`, 0x44: 'global settings' }[k] ?? 'not answered by the KS'}`;
    },
    simulate: simulator(),
    libraryItems: (msgs) => msgs.filter((m) => kindOf(m) !== null && kindOf(m) < 0x40).map((m, i) => {
      const k = kindOf(m);
      const base = { key: String(i), label: labelOf(m), msgs: [sendable(m)] };
      if (k === 4) return { ...base, name: '', object: 'global' };
      if (k >= 2) { const data = decodePerf(m); return { ...base, name: perfName(data), object: 'performance', data }; }
      const data = decodeProgram(m);
      return { ...base, name: programName(data), object: 'program', data };
    }),
    objects: [
      {
        key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PSIZE, autoLoad: true,
        init: initProgram, params, cols: 3, name: programName,
        nameField: nameBox(NAME_AT, (d, ctx) => M.program(d, ctx)),
        sections: [{ key: 'osc', label: 'Oscillators' }, { key: 'filter', label: 'Mixer and filter' }, { key: 'env', label: 'Envelopes' }, { key: 'lfo', label: 'LFOs and controllers' },
          { key: 'voice', label: 'Voice and arpeggiator' }, { key: 'fx', label: 'Effects' }, { key: 'panel', label: 'Panel' }],
        layout: [...groups.map((group) => (group === MODS ? { group, wide: true, rows: rowsOf('b', params) } : { group })), { group: RESERVED }],
        groupInfo: panelInfo,
        note: 'The unit takes these in Program mode: Play on any program below switches it there. Changes are heard at once and are not stored: use Store to keep them.',
        request: (ctx) => M.request(0x40, ctx), match: (raw) => kindOf(raw) === 0x00, decode: decodeProgram,
        fetch: (api) => readAgain(api, M.request(0x40, api.ctx), (raw) => kindOf(raw) === 0, decodeProgram),
        sendParam: (p, _v, d, ctx) => (p.readOnly || !p.ctl ? null : control(globalChannel(ctx), p.ctl, d[p.byte])),
        sendAll: { label: `Send to the ${name}`, title: 'Send the whole program to the edit buffer (heard at once, not stored)', build: (d, ctx) => M.program(d, ctx) },
        toSyx: (d, ctx) => M.program(d, ctx),
        fromSyx: (msgs) => { const m = msgs.find((r) => [0, 1].includes(kindOf(r))); return m ? decodeProgram(m) : null; },
        // the unit's knobs send the same controllers
        receive: (raw, d, ctx) => {
          if (kindOf(raw) === 0x00) return decodeProgram(raw);
          if ((raw[0] & 0xf0) !== 0xb0 || (raw[0] & 15) !== globalChannel(ctx)) return null;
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
          label: 'Programs', banks: BANKS.map((b) => [b, b <= 4 ? `Bank ${b} (${b}00-${b}99)` : `Drum bank ${b} (${b}00-${b}49)`]), count: countOf, slotLabel: slotName, name: programName,
          note: (bank) => (bank <= 4 ? 'Store needs Memory Protect off on the unit.'
            : `Store needs Memory Protect off on the unit. The effects and arpeggiator of the whole kit come from ${bank}49. A drum is read by selecting it, so the unit plays it.`),
          recall: (bank, i, ctx) => selectProgram(globalChannel(ctx), bank, i),
          // the unit is put on the program too, so that it plays what the editor shows
          fetch: async (api, bank, i) => { if (bank <= 4) api.send(selectProgram(globalChannel(api.ctx), bank, i)); return readStored(api, bank, i); },
          fetchName: async (api, bank, i) => programName(await readStored(api, bank, i)),
          scannable: (bank) => bank <= 4, // reading a drum bank selects each of its sounds: the complete dump does
          store: (bank, i, ctx, d) => M.store(bank, i, d, ctx),
        },
        generator: true,
        category: programCategory, setCategory: setProgramCategory,
        toCommon: (d) => TR.programToCommon(d),
        fromCommon: (c, base) => TR.programFromCommon(c, base),
      },
      {
        key: 'performance', page: 'Performance', icon: '▦', label: 'Performance', size: PERF_SIZE, autoLoad: false, fetchOnOpen: false,
        init: initPerf, params: pParams, cols: 3, name: perfName, namesFrom: ['program'],
        nameField: [nameBox(PERF_NAME, (d, ctx) => M.perf(d, ctx), { label: 'Performance' }), ...PARTS.map((k) => nameBox(k * PSIZE + NAME_AT, (d, ctx) => M.perf(d, ctx), { label: `Part ${k + 1}`, part: k }))],
        sections: [{ key: 'parts', label: 'Parts' }, { key: 'common', label: 'Common' }, ...PARTS.flatMap((k) => [{ key: `part${k}`, label: `Part ${k + 1}` }, { key: `part${k}m`, label: `${k + 1}: LFOs, effects` }])],
        layout: [...PERF_GROUPS, ...groups.filter((g) => g !== GROUP.keys && g !== 'Vocoder')].map((group) => (group === MODS ? { group, wide: true, rows: rowsOf('p', pParams) } : { group })).concat([{ group: RESERVED }]),
        groupInfo: panelInfo,
        fetch: receivePerf,
        note: `The unit takes these in Performance mode: Play on any performance below switches it there. It cannot be asked for a performance: press Get from device, then ${DUMP_MENU} > CURRENT SOUND on the unit.`,
        sendParam: (p, _v, d, ctx) => perfEdit(p, d, ctx),
        sendAll: { label: `Send to the ${name}`, title: 'Send the whole performance to the edit buffer (heard at once, not stored)', build: (d, ctx) => M.perf(d, ctx) },
        toSyx: (d, ctx) => M.perf(d, ctx),
        fromSyx: (msgs) => { const m = msgs.find((r) => [2, 3].includes(kindOf(r))); return m ? decodePerf(m) : null; },
        receive: (raw) => (kindOf(raw) === 2 ? decodePerf(raw) : null),
        actions: [
          { label: 'Load a program into a part...', title: 'Copy a stored program into one of the four parts', run: async (api) => {
            const names = api.ctx.names?.program;
            const r = await api.form('Load a program into a part', [
              { key: 'k', label: 'Part', type: 'select', value: '0', options: PARTS.map((k) => ({ value: String(k), label: `Part ${k + 1}` })) },
              { key: 'v', label: 'Program', type: 'select', value: '128', options: SOURCES.filter((v) => v >> 7 <= 4).map((v) => ({ value: String(v), label: `${slotName(v >> 7, v & 127)} ${names?.get?.(`${v >> 7}:${v & 127}`) ?? ''}`.trim() })) },
            ], 'Load');
            if (!r) return;
            const [k, v] = [Number(r.k), Number(r.v)];
            const d = loadPart(api.data, k, await readStored(api, v >> 7, v & 127), v >> 7, v & 127);
            api.setData(d); api.send(M.perf(d, api.ctx));
          } },
          { label: 'Init', title: 'Four basic programs (not sent until you change something or press Send)', run: (api) => api.setData(initPerf()) },
        ],
        multi: {
          tab: 'parts', page: 'MIDI channels', label: 'Parts', count: 4, section: (i) => `part${i}`, partLabel: (i) => `Part ${i + 1}`,
          columns: [{ label: 'On', params: ['On'], role: 'on' }, { label: 'Sound', role: 'name' }, { label: 'MIDI channel', params: ['MIDI channel'], role: 'channel' }, { label: 'Volume', params: ['Volume'] },
            { label: 'Key range', params: ['Low note', 'High note'] }],
          note: 'Give each part its own channel to edit it live: a channel shared by two parts changes both, so the whole performance is sent instead (about 0.3 s).',
        },
        slots: {
          label: 'Performances', banks: [[1, 'Performances (100-199)']], count: () => 100, slotLabel: slotName, name: perfName,
          note: () => 'The unit cannot be asked for these names. Click Read names, then choose ALL BANKS in its Dump menu. Store needs Memory Protect off on the unit.',
          scanBank: perfNames,
          scanNote: () => `The unit sends its performances only from its own menu. Click Read names here first. Then on the unit choose ${ALL_MENU}. The editor keeps the names.`,
          recall: (_bank, i, ctx) => selectPerf(globalChannel(ctx), i),
          store: (_bank, i, ctx, d) => M.storePerf(i, d, ctx),
        },
        toCommon: (d) => TR.perfToCommon(d),
        fromCommon: (c, base) => TR.perfFromCommon(c, base),
      },
      {
        key: 'global', page: 'Global', icon: '⚙', label: 'Global settings', size: GSIZE, autoLoad: true, init: initGlobal, params: globalParams(), cols: 3,
        layout: ['MIDI', 'Clock', 'Sound', 'Audio input', 'Display', 'Panel', 'Start', RESERVED].map((group) => ({ group })),
        note: 'Changes work at once and are lost at power off. Store settings keeps them: it needs Memory Protect off on the unit.',
        request: (ctx) => M.request(0x44, ctx), match: (raw) => kindOf(raw) === 0x04, decode: decodeGlobal,
        fetch: (api) => readAgain(api, M.request(0x40, api.ctx), (raw) => kindOf(raw) === 0, decodeLiveGlobal), // the settings in use
        sendAll: { label: 'Store settings', title: 'Write all global settings into the unit\'s memory', build: (d, ctx) => M.global(d, ctx) },
        toSyx: (d, ctx) => M.global(d, ctx),
        fromSyx: (msgs) => { const m = msgs.find((r) => kindOf(r) === 4); return m ? decodeGlobal(m) : null; },
        receive: (raw) => (kindOf(raw) === 4 ? decodeGlobal(raw) : null),
      },
    ],
    // Measure speed: requests only. In Performance mode the unit takes no change to a program, and the test cannot see the mode
    speedTest: { only: true, read: { dump: 'program', probe: { label: 'request for the program', bytes: (ctx) => M.request(0x40, ctx), match: (raw) => kindOf(raw) === 0 } } },
    requests: [
      { label: 'Current program', bytes: (ctx) => M.request(0x40, ctx) },
      { label: 'Global settings', bytes: (ctx) => M.request(0x44, ctx) },
    ],
    fullDumpNote: `Click Start, then on the unit choose ${ALL_MENU}. The editor does the rest.`,
    fullDump: [
      // (grouped with bank 1: the dialog's list names what is read, and this is how)
      { label: `On the unit: ${ALL_MENU}`, group: 'Programs, bank 1', seconds: 90, bytes: () => [], run(io) { this.silentOk = true; return waitBanks(io); } },
      ...BANKS.map((b) => { const label = b <= 4 ? `Programs, bank ${b}` : `Drum bank ${b}`; return { label, entry: label, bank: b, expect: countOf(b), seconds: 0.1, bytes: () => [], run: (io) => bankStep(io, b) }; }),
      { label: 'Performances', entry: 'Performances', expect: PERFS, seconds: 0.1, bytes: () => [], run: perfStep },
      { request: 'Global settings', expect: 1, timeout: REPLY_MS, retry: TRIES - 1, accept: (raw) => kindOf(raw) === 4 },
    ],
    beforeMissing: () => {}, // each bank's step stands for itself
    // saved as they can be sent back, and named
    afterFullDump: async ({ g, results }) => {
      for (const r of results) { r.messages = (r.messages || []).map((m) => Uint8Array.from(sendable(m))); for (const m of r.messages) nameSlot(g, m); }
    },
  };
}

/** The performance with part k playing a program: its sound bytes, and where it came from. The part keeps its own settings. */
export function loadPart(perf, k, program, bank, prog) {
  const d = Uint8Array.from(perf);
  d.set(program.subarray(0, 0xb3), k * PSIZE);
  if (k === 0) { d[0x54] = perf[0x54]; for (const b of COMMON) d[b] = perf[b]; }
  d[k * PSIZE + 0xbb] = bank; d[k * PSIZE + 0xbc] = prog;
  return d;
}
