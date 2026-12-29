// Nord Modular G2: what the shared patchbay (js/core/ui/patchbay/) needs to know of its modules, which modules run at audio
// rate, and the names of the controls a value can be given to.
import { GROUPS, MODULES, SETTINGS } from './clavia-g2-modules.js';
import { valueTexts, readsWith, settingTexts } from './clavia-g2-texts.js';
import { SET, KNOBS, VARS } from './clavia-g2-format.js';
import { chainOf, endsOf, moduleAt } from '../../core/ui/patchbay/graph.js';

export const NAME_TYPE = 126; // a place for a text, without a function
export const COLOR_NAMES = ['Red', 'Blue', 'Yellow', 'Orange', 'Green', 'Purple', 'White'], OWN = [4, 5, 6]; // OWN: colours the user gives
export const CATEGORIES = ['No category', 'Acoustic', 'Sequencer', 'Bass', 'Classic', 'Drum', 'Fantasy', 'FX', 'Lead', 'Organ', 'Pad', 'Piano', 'Synth', 'Audio in', 'User 1', 'User 2'];
export const VARIATIONS = Array.from({ length: VARS }, (_, i) => String(i + 1));
export const MORPH_NAMES = SETTINGS[0].params.slice(0, 8).map((_, i) => `Morph ${i + 1}`);
/** The 120 knob places: five columns (A to E) of three pages with eight knobs. */
export const knobName = (n) => `${'ABCDE'[Math.floor(n / 24)]}${Math.floor(n / 8) % 3 + 1} knob ${n % 8 + 1}`, knobShort = (n) => `${'ABCDE'[Math.floor(n / 24)]}${Math.floor(n / 8) % 3 + 1}.${n % 8 + 1}`;
export const KNOB_PAGES = Array.from({ length: KNOBS / 8 }, (_, i) => `${'ABCDE'[Math.floor(i / 3)]}${i % 3 + 1}`);

const titleOf = (t) => MODULES[t]?.title || `Module ${t}`, shortOf = (t) => MODULES[t]?.name || `Module ${t}`;
export const labelOf = (type, n) => { const M = MODULES[type]; return M?.params[n]?.[0] || M?.modes[n - M.params.length]?.[0] || `Value ${n + 1}`; };
export const textOf = (m, n, v) => valueTexts(m.type, n, m.values)?.[v] ?? String(v);
export const maxOf = (type, n) => { const M = MODULES[type]; return M?.params[n]?.[1] ?? (M?.modes[n - M.params.length]?.[1].length ?? 1) - 1; };
/** The value a patch setting shows; `group` as in SETTINGS. */
export const settingText = (group, n, v) => settingTexts(group, n)?.[v] ?? String(v);
// sequencers: sixteen values of one kind after each other [first value, how many, lines]

function stepsOf(type) {
  const list = MODULES[type].params, out = [];
  for (let i = 0; i + 16 <= list.length;) { const base = list[i][0].replace(/\s*\d+$/, ''), run = list.slice(i, i + 16); if (/\d$/.test(list[i][0]) && run.every((p) => p[0].replace(/\s*\d+$/, '') === base && p[1] === run[0][1])) { out.push([i, 16, run[0][1] > 1 ? 4 : 2]); i += 16; } else i++; }
  return out;
}
const FIELDS = {};
/** How each value of a module is shown: a bar, a switch, a list, or the steps of a sequencer in a row. */
export function fieldsOf(type) {
  return FIELDS[type] ||= (() => {
    const M = MODULES[type]; if (!M) return []; const rows = stepsOf(type), out = rows.map(([first, n, lines]) => ({ kind: 'steps', label: M.params[first][0].replace(/\s*\d+$/, '') || 'Steps', params: Array.from({ length: n }, (_, i) => first + i), max: M.params[first][1], lines }));
    for (let n = 0; n < M.params.length + M.modes.length; n++) {
      if (rows.some(([a, k]) => n >= a && n < a + k)) continue; const max = maxOf(type, n), label = labelOf(type, n); if (max < 1) continue;
      const t = Array.from({ length: max + 1 }, (_, v) => valueTexts(type, n, [])?.[v] ?? String(v)), first = [...new Set(t)].map((x) => t.indexOf(x)), words = t.some((x) => !/^[-+]?[\d.]+( ?(Hz|kHz|ms|s|dB|%|m))?$/.test(x));
      const depends = n < M.params.length && readsWith(type, n) != null;
      out.push({ label, params: [n], max, ...(max === 1 && !depends ? (/^(Off|On|Muted|Active|Bypass)$/.test(t[0]) ? { kind: 'switch' } : { kind: 'list', values: [0, 1] }) : words && first.length <= 36 && first.length === t.length && !depends ? { kind: 'list', values: first } : { kind: 'bar' }) });
    }
    return out;
  })();
}
/** The colours a module can have, by the number a patch keeps: [name, colour]. The unit only keeps them; 0 is a module without one. */
export const MODULE_COLORS = [['None', ''], ['Pale red', '#ccbaba'], ['Pale green', '#baccba'], ['Pale blue', '#b0bacc'], ['Sand', '#d0cbaa'], ['Blue', '#74a0d4'], ['Red', '#e5777a'], ['Teal', '#7bc1bd'], ['Green', '#82b980'],
  ['Yellow', '#e7d14b'], ['Lime', '#93d162'], ['Gold', '#dec77d'], ['Slate blue', '#8f9ac2'], ['Dark red', '#ba7d81'], ['Rose', '#ca8d8d'], ['Cream', '#ded1a5'], ['Light green', '#94cf9c'], ['Turquoise', '#69d6c7'],
  ['Light teal', '#a0d2c8'], ['Pale teal', '#bed2d2'], ['Indigo', '#808cc0'], ['Pink', '#d673c7'], ['Purple', '#be82be'], ['Light purple', '#cda0d2'], ['Pale purple', '#d2bed2']];
/** For a list: hue by hue. */
export const MODULE_COLOR_LIST = [0, 6, 13, 14, 1, 9, 11, 15, 4, 10, 8, 16, 2, 17, 7, 18, 19, 5, 20, 12, 3, 21, 22, 23, 24].map((v) => [v, MODULE_COLORS[v][0]]);
const COLOR_OF = { audio: 0, control: 1, logic: 2 };
export const kitFor = (patch) => ({
  pins: (t) => MODULES[t] || { ins: [], outs: [] }, rows: (t) => MODULES[t]?.height ?? 2, maxIndex: 255, columns: 64, row: 39, // the unit's row, tall enough for the values of its lowest modules
  colorOf: (k) => COLOR_OF[k] ?? 1, keepsColor: (c) => OWN.includes(c),
  tint: (m) => MODULE_COLORS[m.color]?.[1] || '',
  title: (m) => m.name || shortOf(m.type), typeName: titleOf, longName: shortOf, groupOf: (t) => MODULES[t]?.group ?? 0, fields: fieldsOf, labelOf, textOf, text: (m, n) => textOf(m, n, m.values[n]),
  cableHidden: (c) => !(patch().head.cables >> c & 1),
  marks: (area, m, n) => {
    const p = patch(), at = (t) => t && t.area === area && t.module === m.index && t.param === n;
    return [...p.knobs.flatMap((t, k) => (at(t) ? [{ text: knobShort(k), title: `Page ${knobName(k)}` }] : [])), ...p.controls.filter(at).map((c) => ({ text: `CC${c.cc}`, title: `MIDI controller ${c.cc}` })), ...(p.morphs[p.head.variation] || []).filter(at).map((x) => ({ text: `M${x.morph + 1}`, title: `${MORPH_NAMES[x.morph]}, range ${x.range > 0 ? '+' : ''}${x.range}` }))];
  },
});
/** The modules by group, for the list beside the canvas: [[group, [type, ...]], ...]. */
export const PALETTE = GROUPS.map((g, i) => [g, Object.keys(MODULES).map(Number).filter((t) => MODULES[t].group === i).sort((a, b) => titleOf(a).localeCompare(titleOf(b), 'en', { numeric: true }))]);

/** Which modules run at audio rate: those with an input that follows its signal and an audio-rate signal on it. The OS leaves
 *  this to the editor, which has to say it for every module. Cables of such signals get their colours: red, and orange for logic. */
export function rates(area) {
  const fast = new Set(), pin = (e) => MODULES[moduleAt(area, e.module)?.type]?.[e.out ? 'outs' : 'ins'][e.pin], isFast = (e) => { const p = pin(e); return !!p && (p.rate ? fast.has(e.module) : p.kind === 'audio'); };
  const feeds = new Map(); for (const m of area.modules) (MODULES[m.type]?.ins || []).forEach((p, i) => { if (!p.rate) return; const s = chainOf(area, { module: m.index, out: 0, pin: i }).source; if (s) feeds.set(m.index, [...(feeds.get(m.index) || []), s]); });
  for (let again = true; again;) { again = false; for (const [i, list] of feeds) if (!fast.has(i) && list.some(isFast)) { fast.add(i); again = true; } }
  for (const m of area.modules) m.uprate = fast.has(m.index) ? 1 : 0;
  const done = new Set(); for (const c of area.cables) { if (done.has(c)) continue; const { cables, source } = chainOf(area, endsOf(c)[0]); const p = source && pin(source); if (!p) { for (const x of cables) done.add(x); continue; } const color = p.kind === 'logic' ? (isFast(source) ? 3 : 2) : isFast(source) ? 0 : 1; for (const x of cables) { done.add(x); if (!OWN.includes(x.color)) x.color = color; } }
}
/** Knobs, controllers and morphs of modules that are gone go too, and the rates are set. */
export function sweep(p) {
  const there = (t) => !t || t.area === SET || p.areas[t.area].modules.some((m) => m.index === t.module);
  p.knobs = p.knobs.map((t) => (there(t) ? t : null)); p.controls = p.controls.filter(there); p.morphs = p.morphs.map((l) => (l || []).filter(there)); p.areas.forEach(rates); return p;
}
