// Polyend Synth: a patch as the editor's controls. Ten engines, each with a list of its own; a control shows only with its engine.
// Names, ranges, curves and texts are the unit's (polyend-synth-data.js, polyend-synth-protocol.js).
import * as X from './polyend-synth-protocol.js';

const HALF = X.POSITIONS / 2;
export const FULL_NAMES = { ACD: 'Acid', FAT: 'Supersaws', WAVS: 'Wavetable', VAP: 'Virtual analog', WTFM: 'Wavetable FM', PMD: 'Physical modelling', PHZ: 'Phase distortion', GRAIN: 'Granular', DWA: 'Sample player', DIRT: 'Shaped oscillator' };
export const engineLabel = (e) => `${e.name} (${FULL_NAMES[e.name]})`;
const HELP = {
  Sync: { LFO: 'On: the speed is a part of the tempo', Oscillator: 'Oscillator 2 starts again with each cycle of oscillator 1' },
  Retrigger: 'When the LFO starts again', 'Note Track': 'How much the note moves the cutoff', Type: 'LP low-pass, HP high-pass, BP band-pass; 12 or 24 dB',
  'Shape 1': { VAP: 'From triangle to saw to square' }, 'Shape 2': { VAP: 'From triangle to saw to square' }, 'Mix Env Amt': 'How much an envelope moves the mix. It is on no page of the Synth.',
};
const helpOf = (e, s) => { const h = HELP[s.name]; return typeof h === 'string' || !h ? h : h[s.group?.split(' ')[0]] ?? h[e.name]; };

// ------------------------------------------------------------------ the engine, the samples, the values
let waves = []; // the WAV files of the card that is open: paths from its Samples folder
export const setWaves = (list) => { waves = list; };
const init = X.initPatch;
/** Another engine: its own list from the start; the name stays. */
export function setEngine(d, id) { if (id !== d[0]) { const n = X.nameOf(d); d.set(init(id)); X.setName(d, n); } }
const engine = {
  key: 'engine', label: 'Engine', group: 'Patch', offset: 0, size: 1, relayout: true, options: X.ENGINES.map((e) => [e.id, engineLabel(e)]), get: (d) => X.engineOf(d).id, set: setEngine,
  help: 'A new engine starts with its own start values. Live changes reach the Synth only when the same engine plays there.',
};
const samples = [0, 1].map((k) => ({
  key: `sample${k}`, label: `Sample ${k + 1}`, group: 'Patch', offset: X.PATHS_AT, size: 1, options: [[0, 'None']], control: 'list', help: 'A WAV file in the Samples folder of the card. Open the card to choose from its files.',
  get: (d) => { const now = X.samplePath(d, k), i = waves.indexOf(now); return !now ? 0 : i >= 0 ? i + 1 : waves.length + 1; },
  set: (d, v) => { if (v !== waves.length + 1) X.setSamplePath(d, k, v ? waves[v - 1] ?? '' : ''); },
  dynamic: (d) => {
    const e = X.engineOf(d), now = X.samplePath(d, k), own = waves.map((w, i) => [i + 1, w]).filter(([, w]) => w.toUpperCase().startsWith(`${e.name}/`));
    return { hidden: k >= e.samples, label: e.samples > 1 ? `Sample ${k + 1}` : 'Sample', options: [[0, 'None'], ...(now && !waves.includes(now) ? [[waves.length + 1, now]] : []), ...own] };
  },
}));
/** The view of one of the unit's parameters: a list, whole numbers, or a knob along the unit's curve in 100 steps to a step of MIDI. */
function view(s, d, i) {
  if (s.list) return { options: s.list.map((t, k) => [k, t]), format: undefined };
  if (s.whole) return { min: s.lo, max: s.hi, format: (v) => X.showValue(s, v), parse: (t) => X.readValue(s, t) };
  const o = s.lo < 0 ? HALF : 0;
  return { min: -o, max: X.POSITIONS - o, format: (v) => { const now = X.valueOf(d, i); return X.showValue(s, stepOf(s, now) === v ? now : X.fromKnob(s, (v + o) / X.POSITIONS)); }, parse: (t) => { const v = X.readValue(s, t); return v == null ? null : X.stepFor(s, v) - o; } };
}
const stepOf = (s, v) => X.stepFor(s, v) - (s.lo < 0 ? HALF : 0);
const get = (d, i) => { const s = X.specOf(d, i), v = X.valueOf(d, i); return s.list || s.whole ? Math.round(v) : stepOf(s, v); };
function set(d, i, v) {
  const s = X.specOf(d, i), was = get(d, i);
  if (s.list || s.whole) { if (was !== v) X.setValue(d, i, v); } else if (was !== v) X.setValue(d, i, X.fromKnob(s, (v + (s.lo < 0 ? HALF : 0)) / X.POSITIONS));
  if (was !== v) for (const j of s.turns ?? []) X.setValue(d, j, X.specOf(d, j).def); // Sync turned: its frequency or ratio from the start value
}
const labels = new Map(); // engine -> the names in its groups, numbered where a group has one twice
for (const e of X.ENGINES) labels.set(e.id, e.specs.map((s) => { const same = e.specs.filter((x) => x.name === s.name && x.group === s.group); return same.length > 1 ? `${s.name} ${same.indexOf(s) + 1}` : s.name; }));
export const labelOf = (e, i) => labels.get(e.id)[i];
const param = (e, s) => {
  const i = s.index, base = view(s, X.initPatch(e.id), i), mod = s.group === 'Modulation';
  return {
    key: `${e.name.toLowerCase()}${i}`, label: labelOf(e, i), group: s.group ?? 'Oscillator', offset: 4 + 4 * i, size: 4, engine: e.id, spec: s, ...(base.options ? { options: base.options } : { control: 'knob', min: base.min, max: base.max, bipolar: s.lo < 0 }),
    get: (d) => get(d, i), set: (d, v) => set(d, i, v), relayout: Boolean(s.turns), help: helpOf(e, s),
    ...(mod && /^Src/.test(s.name) ? { lineStart: true, keepNext: true } : mod && /^Dest/.test(s.name) ? { keepNext: true } : {}),
    dynamic: (d) => {
      if (X.engineOf(d) !== e) return { hidden: true };
      const now = X.specOf(d, i), v = view(now, d, i);
      return now === s ? v : { label: now.name, options: undefined, control: undefined, min: undefined, max: undefined, format: undefined, parse: undefined, ...v };
    },
  };
};
const values = X.ENGINES.flatMap((e) => e.specs.filter((s) => s.name).map((s) => param(e, s)));

// ------------------------------------------------------------------ macros
const MACRO = ['Macro 1', 'Macro 2', 'Macro 3', 'Macro 4', 'Macro 5', 'Macro 6', 'Velocity', 'Pressure'];
const number = (t) => { const n = Number(String(t).replace(',', '.').replace(/[^0-9.+-]/g, '')); return String(t).trim() && Number.isFinite(n) ? n : null; };
const targets = new Map(X.ENGINES.map((e) => [e.id, [[X.NO_TARGET, 'None'], ...e.specs.filter((s) => s.name).map((s) => [s.index, `${s.group ?? 'Oscillator'}: ${labelOf(e, s.index)}`])]]));
const macros = MACRO.flatMap((group, k) => [
  ...(X.FIXED_MACROS[k] ? [] : [{ key: `m${k}bipolar`, label: 'Bipolar', group, section: 'macros', offset: X.MACROS_AT, size: 1, options: [[0, 'Off'], [1, 'On']], get: (d) => (X.isBipolar(d, k) ? 1 : 0), set: (d, v) => X.setBipolar(d, k, v), help: 'On: from -100 to 100 with the start in the middle' }]),
  ...Array.from({ length: X.ENTRIES }, (_, j) => [
    { key: `m${k}t${j}`, label: `Target ${j + 1}`, group, section: 'macros', offset: X.MACROS_AT, size: 1, control: 'list', options: targets.get(1), relayout: true, lineStart: true, keepNext: true, get: (d) => { const i = X.targetOf(d, k, j); return targets.get(X.engineOf(d).id).some((o) => o[0] === i) ? i : X.NO_TARGET; },
      set: (d, v) => X.setTarget(d, k, j, v, X.targetOf(d, k, j) === X.NO_TARGET ? 0.5 : X.amountOf(d, k, j)), dynamic: (d) => ({ options: targets.get(X.engineOf(d).id) }) },
    { key: `m${k}a${j}`, label: `Amount ${j + 1}`, group, section: 'macros', offset: X.MACROS_AT, size: 1, control: 'knob', bipolar: true, min: -200, max: 200, format: (v) => `${v} %`, parse: (t) => { const n = number(t); return n == null ? null : Math.max(-200, Math.min(200, Math.round(n))); },
      get: (d) => Math.round(100 * X.amountOf(d, k, j)), set: (d, v) => { if (Math.round(100 * X.amountOf(d, k, j)) !== v) X.setTarget(d, k, j, X.targetOf(d, k, j), v / 100); }, dynamic: (d) => ({ hidden: X.targetOf(d, k, j) === X.NO_TARGET }), help: '100 %: the whole range of the target' },
  ]).flat(),
]);
const inSound = (p) => ({ section: 'sound', ...p });
export const PARAMS = [...[engine, ...samples, ...values].map(inSound), ...macros];
export const SECTIONS = [{ key: 'sound', label: 'Sound' }, { key: 'macros', label: 'Macros' }];
const ORDER = ['Patch', 'Oscillator', 'Sample', 'Exciter', 'Resonator', 'Filter', 'Feedback', 'Amp envelope', 'Exciter envelope', 'Filter envelope', 'Aux envelope', 'LFO', 'LFO 1', 'LFO 2', 'Modulation'];
export const LAYOUT = [...ORDER, ...MACRO].map((group) => ({ group }));
export const MACRO_NAMES = MACRO.map((label, k) => ({ label, k })).filter(({ k }) => !X.FIXED_MACROS[k]);
export { init };
/** The parameter of a controller of the engine shown now, or null. */
export const byController = (d, n) => { const s = X.engineOf(d).byCc.get(n); return s && X.specOf(d, s.index) === s ? s : null; };
