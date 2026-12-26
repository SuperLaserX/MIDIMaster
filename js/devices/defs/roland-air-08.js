// What the JD-08, the JX-08, the S-1, the P-6 and the SH-4d share. They have controllers and program change, and no System Exclusive; their
// operating systems are encrypted. Controllers, names and ranges come from Roland's reference manuals and MIDI charts, the order of
// the lists of the first two from the factory tones in the update file. docs/devices/roland-jd08.md, -jx08.md, -s1.md, -p6.md.
//
// No document of Roland says which controller values a list takes: its numbers (0, 1, 2 ...) or numbers spread over 0-127. The public list of the
// MIDI guide (github.com/pencilresearch/midi, made by users) has 0, 42, 85, 127 for the JX-08 and plain numbers for the P-6. A page starts with the
// likely way (`lists`). A list value that the way cannot have shows the other one, and the page then changes ("List values").
import { readParam, writeParam, formatParam } from '../../core/model/memmap.js';
import { table, controlObject, airDef, transport, list, upTo, limit, channelOf } from './roland-air-control.js';
import { charRange } from '../generic/namefield.js';
import { programList } from '../generic/program-list.js';

export const AS_IS = 'As it is', KEEP = -1, NAME = 16, MIDDLE = 64;
const G_LISTS = 'Lists';
/** A choice that starts as "As it is" and is then not sent. */
export const keepList = (...names) => ({ options: [[KEEP, AS_IS], ...names.map((n, i) => [i, n])] });
/** A number 0-127 that starts as "As it is". */
export const KEEP_NUMBER = { min: KEEP, input: 'number', format: (v) => (v < 0 ? AS_IS : String(v)) };
export const SWITCH = { ...list('OFF', 'ON'), control: 'switch' };

const choices = (p) => (p.options ? p.options.filter(([v]) => v >= 0).length : 0);
/** Two choices go out as 0 and 127, which is right for numbers and for spread values. */
const isPair = (p) => choices(p) === 2, isList = (p) => choices(p) > 2 && !p.numbers;
const over = (p, v) => Math.round(v * 127 / p.max);
/** The controller value of v; null: not sent. A field can have its own way: {to, from}. */
export function toCc(p, v, spread) { return p.min === KEEP && v < 0 ? null : p.way ? p.way.to(v) : isPair(p) ? (v ? 127 : 0) : isList(p) && spread ? over(p, v) : v; }
/** The value of a controller; null: it means nothing here. */
export function fromCc(p, c, spread) { return p.way ? p.way.from(c) : isPair(p) ? (c > 0 ? 1 : 0) : isList(p) && spread ? Math.round(c * p.max / 127) : c <= p.max ? c : p.limited ? p.max : null; }
/** The other way of the lists when c shows it, else the same. */
const wayAfter = (p, c, spread) => (!isList(p) || p.limited ? spread : spread ? (c <= p.max && over(p, fromCc(p, c, 1)) !== c ? 0 : 1) : c > p.max ? 1 : 0);

/** The name of a page: kept with the sound in the app. The unit has no message for it. */
const nameAt = (at) => ({
  length: NAME, chars: charRange(32, 126), help: 'Kept in this app only. The unit has no message for a name.',
  get: (d) => String.fromCharCode(...Array.from(d.slice(at, at + NAME), (c) => (c > 31 && c < 127 ? c : 32))).trimEnd(),
  set: (d, text) => { for (const i of upTo(NAME)) { const c = String(text ?? '').charCodeAt(i); d[at + i] = c > 31 && c < 127 ? c : 32; } return d; },
});

/**
 * A page of controllers with a name. rows: as for table(), a row without cc is of the page only. encoder: keys whose controllers the unit
 * sends as turns of a knob, not as values. lists: 'spread' or 'numbers', the way a page starts with; 'known': numbers, nothing to find out.
 */
export function soundPage(unit, rows, { encoder = [], picker = null, lists: way = 'spread', layout, note, ...more }) {
  const known = way === 'known', lists = !known && rows.some((r) => r[3].options?.filter(([v]) => v >= 0).length > 2 && r[6]?.cc && !r[6].numbers);
  rows = rows.map((r) => (r[3].options?.[0]?.[0] === KEEP ? [...r.slice(0, 6), { min: KEEP, ...r[6] }] : r)).map((r) => (known && r[3].options ? [...r.slice(0, 6), { limited: true, ...r[6] }] : r));
  const T = table(lists ? [...rows, ['spread', 'List values', G_LISTS, list('Numbers', 'Spread over 0-127'), way === 'spread' ? 1 : 0, `How this page sends its lists. Move a switch of the ${unit} that has three or more positions: the page then finds the right way.`, { generator: false }]] : rows);
  const field = nameAt(T.size), size = T.size + NAME, spread = T.by.get('spread');
  const init = (values) => { const d = new Uint8Array(size); d.set(T.init(values)); return field.set(d, ''); };
  const spreadOf = (d) => (spread ? readParam(d, spread) : 0);
  const message = (p, d, ctx) => { const c = p.cc === undefined ? null : toCc(p, readParam(d, p), spreadOf(d)); return c === null ? [] : [[0xb0 | channelOf(ctx), p.cc, c]]; };
  const base = controlObject(unit, T), live = base.params.filter((p) => p.cc !== undefined), all = (d, ctx) => live.flatMap((p) => message(p, d, ctx));
  const page = {
    ...base, size, listWay: way === 'spread' ? 1 : 0, init: () => init(), name: field.get, nameField: field,
    sendParam: (p, v, d, ctx) => (picker && p.key === picker.key ? picker.send(v, ctx) : message(p, d, ctx)),
    sendAll: { label: 'Send all', title: `Sends every value of this page to the ${unit}. It does not store them`, memory: false, build: all }, toSyx: all,
    receive(raw, d, ctx) {
      if ((raw[0] & 15) !== channelOf(ctx)) return null;
      const picked = picker?.receive(raw, d); if (picked) return picked;
      const p = (raw[0] & 0xf0) === 0xb0 ? base.byCc.get(raw[1]) : null; if (!p || encoder.includes(p.key)) return null;
      const out = Uint8Array.from(d), way = spread ? wayAfter(p, raw[2], spreadOf(d)) : 0;
      if (spread) writeParam(out, spread, way);
      const v = fromCc(p, raw[2], way); if (v === null || (v === readParam(d, p) && way === spreadOf(d))) return null;
      writeParam(out, p, v); return out;
    },
    actions: transport(unit), layout: lists ? [...layout, { group: G_LISTS }] : layout, note, ...more,
  };
  return { T, page, init };
}

/** The 256 patches: bank select 0 or 1 with program change 0-127, as A.11 to D.88. names: those of a new unit, in order. */
export const slotText = (v) => `${'ABCD'[v >> 6]}.${(v >> 3 & 7) + 1}${(v & 7) + 1}`;
const UNKNOWN = 256;
export function patchPicker(unit, names, group) {
  const label = (v) => (v === UNKNOWN ? 'Not known' : `${slotText(v)}${names[v] ? ` ${names[v]}` : ''}`), choice = programList({ object: 'patch', count: 257, label, slot: () => null });
  return {
    row: ['patch', 'Patch', group, choice, UNKNOWN, `Plays a stored patch of the ${unit}. The names are those of a new unit.`, { generator: false, control: 'list' }],
    /** The bank arrives before the program: until then it waits in its own byte. */
    bank: ['bank', 'Bank', group, 1, 0, 'The bank the unit sent last.', { hidden: true, generator: false }],
    make: (T) => ({
      key: 'patch',
      send: (v, ctx) => (v === UNKNOWN ? [] : [[0xb0 | channelOf(ctx), 0, v >> 7], [0xb0 | channelOf(ctx), 32, 0], [0xc0 | channelOf(ctx), v & 127]]),
      receive(raw, d) {
        const now = T().by, high = raw[0] & 0xf0; let key, v;
        if (high === 0xb0 && raw[1] === 0) { if (raw[2] > 1) return null; key = 'bank'; v = raw[2]; } else if (high === 0xc0) { key = 'patch'; v = 128 * readParam(d, now.get('bank')) + raw[1]; } else return null;
        if (readParam(d, now.get(key)) === v) return null;
        const out = Uint8Array.from(d); writeParam(out, now.get(key), v); return out;
      },
    }),
  };
}

/** The page of the sequencer: its patterns answer on a channel of their own. count, label: the patterns and their names; bank: its bank select, MSB and LSB. */
export function patternPage(unit, { count = 128, label = slotText, channel = ['System channel', '"CH"'], bank = null, also = '' } = {}) {
  const T = table([
    ['channel', channel[0], 'Pattern', { options: upTo(16).map((i) => [i, String(i + 1)]) }, 15, `The channel ${channel[1]} in the settings of the ${unit}. It must not be the one of a ${count > 64 ? 'part' : 'sound'}.`, { control: 'list', generator: false }],
    ['pattern', 'Pattern', 'Pattern', { options: [[KEEP, 'Not known'], ...upTo(count).map((i) => [i, label(i)])] }, KEEP, 'Selects a stored pattern.', { min: KEEP, control: 'list', generator: false }],
  ]);
  const at = (d, k) => readParam(d, T.by.get(k));
  return {
    key: 'pattern', page: 'Pattern', icon: '▦', label: 'Pattern', cols: 2, size: T.size, params: T.params, init: () => T.init(), name: () => '', layout: [{ group: 'Pattern' }], actions: transport(unit), generator: false, mainlib: false,
    sendParam: (p, v, d) => (p.key === 'pattern' && v >= 0 ? [...(bank ?? []).map((b, i) => [0xb0 | at(d, 'channel'), 32 * i, b]), [0xc0 | at(d, 'channel'), v]] : []),
    receive(raw, d) { if (raw[0] !== (0xc0 | at(d, 'channel')) || raw[1] >= count || raw[1] === at(d, 'pattern')) return null; const out = Uint8Array.from(d); writeParam(out, T.by.get('pattern'), raw[1]); return out; },
    note: `Selects the ${count} patterns, starts and stops them. No message reads or writes their steps: edit those on the ${unit}.${also}`,
  };
}

const PARTS = `The channel chosen here is that of one part. Choose the channel of the other part to edit it.`;
/** The settings of the unit that both have; menu: how its manual opens the MIDI settings. */
export const midiSetup = (menu) => [
  { name: 'CH.A or CH.B', value: 'the channel chosen here', where: `${menu}, "CH.A" and "CH.B"`, need: 'everything this editor sends and hears.', required: true, more: PARTS },
  { name: 'CH', value: 'a channel of its own', where: `${menu}, "CH"`, need: 'selecting patterns from here.', more: 'Set the same channel on the Pattern page. With the channel of a part, a patch change can also change the pattern.' },
  { name: 'SynC', value: 'Avto, NiDi or USB', where: `${menu}, "SynC"`, need: 'Play and Stop from here.', more: 'The names are those of its display.' },
];

/** The definition. extra: controllers with no place on a page. */
export function def08({ unit, pages, port, ...more }) {
  const live = pages.filter((o) => o.byCc), base = airDef({ unit, pages, ports: { input: port, output: port }, ...more });
  return {
    ...base,
    describe(raw) {
      const o = (raw?.[0] & 0xf0) === 0xb0 ? live.find((x) => x.byCc.has(raw[1])) : null;
      if (!o) return base.describe(raw);
      const p = o.byCc.get(raw[1]), v = fromCc(p, raw[2], wayAfter(p, raw[2], o.listWay)); return `${unit} ${p.group} ${p.label}: ${v === null ? raw[2] : formatParam(p, v)}`;
    },
    /** A unit in memory: it takes the messages of its part, has no answer to any, and keeps what it got. */
    simulate({ channel = 0 } = {}) {
      const sim = base.simulate({ channel }); Object.assign(sim.state, { cc: new Map(), bank: 0, patch: 0 });
      return { state: sim.state, handle(b) {
        if ((b[0] & 15) === channel && b[0] < 0xf0) { if ((b[0] & 0xf0) === 0xb0) { if (b[1] === 0) sim.state.bank = limit(b[2], 0, 1); else sim.state.cc.set(b[1], b[2]); } if ((b[0] & 0xf0) === 0xc0) { sim.state.patch = 128 * sim.state.bank + b[1]; } }
        return sim.handle(b);
      } };
    },
    link: ({ output = '' } = {}) => {
      const usb = port.test(output);
      return { key: usb ? 'usb' : 'din', label: usb ? 'USB' : `MIDI ("${output}")`, short: usb ? 'USB' : 'MIDI', can: ['cc', 'notes', 'bend', 'pc'], note: `The ${unit} takes and sends controllers, program changes and notes. It has no message that reads or stores a sound.` };
    },
  };
}
