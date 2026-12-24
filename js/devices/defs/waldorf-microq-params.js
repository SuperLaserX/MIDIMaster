// Waldorf Micro Q, OS 2.23: the parameters of a sound, a multi, a drum map and the settings, with the unit's own names and texts
// (tests/waldorf-microq-emu.test.js compares them with the OS). docs/devices/waldorf-microq.md has the bytes. What is exported also
// serves the Q and Q+ (waldorf-q-params.js).

import { named } from '../../core/model/memmap.js';
import { programList, programChoices } from '../generic/program-list.js';
import { keyName, signed } from './waldorf-microwave-params.js';
import { FAST_SOURCES, SOURCES, DESTINATIONS, FM_SOURCES, FILTERS, CLOCKED, CUTS, RATES, TIMES, NOTES, TAPS, FEEDBACKS, PREDELAYS, ROOMS, OFFSETS, SIGNALS } from './waldorf-microq-data.js';
import { INSTRUMENTS, DRUMS, DRUM_FX, DRUM_ARP, MULTI, DRUM, instAt, drumAt, soundSlot, drumSlot } from './waldorf-microq-codec.js';

// ------------------------------------------------------------------ value texts
const pan = (v) => (v === 64 ? 'center' : v < 64 ? `left ${64 - v}` : `right ${v - 64}`);
const balance = (v) => (v === 64 ? 'mid' : v < 64 ? `F1 ${64 - v}` : `F2 ${v - 64}`);
const track = (v) => { const p = Math.floor((v - 64) * 3.125); return `${p > 0 ? '+' : ''}${p}%`; };
const phase = (v) => (v ? `${((v - 1) * 183) >> 6}°` : 'free');
export const tempo = (v) => String(v < 25 ? 40 + 2 * v : v < 101 ? v + 65 : 5 * v - 335);
export const popup = (v) => (v ? `${(((v * 1256) >> 10) / 10).toFixed(1)}s` : 'off');
const SHARE = { 3: '1/64', 6: '1/32', 8: '1/16T', 9: '1/32.', 12: '1/16', 16: '1/8T', 18: '1/16.', 24: '1/8', 32: '1/4T', 36: '1/8.', 48: '1/4', 64: '1/2T', 72: '1/4.', 96: '1/2' };
const part = (n) => `${n}/192${SHARE[n] ? ` (${SHARE[n]})` : ''}`;

export const list = (texts) => ({ options: named(texts) });
export const from = (texts) => ({ min: 0, max: texts.length - 1, format: (v) => texts[v] });
export const count = (n, first = 1) => ({ options: Array.from({ length: n }, (_, i) => [i, String(i + first)]) });
export const TYPE = {
  u: { min: 0, max: 127 },
  s: { min: 0, max: 127, format: signed },
  onoff: { ...list(['off', 'on']), control: 'switch' },
  oct: { options: Array.from({ length: 9 }, (_, i) => [16 + 12 * i, ['128\'', '64\'', '32\'', '16\'', '8\'', '4\'', '2\'', '1\'', '1/2\''][i]]) },
  semi: { min: 52, max: 76, format: signed, unit: ' st' },
  bend: { min: 40, max: 88, format: signed, unit: ' st' },
  track: { min: 0, max: 127, format: track },
  balance: { min: 0, max: 127, format: balance },
  pan: { min: 0, max: 127, format: pan },
  fast: list(FAST_SOURCES),
  src: list(SOURCES),
  src2: list(['constant', ...SOURCES.slice(1)]),
  fm: list(FM_SOURCES),
  filter: list(FILTERS),
  div: count(32),
  phase: { min: 0, max: 127, format: phase },
  tempo: { min: 0, max: 127, format: tempo, help: 'Beats a minute' },
  env: list(['ADSR', 'ADS1DS2R', 'One Shot', 'Loop S1S2', 'Loop All']),
  raw: { min: 0, max: 127, generator: false },
};
const specIn = (types) => (t) => (typeof t === 'string' ? types[t] : t);
const spec = specIn(TYPE);

// ------------------------------------------------------------------ effects: by type, [value number, name, spec] on the unit's pages
export const LEVEL = { min: 0, max: 127 };
export const POLARITY = [10, 'Polarity', list(['positive', 'negative'])];
export const SPEED = [2, 'Speed', LEVEL];
export const DEPTH = [3, 'Depth', LEVEL];
const FEEDBACK = [6, 'Feedback', LEVEL];
export const surround = (time) => [
  [2, 'Delay', from(time)], [3, 'Feedback', from(FEEDBACKS)], [4, 'LFE LP', from(CUTS)], [5, 'Input HP', from(CUTS)],
  [7, 'FSL V.', LEVEL, 'Front left'], [6, 'Delay ML', from(TAPS)], [9, 'FSR V.', LEVEL, 'Front right'], [8, 'Delay MR', from(TAPS)], [11, 'CntrS V.', LEVEL, 'Center'], [10, 'Delay S2L', from(TAPS)],
  [13, 'RearSL V.', LEVEL, 'Rear left'], [12, 'Delay S1L', from(TAPS)], [15, 'RearSR V.', LEVEL, 'Rear right'], [14, 'Delay S1R', from(TAPS)],
];
export const delay = (feedback) => ['Delay', [[9, 'Clocked', TYPE.onoff], [12, 'Length', list(NOTES), '', (d, b) => d[b + 9]], [5, 'Length', from(TIMES), '', (d, b) => !d[b + 9]],
  [4, 'Tempo', { min: 0, max: 127, format: (v) => (v ? tempo(v) : 'internal') }, 'Internal: the tempo of the sound or multi', (d, b) => d[b + 9]], feedback, POLARITY, [7, 'Cutoff', LEVEL], [11, 'Auto Pan', TYPE.onoff]]];
export const EFFECTS = [
  ['Bypass', []],
  ['Chorus', [SPEED, DEPTH, [5, 'Delay', LEVEL]]],
  ['Flanger', [SPEED, DEPTH, FEEDBACK, POLARITY]],
  ['Phaser', [SPEED, DEPTH, [7, 'Center', LEVEL], [8, 'Spacing', LEVEL], FEEDBACK, POLARITY]],
  ['Overdrive', [[3, 'Drive', LEVEL], [4, 'Post Gain', LEVEL], [7, 'Cutoff', LEVEL]]],
  ['Five FX', [[6, 'Sample & Hold', from(RATES)], [7, 'Overdrive', LEVEL], [9, 'Ring Mod', LEVEL], [8, 'Source', list(SIGNALS)], [5, 'Chor/Dlay', LEVEL], SPEED, DEPTH, [4, 'Delay', LEVEL]]],
  ['Vocoder', [[2, 'Bands', count(24, 2)], [3, 'Analysis Signal', list(SIGNALS)], [4, 'A.Lo Frq', from(CUTS)], [5, 'A.Hi Frq', from(CUTS)], [6, 'S. Offset', from(OFFSETS)], [7, 'Hi Offset', from(OFFSETS)],
    [8, 'Bandwidth', TYPE.s], [9, 'Resonance', TYPE.s], [10, 'Attack', LEVEL], [11, 'Decay', LEVEL], [12, 'EQ Low Band Level', TYPE.s], [13, 'EQ Middle', count(25), 'Band'], [14, 'Mid Level', TYPE.s], [15, 'EQ High Band Level', TYPE.s]]],
  delay(FEEDBACK),
  ['Reverb', [[8, 'HighPass', LEVEL], [7, 'Lowpass', LEVEL], [5, 'Predelay', from(PREDELAYS)], [9, 'Diffusion', LEVEL], [2, 'Size', from(ROOMS)], [3, 'Shape', LEVEL], [4, 'Decay', LEVEL], [10, 'Damping', LEVEL]]],
  ['5.1 Delay', surround(TIMES)],
  ['5.1 D.Clk', surround(NOTES)],
];
/** Value n of the effect whose type byte is at b. */
const fxValue = (effects, b, n) => ({
  ...TYPE.raw, dynamic: (d) => {
    const p = effects[d[b]]?.[1].find((x) => x[0] === n && (!x[4] || x[4](d, b)));
    return p ? { hidden: false, label: p[1], options: undefined, format: undefined, ...p[2], help: p[3] || '' } : { hidden: true };
  },
});
/** The rows of effect 1 or 2 at byte b; types: the numbers it can have in effects. */
export const effectRows = (effects, types, b, mix) => [
  [b, 'Type', { options: types.map((t) => [t, effects[t][0]]) }], [b + 1, mix, 'u'],
  ...Array.from({ length: 14 }, (_, i) => [b + 2 + i, `Value ${i + 1}`, fxValue(effects, b, i + 2)]),
];
const effect = (b, two, mix = `FX${two ? 2 : 1} Mix`) => effectRows(EFFECTS, Array.from({ length: two ? 11 : 7 }, (_, i) => i), b, mix);

// ------------------------------------------------------------------ the arpeggiator at byte b (311 in a sound)
export const arp = (b) => [
  [b, 'Arp Mode', list(['off', 'on', 'One Shot', 'Hold'])], [b + 1, 'Pattern', list(['off', 'User', ...Array.from({ length: 15 }, (_, i) => String(i + 1))])], [b + 2, 'Max.Notes', count(16)],
  [b + 3, 'Clock', { min: 0, max: 127, format: (v) => part(v + 3) }], [b + 4, 'Length', { min: 0, max: 127, format: (v) => (v === 127 ? 'Legato' : part(v + 1)) }], [b + 5, 'Oct.Range', count(10)],
  [b + 6, 'Direction', list(['Up', 'Down', 'Alt Up', 'Alt Down'])], [b + 7, 'SortOrder', list(['as played', 'reversed', 'Num Lo>Hi', 'Num Hi>Lo', 'Vel Lo>Hi', 'Vel Hi>Lo'])],
  [b + 8, 'Vel Mode', list(['EachNote', 'FirstNote', 'LastNote'])], [b + 9, 'T.Factor', 'u', 'How much the Timing of the steps counts'], [b + 10, 'Same Note Overlap', 'onoff'], [b + 11, 'Pattern Reset', 'onoff'],
  [b + 12, 'Pattern Length', count(16)], [b + 15, 'Tempo', 'tempo'],
];
// the unit draws these; 0 to 7
const STEP = ['* normal', 'off', '- previous note', '< first note', '> last note', '<> first and last', 'chord', '? random'];
const ACCENT = ['silent', '-3', '-2', '-1', '0', '+1', '+2', '+3'];
const TIMING = ['? random', '-3', '-2', '-1', '0', '+1', '+2', '+3'];
const LENGTHS = ['legato', '-3', '-2', '-1', '0', '+1', '+2', '+3'];
export const bits = (offset, mask, shift) => ({ offset, get: (d) => (d[offset] & mask) >> shift, set: (d, v) => { d[offset] = (d[offset] & ~mask) | ((v << shift) & mask); } });
const STEP_ROWS = [
  ['Note', 'step', STEP, 0, 0x70, 4], ['Accent', 'acc', ACCENT, 0, 0x07, 0], ['Glide', 'gli', ['off', 'on'], 0, 0x08, 3], ['Timing', 'tim', TIMING, 16, 0x07, 0], ['Steplen', 'len', LENGTHS, 16, 0x70, 4],
];
export const steps = (b) => STEP_ROWS.flatMap(([label, key, texts, at, mask, shift]) => Array.from({ length: 16 }, (_, i) => ({
  key: `${key}${i + 1}`, section: 'arp', group: 'User pattern', label: `Step ${i + 1} ${label}`, options: named(texts), ...(key === 'gli' ? { control: 'switch' } : {}), ...bits(b + 16 + at + i, mask, shift), dynamic: (d) => ({ hidden: i > d[b + 12] }),
})));
export const stepLayout = { group: 'User pattern', wide: true };
export const STEP_NOTE = 'The arpeggiator\'s own rhythm, played with Pattern "User". Note: which of the held notes plays. Accent: louder (+) or softer (-) than played. Timing: earlier (-) or later (+) than the beat. Steplen: shorter (-) or longer (+); legato holds the note until the next one. The numbers are the steps of the arrows on the display, 0 = the middle.';
const STEP_GRID = { end: 'Pattern Length', height: 56, zero: { Note: 0 }, lanes: { Steplen: 'Length' }, short: { Note: ['norm', 'off', 'prev', '1st', 'last', '1+L', 'chrd', 'rnd'], Accent: ['sil'], Timing: ['rnd'], Steplen: ['leg'] } };

// ------------------------------------------------------------------ a sound: [byte, label, type or spec, help]
const SHAPES = ['Pulse', 'Saw', 'Triangle', 'Sine', 'Alt1 Waves', 'Alt2 Waves'];
export const osc = (b, n, before = ['Osc off']) => [
  [b + 7, 'Shape', list([...before, ...SHAPES.slice(0, n < 3 ? 6 : 4)])], [b, 'Octave', 'oct'], [b + 1, 'Semi', 'semi'], [b + 2, 'Detune', 's'], [b + 3, 'BendRg', 'bend'], [b + 4, 'Keytrk', 'track'],
  [b + 8, 'Pwidth', 'u'], [b + 9, 'PWMSrc', 'fast'], [b + 10, 'PWM', 's'], [b + 5, 'FM Src', 'fm'], [b + 6, 'FM Amt', 'u'], ...(n < 3 ? [[b + 11, 'Frq.divide', 'div', 'Suboscillator'], [b + 12, 'Sub Vol', 'u']] : []), ...(n === 2 ? [[49, 'O2 Sync', 'onoff']] : []),
];
export const filter = (b, n, routing = list(['Parallel', 'Serial'])) => [
  [b, 'Type', 'filter'], [b + 1, 'Cutoff', 'u'], [b + 3, 'Resonance', 'u'], [b + 4, 'Drive', 'u'], [b + 9, 'Keytrk', 'track'], [b + 10, 'EnvAmt', 's'], [b + 11, 'VelAmt', 's'], [b + 12, 'ModSrc', 'fast'], [b + 13, 'Mod', 's'], [b + 14, 'FM Src', 'fm'],
  [b + 15, 'FM Amt', { min: 0, max: 127, format: (v) => (v ? String(v) : 'off') }], [b + 16, 'Pan', 'pan'], [b + 17, 'PanSrc', 'fast'], [b + 18, 'PanMod', 's'], ...(n === 2 ? [[117, 'Routing', routing]] : []),
];
export const lfo = (b, n) => [
  [b, 'Shape', list(['Sine', 'Triangle', 'Square', 'Saw', 'Random', 'S&H'])], [b + 1, 'Speed', { min: 0, max: 127, dynamic: (d) => ({ format: d[b + 4] ? (v) => CLOCKED[v >> 1] : undefined }) }], [b + 4, 'Clocked', 'onoff'], [b + 3, 'Sync', 'onoff', 'All voices together'],
  [b + 5, 'Startphase', 'phase'], [b + 6, 'Delay', 'u'], [b + 7, 'Fade', 's'], [b + 10, 'Keytrack', 'track'],
].map((r) => [...r.slice(0, 3), r[3] || '', n]);
export const env = (b, trig, note) => [
  [b, 'Mode', { ...TYPE.env, ...bits(b, 0x1f, 0) }], [`t${b}`, trig, { ...list(['Normal', 'Single']), ...bits(b, 0x60, 5), whole: true }, note], [b + 3, 'Attack', 'u'],
  [b + 4, 'A-Level', { ...TYPE.u, dynamic: (d) => ({ hidden: !(d[b] & 0x1f) }) }], [b + 5, 'Decay', 'u'], [b + 6, 'Sustain', 'u'],
  [b + 7, 'Decay2', { ...TYPE.u, dynamic: (d) => ({ hidden: !(d[b] & 0x1f) }) }], [b + 8, 'Sustain2', { ...TYPE.u, dynamic: (d) => ({ hidden: !(d[b] & 0x1f) }) }], [b + 9, 'Release', 'u'],
];
const NOT_ON_PANEL = [54, 69, 73, 74, 82, 83, 84, 85, 102, 103, 104, 105, 168, 169, 180, 181, 192, 193, 197, 209, 221, 233];
const NOT_ON_PANEL_NAMES = {
  54: 'Tscale', 69: 'N/E Col', 73: 'Ring Src1', 74: 'Ring Src2', 82: 'F1 Curve', 83: 'F1 Extra1', 84: 'F1 Extra2', 85: 'F1 Extra3', 102: 'F2 Curve', 103: 'F2 Extra1', 104: 'F2 Extra2', 105: 'F2 Extra3',
  168: 'LFO1 Humanize', 169: 'LFO1 Symmetry', 180: 'LFO2 Humanize', 181: 'LFO2 Symmetry', 192: 'LFO3 Humanize', 193: 'LFO3 Symmetry', 197: 'FE Temposcale', 209: 'AE Temposcale', 221: 'E3 Temposcale', 233: 'E4 Temposcale',
};
export const notOnPanel = () => NOT_ON_PANEL.map((b) => [b, NOT_ON_PANEL_NAMES[b], b === 54 || b === 73 || b === 74 ? { ...TYPE.raw, max: 5 } : 'raw']);
export const FEED = list(['Noise', 'ExtLeft', 'ExtRight', 'ExtL+R']);
export const MIXER = [[61, 'O1 Level', 'u'], [62, 'O1 Bal.', 'balance'], [63, 'O2 Level', 'u'], [64, 'O2 Bal.', 'balance'], [65, 'O3 Level', 'u'], [66, 'O3 Bal.', 'balance'], [71, 'Ringmod', 'u', 'Oscillators 1 and 2'], [72, 'Ring Bal', 'balance'],
  [67, 'N/E Mix', 'u', 'Noise or external signal'], [68, 'N/E Bal', 'balance'], [75, 'N/E Select F1', FEED, 'What goes to filter 1'], [76, 'N/E Select F2', FEED, 'What goes to filter 2']];
/** The modulations: fast ones at byte f, standard ones at s, modifiers at m; the fast ones have the first n destinations. */
export const matrix = (f, s, m, destinations, n) => [
  ['matrix', 'Fast', Array.from({ length: 8 }, (_, i) => [[f + 3 * i, `M${i + 1}F Src.`, 'fast'], [f + 1 + 3 * i, `M${i + 1}F Dest.`, list(destinations.slice(0, n))], [f + 2 + 3 * i, `M${i + 1}F Amount`, 's']]).flat()],
  ['matrix', 'Standard', Array.from({ length: 8 }, (_, i) => [[s + 3 * i, `M${i + 1}S Src.`, 'src'], [s + 1 + 3 * i, `M${i + 1}S Dest.`, list(destinations)], [s + 2 + 3 * i, `M${i + 1}S Amount`, 's']]).flat()],
  ...[0, 1, 2, 3].map((i) => [m + 4 * i, i]).map(([b, i]) => ['matrix', `Modifier ${i + 1}`, [[b, 'Src1', 'src'], [b + 2, 'Oper.', list(['+', '-', '*', 'AND', 'OR', 'XOR', 'MAX', 'min'])], [b + 1, 'Source 2', 'src2'],
    [b + 3, 'Constant', { ...TYPE.s, dynamic: (d) => ({ hidden: d[b + 1] > 0 }) }]]]),
];
export const GROUPS = [
  ['osc', 'Oscillator 1', osc(1, 1)], ['osc', 'Oscillator 2', osc(17, 2)], ['osc', 'Oscillator 3', osc(33, 3)],
  ['osc', 'Pitch', [[50, 'Pitch Src', 'fast'], [51, 'Pitch Mod', 's']]],
  ['osc', 'Glide', [[53, 'Glide', 'onoff'], [56, 'GlideMode', list(['Porta', 'F. Porta', 'Glissando', 'F. Gliss']), 'F.: only when notes are tied'], [57, 'Rate', 'u']]],
  ['osc', 'Voices', [['alloc', 'Mode', { ...list(['Poly', 'Mono']), ...bits(58, 0x07, 0) }], ['uni', 'Unisono', { ...list(['off', 'Dual', '3', '4', '5', '6']), ...bits(58, 0x70, 4) }], [59, 'Unisono Detune', 'u']]],
  ['mix', 'Mixer', MIXER],
  ['filter', 'Filter 1', filter(77, 1)], ['filter', 'Filter 2', filter(97, 2)],
  ['amp', 'Amplifier', [[121, 'Volume', 'u'], [122, 'Amp Vel', 's'], [123, 'AmpModSrc', 'fast'], [124, 'AmpMod', 's']]],
  ['amp', 'Effect 1', effect(128, false)], ['amp', 'Effect 2', effect(144, true)],
  ['env', 'Filter envelope', env(196, 'Trig FE')], ['env', 'Amplifier envelope', env(208, 'Trig AE', 'In Mono only')], ['env', 'Envelope 3', env(220, 'Trig E3')], ['env', 'Envelope 4', env(232, 'Trig E4', 'In Mono only')],
  ['lfo', 'LFO 1', lfo(160)], ['lfo', 'LFO 2', lfo(172)], ['lfo', 'LFO 3', lfo(184)],
  ...matrix(261, 285, 245, DESTINATIONS, 31),
  ['arp', 'Arpeggiator', arp(311)],
  ['more', 'Not on the panel', notOnPanel()],
];
export const SECTIONS = [['osc', 'Oscillators'], ['mix', 'Mixer'], ['filter', 'Filters'], ['env', 'Envelopes'], ['lfo', 'LFOs'], ['matrix', 'Modulation'], ['amp', 'Amp, effects'], ['arp', 'Arpeggiator'], ['more', 'More']].map(([key, label]) => ({ key, label }));
const slotRows = (b, l) => Array.from({ length: 8 }, (_, i) => ({ label: `M${i + 1}${l}`, keys: [0, 1, 2].map((k) => `s${b + 3 * i + k}`) }));
export const layoutOf = (groups, f, s) => [...groups.map(([, group]) => (group === 'Fast' ? { group, rows: slotRows(f, 'F') } : group === 'Standard' ? { group, rows: slotRows(s, 'S') } : { group })), stepLayout];
export const LAYOUT = layoutOf(GROUPS, 261, 285);
const envelope = (b) => ({
  envelope: (_ps, d) => (d[b] & 0x1f ? { times: [3, 5, 7, 9].map((o) => `s${b + o}`), levels: [`s${b + 4}`, `s${b + 6}`, `s${b + 8}`, 0], start: 0, sustain: 2 } : { times: [3, 5, 9].map((o) => `s${b + o}`), levels: [1, `s${b + 6}`, 0], start: 0, sustain: 1 }),
});
export const GROUP_INFO = {
  'Filter envelope': envelope(196), 'Amplifier envelope': envelope(208), 'Envelope 3': envelope(220), 'Envelope 4': envelope(232),
  'User pattern': { note: STEP_NOTE, steps: STEP_GRID },
  'Not on the panel': { note: 'The OS has these values, the panel and the manual do not.' },
  ...Object.fromEntries(['Modifier 1', 'Modifier 2', 'Modifier 3', 'Modifier 4', 'LFO 1', 'LFO 2', 'LFO 3'].map((g) => [g, { envelope: false }])),
};

export const rowParams = (prefix, section, group, rows, types = TYPE) => rows.map(([at, label, type, help]) => ({
  key: `${prefix}${at}`, ...(typeof at === 'number' ? { offset: at } : {}), section, group, label, ...specIn(types)(type), ...(help ? { help } : {}),
}));
export const nameChars = (at, n, section) => Array.from({ length: n }, (_, i) => ({ key: `name${i + 1}`, offset: at + i, section, group: 'Name', label: `Character ${i + 1}`, min: 32, max: 127, hidden: true }));
const unused = (size, section, params, prefix) => {
  const seen = new Set(params.flatMap((p) => (p.picks ? [p.offset, p.offset + 1] : [p.offset])));
  return Array.from({ length: size }, (_, i) => i).filter((i) => !seen.has(i)).map((offset) => ({ key: `${prefix}${offset}`, offset, section, group: 'Not used', label: `Byte ${offset}`, min: 0, max: 127, readOnly: true, hidden: true, generator: false }));
};
export const whole = (size, section, params, prefix) => [...params, ...unused(size, section, params, prefix)];

const CATEGORY = 379;
export const SOUND_PARAMS = whole(383, 'more', [
  ...GROUPS.flatMap(([section, group, rows]) => rowParams('s', section, group, rows)), ...steps(311), ...nameChars(363, 16, 'more'),
  ...Array.from({ length: 4 }, (_, i) => ({ key: `cat${i + 1}`, offset: CATEGORY + i, section: 'more', group: 'Name', label: `Category ${i + 1}`, min: 32, max: 127, hidden: true })),
], 's');

// ------------------------------------------------------------------ lists of sounds and drum maps: value = bank * 100 + number
const at = (v) => [Math.floor(v / 100), v % 100];
export const SOUND_LIST = { object: 'sound', count: 400, label: (v) => soundSlot(...at(v)), slot: at };
const DRUM_LIST = { object: 'drum', values: Array.from({ length: 30 }, (_, i) => (i < 20 ? 400 + i : 480 + i)), label: (v) => drumSlot(Math.floor(v / 100) - 4, v % 100), slot: (v) => [Math.floor(v / 100) - 4, v % 100] };
export const pick = (b) => ({ get: (d) => 100 * d[b] + d[b + 1], set: (d, v) => { [d[b], d[b + 1]] = at(v); }, picks: true });
export const withDrums = (ctx) => [...programChoices(ctx, SOUND_LIST), ...programChoices(ctx, DRUM_LIST)];

// ------------------------------------------------------------------ multi
export const cc = (offset, prefix) => ({ min: 0, max: prefix === 'g' ? 120 : 121, control: 'cc', ...(prefix === 'g' ? {} : { format: (v) => (v === 121 ? 'global' : String(v)) }) });
export const CTRL = ['Control W', 'Control X', 'Control Y', 'Control Z'];
export const key = { min: 0, max: 127, format: keyName, control: 'list' };
const STATUS = [7, 'Status', list(['off', 'Midi', 'Keybrd', 'Keyb+Midi']), 'Keybrd, Keyb+Midi: the keyboard model only'];
/** The rows of an instrument at byte b, by their place in it. */
export const instrument = (b) => [
  [2, 'Channel', { options: [[0, 'global'], [1, 'omni'], ...Array.from({ length: 16 }, (_, c) => [c + 2, String(c + 1)])] }],
  [0, 'Sound', { ...pick(b), options: withDrums(null), dynamic: (_d, ctx) => ({ options: withDrums(ctx) }) }, 'D, E: a drum map; one instrument of a multi can have one'],
  [3, 'Volume', 'u'], [8, 'Panning', 'pan'], [9, 'PanMod', list(['off', 'on', 'inverse'])], [6, 'Output', list(['Main Out', 'Sub Out1', 'Sub Out2', 'FX1', 'FX2', 'FX3', 'FX4', 'Aux']), 'FX1-4: the effects of instruments 1-4'],
  [4, 'Transpose', { min: 16, max: 112, format: signed, unit: ' st' }], [5, 'Detune', 's'], [14, 'LowKey', key], [15, 'HighKey', key], [12, 'LowVelo', { min: 1, max: 127 }], [13, 'HiVelo', { min: 1, max: 127 }],
];
/** The parameters of a multi; rows(b): those of the instrument at byte b. */
export const multiParams = (rows) => whole(MULTI, 'common', [
  { key: 'm0', offset: 0, section: 'common', group: 'Multi', label: 'Multi Volume', ...TYPE.u }, { key: 'm5', offset: 5, section: 'common', group: 'Multi', label: 'Multi Tempo', ...TYPE.tempo },
  ...CTRL.map((label, i) => ({ key: `m${1 + i}`, offset: 1 + i, section: 'common', group: 'Controllers', label, ...cc(1 + i, 'm') })), ...nameChars(16, 16, 'common'),
  ...Array.from({ length: INSTRUMENTS }, (_, i) => rows(instAt(i)).map(([o, label, type, help, group]) => ({
    key: `i${i}_${o}`, offset: instAt(i) + (typeof o === 'number' ? o : 0), section: `inst${i}`, group: group ?? (o === 4 || o === 5 ? 'Tune' : o >= 12 ? 'Range' : 'Instrument'), label, ...spec(type), ...(help ? { help } : {}),
  }))).flat(),
], 'm');
export const MULTI_PARAMS = multiParams((b) => [STATUS, ...instrument(b)]);

// ------------------------------------------------------------------ drum map
const DRUM_SECTIONS = 4;
export const drumSection = (i) => `drums${Math.floor(i / (DRUMS / DRUM_SECTIONS))}`;
export const DRUM_TABS = [...Array.from({ length: DRUM_SECTIONS }, (_, i) => ({ key: `drums${i}`, label: `Drums ${8 * i + 1}-${8 * i + 8}` })), { key: 'amp', label: 'Effects' }, { key: 'arp', label: 'Arpeggiator' }];
const drum = (b) => [
  [b, 'Sound', { ...pick(b), ...programList(SOUND_LIST) }], [b + 4, 'Key', key], [b + 6, 'Volume', 'u'], [b + 3, 'Pan', 'pan'], [b + 2, 'Output', list(['Main Out', 'Sub Out1', 'Sub Out2'])],
  [b + 5, 'Transpose', { min: 4, max: 124, format: signed, unit: ' st' }],
];
/** The parameters of a drum map; effect(b, two): the rows of an effect; more: others. */
export const drumParams = (effect, more = []) => whole(DRUM, 'arp', [
  ...Array.from({ length: DRUMS }, (_, i) => rowParams('d', drumSection(i), `Drum #${String(i + 1).padStart(2, '0')}`, drum(drumAt(i)))).flat(),
  ...rowParams('d', 'amp', 'Effect 1', effect(DRUM_FX, false)), ...rowParams('d', 'amp', 'Effect 2', effect(DRUM_FX + 16, true)), ...rowParams('d', 'arp', 'Arpeggiator', arp(DRUM_ARP)), ...steps(DRUM_ARP), ...nameChars(368, 16, 'arp'), ...more,
], 'd');
export const DRUM_PARAMS = drumParams(effect);
export const drumLayout = (params) => [...new Set(params.filter((p) => !p.hidden && p.group !== 'User pattern').map((p) => p.group))].map((group) => ({ group })).concat(stepLayout);
export const DRUM_LAYOUT = drumLayout(DRUM_PARAMS);

// ------------------------------------------------------------------ settings
export const CURVES = ['exp 2', 'exp 1', 'linear', 'log 1', 'log 2'];
export const FIXED = ['fix 32', 'fix 64', 'fix 100', 'fix 127'];
const KEYS = 'Keyboard model';
const PROGRAM = list(['off', 'Number', 'Nmb.+Bank']);
export const setting = (offset, group, label, type, help) => ({ key: `g${offset}`, offset, group, label, ...spec(type), ...(help ? { help } : {}) });
const g = setting;
export const GLOBAL_PARAMS = whole(200, undefined, [
  g(34, 'Sound', 'MasterVolume', 'u'), g(5, 'Sound', 'Tuning', { min: 54, max: 74, format: (v) => String(v + 376), unit: ' Hz' }), g(6, 'Sound', 'Transpose', 'semi'),
  g(33, 'Audio in', 'Input Gain', count(4)), g(58, 'Audio in', 'Mix In to', list(['Main out', 'Sub out 1', 'Sub out 2', 'Inst.1 FX', 'Inst.2 FX', 'Inst.3 FX', 'Inst.4 FX', 'FX2 wet'])), g(59, 'Audio in', 'Mix Level', 'u'),
  g(24, 'MIDI', 'GlobalChn', { options: [[0, 'omni'], ...Array.from({ length: 16 }, (_, c) => [c + 1, String(c + 1)])] }),
  g(25, 'MIDI', 'SysEx ID', { min: 0, max: 126, input: 'number' }, 'If you chose a device ID on the Connect page, change it there too'),
  g(7, 'MIDI', 'Ctl. send', list(['off', 'Ctl', 'SysEx', 'Ctl+SysEx']), 'SysEx: this editor follows the panel'), g(8, 'MIDI', 'Ctl. receive', list(['off', 'on', 'MP-Bundle']), 'Controllers; changes made here are always taken'),
  g(57, 'MIDI', 'Rx PrgChg', PROGRAM, 'Nmb.+Bank: opening a sound here also shows its number on the unit'), g(74, 'MIDI', 'Tx PrgChg', PROGRAM),
  g(19, 'MIDI', 'Clock', list(['Internal', 'Send', 'Auto', 'Auto-Thru'])), g(15, 'MIDI', 'Arp. Send', 'onoff'),
  ...CTRL.map((label, i) => g(53 + i, 'Controllers', label, cc(53 + i, 'g'))),
  g(35, 'Multi: effect 2', 'FX2 (glb) link', list(['none', 'Inst.1', 'Inst.2', 'Inst.3', 'Inst.4']), 'Where instruments 5-16 get their effect from; none: the one here'),
  ...effect(36, true).map(([b, label, type, help]) => g(b, 'Multi: effect 2', label, type, help)),
  g(27, 'Display', 'PopupTime', { min: 1, max: 127, format: popup }), g(28, 'Display', 'LabelTime', { min: 0, max: 127, format: popup }), g(29, 'Display', 'Contrast', 'u'),
  g(26, KEYS, 'Local', 'onoff'), g(30, KEYS, 'On Velocity Curve', list([...CURVES, ...FIXED])), g(31, KEYS, 'Rel. Velocity Curve', list(['off', ...CURVES, ...FIXED])), g(32, KEYS, 'Pressure Curve', list(CURVES)),
  g(70, KEYS, 'Pedal/CV Offset', 's'), g(71, KEYS, 'Pedal/CV Gain', 'u'), g(72, KEYS, 'Pedal/CV Curve', 'u'), g(73, KEYS, 'Pedal/CV Ctrl.', list(['off', 'Volume', ...CTRL, 'F1 Cutoff', 'F2 Cutoff'])),
], 'g');
