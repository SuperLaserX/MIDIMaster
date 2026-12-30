// The controls of a Nina preset, with the texts of the unit's display (its own program in our emulator gave them). Files store a value as 0 to 1, a place
// in a list as place / number of places. docs/devices/melbourne-instruments-nina.md.
import * as X from './melbourne-nina-protocol.js';
import { STATE_ROWS, COMMON_ROWS, SOURCES, TARGETS, matrixPath, FACTORY_WAVES, STATE_PATHS } from './melbourne-nina-data.js';

const MISSING = 'Not in this file', PARTS = 100, PLAIN = [0, 100, ''];
/** A stored value as the unit shows it: a whole number of its range, halves away from zero. */
export function unitNumber(v, [a, b] = PLAIN) { const x = Math.fround(Math.fround((b - a) * Math.fround(v)) + a), n = Math.sign(x) * Math.floor(Math.abs(x) + 0.5); return n || 0; }
const withUnit = (n, unit) => (unit ? `${n} ${unit}` : String(n));
/** The place in a list of n that the unit takes a stored value for. */
export function placeOf(v, n) { const inc = Math.fround(1 / n), x = Math.fround(Math.fround(v) + Math.fround(inc / 2)); return x < 0 ? 0 : x < 1 ? Math.min(n - 1, Math.floor(Math.fround(x / inc))) : n - 1; }

/** A knob counts in hundredths of the unit's numbers. The stored number stays as it is until the knob moves. */
function valueParam(r, list) {
  const [a, b, unit] = r.shows ?? PLAIN, get = (d) => X.valueOf(d, list, r.p), now = (d) => Math.round((Math.max(0, Math.min(1, get(d) ?? 0)) * (b - a) + a) * PARTS) || 0, stored = (v) => Math.fround((v / PARTS - a) / (b - a)), text = (v) => withUnit(unitNumber(stored(v), [a, b]), unit);
  const parse = (t) => { const v = typedOf(r, t); return v === null ? null : Math.round((v * (b - a) + a) * PARTS) || 0; };
  return { control: 'knob', min: a * PARTS, max: b * PARTS, ...(a < 0 ? { center: 0 } : {}), get: now, set: (d, v) => { if (v !== now(d)) X.setValue(d, list, r.p, stored(v)); }, format: text, parse,
    dynamic: (d) => { const v = get(d), at = now(d); return { format: (x) => (x !== at ? text(x) : v === null ? '-' : withUnit(unitNumber(v, [a, b]), unit)) }; }, help: [r.help, `${a} to ${withUnit(b, unit)}. You can type decimals: the file keeps them, the Nina shows whole numbers`].filter(Boolean).join('. ') };
}
/** Places in a list: the file has place / number of places. A number between two places shows the place that the unit takes, and stays until you choose another. */
function listParam(r, list) {
  const n = r.list.length, options = r.list.map((t, i) => [i, t]), get = (d) => X.valueOf(d, list, r.p), place = (v) => (v === null ? n : placeOf(v, n));
  return { control: 'list', options, get: (d) => place(get(d)), set: (d, i) => { if (i < n && i !== place(get(d))) X.setValue(d, list, r.p, Math.fround(i / n)); }, help: r.help,
    dynamic: (d) => ({ options: get(d) === null ? [...options, [n, MISSING]] : options }) };
}
/** What the unit shows for a stored value of a row. */
export const textOf = (r, v) => (r.list ? r.list[placeOf(v, r.list.length)] : withUnit(unitNumber(v, r.shows), r.shows?.[2]));
function switchParam(r, list) {
  const options = [[0, 'Off'], [1, 'On']], get = (d) => X.valueOf(d, list, r.p), place = (v) => (v === null ? 2 : v === 1 ? 1 : 0); // the unit: On at 1 only
  return { control: 'list', options, get: (d) => place(get(d)), set: (d, i) => { if (i < 2 && i !== place(get(d))) X.setValue(d, list, r.p, i); }, help: r.help, dynamic: (d) => ({ options: get(d) === null ? [...options, [2, MISSING]] : options }) };
}
/** The tempo is stored in beats a minute; the unit shows it without decimals. */
const tempoParam = (r, list) => {
  const get = (d) => X.valueOf(d, list, r.p), now = (d) => Math.round((get(d) ?? 120) * 1000), text = (v) => `${Number((v / 1000).toFixed(3))} BPM`;
  return { control: 'knob', min: 10000, max: 240000, get: now, set: (d, v) => { if (v !== now(d)) X.setValue(d, list, r.p, Math.fround(v / 1000)); }, format: text, parse: (t) => { const m = /^\s*(\d+(?:[.,]\d+)?)\s*(bpm)?\s*$/i.exec(t); return m ? Math.max(10000, Math.min(240000, Math.round(1000 * Number(m[1].replace(',', '.'))))) : null; } };
};
const make = (r, list) => (r.bpm ? tempoParam : r.sw ? switchParam : r.list ? listParam : valueParam)(r, list);
const ROWS = new Map([...STATE_ROWS, ...COMMON_ROWS].map((r) => [r.p, r])), ALSO = { '~Mod_Setting:Pan': { shows: [-100, 100, ''] } };
/** The row of a path: its list or its range on the unit. */
export const rowOf = (p) => ROWS.get(p) ?? { p, ...ALSO[p] };
/** The numbers that a text of a row may stand for, back to 0-1; null when it is none. */
export const typedOf = (r, t) => { const [a, b] = r.shows ?? PLAIN, m = /^\s*([+-]?\d*[.,]?\d+)\s*(%|cents?|ct)?\s*$/i.exec(String(t)), v = m && Number(m[1].replace(',', '.')); return m && v >= a && v <= b ? (v - a) / (b - a) : null; };
const keyOf = (p) => p.replace(/^[~%/]/, '').replace(/^cmn\//, '').replace(/\W/g, '_').toLowerCase();
const param = (r, list, section, before = '') => ({ key: `${before}${keyOf(r.p)}`, label: r.label, group: r.group, section, offset: X.VIEW + 2, size: 1, ...make(r, list) });

// ------------------------------------------------------------------ wavetables
let own = []; // names of tables in the bank that is open
export const setWaves = (names) => { own = names.filter((n) => !FACTORY_WAVES.includes(n)); };
const waveList = (d, list) => { const now = X.waveOf(d, list), all = [...FACTORY_WAVES, ...own]; return all.includes(now) ? all : [...all, now]; };
const waveParam = (list, section, before) => ({
  key: `${before}wave`, label: 'Wavetable', group: 'OSC 3', section, offset: X.VIEW + 2, size: 1, control: 'list', options: FACTORY_WAVES.map((n, i) => [i, n]), get: (d) => waveList(d, list).indexOf(X.waveOf(d, list)), set: (d, i) => { const n = waveList(d, list)[i]; if (n !== undefined && n !== X.waveOf(d, list)) X.setWave(d, list, n); },
  dynamic: (d) => ({ options: waveList(d, list).map((n, i) => [i, n || MISSING]) }), help: 'By name. Your own tables are in the list when the bank that is open has them.',
});

// ------------------------------------------------------------------ the matrix: one source at a time
const HALF = Math.fround(0.5), sourceRow = (s, t) => ({ p: matrixPath(SOURCES[s][0], t), shows: [-100, 100, ''] }), used = (d, s) => TARGETS.filter(([t]) => ![null, HALF].includes(X.valueOf(d, X.shownState(d), matrixPath(SOURCES[s][0], t)))).length;
const views = [
  { key: 'mstate', label: 'State', group: 'Source', section: 'matrix', offset: X.VIEW + 1, size: 1, options: [[X.STATE_A, 'A'], [X.STATE_B, 'B']], relayout: true, get: X.shownState, set: X.showState },
  { key: 'msource', label: 'Source', group: 'Source', section: 'matrix', offset: X.VIEW, size: 1, control: 'list', options: SOURCES.map(([, n], i) => [i, n]), relayout: true, get: X.shownSource, set: X.showSource, dynamic: (d) => ({ options: SOURCES.map(([, n], i) => { const k = used(d, i); return [i, k ? `${n}: ${k} in use` : n]; }) }), help: 'In use: amounts other than 0' },
];
const TARGET_GROUPS = [[/^OSC 1/, 'To OSC 1'], [/^OSC 2/, 'To OSC 2'], [/^(OSC 3|Noise)/, 'To OSC 3 and Noise'], [/^Macro/, 'To Macro OSC'], [/^LFO/, 'To the LFOs'], [/^(Cutoff|Reso|Drive)/, 'To the filter'], [/^EG1/, 'To EG1'], [/^EG2/, 'To EG2'], [/./, 'To Voice Pan and Spin']];
const amounts = TARGETS.map(([t, label]) => {
  const all = SOURCES.map((_, s) => [X.STATE_A, X.STATE_B].map((l) => valueParam(sourceRow(s, t), l))), now = (d) => all[X.shownSource(d)][X.shownState(d) - 1];
  return { ...all[0][0], key: `m_${t.toLowerCase()}`, label, group: TARGET_GROUPS.find(([re]) => re.test(label))[1], section: 'matrix', offset: X.VIEW + 2, size: 1, get: (d) => now(d).get(d), set: (d, v) => now(d).set(d, v), dynamic: (d) => now(d).dynamic(d), help: '-100 to 100. 0 is no modulation' };
});
const morphs = SOURCES.map(([s, n]) => param({ p: `~Mod_${s}:Morph`, label: n, group: 'Sources to Morph', shows: [-100, 100, ''] }, X.COMMON, 'patch'));

const state = (list, section, before) => STATE_ROWS.flatMap((r) => [param(r, list, section, before), ...(r.p === '~Wave_Tune_Coarse' ? [waveParam(list, section, before)] : [])]);
export const PARAMS = [...state(X.STATE_A, 'a', 'a_'), ...state(X.STATE_B, 'b', 'b_'), ...views, ...amounts, ...COMMON_ROWS.map((r) => param(r, X.COMMON, 'patch', 'c_')), ...morphs];
export const SECTIONS = [{ key: 'a', label: 'State A' }, { key: 'b', label: 'State B' }, { key: 'matrix', label: 'Modulation' }, { key: 'patch', label: 'Patch' }];
export const LAYOUT = [...new Set(PARAMS.map((p) => p.group))].map((group) => ({ group }));
export const INFO = {
  'To EG1': { envelope: false }, 'To EG2': { envelope: false }, // amounts, not times: no envelope graph
  'OSC 3': { note: 'Off while OSC mode is Macro OSC (Patch tab).' },
  Sequencer: { note: 'The notes of the steps: Step sequencer page.' },
};
/** Every value of one state into the other. */
export function copyState(d, from, to) { for (const [p] of STATE_PATHS) { const v = X.valueOf(d, from, p); if (v !== null) X.setValue(d, to, p, v); } X.setWave(d, to, X.waveOf(d, from)); return d; }
