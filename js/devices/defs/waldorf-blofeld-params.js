// Waldorf Blofeld, OS 1.25: the parameters of a sound, a multi and the settings, with the unit's own names and texts
// (tests/waldorf-blofeld-emu.test.js compares them with the OS). The names of the wavetables are in the unit's data memory, not in its
// OS: they are from Waldorf's document. docs/devices/waldorf-blofeld.md has the bytes.

import { programChoices } from '../generic/program-list.js';
import { SOUND, MULTI, GLOBAL, COUNT, BANKS, PARTS, AT, partAt, soundSlot, multiSlot } from './waldorf-blofeld-codec.js';
import { TYPE as Q, list, count, bits, effectRows, rowParams, nameChars, whole, popup, key, cc, CTRL } from './waldorf-microq-params.js';

// ------------------------------------------------------------------ texts
const SOURCES = ['off', 'LFO 1', 'LFO1*MW', 'LFO 2', 'LFO2*Press', 'LFO 3', 'FilterEnv', 'AmpEnv', 'Env3', 'Env4', 'Keytrack', 'Velocity', 'Rel. Velo', 'Pressure', 'Poly Press', 'Pitch Bend', 'Mod Wheel', 'Sustain', 'Foot Ctrl', 'BreathCtrl',
  'Control W', 'Control X', 'Control Y', 'Control Z', 'Unisono V.', 'Modifier 1', 'Modifier 2', 'Modifier 3', 'Modifier 4', 'minimum', 'MAXIMUM'];
const DESTINATIONS = ['Pitch', 'O1 Pitch', 'O1 FM', 'O1 PW/Wave', 'O2 Pitch', 'O2 FM', 'O2 PW/Wave', 'O3 Pitch', 'O3 FM', 'O3 PW', 'O1 Level', 'O1 Balance', 'O2 Level', 'O2 Balance', 'O3 Level', 'O3 Balance', 'RMod Level', 'RMod Bal.', 'NoiseLevel', 'Noise Bal.',
  'F1 Cutoff', 'F1 Reson.', 'F1 FM', 'F1 Drive', 'F1 Pan', 'F2 Cutoff', 'F2 Reson.', 'F2 FM', 'F2 Drive', 'F2 Pan', 'Volume', 'LFO1Speed', 'LFO2Speed', 'LFO3Speed',
  ...['FE', 'AE', 'E3', 'E4'].flatMap((e) => ['Attack', 'Decay', 'Sustain', 'Release'].map((x) => `${e} ${x}`)), 'M1 Amount', 'M2 Amount', 'M3 Amount', 'M4 Amount', 'O1 WT/Smp', 'O2 WT/Smp'];
const CURVES = ['Clipping', 'Tube', 'Hard', 'Medium', 'Soft', 'Pickup 1', 'Pickup 2', 'Rectifier', 'Square', 'Binary', 'Overflow', 'Sine Shaper', 'Osc 1 Mod'];
const BARS = [1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 48, 56, 64].map((n) => `${n} bar${n > 1 ? 's' : ''}`);
const NOTES = ['1/96', '1/48', '1/32', '1/16T', '1/32.', '1/16', '1/8T', '1/16.', '1/8', '1/4T', '1/8.', '1/4', '1/2T', '1/4.', '1/2', '1/1T', '1/2.', ...BARS];
/** An LFO's speed when it is clocked, two values each. */
const CLOCKED = [...[1280, 1152, 1024, 896, 768, 640, 576, 512, 448, 384, 320, 288, 256, 224, 192, 160, 144, 128, 112, 96, 80, 72, 64, 56, 48, 40, 36, 32, 28, 24, 20, 18, 16, 14, 12, 10, 9, 8, 7, 6, 5, 4, 3.5, 3, 2.5, 2, 1.5].map((n) => `${n} bars`),
  '1 bar', '1/2.', '1/1T', '1/2', '1/4.', '1/2T', '1/4', '1/8.', '1/4T', '1/8', '1/16.', '1/8T', '1/16', '1/32.', '1/16T', '1/32', '1/48'];
export const SHAPES = ['off', 'Pulse', 'Saw', 'Triangle', 'Sine', 'Alt 1', 'Alt 2', 'Resonant', 'Resonant2', 'MalletSyn', 'Sqr-Sweep', 'Bellish', 'Pul-Sweep', 'Saw-Sweep', 'MellowSaw', 'Feedback', 'Add Harm', 'Reso 3 HP', 'Wind Syn', 'High Harm', 'Clipper', 'Organ Syn',
  'SquareSaw', 'Formant 1', 'Polated', 'Transient', 'ElectricP', 'Robotic', 'StrongHrm', 'PercOrgan', 'ClipSweep', 'ResoHarms', '2 Echoes', 'Formant 2', 'FmntVocal', 'MicroSync', 'Micro PWM', 'Glassy', 'Square HP', 'SawSync 1', 'SawSync 2', 'SawSync 3',
  'PulSync 1', 'PulSync 2', 'PulSync 3', 'SinSync 1', 'SinSync 2', 'SinSync 3', 'PWM Pulse', 'PWM Saw', 'Fuzz Wave', 'Distorted', 'HeavyFuzz', 'Fuzz Sync', 'K+Strong1', 'K+Strong2', 'K+Strong3', '1-2-3-4-5', '19/twenty', 'Wavetrip1', 'Wavetrip2', 'Wavetrip3',
  'Wavetrip4', 'MaleVoice', 'Low Piano', 'ResoSweep', 'Xmas Bell', 'FM Piano', 'Fat Organ', 'Vibes', 'Chorus 2', 'True PWM', 'UpperWaves'];
/** User wavetables: 39 of them, chosen with the shapes from 86 on, shown as wavetables 80 to 118. */
export const [USER_SHAPE, USER_TABLE, USER_TABLES] = [86, 80, 39];

// ------------------------------------------------------------------ value texts
const pan = (v) => (v === 64 ? 'center' : v < 64 ? `left ${64 - v}` : `right ${v - 64}`);
const balance = (v) => (v === 64 ? 'middle' : v < 64 ? `F1 ${64 - v}` : `F2 ${v - 64}`);
const signed = (v) => (v < 64 ? String(v - 64) : `+${v - 64}`);
const track = (v) => { const p = Math.floor((v - 64) * 3.125); return `${p < 0 ? '' : '+'}${p}%`; };
const phase = (v) => (v ? `${((v - 1) * 361) >> 7}°` : 'free');
const steps12 = { format: signed, unit: ' st' };
const s = { min: 0, max: 127, format: signed };
const TYPE = {
  ...Q, s, src: list(SOURCES), srcB: list(['Constant', ...SOURCES.slice(1)]), dst: list(DESTINATIONS),
  fm: list(['off', 'Osc 1', 'Osc 2', 'Osc 3', 'Noise', 'LFO 1', 'LFO 2', 'LFO 3', 'FilterEnv', 'AmpEnv', 'Env3', 'Env4']),
  filter: list(['Bypass', 'LP 24dB', 'LP 12dB', 'BP 24dB', 'BP 12dB', 'HP 24dB', 'HP 12dB', 'Notch24dB', 'Notch12dB', 'Comb+', 'Comb-', 'PPG LP']),
  curve: list(CURVES), semi: { min: 52, max: 76, ...steps12 }, bend: { min: 40, max: 88, ...steps12 },
  track: { min: 0, max: 127, format: track }, balance: { min: 0, max: 127, format: balance }, pan: { min: 0, max: 127, format: pan }, phase: { min: 0, max: 127, format: phase },
};

// ------------------------------------------------------------------ effects: by type, [byte from the type's, name, spec]
const u = { min: 0, max: 127 };
const [SPEED, DEPTH, FEEDBACK, POLARITY, CUTOFF, SPREAD] = [[2, 'Speed', u], [3, 'Depth', u], [6, 'Feedback', u], [10, 'Polarity', list(['positive', 'negative'])], [7, 'Cutoff', u], [11, 'Spread', s]];
export const EFFECTS = [
  ['Bypass', []],
  ['Chorus', [SPEED, DEPTH]],
  ['Flanger', [SPEED, DEPTH, FEEDBACK, POLARITY]],
  ['Phaser', [SPEED, DEPTH, [7, 'Center', u], [8, 'Spacing', u], FEEDBACK, POLARITY]],
  ['Overdrive', [[3, 'Drive', u], [11, 'Curve', list(CURVES.slice(0, 12))], [4, 'Post Gain', u], CUTOFF]],
  ['Triple FX', [[7, 'Overdrive', u], [6, 'Sample&Hold', u], [5, 'Chorus Mix', u], SPEED, DEPTH]],
  ['Delay', [[5, 'Length', u], SPREAD, FEEDBACK, POLARITY, CUTOFF]],
  ['Clk.Delay', [[12, 'Length', list(NOTES.slice(0, 30))], SPREAD, FEEDBACK, POLARITY, CUTOFF]],
  ['Reverb', [[8, 'Highpass', u], [7, 'Lowpass', u], [9, 'Diffusion', u], [2, 'Size', u], [3, 'Shape', u], [4, 'Decay', u], [10, 'Damping', u]]],
];
/** The effects share their bytes: a type keeps what the one before left. Where that is outside its own list the unit takes a starting
 *  value: [byte from the type's, last value, starting value]. */
const LIMITED = { 2: [[10, 1, 1]], 3: [[10, 1, 0]], 4: [[11, 11, 0]], 6: [[10, 1, 0]], 7: [[12, 29, 15], [10, 1, 0]] };
export const limited = (type) => LIMITED[type] ?? [];
const effect = (b, types) => effectRows(EFFECTS, Array.from({ length: types }, (_, i) => i), b, 'Mix').map((r) => (r[0] !== b ? r : [b, r[1], {
  ...r[2], get: (d) => d[b], set: (d, v) => { d[b] = v; for (const [o, max, first] of limited(v)) if (d[b + o] > max) d[b + o] = first; }, effect: b,
}]));

// ------------------------------------------------------------------ a sound
const two = (n, words) => Array.from({ length: n }, (_, i) => [i, words(i)]);
const wavetables = [...SHAPES.map((t, i) => [i, t]), ...two(USER_TABLES, (i) => `Wavetable ${USER_TABLE + i} (user)`).map(([i, t]) => [USER_SHAPE + i, t])];
const LAST_SAMPLE_BANK = 25; // the unit shows "?" for higher ones
const sampleBank = (n) => String.fromCharCode(64 + n);
const samples = (n) => two(128, (i) => `Sample ${sampleBank(n)}${i + 1}`);
const osc = (b, n) => [
  [b + 7, 'Shape', n < 3 ? { options: wavetables, dynamic: (d) => ({ options: d[b + 14] ? samples(d[b + 14]) : wavetables }) } : list(SHAPES.slice(0, 5))],
  ...(n < 3 ? [[b + 14, 'Sample bank', { options: [[0, 'off (wavetables)'], ...two(LAST_SAMPLE_BANK, (i) => sampleBank(i + 1)).map(([i, t]) => [i + 1, t])], generator: false }, 'A to Y: the Shape list shows the samples of that bank']] : []),
  [b, 'Octave', 'oct'], [b + 1, 'Semitone', 'semi'], [b + 2, 'Detune', 's'], [b + 3, 'Bend Range', 'bend'], [b + 4, 'Keytrack', 'track'],
  [b + 8, 'Pulsewidth', 'u', n < 3 ? 'With a wavetable: the wave it starts from' : ''], [b + 9, 'PWM Source', 'src'], [b + 10, 'PWM Amount', 's'], [b + 5, 'FM Source', 'fm'], [b + 6, 'FM Amount', 'u'],
  ...(n < 3 ? [[b + 13, 'Limit WT', list(['on', 'off']), 'On: fewer false tones in the high notes of a wavetable']] : []), [b + 15, 'Brilliance', 'u'],
  ...(n === 2 ? [[49, 'Sync to O3', 'onoff']] : []),
];
const filter = (b) => [
  [b, 'Type', 'filter'], [b + 1, 'Cutoff', 'u'], [b + 3, 'Resonance', 'u'], [b + 4, 'Drive', 'u'], [b + 5, 'Drive Curve', 'curve'], [b + 9, 'Keytrack', 'track'], [b + 10, 'Env Amount', 's'], [b + 11, 'Env Velocity', 's'],
  [b + 12, 'Mod Source', 'src'], [b + 13, 'Mod Amount', 's'], [b + 14, 'FM Source', 'fm'], [b + 15, 'FM Amount', { ...u, format: (v) => (v ? String(v) : 'off') }], [b + 16, 'Pan', 'pan'], [b + 17, 'Pan Source', 'src'], [b + 18, 'Pan Amount', 's'],
];
const lfo = (b) => [
  [b, 'Shape', list(['Sine', 'Triangle', 'Square', 'Saw', 'Random', 'S&H'])], [b + 1, 'Speed', { ...u, dynamic: (d) => ({ format: d[b + 4] ? (v) => CLOCKED[v >> 1] : undefined }) }], [b + 3, 'Sync', 'onoff', 'All voices together'], [b + 4, 'Clocked', 'onoff'],
  [b + 5, 'Start Phase', 'phase'], [b + 6, 'Delay', 'u'], [b + 7, 'Fade', 's'], [b + 10, 'Keytrack', 'track'],
];
const env = (b) => {
  const more = { ...u, dynamic: (d) => ({ hidden: !(d[b] & 0x1f) }) };
  return [[b, 'Mode', { ...list(['ADSR', 'ADS1DS2R', 'One Shot', 'Loop S1S2', 'Loop All']), ...bits(b, 0x1f, 0) }], [`t${b}`, 'Trigger', { ...list(['normal', 'single']), ...bits(b, 0x60, 5) }],
    [b + 3, 'Attack', 'u'], [b + 4, 'Attack Level', more], [b + 5, 'Decay', 'u'], [b + 6, 'Sustain', 'u'], [b + 7, 'Decay 2', more], [b + 8, 'Sustain 2', more], [b + 9, 'Release', 'u']];
};
const level = (name, b) => [[b, `${name} Level`, 'u'], [b + 1, `${name} Balance`, 'balance']];
const MODS = Array.from({ length: 16 }, (_, i) => 261 + 3 * i);
const MODIFIERS = [245, 249, 253, 257];
const arp = (b) => [
  [b, 'Mode', list(['off', 'on', 'One Shot', 'Hold'])], [b + 1, 'Pattern', list(['off', 'User', ...Array.from({ length: 15 }, (_, i) => String(i + 1))])], [b + 3, 'Clock', list(NOTES)], [b + 4, 'Length', list([...NOTES, 'legato'])],
  [b + 5, 'Octave', count(10)], [b + 6, 'Direction', list(['Up', 'Down', 'Alt Up', 'Alt Down'])], [b + 7, 'Sort Order', list(['as played', 'reversed', 'Key Lo>Hi', 'Key Hi>Lo', 'Vel Lo>Hi', 'Vel Hi>Lo'])],
  [b + 8, 'Velocity', list(['Each Note', 'First Note', 'Last Note', 'fix 32', 'fix 64', 'fix 100', 'fix 127'])], [b + 9, 'Timing Factor', 'u', 'How much the Timing of the steps counts'], [b + 11, 'Ptn Reset', 'onoff'],
  [b + 12, 'Ptn Length', count(16)], [b + 15, 'Tempo', 'tempo'],
];
const FINE = ['-3', '-2', '-1', '+0', '+1', '+2', '+3'];
const STEP_ROWS = [
  ['Step', 'step', ['normal', 'pause', 'previous', 'first', 'last', 'first+last', 'chord', 'random'], 16, 0x70, 4], ['Accent', 'acc', ['silent', '/4', '/3', '/2', '*1', '*2', '*3', '*4'], 16, 0x07, 0],
  ['Glide', 'gli', ['off', 'on'], 16, 0x08, 3], ['Timing', 'tim', ['random', ...FINE], 32, 0x07, 0], ['Length', 'len', ['legato', ...FINE], 32, 0x70, 4],
];
const STEPS = Array.from({ length: 16 }, (_, i) => i);
const stepParams = STEP_ROWS.flatMap(([label, key_, texts, at, mask, shift]) => STEPS.map((i) => ({
  key: `${key_}${i + 1}`, section: 'arp', group: 'User pattern', label: `${label} ${i + 1}`, ...list(texts), ...(key_ === 'gli' ? { control: 'switch' } : {}), ...bits(AT.arp + at + i, mask, shift), dynamic: (d) => ({ hidden: i > d[AT.arp + 12] }),
})));

const GROUPS = [
  ['osc', 'Oscillator 1', osc(1, 1)], ['osc', 'Oscillator 2', osc(17, 2)], ['osc', 'Oscillator 3', osc(33, 3)],
  ['osc', 'Oscillator Common', [[50, 'Pitch Source', 'src'], [51, 'Pitch Amount', 's'], [53, 'Glide', 'onoff'], [56, 'Mode', list(['Portamento', 'fingered P', 'Glissando', 'fingered G']), 'Fingered: only when notes are tied'], [57, 'Rate', 'u'],
    ['uni', 'Unisono', { ...list(['off', 'dual', '3', '4', '5', '6']), ...bits(58, 0x70, 4) }], ['alloc', 'Allocation', { ...list(['poly', 'mono']), ...bits(58, 0x0f, 0) }], [59, 'Uni Detune', 'u']]],
  ['mix', 'Mixer', [...level('Osc 1', 61), ...level('Osc 2', 63), ...level('Osc 3', 65), ...level('RingMod', 71), ...level('Noise', 67), [69, 'Noise Colour', 's']]],
  ['filter', 'Filter 1', filter(77)], ['filter', 'Filter 2', filter(97)], ['filter', 'Filter Routing', [[117, 'Routing', list(['parallel', 'serial'])]]],
  ['amp', 'Amplifier', [[121, 'Volume', 'u'], [122, 'Velocity', 's'], [123, 'Mod Source', 'src'], [124, 'Mod Amount', 's']]],
  ['amp', 'Effect 1', effect(128, 6)], ['amp', 'Effect 2', effect(144, 9)],
  ['env', 'Filter Envelope', env(196)], ['env', 'Amp Envelope', env(208)], ['env', 'Envelope 3', env(220)], ['env', 'Envelope 4', env(232)],
  ['lfo', 'LFO 1', lfo(160)], ['lfo', 'LFO 2', lfo(172)], ['lfo', 'LFO 3', lfo(184)],
  ['matrix', 'Modulation', MODS.flatMap((b, i) => [[b, `Source ${i + 1}`, 'src'], [b + 1, `Destination ${i + 1}`, 'dst'], [b + 2, `Amount ${i + 1}`, 's']])],
  ...MODIFIERS.map((b, i) => ['matrix', `Modifier ${i + 1}`, [[b, 'Source A', 'src'], [b + 2, 'Operation', list(['+', '-', '*', 'AND', 'OR', 'XOR', 'MAX', 'min'])], [b + 1, 'Source B', 'srcB'], [b + 3, 'Constant', { ...s, dynamic: (d) => ({ hidden: d[b + 1] > 0 }) }]]]),
  ['arp', 'Arpeggiator', arp(AT.arp)],
];
export const CATEGORIES = ['Init', 'Arp', 'Atmo', 'Bass', 'Drum', 'FX', 'Keys', 'Lead', 'Mono', 'Pad', 'Perc', 'Poly', 'Seq'];
export const SECTIONS = [['osc', 'Oscillators'], ['mix', 'Mixer'], ['filter', 'Filters'], ['env', 'Envelopes'], ['lfo', 'LFOs'], ['matrix', 'Modulation'], ['amp', 'Amp, effects'], ['arp', 'Arpeggiator'], ['cat', 'Category']].map(([key_, label]) => ({ key: key_, label }));
export const LAYOUT = [
  ...GROUPS.map(([, group]) => (group === 'Modulation' ? { group, rows: MODS.map((b, i) => ({ label: String(i + 1), keys: [0, 1, 2].map((k) => `s${b + k}`) })) } : { group })),
  { group: 'Category' },
  { group: 'User pattern', wide: true },
];
const envelope = (b) => ({
  envelope: (_ps, d) => (d[b] & 0x1f ? { times: [3, 5, 7, 9].map((o) => `s${b + o}`), levels: [`s${b + 4}`, `s${b + 6}`, `s${b + 8}`, 0], start: 0, sustain: 2 } : { times: [3, 5, 9].map((o) => `s${b + o}`), levels: [1, `s${b + 6}`, 0], start: 0, sustain: 1 }),
});
export const GROUP_INFO = {
  'Filter Envelope': envelope(196), 'Amp Envelope': envelope(208), 'Envelope 3': envelope(220), 'Envelope 4': envelope(232),
  'User pattern': {
    note: 'The arpeggiator\'s own rhythm, played with Pattern "User". Step: which of the held notes plays. Accent: the velocity times or divided by that number. Timing: earlier (-) or later (+) than the beat, as far as Timing Factor allows. Length: shorter (-) or longer (+) than Length says; legato holds the note until the next one.',
    steps: { end: 'Ptn Length', height: 56, lanes: { '': 'Step' }, zero: { '': 0, Accent: 4 }, short: { '': ['norm', 'pause', 'prev', '1st', 'last', '1+L', 'chrd', 'rnd'], Accent: ['sil'], Timing: ['rnd'], Length: ['leg'] } },
  },
  'Effect 2': { note: 'In a multi, all parts share the effect 2 of part 1. Parts 1-4 have their own effect 1.' },
  ...Object.fromEntries(['Modifier 1', 'Modifier 2', 'Modifier 3', 'Modifier 4', 'LFO 1', 'LFO 2', 'LFO 3'].map((g) => [g, { envelope: false }])),
};
export const SOUND_PARAMS = whole(SOUND, 'cat', [
  ...GROUPS.flatMap(([section, group, rows]) => rowParams('s', section, group, rows, TYPE)), ...stepParams,
  { key: 's379', offset: AT.category, section: 'cat', group: 'Category', label: 'Category', ...list(CATEGORIES), generator: false }, ...nameChars(AT.name, 16, 'cat'),
], 's');

// ------------------------------------------------------------------ lists of sounds: value = bank * 128 + number
const at = (v) => [Math.floor(v / COUNT), v % COUNT];
export const SOUND_LIST = { object: 'sound', count: BANKS * COUNT, label: (v) => soundSlot(...at(v)), slot: at };
const pick = (b) => ({ get: (d) => COUNT * d[b] + d[b + 1], set: (d, v) => { [d[b], d[b + 1]] = at(v); }, picks: true, options: programChoices(null, SOUND_LIST), dynamic: (_d, ctx) => ({ options: programChoices(ctx, SOUND_LIST) }) });

// ------------------------------------------------------------------ multi
const CHANNELS = Array.from({ length: 16 }, (_, c) => String(c + 1));
const flag = (b, mask, texts) => ({ ...list(texts), ...bits(b, mask, Math.log2(mask)), control: 'switch' });
const [RX, TX, IGNORE, SEND] = ['Receive', 'Send', ['ignore', 'receive'], ['off', 'send']];
const EVENTS = [['Pitch Bend', 1], ['Mod Wheel', 2], ['Pressure', 4], ['Sustain', 8], ['Edits', 16], ['Prg Change', 32]];
export const MUTE = 0x40;
/** The rows of a part at byte b: [place or key, label, spec, help, group]. */
const part = (b) => [
  [7, 'Channel', list(['global', 'omni', ...CHANNELS]), '', 'Part'], [0, 'Sound', pick(b), '', 'Part'], [2, 'Volume', TYPE.u, '', 'Part'], [3, 'Pan', TYPE.pan, '', 'Part'], ['st', 'Status', { ...flag(b + 12, MUTE, ['play', 'mute']), control: undefined }, '', 'Part'],
  [5, 'Transpose', { min: 16, max: 112, ...steps12 }, '', 'Tuning'], [6, 'Detune', s, '', 'Tuning'],
  [8, 'Low Key', key, '', 'Range'], [9, 'High Key', key, '', 'Range'], [10, 'Low Vel', { min: 1, max: 127 }, '', 'Range'], [11, 'High Vel', { min: 1, max: 127 }, '', 'Range'],
  ...[['MIDI', 1], ['USB', 2], ['Local', 4]].map(([t, m]) => [`p${m}`, t, flag(b + 12, m, IGNORE), t === 'Local' ? 'Keyboard: its own keys. Desktop: not needed' : '', RX]),
  ...EVENTS.map(([t, m]) => [`r${m}`, t, flag(b + 13, m, IGNORE), '', RX]),
  ...[['MIDI', 1], ['USB', 2]].map(([t, m]) => [`o${m}`, t, flag(b + 14, m, SEND), '', TX]), ['o4', 'Send Notes', { ...flag(b + 14, 4, ['Keyboard', 'Arpeggiator']), control: undefined }, '', TX],
  ...EVENTS.map(([t, m]) => [`t${m}`, t, flag(b + 15, m, SEND), '', TX]),
];
export const FREE_BUTTON = list(['off', 'Sustain', 'Sust.toggle', ...CTRL, 'C.W toggle', 'C.X toggle', 'C.Y toggle', 'C.Z toggle', 'mute']);
const PANEL_KEYS = 'The Free button of the keyboard model';
export const MULTI_PARAMS = whole(MULTI, 'common', [
  { key: 'm17', offset: 17, section: 'common', group: 'Multi', label: 'Multi Volume', ...TYPE.u }, { key: 'm18', offset: 18, section: 'common', group: 'Multi', label: 'Tempo', ...TYPE.tempo },
  { key: 'm19', offset: 19, section: 'common', group: 'Multi', label: 'Send Mode', ...list(['global', 'Multi']), help: 'Multi: the keyboard sends as the Send switches of the parts say' },
  { key: 'm20', offset: 20, section: 'common', group: 'Controllers', label: 'Free Button', ...FREE_BUTTON, help: PANEL_KEYS },
  ...CTRL.map((label, i) => ({ key: `m${21 + i}`, offset: 21 + i, section: 'common', group: 'Controllers', label, ...cc(21 + i, 'm') })), ...nameChars(0, 16, 'common'),
  ...Array.from({ length: PARTS }, (_, i) => part(partAt(i)).map(([o, label, spec, help, group]) => ({ key: `i${i}_${o}`, ...(typeof o === 'number' ? { offset: partAt(i) + o } : {}), section: `part${i}`, group, label, ...spec, ...(help ? { help } : {}) }))).flat(),
], 'm');

// ------------------------------------------------------------------ settings
const MULTI_LIST = { object: 'multi', count: COUNT, label: (v) => multiSlot(0, v) };
const start = 'Taken when the unit is next switched on';
const g = (offset, group, label, spec, help) => ({ key: `g${offset}`, offset, section: 'set', group, label, ...(typeof spec === 'string' ? TYPE[spec] : spec), ...(help ? { help } : {}) });
export const GLOBAL_SECTIONS = [{ key: 'set', label: 'Settings' }, { key: 'start', label: 'At power on' }];
export const GLOBAL_PARAMS = whole(GLOBAL, 'set', [
  g(40, 'Tuning', 'Master Tune', { min: 54, max: 74, format: (v) => String(v + 376), unit: ' Hz' }), g(41, 'Tuning', 'Transpose', 'semi'), g(50, 'Tuning', 'Vel Curve', list(['linear', 'square', 'cubic', 'exponential', 'root', 'fix 32', 'fix 64', 'fix 100', 'fix 127'])),
  g(36, 'MIDI', 'MIDI Channel', list(['omni', ...CHANNELS])), g(37, 'MIDI', 'Device ID', { min: 0, max: 126, input: 'number' }, 'If you chose a device ID on the Connect page, change it there too'),
  g(44, 'MIDI', 'Ctrl Send', list(['off', 'Ctrl', 'SysEx', 'Ctrl+SysEx']), 'SysEx: this editor follows the panel'), g(45, 'MIDI', 'Ctrl Receive', 'onoff'), g(46, 'MIDI', 'Prg Send', 'onoff'), g(47, 'MIDI', 'Prg Receive', list(['off', 'Num', 'Num+Bank'])),
  g(48, 'MIDI', 'Clock', { ...list(['auto', 'internal']), get: (d) => d[48] & 1, set: (d, v) => { d[48] = v; } }), // a new unit has 2 here; the OS looks at the lowest bit
  ...CTRL.map((label, i) => g(51 + i, 'Controllers', label, cc(51 + i, 'g'))), g(59, 'Controllers', 'Free Button', FREE_BUTTON, PANEL_KEYS), g(60, 'Controllers', 'Pedal', list(['normal', 'inverse'])),
  g(35, 'Display', 'Auto Edit', 'onoff'), g(38, 'Display', 'Popup Time', { min: 1, max: 127, format: popup }), g(39, 'Display', 'Contrast', 'u'), g(56, 'Display', 'Cat. Filter', list(['off', ...CATEGORIES]), 'The dial shows only sounds of this category'),
  ...[g(1, 'General', 'Multi Mode', 'onoff', start), g(34, 'General', 'Multi', { options: programChoices(null, MULTI_LIST), dynamic: (_d, ctx) => ({ options: programChoices(ctx, MULTI_LIST) }) }, start), g(55, 'General', 'Volume', 'u', start),
    g(57, 'General', 'Local Control', 'onoff', `Keyboard model. ${start}`),
    ...Array.from({ length: PARTS }, (_, i) => ({ key: `gs${i}`, group: 'Sounds', label: i ? `Part ${i + 1}` : 'Sound, part 1', offset: AT.sounds + 2 * i, ...pick(AT.sounds + 2 * i) }))].map((p) => ({ ...p, section: 'start' })),
], 'g');
