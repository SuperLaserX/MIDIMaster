// The K1000 family's edit pages as editor parameters. Which values there are, their texts and limits come from the unit's own
// table (kurzweil-k1000-data.js); this file says where each stands on the page and when it is there.

import { TEXTS, MENUS, MENUS2, TITLES } from './kurzweil-k1000-data.js';
import { NAMES, LISTS } from './kurzweil-k1000-names.js';
import {
  T, ATT, REL, tableOf, hexBytes, u16, put16, get, set, layerIds, layerAt, moduleAt, moduleOf, addressOf, segments, addSegment, deleteSegment,
  addModule, dropModule, effectPage, chooseEffect, possibleEffects, EFFECTS, dataAt, entriesOf,
} from './kurzweil-k1000-model.js';

const range = (a, n) => Array.from({ length: n }, (_, i) => a + i);
/** The layer the program pages show. */
export const view = { layer: 1 };
export const layerShown = (d) => { const l = layerIds(d); return l.includes(view.layer) ? view.layer : l[0] ?? 1; };

export const KEY = { [T.PROGRAM]: 'program', [T.INTONATION]: 'intonation', [T.VELOCITY]: 'velocity', [T.PRESSURE]: 'pressure', [T.PMAP]: 'pmap', [T.SETUP]: 'setup', [T.LIST]: 'list', [T.BINS]: 'bins' };
/** The banks of the ID lists, and the ID behind a place: IDs are 1 to 255, performance setups start at 0. */
export const firstId = (type) => (type === T.SETUP ? 0 : 1);
export const slotId = (type, bank, i) => (bank ? bank * 100 + i : i + firstId(type));
export const slotOf = (type, id) => (id < 100 ? [0, id - firstId(type)] : [Math.floor(id / 100), id % 100]);
export const slotsIn = (type, bank) => (bank === 2 ? 56 : bank ? 100 : 100 - firstId(type));

/** The program numbers of an image: the entries of its lists, and those of the programs in RAM (401 = ID 255). */
export function numbersOf(image) {
  const at = new Map(), of = new Map();
  for (const l of [3, 4, 1, 2]) {
    const h = LISTS[image]?.[`${T.LIST}:${l}`]; if (!h) continue;
    const d = hexBytes(h), a = dataAt(d);
    for (let i = 0; i < 100; i++) { const id = d[a + i]; if (!id) continue; const n = 100 * (l - 1) + i; at.set(n, id); if (!of.has(id)) of.set(id, n); }
  }
  const ram = (id) => 656 - id;
  return {
    /** The number that calls up program `id`; null when the unit has none for it. */
    numberOf: (id, inRam = false) => (!inRam && of.has(id) ? of.get(id) : id > 156 && id < 256 ? ram(id) : of.get(id) ?? null),
    idAt: (n) => at.get(n) ?? (n > 400 && n < 500 ? 656 - n : null),
    numbers: [...at.keys()].sort((a, b) => a - b),
  };
}
export const threeDigits = (n) => String(n).padStart(3, '0');

const LISTED = new Set([7, 12, 13, 18, 29, 30, 31]); // places in a chain, notes, controllers, control sources, program changes: something is chosen
const SOUNDFILE = 0x46;
const CHOICES = 40;
const HELP = {
  0x1000: 'The sampled sound the layer plays.', 0x1002: 'Louder towards the top (+) or the bottom (-) of the keyboard.', 0x100a: 'How much quieter soft notes are.', 0x1011: 'How far the soft pedal lowers the volume.',
  0x1015: 'While this source is on, notes start with the sound\'s other attack.', 0x1018: 'From this strength on, control source VTrig1 is on.', 0x101a: 'From this strength on, control source VTrig2 is on.',
  0x101d: 'On: layers with a higher number stay silent where this one plays.', 0x101e: 'A key let go during the attack: the attack goes on to its end.', 0x101f: 'A key let go early: the envelope goes on to its sustain.',
  0x0010: 'Makes the difference between soft and loud notes larger or smaller.', 0x0016: 'With several units on one MIDI line: 2/3 is the second of three. Each plays its share of the notes.', 0x000e: 'On: the message All Notes Off is not obeyed.',
};
const HELP2 = { 0x000f: HELP[0x0016], 0x0005: HELP[0x000e], 0x0008: 'Which number the unit sends when a program is selected on it.', 0x0009: 'Which program a received program change calls up. Off: none.' };

export function k1000Params(u) {
  const P = tableOf(u.os), N = NAMES[u.image], menus = u.os === 2 ? { ...MENUS, ...MENUS2 } : MENUS, numbers = numbersOf(u.image);
  const learned = {}; // names of the unit's own objects, by type, as the editor met them

  // ------------------------------------------------------------------ objects by name
  function nameFor(type, id, ctx) {
    const n = learned[type]?.[id] ?? (KEY[type] ? ctx?.names?.[KEY[type]]?.get?.(slotOf(type, id).join(':')) : null);
    return (n && n !== '(empty)' ? n : N[type]?.[id]) ?? null;
  }
  const learn = (type, id, name) => { (learned[type] ??= {})[id] = name; };
  const idText = (type, id, ctx) => { const n = nameFor(type, id, ctx); return n ? `${id} ${n}` : String(id); };
  function idsOf(type, ctx) {
    const ids = new Set([...Object.keys(N[type] ?? {}), ...Object.keys(learned[type] ?? {})].map(Number));
    const m = ctx?.names?.[KEY[type]];
    if (m?.forEach) m.forEach((n, k) => { if (n && n !== '(empty)') { const [b, i] = k.split(':').map(Number); ids.add(slotId(type, b, i)); } });
    if (type === T.PROGRAM) ids.delete(0);
    return [...ids].sort((a, b) => a - b);
  }
  /** [[ID, 'ID name']]; none: what 0 means. */
  function objects(type, ctx, now, none = null) {
    const list = idsOf(type, ctx).filter((id) => none === null || id).map((id) => [id, idText(type, id, ctx)]);
    if (none !== null) list.unshift([0, none]);
    return list.some(([v]) => v === now) || now === undefined || now === null ? list : [...list, [now, idText(type, now, ctx)]];
  }
  /** [[program number, 'number name']]: the entries of the unit's lists and the programs in RAM. */
  function programs(ctx, now, none = null) {
    const list = [...numbers.numbers, ...idsOf(T.PROGRAM, ctx).filter((id) => N[T.PROGRAM][id] === undefined && id > 156).map((id) => 656 - id).sort((a, b) => a - b)].map((n) => [n, numberText(n, ctx)]);
    if (none) list.unshift(none);
    return list.some(([v]) => v === now) || now === undefined ? list : [...list, [now, numberText(now, ctx)]];
  }
  const numberText = (n, ctx) => { const id = numbers.idAt(n), t = id && nameFor(T.PROGRAM, id, ctx); return t ? `${threeDigits(n)} ${t}` : threeDigits(n); };

  // ------------------------------------------------------------------ one value of the unit's table
  function ui(p) {
    const [, , , , text, ranges, label] = P[p], values = ranges.flatMap(([a, n]) => range(a, n + 1));
    if (typeof text === 'string') { const format = (v) => text.replace('#', v); return /Channel|SysX/.test(label) ? { control: 'list', options: values.map((v) => [v, format(v)]) } : { min: values[0], max: values.at(-1), format }; }
    if (text === 16) return { control: 'list', program: true, options: [[-1, 'Off']] };
    if (text >= 64) return { control: 'list', object: text, options: [] };
    const map = TEXTS[text], named = values.filter((v) => map[v]);
    if (named.length <= CHOICES || LISTED.has(text)) return { control: 'list', options: named.map((v) => [v, map[v]]) };
    if (named.at(-1) - named[0] === named.length - 1) return { min: named[0], max: named.at(-1), format: (v) => map[v] ?? String(v) };
    return { min: 0, max: named.length - 1, format: (i) => map[named[Math.max(0, Math.min(named.length - 1, i))]], values: named };
  }
  const other = (p, v) => TEXTS[P[p][4]]?.[v] ?? String(v);
  /** What the control shows beside its usual choices, for a stored value the unit's own page would not make. */
  function beyond(p, x, now, ctx) {
    if (x.object) return { options: objects(x.object, ctx, now, x.object === T.PMAP ? 'Off' : null) };
    if (x.program) return { options: programs(ctx, now, [-1, 'Off']) };
    if (x.options) return x.options.some(([v]) => v === now) ? {} : { options: [...x.options, [now, other(p, now)]] };
    return x.values || (now >= x.min && now <= x.max) ? {} : { min: Math.min(x.min, now), max: Math.max(x.max, now) };
  }
  /** o: {key, section, group, label, layer: true for the layer shown, zone, hide(d), more(d, now)}. */
  function param(p, o = {}) {
    const x = ui(p), { zone = 0, hide, more, layer, ...rest } = o, l = (d) => (layer ? layerShown(d) : 1), { values, object, program, ...show } = x;
    const raw = (d) => get(d, p, l(d), zone, P), near = (v) => { let best = 0; values.forEach((w, i) => { if (Math.abs(w - v) < Math.abs(values[best] - v)) best = i; }); return best; };
    const help = (u.os === 2 ? HELP2[p] : null) ?? (u.os === 2 && p < 0x100 ? undefined : HELP[p]);
    return {
      key: p.toString(16), label: P[p][6], ...show, ...(help ? { help } : {}), ...rest,
      get: (d) => { const v = raw(d); return v === null ? show.options?.[0]?.[0] ?? show.min ?? 0 : values ? near(v) : v; },
      set: (d, v) => { set(d, p, values ? values[Math.max(0, Math.min(values.length - 1, v))] : v, l(d), zone, P); },
      dynamic: (d, ctx) => { const v = raw(d); if (v === null || hide?.(d)) return { hidden: true }; return { ...beyond(p, x, v, ctx), ...(more?.(d, v) ?? {}) }; },
    };
  }
  const has = (p) => !!P[p] && P[p][0] >= 0;
  const menu = (m) => (menus[m] ?? []).map(([p]) => p).filter(has);

  // ------------------------------------------------------------------ programs
  const L = (d) => layerAt(d, layerShown(d)), fxOf = (d) => d[L(d) + 12];
  function layerText(d, id) { const a = layerAt(d, id), sf = d[a + 4], more = d[a + 13], fx = d[a + 12]; return `${id}${more ? `-${id + more}` : ''} ${N[SOUNDFILE][sf] ?? `Sound ${sf}`}${fx > 1 ? `, ${fxText(fx)}` : ''}`; }
  const chooser = (section) => ({
    key: `layer@${section}`, section, group: 'Layer', label: 'Show layer', view: true, relayout: true, control: 'list', options: [[1, '1']], get: layerShown, set: (_d, v) => { view.layer = v; },
    dynamic: (d) => ({ options: layerIds(d).map((id) => [id, layerText(d, id)]) }),
  });
  const FXMENU = Object.fromEntries(Object.keys(TITLES).map((m) => [m, menu(m)]).filter(([, l]) => l[0] > 0x6000).map(([m, l]) => [l[0] >> 8, m]));
  const fxText = (e) => (e === 0 ? 'Modular' : e === 1 ? 'None' : TITLES[FXMENU[effectPage(e)]] ?? String(e));
  /** A module that a program may have or not. */
  const flag = (page, d) => { const m = moduleOf(page), a = moduleAt(d, page, layerShown(d)); return a >= 0 && !!(d[a + (m[0] === 0x53 ? 3 : 2)] & 128); }; // made by a compiled effect
  const anyModular = (d) => layerIds(d).some((l) => !d[layerAt(d, l) + 12]);
  function module(m, section, inEffects, extra) {
    const list = menu(m), page = list[0] >> 8, group = TITLES[m], global = moduleOf(page)[2];
    const hide = (d) => (global ? !anyModular(d) || flag(page, d) : !inEffects && !!fxOf(d));
    return [{
      key: `on.${page.toString(16)}`, section, group, label: 'Used', control: 'list', relayout: true, options: [[0, 'No'], [1, 'Yes']], help: 'A new one starts with the unit\'s own first values.',
      get: (d) => (moduleAt(d, page, layerShown(d)) >= 0 ? 1 : 0), set: (d, v) => { if (v === (moduleAt(d, page, layerShown(d)) >= 0 ? 1 : 0)) return; (v ? addModule : dropModule)(d, page, layerShown(d)); }, dynamic: (d) => (hide(d) ? { hidden: true } : {}),
    }, ...(extra ? extra(page, group, section, hide) : []), ...list.map((p) => param(p, { section, group, layer: true, hide, ...(extra ? envelopeItem(p, page) : {}) }))];
  }
  // envelopes: up to seven segments, then how it ends
  const counted = (page) => (id, label, rel, group, section, hide) => ({
    key: `${id}.${page.toString(16)}`, section, group, label, control: 'list', relayout: true, options: range(rel ? 0 : 1, rel ? 8 : 7).map((n) => [n, String(n)]), help: 'More are added at the end, fewer are taken from the end.',
    get: (d) => { const s = segments(d, page, layerShown(d)); return s ? s[rel ? 'release' : 'attack'] : rel ? 0 : 1; },
    set: (d, v) => { const l = layerShown(d), n = () => segments(d, page, l)?.[rel ? 'release' : 'attack'] ?? v; while (n() < v) if (!addSegment(d, page, l, rel, n())) return; while (n() > v) if (!deleteSegment(d, page, l, rel, n() - 1)) return; },
    dynamic: (d) => (hide(d) || moduleAt(d, page, layerShown(d)) < 0 ? { hidden: true } : {}),
  });
  const envelopeExtra = (page, group, section, hide) => { const c = counted(page); return [c('att', 'Attack segments', false, group, section, hide), c('rel', 'Release segments', true, group, section, hide)]; };
  function envelopeItem(p, page) {
    const n = p & 255, end = page << 8 | (n < 0x12 ? 0x0e : 0x20), release = n >= 0x12, l = layerShown;
    if (n === 0x0e || n === 0x20) return { relayout: true, more: (d, now) => { const count = d[moduleAt(d, page, l(d)) + (release ? REL : ATT)], all = ui(p).options; return { options: all.filter(([v]) => v < 2 || count > 2 || v === now) }; } };
    const type = (d) => get(d, end, l(d));
    if (n === 0x0f || n === 0x21) return { more: (d) => (type(d) ? { hidden: true } : {}) };
    if (n === 0x10 || n === 0x22) return { control: 'list', more: (d, now) => { const count = d[moduleAt(d, page, l(d)) + (release ? REL : ATT)] - 1; return type(d) < 2 ? { hidden: true } : { options: range(1, Math.max(count - 0, now)).map((v) => [v, String(v)]) }; } };
    if (n === 0x11 || n === 0x23) return { more: (d) => (type(d) < 2 ? { hidden: true } : {}) };
    return {};
  }
  const seconds = (v) => parseFloat(TEXTS[24][v]) || 0;
  function envelope(page, bipolar) {
    const key = (n) => (page << 8 | n).toString(16);
    return (ps, d) => {
      const s = d && segments(d, page, layerShown(d)); if (!s || !ps.some((p) => p.key === key(0))) return false;
      const times = [], levels = [], stage = (from, n) => { for (let i = 0; i < n; i++) { times.push(key(from + 2 * i)); levels.push(key(from + 2 * i + 1)); } }, end = (n) => get(d, page << 8 | n, layerShown(d));
      stage(0, s.attack);
      if (end(0x0e) === 0) { times.push(key(0x0f)); levels.push(0); }
      const sustain = times.length - 1;
      stage(0x12, s.release);
      times.push(key(0x21)); levels.push(0);
      const value = (k, v) => ui(parseInt(k, 16)).values?.[v] ?? v;
      return { times, levels, start: 0, sustain, time: (v, k) => seconds(value(k, v)), ...(bipolar ? { bipolar: true } : {}) };
    };
  }
  const LAYER = {
    'Sound and keys': [0x1000, 0x1003, 0x1004, 0x1005, 0x1006, 0x1007, 0x1010, 0x100f],
    Level: [0x1001, 0x1002, 0x100a, 0x1016, 0x1012, 0x1013, 0x1014, 0x1011, 0x1017],
    'When it sounds': [0x1009, 0x101c, 0x101d, 0x1015, 0x1018, 0x1019, 0x101a, 0x101b],
    'Pedals and release': [0x100b, 0x100c, 0x100d, 0x100e, 0x101e, 0x101f],
  };
  function programParams() {
    const out = [0x101, 0x102, 0x103].filter(has).map((p) => param(p, { section: 'common', group: 'Program', ...(p === 0x103 ? { help: 'The program change the unit sends with this program. TxPMap: the one of its map.' } : {}) }));
    out.push(chooser('layer'));
    for (const [group, list] of Object.entries(LAYER)) for (const p of list.filter(has)) out.push(param(p, { section: 'layer', group, layer: true }));
    out.push(chooser('fx'), {
      key: '1008', section: 'fx', group: 'Effect', label: 'FX', control: 'list', relayout: true, options: [0, ...EFFECTS].map((e) => [e, fxText(e)]), help: 'A ready-made effect with a few values. Modular: its parts, open to change.',
      get: fxOf, set: (d, v) => { chooseEffect(d, layerShown(d), v); }, dynamic: (d) => ({ options: possibleEffects(d, layerShown(d)).map((e) => [e, fxText(e)]) }),
    });
    for (const [page, m] of Object.entries(FXMENU)) for (const p of menu(m)) out.push(param(p, { section: 'fx', group: TITLES[m], layer: true, hide: (d) => effectPage(fxOf(d)) !== Number(page) }));
    out.push(chooser('env'), ...module(17, 'env', true, envelopeExtra), ...module(21, 'env', true), ...module(18, 'env', false, envelopeExtra));
    out.push(chooser('mod'), ...[19, 20, 7, 8, 11, 12, 15, 16].flatMap((m) => module(m, 'mod', false)));
    out.push(...[9, 10, 13, 14].flatMap((m) => module(m, 'global', false)));
    return out;
  }

  // ------------------------------------------------------------------ the small objects
  const smallParams = {
    [T.INTONATION]: () => menu(2).map((p) => param(p, { section: 'main', group: 'Cents from equal' })),
    [T.VELOCITY]: () => menu(3).map((p) => param(p, { section: 'main', group: 'Velocity' })),
    [T.PRESSURE]: () => menu(60).map((p) => param(p, { section: 'main', group: 'Pressure' })),
  };
  const outside = (d, i) => i < u16(d, 4) || i >= u16(d, 4) + entriesOf(d), entry = (d, i) => dataAt(d) + i - u16(d, 4);
  /** 100 (list) or 128 (OS 2.1's program map) entries, each a program's ID. */
  const tableParams = (count, perSection, label, group) => range(0, count).map((i) => ({
    key: `e${i}`, section: `s${Math.floor(i / perSection)}`, group: group(Math.floor(i / perSection)), label: label(i), control: 'list', options: [],
    get: (d) => (outside(d, i) ? 0 : d[entry(d, i)]), set: (d, v) => { if (!outside(d, i)) d[entry(d, i)] = v; }, dynamic: (d, ctx) => (outside(d, i) ? { hidden: true } : { options: objects(T.PROGRAM, ctx, d[entry(d, i)], 'None') }),
  }));
  const listParams = () => tableParams(100, 20, (i) => threeDigits(i), (s) => `Entries ${s * 20}-${s * 20 + 19}`);
  const pmapParams = () => tableParams(128, 32, (i) => `Change ${i + 1}`, (s) => `Program changes ${s * 32 + 1}-${s * 32 + 32}`);
  const BINNED = [[T.VELOCITY, 'Velocity map'], [T.PRESSURE, 'Pressure map'], [T.INTONATION, 'Intonation table'], [T.SETUP, 'Setup']];
  /** Buttons of the bins: a program number, or an object of another kind (its type and ID). */
  const binParams = () => range(0, 30).map((i) => {
    const at = (d) => dataAt(d) + 2 * (i - u16(d, 4)), text = (v, ctx) => { const k = BINNED.find(([t]) => t === v >> 8); return v < 0x4000 ? numberText(v, ctx) : `${k?.[1] ?? `Object ${(v >> 8).toString(16)}`} ${idText(v >> 8, v & 255, ctx)}`; };
    return {
      key: `b${i}`, section: 'main', group: `Bank ${'ABC'[Math.floor(i / 10)]}`, label: `${'ABC'[Math.floor(i / 10)]}${i % 10}`, control: 'list', options: [], get: (d) => (outside(d, i) ? 0 : u16(d, at(d))), set: (d, v) => { if (!outside(d, i)) put16(d, at(d), v); },
      dynamic: (d, ctx) => { if (outside(d, i)) return { hidden: true }; const now = u16(d, at(d)), list = [...programs(ctx), ...BINNED.flatMap(([t]) => objects(t, ctx).map(([id]) => [t << 8 | id, text(t << 8 | id, ctx)]))]; return { options: list.some(([v]) => v === now) ? list : [...list, [now, text(now, ctx)]] }; },
    };
  });
  const setupParams = () => {
    const all = menu(63), zones = all.filter((p) => (p & 255) < 6 || (p & 255) >= 13), order = [0xa0d, 0xa0f, 0xa0e, ...zones.filter((p) => (p & 255) < 6)];
    return [...all.filter((p) => !zones.includes(p)).map((p) => param(p, { section: 'common', group: (p & 255) < 11 ? 'Controllers send' : 'Keyboard splits' })),
      ...[2, 0, 1].flatMap((z) => order.map((p) => param(p, { key: `z${z}.${p.toString(16)}`, zone: z, section: `z${z}`, group: ZONES[z], ...((p & 255) < 4 && p !== 0xa00 ? { relayout: true, help: 'Only one zone at a time has it.' } : {}) })))];
  };

  // ------------------------------------------------------------------ Master and its sixteen channels
  const GROUPS = u.os === 2
    ? { Tuning: [1, 2, 0xa, 0xb, 0xc], 'Playing': [3, 0xe, 4, 0xf], 'MIDI receive': [0, 9, 8, 5, 6, 7, 0xd], 'Controllers send': [0x11, 0x12, 0x13, 0x14, 0x15] }
    : { Tuning: [0xa, 0xb, 6, 7, 8], 'Playing': [2, 3, 0x10, 0xd, 0x11, 0x12, 0xc, 0x16], 'MIDI receive': [9, 1, 0xe, 0xf, 0x13, 0x14, 0x15], 'MIDI send': [0, 0x18, 0x17, 0x1a, 5], 'Controllers send': [0x700, 0x701, 0x702, 0x703, 0x704, 0x705] };
  const SECTION = { Tuning: 'master', Playing: 'master', 'MIDI receive': 'midi', 'MIDI send': 'midi', 'Controllers send': 'ctl' };
  const RUNNING = new Set(u.os === 2 ? [0x10] : [4, 0x19]); // Kbd Control, Local Ctl: not kept in the Master object; PList: part of the channel's program number
  const programAt = (n) => (u.os === 2 ? 32 + n : 160 + 2 * n);
  const masterParams = () => [
    { key: 'mode', section: 'midi', group: 'MIDI receive', label: 'Play mode', control: 'list', options: [[1, 'Omni'], [2, 'Poly'], [3, 'Multi']], help: 'Omni: every channel plays the basic channel\'s program. Poly: only the basic channel. Multi: each channel has its own.', get: (d) => d[4], set: (d, v) => { d[4] = v; }, dynamic: (d) => ([1, 2, 3].includes(d[4]) ? {} : { options: [[1, 'Omni'], [2, 'Poly'], [3, 'Multi'], [d[4], String(d[4])]] }) },
    ...Object.entries(GROUPS).flatMap(([group, list]) => list.map((p) => param(p, { section: SECTION[group], group }))),
    ...range(0, 16).flatMap((n) => {
      const o = { section: `c${n + 1}`, group: `Channel ${n + 1}` }, a = programAt(n);
      return [
        ...(u.os === 2 ? [] : [{ ...o, key: `c${n + 1}.on`, label: 'Channel', control: 'list', options: [[1, 'On'], [0, 'Off']], get: (d) => (d[64 + n] & 128 ? 0 : 1), set: (d, v) => { d[64 + n] = (d[64 + n] & 127) | (v ? 0 : 128); } }]),
        u.os === 2
          ? { ...o, key: `c${n + 1}.program`, label: 'Program', control: 'list', options: [], get: (d) => d[a], set: (d, v) => { d[a] = v; }, dynamic: (d, ctx) => ({ options: objects(T.PROGRAM, ctx, d[a], '0 None') }) }
          : { ...o, key: `c${n + 1}.program`, label: 'Program', control: 'list', options: [], get: (d) => u16(d, a), set: (d, v) => put16(d, a, v), dynamic: (d, ctx) => ({ options: programs(ctx, u16(d, a), [0, '000 None']) }) },
        ...menu(40).map((p) => param(p, { ...o, key: `c${n + 1}.${p.toString(16)}`, zone: n })),
      ];
    }),
  ];
  return {
    P, N, numbers, nameFor, idText, learn, objects, programs, numberText, param, menu, effectMenus: FXMENU, RUNNING, fxText, layerText,
    programParams, smallParams, listParams, pmapParams, binParams, setupParams, masterParams,
    envelopes: { [TITLES[17]]: { envelope: envelope(0x38) }, [TITLES[18]]: { envelope: envelope(0x39, true) }, [TITLES[21]]: { envelope: false }, ...Object.fromEntries([11, 12, 13, 14].map((m) => [TITLES[m], { envelope: false }])) },
  };
}
/** The zones as they are stored: the unit writes C-, R- and L- before their values. */
export const ZONES = ['C (middle)', 'R (high)', 'L (low)'];
