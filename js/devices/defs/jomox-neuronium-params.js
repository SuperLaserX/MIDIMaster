// The Resonator Neuronium's settings with its display's texts, from its OS 2.01; names as on its panel and in its menus. A preset
// is six blocks of 51 words, one per neuron (jomox-neuronium-memory.js). Cutoff, envelopes and notes have controllers; the rest
// has none (`QUIET`) and is heard after the memory went back.
import { programList } from '../generic/program-list.js';
import { readParam } from '../../core/model/memmap.js';
import { NEURONS, PRESETS, INPUT_AT, FM_AT, lo, hi, three } from './jomox-neuronium-memory.js';

export const list = (names) => names.map((n, i) => [i, n]);
const ON = list(['off', 'on']);
export const QUIET = 'Heard after Send changes.';
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const cc = (ctx, n, v) => [0xb0 | chOf(ctx), n, v & 127];

// ------------------------------------------------------------------ controller 88 presses the panel's keys
export const KEY = { menu: 0, s1: 2, s2: 3, s3: 4, s4: 5, exit: 7, envelope: 14 };
export const keys = (ctx, ...names) => names.map((k) => cc(ctx, 88, KEY[k]));
const HOME = ['exit', 'exit', 'exit', 'exit'];
/** Menu, Mid, Sys, then Dmp or Lod. Sys and OSU beside them deal with the operating system and are never pressed. */
export const dumpKeys = (ctx) => keys(ctx, ...HOME, 's3', 's4', 's2');
export const loadKeys = (ctx) => keys(ctx, ...HOME, 's3', 's4', 's3');
export const homeKeys = (ctx) => keys(ctx, ...HOME);
/** Seq, Seq: its sequencer on, or off. */
export const seqKeys = (ctx) => keys(ctx, ...HOME, 's2', 's1');
/** An envelope stage's page, from any place on the panel: exit first, so that a softkey can never mean "Store: yes". */
const stageKeys = (ctx, i) => keys(ctx, 'exit', 'envelope', `s${i + 1}`);

// ------------------------------------------------------------------ a neuron
/** A knob's byte as the unit shows it, 0-127; it keeps half steps. */
export const half = (v) => `${v >> 1}${v & 1 ? '.5' : ''}`;
const KNOB = { min: 0, max: 255, format: half, parse: (t) => { const x = Number(String(t).trim().replace(',', '.')); return Number.isFinite(x) ? Math.round(x * 2) : null; } };
const RAW = { min: 0, max: 255, format: three };
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (n) => `${NOTES[n % 12]}${Math.floor(n / 12) - 2}`;
export const NOTE_MIN = 12, NOTE_MAX = 85;
export const STAGES = [['a', 'ATT', 47], ['d', 'DEC', 48], ['s', 'SUS', 49], ['r', 'REL', 50]];
/** The control part of the cutoff sequence, in its order; the meanings are the manual's. */
export const CONTROL = [
  ['LaSC', 'The last step of the cutoff sequence'], ['RevC', 'Over 8: the cutoff sequence runs backwards'], ['PMoC', 'By the manual without use'], ['NoAv', 'By the manual without use'],
  ['VolG', 'Volume of the GECO wave'], ['ModG', 'The wave model. By the manual: physical modelling first, PCM Dad, PCM Mom, noise, PCM both, rectangle, triangle, sawtooth last. Which of the 16 numbers is which was not checked.'],
  ['LaSG', 'The last step of the GECO sequence'], ['RevG', 'Over 8: the GECO sequence runs backwards. By the manual there is also a value that lets Mom and Dad select the wave model.'],
];
const flag = (n, s, bit) => { const at = (s & 1 ? lo : hi)(n, 37 + (s >> 1)); return { offset: at, options: ON, control: 'switch', get: (d) => d[at] >> bit & 1, set: (d, v) => { d[at] = d[at] & ~(1 << bit) & 255 | v << bit; } }; };
const steps = (make) => Array.from({ length: 16 }, (_, s) => make(s));
/** Groups of a neuron. */
export const G = { main: 'Neuron', env: 'Envelope', input: 'Net Input', fm: 'Net FM', geco: 'GECO steps', cutoff: 'Cutoff steps', control: 'Control' };
const neuron = (n) => {
  const k = `n${n + 1}`, g = (name) => `${G[name]} ${n + 1}`;
  const self = (i) => (i === n ? ' (itself)' : '');
  return [
    { group: g('main'), key: `${k}.cutoff`, label: 'Cutoff', offset: lo(n, 12), ...KNOB, cc: 14 + n, send: (v, ctx) => cc(ctx, 14 + n, v >> 1) },
    { group: g('main'), key: `${k}.note`, label: 'Note', offset: hi(n, 12), min: NOTE_MIN, max: NOTE_MAX, format: noteName, parse: (t) => { const m = /^\s*([a-g]#?)(-?\d+)\s*$/i.exec(t); return m ? NOTES.indexOf(m[1].toUpperCase()) + 12 * (Number(m[2]) + 2) : Number(t); }, cc: 116 + n,
      send: (v, ctx) => (v >= 48 && v < 80 ? cc(ctx, 116 + n, v - 48 << 2) : null), help: `Its pitch until a key plays it. C2 to G4 are heard at once, the others after Send changes.` },
    { group: g('main'), key: `${k}.partner`, label: 'Partner', offset: hi(n, 45), options: [[0, '-'], ...Array.from({ length: NEURONS }, (_, i) => [i + 1, `Neuron ${i + 1}`])], help: `Stimulus Recombination: the neuron it mates with. ${QUIET}` },
    { group: g('main'), key: `${k}.recomb`, label: 'Recombination', offset: lo(n, 45), options: [[0, 'off'], ...Array.from({ length: 16 }, (_, i) => [i + 1, three(i + 1)])], get: (d) => { const v = d[lo(n, 45)]; return v < 9 ? 0 : (v >> 4) + 1; },
      set: (d, v) => { d[lo(n, 45)] = v ? v - 1 << 4 | 12 : 0; }, help: `Mates every so many bars, while Rcm is on in the Seq menu. ${QUIET}` },
    ...STAGES.map(([s, label, w], i) => ({ group: g('env'), key: `${k}.${s}`, label, offset: lo(n, w), ...KNOB, ...(i ? {} : { get: (d) => 255 - d[lo(n, w)], set: (d, v) => { d[lo(n, w)] = 255 - v; } }), cc: 100 + n, send: (v, ctx) => [...stageKeys(ctx, i), cc(ctx, 100 + n, v >> 1)],
      ...(n === 3 && !i ? { help: 'Turned on the unit itself, it is stored as the attack of neuron 1: a fault of its OS.' } : n === 1 && i === 3 ? { help: 'On key up the unit uses the release of neuron 3: a fault of its OS.' } : {}) })),
    ...Array.from({ length: NEURONS }, (_, i) => ({ group: g('input'), key: `${k}.in${i + 1}`, label: `From ${i + 1}${self(i)}`, offset: lo(n, INPUT_AT[i]), min: 0, max: 255, format: (v) => (v > 128 ? `+${v - 128}` : String(v - 128)), parse: (t) => Number(t) + 128, help: `Below 0: inverted. ${QUIET}` })),
    ...Array.from({ length: NEURONS }, (_, i) => ({ group: g('fm'), key: `${k}.fm${i + 1}`, label: `From ${i + 1}${self(i)}`, offset: lo(n, FM_AT[i]), ...RAW, help: `Moves the filter of this neuron. ${QUIET}` })),
    ...steps((s) => ({ group: g('geco'), key: `${k}.mom${s + 1}`, label: `Mom Step ${s + 1}`, offset: lo(n, 13 + s), ...RAW })),
    ...steps((s) => ({ group: g('geco'), key: `${k}.dad${s + 1}`, label: `Dad Step ${s + 1}`, offset: hi(n, 13 + s), ...RAW })),
    ...steps((s) => ({ group: g('geco'), key: `${k}.gon${s + 1}`, label: `Stp Step ${s + 1}`, ...flag(n, s, 0) })),
    ...steps((s) => ({ group: g('cutoff'), key: `${k}.cut${s + 1}`, label: `Val Step ${s + 1}`, offset: (s & 1 ? lo : hi)(n, 29 + (s >> 1)), ...RAW })),
    ...steps((s) => ({ group: g('cutoff'), key: `${k}.con${s + 1}`, label: `Stp Step ${s + 1}`, ...flag(n, s, 1) })),
    ...CONTROL.map(([label, help], c) => ({ group: g('control'), key: `${k}.${label}`, label, offset: lo(n, 37 + c), size: 2, options: Array.from({ length: 16 }, (_, i) => [i, three(i + 1)]), help: `${help}. ${QUIET}`.replace('..', '.'),
      get: (d) => d[lo(n, 37 + c)] >> 4, set: (d, v) => { for (const at of [lo(n, 37 + c), hi(n, 37 + c)]) d[at] = d[at] & 15 | v << 4; } })),
  ].map((p) => ({ ...p, section: k }));
};

// ------------------------------------------------------------------ for all neurons: word 46 of the first
const VIEW = 'Stimulus Edit page', MUT = 'Mutation';
const bit = (group, key, label, at, options, help) => ({ section: 'all', group, key, label, offset: lo(0, 46), options, ...(options === ON ? { control: 'switch' } : {}), get: (d) => d[lo(0, 46)] >> at & 1, set: (d, v) => { d[lo(0, 46)] = d[lo(0, 46)] & ~(1 << at) & 255 | v << at; }, help });
export const PARAMS = [
  ...Array.from({ length: NEURONS }, (_, n) => neuron(n)).flat(),
  bit(MUT, 'mut', 'Mut', 6, ON, `Mutation. ${QUIET}`), bit(MUT, 'rcm', 'RcM', 5, ON, `Which of the two ways neurons mate. The manual names averaging and replacing, not which is which. ${QUIET}`), bit(MUT, 'mta', 'MtA', 4, ON, `The manual does not say what it does. ${QUIET}`),
  { section: 'all', group: MUT, key: 'every', label: 'Every', offset: hi(0, 46), options: [[0, 'none'], ...Array.from({ length: 15 }, (_, i) => [i + 1, `${three(i + 1)} bars`])], get: (d) => d[hi(0, 46)] & 15, set: (d, v) => { d[hi(0, 46)] = v; }, help: `The number on the Recombination page. ${QUIET}` },
  bit(VIEW, 'view.layer', 'Layer', 0, list(['GCO', 'CuS'])), bit(VIEW, 'view.dna', 'String', 1, list(['Mom', 'Dad'])), bit(VIEW, 'view.bars', 'Display', 2, list(['Bar', 'Bin'])), bit(VIEW, 'view.input', 'Input', 3, list(['Val', 'Stp'])),
];
export const SECTIONS = [...Array.from({ length: NEURONS }, (_, n) => ({ key: `n${n + 1}`, label: `Neuron ${n + 1}` })), { key: 'all', label: 'Mutation' }];
export const LAYOUT = [...Array.from({ length: NEURONS }, (_, n) => ['main', 'env', 'input', 'fm', 'geco', 'cutoff', 'control'].map((g) => ({ group: `${G[g]} ${n + 1}` }))).flat(), { group: MUT }, { group: VIEW }];
export const GROUP_INFO = Object.fromEntries([
  ...Array.from({ length: NEURONS }, (_, n) => [
    [`${G.input} ${n + 1}`, { note: `What reaches neuron ${n + 1}: the level of each neuron, -128 to 127.` }],
    [`${G.fm} ${n + 1}`, { note: `How far each neuron moves the filter of neuron ${n + 1}, 0 to 255.` }],
    [`${G.geco} ${n + 1}`, { note: `Mom and Dad: a number from 0 to 255 for each step, part of the wave. Stp: the step sounds. Played while Seq and GCO are on in the Seq menu. ${QUIET}`, steps: { lanes: { Mom: 'Mom', Dad: 'Dad', Stp: 'Stp' }, end: `n${n + 1}.LaSG` }, wide: true }],
    [`${G.cutoff} ${n + 1}`, { note: `Val: the filter's cutoff at each step, 0 to 255. Stp off: the step keeps the one before. Played while Seq and Cut are on in the Seq menu. ${QUIET}`, steps: { lanes: { Val: 'Val', Stp: 'Stp' }, end: `n${n + 1}.LaSC` }, wide: true }],
  ]).flat(),
  [VIEW, { note: 'How that page opens on the unit. No effect on the sound.' }],
]);

/** What a preset can say through controllers, for the preset that is chosen on the unit. */
export const liveControllers = (d, ctx) => {
  const P = (k) => PARAMS.find((p) => p.key === k), at = (n, k) => readParam(d, P(`n${n + 1}.${k}`)), all = Array.from({ length: NEURONS }, (_, n) => n);
  return [...all.map((n) => P(`n${n + 1}.cutoff`).send(at(n, 'cutoff'), ctx)), ...all.map((n) => P(`n${n + 1}.note`).send(at(n, 'note'), ctx)).filter(Boolean),
    ...STAGES.flatMap(([s], i) => [...stageKeys(ctx, i), ...all.map((n) => cc(ctx, 100 + n, at(n, s) >> 1))]), ...homeKeys(ctx)];
};

// ------------------------------------------------------------------ the settings, as read
const set = (group, key, label, at, more) => ({ group, key, label, offset: at, readOnly: true, ...more });
const sw = (group, key, label, at, shift) => set(group, key, label, at, { shift, bits: 1, options: ON });
const CHANNELS = { bits: 4, options: Array.from({ length: 16 }, (_, i) => [i, three(i + 1)]) };
/** Read only: as the display writes it. */
const shown = (format) => ({ options: Array.from({ length: 256 }, (_, v) => [v, format(v)]) });
export const SETTINGS_PARAMS = [
  set('MIDI', 'rx', 'RxC', 2, CHANNELS), set('MIDI', 'tx', 'TxC', 3, CHANNELS),
  sw('MIDI', 'prc', 'PrC', 11, 0), sw('MIDI', 'aft', 'Aft', 11, 2), sw('MIDI', 'pit', 'Pit', 11, 1), sw('MIDI', 'cc', 'CC', 11, 3),
  sw('Sequencer', 'seq', 'Seq', 0, 7), sw('Sequencer', 'cut', 'Cut', 0, 0), sw('Sequencer', 'gco', 'GCO', 0, 1), sw('Sequencer', 'rcmOn', 'Rcm', 0, 2),
  sw('Sequencer', 'uni', 'Uni', 0, 5), sw('Sequencer', 'syn', 'Syn', 0, 4), set('Sequencer', 'div', 'Div', 1, shown((v) => three(v + 1))), set('Sequencer', 'bpm', 'BPM', 5, shown((v) => three(v + 38))),
  set('Unit', 'preset', 'Preset', 10, { control: 'select', ...programList({ object: 'preset', count: PRESETS, label: three, slot: (i) => [0, i] }) }), set('Unit', 'volume', 'Volume', 9, shown(half)), set('Unit', 'lcd', 'LCD', 8, shown(three)),
];
