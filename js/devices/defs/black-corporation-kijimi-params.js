// Black Corporation Kijimi, OS 2.0.0: a program's 256 bytes, the controllers of its knobs and buttons, and its controls laid out as the panel.
// Names and values are the unit's own (its display and menus); docs/devices/black-corporation-kijimi.md.
//
// Bytes 0-47 knobs, 48-59 buttons, 60-97 settings, 98-117 the destination buttons, 120-128 and 229-235 more settings, 129-228 the LFOs one by one
// (Individual mode), 253-255 the OS that saved it.

import { PROGRAM, cc, cut, list, signed } from './black-corporation-kx.js';

// ------------------------------------------------------------------ what the OS does with a program
const STAMP = 252; // [2, OS major, minor, patch]
const at = (d, i) => d[STAMP + i];
/** Saved by an OS before 1.4.8: the unit converts its knobs when it loads it. */
export const isOld = (d) => { const v = at(d, 1) * 10000 + at(d, 2) * 100 + at(d, 3); return v < 10408; };
const CENTRED = new Set([3, 4, 5, 6, 7, 8, 9, 10, 12, 13, 15, 16, 23, 26, 29, 31, 32, 33, 35, 36, 37]);
const step = (v, places) => places.filter((x) => v >= x).length;
/** The conversion, as the unit was seen to do it: in a factory bank only the knobs with a middle move a little, in a user bank the others count twice. */
const factoryKnob = (v) => (v <= 60 ? v + step(v, [16, 34, 52]) : v <= 65 ? 63 : v - 2 + step(v, [82, 108]));
const userKnob = (v) => (v <= 60 ? v + step(v, [22, 47]) : v <= 66 ? 63 : v === 67 ? 48 : v === 68 ? 22 : 127); // (67 and 68: so the unit does it)
/** A program as this unit plays it, in the form of its own OS. where: 'factory' or 'user', the bank it was in. */
export function modern(data, where) {
  const d = Uint8Array.from(data, (x) => x & 0x7f);
  if (isOld(d)) for (let i = 0; i < 47; i++) d[i] = CENTRED.has(i) ? (where === 'factory' ? factoryKnob(d[i]) : userKnob(d[i])) : where === 'factory' ? d[i] : Math.min(127, 2 * d[i]);
  return stamped(d);
}
/** The bytes as they are stored. OS 2.0.0 forgets the LFOs of the Individual mode when it loads a program of its own, and keeps them in one of OS 1.4.18: such a program says 1.4.18. */
export function stamped(data) {
  const d = Uint8Array.from(data, (x) => x & 0x7f);
  d.set(d[124] === 1 || d[229] === 1 ? [2, 1, 4, 18] : [0x7f, 2, 0, 0], STAMP);
  return d;
}

// ------------------------------------------------------------------ values
const unipolar = (v) => Math.trunc((8 * v * 1000) / 1023) / 10;
const centre = (v) => { const n = 8 * v - 511; return Math.abs(n) < 16 ? 0 : n / 511; };
const percent = (v) => `${unipolar(v).toFixed(1)}%`;
const bipolar = (v) => `${v > 65 ? '+' : ''}${cut(100 * centre(v), 1)}%`;
const SEMIS = [3, 5, 8, 10, 13, 15, 18, 21, 23, 26, 28, 31, 33, 36, 39, 41, 44, 46, 49, 52, 54, 57, 59, 62, 67, 70, 72, 75, 77, 80, 82, 85, 88, 90, 93, 95, 98, 100, 103, 106, 108, 111, 113, 116, 118, 121, 124, 126];
export const semitones = (v) => step(v, SEMIS) - 24;
export const detune = (v) => { const n = 8 * v - 511; return Math.abs(n) < 50 ? 0 : n / 511; }; // a wider middle than the other knobs
export const seconds = (v, mult = 1) => mult * (0.002002838 + 0.010007328 * (Math.exp(0.0540729915 * v) - 1));
export const lfoSeconds = (v, max = 20) => 0.04 + (max - 0.04) * 0.0322488417 * (Math.exp(0.0271312512 * v) - 1);
/** min in 1/100 Hz, max in Hz. */
export const hertz = (v, min = 10, max = 100) => min / 100 + max * (9.99926e-5 * (10 ** (0.031249536 * v) - 1) + 2e-7);
const MULT = 57;
const within = (x, lo, hi, normal) => (x >= lo && x <= hi ? x : normal);
const TEXT = {
  time: { of: (d) => (v) => `${cut(seconds(v, within(d[MULT], 1, 4, 1)), 3)} s` },
  rate: (n) => ({ of: (d) => (v) => `${cut(hertz(v, within(d[n === 1 ? 88 : 234], 1, 10, 10), within(d[n === 1 ? 87 : 233], 1, 100, 100)), 2)} Hz` }),
  lfoTime: (n) => ({ of: (d) => (v) => `${cut(lfoSeconds(v, within(d[124 + n], 1, 20, 20)), 2)} s` }),
};
const semis = (v) => signed(semitones(v), 0, ' st');

// ------------------------------------------------------------------ knobs: [place, key, label, card, help, value text]
export const KNOB_CC = [5, 8, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 16, 17, 52, 53, 18, 55, 56, 57, 58, 59, 60, 61, 62, 63, 65, 66, 67, 68, 69, 70, 71, 72, 73, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87];
export const VOLUME = 47;
const PLACE = new Map(KNOB_CC.map((n, i) => [n, i]));
const knob = (place, key, label, group, section, help, format = percent) => ({
  key, label, group, section, place, offset: place, size: 1, min: 0, max: 127, control: 'knob', ...(help ? { help } : {}),
  ...(format.of ? { dynamic: (d) => ({ format: format.of(d) }) } : { format }),
});
/** A button: [value, controller value, label]; the controller values lie in the unit's ranges, so that the nearest one is the unit's own choice. */
const button = (place, number, key, label, group, section, choices, help, more = {}) => ({
  key, label, group, section, place, offset: place, size: 1, cc: number, sends: new Map(choices.map(([v, c]) => [v, c])), options: choices.map(([v, , text]) => [v, text]), ...(help ? { help } : {}),
  ...(choices.length === 2 && choices[0][2] === 'Off' && choices[1][2] === 'On' ? { control: 'switch' } : {}), ...more,
});
const OFF_ON = [[0, 0, 'Off'], [1, 127, 'On']];
const four = (names) => names.map((n, i) => [i, 15 + 32 * i, n]);
const DEST = (both) => [[1, 15, 'Off'], [2, 47, 'Positive'], [0, 79, 'Negative'], [3, 111, both]];
const WAVES = ['Sine', 'Triangle', 'Saw (up)', 'Ramp (down)', 'Square', 'Random'];
const WAVE_SEND = WAVES.map((n, i) => [i, [115, 94, 73, 52, 31, 10][i], n]);
const TARGETS = ['VCO1', 'VCO2', 'Waveform 1', 'Waveform 2', 'Sub oscillator', 'Filter frequency', 'Resonance', 'VCA'];
const LFO_CC = { 1: [88, 89, 90, 91, 92, 93, 94, 95], 2: [102, 103, 104, 105, 106, 14, 108, 109] };

function lfo(n) {
  const k = (x) => `lfo${n}.${x}`, g = `LFO${n}`, base = n === 1 ? 17 : 20;
  return [
    button(47 + n, n === 1 ? 114 : 116, k('wave'), 'Waveform', g, 'mod', WAVE_SEND, ''),
    knob(base, k('rate'), 'Rate', g, 'mod', 'The range is set with Slowest and Fastest on the Settings page', TEXT.rate(n)),
    knob(n - 1, k('amount'), 'Amount', g, 'mod', 'How much it moves the destinations that are on'),
    knob(base + 1, k('attack'), 'Attack', g, 'mod', 'LFO envelope: works while the envelope button has this LFO on', TEXT.lfoTime(n)), knob(base + 2, k('decay'), 'Decay', g, 'mod', 'LFO envelope: works while the envelope button has this LFO on', TEXT.lfoTime(n)),
    ...TARGETS.map((t, i) => button((n === 1 ? 98 : 106) + i, LFO_CC[n][i], k(`to${i}`), `To ${t}`, g, 'mod', DEST('Bipolar'), '')),
  ];
}
const panel = [
  ...lfo(1), ...lfo(2),
  button(50, 115, 'lfoEnv', 'Envelope on', 'LFO envelope', 'mod', four(['Off', 'LFO1', 'LFO2', 'LFO1 and LFO2']), 'What it moves is set on the Settings page: amplitude, rate or both'),
  knob(2, 'adsr2.amount', 'Amount', 'ADSR2 modulation', 'mod', 'How much ADSR2 moves the destinations that are on'),
  ...TARGETS.slice(0, 4).map((t, i) => button(114 + i, [110, 15, 112, 113][i], `adsr2.to${i}`, `To ${t}`, 'ADSR2 modulation', 'mod', DEST('Positive, twice'), '')),
  ...[[3, 'lfo1', 'LFO1 rate'], [5, 'lfo2', 'LFO2 rate'], [7, 'wave', 'Waveform'], [9, 'sub', 'Sub oscillator'], [12, 'bend', 'Pitch'], [15, 'vca', 'VCA']].flatMap(([p, key, label]) => [knob(p, `vel.${key}`, `Velocity to ${label}`, 'Velocity and aftertouch', 'mod', key === 'bend' ? 'Four semitones at most' : '', bipolar), knob(p + 1, `at.${key}`, `Aftertouch to ${label}`, 'Velocity and aftertouch', 'mod', key === 'bend' ? 'Four semitones at most' : '', bipolar)]),
  knob(11, 'fm.vco', 'VCO2 to VCO1', 'Audio modulation', 'osc', 'VCO2 modulates the pitch of VCO1'), knob(14, 'fm.vcf', 'VCO2 to filter', 'Audio modulation', 'osc', 'VCO2 modulates the filter frequency'),

  knob(23, 'vco1.freq', 'Frequency', 'VCO1', 'osc', '', semis), knob(24, 'vco1.wave', 'Waveform', 'VCO1', 'osc', 'Goes from triangle over saw to square, then a narrower pulse'), knob(25, 'vco1.sub', 'Sub oscillator', 'VCO1', 'osc', ''),
  button(51, 117, 'vco1.third', 'Volume 1/3', 'VCO1', 'osc', OFF_ON, 'With 2/3: full volume. Both off: silent'), button(52, 118, 'vco1.thirds', 'Volume 2/3', 'VCO1', 'osc', OFF_ON, 'With 1/3: full volume. Both off: silent'),
  knob(26, 'vco2.freq', 'Frequency', 'VCO2', 'osc', '', semis), knob(27, 'vco2.wave', 'Waveform', 'VCO2', 'osc', 'Goes from triangle over saw to square, then a narrower pulse'), knob(28, 'vco2.level', 'Volume', 'VCO2', 'osc', ''),
  knob(29, 'vco2.detune', 'Detune', 'VCO2', 'osc', '', (v) => `${detune(v) > 0 ? '+' : ''}${cut(detune(v), 2)} st`),
  button(53, 38, 'noise.third', 'Noise 1/3', 'Noise, sync and key off', 'osc', OFF_ON, 'With 2/3: full volume'), button(54, 39, 'noise.thirds', 'Noise 2/3', 'Noise, sync and key off', 'osc', OFF_ON, 'With 1/3: full volume'),
  button(55, 37, 'sync', 'Sync', 'Noise, sync and key off', 'osc', [[0, 20, 'Off'], [1, 63, 'VCO1 to VCO2'], [2, 104, 'VCO2 to VCO1']], ''),
  button(56, 36, 'keyOff', 'Key off', 'Noise, sync and key off', 'osc', four(['None', 'VCO1', 'VCO2', 'VCO1 and VCO2']), 'The keys do not change the pitch of these'),

  knob(30, 'vcf.freq', 'Frequency', 'VCF', 'filter', ''), knob(34, 'vcf.reso', 'Resonance', 'VCF', 'filter', ''), knob(33, 'vcf.env', 'ADSR2', 'VCF', 'filter', 'ADSR2 to the filter frequency', bipolar), knob(37, 'vcf.key', 'Keyboard', 'VCF', 'filter', '1.00 follows the keys exactly', (v) => cut((16 * v) / 1022, 2)),
  knob(31, 'vcf.vel', 'Velocity to frequency', 'VCF', 'filter', '', bipolar), knob(32, 'vcf.at', 'Aftertouch to frequency', 'VCF', 'filter', '', bipolar), knob(35, 'vcf.velReso', 'Velocity to resonance', 'VCF', 'filter', '', bipolar), knob(36, 'vcf.atReso', 'Aftertouch to resonance', 'VCF', 'filter', '', bipolar),
  ...[[38, 'adsr2', 'ADSR2 (filter)'], [42, 'adsr1', 'ADSR1 (volume)']].flatMap(([p, key, g]) => [knob(p, `${key}.a`, 'Attack', g, 'filter', '', TEXT.time), knob(p + 1, `${key}.d`, 'Decay', g, 'filter', '', TEXT.time), knob(p + 2, `${key}.s`, 'Sustain', g, 'filter', ''), knob(p + 3, `${key}.r`, 'Release', g, 'filter', '', TEXT.time)]),
  button(57, 35, 'env.mult', 'Time', 'Envelope buttons', 'filter', [[1, 15, 'Normal'], [2, 47, '2 times longer'], [3, 79, '3 times longer'], [4, 111, '4 times longer']], 'For ADSR1 and ADSR2'),
  button(58, 34, 'env.cycle', 'Cycle', 'Envelope buttons', 'filter', four(['Off', 'ADSR2', 'ADSR1', 'ADSR2 and ADSR1']), 'The envelope starts again at its end'),
  button(59, 33, 'env.key', 'Keyboard tracking', 'Envelope buttons', 'filter', four(['Off', 'ADSR2', 'ADSR1', 'ADSR2 and ADSR1']), 'Low notes have a slower attack'),
  button(74, 32, 'glide', 'Glide', 'Glide', 'filter', [[0, 20, 'Off'], [1, 63, 'Portamento'], [2, 104, 'Glissando']], 'Glissando moves in semitone steps'), knob(46, 'glideRate', 'Rate', 'Glide', 'filter', ''),
];

// ------------------------------------------------------------------ settings: [place, key, label, card, options or [min, max, text], normal value, help]
const EG = [...Array.from({ length: 10 }, (_, i) => `-${100 - 10 * i}%`), ...Array.from({ length: 10 }, (_, i) => `+${10 * (i + 1)}%`)];
const CURVES = ['Linear', 'Logarithmic', 'Exponential', 'S type', 'N type'];
const lfoSettings = (n, p) => {
  const g = `LFO${n} settings`, k = (x) => `lfo${n}.${x}`;
  return [
    [p.max, k('max'), 'Fastest', g, [2, 100, (v) => `${v} Hz`], 100, 'The rate with the knob at the top'], [p.min, k('min'), 'Slowest', g, [1, 10, (v) => `${(v / 100).toFixed(2)} Hz`], 10, 'The rate with the knob at the bottom'],
    [p.sync, k('sync'), 'Sync', g, ['Off', 'MIDI clock', n === 1 ? 'LFO2' : 'LFO1'], 0, 'MIDI clock: only with LFO mode Mono and an envelope to the amplitude'], [p.dest, k('egTo'), 'Envelope to', g, ['Amplitude', 'Both', 'Rate'], 0, ''],
    [p.egMax, k('egMax'), 'Longest envelope', g, [1, 20, (v) => `${v} s`], 20, 'Attack and Decay with the knob at the top'], [p.egAmount, k('egAmount'), 'Envelope amount', g, EG, 19, ''], [p.sustain, k('sustain'), 'Envelope sustain', g, ['Off', 'On'], 1, 'On: stays up while a key is held'],
  ];
};
const SETTINGS = [
  [70, 'mode', 'Voice mode', 'Voices', ['Mono', 'Poly', 'Unison'], 1, ''], [62, 'cards', 'Cards per voice', 'Voices', ['1', '2', '4'], 0, 'More cards: a thicker sound with fewer voices. Not in Unison'], [77, 'detune', 'Voice detune', 'Voices', [0, 30, (v) => `${(v / 10).toFixed(1)} Hz`], 0, ''],
  [66, 'playback', 'Sustain mode', 'Voices', ['Sustain I', 'Sustain II'], 0, 'Sustain II: a new chord ends the one before', 9], [73, 'vcaLevel', 'VCA level', 'Voices', [1, 10, (v) => `${10 * v}%`], 1, ''], [79, 'volume', 'Preset volume', 'Voices', [0, 12, (v) => signed(v - 6, 0, ' dB')], 6, ''],
  [65, 'monoMode', 'Mono mode', 'Mono and Unison', ['Legato', 'Staccato'], 0, ''], [67, 'retrig', 'Envelopes start again', 'Mono and Unison', ['On', 'Off'], 0, 'With each legato note'], [68, 'priority', 'Note priority', 'Mono and Unison', ['None', 'Low', 'High'], 0, ''],
  [76, 'bend', 'Pitch bend range', 'Controllers', [1, 99, (v) => `${v} st`], 3, ''], [63, 'wheel', 'Mod wheel moves', 'Controllers', ['LFO1 rate', 'LFO2 rate', 'LFO1 amount', 'LFO2 amount', 'Filter frequency'], 2, ''], [82, 'wheelPolarity', 'Mod wheel direction', 'Controllers', ['Positive', 'Negative'], 0, ''],
  [60, 'cc74', 'CC 74 moves', 'Controllers', ['Nothing', 'LFO1 rate', 'LFO2 rate', 'Sub oscillator', 'Filter frequency', 'Resonance'], 0, 'For MPE keyboards'], [92, 'velCurve', 'Velocity curve', 'Controllers', CURVES, 0, ''], [93, 'atCurve', 'Aftertouch curve', 'Controllers', CURVES, 0, ''],
  [90, 'cycleMode', 'Cycle', 'Envelope settings', ['Poly', 'Mono'], 0, 'Mono: one cycle for all voices'], [91, 'keyMult', 'Keyboard tracking', 'Envelope settings', ['x1', 'x2', 'x4'], 0, 'How much slower low notes are'], [229, 'adsr2Mode', 'ADSR2 amounts', 'Envelope settings', ['Common', 'Individual'], 0, 'Individual: the amounts on the Individual page'],
  [124, 'modMode', 'LFO destinations', 'LFO modes', ['Common', 'Individual'], 0, 'Individual: the LFOs on the Individual page'], [89, 'lfoMode', 'LFO mode', 'LFO modes', ['Poly', 'Mono'], 0, 'Poly: each voice has its own cycle'], [230, 'lfoRetrig', 'LFO start again', 'LFO modes', ['Off', 'On'], 0, 'In Poly mode'],
  ...lfoSettings(1, { max: 87, min: 88, sync: 120, dest: 123, egMax: 125, egAmount: 127, sustain: 81 }), ...lfoSettings(2, { max: 233, min: 234, sync: 122, dest: 121, egMax: 126, egAmount: 128, sustain: 235 }),
  [84, 'micro', 'Microtuning', 'Microtuning', ['Off', 'On'], 0, ''], [94, 'microNumber', 'Tuning', 'Microtuning', [0, 127, (v) => String(v + 1)], 0, 'One of the unit\'s saved tunings'],
];
const settingParams = SETTINGS.map(([place, key, label, group, range, normal, help, number]) => {
  const options = typeof range[0] === 'string' ? list(range) : null; const [min, max, format] = options ? [0, options.length - 1] : range;
  return {
    key, label, group, section: 'settings', place, offset: place, size: 1, ...(options ? { options } : { min, max, format }), ...(help ? { help } : {}), ...(number ? { cc: number, sends: new Map([[0, 0], [1, 127]]) } : {}),
    get: (d) => within(d[place], min, max, normal), set: (d, v) => { d[place] = v; },
  };
});

// ------------------------------------------------------------------ Individual mode: each destination with an LFO of its own
const ownGroup = (t) => `${t} LFOs`; // (the panel's groups have some of these names)
const each = TARGETS.flatMap((t, i) => [1, 2].flatMap((n) => {
  const s = 8 * (n - 1) + i, k = (x) => `own${n}.${i}.${x}`, L = `LFO${n}`;
  const p = (place, key, label, format) => ({ ...knob(place, k(key), label, ownGroup(t), 'own', '', format) });
  return [
    { key: k('wave'), label: `${L} waveform`, group: ownGroup(t), section: 'own', place: 197 + s, offset: 197 + s, size: 1, options: list(WAVES) },
    p(149 + s, 'rate', `${L} rate`, TEXT.rate(n)), p(129 + s, 'amount', `${L} amount`), { key: k('env'), label: `${L} envelope`, group: ownGroup(t), section: 'own', place: 213 + s, offset: 213 + s, size: 1, options: [[0, 'Off'], [1, 'On']], control: 'switch' },
    p(165 + s, 'attack', `${L} attack`, TEXT.lfoTime(n)), p(181 + s, 'decay', `${L} decay`, TEXT.lfoTime(n)),
  ];
}));
const own2 = TARGETS.slice(0, 4).map((t, i) => knob(145 + i, `own.adsr2.${i}`, `To ${t}`, 'ADSR2 amounts', 'own', ''));
export const PARAMS = [...panel, ...settingParams, ...each, ...own2];
export const SECTIONS = [{ key: 'osc', label: 'Oscillators' }, { key: 'filter', label: 'Filter and envelopes' }, { key: 'mod', label: 'Modulation' }, { key: 'settings', label: 'Settings' }, { key: 'own', label: 'Individual' }];
const lfoRows = (n) => ({ group: `LFO${n}`, rows: [{ label: '', keys: ['wave', 'rate', 'amount', 'attack', 'decay'].map((k) => `lfo${n}.${k}`) }, { label: 'Destinations', keys: TARGETS.map((_t, i) => `lfo${n}.to${i}`) }] });
export const LAYOUT = [
  { group: 'VCO1' }, { group: 'VCO2' }, { group: 'Noise, sync and key off' }, { group: 'Audio modulation' }, { group: 'VCF' }, { group: 'ADSR2 (filter)' }, { group: 'ADSR1 (volume)' }, { group: 'Envelope buttons' }, { group: 'Glide' },
  lfoRows(1), lfoRows(2), { group: 'LFO envelope' }, { group: 'ADSR2 modulation' }, { group: 'Velocity and aftertouch' },
  { group: 'Voices' }, { group: 'Mono and Unison' }, { group: 'Controllers' }, { group: 'Envelope settings' }, { group: 'LFO modes' }, { group: 'LFO1 settings' }, { group: 'LFO2 settings' }, { group: 'Microtuning' },
  ...TARGETS.map((t, i) => ({ group: ownGroup(t), rows: [1, 2].map((n) => ({ label: `LFO${n}`, keys: ['wave', 'rate', 'amount', 'env', 'attack', 'decay'].map((k) => `own${n}.${i}.${k}`) })) })), { group: 'ADSR2 amounts' },
];
const LATER = 'Heard after Store and Play: the unit has no controller for these.';
const OWN = 'For LFO destinations: Individual (Settings). Heard after Store and Play.';
const envelope = (k, label) => ({ envelope: { keys: { attack: `${k}.a`, decay: `${k}.d`, sustain: `${k}.s`, release: `${k}.r` }, label } });
export const GROUPS = {
  LFO1: { envelope: false }, LFO2: { envelope: false },
  'ADSR2 (filter)': envelope('adsr2', 'ADSR2'), 'ADSR1 (volume)': envelope('adsr1', 'ADSR1'),
  Voices: { note: 'Sustain mode changes at once. The others are heard after Store and Play.' }, ...Object.fromEntries(['Mono and Unison', 'Controllers', 'Envelope settings', 'LFO modes', 'LFO1 settings', 'LFO2 settings', 'Microtuning'].map((g) => [g, { note: LATER }])),
  ...Object.fromEntries(TARGETS.map((t) => [ownGroup(t), { note: OWN }])), 'ADSR2 amounts': { note: 'For ADSR2 amounts: Individual (Settings). Heard after Store and Play.' },
};

// ------------------------------------------------------------------ programs and controllers
/** A plain sound: a saw through a half open filter. Our own, not the unit's. */
export function initProgram() {
  const d = new Uint8Array(PROGRAM);
  for (const i of CENTRED) d[i] = 63;
  for (const [i, v] of [[17, 50], [18, 0], [19, 0], [20, 50], [24, 42], [27, 42], [28, 0], [30, 90], [34, 0], [33, 63], [37, 64], [38, 0], [39, 70], [40, 64], [41, 50], [42, 0], [43, 70], [44, 127], [45, 40], [46, 30], [47, 100], [51, 1], [52, 1], [57, 1]]) d[i] = v;
  d.fill(1, 98, 118);
  for (const s of SETTINGS) d[s[0]] = s[5];
  for (const [i, v] of [[61, 2], [64, 1], [75, 8], [80, 10], [231, 48], [249, 2]]) d[i] = v; // the unit's own settings, not taken from a program
  d.fill(50, 149, 165);
  return stamped(d);
}
const live = PARAMS.filter((p) => p.section !== 'own' && ((p.place < 47 && !p.options) || p.cc !== undefined));
const BUTTONS = live.filter((p) => p.cc !== undefined);
export const sendParam = (p, v, _d, ctx) => (p.section === 'own' ? null : p.cc !== undefined ? cc(ctx?.channel ?? 0, p.cc, p.sends.get(v)) : p.place < 48 ? cc(ctx?.channel ?? 0, KNOB_CC[p.place], v) : null);
/** Every knob and button as controllers. */
export const allControllers = (d, ctx) => live.map((p) => sendParam(p, p.get ? p.get(d) : p.options && !p.options.some(([v]) => v === d[p.place]) ? p.options[0][0] : d[p.place], d, ctx));
/** A controller into a program's bytes, as the unit takes it and as its panel sends it. */
export function controller(d, _channel, number, value) {
  const place = PLACE.get(number);
  if (place !== undefined) { d[place] = value; return true; }
  const p = BUTTONS.find((x) => x.cc === number);
  if (!p) return false;
  const near = [...p.sends].reduce((a, b) => (Math.abs(b[1] - value) < Math.abs(a[1] - value) ? b : a));
  d[p.place] = near[0];
  return true;
}
