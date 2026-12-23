// Waldorf Pulse 2, OS 1.20: the 128 bytes of a sound and the 32 settings, with the OS's own ranges, texts, controllers
// and defaults (tables at 0FEC0, 102C4, 103C0, 0F220). See docs/devices/waldorf-pulse2.md.

import { named } from '../../core/model/memmap.js';

export const SIZE = 128;
export const NAME_AT = 113;
export const STEPS_AT = 90;

const plus = (v) => (v > 0 ? `+${v}` : String(v));
const signed = (v) => plus(v - 64);
const num2 = (v) => String(v).padStart(2, '0');
const S = {
  u: { min: 0, max: 127 },
  s: { min: 0, max: 127, format: signed },
  off: { min: 0, max: 127, format: (v) => (v ? String(v) : 'Off') },
  semi: { min: 16, max: 112, format: signed, unit: ' st' },
  bend: { min: 0, max: 36, format: (v) => `${v} st` },
  pan: { min: 0, max: 127, format: (v) => (v === 64 ? 'Center' : v < 64 ? `L${64 - v}` : `R${v - 64}`) },
  onoff: { options: named(['Off', 'On']) },
};
/** The modulation sources and targets, in the unit's words. */
export const SOURCES = ['Off', 'LFO 1', 'LFO 1 x mod wheel', 'LFO 1 x aftertouch', 'LFO 2', 'LFO 2 x env A', 'Env F', 'Env A', 'Velocity', 'Keytrack', 'Pitch follow',
  'Pitchbend', 'Mod wheel', 'Aftertouch', 'Breath control', 'Control X', 'Release velocity', 'M-Accu', 'M-Product', 'M-Delay', 'M-Smooth', 'M-Min', 'M-Max', 'Highest key', 'Lowest key'];
export const TARGETS = ['Pitch', 'Osc 1 pitch', 'Osc 2 pitch', 'Osc 3 pitch', 'Pulse width 1', 'Pulse width 2', 'Osc 1 level', 'Osc 2 level', 'Osc 3 level', 'Noise level',
  'Cutoff', 'Resonance', 'Volume', 'Panning', 'LFO 1 speed', 'Mod 1 amount', 'Drive', 'Glide rate', 'Env F rates', 'Env A rates', 'Unison detune', 'Para fade 1', 'Para fade 2',
  'Arp swing', 'CV out', 'M-Accu', 'M-Product', 'M-Delay', 'M-Smooth', 'M-Min', 'M-Max', 'Filter env amount'];
const list = (names) => names.map((n, i) => [i, `${num2(i)} ${n}`]);
S.source = { options: list(SOURCES) };
S.target = { options: list(TARGETS) };
export const CLASSES = ['None', 'Arp', 'Atmo', 'Bass', 'Drum', 'FX', 'Keys', 'Lead', 'Mono', 'Pad', 'Perc', 'Poly', 'Seq', 'Dub', 'Lush', 'Strings', 'Pluck', 'Wind', 'Noise', 'Ext FX', 'Init'];

// Note values: [the part of a bar, MIDI clocks a step takes x 4 (OS 1058E)], longest first
export const CLOCK_TICKS = [384, 288, 256, 192, 144, 128, 96, 72, 64, 48, 36, 32, 24, 18, 16, 12, 9, 8, 6, 4];
const CLOCKS = ['1/1', '1/2 dotted (3/4)', '1/1 triplet (2/3)', '1/2', '1/4 dotted (3/8)', '1/2 triplet (1/3)', '1/4', '1/8 dotted (3/16)', '1/4 triplet (1/6)', '1/8', '1/16 dotted (3/32)',
  '1/8 triplet (1/12)', '1/16', '1/32 dotted (3/64)', '1/16 triplet (1/24)', '1/32', '1/64 dotted (3/128)', '1/32 triplet (1/48)', '1/64', '1/64 triplet (1/96)'];
/** The speeds of a synced LFO 1: every fourth value the next one. */
export const LFO_CLOCKS = ['32 bars', '24 bars', '16 bars', '12 bars', '8 bars', '6 bars', '5 bars', '4 bars', '3 bars', '2 bars', '1/1 dotted (3/2)', '2/1 triplet (4/3)', ...CLOCKS];
const syncedSpeed = { format: (v) => LFO_CLOCKS[v >> 2], help: 'Synced to the clock' };

const ENVF = 'Envelope F (filter)';
const ENVA = 'Envelope A (volume)';
const ARP = 'Arpeggiator';
export const STEPS = 'Arpeggiator steps';
const [O1, O2, O3, MIX, VCF, AMP, GLIDE, MOD, UNI] = ['Oscillator 1', 'Oscillator 2', 'Oscillator 3', 'Mixer', 'Filter', 'Drive and volume', 'Glide and bend', 'Modulation', 'Unison and paraphony'];
export const G = { O1, O2, O3, MIX, VCF, AMP, GLIDE, MOD, UNI, ENVF, ENVA, ARP, STEPS };
const LOOP = { options: named(['Off', 'A-D', 'D-D']) };
const TRIGGER = { options: named(['Single 1', 'Single 2', 'Retrigger 1', 'Retrigger 2', 'Retrigger 3']), help: 'Single: only the first of tied notes. Retrigger 1 and 2: every note, 3: not when a released key gives back an older one. Single 2 and Retrigger 2 start from zero' };
const FINE = '1/128 semitone a step';
const FADE = 'With the PARA shapes';

// [byte, controller (null: none), group, label, spec, help]
const ROWS = [
  [127, null, 'Sound', 'Category', { options: [...named(CLASSES), [21, '21']] }],
  [0, 34, O1, 'Shape', { options: named(['PWM', 'Sawtooth', 'Triangle', 'APW', 'Unison-M', 'Unison-P', 'Uni APW-M', 'Uni APW-P', 'Para-8', 'Para-4']) }],
  [1, 35, O1, 'Pulse width', 'u'], [2, 70, O1, 'Semitone', 'semi'], [3, 71, O1, 'Detune', 's', FINE], [4, 73, O1, 'Keytrack', 'onoff'],
  [6, 38, O2, 'Shape', { options: named(['PWM', 'Sawtooth', 'Triangle', 'x3 PWM', 'x1 PWM']) }],
  [7, 39, O2, 'Pulse width', 'u'], [8, 36, O2, 'Semitone', 'semi'], [9, 37, O2, 'Detune', 's', FINE], [10, 40, O2, 'Keytrack', 'onoff'],
  [16, 41, O2, 'Sync', 'onoff', 'Oscillator 2 synced to oscillator 3'],
  [12, 44, O3, 'Shape', { options: named(['Square', 'Sawtooth', 'Triangle', 'External', 'Feedback']) }, 'External: the audio input. Feedback: the output back into the mixer'],
  [14, 42, O3, 'Semitone', 'semi'], [15, 43, O3, 'Detune', 's', FINE],
  [78, 102, UNI, 'Unison detune', 'u'], [79, 103, UNI, 'Osc 1 env A fade', 'u', FADE], [80, 104, UNI, 'Osc 2 env A fade', 'u', FADE],
  [5, 45, MIX, 'Osc 1', 'u'], [11, 46, MIX, 'Osc 2', 'u'], [17, 47, MIX, 'Osc 3', 'u'], [51, 48, MIX, 'Noise', 'u'],
  [13, 72, MIX, 'Osc 3 routing', { options: named(['Mix', 'Level 2', 'Filter', 'Drive']) }, 'What the level of oscillator 3 controls'],
  [42, 50, VCF, 'Cutoff', 'u'], [43, 56, VCF, 'Resonance', 'u'], [45, 49, VCF, 'Type', { options: named(['Low pass 24', 'Low pass 12', 'Band pass 12', 'High pass 12']) }],
  [44, 52, VCF, 'Envelope F', 's'], [46, 51, VCF, 'Keytrack', 's'], [47, 53, VCF, 'Velocity', 's'],
  [48, 76, AMP, 'Drive', 'u'], [49, 77, AMP, 'Drive curve', { options: named(['None', 'Tube', 'Fuzz', 'FX']) }],
  [52, 57, AMP, 'Volume', 'u'], [53, 58, AMP, 'Velocity', 's'], [50, 59, AMP, 'Panning', 'pan'],
  [24, 14, ENVF, 'Attack', 'u'], [25, 15, ENVF, 'Decay', 'u'], [26, 16, ENVF, 'Sustain', 'u'], [27, 17, ENVF, 'Release', 'u'],
  [28, 74, ENVF, 'Loop', LOOP, 'Shown as OFF, A-D, D-D. A-D: attack and decay repeat'], [29, 29, ENVF, 'Trigger', TRIGGER],
  [30, 18, ENVA, 'Attack', 'u'], [31, 19, ENVA, 'Decay', 'u'], [32, 20, ENVA, 'Sustain', 'u'], [33, 21, ENVA, 'Release', 'u'],
  [34, 75, ENVA, 'Loop', LOOP, 'Shown as OFF, A-D, D-D. A-D: attack and decay repeat'], [35, 31, ENVA, 'Trigger', TRIGGER],
  [18, 24, 'LFO 1', 'Speed', { ...S.u, dynamic: (d) => (d?.[19] > 4 ? syncedSpeed : {}) }],
  [19, 25, 'LFO 1', 'Shape', { options: named(['Sine', 'Triangle', 'Sawtooth', 'Square', 'Sample & hold', 'Sine, synced', 'Triangle, synced', 'Sawtooth, synced', 'Square, synced', 'Sample & hold, synced']) }],
  [20, 26, 'LFO 2', 'Speed', 'u'], [21, 27, 'LFO 2', 'Delay', 'off'],
  [22, 5, GLIDE, 'Glide rate', 'off'],
  [23, 62, GLIDE, 'Glide', { options: named(['Off', 'Normal', 'Fingered', 'Fingered, key down', 'Fingered, key up']) }, 'Shown as OFF, NORM, FNGR, FNON, FOFF. Fingered: only between tied notes; key down: only to a new key, key up: only back to a held one'],
  [85, 105, GLIDE, 'Bend up', 'bend'], [86, 106, GLIDE, 'Bend down', 'bend'],
  ...Array.from({ length: 8 }, (_, n) => { const cc = n < 4 ? 108 + 3 * n : 90 + 3 * (n - 4); const at = 54 + 3 * n;
    return [[at, cc, MOD, 'Source', 'source'], [at + 1, cc + 1, MOD, 'Amount', 's'], [at + 2, cc + 2, MOD, 'Target', 'target']]; }).flat(),
  [36, 79, ARP, 'Arpeggiator', { options: named(['Off', 'On', 'Hold']) }, 'Hold: goes on after the keys are released'],
  [41, 83, ARP, 'Mode', { options: named(['Up', 'Down', 'Alternate', 'Random', 'As played up', 'As played down', 'As played alternate']) }],
  [37, 80, ARP, 'Range', { options: Array.from({ length: 10 }, (_, i) => [i, `${i + 1} oct`]) }],
  [39, 82, ARP, 'Clock', { options: named(CLOCKS) }, 'The length of a step'],
  [38, 81, ARP, 'Tempo', { min: 0, max: 127, format: (v) => `${46 + 2 * v} BPM` }, 'Used with the unit\'s own clock (Settings, Clock)'],
  [87, 84, ARP, 'Step duration', { options: named(['12%', '19%', '25%', '38%', '50%', '75%', '100%', '150%', '200%', '300%', '400%', '600%', '800%', '1200%', '1600%']) }, 'Stretches the length of every step'],
  [88, 85, ARP, 'Swing', { min: 14, max: 114, format: (v) => `${v - 14}%` }, 'The part of each pair of steps the first one takes. 50%: straight'],
  [89, 86, ARP, 'Delay', { min: 14, max: 114, format: (v) => `${plus(v - 64)}%` }],
  [106, 87, ARP, 'Pattern length', { options: Array.from({ length: 16 }, (_, i) => [i, `${i + 1} step${i ? 's' : ''}`]) }],
  [107, 88, ARP, 'Accent control', 'source', 'A modulation source that raises the velocity of the steps'],
];
export const EVENTS = ['Off', 'Soft', 'Norm', 'Hard', 'Even', 'Odd', 'Oct+', '1st', 'Reset'];
export const LENGTHS = ['25%', '50%', '75%', '100%'];
// bytes OS 1.20 keeps and never uses
const UNUSED = { 40: 'Arp pattern', 81: 'Byte 81', 82: 'Byte 82', 83: 'Byte 83', 84: 'Byte 84', 108: 'FX config', 109: 'FX stereo', 110: 'Byte 110', 111: 'Row', 112: 'Byte 112' };

const make = ([offset, cc, group, label, type, help]) => ({ key: `p${offset}`, offset, cc, group, label, ...(typeof type === 'string' ? S[type] : type), ...(help ? { help } : {}) });
export const PARAMS = [
  ...ROWS.map(make),
  ...Array.from({ length: 16 }, (_, i) => {
    const s = { offset: STEPS_AT + i, cc: null, group: STEPS };
    return [
      { key: `event${i + 1}`, label: `Step ${i + 1}`, shift: 0, bits: 4, options: named(EVENTS), ...s },
      { key: `length${i + 1}`, label: `Step ${i + 1} length`, shift: 4, bits: 2, options: named(LENGTHS), ...s },
      { key: `glide${i + 1}`, label: `Step ${i + 1} glide`, shift: 6, bits: 1, options: named(['Off', 'On']), ...s },
    ];
  }).flat(),
  ...Object.entries(UNUSED).map(([o, label]) => ({ key: `p${o}`, offset: Number(o), cc: null, group: 'Unused', label, min: 0, max: 127, readOnly: true, hidden: true })),
].map((p) => ({ ...p, section: p.group === MOD ? 'mod' : p.group === ARP || p.group === STEPS ? 'arp' : 'sound' }));

/** The OS's own start sound (103C0). */
export const initSound = () => Uint8Array.of(0, 127, 64, 64, 1, 40, 0, 127, 64, 64, 1, 0, 0, 0, 64, 64, 0, 0, 64, 0, 64, 0, 10, 0, 0, 42, 42, 42, 0, 2, 0, 42, 127, 42, 0, 2, 0, 1, 37, 9, 0, 0, 127, 0, 64, 0, 64, 64,
  0, 0, 64, 0, 100, 64, 2, 70, 0, 0, 64, 10, 0, 64, 0, 0, 64, 0, 0, 64, 0, 0, 64, 0, 0, 64, 0, 0, 64, 0, 10, 10, 10, 0, 0, 0, 0, 3, 3, 6, 64, 64, ...Array(16).fill(50), 15, 13, 0, 0, 0, 0, 1,
  73, 78, 73, 84, 32, 32, 32, 32, 32, 32, 32, 32, 32, 32, 0);
const INIT = initSound();
const MAX = { 21: 127, 108: 15, 109: 1, 111: 9, 40: 14 };
// lowest and highest value of every byte, as the OS checks a dump
export const RANGES = Array.from({ length: SIZE }, (_, i) => {
  if (i >= STEPS_AT && i < STEPS_AT + 16) return [0, 127];
  if (i >= NAME_AT && i < NAME_AT + 14) return [32, 127];
  const p = PARAMS.find((x) => x.offset === i);
  return [p.min ?? 0, MAX[i] ?? p.max ?? p.options.at(-1)[0]];
});
/** A sound as the unit takes it: a byte out of range becomes the one of the start sound; byte 112 at 0 (a sound of an older OS) the steps too. */
export function clean(d) {
  const o = Uint8Array.from(RANGES, ([lo, hi], i) => (d[i] >= lo && d[i] <= hi ? d[i] : INIT[i]));
  if (!o[112]) { o[112] = 1; o.set(INIT.subarray(STEPS_AT, STEPS_AT + 18), STEPS_AT); }
  return o;
}

// ------------------------------------------------------------------ settings
const sw = { options: named(['Off', 'On']), control: 'switch' };
const stack = { min: 0, max: 127, control: 'list', format: (v) => String(v + 1) };
const [MIDI, SEND, TUNE, CV] = ['MIDI', 'Sending', 'Sound', 'CV and Gate'];
export const SETTINGS = [
  [3, 'channel', MIDI, 'Channel', { control: 'list', options: [[0, 'Omni'], ...Array.from({ length: 16 }, (_, i) => [i + 1, String(i + 1)])] }, 'Omni: takes every channel, sends on 1'],
  [4, 'deviceId', MIDI, 'Device ID', { min: 0, max: 126, input: 'number' }, 'Tells several units apart. The ID on the Connect page: 127 reaches every unit'],
  [6, 'clock', MIDI, 'Clock', { options: named(['Auto', 'Internal', 'External']) }, 'Auto: follows a MIDI clock when there is one'],
  [5, 'controlX', MIDI, 'Control X', { min: 1, max: 119, control: 'cc' }, 'The controller behind the modulation source Control X'],
  [14, 'legacy', MIDI, 'P1 Legacy', sw, 'On: takes the controllers of the first Pulse. CC 32 is then the semitone of oscillator 1, so the unit changes programs only within its bank'],
  [11, 'thru', MIDI, 'MIDI Thru', sw],
  [10, 'txParameter', SEND, 'Send parameter changes', { options: named(['Off', 'Controllers', 'SysEx', 'Controllers and SysEx']) }, 'Controllers and SysEx: the editor follows every knob. SysEx alone sends no program changes'],
  [8, 'txClock', SEND, 'Send arpeggiator clock', sw],
  [9, 'txNotes', SEND, 'Send arpeggiator notes', sw],
  [0, 'tune', TUNE, 'Master tune', { min: 44, max: 84, format: (v) => `${v + 376} Hz` }],
  [1, 'transpose', TUNE, 'Transpose', { min: 40, max: 88, format: (v) => `${plus(v - 64)} st` }],
  [2, 'inputGain', TUNE, 'Input gain', { options: named(['-13 dB', '-6 dB', '-3 dB', '0 dB', '+3 dB', '+7 dB', '+13 dB', '+20 dB']) }],
  [31, 'panning', TUNE, 'Panning', { ...S.pan }, 'Center again after power-on'],
  [30, 'volume', TUNE, 'Volume', { min: 0, max: 127, readOnly: true }, 'The Volume knob of the unit'],
  [12, 'contrast', TUNE, 'Display contrast', { min: 30, max: 127 }],
  [20, 'polyId', 'Stack', 'This unit', stack], [21, 'polyOf', 'Stack', 'Units in the stack', stack, 'Several units share the notes of one channel. With more than one the unit passes MIDI on, as with MIDI Thru'],
  [15, 'cvMode', CV, 'CV mode', { options: named(['V/Oct', 'V/Hz']) }],
  [16, 'cvAmp', CV, 'CV follows', { options: named(['Pitch', 'CV out target, unipolar', 'CV out target, bipolar']) }, 'The target CV out is in the modulation list of a sound'],
  [17, 'cvTune', CV, 'CV tune', S.s], [18, 'cvAdjust', CV, 'CV adjust', S.s],
  [19, 'gate', CV, 'Gate', { options: named(['High', 'Low']) }],
  [7, 'local', 'Unused', 'Local', { min: 0, max: 1, readOnly: true, hidden: true }],
  [13, 'velocityCurve', 'Unused', 'Velocity curve', { min: 0, max: 7, readOnly: true, hidden: true }],
  ...[22, 23, 24, 25, 26, 27, 28, 29].map((o) => [o, `byte${o}`, 'Unused', `Byte ${o}`, { min: 0, max: 127, readOnly: true, hidden: true }]),
].map(([offset, key, group, label, spec, help]) => ({ key, offset, group, label, ...spec, ...(help ? { help } : {}) }));
/** The settings of a new unit (10440). */
export const initSettings = () => Uint8Array.of(64, 64, 3, 0, 0, 4, 0, 0, 0, 0, 0, 0, 56, 0, 0, 0, 0, 64, 64, ...Array(11).fill(0), 64, 64);
