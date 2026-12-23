// Waldorf Microwave (1), OS 2.00: the parameters of a sound, a multi and the settings. Every value's text is the one the
// unit's display shows (read from its own pages in the emulator), written out where the display shortens it.
// docs/devices/waldorf-microwave.md has the bytes.

import { named } from '../../core/model/memmap.js';
import { h, svg } from '../../core/ui/dom.js';
import { programList } from '../generic/program-list.js';
import { WAVETABLE_NAMES } from './waldorf-protein-data.js';
import { SOUND, INSTRUMENTS, instAt, slotName, POSITIONS, NO_WAVE, LAST_WAVE, soundCheck } from './waldorf-microwave-codec.js';

// the display's own words, for tests/waldorf-microwave.test.js
export const SCREEN = {
  sources: ['LFO 1', 'LFO 2', 'VolEnv', 'FltEnv', 'WavEnv', 'LfoEnv', 'Keytrk', 'Velcty', 'RelVel', 'Afttch', 'PolyPr', 'PitchB', 'ModWhl', 'SusPed', 'VolCtr', 'PanCtr',
    'Breath', 'Ctrl W', 'Ctrl X', 'Ctrl Y', 'Ctrl Z', 'max.', 'min.', 'MidClk'],
  temperaments: ['ln+', 'ln-', 'rn1', 'rn2', 'TT1', 'TT2', 'TT3', 'TT4', 'hmt'],
  curves: ['ln+', 'ln-', 'ex+', 'ex-', 'xf+', 'xf-', 'VT1', 'VT2', 'VT3', 'VT4'],
  glide: ['off', 'Gliss', 'Porta', 'MGliss', 'MPorta', 'FGliss', 'FPorta'],
  alloc: ['dynamic', 'retrig', 'l-retrig', 'h-retrig', 'sgl-trig', 'l-single', 'h-single'],
};
export const SOURCES = ['LFO 1', 'LFO 2', 'Volume envelope', 'Filter envelope', 'Wave envelope', 'LFO 1 envelope', 'Keytrack', 'Velocity', 'Release velocity', 'Aftertouch',
  'Poly pressure', 'Pitchbend', 'Mod wheel', 'Sustain pedal', 'Volume controller', 'Pan controller', 'Breath', 'Control W', 'Control X', 'Control Y', 'Control Z', 'Maximum', 'Minimum', 'MIDI clock'];
const ONOFF = named(['Off', 'On']);
const srcOpts = named(SOURCES);
const TEMPERAMENTS = named(['Equal', 'Equal, keys reversed', 'Slight random detune', 'More random detune', 'Tuning T1', 'Tuning T2', 'Tuning T3 (card)', 'Tuning T4 (card)', 'hmt']);
const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const keyName = (n) => `${KEYS[n % 12]}${Math.floor(n / 12) - 2}`;

const num = (n) => (v) => String(v).padStart(n, '0');
export const signed = (v) => (v - 64 > 0 ? `+${v - 64}` : String(v - 64));
const pan = (v) => (v === 64 ? 'Center' : v < 64 ? `L${64 - v}` : `R${v - 64}`);
const tableNo = (t) => `${t >= 32 && t < 44 ? 'I' : t >= 44 && t < 56 ? 'C' : 'R'}${num(2)(t + 1)}`;
/** A wavetable as the display names it: "R01 Resonant", "I33 User 1" (I the unit's own user tables, C the card's). */
export const tableLabel = (t) => `${tableNo(t)} ${WAVETABLE_NAMES[t].replace(/\s+/g, ' ').trim()}`;
const TABLES = WAVETABLE_NAMES.map((_, t) => [t, tableLabel(t)]);
const waveOpts = Array.from({ length: 64 }, (_, i) => [i, ['Triangle', 'Square', 'Sawtooth'][i - 61] ?? num(2)(i)]);

const TYPE = {
  u: { min: 0, max: 127 },
  s: { min: 0, max: 127, format: signed },
  src: { options: srcOpts },
  onoff: { options: ONOFF },
  oct: { options: [-2, -1, 0, 1, 2].map((o, i) => [16 * i, o > 0 ? `+${o}` : String(o)]) },
  semi: { options: Array.from({ length: 13 }, (_, i) => [8 * i, `${i} st`]) },
  bend: { min: 0, max: 12, format: (v) => `${v} st` },
  level8: { options: Array.from({ length: 8 }, (_, i) => [16 * i, String(i)]) },
  mod8: { options: Array.from({ length: 15 }, (_, i) => [8 * (i + 1), i > 7 ? `+${i - 7}` : String(i - 7)]) },
  steps: { options: Array.from({ length: 8 }, (_, i) => [i, i ? String(i) : 'Off']) },
  rate: { min: 1, max: 127 },
  shape: { options: named(['Sine', 'Triangle', 'Pulse', 'Random', 'Sample & hold']) },
  point: { options: Array.from({ length: 8 }, (_, i) => [i, String(i + 1)]) },
};

// [byte, label, type or spec, help]
const MOD1 = 'Mod 1: the source, scaled by the control, times the amount';
const osc = (b, n) => [
  [b, 'Octave', 'oct'], [b + 1, 'Semitone', 'semi'], [b + 2, 'Detune', 's'], [b + 3, 'Bend range', 'bend'], [b + 4, 'Pitch', { options: named(['Normal', 'Fixed']), help: 'Fixed: the same pitch on every key' }],
  [b + 5, 'Mod 1 source', 'src', MOD1], [b + 6, 'Mod 1 control', 'src', MOD1], [b + 7, 'Mod 1 amount', 's'], [b + 8, 'Mod 2 source', 'src'], [b + 9, 'Mod 2 amount', 's'],
  [b + 10, 'Mod 2 quantize', 'steps'], ...(n === 2 ? [[22, 'Link', 'onoff', 'On: oscillator 2 uses the modulations of oscillator 1']] : []),
];
const wav = (b, n) => [
  ...(n === 1 ? [[23, 'Wavetable', { options: TABLES, help: 'One table for both waves. R: in the unit, I: its user tables, C: on the card' }]] : []),
  [b, 'Startwave', { options: waveOpts }], [b + 1, 'Startsample', { min: 0, max: 127, format: (v) => (v ? String(v) : 'Free'), help: 'Free: the wave runs on; else it starts here on each note' }],
  [b + 2, 'Envelope amount', 's'], [b + 3, 'Envelope velocity', 's'], [b + 4, 'Keytrack', 's'],
  [b + 5, 'Mod 1 source', 'src', MOD1], [b + 6, 'Mod 1 control', 'src', MOD1], [b + 7, 'Mod 1 amount', 's'], [b + 8, 'Mod 2 source', 'src'], [b + 9, 'Mod 2 amount', 's'],
  [b + 10, 'Wave change', { options: named(['Stepped', 'Smooth']) }], ...(n === 2 ? [[47, 'Link', 'onoff', 'On: wave 2 uses the modulations of wave 1']] : []),
];
const mixer = (b, m) => [[b, 'Level', 'level8'], [m, 'Mod source', 'src'], [m + 1, 'Mod amount', 'mod8']];
const srcAmt = (b, name) => [[b, `${name} mod source`, 'src'], [b + 1, `${name} mod amount`, 's']];
const cutoffMods = (b) => [[b, 'Mod 1 source', 'src', MOD1], [b + 1, 'Mod 1 control', 'src', MOD1], [b + 2, 'Mod 1 amount', 's'], [b + 3, 'Mod 2 source', 'src'], [b + 4, 'Mod 2 amount', 's']];

const delayText = (v) => (v === 0 ? 'Off' : v === 1 ? 'Retrigger' : String(v - 1));
export const GROUPS = [
  ['osc', 'Oscillator 1', osc(0, 1)], ['osc', 'Oscillator 2', osc(11, 2)],
  ['wave', 'Wave 1', wav(24, 1)], ['wave', 'Wave 2', wav(36, 2)],
  ['mix', 'Wave 1 volume', mixer(48, 164)], ['mix', 'Wave 2 volume', mixer(49, 166)], ['mix', 'Noise volume', mixer(50, 168)],
  ['mix', 'Volume', [[51, 'Sound volume', 'u'], [52, 'Envelope amount', 's'], [53, 'Envelope velocity', 's'], [54, 'Keytrack', 's'], ...cutoffMods(55)]],
  ['filter', 'Filter', [[60, 'Cutoff', 'u'], [61, 'Resonance', 'u'], [62, 'Envelope amount', 's'], [63, 'Envelope velocity', 's'], [64, 'Keytrack', 's'], ...cutoffMods(65), ...srcAmt(70, 'Resonance')]],
  ['env', 'Volume envelope', [[72, 'Attack', 'u'], [73, 'Decay', 'u'], [74, 'Sustain', 'u'], [75, 'Release', 'u']]],
  ['env', 'Volume envelope modulation', [...srcAmt(76, 'Attack'), ...srcAmt(78, 'Decay'), ...srcAmt(80, 'Sustain'), ...srcAmt(82, 'Release')]],
  ['env', 'Filter envelope', [[85, 'Delay', 'u'], [86, 'Attack', 'u'], [87, 'Decay', 'u'], [88, 'Sustain', 'u'], [89, 'Release', 'u']]],
  ['env', 'Filter envelope modulation', [...srcAmt(90, 'Delay'), ...srcAmt(92, 'Attack'), ...srcAmt(94, 'Decay'), ...srcAmt(96, 'Sustain'), ...srcAmt(98, 'Release')]],
  ['wenv', 'Wave envelope', [
    ...Array.from({ length: 8 }, (_, i) => [[101 + 2 * i, `Time ${i + 1}`, 'u'], [102 + 2 * i, `Level ${i + 1}`, 'u']]).flat(),
    [121, 'Key off point', 'point', 'The last stage before the key is released: held there, or looped'], [122, 'Loop start', 'point', 'The loop runs between this stage and the key off point'], [123, 'Loop', 'onoff'], ...srcAmt(117, 'Time'), ...srcAmt(119, 'Level')]],
  ['lfo', 'LFO 1', [
    [124, 'Rate', 'rate'], [125, 'Shape', 'shape'], [126, 'Symmetry', 's'], [127, 'Humanize', 'steps', 'Random changes of the rate'], ...srcAmt(128, 'Rate'),
    [130, 'Level mod source', { options: srcOpts.slice(1) }], [131, 'Sync', 'onoff', 'On: one LFO phase for all notes. No effect while Delay is on'],
    [132, 'Delay', { min: 0, max: 127, format: delayText, help: 'Off: free running; Retrigger: starts with each note; 1-127: comes in later' }], [133, 'Attack', 'u'],
    [134, 'Decay', { min: 0, max: 127, format: (v) => (v ? String(v) : 'Off'), help: 'Off: stays until the key is released, then fades with the volume envelope' }]]],
  ['lfo', 'LFO 2', [[135, 'Rate', 'rate'], [136, 'Shape', 'shape'], [137, 'Symmetry', 's'], [138, 'Humanize', 'steps', 'Random changes of the rate'],
    [139, 'Phase shift', { min: 0, max: 90, format: (v) => (v ? `${2 * v}°` : 'Off'), help: 'Off: on its own; else it follows LFO 1, shifted by this much, and Rate has no effect' }]]],
  ['out', 'Panning', [[141, 'Panning', { min: 0, max: 127, format: pan }], ...srcAmt(142, 'Pan')]],
  ['out', 'Glide', [
    [144, 'Mode', { options: named(['Off', 'Glissando', 'Portamento', 'MIDI glissando', 'MIDI portamento', 'Fingered glissando', 'Fingered portamento']), help: 'Glissando moves in semitones. MIDI: switched by the portamento controller (65)' }],
    [145, 'Rate', 'u'], [146, 'Type', { options: named(['Time', 'Distance']), help: 'Time: every glide takes as long; Distance: a longer way takes longer' }]]],
  ['out', 'Tuning', [[147, 'Temperament', { options: TEMPERAMENTS, help: 'Shown as ln+, ln-, rn1, rn2, TT1-TT4, hmt. A multi uses its own instead' }]]],
];
export const SECTIONS = [['osc', 'Oscillators'], ['wave', 'Waves'], ['mix', 'Volumes'], ['filter', 'Filter'], ['env', 'Envelopes'], ['wenv', 'Wave envelope'], ['lfo', 'LFOs'], ['out', 'Pan, glide, tuning']]
  .map(([key, label]) => ({ key, label }));

const spec = (t) => (typeof t === 'string' ? TYPE[t] : t);
/** Bytes no page of the unit shows and no part of its sound uses, kept as they are. */
export const UNUSED = [35, 84, 100, 140, 170, 171, 172, 173, 174, 175, 176, 177, 178, SOUND - 1];
export const SOUND_PARAMS = [
  ...GROUPS.flatMap(([section, group, rows]) => rows.map(([offset, label, type, help]) => ({ key: `s${offset}`, offset, section, group, label, ...spec(type), ...(help ? { help } : {}) }))),
  ...Array.from({ length: 16 }, (_, i) => ({ key: `name${i + 1}`, offset: 148 + i, section: 'out', group: 'Name', label: `Character ${i + 1}`, min: 32, max: 122, hidden: true })),
  ...UNUSED.map((offset) => ({ key: `s${offset}`, offset, section: 'out', group: 'Not used', label: `Byte ${offset}`, min: 0, max: Math.max(1, soundCheck(offset)[1]), readOnly: true, hidden: true, generator: false })),
];

// ------------------------------------------------------------------ multi
const inst = [
  [0, 'Mode', { options: named(['Off', 'On', 'Solo']) }], [1, 'Channel', { options: Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]) }],
  [2, 'Sound', { ...programList({ object: 'sound', count: 128, label: slotName, slot: (v) => [v >> 6, v & 63] }), picks: true, help: 'C and D are on the card' }],
  [11, 'Volume', 'u'], [12, 'Panning', { min: 0, max: 127, format: pan }], [13, 'Pan modulation', { options: named(['Off', 'On', 'Inverted']) }],
  [14, 'Output', { options: named(['L+R', 'Out 1', 'Out 2', 'Out 3', 'Out 4']) }],
  [23, 'Allocation', { options: named(['Dynamic', 'Retrigger', 'Low note retrigger', 'High note retrigger', 'Single trigger', 'Low note single', 'High note single']), help: 'How notes take voices; the single modes play one note' }],
  [8, 'Transpose', { min: 0, max: 48, format: (v) => (v > 24 ? `+${v - 24}` : String(v - 24)), unit: ' st' }], [9, 'Detune', 's'], [10, 'Temperament', { options: TEMPERAMENTS }],
  [3, 'Key low', { min: 0, max: 127, format: keyName, control: 'list' }], [4, 'Key high', { min: 0, max: 127, format: keyName, control: 'list' }],
  [5, 'Velocity low', 'rate'], [6, 'Velocity high', 'rate'],
  [7, 'Velocity curve', { options: named(['Linear +', 'Linear -', 'Exponential +', 'Exponential -', 'Crossfade +', 'Crossfade -', 'Velocity T1', 'Velocity T2', 'Velocity T3 (card)', 'Velocity T4 (card)']) }],
  ...['Program change', 'Pitch wheel', 'Mod wheel', 'Aftertouch', 'Poly pressure', 'Volume', 'Panning', 'Sustain pedal'].map((l, i) => [15 + i, l, 'onoff', '', 'Receives']),
];
const groupOf = (o) => (o <= 2 || (o >= 11 && o <= 14) || o === 23 ? 'Part' : o >= 8 && o <= 10 ? 'Pitch' : 'Range and velocity');
const cc = (offset, label, prefix) => ({ key: `${prefix}${offset}`, offset, label, min: 0, max: 120, control: 'cc' });
const CTRL = ['Control W', 'Control X', 'Control Y', 'Control Z'];
export const MULTI_PARAMS = [
  { key: 'm0', offset: 0, section: 'common', group: 'Multi', label: 'Master volume', ...TYPE.u },
  { key: 'm5', offset: 5, section: 'common', group: 'Multi', label: 'Program change', options: named(['Multi', 'Sounds', 'Both']), help: 'What a program change picks: another multi, the sound of an instrument, or both. Shown as mul, ind, cmb' },
  { key: 'm6', offset: 6, section: 'common', group: 'Multi', label: 'Instruments', options: Array.from({ length: 8 }, (_, i) => [i, String(i + 1)]) },
  ...CTRL.map((l, i) => ({ ...cc(1 + i, l, 'm'), section: 'common', group: 'Controllers' })),
  ...[7, 8, 9].map((offset) => ({ key: `m${offset}`, offset, section: 'common', group: 'Not used', label: `Byte ${offset}`, min: 0, max: 127, readOnly: true, hidden: true })),
  ...Array.from({ length: 16 }, (_, i) => ({ key: `name${i + 1}`, offset: 10 + i, section: 'common', group: 'Name', label: `Character ${i + 1}`, min: 32, max: 122, hidden: true })),
  ...Array.from({ length: INSTRUMENTS }, (_, i) => [
    ...inst.map(([o, label, type, help, group]) => ({ key: `i${i}_${o}`, offset: instAt(i) + o, section: `inst${i}`, group: group || groupOf(o), label, ...spec(type), ...(help ? { help } : {}) })),
    { key: `i${i}_24`, offset: instAt(i) + 24, section: `inst${i}`, group: 'Not used', label: 'Byte 24', min: 0, max: 127, readOnly: true, hidden: true },
  ]).flat(),
];

// ------------------------------------------------------------------ settings: 18 global bytes, then the 4 of the device page
export const GLOBAL_PARAMS = [
  { offset: 0, group: 'Global', label: 'Master volume', ...TYPE.u },
  { offset: 1, group: 'Global', label: 'Stereo width', min: 0, max: 127, format: (v) => (v === 0 ? 'Mono' : v === 127 ? 'Full' : String(v)) },
  { offset: 2, group: 'Global', label: 'Master tune', ...TYPE.s },
  { offset: 3, group: 'MIDI', label: 'Receive channel', options: [[0, 'Omni'], ...Array.from({ length: 16 }, (_, i) => [i + 1, String(i + 1)])], help: 'Omni: program changes do not pick multis' },
  ...CTRL.map((label, i) => ({ ...cc(4 + i, label, 'g'), group: 'MIDI' })),
  ...['Program change', 'Pitch wheel', 'Mod wheel', 'Aftertouch', 'Poly pressure', 'Volume', 'Panning', 'Sustain pedal'].map((label, i) => ({ offset: 8 + i, group: 'Receives', label, options: ONOFF })),
  { offset: 16, group: 'MIDI', label: 'Program change maps', options: ONOFF, help: 'On: a program change goes through the maps (Program maps page)' },
  { offset: 17, group: 'MIDI', label: 'Program change shutdown', options: ONOFF, help: 'On: playing notes stop at a program change' },
  { offset: 18, group: 'Unit', label: 'MIDI overflow', options: named(['Off', 'On', 'Link']), help: 'For two units played as one. Link also sends every change on the panel: this editor follows it' },
  { offset: 19, group: 'Unit', label: 'MIDI Out = Thru', options: ONOFF, help: 'With MIDI overflow off' },
  { offset: 20, group: 'Unit', label: 'Device number', min: 0, max: 126, input: 'number', help: 'If you chose a device ID on the Connect page, change it there too' },
  { offset: 21, group: 'Unit', label: 'SysEx speed', options: named(['Fast', 'Slow']) },
].map((p) => ({ key: `g${p.offset}`, ...p }));

// ------------------------------------------------------------------ tables
export const TUNING_PARAMS = Array.from({ length: 128 }, (_, k) => {
  const at = { section: `o${Math.floor(k / 12)}`, group: `Keys ${keyName(12 * Math.floor(k / 12))}-${keyName(Math.min(127, 12 * Math.floor(k / 12) + 11))}` };
  return [
    { key: `k${k}`, offset: 2 * k, ...at, label: `${keyName(k)} plays`, min: 0, max: 127, format: keyName, control: 'list' },
    { key: `d${k}`, offset: 2 * k + 1, ...at, label: `${keyName(k)} detune`, ...TYPE.s },
  ];
}).flat();
export const TUNING_SECTIONS = Array.from({ length: 11 }, (_, o) => ({ key: `o${o}`, label: keyName(12 * o) }));
export const TUNING_LAYOUT = TUNING_SECTIONS.map((_, o) => ({
  group: TUNING_PARAMS[24 * o].group, wide: true,
  rows: Array.from({ length: Math.min(12, 128 - 12 * o) }, (_x, i) => ({ label: keyName(12 * o + i), keys: [`k${12 * o + i}`, `d${12 * o + i}`] })),
}));

const VEL_STEP = 32;
export const VELOCITY_PARAMS = [
  { key: 'v0', offset: 0, section: 'v0', group: 'Not used', label: 'Byte 0', min: 0, max: 127, readOnly: true, hidden: true },
  ...Array.from({ length: 127 }, (_, i) => {
    const s = Math.floor((i + 1) / VEL_STEP);
    return { key: `v${i + 1}`, offset: i + 1, section: `v${s}`, group: `Velocity ${Math.max(1, s * VEL_STEP)}-${s * VEL_STEP + 31}`, label: `${i + 1} plays`, ...TYPE.rate };
  }),
];
export const VELOCITY_SECTIONS = [0, 1, 2, 3].map((s) => ({ key: `v${s}`, label: `${Math.max(1, s * VEL_STEP)}-${s * VEL_STEP + 31}` }));

const mapPart = (at, prefix, object, what) => Array.from({ length: 128 }, (_, i) => ({
  key: `${prefix}${i}`, offset: at + i, section: `${prefix}${i >> 5}`, group: `${what} for program change ${32 * (i >> 5)}-${32 * (i >> 5) + 31}`, label: `PC ${i}`,
  ...programList({ object, count: 128, label: slotName, slot: (v) => [v >> 6, v & 63] }),
}));
export const MAP_PARAMS = [...mapPart(0, 's', 'sound', 'Sound'), ...mapPart(128, 'm', 'multi', 'Multi')];
export const MAP_SECTIONS = [['s', 'Sounds'], ['m', 'Multis']].flatMap(([p, l]) => [0, 1, 2, 3].map((k) => ({ key: `${p}${k}`, label: `${l} ${32 * k}-${32 * k + 31}` })));

// a user wavetable's 61 wave numbers, kept as 16-bit numbers (FFFF: none)
export const getPosition = (d, i) => { const v = (d[2 * i] << 8) | d[2 * i + 1]; return v > LAST_WAVE ? NO_WAVE : v; };
export const setPosition = (d, i, n) => { d[2 * i] = (n >> 8) & 255; d[2 * i + 1] = n & 255; };
export const positionList = (d) => Array.from({ length: POSITIONS }, (_, i) => getPosition(d, i));
export const positionData = (list) => { const d = new Uint8Array(2 * POSITIONS); for (let i = 0; i < POSITIONS; i++) setPosition(d, i, list[i] ?? NO_WAVE); return d; };
export const POSITION_PARAMS = Array.from({ length: POSITIONS }, (_, i) => ({
  key: `p${i}`, offset: 2 * i, size: 2, group: 'Waves', label: `Position ${num(2)(i)}`, input: 'number', min: i === 0 || i === POSITIONS - 1 ? 0 : NO_WAVE, max: LAST_WAVE,
  get: (d) => getPosition(d, i), set: (d, v) => setPosition(d, i, v),
}));

// ------------------------------------------------------------------ drawings
/** A line graph of values 0-127 over their places. */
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
