// Waldorf Wave, system software 1.700: the parameters of a sound, a performance and the settings. Every value's text is
// the one the unit's display or panel shows (made by its own routines in the emulator), written out where it is shortened.
// docs/devices/waldorf-wave.md has the bytes.

import { named } from '../../core/model/memmap.js';
import { h, svg } from '../../core/ui/dom.js';
import { programList } from '../generic/program-list.js';
import { INSTRUMENTS, EXTERNALS, instAt, extAt, soundSlot, perfSlot, POSITIONS, NO_WAVE, LAST_WAVE, FIRST_USER_TABLE } from './waldorf-wave-codec.js';

// the display's own words, for tests/waldorf-wave.test.js
export const SCREEN = {
  sources: ['LFO 1', 'LFO 2', 'Amp. Env', 'FiltrEnv', 'Wave Env', 'Free Env', 'Ctr Ramp', 'CtrMixer', 'CtrDelay', 'CtrShaper', 'Ctr S&H', 'Comp pos', 'Comp neg', 'Keytrack', 'Velocity', 'RelVelcty',
    'Aftertch', 'PolyPress', 'Playspeed', 'more Keys', 'less Keys', 'PitchBnd', 'ModWheel', 'FreeW up', 'FreeW dwn', 'FreeW bi', 'Sustain', 'Pedal 1', 'Pedal 2', 'Button 1', 'Button 2', 'VolumeCtr', 'Pan Ctr', 'BreathCtr',
    'Control X', 'Control Y', 'MIDIClock', 'Minimum', 'Maximum'],
  curves: ['global', 'linear +', 'linear -', 'expon. +', 'expon. -', 'xfade  +', 'xfade  -', 'full', 'user 1', 'user 2', 'user 3', 'user 4'],
  tunings: ['global', 'linear +', 'hmt', 'linear -', 'random 1', 'random 2', 'random 3', 'random 4', 'user 1', 'user 2', 'user 3', 'user 4', 'MIDI Tune'],
  controllers: { 1: 'Modwhl', 2: 'Breath', 4: 'FootCt', 5: 'GlideT', 7: 'VolCtr', 10: 'PanCtr', 11: 'Xpress', 64: 'SusCtr', 65: 'Porta', 66: 'Sosten' },
};
export const SOURCES = ['LFO 1', 'LFO 2', 'Amplifier envelope', 'Filter envelope', 'Wave envelope', 'Free envelope', 'Control ramp', 'Control mixer', 'Control delay', 'Control shaper', 'Control sample & hold',
  'Comparator positive', 'Comparator negative', 'Keytrack', 'Velocity', 'Release velocity', 'Aftertouch', 'Poly pressure', 'Playing speed', 'More keys', 'Less keys', 'Pitchbend', 'Mod wheel', 'Freewheel up', 'Freewheel down',
  'Freewheel both ways', 'Sustain', 'Pedal 1', 'Pedal 2', 'Button 1', 'Button 2', 'Volume controller', 'Pan controller', 'Breath controller', 'Control X', 'Control Y', 'MIDI clock', 'Minimum', 'Maximum'];
/** The names of the wavetables in the unit's memory; 64-127 are the user's. */
export const WAVETABLE_NAMES = ['Resonant', 'Resonant2', 'MalletSyn', 'Sqr-Sweep', 'Bellish', 'Pul-Sweep', 'Saw-Sweep', 'MellowSaw', 'Feedback', 'Add Harm', 'Reso 3 HP', 'Wind Syn', 'High Harm', 'Clipper', 'Organ Syn', 'SquareSaw',
  'Formant 1', 'Polated', 'Transient', 'ElectricP', 'Robotic', 'StrongHrm', 'PercOrgan', 'ClipSweep', 'ResoHarms', '2 Echoes', 'Formant 2', 'FmntVocal', 'MicroSync', 'Micro PWM', 'Glassy', 'Square HP', 'SawSync 1', 'SawSync 2', 'SawSync 3',
  'PulSync 1', 'PulSync 2', 'PulSync 3', 'SinSync 1', 'SinSync 2', 'SinSync 3', 'PWM Pulse', 'PWM Saw', 'Fuzz Wave', 'Distorted', 'HeavyFuzz', 'Fuzz Sync', 'K+Strong1', 'K+STrong2', 'K+Strong3', '1-2-3-4-5', '19/twenty', 'Wavetrip1',
  'Wavetrip2', 'Wavetrip3', 'Wavetrip4', 'MaleVoice', 'Low Piano', 'ResoSweep', 'Xmas Bell', 'FM Piano', 'Fat Organ', 'Vibes', 'Chorus 2'];

const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** Note 0 is C-1 on the Wave (60: C4). */
export const keyName = (n) => `${KEYS[n % 12]}${Math.floor(n / 12) - 1}`;
const pad = (n, v) => String(v).padStart(n, '0');
export const signed = (v) => (v > 64 ? `+${v - 64}` : String(v - 64));
const pan = (v) => (v === 64 ? 'Center' : v < 64 ? `Left ${64 - v}` : `Right ${v - 64}`);
export const tableLabel = (t) => `${pad(3, t)} ${WAVETABLE_NAMES[t] ?? 'User'}`;
const OFF_ON = named(['Off', 'On']);
const srcOpts = named(SOURCES);
const waveOpts = Array.from({ length: 64 }, (_, i) => [i, ['Triangle', 'Square', 'Sawtooth'][i - 61] ?? pad(2, i)]);
const steps = (from, step, lo, hi) => Array.from({ length: hi - lo + 1 }, (_, i) => [from + step * i, lo + i > 0 ? `+${lo + i}` : String(lo + i)]);

const TYPE = {
  u: { min: 0, max: 127 },
  s: { min: 0, max: 127, format: signed },
  src: { options: srcOpts },
  onoff: { options: OFF_ON },
  key: { min: 0, max: 127, format: keyName, control: 'list' },
  oct: { options: steps(0, 16, -2, 2) },
  semi: { options: steps(16, 4, -12, 12) },
  fine: { min: 14, max: 114, format: signed },
  bend: { options: [[12, 'Global'], ...steps(16, 4, -12, 12)], help: 'Semitones; Global: the setting of the Global page' },
  pitch: { options: named(['Normal', 'Random 1', 'Random 2', 'Random 3', 'Random 4', 'Fixed']) },
  level8: { options: Array.from({ length: 8 }, (_, i) => [16 * i, String(i)]) },
  mod8: { options: steps(8, 8, -7, 7) },
  n8: { options: named(['0', '1', '2', '3', '4', '5', '6', '7']) },
  phase: { min: 0, max: 127, format: (v) => (v ? String(v) : 'Free'), help: 'Free: the wave runs on; else it starts here on each note' },
  smooth: { options: named(['Stepped', 'Smooth']) },
  point: { options: Array.from({ length: 8 }, (_, i) => [i, String(i + 1)]) },
  shape: { options: named(['Sine', 'Triangle', 'Saw', 'Pulse', 'Random', 'Sample & hold']) },
  sync: { options: named(['Free', 'Sync', 'Retrigger']) },
  vel: { min: 1, max: 127 },
};
const spec = (t) => (typeof t === 'string' ? TYPE[t] : t);

// ------------------------------------------------------------------ sound: [byte, label, type or spec, help]
const MOD1 = 'Mod 1: the source, scaled by the control, times the amount';
const mods = (b) => [[b, 'Mod 1 source', 'src', MOD1], [b + 1, 'Mod 1 control', 'src', MOD1], [b + 2, 'Mod 1 amount', 's'], [b + 3, 'Mod 2 source', 'src'], [b + 4, 'Mod 2 amount', 's']];
const srcAmt = (b, name) => [[b, `${name} mod source`, 'src'], [b + 1, `${name} mod amount`, 's']];
const osc = (b, n) => [
  [b, 'Octave', 'oct'], [b + 1, 'Semitone', 'semi'], [b + 2, 'Detune', 'fine'], [b + 3, 'Bend range', 'bend'], [b + 4, 'Pitch mode', 'pitch', 'Fixed: the same pitch on every key'],
  ...mods(b + 5), [b + 10, 'Mod 2 quantize', 'n8'], ...(n === 2 ? [[0x17, 'Link', 'onoff', 'On: oscillator 2 follows oscillator 1']] : []),
];
const wave = (b, n) => [
  ...(n === 1 ? [[0x19, 'Wavetable', { options: Array.from({ length: 128 }, (_, t) => [t, tableLabel(t)]), help: 'One table for both waves; 064-127 are the user\'s' }]] : []),
  [b, 'Startwave', { options: waveOpts }], [b + 1, 'Start phase', 'phase'], ...srcAmt(b + 2, 'Phase'),
  [b + 4, 'Envelope amount', 's'], [b + 5, 'Envelope velocity', 's'], [b + 6, 'Keytrack', 's'], [b + 7, 'Keycenter', 'key'],
  ...mods(b + 8), [b + 13, 'Mod 2 quantize', 'n8'], [b + 14, 'Wave change', 'smooth'], ...(n === 2 ? [[0x39, 'Link', 'onoff', 'On: wave 2 follows wave 1']] : []),
];
const mixer = (b, m) => [[b, 'Level', 'level8'], [m, 'Mod source', 'src'], [m + 1, 'Mod amount', 'mod8']];
const cutoff = (b) => [[b, 'Envelope amount', 's'], [b + 1, 'Envelope velocity', 's'], [b + 2, 'Keytrack', 's'], [b + 3, 'Keycenter', 'key'], ...mods(b + 4)];
const lfo = (b, n) => [
  [b, 'Rate', 'u'], [b + 1, 'Shape', 'shape'], [b + 2, 'Symmetry', 's'], [b + 3, 'Humanize', 'n8', 'Random changes of the rate'], [b + 9, 'Sync', 'sync'], ...srcAmt(b + 4, 'Rate'),
  [b + 6, 'Level mod source', 'src'], [b + 7, 'Level mod control', 'src'], [b + 8, 'Level mod amount', 's'],
  ...(n === 2 ? [[0xe8, 'Phase shift', { min: 0, max: 90, format: (v) => (v ? `${2 * v}°` : 'Off') }, 'Off: on its own; else it follows LFO 1, shifted by this much']] : []),
];
export const GROUPS = [
  ['osc', 'Oscillator 1', osc(0x00, 1)], ['osc', 'Oscillator 2', osc(0x0c, 2)],
  ['wave', 'Wave 1', wave(0x1a, 1)], ['wave', 'Wave 2', wave(0x2a, 2)],
  ['mix', 'Wave 1 volume', mixer(0x3b, 0x3e)], ['mix', 'Wave 2 volume', mixer(0x3c, 0x40)], ['mix', 'Noise volume', mixer(0x3d, 0x42)],
  ['mix', 'Amplifier', cutoff(0x44)],
  ['filter', 'Filter', [[0x4e, 'Type', { options: named(['Lowpass', 'Highpass', 'Bandpass', 'Dual']) }, 'Dual: low pass and high pass together'], [0x4f, 'Cutoff', 'u'], [0x50, 'Resonance', 'u'], ...cutoff(0x51), [0x5a, 'Resonance mod source', 'src'], [0x5b, 'Resonance mod control', 'src'], [0x5c, 'Resonance mod amount', 's'], [0x68, 'Bandwidth', 'u', 'Of the band pass']]],
  ['filter', 'Highpass (Dual)', [[0x5d, 'Cutoff', 'u'], [0x5e, 'Envelope', { options: named(['Amplifier', 'Filter', 'Wave', 'Free']) }], ...cutoff(0x5f)]],
  ['env', 'Amplifier envelope', [[0x6a, 'Attack', 'u'], [0x6b, 'Decay', 'u'], [0x6c, 'Sustain', 'u'], [0x6d, 'Release', 'u']]],
  ['env', 'Amplifier envelope modulation', [...srcAmt(0x6e, 'Attack'), ...srcAmt(0x70, 'Decay'), ...srcAmt(0x72, 'Sustain'), ...srcAmt(0x74, 'Release')]],
  ['env', 'Filter envelope', [[0x77, 'Delay', 'u'], [0x78, 'Attack', 'u'], [0x79, 'Decay', 'u'], [0x7a, 'Sustain', 'u'], [0x7b, 'Release', 'u']]],
  ['env', 'Filter envelope modulation', [...srcAmt(0x7c, 'Delay'), ...srcAmt(0x7e, 'Attack'), ...srcAmt(0x80, 'Decay'), ...srcAmt(0x82, 'Sustain'), ...srcAmt(0x84, 'Release')]],
  ['wenv', 'Wave envelope', [
    ...Array.from({ length: 8 }, (_, i) => [[0x87 + 2 * i, `Time ${i + 1}`, 'u'], [0x88 + 2 * i, `Level ${i + 1}`, 'u']]).flat(),
    [0x9b, 'Key off point', 'point', 'The last stage before the key is released'], [0x9c, 'Loop start', 'point', 'The loop runs between this stage and the key off point'], [0x9d, 'Loop', 'onoff'], ...srcAmt(0x97, 'Time'), ...srcAmt(0x99, 'Level')]],
  ['fenv', 'Free envelope', [
    ...[1, 2, 3].map((n, i) => [[0x9f + 2 * i, `Time ${n}`, 'u'], [0xa0 + 2 * i, `Level ${n}`, 'u']]).flat(), [0xa5, 'Release time', 'u'], [0xa6, 'Release level', 'u'], [0xab, 'Offset', 's', 'Added to the whole envelope'],
    ...srcAmt(0xa7, 'Time'), ...srcAmt(0xa9, 'Level')]],
  ['lfo', 'LFO 1', lfo(0xac, 1)], ['lfo', 'LFO 2', lfo(0xb6, 2)],
  ['ctl', 'Control ramp', [[0xc0, 'Trigger', 'src'], [0xc1, 'Rate', { min: 1, max: 127, format: signed }]]],
  ['ctl', 'Control mixer', [1, 2, 3].map((n) => [[0xc7 + 2 * n, `Input ${n}`, 'src'], [0xc8 + 2 * n, `Amount ${n}`, 's']]).flat()],
  ['ctl', 'Control comparator', [[0xc7, 'Input', 'src'], [0xc8, 'Threshold', 's']]],
  ['ctl', 'Control delay', [[0xcf, 'Input', 'src'], [0xd0, 'Delay time', 'u'], ...srcAmt(0xd1, 'Time')]],
  ['ctl', 'Control shaper', [[0xd3, 'Input', 'src'], ...[...'ABCDEFGHI'].map((c, i) => [0xd4 + i, `Point ${c}`, 's', 'The output for this part of the input, from its lowest (A) to its highest (I)'])]],
  ['ctl', 'Control sample & hold', [[0xdd, 'Input', 'src'], [0xde, 'Rate', 'u'], ...srcAmt(0xdf, 'Rate')]],
  ['out', 'Panning', mods(0xc2)],
  ['out', 'Aux output', [[0xe5, 'Minimal level', 'u'], [0xe2, 'Level mod source', 'src'], [0xe3, 'Level mod control', 'src'], [0xe4, 'Level mod amount', 's']]],
  ['out', 'Glide', [
    [0xee, 'Glide', 'onoff'], [0xe9, 'Type', { options: [[1, 'Portamento'], [2, 'Glissando'], [3, 'MIDI portamento'], [4, 'MIDI glissando'], [5, 'Fingered portamento'], [6, 'Fingered glissando']] }, 'Glissando moves in semitones. MIDI: switched by the portamento controller (65)'],
    [0xea, 'Rate', 'u'], [0xeb, 'Mode', { options: named(['Time', 'Distance']) }, 'Time: every glide takes as long; Distance: a longer way takes longer'], ...srcAmt(0xec, 'Rate')]],
];
export const SECTIONS = [['osc', 'Oscillators'], ['wave', 'Waves'], ['mix', 'Mixer, amplifier'], ['filter', 'Filter'], ['env', 'Envelopes'], ['wenv', 'Wave envelope'], ['fenv', 'Free envelope'], ['lfo', 'LFOs'], ['ctl', 'Control'], ['out', 'Pan, aux, glide']]
  .map(([key, label]) => ({ key, label }));

const hex2 = (n) => n.toString(16).padStart(2, '0');
/** Bytes no page of the unit shows, kept as they are. */
export const UNUSED = [0x0b, 0x18, 0x29, 0x3a, 0x4d, 0x69, 0x76, 0x86, 0x9e, 0xe1, 0xe6, 0xe7, 0xef];
const unused = (prefix, offset, section) => ({ key: `${prefix}${hex2(offset)}`, offset, section, group: 'Not used', label: `Byte ${hex2(offset).toUpperCase()}`, min: 0, max: 127, readOnly: true, hidden: true, generator: false });
const nameChars = (at, section) => Array.from({ length: 16 }, (_, i) => ({ key: `name${i + 1}`, offset: at + i, section, group: 'Name', label: `Character ${i + 1}`, min: 32, max: 122, hidden: true }));
export const SOUND_PARAMS = [
  ...GROUPS.flatMap(([section, group, rows]) => rows.map(([offset, label, type, help]) => ({ key: `s${hex2(offset)}`, offset, section, group, label, ...spec(type), ...(help ? { help } : {}) }))),
  ...nameChars(0xf0, 'out'), ...UNUSED.map((o) => unused('s', o, 'out')),
];

// ------------------------------------------------------------------ performance
const CURVES = named(['Global', 'Linear +', 'Linear -', 'Exponential +', 'Exponential -', 'Crossfade +', 'Crossfade -', 'Full', 'User 1', 'User 2', 'User 3', 'User 4']);
const TUNINGS = named(['Global', 'Linear +', 'HMT', 'Linear -', 'Random 1', 'Random 2', 'Random 3', 'Random 4', 'User 1', 'User 2', 'User 3', 'User 4', 'MIDI Tune']);
const CHANNEL = { options: [[0, 'Base'], ...Array.from({ length: 16 }, (_, i) => [i + 1, String(i + 1)])], help: 'Base: the base channel of the Global page' };
const PORT = { options: named(['Off', 'Out A', 'Out B', 'Out A+B']) };
const TRANSPOSE = { min: 4, max: 124, format: signed, unit: ' st' };
const SCALE = { min: 0, max: 114, format: (v) => (v < 14 ? 'Off' : `${v > 64 ? '+' : ''}${4 * (v - 64)}%`) };
const ALLOC = { options: named(['Dynamic', ...Array.from({ length: 16 }, (_, i) => `Poly ${i + 1}`), 'Last note retrigger', 'Low note retrigger', 'High note retrigger', 'Last note single', 'Low note single', 'High note single']), help: 'How notes take voices; the last six play one note' };
const soundOf = (at) => ({ get: (d) => (d[at + 1] & 1) * 128 + (d[at] & 127), set: (d, v) => { d[at] = v & 127; d[at + 1] = v >> 7; } });
const flags = (at, off, prefix, section, group, bits) => bits.map(([label, n]) => ({ key: `${prefix}_${hex2(off)}b${n}`, offset: at + off, shift: n, bits: 1, section, group, label, options: OFF_ON }));
const rowsOf = (at, prefix, section, rows) => rows.map(([o, group, label, type, help]) => ({ key: `${prefix}_${hex2(o)}`, offset: at + o, section, group, label, ...spec(type), ...(help ? { help } : {}) }));
const unusedAt = (o, at, prefix, section) => o.map((x) => ({ ...unused(`${prefix}_`, x, section), offset: at + x }));

const instrument = (i) => {
  const [at, p, s] = [instAt(i), `i${i}`, `inst${i}`];
  return [
    { key: `${p}_00`, offset: at, section: s, group: 'Part', label: 'Sound', ...programList({ object: 'sound', count: 256, label: soundSlot, slot: (v) => [v >> 7, v & 127] }), ...soundOf(at), picks: true, part: i },
    ...rowsOf(at, p, s, [
      [0x02, 'Part', 'Channel', CHANNEL], [0x03, 'Part', 'Source', { options: named(['Off', 'Keys', 'MIDI', 'Keys & MIDI']) }, 'What plays it: the Wave\'s keyboard, MIDI, or both'], [0x0d, 'Part', 'Mute', 'onoff'],
      [0x04, 'Part', 'Volume', 'u'], [0x05, 'Part', 'Panning', { min: 0, max: 127, format: pan }], [0x06, 'Part', 'Pan modulation', { options: named(['Off', 'Inverse', 'On']) }, 'The panning modulation of the sound'],
      [0x0c, 'Part', 'Output', { options: [[1, 'Main'], [2, 'Sub 1'], [3, 'Sub 2'], [4, 'Aux only'], [0, 'Aux only (0)']] }], [0x07, 'Part', 'Aux volume', 'u'], [0x08, 'Part', 'Aux 2 volume', 'u'],
      [0x0f, 'Part', 'Voices', ALLOC], [0x10, 'Part', 'Analog in', { options: named(['Off', 'Input 1', 'Input 2', 'Input 3', 'Input 4']) }, 'An audio input in place of the oscillators; the unit then plays one voice'],
      [0x09, 'Pitch', 'Transpose', TRANSPOSE], [0x0a, 'Pitch', 'Detune', 'fine'], [0x16, 'Pitch', 'Tuning table', { options: TUNINGS }],
      [0x11, 'Range and velocity', 'Key low', 'key'], [0x12, 'Range and velocity', 'Key high', 'key'], [0x13, 'Range and velocity', 'Velocity low', 'vel'], [0x14, 'Range and velocity', 'Velocity high', 'vel'], [0x15, 'Range and velocity', 'Velocity curve', { options: CURVES }],
      [0x0b, 'MIDI', 'MIDI output', PORT, 'Notes and controllers of this instrument also go here'],
    ]),
    ...flags(at, 0x18, p, s, 'Receives', [['Program change', 0], ['Pitchbend', 1], ['Mod wheel', 2], ['Pressure', 3], ['Volume', 4], ['Sustain', 5], ['Panning', 6]]),
    { ...rowsOf(at, p, s, [[0x0e, 'Not used', 'Selected', 'onoff']])[0], hidden: true, generator: false },
    ...unusedAt([0x17, 0x19, 0x1a, 0x1b, 0x1c, 0x1d, 0x1e, 0x1f], at, p, s),
  ];
};
const external = (i) => {
  const [at, p, s] = [extAt(i), `e${i}`, `ext${i}`];
  return [
    ...rowsOf(at, p, s, [
      [0x02, 'Part', 'Channel', CHANNEL], [0x09, 'Part', 'MIDI output', PORT], [0x13, 'Part', 'Keys', 'onoff', 'The Wave\'s keyboard plays it'], [0x0a, 'Part', 'Mute', 'onoff'],
      [0x01, 'Part', 'Bank', 'u'], [0x00, 'Part', 'Program', { options: Array.from({ length: 128 }, (_, i) => [i, String(i)]) }], [0x03, 'Part', 'Volume', 'u'], [0x04, 'Part', 'Panning', { min: 0, max: 127, format: pan }],
      [0x07, 'Pitch', 'Transpose', TRANSPOSE], [0x08, 'Pitch', 'Detune', 'fine'], [0x06, 'Pitch', 'Pitch wheel', SCALE], [0x05, 'Pitch', 'Mod wheel', SCALE],
      [0x0c, 'Range and velocity', 'Key low', 'key'], [0x0d, 'Range and velocity', 'Key high', 'key'], [0x0e, 'Range and velocity', 'Velocity low', 'u'], [0x0f, 'Range and velocity', 'Velocity high', 'vel'], [0x10, 'Range and velocity', 'Velocity curve', { options: CURVES }],
    ]),
    ...flags(at, 0x12, p, s, 'Sends', [['Program change', 0], ['Freewheel', 1], ['Buttons', 2], ['Pressure', 3], ['Pedal 1', 4], ['Pedal 2', 5], ['Sustain', 6]]),
    ...unusedAt([0x0b, 0x11, 0x14, 0x15, 0x16, 0x17], at, p, s),
  ];
};
const cc = (offset, label) => ({ key: `p${hex2(offset)}`, offset, section: 'common', group: 'Controllers', label, min: 0, max: 127, control: 'cc' });
const FADER_PARTS = [...Array.from({ length: 8 }, (_, i) => [i, `Instrument ${i + 1}`]), ...Array.from({ length: 8 }, (_, i) => [8 + i, `External ${i + 1}`])];
const FADER = [...Array.from({ length: 117 }, (_, i) => [i, `CC ${i + 1}`]), [117, 'Control X'], [118, 'Control Y'], [119, 'Volume'], [120, 'Detune'], [121, 'Panning'], [122, 'Bend up and down'], [123, 'Bend up'], [124, 'Bend down'], [125, 'Aftertouch'], [126, 'Aux volume']];
export const PERF_PARAMS = [
  ...[[0x00, 'Instrument volume'], [0x01, 'External volume'], [0x1e, 'Aux volume']].map(([offset, label]) => ({ key: `p${hex2(offset)}`, offset, section: 'common', group: 'Performance', label, ...TYPE.u })),
  { key: 'p18', offset: 0x18, section: 'common', group: 'Performance', label: 'Selected instrument', options: Array.from({ length: 8 }, (_, i) => [i, String(i + 1)]), help: 'The instrument the panel of the Wave edits' },
  cc(0x02, 'Freewheel up'), cc(0x03, 'Freewheel down'), cc(0x04, 'Button 1'), cc(0x05, 'Button 2'), cc(0x1a, 'Pedal 1'), cc(0x1b, 'Pedal 2'), cc(0x1c, 'Control X'), cc(0x1d, 'Control Y'),
  ...[1, 2].map((n) => ({ key: `p0${5 + n}`, offset: 5 + n, section: 'common', group: 'Controllers', label: `Button ${n} mode`, options: named(['Touch', 'Toggle']) })),
  ...Array.from({ length: 8 }, (_, i) => [
    { key: `f${i}_0`, offset: 8 + 2 * i, section: 'faders', group: `Fader ${i + 1}`, label: 'Part', options: FADER_PARTS },
    { key: `f${i}_1`, offset: 9 + 2 * i, section: 'faders', group: `Fader ${i + 1}`, label: 'Controls', options: FADER, dynamic: (d) => ({ options: d[8 + 2 * i] > 7 ? FADER.slice(0, 126) : FADER }) },
  ]).flat(),
  ...nameChars(0x20, 'common'),
  ...[0x19, 0x1f, ...Array.from({ length: 16 }, (_, i) => 0x30 + i)].map((o) => unused('p', o, 'common')),
  ...Array.from({ length: INSTRUMENTS }, (_, i) => instrument(i)).flat(),
  ...Array.from({ length: EXTERNALS }, (_, i) => external(i)).flat(),
];
export const PERF_SECTIONS = [
  { key: 'parts', label: 'MIDI channels' }, { key: 'common', label: 'Common' }, { key: 'faders', label: 'Faders' },
  ...Array.from({ length: INSTRUMENTS }, (_, i) => ({ key: `inst${i}`, label: `Inst ${i + 1}` })), ...Array.from({ length: EXTERNALS }, (_, i) => ({ key: `ext${i}`, label: `Ext ${i + 1}` })),
];

// ------------------------------------------------------------------ settings, by the unit's pages
const HMT = ['Standard', 'Natural 7', 'Horizon', 'C / a', ...[1, 2, 3, 4, 5, 6].map((n) => '#'.repeat(n)), ...[6, 5, 4, 3, 2, 1].map((n) => '♭'.repeat(n))];
export const GLOBAL_PARAMS = [
  [0x00, 'Global', 'Stereo width', { min: 0, max: 127, format: (v) => (v === 0 ? 'Mono' : v === 127 ? 'Full' : String(v)) }], [0x01, 'Global', 'Master tune', 'fine'],
  [0x26, 'Global', 'Transpose', { options: steps(52, 1, -12, 12) }], [0x02, 'Global', 'Bend range', { options: steps(16, 4, -12, 12) }, 'For oscillators whose bend range is Global'],
  [0x03, 'Global', 'Tuning table', { options: TUNINGS.slice(1) }], [0x04, 'Global', 'Velocity curve', { options: CURVES.slice(1) }], [0x0b, 'Global', 'System volume to externals', 'onoff'],
  [0x0f, 'MIDI', 'Device number', { min: 0, max: 126, input: 'number' }, 'If you chose a device ID on the Connect page, change it there too'],
  [0x0d, 'MIDI', 'Base channel', { options: [[0, 'Omni'], ...Array.from({ length: 16 }, (_, i) => [i + 1, String(i + 1)])] }],
  [0x24, 'MIDI', 'Program changes', { options: named(['Performances (multi)', 'Sounds (individual)', 'Both (combined)']) }, 'Both: the base channel picks performances, the other channels sounds. PrgChange Mode on the unit'],
  [0x06, 'MIDI', 'Performance program map', 'onoff', 'On: program changes go through the map (Program maps page)'], [0x07, 'MIDI', 'Sound program map', 'onoff', 'The software mixes up the banks of this map'],
  [0x05, 'MIDI', 'At a program change', { options: named(['Notes ring', 'Notes stop']) }], [0x13, 'MIDI', 'Bank select', 'onoff', 'The Wave sends the bank with its program changes'],
  [0x08, 'MIDI', 'Local control', 'onoff'], [0x09, 'MIDI', 'Panel transmit', { options: named(['Off', 'SysEx']) }, 'SysEx: this editor follows the panel'],
  [0x23, 'MIDI', 'SysEx MIDI port', { options: named(['Off', 'Out A', 'Out B']) }, 'Off: the Wave answers nothing'], [0x15, 'MIDI', 'Active sensing', { options: named(['Off', 'Transmit']) }], [0x16, 'MIDI', 'Running status', { options: named(['Off', 'Transmit']) }],
  [0x1e, 'HMT tuning', 'Mode', { options: named(HMT) }], [0x1f, 'HMT tuning', 'Purity', { min: 1, max: 10 }], [0x25, 'HMT tuning', 'Send over SysEx', 'onoff'],
  [0x1c, 'Panel', 'Sustain and glide pedal', { options: named(['Opening', 'Closing']) }, 'The contact when pressed'], [0x1d, 'Panel', 'Glide window', { min: 0, max: 10 }],
  [0x14, 'Panel', 'Display knobs', { options: named(['Icon', 'Text']) }], [0x1b, 'Panel', 'Show SysEx changes', 'onoff'],
].map(([offset, group, label, type, help]) => ({ key: `g${hex2(offset)}`, offset, section: 'settings', group, label, ...spec(type), ...(help ? { help } : {}) }));
/** Settings no page shows: kept as the unit sent them. */
export const GLOBAL_KEPT = Array.from({ length: 64 }, (_, i) => i).filter((i) => !GLOBAL_PARAMS.some((p) => p.offset === i));
GLOBAL_PARAMS.push(...GLOBAL_KEPT.map((o) => unused('g', o, 'settings')));
export const GLOBAL_SECTIONS = [{ key: 'settings', label: 'Settings' }, { key: 'names', label: 'Channel names' }];

// ------------------------------------------------------------------ tables
export const TUNING_PARAMS = Array.from({ length: 128 }, (_, k) => {
  const first = 12 * Math.floor(k / 12);
  const at = { section: `o${first / 12}`, group: `Keys ${keyName(first)}-${keyName(Math.min(127, first + 11))}` };
  return [
    { key: `k${k}`, offset: 2 * k, ...at, label: `${keyName(k)} plays`, ...TYPE.key },
    { key: `d${k}`, offset: 2 * k + 1, ...at, label: `${keyName(k)} detune`, ...TYPE.s },
  ];
}).flat();
export const TUNING_SECTIONS = Array.from({ length: 11 }, (_, o) => ({ key: `o${o}`, label: keyName(12 * o) }));
export const TUNING_LAYOUT = TUNING_SECTIONS.map((_, o) => ({
  group: TUNING_PARAMS[24 * o].group, wide: true,
  rows: Array.from({ length: Math.min(12, 128 - 12 * o) }, (_x, i) => ({ label: keyName(12 * o + i), keys: [`k${12 * o + i}`, `d${12 * o + i}`] })),
}));

const quarter = (v) => Math.floor(v / 32);
const range = (q) => `${Math.max(1, q * 32)}-${q * 32 + 31}`;
export const VELOCITY_PARAMS = [
  { ...unused('v', 0, 'v0'), key: 'v0' },
  ...Array.from({ length: 127 }, (_, i) => ({ key: `v${i + 1}`, offset: i + 1, section: `v${quarter(i + 1)}`, group: `Velocity ${range(quarter(i + 1))}`, label: `${i + 1} plays`, ...TYPE.vel })),
];
export const VELOCITY_SECTIONS = [0, 1, 2, 3].map((q) => ({ key: `v${q}`, label: range(q) }));

const mapPart = (at, prefix, object, what, label) => Array.from({ length: 128 }, (_, i) => ({
  key: `${prefix}${i}`, offset: at + i, section: `${prefix}${i >> 5}`, group: `${what} for program change ${32 * (i >> 5)}-${32 * (i >> 5) + 31}`, label: `PC ${i}`,
  ...programList({ object, count: 256, label, slot: (v) => [v >> 7, v & 127] }),
}));
export const MAP_PARAMS = [...mapPart(0, 'p', 'multi', 'Performance', perfSlot), ...mapPart(128, 's', 'sound', 'Sound', soundSlot)];
export const MAP_SECTIONS = [['p', 'Performances'], ['s', 'Sounds']].flatMap(([p, l]) => [0, 1, 2, 3].map((k) => ({ key: `${p}${k}`, label: `${l} ${32 * k}-${32 * k + 31}` })));

// a user wavetable's 61 wave numbers, kept as 16-bit numbers (FFFF: none), then its 9-character name
export const TABLE_SIZE = 2 * POSITIONS + 9;
export const getPosition = (d, i) => { const v = (d[2 * i] << 8) | d[2 * i + 1]; return v > LAST_WAVE ? NO_WAVE : v; };
export const setPosition = (d, i, n) => { d[2 * i] = (n >> 8) & 255; d[2 * i + 1] = n & 255; };
export const positionList = (d) => Array.from({ length: POSITIONS }, (_, i) => getPosition(d, i));
export function positionData(list, name = 'INIT WTBL') {
  const d = new Uint8Array(TABLE_SIZE).fill(32);
  for (let i = 0; i < POSITIONS; i++) setPosition(d, i, list[i] ?? NO_WAVE);
  for (let i = 0; i < 9; i++) d[2 * POSITIONS + i] = name.charCodeAt(i) || 32;
  return d;
}
export const POSITION_PARAMS = Array.from({ length: POSITIONS }, (_, i) => ({
  key: `p${i}`, offset: 2 * i, size: 2, group: 'Waves', label: `Position ${pad(2, i)}`, input: 'number', min: i === 0 || i === POSITIONS - 1 ? 0 : NO_WAVE, max: LAST_WAVE,
  get: (d) => getPosition(d, i), set: (d, v) => setPosition(d, i, v),
}));
export const USER_TABLES = Array.from({ length: 64 }, (_, i) => FIRST_USER_TABLE + i);

// ------------------------------------------------------------------ drawings
/** A line graph (or bars) of values 0-127 over their places. */
export function curve(values, { label, bars = false }) {
  const w = 512, top = 100;
  const x = (i) => 4 + (i * (w - 8)) / Math.max(1, values.length - 1);
  const y = (v) => 4 + top - (v * top) / 127;
  const el = svg('svg', { viewBox: `0 0 ${w} ${top + 8}`, width: '100%', role: 'img', 'aria-label': label, style: 'max-width:512px;display:block' });
  for (const v of [0, 64, 127]) el.append(svg('line', { x1: 4, x2: w - 4, y1: y(v), y2: y(v), stroke: 'var(--line)', 'stroke-width': 1 }));
  if (bars) values.forEach((v, i) => { if (v) el.append(svg('rect', { x: x(i) - 2, y: 4, width: 4, height: top, fill: 'var(--accent)' })); });
  else el.append(svg('polyline', { points: values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' '), fill: 'none', stroke: 'var(--accent)', 'stroke-width': 2 }));
  return h('div.col', el, h('div.small.muted', label));
}
