// How a Kurzweil K2000-family editor shows and writes the values its operating system names: lists, knobs over the values the unit
// takes, the objects there are. One set of tools for the K2000 (kurzweil-k2000-params.js) and the K2500, K2600 and K2661
// (kurzweil-k2500-params.js). A parameter row is [scope, offset, type, shift, width, ranges, display] (spec() in
// kurzweil-k2500-model.js).

import { spec, extId } from './kurzweil-k2500-model.js';

const NOTE = /^C -1$/;

/** LISTS: the unit's text lists; NAMES: {type: {ID: factory name}}; OTHER: texts for stored values outside a row's own; KEY: {type:
 *  the editor object that holds the names read}; BASE: {scope: (d) => where its bytes start};
 *  inRam(type, id): known to be in RAM, shown as the unit does ("200*Name"). */
export function valueTools({ LISTS, NAMES, OTHER = {}, KEY, BASE = {}, inRam = () => false }) {
  const bankSlot = (id) => (id < 100 ? [0, id - 1] : [Math.floor(id / 100), id % 100]);
  /** The name of an object: one of the unit's own memory as it was read, else the factory's. */
  const nameFor = (type, id, ctx) => { const n = ctx?.names?.[KEY[type]]?.get?.(bankSlot(id).join(':')) ?? NAMES[type]?.[id]; return n === undefined || n === null ? null : String(n).trim(); };
  const idText = (type, id, ctx) => { if (id === 0) return '0 None'; const n = nameFor(type, id, ctx); return n ? `${id}${inRam(type, id) ? '*' : ' '}${n}` : String(id); };
  /** [[stored value, 'number name']] of the objects there are: the factory's, those read from the unit, and the one chosen. */
  function objects(type, values, ctx, now) {
    const read = new Set(), map = ctx?.names?.[KEY[type]];
    if (map?.keys) for (const k of map.keys()) { const [b, i] = k.split(':').map(Number); read.add(b ? b * 100 + i : i + 1); }
    return values.flatMap((v) => { const id = v < 0 ? v : extId(type, v); return v === now || id === 0 || NAMES[type]?.[id] !== undefined || read.has(id) ? [[v, v < 0 ? 'None' : idText(type, id, ctx)]] : []; })
      .concat(values.includes(now) ? [] : [[now, now < 0 ? 'None' : idText(type, extId(type, now), ctx)]]);
  }
  const SOURCE = new Set(['OFF', 'MPress']);
  const LONG = 40;
  /** How a control shows a generated value: {options} for choices, {min, max, format} for amounts; get and set give and take what it shows. */
  function shown(row) {
    const s = spec(row, LISTS), { texts, values } = s;
    if (s.ui) return s.ui;
    const first = texts ? String(texts[0]).trim() : '';
    if (texts && (texts.length <= LONG || SOURCE.has(first) || NOTE.test(first) || (first === 'Off' && texts.length === 110) || /a\+b/.test(String(texts[1])))) return (s.ui = { options: values.map((v) => [v, s.text(v)]), control: 'list' });
    if (s.plain) return (s.ui = { min: values[0], max: values.at(-1), format: s.text });
    return (s.ui = { min: 0, max: values.length - 1, format: (i) => s.text(values[Math.max(0, Math.min(values.length - 1, i))]), indexed: true });
  }
  /** What a control shows for a stored value outside the ones the unit's page takes: the unit still plays it and has a text for it. */
  function beyond(row, ui, now) {
    const s = spec(row, LISTS), text = (v) => String(OTHER[row[6]]?.[v] ?? s.text(v)).trim();
    if (ui.options) return ui.options.some(([v]) => v === now) ? {} : { options: [...ui.options, [now, text(now)]] };
    if (ui.indexed) { const i = s.values.includes(now) ? -1 : s.index(now); return i < 0 ? {} : { format: (x) => (x === i ? text(now) : ui.format(x)) }; }
    return (now >= ui.min && now <= ui.max) ? {} : { min: Math.min(ui.min, now), max: Math.max(ui.max, now), format: (v) => (s.values.includes(v) ? s.text(v) : text(v)) };
  }
  const getAt = (row, d, a) => { const s = spec(row, LISTS), v = s.get(d, a); return shown(row).indexed ? s.index(v) : v; };
  const setAt = (row, d, a, v) => { const s = spec(row, LISTS); if (shown(row).indexed && v === s.index(s.get(d, a))) return; s.set(d, a, shown(row).indexed ? s.values[Math.max(0, Math.min(s.values.length - 1, v))] : v); };

  /** Numbers that choose something: lists, not knobs. */
  const NUMBERED = /(Channel|SysEx ID|SCSI ID|MIDI Program)$/;
  /** One parameter of a row. o: {key, section, group, label, base(d), hide(d), dynamic(d, ctx), after(d, v)}. */
  function param(row, { key, section, group, label, base = BASE[row[0]], hide, dynamic, after, control, relayout, help, ...rest }) {
    const s = spec(row, LISTS), off = row[1], ui = s.obj ? { control: 'list', options: objects(s.obj, s.values, null, s.values[0]) } : NUMBERED.test(label) && !s.texts ? { control: 'list', options: s.values.map((v) => [v, s.text(v)]) } : shown(row);
    const p = {
      key, section, group, label, offset: base === BASE.l ? undefined : base(null) + off, ...ui, ...(control ? { control } : {}), ...(relayout ? { relayout } : {}), ...(help ? { help } : {}), ...rest,
      get: (d) => getAt(row, d, base(d) + off), set: (d, v) => { setAt(row, d, base(d) + off, v); after?.(d, v); },
    };
    delete p.indexed;
    if (p.offset === undefined) delete p.offset;
    p.dynamic = (d, ctx) => {
      if (hide?.(d)) return { hidden: true };
      return { ...(s.obj ? {} : beyond(row, ui, s.get(d, base(d) + off))), ...(s.obj ? { options: objects(s.obj, s.values, ctx, s.get(d, base(d) + off)) } : {}), ...(dynamic?.(d, ctx) || {}) };
    };
    return p;
  }
  return { bankSlot, nameFor, idText, objects, shown, beyond, getAt, setAt, param };
}
