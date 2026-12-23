// Nord Modular: what the shared patchbay (js/core/ui/patchbay/) needs to know of its modules, and the names of the
// controls a value can be given to.
import { GROUPS, MODULES } from './clavia-nordmodular-modules.js';
import { valueTexts, readsWith } from './clavia-nordmodular-texts.js';
import * as D from './clavia-nordmodular-data.js';

export const MORPHS = ['Morph 1', 'Morph 2', 'Morph 3', 'Morph 4'];
export const MORPH_KEYS = ['Not played', 'Velocity', 'Note'];
export const COLOR_NAMES = ['Red', 'Blue', 'Yellow', 'Grey', 'Green', 'Purple', 'White'];
/** The places a value can be put on: [number, name]. Micro: three knobs and the lower button. */
export const knobsOf = (micro) => (micro ? [[0, 'Knob 1'], [1, 'Knob 2'], [2, 'Knob 3'], [22, 'Lower button']] : [...Array.from({ length: 18 }, (_, i) => [i, `Knob ${i + 1}`]), [19, 'Control pedal'], [20, 'Aftertouch'], [22, 'On/Off switch']]);
const SHORT = { 19: 'Ped', 20: 'AT', 22: 'Sw' };
export const knobShort = (n) => SHORT[n] || `K${n + 1}`;

export const labelOf = (type, n) => D.paramsOf(type)[n]?.[0] || `Value ${n + 1}`;
export const textOf = (m, n, v) => { const t = valueTexts(m.type, n, m.values); return t?.[v] ?? String(v); };
const STEPS = { 15: [[0, 16, 5]], 90: [[0, 16, 5]], 91: [[0, 16, 5]], 17: [[4, 16, 2], [20, 16, 2]] }; // sequencers: [first value, how many, lines]
const FIELDS = {};
/** How each value of a module is shown: a bar, a switch, a list, or the steps of a sequencer in a row. */
export function fieldsOf(type) {
  return FIELDS[type] ||= (() => {
    const list = D.paramsOf(type), rows = STEPS[type] || [], out = rows.map(([first, n, lines]) => ({ kind: 'steps', label: list[first][0], params: Array.from({ length: n }, (_, i) => first + i), max: list[first][1], lines }));
    list.forEach(([label, max], n) => {
      if (rows.some(([a, k]) => n >= a && n < a + k)) return;
      const t = Array.from({ length: max + 1 }, (_, v) => valueTexts(type, n, [])?.[v] ?? String(v)), first = [...new Set(t)].map((x) => t.indexOf(x)), words = t.some((x) => !/^[-+]?[\d.]+$/.test(x));
      out.push({ label, params: [n], max, ...(first.length === 2 ? (words && !/^(Off|On)$/.test(t[0]) ? { kind: 'list', values: first } : { kind: 'switch' }) : words && first.length <= 20 && readsWith(type, n) == null ? { kind: 'list', values: first } : { kind: 'bar' }) });
    });
    return out;
  })();
}
const COLOR_OF = { audio: 0, control: 1, logic: 2, slave: 3 };
const LIGHT = {};
for (const [k, list] of Object.entries({ ...D.LAMPS, ...D.METERS })) for (const t of list) LIGHT[t] = { kind: k, title: { gate: 'Gate or trigger', rate: 'Output', level: 'Output level', pair: 'Level, left and right', step: '', gain: t === 21 ? 'Gain reduction, limiter' : 'Gain reduction, gate' }[k] };
/** What a light shows: a lamp { lamp: '' | 'on' | 'warn' | 'bad' }, bars { bars: [0..1], lamp }, or the running step { step }. */
export function lightOf(type, v) {
  const k = LIGHT[type]?.kind; if (!k) return null; if (v == null) return k === 'step' ? { step: -1 } : { lamp: '', bars: k === 'pair' ? [0, 0] : k === 'gain' ? [0] : null };
  if (k === 'step') return { step: v < 16 ? v : -1 };
  if (k === 'pair') return { bars: [(v & 127) / 127, (v >> 7) / 127] };
  if (k === 'gain') return { bars: [(v & 15) / 10], lamp: v & 64 ? 'warn' : '' };
  return { lamp: !v ? '' : k !== 'level' || v === 1 ? 'on' : v === 2 ? 'warn' : 'bad' };
}
export const kitFor = (patch, micro) => ({
  light: (t) => LIGHT[t] || null, lightOf,
  pins: D.connectorsOf, rows: D.rowsOf, maxIndex: 127, columns: 40, colorOf: (k) => COLOR_OF[k] ?? 6, keepsColor: (c) => c === 4 || c === 5,
  title: (m) => m.name || D.typeName(m.type), typeName: D.typeName, groupOf: (t) => MODULES[t]?.[1] ?? 0, fields: fieldsOf, labelOf, textOf, text: (m, n) => textOf(m, n, m.values[n]),
  cableHidden: (c) => !patch().head[D.COLORS[c]],
  marks: (area, m, n) => {
    const p = patch(), at = (t) => t && t.area === area && t.module === m.index && t.param === n, names = new Map(knobsOf(micro));
    return [...p.knobs.flatMap((t, k) => (at(t) ? [{ text: knobShort(k), title: names.get(k) || `Knob ${k + 1}` }] : [])), ...p.controls.filter(at).map((c) => ({ text: `CC${c.cc}`, title: `MIDI controller ${c.cc}` })), ...p.morphMap.filter(at).map((x) => ({ text: `M${x.group + 1}`, title: `${MORPHS[x.group]}, range ${x.range > 0 ? '+' : ''}${x.range}` }))];
  },
});
/** The modules by group, for the list beside the canvas: [[group, [type, ...]], ...]. */
export const PALETTE = GROUPS.map((g, i) => [g, Object.keys(MODULES).map(Number).filter((t) => MODULES[t][1] === i).sort((a, b) => D.typeName(a).localeCompare(D.typeName(b), 'en', { numeric: true }))]);
