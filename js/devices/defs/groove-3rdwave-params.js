// Groove Synthesis 3rd Wave and 8M: the settings of a program and of the unit, by their NRPN numbers (MIDI specification 2.0), with the
// names and value texts of the 8M's manual 1.9. docs/devices/groove-3rdwave.md.

import { named } from '../../core/model/memmap.js';
import { noteName } from '../../core/music.js';
import * as X from './groove-3rdwave-codec.js';

const { get, put } = X;
export const signed = (v) => (v > 0 ? `+${v}` : String(v));
const list = (texts, first = 0) => ({ options: named(texts, first) });
const ONOFF = { ...list(['off', 'on']), control: 'switch' };
const u = (max = 127, min = 0) => ({ min, max });
/** Stored from 0; the unit shows it around its middle. */
const mid = (middle, max = 2 * middle) => ({ bias: middle, min: -middle, max: max - middle, format: signed });
const S127 = mid(127);

// ------------------------------------------------------------------ value texts
export const SOURCES = ['off', 'Oscillator 1', 'Oscillator 2', 'Oscillator 3', 'Filter envelope', 'Amp envelope', 'LFO 1', 'LFO 2', 'LFO 3', 'LFO 4', 'Envelope 3', 'Envelope 4', 'Osc 1 wave env', 'Osc 2 wave env', 'Osc 3 wave env', 'Pitch wheel', 'Mod wheel',
  'Velocity', 'Pressure', 'Foot pedal', 'MIDI expression', 'Note number', 'Random', 'DC', 'Noise', 'Audio out', 'Audio in', 'MPE pitch bend', 'MPE Y axis', 'MIDI breath control'];
const three = (t) => ['Osc 1', 'Osc 2', 'Osc 3', 'All osc'].map((o) => `${o} ${t}`);
const envs = (t) => ['Filter env', 'Amp env', 'Env 3', 'Env 4', 'All env'].map((e) => `${e} ${t}`);
const lfos = (t) => ['LFO 1', 'LFO 2', 'LFO 3', 'LFO 4', 'All LFO'].map((e) => `${e} ${t}`);
const six = [1, 2, 3, 4, 5, 6];
const wenv = (t) => six.flatMap((i) => [1, 2, 3].map((o) => `Wave env osc ${o} ${t} ${i}`));
export const DESTINATIONS = ['off', ...three('frequency'), ...three('level'), ...three('wave env'), ...three('FM amount'), ...three('drift'), ...three('pulse width'), 'LPF saturation', 'LPF cutoff', 'LPF resonance', 'Not used', 'SVF cutoff', 'SVF resonance', 'SVF mode',
  ...lfos('frequency'), ...lfos('amount'), 'LPF env amount', 'Amp env amount', 'Env 3 amount', 'Env 4 amount', 'SVF env amount', 'Wave env amount', 'All env amount', ...envs('attack'), ...envs('decay'), ...envs('sustain'), ...envs('release'), ...wenv('time'), ...wenv('position'),
  'Pan spread', 'Effect 1 mix', 'Effect 1 param 1', 'Effect 1 param 2', 'Effect 1 param 3', 'Effect 2 mix', 'Effect 2 param 1', 'Effect 2 param 2', 'Effect 2 param 3', ...three('fine'), ...Array.from({ length: 8 }, (_, i) => `Mod ${i + 1} amount`), 'Sample start time'];
export const ANALOG = ['Sawtooth', 'Square', 'Supersaw', 'Sine', 'Noise 1 (pink)', 'Noise 2 (blue)', 'Triangle'];
export const LFO_SHAPES = ['Triangle', 'Saw', 'Reverse Saw', 'Square', 'Pulse 1', 'Pulse 2', 'Pulse 3', 'Random', 'Sine'];
export const NOTES = ['Whole', 'Half dot', 'Half', 'Quarter dot', 'Quarter', '8th dot', 'Quarter triplet', '8th', '16th dot', '8th triplet', '16th', '16th triplet', '1/32'];
export const LFO_NOTES = ['32 beats', '16 beats', '8 beats', '6 beats', ...NOTES];
const FX = {
  bypass: ['Bypass', []], bbd: ['BBD Delay', ['Delay Time', 'Feedback', 'Cutoff']], stereo: ['Stereo Delay', ['Delay Time', 'Feedback', 'Cutoff']], tape: ['Echoplex', ['Delay Time', 'Feedback', 'Cutoff', 'Record Level', 'Head Alignment', 'Tape Hiss']],
  chorus: ['Chorus', ['Depth', 'Rate', 'Tone']], phaser: ['Phaser', ['Depth', 'Rate', 'Feedback']], flanger: ['Flanger', ['Depth', 'Rate', 'Feedback']], distortion: ['Distortion', ['Gain', 'Tone', 'Output Level']], leslie: ['Leslie Speaker', ['Drive', 'Speed', 'Distance']],
  ring: ['Ring Mod', ['Frequency', 'Low-note Tracking', 'Carrier Pitch']], room: ['Room Reverb', ['Reverb Time', 'Cutoff', 'Early Reflections']], hall: ['Concert Hall Reverb', ['Reverb Time', 'Cutoff', 'Early Reflections']], plate: ['Plate Reverb', ['Reverb Time', 'Cutoff', 'Pre Delay']],
  shimmer: ['Shimmer Reverb', ['Parameter 1', 'Parameter 2', 'Parameter 3', 'Parameter 4', 'Parameter 5', 'Parameter 6', 'Parameter 7']],
};
export const FX1 = ['bypass', 'bbd', 'stereo', 'chorus', 'phaser', 'flanger', 'distortion', 'leslie', 'ring'];
export const FX2 = ['bypass', 'bbd', 'stereo', 'tape', 'chorus', 'phaser', 'flanger', 'distortion', 'leslie', 'ring', 'room', 'hall', 'plate', 'shimmer'];
export const fxName = (k) => FX[k]?.[0] ?? 'Bypass';
const DELAYS = ['bbd', 'stereo', 'tape'];

// ------------------------------------------------------------------ the waves an oscillator can play, with the names read from the unit
/** What the unit said it holds: {type: count}; until then every slot is listed. */
export const known = { counts: null };
export const countOf = (type) => Math.min(X.LIMITS[type], known.counts?.[type] ?? X.LIMITS[type]);
export const waveValue = (type, i) => (type << 7) | i;
const waveLists = new WeakMap();
const NO_NAMES = new Map();
export function waveOptions(ctx) {
  const names = ctx?.names?.wave ?? NO_NAMES;
  const key = JSON.stringify([names.size, known.counts]);
  const had = waveLists.get(names);
  if (had?.key === key && names === NO_NAMES) return had.options;
  const one = (t, i) => { const name = t === X.A ? ANALOG[i] : names.get(`${t}:${i}`); return [waveValue(t, i), `${X.waveLabel(t, i)}${name ? ` ${name}` : ''}`]; };
  const options = [...[X.P, X.U, X.A, X.S].flatMap((t) => Array.from({ length: countOf(t) }, (_, i) => one(t, i))), [waveValue(X.WM, 0), 'WM Wave Maker']];
  waveLists.set(names, { key, options });
  return options;
}
const typeOf = (v) => v >> 7;

// ------------------------------------------------------------------ building the parameters
/** The part the page shows: "Part viewing" (69) of the program, as on the unit. */
export const partOf = (d, parts = X.PARTS) => Math.min(parts - 1, get(d, 69));
function param(n, label, spec, more = {}) {
  const { bias = 0, part, ...rest } = { ...spec, ...more };
  const p = { nrpn: n, bias: 0, plus: bias, label, ...rest };
  delete p.bias;
  if (part !== undefined) { p.key = `p${part + 1}n${n}`; p.part = part; }
  else p.key ??= `n${n}`;
  const which = part !== undefined ? () => part : X.isPart(n) ? (d) => partOf(d) : () => 0;
  p.which = which;
  p.get = (d) => get(d, n, which(d)) - bias;
  p.set = (d, v) => put(d, n, v + bias, which(d));
  return p;
}
const row = (section, group, rows) => rows.map(([n, label, spec, more]) => ({ ...param(n, label, spec, more), section, group }));
const partsText = (bits, count) => { const on = Array.from({ length: count }, (_, i) => i).filter((i) => bits & (1 << i)); return on.length ? `Part ${on.map((i) => i + 1).join(' + ')}` : 'none'; };
/** A set of parts as bits; an 8M shows its own two whatever else the program holds. */
const partParam = (n, label, m, more) => { const p = { ...param(n, label, partSet(m.parts), more) }; const all = (1 << m.parts) - 1, get0 = p.get; p.get = (d) => get0(d) & all; p.set = (d, v) => put(d, n, v); return p; };
const partSet = (count) => ({ options: Array.from({ length: 1 << count }, (_, b) => [b, partsText(b, count)]) });
const NOTE = { min: 0, max: 127, format: noteName, options: Array.from({ length: 128 }, (_, i) => [i, noteName(i)]) };

const DEST = list(DESTINATIONS);
const SOURCE = list(SOURCES);

function oscillators() {
  const FROM = [2, 3, 1];
  return [0, 1, 2].flatMap((i) => row('osc', `Oscillator ${i + 1}`, [
    [102 + i, 'Wavetable', { options: waveOptions(null) }, { dynamic: (_d, ctx) => ({ options: waveOptions(ctx) }), help: 'P: PPG waves, U: high resolution, A: analog, S: samples' }],
    [105 + i, 'Offset', u(63), { help: 'The wave of the table it starts from', dynamic: (d) => ({ hidden: typeOf(get(d, 102 + i, partOf(d))) === X.A }) }],
    [258 + i, 'PW', u(), { help: 'Pulse width; the detuning of the supersaw, the color of the noise', dynamic: (d) => ({ hidden: typeOf(get(d, 102 + i, partOf(d))) !== X.A }) }],
    [255 + i, 'Level', u()], [249 + i, 'Pitch', mid(64, 127), { help: 'Semitones' }], [252 + i, 'Fine', mid(50), { help: 'Cents' }], [261 + i, `Linear FM From Osc ${FROM[i]}`, u()],
    [337 + i, 'Key To Waves', u(), { help: 'The key moves the wave offset' }], [413 + i, 'Reverse Key To Waves', ONOFF], [237 + i, `Osc Sync From Osc ${FROM[i]}`, ONOFF, { help: 'Not on U waves' }], [244 + i, 'Osc Pitch', ONOFF, { help: 'Off: the same pitch on every key' }],
    [108 + i, 'Note Reset', ONOFF, { help: 'The wave starts again with each note' }],
  ])).concat(row('osc', 'Wave flow', [[247, 'Use Upper Wavetable', ONOFF, { help: 'Past the last wave it goes on into table P30, as on a PPG' }], [158, 'Waveform Smoothing', ONOFF], [241, 'Wavetable Smoothing', ONOFF], [396, 'Wave Surfer', mid(63), { help: 'Moves all three oscillators through their tables' }]]),
    row('osc', 'Voice', [[264, 'Pan Spread', u(), { help: 'Every other voice to the other side' }], [344, 'Circuit Drift', u(255), { help: 'A well kept vintage synthesizer: 33 to 72' }], [423, 'Free Running Oscillators', ONOFF, { help: 'Analog waves only' }], [242, 'Glide Mode', list(['off', 'Fixed Rate', 'Fixed Time'])], [341, 'Glide Rate', u()], [351, 'Audio In Level', u()]]));
}
const POINT = { options: six.map((i) => [i, String(i)]) };
function waveEnvelopes() {
  return row('wenv', 'Wave envelope', [[159, 'Wave Env', ONOFF], [248, 'Env Amount', u()]]).concat([0, 1, 2].flatMap((o) => row('wenv', `Osc ${o + 1} wave envelope`, [
    ...six.flatMap((i) => [[134 + 3 * (i - 1) + o, `Time ${i}`, u()], [265 + 3 * (i - 1) + o, `Pos ${i}`, u(63)]]),
    [155 + o, 'Loop Start', POINT, { help: 'The loop runs from here to the release point' }], [152 + o, 'Release Pt', POINT, { help: 'Held here until the key is let go' }], [234 + o, 'Loop', ONOFF], [219 + o, 'Destination', DEST, { help: 'A second destination of this envelope' }], [316 + o, 'Amount', S127, { help: 'For the second destination' }],
  ])));
}
const lfo = (i) => row('lfo', `LFO ${i + 1}`, [
  [161 + i, 'Frequency', u(255), { dynamic: (d) => ({ hidden: !!get(d, 173 + i, partOf(d)) }) }], [165 + i, 'Note Value', list(LFO_NOTES), { dynamic: (d) => ({ hidden: !get(d, 173 + i, partOf(d)) }) }],
  [312 + i, 'Amount', S127], [454 + i, 'Fine Amount', S127], [169 + i, 'Shape', list(LFO_SHAPES)], [213 + i, 'Destination', DEST], [292 + i, 'Delay', u()], [177 + i, 'Note Reset', ONOFF], [173 + i, 'Sync', ONOFF, { help: 'To the tempo' }],
]);
const VEL_MODE = list(['off', 'multiply', 'add']);
const filters = () => [
  ...row('filter', 'Low-pass filter', [[283, 'Cutoff', u()], [284, 'Resonance', u()], [129, 'Envelope Amount', S127, { help: 'From the filter envelope' }], [335, 'Velocity To Cutoff', u()], [340, 'Saturation', u()], [285, 'Key Amount', u()], [112, 'Resonance Compensation', ONOFF], [240, 'Velocity To Envelope', VEL_MODE]]),
  ...row('filter', 'State-variable filter', [[286, 'Cutoff', u()], [287, 'Resonance', u()], [289, 'Mode', u(127), { format: (v) => (v === 0 ? '0 LP' : v === 127 ? '127 HP' : String(v)), help: 'From low-pass over notch to high-pass' }], [111, 'Bandpass', ONOFF], [133, 'Envelope Amount', S127, { help: 'From the filter envelope' }], [336, 'Velocity To Cutoff', u()], [288, 'Key Amount', u()], [395, 'Resonance Compensation', ONOFF], [243, 'Velocity To Envelope', VEL_MODE]]),
];
const ENVELOPES = ['Filter envelope', 'Amp envelope', 'Envelope 3', 'Envelope 4'];
const envelope = (i) => row('env', ENVELOPES[i], [
  [113 + i, 'Delay', u()], [117 + i, 'Attack', u()], [121 + i, 'Decay', u()], [331 + i, 'Sustain', u()], [125 + i, 'Release', u()],
  ...(i === 0 ? [] : [[129 + i, 'Env Amount', S127]]), ...(i === 1 ? [[343, 'Velocity', u()]] : i > 1 ? [[288 + i, 'Velocity', u()], [215 + i, 'Destination', DEST]] : []), [440 + i, 'Repeat', ONOFF],
]);
const mods = () => [
  ...Array.from({ length: 16 }, (_, i) => row('mod', 'Modulation matrix', [[181 + i, `Mod ${i + 1} Source`, SOURCE], [197 + i, `Mod ${i + 1} Destination`, DEST], [296 + i, `Mod ${i + 1} Amount`, S127]])).flat(),
  ...[['Mod Wheel', 222, 319], ['Keyboard Velocity', 223, 320], ['Pressure', 224, 321], ['Footswitch', 225, 322]].flatMap(([t, d, a]) => row('mod', 'Controllers', [[d, `${t} Destination`, DEST], [a, `${t} Amount`, S127]])),
];
function effect(k) {
  const [on, type, sync, note, mix, kinds] = k ? [230, 231, 232, 233, 327, FX2] : [226, 227, 228, 229, 323, FX1];
  const numbers = k ? [328, 329, 330, 348, 349, 350, 466] : [324, 325, 326, 345, 346, 347];
  const kind = (d) => kinds[get(d, type, partOf(d))] ?? 'bypass';
  const synced = (d) => DELAYS.includes(kind(d)) && !!get(d, sync, partOf(d));
  return row('fx', `Effect ${k + 1}`, [
    [on, 'On/Off', ONOFF], [type, 'Type', { options: kinds.map((x, i) => [i, fxName(x)]) }, { relayout: true }],
    [sync, 'Sync', ONOFF, { help: 'The delay time follows the tempo', dynamic: (d) => ({ hidden: !DELAYS.includes(kind(d)) }) }], [note, 'Delay Time (synced)', list(NOTES), { dynamic: (d) => ({ hidden: !synced(d) }) }],
    ...numbers.map((n, i) => [n, `Parameter ${i + 1}`, u(255), { dynamic: (d) => {
      const label = FX[kind(d)][1][i];
      return { label: label ?? `Parameter ${i + 1}`, hidden: !label || (i === 0 && synced(d)), ...(kind(d) === 'shimmer' ? { help: 'The maker\'s documents do not name it' } : /Hiss|Tracking/.test(label ?? '') ? { help: '0 off, 255 on' } : {}) };
    } }]),
    [mix, 'Mix', u()],
  ]);
}
const TEMPO = [468, 'BPM', { min: 200, max: 2400, format: (v) => (v / 10).toFixed(1), parse: (t) => Math.round(10 * parseFloat(t)) }];
const arp = () => row('arp', 'Arpeggiator', [[70, 'Arp On', ONOFF], TEMPO, [71, 'Arp Mode', list(['Up', 'Down', 'Up Down', 'Assign', 'Random']), { help: 'Assign: in the order the keys were pressed' }], [72, 'Range', list(['1 Octave', '2 Octaves', '3 Octaves'])], [73, 'Note Value', list(NOTES)],
  [420, 'Hold Latch', list(['Normal', 'Chord']), { help: 'Normal: new notes join the held ones. Chord: they replace them' }], [422, 'Arp Transpose', mid(12), { help: 'Semitones' }]]);
export const PATTERNS = 24;
export const QUANT = ['Whole', 'Half', 'Quarter', 'Eighth', 'Sixteenth', '1/32', 'off'];
const patternList = { options: Array.from({ length: PATTERNS }, (_, i) => [i, String(i + 1)]) };
const songParam = (i, what) => {
  const n = 371 + i;
  const times = what === 'Times';
  return { key: `n${n}${times ? 't' : 'p'}`, nrpn: n, plus: 0, which: () => 0, label: `Section ${i + 1} ${what}`, section: 'seq', group: 'Song', ...(times ? { min: 0, max: 63 } : { min: 0, max: PATTERNS - 1, format: (v) => String(v + 1) }),
    get: (d) => (times ? get(d, n) >> 8 : Math.min(PATTERNS - 1, get(d, n) & 255)), set: (d, v) => put(d, n, times ? (v << 8) | (get(d, n) & 255) : (get(d, n) & 0x3f00) | v) };
};
const sequencer = () => [
  ...row('seq', 'Sequencer', [[77, 'Pattern Number', patternList], TEMPO.with(1, 'BPM').concat({ key: 'n468s' }), [460, 'Quantization', list(QUANT)], [76, 'Swing', mid(50)], [434, 'Play Mode', list(['Accomp.', 'Transpose']), { help: 'Transpose: the keys move the pattern' }], [74, 'Param Record', ONOFF], [369, 'Song Mode', ONOFF], [370, 'Song Loop', ONOFF]]),
  ...row('seq', 'Pattern lengths', Array.from({ length: PATTERNS }, (_, i) => [78 + i, `Pattern ${i + 1} Measures`, u(32, 1)])),
  ...Array.from({ length: PATTERNS }, (_, i) => [songParam(i, 'Pattern'), songParam(i, 'Times')]).flat(),
];
const UNISON_KEYS = ['Last', 'Low', 'High', 'Last no retrigger', 'Low no retrigger', 'High no retrigger'];
const POLY = ['Off', '2', '3', '4', '6', '8', '12'];
const partCards = (m) => Array.from({ length: m.parts }, (_, p) => [
  ...row('parts', `Part ${p + 1}`, [[342, 'Volume', { min: 0, max: 216, help: '127 is full level, more adds gain' }, { part: p }], [353, 'Tuning', mid(50), { part: p, help: 'Cents' }], [352, 'Pan', { bias: 64, min: -64, max: 63, format: panText }, { part: p }], [435 + p, 'Hold', ONOFF]]),
  ...row('unison', `Unison part ${p + 1}`, [[397 + p, 'Unison', ONOFF], [401 + p, 'Voices', { min: 1, max: m.voices, control: 'number' }], [409 + p, 'Detune', u()], [405 + p, 'Key Assign', list(UNISON_KEYS)], [416 + p, 'Legato', list(['Off', 'On', 'Slide']), { help: 'Slide: glide between held notes only' }], [429 + p, 'Poly Count', list(m.poly), { help: 'Notes at a time in unison' }]]),
]).flat();
/** The unit shows -50 to +50. */
export const panText = (v) => { const x = Math.round((v * 50) / (v < 0 ? 64 : 63)); return x ? `${x < 0 ? 'L' : 'R'} ${Math.abs(x)}` : 'center'; };
const splits = (m) => {
  const zone = (i) => (d) => ({ hidden: get(d, 55) < i, ...(i === 0 ? { label: get(d, 55) ? 'Split 1 Parts' : 'Active Parts' } : {}) });
  const set = (group, n, label, more) => ({ ...partParam(n, label, m, more), section: 'parts', group });
  return [set('Keyboard', 61, 'Split 1 Parts', { dynamic: zone(0), help: 'The parts that play' }), ...row('parts', 'Keyboard', [
    [55, 'Splits', { options: [[0, 'none'], [1, '2 zones'], [2, '3 zones'], [3, '4 zones']] }, { relayout: true }],
    ...[0, 1, 2].flatMap((i) => [[58 + i, `Split ${i + 2} From`, NOTE, { dynamic: zone(i + 1), help: 'Its lowest key' }]]),
    [57, 'Voice Sharing', ONOFF],
  ]), ...[0, 1, 2].map((i) => set('Keyboard', 62 + i, `Split ${i + 2} Parts`, { dynamic: zone(i + 1) })),
  ...Array.from({ length: m.outputs }, (_, i) => set('Output routing', 365 + i, i ? `Output ${i + 1}` : 'Main Output 1', { help: 'The parts heard there' }))];
};
const misc = () => [
  ...row('misc', 'Keyboard and wheels', [[38, 'Velocity Strength', list(['Velocity Off', 'Light', 'Medium', 'Heavy', 'Extra Light', 'Piano'])], [39, 'Pressure Curve', list(['Off', 'Normal', 'Sparse', 'Hard', 'Hard 2', 'Sparse 2', 'Light', 'Light 2', 'Fatar'])],
    [35, 'Pitch Wheel Destination', DEST], [36, 'Pitch Wheel Range Up', { ...u(24), control: 'number', help: 'Semitones' }], [37, 'Pitch Wheel Range Down', { ...u(24), control: 'number', help: 'Semitones' }]]),
  ...row('misc', 'Program', [[34, 'Compressor', ONOFF, { help: 'A limiter before the effects' }]]),
  ...row('misc', 'MPE', [[421, 'MPE Voice Pitch Bend Range', { options: Array.from({ length: 73 }, (_, i) => [24 + i, (24 + i) % 12 ? `${24 + i} semitones` : `${(24 + i) / 12} octaves`]) }], [433, 'MIDI MPE Y Config', list(['Unipolar', 'Bipolar'])]]),
  ...row('misc', 'Metronome', [[40, 'Metronome', list(['Off', 'Pulse', 'Block', 'Noise'])], [41, 'Metronome Volume', u(100)], [42, 'Accented Clicks', { ...u(24, 1), control: 'number' }], [43, 'Clicks', { ...u(24, 1), control: 'number' }]]),
  ...row('env', 'All envelopes', [[160, 'Envelope Type', list(['Exponential', 'PPG Shape'])], [439, 'Envelope Retrigger', list(['From 0', 'From the last level'])]]),
];
/** Which buttons are lit and which page the panel shows when the program loads. */
const panel = (m) => row('misc', 'Panel', [
  ...(m.desktop ? [[424, 'Oscillator Selected', list(['1', '2', '3'])]] : []), [49, 'LFO Selected', list(['1', '2', '3', '4'])], [50, 'Env 3/4 Selected', list(['Envelope 3', 'Envelope 4'])],
  ...[1, 2, 3].map((o) => [44 + o, `Wave Env Osc ${o} Edit`, ONOFF]), [44, 'Wave Env 4-6', ONOFF], ...(m.desktop ? [[425, 'Env 3 Button', ONOFF], [426, 'Env 4 Button', ONOFF], [427, 'Effect 1 Edit', ONOFF], [428, 'Effect 2 Edit', ONOFF]] : []),
  ...(m.model === 2 ? [[458, 'Filter Selected', list(['Low-pass', 'State-variable'])], [459, 'Envelope Selected', list(ENVELOPES)]] : []),
  ...Array.from({ length: m.parts }, (_, p) => [65 + p, `Part ${p + 1} Edited`, ONOFF]), [56, 'Split Selected', list(['none', '1', '2', '3'])],
]);
/** Replaced by other settings in later systems; kept, not shown. */
const old = () => [[33, 'Tempo'], [48, 'Hold (old)'], [51, 'Unison (old)'], [52, 'Unison voices (old)'], [53, 'Unison key assign (old)'], [54, 'Unison detune (old)'], [75, 'Quantization (old)']].map(([n, t]) => ({ ...param(n, t, u(n === 33 ? 240 : 127)), section: 'misc', group: 'Not used', hidden: true, generator: false }));

export const SECTIONS = [['parts', 'Parts'], ['osc', 'Oscillators'], ['wenv', 'Wave Env'], ['lfo', 'LFO'], ['filter', 'Filters'], ['env', 'Envelopes'], ['mod', 'Mod'], ['fx', 'Effects'], ['arp', 'Arp'], ['unison', 'Unison'], ['seq', 'Seq'], ['misc', 'Misc']].map(([key, label]) => ({ key, label }));
/** Sections whose settings belong to one part. */
export const PART_SECTIONS = ['osc', 'wenv', 'lfo', 'filter', 'env', 'mod', 'fx', 'arp'];

export function programParams(m) {
  const view = PART_SECTIONS.map((section) => ({ ...param(69, 'Part', { options: Array.from({ length: m.parts }, (_, i) => [i, `Part ${i + 1}`]) }), key: section === 'osc' ? 'n69' : `n69${section}`, section, group: 'Part shown', relayout: true, generator: false, help: 'The settings on this page are those of this part' }));
  const spares = [2, 3].filter((p) => p >= m.parts).flatMap((p) => [435, 397, 401, 409, 405, 416, 429, 65].map((n) => ({ ...param(n + p, `Part ${p + 1} (${n + p})`, u(127)), section: 'misc', group: 'Not used', hidden: true, generator: false })));
  const letters = Array.from({ length: X.NAME }, (_, i) => ({ ...param(1 + i, `Character ${i + 1}`, u(127)), section: 'misc', group: 'Name', hidden: true }));
  const hiddenPanel = [424, 425, 426, 427, 428, 458, 459, 367, 368].map((n) => ({ ...param(n, `Setting ${n}`, u(127)), section: 'misc', group: 'Not used', hidden: true, generator: false }));
  const shown = [...splits(m), ...partCards(m), ...view, ...oscillators(), ...waveEnvelopes(), ...[0, 1, 2, 3].flatMap(lfo), ...filters(), ...[0, 1, 2, 3].flatMap(envelope), ...mods(), ...effect(0), ...effect(1), ...arp(), ...sequencer(), ...misc(), ...panel(m)];
  const have = new Set(shown.map((p) => p.nrpn));
  return [...shown, ...old(), ...spares, ...hiddenPanel.filter((p) => !have.has(p.nrpn)), ...letters];
}

const steps = (params, group, label) => params.filter((p) => p.group === group && p.label.endsWith(label));
const grid = (lanes, end) => ({ data }) => ({ length: PATTERNS, stepLabel: (i) => String(i + 1), lanes: lanes.map(([label, ps, more]) => { const all = Array.from({ length: ps[0].max - ps[0].min + 1 }, (_, i) => (ps[0].format ? ps[0].format(ps[0].min + i) : String(ps[0].min + i))); return { label, kind: 'bar', steps: ps, min: ps[0].min, max: ps[0].max, zero: ps[0].min, shortNames: all, ...more }; }), ...(end ? { end: () => end(data) } : {}) });
export function programInfo(params) {
  const waveEnv = (o) => ({ envelope: { times: six.map((i) => `n${134 + 3 * (i - 1) + o}`), levels: six.map((i) => `n${265 + 3 * (i - 1) + o}`), start: 0, sustain: 5 } });
  return {
    'Osc 1 wave envelope': waveEnv(0), 'Osc 2 wave envelope': waveEnv(1), 'Osc 3 wave envelope': waveEnv(2),
    'Wave envelope': { note: 'Each oscillator moves through six positions of its wavetable.' },
    'Pattern lengths': { wide: true, note: 'A step is one of the 24 patterns; it sets how many measures the pattern has.', pattern: grid([['Measures', steps(params, 'Pattern lengths', 'Measures')]]) },
    Song: { wide: true, note: 'A step is one section of the song: the pattern it plays and how many times. The song ends at the first section played 0 times.',
      pattern: grid([['Pattern', steps(params, 'Song', 'Pattern')], ['Times', steps(params, 'Song', 'Times')]], (d) => { const i = Array.from({ length: PATTERNS }, (_, k) => k).findIndex((k) => !(get(d, 371 + k) >> 8)); return i < 0 ? PATTERNS : i; }) },
    Panel: { note: 'The buttons lit when the program loads. No sound changes.' },
    'Output routing': { note: 'A part can go to several outputs.' },
  };
}
export function programLayout(params) {
  const rows = (prefix, list) => list.map((t) => ({ label: t, keys: params.filter((p) => p.group === prefix && p.label.startsWith(`${t} `)).map((p) => p.key) }));
  return [...new Set(params.filter((p) => !p.hidden).map((p) => p.group))].map((group) => (['Part shown', 'Wave envelope', 'Panel'].includes(group) ? { group, wide: true } : group === 'Modulation matrix' ? { group, wide: true, rows: rows(group, Array.from({ length: 16 }, (_, i) => `Mod ${i + 1}`)) }
    : group === 'Controllers' ? { group, wide: true, rows: rows(group, ['Mod Wheel', 'Keyboard Velocity', 'Pressure', 'Footswitch']) } : { group }));
}

// ------------------------------------------------------------------ the unit's own settings
const CABLE = list(['usb+midi', 'usb', 'midi', 'off']);
const CHANNEL = { options: Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]) };
export const globalParams = (m) => [
  ...row('common', 'MIDI', [
    [445, 'MIDI Sysex Enable', ONOFF, { help: 'Off: the unit no longer answers this editor', after: (_d, v) => (v ? null : 'The unit takes no more SysEx: this editor cannot read it until MIDI Sysex Enable is on again.') }],
    [446, 'MIDI Param Send', list(['off', 'CC', 'NRPN']), { help: 'NRPN: the editor follows the panel' }], [447, 'MIDI Param Receive', list(['off', 'CC', 'NRPN']), { help: 'NRPN: changes made here are heard at once', after: (_d, v) => (v === 2 ? null : 'Single changes made here are no longer heard: that needs CC+NRPN.') }],
    [462, 'MIDI Include Part In NRPN', ONOFF, { help: 'Each part gets NRPN numbers of its own (1000 a part)' }], [448, 'MIDI Send Program Change', ONOFF], [461, 'MIDI MPE Mode', ONOFF],
    [464, 'MIDI In Cable', CABLE, { help: 'The connection used here must stay on' }], [465, 'MIDI Out Cable', CABLE, { help: 'The connection used here must stay on' }],
  ]),
  ...row('common', 'Clock', [[463, 'MIDI Clock Mode', list(['off', 'in', 'out', 'in-tempo-sync']), { help: 'in-tempo-sync: follows the tempo, not the start' }], [467, 'MIDI Start/Stop Sequence', ONOFF, { help: 'MIDI start and stop run the sequencer' }]]),
  ...row('common', 'Multitimbral', [[449, 'MIDI Multitimbral Mode', ONOFF, { help: 'Each part on a MIDI channel of its own' }]]),
  ...Array.from({ length: m.parts }, (_, p) => ({ ...param(450 + p, 'MIDI Channel', CHANNEL), section: `part${p}`, group: `Part ${p + 1}` })),
  ...Array.from({ length: X.PARTS - m.parts }, (_, i) => ({ ...param(450 + m.parts + i, `Channel of part ${m.parts + i + 1}`, CHANNEL), section: 'common', group: 'Not used', hidden: true })),
];
