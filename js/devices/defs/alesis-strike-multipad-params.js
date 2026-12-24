// Alesis Strike MultiPad: every value of a kit with the display's own texts (alesis-strike-multipad-data.js, run from the unit's OS).
// Values the unit keeps in the file without a page for them (docs/devices/alesis-strike-multipad.md) stay as they were read.
import * as D from './alesis-strike-multipad-data.js';
import * as F from './alesis-strike-multipad-files.js';

const { u16, put16 } = F;
const o = (list) => ({ options: list.map((t, i) => [i, t]) }), h = (spec, help) => ({ ...spec, help });
const range = (min, max, format) => ({ min, max, ...(format ? { format } : {}) }), offAt0 = (v) => (v ? String(v) : 'Off'), onOff = { ...o(['Off', 'On']), control: 'switch' };
const clamp = (v, a, b) => Math.max(a, Math.min(b, Math.round(v)));

// ---------------------------------------------------------------- the waves: named by the lists of the drive
let names = new Map(), groups = [];
const own = (n) => `${String(Math.floor(n / 100)).padStart(3, '0')}/${String(n % 100).padStart(2, '0')}`; // folder and file under WAV/DATA
export function setWaves({ waves = [], groups: g = [] } = {}) {
  names = new Map(waves.map(([n, shown, name]) => [n, { name, text: `${shown == null ? own(n) : String(shown).padStart(4, '0')} ${name}`.trim() }]));
  const placed = new Set(g.flatMap(([, l]) => l)), rest = [...names.keys()].filter((n) => !placed.has(n));
  groups = [...g, ...(rest.length ? [['Other', rest]] : [])].map(([t, l]) => [t, l.filter((n) => names.has(n))]).filter(([, l]) => l.length);
}
export const hasWaves = () => names.size > 0;
export const waveGroups = () => groups.map(([t, l]) => [t, l.map((n) => [n, names.get(n).name])]);
export const waveName = (n) => names.get(n)?.name ?? '';
export const waveText = (n) => (n === F.NO_WAVE ? 'NULL' : names.get(n)?.text ?? `Wave ${own(n)}`);
const waveOptions = (list, now) => { const l = [[F.NO_WAVE, 'NULL'], ...list.map((n) => [n, waveText(n)])]; return l.some(([n]) => n === now) ? l : [...l, [now, waveText(now)]]; };
const everything = () => groups.flatMap(([, l]) => l);
const groupOf = (n) => groups.findIndex(([, l]) => l.includes(n));

// ---------------------------------------------------------------- one wave of a pad
const mode = (d, p, w) => d[F.waveAt(p, w) + 0x11], loops = (d, p, w) => mode(d, p, w) === 2;
/** The playback mode, with what the unit changes along with it. */
export function setMode(d, p, w, v) {
  const a = F.waveAt(p, w), b = F.waveAt(p, 1 - w);
  if (v >= 4) { d[a + 0x11] = v; d[b + 0x11] = v; } else { d[a + 0x11] = v; if (d[b + 0x11] >= 4) d[b + 0x11] = 0; }
  const first = F.waveAt(p, 0); if (d[first + 0x11] !== 1 && d[first + 0x11] !== 2) d[first + 5] = 0;
  for (const x of [0, 1]) if (loops(d, p, x)) d[F.waveAt(p, x) + 0x1d] = 0;
}
/** [key, label, offset, spec, when shown, how it is set] */
const WAVE_ROWS = [
  ['mode', 'Playback Mode', 0x11, h({ options: D.PLAYBACK }, 'RoundRobin, Hi-hat and FS1 to FS4 are for both waves of the pad'), null, setMode],
  ['poly', 'Poly/Mono', 0x1d, h(o(['Mono', 'Poly']), 'Mono: a new hit cuts the last one off. A Loop is always Mono'), (d, p, w) => !loops(d, p, w)],
  ['click', 'Start Click', 5, h(onOff, 'The first hit starts the click as well'), (d, p) => mode(d, p, 0) === 1 || mode(d, p, 0) === 2],
  ['volume', 'Volume', 9, range(0, 100)],
  ['pan', 'Pan', 0x0d, range(0, 30, (v) => D.PANS[v] ?? String(v))],
  ['fadein', 'Fade In', 0x21, h(range(0, 100, (v) => (v ? `${v}%` : 'Off')), 'Part of the wave. Fade In and Fade Out share 100%'), null, (d, p, w, v) => { const a = F.waveAt(p, w); d[a + 0x21] = Math.min(v, 100 - d[a + 0x25]); }],
  ['fadeout', 'Fade Out', 0x25, h(range(0, 100, (v) => (v ? `${v}%` : 'Off')), 'Part of the wave. Fade In and Fade Out share 100%'), null, (d, p, w, v) => { const a = F.waveAt(p, w); d[a + 0x25] = Math.min(v, 100 - d[a + 0x21]); }],
  ['vhi', 'Velocity High', 3, h(range(1, 127), 'The hardest hit that plays this wave'), null, (d, p, w, v) => { const a = F.waveAt(p, w); d[a + 3] = Math.max(v, d[a + 2] + 1); }],
  ['vlo', 'Velocity Low', 2, h(range(0, 126), 'The softest hit that plays this wave'), null, (d, p, w, v) => { const a = F.waveAt(p, w); d[a + 2] = Math.min(v, d[a + 3] - 1); }],
  ['prio', 'Prior', 0x29, h(o(D.PRIORITIES), 'Which waves stay when too many play at once')],
];

// ---------------------------------------------------------------- a pad
const surface = (p) => p < 9, trigger = (p) => p < 9 || (p >= 11 && p <= 15);
function setSync(d, p, group) {
  const a = F.padAt(p); d[a + 0x10] = group; if (!group) return;
  const other = F.PAD_LIST.find(([q]) => q !== p && d[F.padAt(q) + 0x10] === group); if (other) d[a + 0x11] = d[F.padAt(other[0]) + 0x11];
  if (d[a + 0x11] === 3 && together(d, group) > 9) d[a + 0x10] = 0;
}
const together = (d, group) => F.PAD_LIST.filter(([q]) => d[F.padAt(q) + 0x10] === group).length;
function setSyncMode(d, p, v) {
  const g = d[F.padAt(p) + 0x10]; if (g && v === 3 && together(d, g) > 9) return;
  for (const [q] of F.PAD_LIST) if (q === p || (g && d[F.padAt(q) + 0x10] === g)) d[F.padAt(q) + 0x11] = v;
}
/** [key, label, group, offset, spec, when shown, how it is set] */
const PAD_ROWS = [
  ['output', 'Audio Output', 'Playing', 0x39, h(o(D.OUTPUTS), 'FX1 to FX3 send the pad through a kit effect')],
  ['fx', 'Kit FX Level', 'Playing', 0x55, h(range(0, 127), 'How much of the pad goes to the kit effect selected as its output')],
  ['note', 'MIDI Note', 'Playing', 0x29, { options: D.NOTE_NAMES.map((t, i) => [i, t]), note: true, help: 'The note this pad sends and is played by' }],
  ['fixed', 'Fixed Level', 'Playing', 0x3d, h(range(0, 127, offAt0), 'Every hit counts as this strong')],
  ['ctrl', 'Mode', 'Playing', 0x4d, h(o(D.FUNCTIONS), 'What a hit does besides playing. A function switches Sound off'), null, (d, p, v) => { d[F.padAt(p) + 0x4d] = v; d[F.padAt(p) + 5] = v ? 0 : 1; }],
  ['sound', 'Sound', 'Playing', 5, h(onOff, 'A pad with a function can play its waves as well')],
  ['sync', 'Sync Group', 'Playing', 0x10, h(range(0, 16, offAt0), 'Pads of one group act together, as Sync Mode says'), null, setSync],
  ['syncmode', 'Sync Mode', 'Playing', 0x11, h(o(D.SYNC_MODES), 'For the whole group. Together takes up to nine pads'), (d, p) => d[F.padAt(p) + 0x10] > 0, setSyncMode],
  ['sens', 'Sensitivity', 'Trigger', 0x41, range(1, 32), (_d, p) => trigger(p)],
  ['thres', 'Threshold', 'Trigger', 0x45, h(range(0, 32), 'Weaker hits do not play'), (_d, p) => trigger(p)],
  ['curve', 'Curve', 'Trigger', 0x49, h(o(D.CURVES), 'How the strength of a hit becomes loudness'), (_d, p) => trigger(p)],
  ['playcolor', 'Play Color', 'Lights', 8, h(o(D.COLORS), 'While the pad plays'), (_d, p) => surface(p)],
  ['playmode', 'Play Mode', 'Lights', 9, o(D.PLAY_LIGHTS), (_d, p) => surface(p)],
  ['playbeat', 'Play Beat', 'Lights', 10, h(o(D.BEATS), 'For the BPM modes'), (d, p) => surface(p) && d[F.padAt(p) + 9] >= 5],
  ['stopcolor', 'Stop Color', 'Lights', 12, h(o(D.COLORS), 'While the pad is silent'), (_d, p) => surface(p)],
  ['stopmode', 'Stop Mode', 'Lights', 13, o(D.STOP_LIGHTS), (_d, p) => surface(p)],
  ['stopbeat', 'Stop Beat', 'Lights', 14, h(o(D.BEATS), 'For the BPM modes'), (d, p) => surface(p) && d[F.padAt(p) + 13] >= 4],
];

// ---------------------------------------------------------------- the kit's own values
const KIT_ROWS = [
  ['level', 'Kit Level', 'Kit', 0x0c, range(0, 100)],
  ['tempo', 'Kit Tempo', 'Kit', 0x10, { min: 300, max: 2800, size: 2, format: (v) => (v / 10).toFixed(1) }],
  ['time', 'Time Sig', 'Kit', 0xf0, { ...o(D.TIME_SIGNATURES), size: 2 }],
  ['logocolor', 'Logo Color', 'Logo light', 0xf4, o(D.COLORS)],
  ['logomode', 'Logo Mode', 'Logo light', 0xf5, o(D.LOGO_LIGHTS)],
  ['logobeat', 'Logo Beat', 'Logo light', 0xf6, h(o(D.BEATS), 'For BPM Pulse'), (d) => d[0xf5] === 5],
];

// ---------------------------------------------------------------- effects
const pct = (v) => `${Math.floor((v * 1000 + 768) / 1280)}%`;
/** A row of SPECS as a parameter's shape, and what one step is worth in the file. */
export function shapeOf(i) {
  const s = D.SPECS[i];
  if (s[0] === '=') return { shape: { options: s[1] }, step: 1 };
  if (s[0] === '%') return { shape: { min: s[1], max: s[2], format: pct }, step: 1 };
  const [min, max, step, div, dec, unit, zero, plus] = s;
  return { shape: { min, max, format: (v) => `${plus && v > zero ? '+' : ''}${((v - zero) / div).toFixed(dec)}${unit}` }, step };
}
// where the editor starts a value when an effect is chosen: its own plain settings, by the value's name
const START = { Time: 0.05, Diffuse: 0.8, 'HPF Freq': 0.01, 'LPF Freq': 0.4, 'Hi-damp': 0.5, Freq: 0.03, Depth: 0.5, PhaseDif: 0.75, 'Dry/Wet': 0.3, Step: 0.1, Reson: 0.1, Cutoff: 0.5, Sens: 0.5, Drive: 0.4, 'Lo-cut': 0.4, Output: 0.5, PreLPF: 1, Rate: 0.05, 'Loop len': 0.5, 'Loop vol': 0.8, 'Am Dep': 0.5, 'AM Dep': 0.5, 'Pm Dep': 0, 'PM Dep': 0, 'Hi-cut': 0.4, 'Low Freq': 0.04, 'Mid Freq': 0.06, 'High Freq': 0.43, 'Mid Q': 0.075, Thres: 0.7, Attack: 0.03, Release: 0.2, Ratio: 0.1, 'S-rate': 0.15, 'Rt Sync': 1, Speed: 0.4 };
function startOf(label, spec) {
  const { shape, step } = shapeOf(spec), min = shape.options ? shape.options[0][0] : shape.min, max = shape.options ? shape.options.at(-1)[0] : shape.max;
  return clamp(min + (max - min) * (START[label] ?? (/Gain|gain|Feedback|Pitch|Cent/.test(label) ? 0.5 : 0)), min, max) * step;
}
const starts = (d, at, rows) => { for (let i = 0; i < 22; i++) put16(d, at + 2 * i, 0); for (const [label, w, spec, fixed] of rows) if (!fixed) put16(d, at + 2 * w, startOf(label, spec)); };
const typeRows = (list, first, n) => list.slice(first, first + n).map(([t], i) => [first + i, t]);
/** The values of a block: one parameter for each value any of its types has, shown while such a type is chosen. */
function blockParams({ key, group, section, words, list, first = 0, count, typeAt, shown = () => true }) {
  const seen = new Map();
  for (let t = first; t < first + count; t++) for (const [label, w, spec, fixed, only] of list[t][1]) { if (fixed) continue; const k = `${label}|${w}|${spec}`; if (!seen.has(k)) seen.set(k, { label, w, spec, only, types: new Set() }); seen.get(k).types.add(t); }
  return [...seen.values()].map(({ label, w, spec, only, types }) => {
    const { shape, step } = shapeOf(spec), at = words + 2 * w, min = shape.options ? shape.options[0][0] : shape.min, max = shape.options ? shape.options.at(-1)[0] : shape.max;
    return {
      key: `${key}.${label.toLowerCase().replace(/[^a-z0-9]+/g, '')}.${w}.${spec}`, label, group, section, offset: at, ...shape,
      ...(shape.options && shape.options[1]?.[1] === 'ON' ? { control: 'switch', relayout: true } : {}),
      get: (d) => clamp(u16(d, at) / step, min, max), set: (d, v) => put16(d, at, clamp(v, min, max) * step),
      dynamic: (d) => ({ hidden: !types.has(d[typeAt]) || !shown(d) || (only ? u16(d, words + 2 * only[0]) !== only[1] : false) }),
    };
  });
}
const byte = (key, label, group, section, at, spec, more = {}) => ({ key, label, group, section, offset: at, ...spec, get: (d) => d[at], set: (d, v) => { d[at] = v; }, ...more });
function effectParams() {
  const kit = F.FX_AT.flatMap((at, n) => {
    const key = `fx${n + 1}`, group = `FX ${n + 1}`;
    return [byte(`${key}.on`, 'On', group, 'fx', at, onOff),
      byte(`${key}.type`, 'Type', group, 'fx', at + 1, { options: typeRows(D.KIT_EFFECTS, 0, 28) }, { relayout: true, set: (d, v) => { if (d[at + 1] !== v) starts(d, at + 2, D.KIT_EFFECTS[v][1]); d[at + 1] = v; } }),
      ...blockParams({ key, group, section: 'fx', words: at + 2, list: D.KIT_EFFECTS, count: 28, typeAt: at + 1 })];
  });
  const M = D.MASTER_EFFECTS, master = (key, group, at, first, count, own) => {
    const mark = at + 4 + 2 * F.MARK_WORD, marked = (d) => u16(d, mark) === F.MARK, fill = (d) => starts(d, at + 4, M[d[at + 2]]?.[1] ?? []);
    return [byte(`${key}.on`, 'On', group, 'master', at, onOff),
      byte(`${key}.type`, 'Type', group, 'master', at + 2, { options: typeRows(M, first, count) }, { relayout: true, set: (d, v) => { const other = d[at + 2] !== v; d[at + 2] = v; if (other && !own) fill(d); } }),
      ...(own ? [{ key: `${key}.own`, label: 'Values', group, section: 'master', offset: mark, options: [[0, 'Of the type'], [1, 'Set here']], relayout: true, help: 'Of the type: the MultiPad uses the values that belong to the type', dynamic: (d) => ({ hidden: d[at + 2] === 45 }), get: (d) => (marked(d) ? 1 : 0), set: (d, v) => { if (v && !marked(d)) { fill(d); put16(d, mark, F.MARK); } else if (!v) put16(d, mark, 0); } }] : []),
      ...blockParams({ key, group, section: 'master', words: at + 4, list: M, first, count, typeAt: at + 2, shown: own ? marked : undefined })];
  };
  return [...kit, ...master('mfx', 'Master FX', F.MFX_AT, 0, 39, false), ...master('comp', 'Compressor', F.COMP_AT, 45, 2, true), ...master('eq', 'Equalizer', F.EQ_AT, 39, 6, true)];
}

// ---------------------------------------------------------------- what the FX knobs turn
const TARGETS = ['MFX', 'FX 1', 'FX 2', 'FX 3', 'PAD wave A', 'PAD wave B', 'PAD Fx level'];
const knobTypes = (t) => (t === 0 ? D.MASTER_EFFECTS.map(([n], i) => [i, i >= 45 ? `COMP ${n}` : i >= 39 ? `EQ ${n}` : n]) : t <= 3 ? D.KIT_EFFECTS.map(([n], i) => [i, n]) : [[0, 'PAD']]);
const knobValues = (t, y) => (t >= 4 ? (t === 6 ? ['Fx level'] : ['Volume', 'Pan']) : ((t === 0 ? D.MASTER_EFFECTS : D.KIT_EFFECTS)[y]?.[1] ?? []).map(([n]) => n).filter((n, i, l) => l.indexOf(n) === i));
const withNow = (list, v) => (list.some(([x]) => x === v) ? list : [...list, [v, `(${v})`]]);
function knobParams() {
  return [0, 1, 2].flatMap((fx) => [0, 1].flatMap((ab) => {
    const at = F.KNOBS_AT + 16 * fx + 8 * ab, key = `knob${fx + 1}${'ab'[ab]}`, group = 'FX knobs', t = (d) => u16(d, at), y = (d) => u16(d, at + 2), base = { group, section: 'fx' };
    const values = (d) => { const l = knobValues(t(d), y(d)); return l.length ? l.map((n, i) => [i, n]) : [[0, 'None']]; };
    return [
      { ...base, key: `${key}.target`, label: 'Target', offset: at, options: TARGETS.map((n, i) => [i, n]), relayout: true, get: (d) => clamp(t(d), 0, 6), set: (d, v) => { if (t(d) !== v) { put16(d, at + 2, v && v <= 3 ? d[F.FX_AT[v - 1] + 1] : v ? 0 : d[F.MFX_AT + 2]); put16(d, at + 4, 0); } put16(d, at, v); } },
      { ...base, key: `${key}.type`, label: 'Effect', offset: at + 2, options: knobTypes(0), relayout: true, help: 'The effect the knob belongs to: the type selected in that block', get: y, set: (d, v) => { if (y(d) !== v) put16(d, at + 4, 0); put16(d, at + 2, v); }, dynamic: (d) => ({ options: withNow(knobTypes(t(d)), y(d)), hidden: t(d) >= 4 }) },
      { ...base, key: `${key}.value`, label: 'Value', offset: at + 4, options: Array.from({ length: 7 }, (_, i) => [i, String(i + 1)]), get: (d) => u16(d, at + 4), set: (d, v) => put16(d, at + 4, v), dynamic: (d) => ({ options: withNow(values(d), u16(d, at + 4)) }) },
    ];
  }));
}
export const KNOB_ROWS = [0, 1, 2].flatMap((fx) => [0, 1].map((ab) => ({ label: `FX ${fx + 1} knob ${'AB'[ab]}`, keys: ['target', 'type', 'value'].map((k) => `knob${fx + 1}${'ab'[ab]}.${k}`) })));

// ---------------------------------------------------------------- all of it
export const padOf = (d) => (F.PAD_LIST.some(([p]) => p === d[F.PAD_AT]) ? d[F.PAD_AT] : 0);
export function kitParams() {
  const kit = KIT_ROWS.map(([key, label, group, at, spec, when]) => ({ key, label, group, section: 'kit', offset: at, ...spec, ...(key === 'logomode' ? { relayout: true } : {}),
    get: (d) => (spec.size ? u16(d, at) : d[at]), set: (d, v) => (spec.size ? put16(d, at, v) : (d[at] = v)), ...(when ? { dynamic: (d) => ({ hidden: !when(d) }) } : {}) }));
  const pick = { key: 'pad', label: 'Pad', group: 'Pad', section: 'pad', offset: F.PAD_AT, options: F.PAD_LIST.map(([p, t]) => [p, t]), relayout: true, control: 'list', help: 'The pad the rest of this tab shows', get: padOf, set: (d, v) => { d[F.PAD_AT] = v; } };
  // the same values twice: for the pad chosen on the Pad tab, and by pad for the table
  const wave = (key, group, section, padFn, w) => ({ key, label: `Wave ${'AB'[w]}`, group, section, offset: 0, options: waveOptions(everything(), F.NO_WAVE), control: 'list', relayout: true,
    get: (d) => u16(d, F.waveAt(padFn(d), w)), set: (d, v) => put16(d, F.waveAt(padFn(d), w), v) });
  const waveRow = ([key, label, at, spec, when, set], prefix, group, section, padFn, w, short) => ({ key: prefix + key, label: short ?? label, group, section, offset: 0, ...spec, ...(set || key === 'mode' ? { relayout: true } : {}),
    get: (d) => clamp(d[F.waveAt(padFn(d), w) + at], spec.options ? 0 : spec.min, spec.options ? 255 : spec.max), set: (d, v) => (set ? set(d, padFn(d), w, v) : (d[F.waveAt(padFn(d), w) + at] = v)), ...(when ? { dynamic: (d) => ({ hidden: !when(d, padFn(d), w) }) } : {}) });
  const padRow = ([key, label, group, at, spec, when, set], prefix, section, padFn, g = group) => ({ key: prefix + key, label, group: g, section, offset: 0, ...spec, ...(set || when || /mode$|^note$|^sync$/.test(key) ? { relayout: true } : {}),
    get: (d) => clamp(d[F.padAt(padFn(d)) + at], spec.options ? 0 : spec.min, spec.options ? 255 : spec.max), set: (d, v) => (set ? set(d, padFn(d), v) : (d[F.padAt(padFn(d)) + at] = v)), ...(when ? { dynamic: (d) => ({ hidden: !when(d, padFn(d)) }) } : {}) });
  const one = [0, 1].flatMap((w) => {
    const k = `pad.${'ab'[w]}.`, group = `Wave ${'AB'[w]}`, now = (d) => u16(d, F.waveAt(padOf(d), w)), at = (d) => (now(d) === F.NO_WAVE ? -1 : groupOf(now(d)));
    return [
      { key: `${k}group`, label: 'Group', group, section: 'pad', offset: 0, options: [[-1, 'NULL']], control: 'list', relayout: true, help: 'The wave group of the unit; selecting one takes its first wave', get: at,
        set: (d, v) => { if (v !== at(d)) put16(d, F.waveAt(padOf(d), w), groups[v]?.[1][0] ?? F.NO_WAVE); }, dynamic: (d) => ({ options: withNow([[-1, 'NULL'], ...groups.map(([t], i) => [i, t])], at(d)), hidden: !groups.length }) },
      { ...wave(`${k}wave`, group, 'pad', padOf, w), label: 'Wave', dynamic: (d) => ({ options: waveOptions(groups[at(d)]?.[1] ?? everything(), now(d)) }) },
      ...WAVE_ROWS.filter(([key]) => !w || key !== 'click').map((r) => waveRow(r, k, group, 'pad', padOf, w)),
    ];
  });
  const mine = PAD_ROWS.map((r) => padRow(r, 'pad.', 'pad', padOf));
  const W = (k) => WAVE_ROWS.find(([x]) => x === k), R = (k) => PAD_ROWS.find(([x]) => x === k);
  const each = F.PAD_LIST.flatMap(([p]) => { const f = () => p, g = 'Pads', s = `pad${p}`, k = `p${p}.`; return [
    ...[0, 1].flatMap((w) => [{ ...wave(`${k}${'ab'[w]}wave`, g, s, f, w), dynamic: (d) => ({ options: waveOptions(everything(), u16(d, F.waveAt(p, w))) }) }, waveRow(W('volume'), k + 'ab'[w], g, s, f, w, `Volume ${'AB'[w]}`), waveRow(W('pan'), k + 'ab'[w], g, s, f, w, `Pan ${'AB'[w]}`)]),
    ...['output', 'fx', 'note', 'sync'].map((x) => padRow(R(x), k, s, f, g))]; });
  return [...kit, pick, ...one, ...mine, ...effectParams(), ...knobParams(), ...each];
}
