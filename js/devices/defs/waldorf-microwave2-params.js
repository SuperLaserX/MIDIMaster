// Waldorf Microwave II / XT / XTk, OS 2.33: the parameters of a sound, a multi and the settings.
// docs/devices/waldorf-microwave2.md has the bytes.

import { named } from '../../core/model/memmap.js';
import { programList } from '../generic/program-list.js';
import { keyName, signed } from './waldorf-microwave-params.js';
import { INSTRUMENTS, instAt, slotName, POSITIONS, NO_WAVE, isWave, ROM_WAVES, USER_WAVE, USER_TABLE } from './waldorf-microwave2-codec.js';

export const TABLE_NAMES = ['Resonant', 'Resonant2', 'MalletSyn', 'Sqr-Sweep', 'Bellish', 'Pul-Sweep', 'Saw-Sweep', 'MellowSaw', 'Feedback', 'Add Harm', 'Reso 3 HP', 'Wind Syn', 'High Harm', 'Clipper',
  'Organ Syn', 'SquareSaw', 'Formant 1', 'Polated', 'Transient', 'ElectricP', 'Robotic', 'StrongHrm', 'PercOrgan', 'ClipSweep', 'ResoHarms', '2 Echoes', 'Formant 2', 'FmntVocal', 'MicroSync', 'Micro PWM',
  'Glassy', 'Square HP', 'SawSync 1', 'SawSync 2', 'SawSync 3', 'PulSync 1', 'PulSync 2', 'PulSync 3', 'SinSync 1', 'SinSync 2', 'SinSync 3', 'PWM Pulse', 'PWM Saw', 'Fuzz Wave', 'Distorted', 'HeavyFuzz',
  'Fuzz Sync', 'K+Strong1', 'K+Strong2', 'K+Strong3', '1-2-3-4-5', '19/twenty', 'Wavetrip1', 'Wavetrip2', 'Wavetrip3', 'Wavetrip4', 'MaleVoice', 'Low Piano', 'ResoSweep', 'Xmas Bell', 'FM Piano',
  'Fat Organ', 'Vibes', 'Chorus 2', 'True PWM'];
const num = (n) => (v) => String(v).padStart(n, '0');
/** A wavetable as the display names it: "001 Resonant", "097 User #1"; 066-096 are empty. */
export const tableLabel = (t) => `${num(3)(t + 1)} ${TABLE_NAMES[t] ?? (t < USER_TABLE ? 'reserved' : `User #${t - USER_TABLE + 1}`)}`;

export const SOURCES = ['Off', 'LFO 1', 'LFO 1 * Mod wheel', 'LFO 1 * Pressure', 'LFO 2', 'Filter envelope', 'Amplifier envelope', 'Wave envelope', 'Free envelope', 'Key follow', 'Keytrack', 'Velocity', 'Release velocity',
  'Pressure', 'Poly pressure', 'Pitchbend', 'Mod wheel', 'Sustain pedal', 'Foot control', 'Breath control', 'Control W', 'Control X', 'Control Y', 'Control Z', 'Control delay', 'Modifier 1', 'Modifier 2',
  'Modifier 3', 'Modifier 4', 'MIDI clock', 'Minimum', 'Maximum'];
export const DESTINATIONS = ['Pitch', 'Osc 1 pitch', 'Osc 2 pitch', 'Wave 1 position', 'Wave 2 position', 'Wave 1 mix', 'Wave 2 mix', 'Ringmod mix', 'Noise mix', 'Cutoff', 'Resonance', 'Filter 2 cutoff', 'Volume', 'Panning',
  'Filter env attack', 'Filter env decay', 'Filter env sustain', 'Filter env release', 'Amp env attack', 'Amp env decay', 'Amp env sustain', 'Amp env release', 'Wave env times', 'Wave env levels', 'Free env times',
  'Free env levels', 'LFO 1 rate', 'LFO 1 level', 'LFO 2 rate', 'LFO 2 level', 'Mod 1 amount', 'Mod 2 amount', 'Mod 3 amount', 'Mod 4 amount', 'FM amount', 'Filter 1 extra'];
export const MODIFIERS = ['+', '-', '*', '/', 'XOR', 'OR', 'AND', 'Sample & hold', 'Ramp', 'Switch', 'Absolute value', 'Minimum of', 'Maximum of', 'Lag processor', 'Filter', 'Differential'];
export const FILTERS = ['24 dB low pass', '12 dB low pass', '24 dB band pass', '12 dB band pass', '12 dB high pass', 'Sine waveshaper > low pass', 'Low pass > waveshaper', 'Dual low / band pass', 'FM filter', 'Sample & hold > low pass',
  '24 dB notch', '12 dB notch', 'Band stop'];
export const PLAY = ['Osc 1 octave', 'Osc 1 semitone', 'Osc 1 detune', 'Osc 1 bend range', 'Osc 1 keytrack', 'Osc 2 octave', 'Osc 2 semitone', 'Osc 2 detune', 'Osc 2 bend range', 'Osc 2 keytrack', 'Wavetable',
  'Wave 1 startwave', 'Wave 1 phase', 'Wave 1 envelope amount', 'Wave 1 velocity amount', 'Wave 1 keytrack', 'Wave 2 startwave', 'Wave 2 phase', 'Wave 2 envelope amount', 'Wave 2 velocity amount', 'Wave 2 keytrack',
  'Mix wave 1', 'Mix wave 2', 'Mix ringmod', 'Mix noise', 'Aliasing', 'Time quantize', 'Clipping', 'Filter 1 cutoff', 'Filter 1 resonance', 'Filter 1 type', 'Filter 1 keytrack', 'Filter 1 envelope amount',
  'Filter 1 velocity amount', 'Filter 2 cutoff', 'Filter 2 type', 'Filter 2 keytrack', 'Sound volume', 'Amp velocity amount', 'Amp keytrack', 'Chorus', 'Panning', 'Pan keytrack', 'Glide', 'Glide type', 'Arp active',
  'Arp tempo', 'Arp clock', 'Arp range', 'Arp pattern', 'Arp direction', 'Arp note order', 'Arp velocity', 'Allocation', 'Assignment', 'Filter env attack', 'Filter env decay', 'Filter env sustain', 'Filter env release',
  'Amp env attack', 'Amp env decay', 'Amp env sustain', 'Amp env release', 'LFO 1 rate', 'LFO 1 shape', 'LFO 1 delay', 'LFO 1 sync', 'LFO 1 symmetry', 'LFO 1 humanize', 'LFO 2 rate', 'LFO 2 shape', 'LFO 2 delay',
  'LFO 2 sync', 'LFO 2 symmetry', 'LFO 2 humanize', 'LFO 2 phase', 'FM amount', 'Filter 1 extra', 'Glide time', 'Control W', 'Control X', 'Control Y', 'Control Z'];

// ------------------------------------------------------------------ value texts
const pan = (v) => (v === 64 ? 'Center' : v < 64 ? `Left ${64 - v}` : `Right ${v - 64}`);
const percent = (p) => `${p > 0 ? '+' : ''}${p}%`;
const track = (v) => percent(Math.sign(v - 64) * Math.round((Math.abs(v - 64) * 200) / 64));
const oscTrack = (v) => percent(v < 39 ? 5 * v - 100 : v < 59 ? v + 52 : 5 * v - 180); // steps of 1% around 100%
const phase = (v) => (v ? `${Math.round((v * 360) / 128)}°` : 'Free');
const tempo = (v) => (v < 2 ? 'External' : `${50 + 2 * (v - 2)}`);
const delay = (v) => (v === 0 ? 'Off' : v === 1 ? 'Retrigger' : String(v - 1));
const mix = (v) => `${127 - v}:${v}`;
const NOTES = ['1/1', '1/2.', '1/2T', '1/2', '1/4.', '1/4T', '1/4', '1/8.', '1/8T', '1/8', '1/16.', '1/16T', '1/16', '1/32.', '1/32T', '1/32'];
const BARS = ['128 bars', '96 bars', '64 bars', '48 bars', '36 bars', '32 bars', '24 bars', '18 bars', '16 bars', '12 bars', '9 bars', '8 bars', '6 bars', '4 bars', '3 bars', '2 bars', ...NOTES.slice(0, 14), '1/32', '1/64'];

const ONOFF = named(['Off', 'On']);
const TRIGGER = named(['Normal', 'Single', 'Retrigger']);
const TYPE = {
  u: { min: 0, max: 127 },
  s: { min: 0, max: 127, format: signed },
  src: { options: named(SOURCES) },
  onoff: { options: ONOFF },
  track: { min: 0, max: 127, format: track },
  oct: { options: Array.from({ length: 9 }, (_, i) => [16 + 12 * i, i > 4 ? `+${i - 4}` : String(i - 4)]) },
  semi: { min: 52, max: 76, format: signed, unit: ' st' },
  bend: { min: 0, max: 122, format: (v) => ({ 121: 'Harmonic', 122: 'Global' })[v] ?? `${v} st` },
  oscTrack: { min: 0, max: 76, format: oscTrack },
  steps: { options: named(['Off', '1', '2', '3', '4', '5']) },
  trig: { options: TRIGGER },
  point: { options: named(['1', '2', '3', '4', '5', '6', '7', '8']) },
  shape: { options: named(['Sine', 'Triangle', 'Square', 'Sawtooth', 'Random', 'Sample & hold']) },
  play: { options: named(PLAY) },
  delay: { min: 0, max: 127, format: delay },
};
const waveOpts = Array.from({ length: 64 }, (_, i) => [i, ['Triangle', 'Square', 'Sawtooth'][i - 61] ?? num(2)(i)]);
const clock = { options: named(NOTES) };
const pattern = { options: named(['Off', 'User', ...Array.from({ length: 15 }, (_, i) => String(i + 1))]) };
const range = { options: Array.from({ length: 10 }, (_, i) => [i + 1, String(i + 1)]), help: 'Octaves' };
const DIRECTION = { options: named(['Up', 'Down', 'Alternate', 'Random']) };
const ORDER = { options: named(['By note', 'Note reversed', 'As played', 'Played reversed']) };
const ARP_VEL = { options: named(['Root note', 'Last note']) };
const tempoSpec = { min: 1, max: 127, format: tempo, help: 'Beats a minute; External: MIDI clock' };

// ------------------------------------------------------------------ effects: type, and what its three values are
const SPEED = ['Speed', TYPE.u];
const DEPTH = ['Depth', TYPE.u];
const MIX = ['Mix', { min: 0, max: 127, format: mix, help: 'Dry : wet' }];
const WAH = [['Sense', TYPE.u], ['Cutoff', TYPE.u], ['Resonance', TYPE.u]];
const delayTime = (v) => { const [from, note, bpm] = [[91, '1/4', 146], [54, '1/8', 146], [17, '1/16', 146], [0, '1/32', 106]].find((x) => v >= x[0]); return `${note} at ${bpm - 2 * (v - from)} BPM`; };
const TIME = ['Time', { min: 0, max: 127, format: delayTime, help: 'The length of that note at that tempo; the delay does not follow the tempo' }];
const FEEDBACK = ['Feedback', TYPE.u];
const AMP = ['Amp type', { options: named(['Direct', 'Combo', 'Medium', 'Stack']) }];
export const EFFECTS = { // by the type byte; 8-31 repeat 0-7 on an XT and are "off" on a II
  0: ['Off', []], 1: ['Chorus', [SPEED, DEPTH, MIX]], 2: ['Flanger 1', [SPEED, DEPTH, MIX]], 3: ['Flanger 2', [SPEED, FEEDBACK, MIX]], 4: ['AutoWah LP', WAH], 5: ['AutoWah BP', WAH],
  6: ['Overdrive', [['Drive', TYPE.u], ['Gain', TYPE.u], AMP]], 7: ['Amp. mod', [SPEED, ['Spread', TYPE.u], MIX]],
  32: ['Delay', [TIME, FEEDBACK, MIX]], 33: ['Pan delay', [TIME, FEEDBACK, MIX]], 34: ['Mod delay', [TIME, SPEED, DEPTH]],
};
export const FX_BYTES = [81, 83, 86];
export const FX_XT_ONLY = 32; // from this type on: the XT, and a II with the XT's main board
const fxParam = (i) => ({
  min: 0, max: 127, dynamic: (d) => { const p = EFFECTS[d[76]]?.[1][i]; return p ? { hidden: false, label: p[0], options: undefined, format: undefined, help: '', ...p[1] } : { hidden: true }; },
});

// ------------------------------------------------------------------ the pages of a sound: [byte, label, type or spec, help]
const osc = (b, n) => [
  [b, 'Octave', 'oct'], [b + 1, 'Semitone', 'semi'], [b + 2, 'Detune', 's', '128ths of a semitone'], [b + n + 3, 'Bend range', 'bend', 'Harmonic: in steps of the harmonic scale; Global: the unit\'s setting'], [b + n + 4, 'Keytrack', 'oscTrack'],
  ...(n === 1 ? [[7, 'FM amount', 'u', 'Oscillator 2 modulates the pitch of oscillator 1']] : [[16, 'Sync', 'onoff', 'Oscillator 1 restarts oscillator 2'], [19, 'Link', 'onoff', 'On: oscillator 2 follows the modulations of oscillator 1']]),
];
const wav = (b, n) => [
  ...(n === 1 ? [[25, 'Wavetable', { options: Array.from({ length: 128 }, (_, t) => [t, tableLabel(t)]), help: 'One table for both waves; 097-128 are yours' }]] : []),
  [b, 'Startwave', { options: waveOpts }], [b + 1, 'Start phase', { min: 0, max: 127, format: phase, help: 'Free: another one for each note' }], [b + 2, 'Envelope amount', 's'], [b + 3, 'Envelope velocity', 's'], [b + 4, 'Keytrack', 'track'],
  [b + 5, 'Limit', 'onoff', 'On: modulation stops before triangle, square and sawtooth'], ...(n === 2 ? [[42, 'Link', 'onoff', 'On: wave 2 follows the modulations of wave 1']] : []),
];
const adsr = (b) => [[b, 'Attack', 'u'], [b + 1, 'Decay', 'u'], [b + 2, 'Sustain', 'u'], [b + 3, 'Release', 'u'], [b + 4, 'Trigger', 'trig']];
const lfo = (b, n) => {
  const rate = { min: 0, max: 127, dynamic: (d) => (d[b + 3] === 3 ? { format: (v) => BARS[v >> 2] } : { format: undefined }) };
  return [
    [b, 'Rate', rate], [b + 1, 'Shape', 'shape'], [b + 2, 'Delay', 'delay', 'Off: free running; Retrigger: starts with each note; 1-126: comes in later'],
    [b + 3, 'Sync', { options: [[0, 'Off'], [1, 'On'], [2, 'On (2)'], [3, 'Clock']], help: 'On: all voices together; Clock: MIDI clock' }], [b + 4, 'Symmetry', 's'], [b + 5, 'Humanize', { min: 0, max: 127, help: 'Random changes of the rate' }],
    ...(n === 2 ? [[172, 'Phase', { min: 0, max: 127, format: (v) => (v ? `${Math.round((v * 360) / 128)}°` : 'Free'), help: 'Free: on its own; else it runs with LFO 1, shifted by this' }]] : []),
  ];
};
const F1_EXTRA = { 6: ['Wave', { format: (v) => waveOpts[v >> 1][1] }, 'The wave of the table that shapes the sound'], 7: ['Band pass offset', TYPE.s, 'Semitones above the low pass'], 8: ['Osc 2 FM', TYPE.u, 'Oscillator 2 modulates the cutoff'], 9: ['S&H rate', TYPE.u, '127: no effect'], 12: ['Bandwidth', TYPE.u] };
const MODIFIER_PARAM = new Set([7, 8, 9, 11, 12, 13, 14]); // types with a parameter; the others up to 6 use source 2
const SHORT_STEPS = Array.from({ length: 16 }, (_, i) => ({
  key: `step${i + 1}`, offset: 102 + (i >> 2), section: 'arp', group: 'User pattern', label: String(i + 1), options: ONOFF, control: 'switch',
  get: (d) => (d[102 + (i >> 2)] >> (3 - (i & 3))) & 1, set: (d, v) => { const m = 8 >> (i & 3); d[102 + (i >> 2)] = v ? d[102 + (i >> 2)] | m : d[102 + (i >> 2)] & ~m; },
  dynamic: (d) => ({ hidden: i > d[101] }),
}));

export const GROUPS = [
  ['osc', 'Oscillator 1', osc(1, 1)], ['osc', 'Oscillator 2', osc(12, 2)],
  ['wave', 'Wave 1', wav(26, 1)], ['wave', 'Wave 2', wav(36, 2)],
  ['mix', 'Mixer', [[47, 'Wave 1', 'u'], [48, 'Wave 2', 'u'], [49, 'Ringmod', 'u'], [50, 'Noise', 'u'], [51, 'External', 'u', 'The analog input (XT)']]],
  ['mix', 'Quality', [[53, 'Aliasing', 'steps'], [54, 'Time quantize', 'steps'], [57, 'Accuracy', 'onoff', 'Off: the voices are slightly out of tune'], [55, 'Clipping', { options: named(['Saturate', 'Overflow']) }]]],
  ['filter', 'Filter 1', [[62, 'Cutoff', 'u'], [63, 'Resonance', 'u'], [64, 'Type', { options: named(FILTERS) }], [65, 'Keytrack', 'track'], [66, 'Envelope amount', 's'], [67, 'Envelope velocity', 's'],
    [70, 'Extra', { min: 0, max: 127, dynamic: (d) => { const x = F1_EXTRA[d[64]]; return x ? { hidden: false, label: x[0], options: undefined, format: undefined, ...x[1], help: x[2] || '' } : { hidden: true }; } }]]],
  ['filter', 'Filter 2', [[73, 'Cutoff', 'u'], [74, 'Type', { options: named(['6 dB low pass', '6 dB high pass']) }], [75, 'Keytrack', 'track']]],
  ['amp', 'Amplifier', [[77, 'Volume', 'u'], [79, 'Envelope velocity', 's'], [80, 'Keytrack', 'track'], [82, 'Chorus', 'onoff']]],
  ['amp', 'Panning', [[84, 'Panning', { min: 0, max: 127, format: pan }], [85, 'Keytrack', 'track']]],
  ['amp', 'Effect', [[76, 'Type', { options: Object.entries(EFFECTS).map(([v, e]) => [Number(v), e[0]]), help: 'In a multi: instruments 1-3 only' }], ...FX_BYTES.map((b, i) => [b, `Value ${i + 1}`, fxParam(i)])]],
  ['voice', 'Glide', [[87, 'Active', 'onoff'], [88, 'Type', { options: named(['Portamento', 'Glissando', 'Fingered portamento', 'Fingered glissando']), help: 'Fingered: only when notes are tied' }], [89, 'Mode', { options: named(['Exponential', 'Linear']) }], [90, 'Time', 'u']]],
  ['voice', 'Voices', [[108, 'Mode', { options: named(['Poly', 'Mono']) }], [109, 'Assign', { options: named(['Normal', 'Dual', 'Unison']), help: 'Dual: two voices a note; Unison: all voices' }], [110, 'Detune', 'u', 'Of dual and unison'], [112, 'De-pan', 'u', 'Spread of dual and unison']]],
  ['voice', 'Play access', [[58, 'Value 1', 'play'], [59, 'Value 2', 'play'], [60, 'Value 3', 'play'], [61, 'Value 4', 'play']]],
  ['arp', 'Arpeggiator', [[92, 'Active', { options: named(['Off', 'On', 'Hold']) }], [93, 'Tempo', tempoSpec], [94, 'Clock', clock], [95, 'Range', range], [96, 'Pattern', pattern], [97, 'Direction', DIRECTION], [98, 'Note order', ORDER],
    [99, 'Velocity', ARP_VEL], [100, 'Reset on pattern start', 'onoff'], [101, 'User pattern length', { options: Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]) }]]],
  ['env', 'Filter envelope', adsr(113)], ['env', 'Amplifier envelope', adsr(119)],
  ['env', 'Free envelope', [...[0, 1, 2].flatMap((i) => [[149 + 2 * i, `Time ${i + 1}`, 'u'], [150 + 2 * i, `Level ${i + 1}`, 's']]), [155, 'Release', 'u'], [156, 'Release level', 's'], [157, 'Trigger', 'trig']]],
  ['wenv', 'Wave envelope', [...Array.from({ length: 8 }, (_, i) => [[125 + 2 * i, `Time ${i + 1}`, 'u'], [126 + 2 * i, `Level ${i + 1}`, 'u']]).flat(), [141, 'Trigger', 'trig'],
    [142, 'Key on loop', 'onoff'], [143, 'Key on loop start', 'point'], [144, 'Key on loop end', 'point', 'Also the last stage before the key is released'], [145, 'Key off loop', 'onoff'], [146, 'Key off loop start', 'point'], [147, 'Key off loop end', 'point', 'Also the last stage']]],
  ['lfo', 'LFO 1', lfo(159, 1)], ['lfo', 'LFO 2', lfo(166, 2)],
  ...[1, 2, 3, 4].map((n, i) => ['modi', `Modifier ${n}`, [[176 + 4 * i, 'Source 1', 'src'], [177 + 4 * i, 'Source 2', { ...TYPE.src, dynamic: (d) => ({ hidden: d[178 + 4 * i] > 6 }) }], [178 + 4 * i, 'Type', { options: named(MODIFIERS) }],
    [179 + 4 * i, 'Parameter', { ...TYPE.u, dynamic: (d) => ({ hidden: !MODIFIER_PARAM.has(d[178 + 4 * i]) }) }]]]),
  ['modi', 'Control delay', [[174, 'Source', 'src'], [175, 'Delay time', 'u']]],
  ['matrix', 'Modulations', Array.from({ length: 16 }, (_, i) => [[192 + 3 * i, `${i + 1} Source`, 'src'], [193 + 3 * i, `${i + 1} Amount`, 's'], [194 + 3 * i, `${i + 1} Destination`, { options: named(DESTINATIONS) }]]).flat()],
];
export const SECTIONS = [['osc', 'Oscillators'], ['wave', 'Waves'], ['mix', 'Mixer'], ['filter', 'Filters'], ['amp', 'Amp, effect'], ['env', 'Envelopes'], ['wenv', 'Wave envelope'], ['lfo', 'LFOs'], ['modi', 'Modifiers'], ['matrix', 'Matrix'], ['arp', 'Arpeggiator'], ['voice', 'Voice, glide']]
  .map(([key, label]) => ({ key, label }));
export const LAYOUT = [...GROUPS.map((g) => g[1]), 'User pattern'].map((group) => (group === 'Modulations'
  ? { group, wide: true, rows: Array.from({ length: 16 }, (_, i) => ({ label: String(i + 1), keys: [192, 193, 194].map((b) => `s${b + 3 * i}`) })) }
  : { group, ...(/Wave envelope|User pattern/.test(group) ? { wide: true } : {}) }));

const spec = (t) => (typeof t === 'string' ? TYPE[t] : t);
const shown = new Set([...GROUPS.flatMap((g) => g[2].map((r) => r[0])), 102, 103, 104, 105, ...Array.from({ length: 16 }, (_, i) => 240 + i)]);
/** Bytes the document calls reserved: kept as they are. */
export const UNUSED = Array.from({ length: 256 }, (_, i) => i).filter((i) => !shown.has(i));
export const SOUND_PARAMS = [
  ...GROUPS.flatMap(([section, group, rows]) => rows.map(([offset, label, type, help]) => ({ key: `s${offset}`, offset, section, group, label, ...spec(type), ...(help ? { help } : {}) }))),
  ...SHORT_STEPS,
  ...Array.from({ length: 16 }, (_, i) => ({ key: `name${i + 1}`, offset: 240 + i, section: 'voice', group: 'Name', label: `Character ${i + 1}`, min: 32, max: 127, hidden: true })),
  ...UNUSED.map((offset) => ({ key: `s${offset}`, offset, section: 'voice', group: 'Not used', label: `Byte ${offset}`, min: 0, max: 127, readOnly: true, hidden: true, generator: false })),
];

// ------------------------------------------------------------------ multi
const cc = (offset, label, prefix, global = false) => ({ key: `${prefix}${offset}`, offset, label, min: 0, max: global ? 121 : 120, control: 'cc', ...(global ? { format: (v) => (v === 121 ? 'Global' : String(v)) } : {}) });
const CTRL = ['Control W', 'Control X', 'Control Y', 'Control Z'];
const inst = (i) => [
  [7, 'Status', { options: named(['Off', 'On', 'Keys', 'MIDI']) }, 'Keys, MIDI: for the XTk; the others play these as On'],
  [2, 'Channel', { options: [[0, 'Global'], [1, 'Omni'], ...Array.from({ length: 16 }, (_, c) => [c + 2, String(c + 1)])] }],
  [0, 'Sound', { get: (d) => (d[instAt(i)] << 7) | d[instAt(i) + 1], set: (d, v) => { d[instAt(i)] = v >> 7; d[instAt(i) + 1] = v & 127; }, ...programList({ object: 'sound', count: 256, label: slotName, slot: (v) => [v >> 7, v & 127] }), picks: true }],
  [3, 'Volume', 'u'], [8, 'Panning', { min: 0, max: 127, format: pan }], [9, 'Pan modulation', { options: named(['Off', 'Normal', 'Inverse']) }], [6, 'Output', { options: named(['Main', 'Sub']) }],
  [4, 'Transpose', { min: 16, max: 112, format: signed, unit: ' st' }], [5, 'Detune', 's', '64ths of a semitone'],
  [14, 'Key low', { min: 0, max: 127, format: keyName, control: 'list' }], [15, 'Key high', { min: 0, max: 127, format: keyName, control: 'list' }], [12, 'Velocity low', 'u'], [13, 'Velocity high', 'u'],
  [16, 'Active', { options: named(['Off', 'On', 'Hold', 'Sound arp']), help: 'Sound arp: the arpeggiator settings of the sound' }], [17, 'Clock', clock], [18, 'Range', range], [19, 'Pattern', pattern], [20, 'Direction', DIRECTION], [21, 'Note order', ORDER],
  [22, 'Velocity', ARP_VEL], [23, 'Reset on pattern start', 'onoff'], [24, 'Notes out', { options: [[0, 'Off'], ...Array.from({ length: 16 }, (_, c) => [c + 1, `Channel ${c + 1}`]), [17, 'Instrument\'s channel'], [18, 'Global']] }],
  [26, 'MIDI send', 'onoff', 'XTk: its keyboard sends on this instrument\'s channel'],
];
const INST_UNUSED = [10, 11, 25, 27];
const instGroup = (o) => (o >= 16 && o <= 24 ? 'Arpeggiator' : o === 4 || o === 5 ? 'Tune' : o >= 12 && o <= 15 ? 'Range' : 'Instrument');
const M_UNUSED = [7, 8, 9, 10, 11, 12, 13, 14, 15];
export const MULTI_PARAMS = [
  { key: 'm0', offset: 0, section: 'common', group: 'Multi', label: 'Volume', ...TYPE.u },
  { key: 'm5', offset: 5, section: 'common', group: 'Multi', label: 'Arpeggiator tempo', ...tempoSpec },
  { key: 'm6', offset: 6, section: 'common', group: 'Multi', label: 'MIDI send', options: named(['Global', 'Specific']), help: 'XTk: the keyboard sends on one channel, or on those of the instruments' },
  ...CTRL.map((l, i) => ({ ...cc(1 + i, l, 'm', true), section: 'common', group: 'Controllers' })),
  ...M_UNUSED.map((offset) => ({ key: `m${offset}`, offset, section: 'common', group: 'Not used', label: `Byte ${offset}`, min: 0, max: 127, readOnly: true, hidden: true })),
  ...Array.from({ length: 16 }, (_, i) => ({ key: `name${i + 1}`, offset: 16 + i, section: 'common', group: 'Name', label: `Character ${i + 1}`, min: 32, max: 127, hidden: true })),
  ...Array.from({ length: INSTRUMENTS }, (_, i) => [
    ...inst(i).map(([o, label, type, help]) => ({ key: `i${i}_${o}`, offset: instAt(i) + o, section: `inst${i}`, group: instGroup(o), label, ...spec(type), ...(help ? { help } : {}) })),
    ...INST_UNUSED.map((o) => ({ key: `i${i}_${o}`, offset: instAt(i) + o, section: `inst${i}`, group: 'Not used', label: `Byte ${o}`, min: 0, max: 127, readOnly: true, hidden: true })),
  ]).flat(),
];

// ------------------------------------------------------------------ settings
const CURVES = ['Exponential 2', 'Exponential 1', 'Linear', 'Logarithmic 1', 'Logarithmic 2'];
const FIXED = ['Fixed 32', 'Fixed 64', 'Fixed 100', 'Fixed 127'];
const CH16 = Array.from({ length: 16 }, (_, i) => [i + 1, String(i + 1)]);
export const GLOBAL_PARAMS = [
  { offset: 12, group: 'Sound', label: 'Main volume', ...TYPE.u },
  { offset: 16, group: 'Sound', label: 'Master tuning', min: 54, max: 74, format: (v) => `${v + 376} Hz` },
  { offset: 15, group: 'Sound', label: 'Transpose', min: 52, max: 76, format: signed, unit: ' st' },
  { offset: 28, group: 'Sound', label: 'Input gain', options: named(['1', '2', '3', '4']), help: 'The analog input (XT)' },
  { offset: 4, group: 'MIDI', label: 'Channel', options: [[1, 'Omni'], ...CH16.map(([v, l]) => [v + 1, l])] },
  { offset: 5, group: 'MIDI', label: 'Program change', options: named(['Sound', 'Multi', 'Combined']), help: 'Combined: instruments on their channels, the multi on the channel above' },
  { offset: 7, group: 'MIDI', label: 'Bend range', min: 0, max: 121, format: (v) => (v === 121 ? 'Harmonic' : `${v} st`) },
  { offset: 6, group: 'MIDI', label: 'Device ID', min: 0, max: 126, input: 'number', help: 'If you chose a device ID on the Connect page, change it there too' },
  { offset: 26, group: 'MIDI', label: 'Parameter send', options: named(['Off', 'Controllers', 'SysEx', 'Controllers + SysEx']), help: 'SysEx: this editor follows the panel' },
  { offset: 27, group: 'MIDI', label: 'Parameter receive', options: ONOFF, help: 'Off: changes made here are not taken' },
  { offset: 25, group: 'MIDI', label: 'Clock send', options: ONOFF },
  { offset: 24, group: 'MIDI', label: 'Arpeggiator notes out', options: [[0, 'Off'], ...CH16] },
  ...CTRL.map((label, i) => ({ ...cc(8 + i, label, 'g'), group: 'Controllers' })),
  { offset: 2, group: 'At power on', label: 'Mode', options: named(['Sound, bank A', 'Sound, bank B', 'Multi']) },
  { offset: 3, group: 'At power on', label: 'Sound', ...programList({ object: 'sound', count: 128, label: (v) => num(3)(v + 1), bankOf: (d) => d[2] & 1 }) },
  { offset: 23, group: 'At power on', label: 'Multi', ...programList({ object: 'multi', count: 128, label: (v) => num(3)(v + 1) }) },
  { offset: 17, group: 'Display', label: 'Page name time', ...TYPE.u }, { offset: 18, group: 'Display', label: 'Contrast', ...TYPE.u },
  { offset: 29, group: 'Keyboard (XTk)', label: 'Send channel', options: [[0, 'Off'], ...CH16] },
  { offset: 19, group: 'Keyboard (XTk)', label: 'Velocity curve', options: named([...CURVES, ...FIXED], 1) },
  { offset: 20, group: 'Keyboard (XTk)', label: 'Release velocity curve', options: named(['Off', ...CURVES, ...FIXED]) },
  { offset: 21, group: 'Keyboard (XTk)', label: 'Pressure curve', options: named(CURVES, 1) },
  { offset: 31, group: 'Keyboard (XTk)', label: 'Sustain pedal', options: named(['Closing', 'Opening']) },
  ...[0, 1, 13, 14, 22, 30].map((offset) => ({ offset, group: 'Not used', label: `Byte ${offset}`, min: 0, max: 127, readOnly: true, hidden: true })),
].map((p) => ({ key: `g${p.offset}`, ...p }));

// ------------------------------------------------------------------ a user wavetable's 61 wave numbers, 16 bits each (FFFF: none)
export const getPosition = (d, i) => { const v = (d[2 * i] << 8) | d[2 * i + 1]; return isWave(v) ? v : NO_WAVE; };
export const setPosition = (d, i, n) => { const v = isWave(n) ? n : 0xffff; d[2 * i] = v >> 8; d[2 * i + 1] = v & 255; };
export const positionList = (d) => Array.from({ length: POSITIONS }, (_, i) => getPosition(d, i));
export const positionData = (list) => { const d = new Uint8Array(2 * POSITIONS); for (let i = 0; i < POSITIONS; i++) setPosition(d, i, list[i] ?? NO_WAVE); return d; };
export const POSITION_PARAMS = Array.from({ length: POSITIONS }, (_, i) => ({
  key: `p${i}`, offset: 2 * i, size: 2, group: 'Waves', label: `Position ${num(2)(i)}`, input: 'number', min: i ? NO_WAVE : 0, max: USER_WAVE + 249,
  get: (d) => getPosition(d, i), set: (d, v) => setPosition(d, i, v >= ROM_WAVES && v < USER_WAVE ? NO_WAVE : v),
}));
