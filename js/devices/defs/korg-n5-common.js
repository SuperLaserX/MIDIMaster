// Korg N1, N1R, N5 and N5EX: their pages and the editor definition, from Korg's MIDI document and manuals. docs/devices/korg-n5.md.
//
// As on the NS5R, a program, combination or drum kit is edited in a mode of its own, with the sound that the Upper part of the performance plays.
// The first change goes there and sends the record whole; later ones go alone. The editor works in performance play mode otherwise: a
// performance is its 16 parts, its common settings and its effect, which the Effect page edits.

import { toast } from '../../core/ui/dom.js';
import { readParam } from '../../core/model/memmap.js';
import { changedAt } from '../generic/namefield.js';
import * as X from './korg-n5-codec.js';
import * as NP from './korg-ns5r-params.js';
import * as P from './korg-n5-params.js';
import * as I from './korg-n5-init.js';
import { translators } from './korg-n5-translate.js';
import { simulate as demo } from './korg-n5-sim.js';
import { drumsOf } from './korg-n5-data.js';

const { M, FN, MODE, SIZE, PERF } = X;
const now = () => globalThis.performance?.now?.() ?? Date.now();
const ch = (ctx) => (ctx?.deviceId ?? 0) & 15;
const START = { program: [80, 0, 0], combi: [88, 0, 0], kit: [62, 0, 72] };
const WHAT = { program: 'program', combi: 'combination', kit: 'drum kit', effect: 'effect', performance: 'performance', global: 'global settings' };
const ONE = { program: FN.program, combi: FN.combi, kit: FN.kit, effect: FN.effect, performance: FN.performance };
const MODES = ['global', 'multi', 'edit part', 'performance', 'edit performance', 'edit combination', 'edit program', 'edit drum kit', 'edit effect'];
const REPLIES = ['done', 'wrong check sum', 'refused (protected, or another mode)', 'wrong value'];
/** The fixed kits that a part can play, by number. */
const FIXED_KITS = P.KIT_PLACES.map((_p, k) => k).filter((k) => k < P.USER_KITS && P.KIT_PLACES[k]);

/**
 * An editor of the family. model: { name, member (identity), sounds, drums: with the later multisounds and drum samples, four: outputs 3 and 4,
 * keys: range of the split point, rack: the N1R, setup: unitSetup }
 */
export function definition(model) {
  const NAME = model.name;
  const PARAMS = P.paramsOf(model);
  const T = translators(model);
  /** What is known of the unit, from what was sent to it (track). mode; upper: the Upper part; holds: the kind of sound it plays; at: the sound last opened of each kind. */
  const unit = { mode: null, upper: null, holds: null, bank: [0, 0], at: { ...START }, api: null, said: -1e9 };
  const page = (key) => (unit.api?.g?.loadedKeys?.has?.(key) ? unit.api.g.objectData[key] : null);
  const partNow = () => { const d = page('performance'); return d ? d[PERF.common + 2] & 15 : unit.upper ?? 0; };

  // ---------------------------------------------------------------- messages
  const RX_PROGRAM = 0x23;
  /** A part's sound; it takes one only while its Rx Program Change is on. mode: 1 for a drum kit. */
  const partSound = (c, n, mode, place) => {
    const d = page('performance');
    const off = d && !(d[P.partAt(n) + 5] & 0x40);
    const rx = (v) => M.address(c, [1, n, RX_PROGRAM], v);
    return [...(off ? [rx(1)] : []), M.address(c, [1, n, 0x0a], mode), ...X.selectPart(c, n, place), ...(off ? [rx(0)] : [])];
  };
  /** What kind of sound part n of a performance plays. */
  const kindOf = (d, n) => { const a = P.partAt(n); return d[a + 7] ? 'kit' : P.isCombiBank(P.bankOf(d[a], d[a + 1])) ? 'combi' : 'program'; };
  /** Follows a message that goes out: only what was sent counts, a page also builds messages without sending them. */
  function track(m) {
    if (m.fn === FN.mode) unit.mode = m.mode;
    if (m.fn === FN.performance && m.sum) { unit.upper = m.data[PERF.common + 2] & 15; unit.holds = kindOf(m.data, unit.upper); }
    if (m.fn === FN.param && unit.mode === MODE.performance && !m.no[0]) {
      if (m.no[1] === 0) { unit.holds = null; unit.upper = null; }
      if (m.no[1] === 1) { if (unit.upper !== m.value) unit.holds = null; unit.upper = m.value; }
    }
    if (m.fn !== FN.address || m.at[0] !== 1 || m.at[1] !== partNow()) return;
    const [v] = m.values;
    if (m.at[2] < 2) unit.bank[m.at[2]] = v;
    if (m.at[2] === 2) { const [msb, lsb] = unit.bank; unit.holds = P.isCombiBank(P.bankOf(msb, lsb)) ? 'combi' : P.playsKit(msb, lsb, v) ? 'kit' : 'program'; }
  }
  /** Into the mode of a kind; open: with the sound last opened there; asIs: with the sound that the Upper part plays. */
  function enter(kind, ctx, open = false, asIs = false) {
    const c = ch(ctx);
    if (unit.mode === MODE[kind] && !open) return [];
    const out = [M.setMode(c, MODE.performance)];
    if (START[kind] && (open || (unit.holds !== kind && !asIs))) {
      const n = partNow();
      out.push(M.upper(c, n), ...partSound(c, n, kind === 'kit' ? 1 : 0, unit.at[kind]));
      const d = page('performance');
      if (d) P.putSound(d, P.partAt(n), unit.at[kind]);
    }
    if (kind !== 'performance') out.push(M.setMode(c, MODE[kind]));
    return out;
  }
  const record = (kind, d, ctx) => [...enter(kind, ctx), M.dump(ch(ctx), ONE[kind], d)];
  const whole = (kind) => (d, ctx) => {
    const out = record(kind, d, ctx);
    if (kind === 'performance') shareFx(d.slice(PERF.effect), 'effect');
    if (kind === 'effect') shareFx(d, 'performance');
    return out;
  };
  /** The change of one parameter in an edit mode, or null: it travels with the record. */
  function changeOf(p, d, c) {
    const no = p.whole ? null : p.no?.(d);
    if (!no) return null;
    const v = readParam(d, p);
    return M.param(c, no, p.message ? p.message(v, d) : v);
  }
  const sendParam = (kind) => (p, _v, d, ctx) => {
    if (unit.mode !== MODE[kind]) return whole(kind)(d, ctx);
    if (kind === 'effect') shareFx(d, 'performance');
    const one = changeOf(p, d, ch(ctx));
    return one ? [one] : record(kind, d, ctx);
  };

  // ---------------------------------------------------------------- what two pages show of the same memory
  function shareFx(fx, to) { const d = page(to); if (d) d.set(fx, to === 'effect' ? 0 : PERF.effect); }
  /** A sound on the Upper part brings its effect along: the page reads the effect again when it is opened. */
  const staleFx = () => unit.api?.g?.loadedKeys?.delete?.('effect');

  // ---------------------------------------------------------------- reading
  async function ask(api, bytes, fn, timeout = 4000) {
    unit.api = api;
    const of = fn === FN.names ? FN.namesReq : X.requestOf(fn);
    const r = await api.g.client.request(bytes, { match: (_m, raw) => { const m = X.parse(raw); return m?.fn === fn || (m?.fn === FN.reply && m.of === of); }, timeout });
    const m = X.parse(Uint8Array.from(r.raw ?? r));
    const d = fn === FN.names ? (m?.fn === fn && m.sum ? m.data : null) : X.dataOf(m, fn);
    if (!d) unit.mode = null;
    return d;
  }
  /** Reads go one after the other: each may need another mode. before: what goes to the unit first. */
  let last = Promise.resolve();
  function readEdit(kind, api, open = false, before = null) {
    const mine = last.then(() => { unit.api = api; const out = before?.(); if (out?.length) api.send(out); return readNow(kind, api, open); });
    last = mine.catch(() => {});
    return mine;
  }
  async function readNow(kind, api, open) {
    const mode = await api.g.client.request(M.modeReq(ch(api.ctx)), { match: (_m, raw) => X.parse(raw)?.fn === FN.mode, timeout: 3000 });
    unit.mode = X.parse(Uint8Array.from(mode.raw ?? mode)).mode; // the panel may have changed it
    const out = enter(kind, api.ctx, open, !unit.holds); // what the part plays is not known: as it is
    if (out.length) api.send(out);
    const d = await ask(api, M.request(ch(api.ctx), ONE[kind]), ONE[kind], kind === 'performance' ? 6000 : 4000);
    if (!d) throw new Error(START[kind] ? `The Upper part plays no ${WHAT[kind]}. Open a ${WHAT[kind]} from the list.` : `The ${NAME} did not give its ${WHAT[kind]}.`);
    if (START[kind]) { unit.holds = kind; if (open) staleFx(); }
    if (kind === 'performance') { unit.upper = d[PERF.common + 2] & 15; unit.holds = kindOf(d, unit.upper); shareFx(d.slice(PERF.effect), 'effect'); }
    if (kind === 'effect') shareFx(d, 'performance');
    return d;
  }
  const first = (fns, size) => (msgs) => { for (const r of msgs) { const m = X.parse(r); if (m && fns.includes(m.fn) && m.sum && m.data.length >= size) return m.data.slice(0, size); } return null; };
  /** The unit says no: to a mode, a record or a store. */
  function refused(m) {
    if (m?.fn !== FN.reply || !m.code || now() - unit.said < 5000) return;
    const store = m.of >= 0x41 && m.of <= 0x46;
    if (!store && m.of !== FN.mode && !X.sizeOf(m.of)) return;
    unit.said = now();
    if (m.of !== FN.mode || m.code === X.REPLY.conditions) unit.mode = null;
    toast(store ? 'Not stored: PROTECT is on (Global).' : `The ${NAME} did not take it: PROTECT is on (Global), or its panel left the page. Press Send.`, 'warn', 7000);
  }
  const receiveAs = (kind) => (raw) => { const m = X.parse(raw); if (!m) return null; refused(m); return X.dataOf(m, kind === 'global' ? FN.global : ONE[kind]); };

  // ---------------------------------------------------------------- programs, combinations, kits, effects
  /** The names of a bank from the unit. nameBank(b): its number there, or null. */
  const readNames = (nameBank) => async (api, b, onName) => {
    const n = nameBank(b);
    const d = n === null ? null : await ask(api, M.names(ch(api.ctx), n), FN.names, 6000);
    if (!d) throw new Error(`The ${NAME} did not send these names.`);
    X.slices(d, X.nameLength(n)).slice(0, 100).forEach((x, i) => onName(i, X.text(x, 0, X.nameLength(n))));
  };
  function sound(kind, o) {
    const send = whole(kind);
    const at = (b, i) => { unit.at[kind] = o.place(b, i); return []; };
    return {
      key: kind, size: SIZE[kind], cols: 3, page: o.label, label: o.label, icon: o.icon, params: PARAMS[kind], sections: o.sections, init: o.init,
      fetch: (api) => readEdit(kind, api), sendParam: sendParam(kind), receive: receiveAs(kind),
      sendAll: { label: 'Send', title: `Send the whole ${WHAT[kind]} to the edit buffer; nothing is stored`, build: send, memory: false },
      toSyx: (d, ctx) => M.dump(ch(ctx), ONE[kind], d), fromSyx: first([ONE[kind], o.all], SIZE[kind]),
      actions: [{ label: 'Init', title: 'A plain starting point; nothing is stored', run: (api) => { const d = o.init(); api.setData(d); api.send(send(d, api.ctx)); } }],
      slots: {
        label: `${o.label}s`, banks: o.banks, count: o.count, slotLabel: o.slotLabel ?? ((_b, i) => P.three(i)), names: o.names, writable: o.writable,
        recall: o.load ?? ((b, i, ctx) => { at(b, i); staleFx(); return enter(kind, ctx, true); }),
        fetch: o.load ? (api, b, i) => readEdit(kind, api, false, () => o.load(b, i, api.ctx)) : (api, b, i) => readEdit(kind, api, true, () => at(b, i)),
        ...(o.scan ? { scanBank: o.scan } : {}),
        store: (b, i, ctx, d) => [...send(d, ctx), M.store(ch(ctx), kind, o.storeAt ? o.storeAt(b, i) : i)],
      },
      toCommon: T[`${kind}ToCommon`], fromCommon: T[`${kind}FromCommon`], ...o.more,
    };
  }
  const named = (kind, n = 10) => ({ name: (d) => X.text(d, 0, n), setName: (d, t) => NP.names(n).set(d, t), nameField: NP.names(n, { send: (d, ctx, before) => (changedAt(d, before, 0, n).length ? whole(kind)(d, ctx) : []) }) });
  const banksOf = (labels) => labels.map((l) => [P.bankAt(l), l === 'PrgU' || l === 'CmbU' ? `${l} (own)` : l]);
  const placeOf = (b, i) => [P.BANKS[b].msb, P.BANKS[b].lsb, i];
  const FIXED = P.BANKS.map((b) => b.label).filter((l) => !/^(Prg|Cmb|rDrm|kDrm|yDr|\*)/.test(l));
  const namesOf = (b) => P.BANKS[b].names?.map((x) => x || '-') ?? null;
  const NAMED = ['CmbU', 'CmbA', 'CmbB', 'CmbC', 'PrgU', 'PrgA', 'PrgB', 'PrgC'];
  const nameBank = (b) => { const i = NAMED.indexOf(P.BANKS[b].label); return i < 0 ? null : i; };
  const own = (label) => (b) => b === P.bankAt(label);

  const programObj = sound('program', {
    label: 'Program', icon: '◆', sections: P.PROGRAM_SECTIONS, init: I.initProgram, all: FN.programs, banks: banksOf(['PrgU', 'PrgA', 'PrgB', 'PrgC', ...FIXED]), names: namesOf, place: placeOf, count: P.soundCount, slotLabel: P.soundNumber, writable: own('PrgU'), scan: readNames(nameBank),
    more: { ...named('program'), autoLoad: true, namesFrom: ['effect'], groupInfo: NP.PROGRAM_GROUPS, note: 'The program of the Upper part. Changes play at once; Store keeps them in bank PrgU.', emptySection: (s) => (s === 'osc2' ? 'Oscillator 2 plays in DOUBLE mode (Common).' : null) },
  });
  const combiObj = sound('combi', {
    label: 'Combination', icon: '▤', sections: P.COMBI_SECTIONS, init: I.initCombi, all: FN.combis, banks: banksOf(['CmbU', 'CmbA', 'CmbB', 'CmbC']), names: namesOf, place: placeOf, count: 100, writable: own('CmbU'), scan: readNames(nameBank),
    more: { ...named('combi'), fetchOnOpen: false, namesFrom: ['program', 'effect'], note: 'Eight timbres that the Upper part plays together. Changes play at once; Store keeps them in bank CmbU.' },
  });
  const kitCells = new Map(PARAMS.kit.filter((p) => p.column).map((p) => [`${p.note}:${p.column}`, p]));
  const drums = drumsOf(model.drums);
  const kitObj = sound('kit', {
    label: 'Drum kit', icon: '▦', sections: [{ key: 'keys', label: 'Drums' }], init: I.initKit, all: FN.kits, banks: [[0, 'User kits'], [1, 'Fixed kits']], count: (b) => (b ? FIXED_KITS.length : 2), slotLabel: (b, i) => P.three(b ? FIXED_KITS[i] : P.USER_KITS + i),
    names: (b) => (b ? FIXED_KITS.map((k) => P.KITS[k]) : P.KITS.slice(P.USER_KITS)), place: (b, i) => P.KIT_PLACES[b ? FIXED_KITS[i] : P.USER_KITS + i], writable: (b) => b === 0,
    more: {
      kit: {
        label: 'Drums', columns: P.KIT_COLUMN_LABELS, param: (_m, col, note) => kitCells.get(`${note}:${col}`), channel: () => null, section: 'keys',
        maps: (d) => [{ key: 0, label: 'Kit', kit: { label: '', notes: P.list(P.KIT_KEYS[1] - P.KIT_KEYS[0] + 1, (i) => ({ note: P.KIT_KEYS[0] + i, label: drums[(d[14 * i] << 8) | d[14 * i + 1]] ?? '?' })) } }],
      },
      fetchOnOpen: false, note: 'A drum on each key from C0 to C8. Changes play at once; Store keeps them in a user kit.',
      name: () => P.KITS[P.KIT_PLACES.findIndex((x) => x?.every((v, i) => v === unit.at.kit[i]))] ?? 'Drum kit',
    },
  });
  const effectObj = sound('effect', {
    label: 'Effect', icon: '≈', sections: NP.EFFECT_SECTIONS, init: I.initEffect, all: FN.effects, banks: [4, 0, 5, 6, 7, 1, 2, 3, 8].map((b) => P.FX_BANK_NAMES[b]), count: (b) => (b === 8 ? 128 : 100), slotLabel: (b, i) => P.three(b === 8 ? i + 1 : i), names: () => null, writable: (b) => b === 0 || b === 4,
    storeAt: (b, i) => (b === 4 ? i : 100 + i), scan: readNames((b) => (b === 8 ? null : P.FX_BANKS[b].names)),
    // an effect is opened by its number in the performance, not by a part
    load: (b, i, ctx) => { const c = ch(ctx); return [M.setMode(c, MODE.performance), M.address(c, [0, 0, 7], P.FX_BANKS[b].msb, 0, i), M.setMode(c, MODE.effect)]; },
    more: { ...named('effect', 8), autoLoad: true, note: 'The effect of the whole performance. Store keeps it in bank u or U, for the programs and combinations that use it.' },
  });

  // ---------------------------------------------------------------- the performance
  /** Volume, expression and pan are not taken while their receive switch is off (so the NS5R does). */
  const GATE_BIT = { 0x2a: 3, 0x2b: 4, 0x2c: 5 };
  const gateShut = (p, d) => !((d[P.partAt(p.part) + 4] >> GATE_BIT[p.gate]) & 1);
  const loadPerformance = (i, c) => [M.setMode(c, MODE.performance), M.loadPerformance(c, i)];
  const performanceObj = {
    key: 'performance', page: 'Performance', icon: '≡', label: 'Performance', size: SIZE.performance, cols: 3, autoLoad: true, params: PARAMS.performance, sections: P.PERFORMANCE_SECTIONS, init: I.initPerformance, namesFrom: ['program', 'combi', 'effect'],
    note: 'Sixteen parts, of which the keyboard plays the Upper and the Lower one, with the arpeggiator and the effect. Store keeps it in one of the 32 performances.',
    multi: {
      tab: 'parts', label: 'Parts', count: PERF.parts, section: (n) => `p${n}`, partLabel: (n) => `Part ${n + 1}`, on: (n, d) => d[P.partAt(n) + 3] < 32, channels: NP.CHANNELS.slice(0, 32),
      columns: [{ label: 'Channel', params: ['MIDI Channel'], role: 'channel' }, { label: 'Bank', params: ['Bank'] }, { label: 'Program', params: ['Program'], role: 'patch' }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Panpot'] }],
    },
    fetch: (api) => readEdit('performance', api),
    sendParam: (p, _v, d, ctx) => {
      const c = ch(ctx);
      if (p.effect) {
        const fx = d.slice(PERF.effect);
        shareFx(fx, 'effect');
        const one = unit.mode === MODE.effect ? changeOf(p, d, c) : null;
        return one ? [one] : record('effect', fx, ctx);
      }
      const out = enter('performance', ctx);
      if (p.sound) { const a = P.partAt(p.part); staleFx(); return [...out, ...partSound(c, p.part, d[a + 7], [d[a], d[a + 1], d[a + 2]])]; }
      const v = readParam(d, p);
      if (p.play !== undefined) return [...out, M.param(c, [0, p.play], v)];
      if (!p.at || (p.min === -25 && v === -25)) return [...out, M.dump(c, FN.performance, d)]; // "PRG" has no message
      const one = M.address(c, p.at, ...[p.wire ? p.wire(v) : v].flat());
      const gate = (on) => (p.gate && gateShut(p, d) ? [M.address(c, [1, p.part, p.gate], on)] : []);
      return [...out, ...gate(1), one, ...gate(0)];
    },
    sendAll: { label: 'Send', title: 'Replace the performance that the unit plays; nothing is stored', build: whole('performance'), memory: false },
    toSyx: (d, ctx) => M.dump(ch(ctx), FN.performance, d), fromSyx: first([FN.performance, FN.performances], SIZE.performance),
    receive: (raw, d) => {
      const m = X.parse(raw);
      if (!m) return null;
      refused(m);
      const x = X.dataOf(m, FN.effect);
      if (!x) return X.dataOf(m, FN.performance);
      const out = Uint8Array.from(d);
      out.set(x, PERF.effect);
      return out;
    },
    actions: [{ label: 'Init', title: 'A plain starting point; nothing is stored', run: (api) => { const d = I.initPerformance(); api.setData(d); api.send(whole('performance')(d, api.ctx)); } }],
    slots: {
      label: 'Performances', banks: [[0, 'Performances']], count: 32, slotLabel: (_b, i) => String(i + 1).padStart(2, '0'), names: () => P.list(32, (i) => `Performance ${i + 1}`), writable: () => true,
      recall: (_b, i, ctx) => { staleFx(); return loadPerformance(i, ch(ctx)); },
      fetch: (api, _b, i) => readEdit('performance', api, false, () => loadPerformance(i, ch(api.ctx))),
      store: (_b, i, ctx, d) => [...whole('performance')(d, ctx), M.store(ch(ctx), 'performance', i)],
    },
    toCommon: T.performanceToCommon, fromCommon: T.performanceFromCommon,
  };

  // ---------------------------------------------------------------- global
  const sendGlobal = (d, ctx) => [M.dump(ch(ctx), FN.global, d)];
  const globalObj = {
    key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: SIZE.global, cols: 3, autoLoad: true, params: PARAMS.global, sections: P.GLOBAL_SECTIONS, groupInfo: P.GLOBAL_GROUPS, init: I.initGlobal,
    fetch: async (api) => { const d = await ask(api, M.request(ch(api.ctx), FN.global), FN.global); if (!d) throw new Error(`The ${NAME} did not give its global settings.`); return d; },
    sendParam: (_p, _v, d, ctx) => sendGlobal(d, ctx), sendAll: { label: 'Send', title: 'Replace the unit\'s global settings', build: sendGlobal, memory: true },
    toSyx: (d, ctx) => M.dump(ch(ctx), FN.global, d), fromSyx: first([FN.global], SIZE.global), receive: receiveAs('global'),
  };

  // ---------------------------------------------------------------- files, dumps
  const ALL_OF = { [FN.programs]: ['program', 'Program U:', 'All programs (replaces bank PrgU)'], [FN.combis]: ['combi', 'Combination U:', 'All combinations (replaces bank CmbU)'], [FN.kits]: ['kit', 'User Kit ', 'Both user kits'], [FN.effects]: ['effect', 'Effect ', 'All effects (replaces banks u and U)'], [FN.performances]: ['performance', 'Performance ', 'All performances'] };
  const ONES = { [FN.program]: 'Program (edit buffer)', [FN.combi]: 'Combination (edit buffer)', [FN.kit]: 'Drum kit (edit buffer)', [FN.effect]: 'Effect (edit buffer)', [FN.performance]: 'Performance (edit buffer)', [FN.global]: 'Global settings' };
  const nameOf = (kind, d, label) => (kind === 'program' || kind === 'combi' ? X.text(d, 0, 10) : kind === 'effect' ? X.text(d, 0, 8) : label);
  /** The way of a record into its edit buffer from any state of the unit. */
  const way = (c, kind) => (kind === 'global' ? [] : [M.setMode(c, MODE.performance), ...(START[kind] ? [M.upper(c, 0), M.address(c, [1, 0, 0x0a], kind === 'kit' ? 1 : 0), ...X.selectPart(c, 0, START[kind])] : []), ...(kind === 'performance' ? [] : [M.setMode(c, MODE[kind])])]);
  const slotName = (kind, label, n) => (kind === 'effect' ? `${label}${n < 100 ? 'u' : 'U'}:${P.three(n % 100)}` : kind === 'kit' || kind === 'performance' ? `${label}${n + 1}` : `${label}${P.three(n)}`);
  function libraryItems(msgs) {
    return msgs.flatMap((r, i) => {
      const m = X.parse(r);
      const data = m?.sum ? X.dataOf(m, m.fn) : null;
      if (!data || m.fn === FN.names) return [{ key: `${i}`, label: m?.fn === FN.reply ? 'Reply' : m?.fn === FN.names ? 'Names' : `Message ${i + 1}`, name: '', msgs: [r] }];
      const item = (key, label, kind, d, out) => ({ key: `${i}${key}`, label, name: nameOf(kind, d, label), object: kind, data: d, msgs: out });
      if (ONES[m.fn]) { const kind = X.oneKind(m.fn); return [item('', ONES[m.fn], kind, data, [...way(m.ch, kind), r])]; }
      const [kind, label, all] = ALL_OF[m.fn];
      return [{ key: `${i}:all`, label: all, name: '', msgs: [M.setMode(m.ch, MODE.performance), r] },
        ...X.slices(data, SIZE[kind]).map((d, n) => item(`:${n}`, slotName(kind, label, n), kind, d, [...way(m.ch, kind), M.dump(m.ch, ONE[kind], d), M.store(m.ch, kind, n)]))];
    });
  }
  const KIND_TEXT = { [FN.global]: 'global settings', [FN.names]: 'names', [FN.programs]: 'all programs', [FN.combis]: 'all combinations', [FN.kits]: 'user kits', [FN.effects]: 'all effects', [FN.performances]: 'all performances', ...Object.fromEntries(Object.entries(ONE).map(([k, fn]) => [fn, WHAT[k]])) };
  function describe(raw) {
    const m = X.parse(raw);
    if (!m) return null;
    const { fn } = m;
    const hex = (a) => a.map((x) => x.toString(16).padStart(2, '0')).join(' ');
    const t = m.store ? `store ${WHAT[m.store]} ${m.n}` : m.mode !== undefined ? `mode: ${MODES[m.mode] ?? m.mode}` : fn === FN.reply ? REPLIES[m.code] ?? 'reply' : fn === FN.param ? `parameter ${m.no.join('/')} = ${m.value}` : fn === FN.address ? `address ${hex(m.at)} = ${m.values.join(' ')}`
      : fn === FN.modeReq ? 'request mode' : KIND_TEXT[fn] ? `${KIND_TEXT[fn]}${fn === FN.program || fn === FN.combi ? ` "${X.text(m.data, 0, 10)}"` : ''}` : KIND_TEXT[fn + 0x10] ? `request ${KIND_TEXT[fn + 0x10]}` : 'message';
    return `${NAME} ${t}`;
  }
  const isMsg = (raw) => !!X.parse(raw);
  /** How long the system is busy with a message after its last byte: the NS5R's measured times. */
  const BUSY = { [FN.mode]: 150, [FN.global]: 200, [FN.program]: 150, [FN.combi]: 200, [FN.kit]: 650, [FN.effect]: 200, [FN.performance]: 600, [FN.programs]: 500, [FN.combis]: 500, [FN.kits]: 500, [FN.effects]: 500, [FN.performances]: 1500, 0x41: 350, 0x42: 350, 0x43: 350, 0x44: 350, 0x45: 350, 0x46: 500 };
  /** Called for every message that goes out. */
  function gapAfter(b) {
    const m = X.parse(b);
    if (!m) return 0;
    track(m);
    if (m.fn === FN.param) return !m.no[0] && !m.no[1] && unit.mode === MODE.performance ? 1000 : 40;
    if (m.fn === FN.address) return m.at[0] === 0 && m.at[1] === 0 && m.at[2] === 7 ? 250 : m.at[0] === 1 && [0, 1, 2, 10].includes(m.at[2]) ? 40 : 12;
    return BUSY[m.fn] ?? 0;
  }
  const step = (entry, fn, seconds, before = () => []) => ({ entry, label: entry, group: entry, bytes: (ctx) => { const out = [...before(ch(ctx)), M.request(ch(ctx), fn)]; return out.length > 1 ? out : out[0]; }, accept: (raw) => X.parse(raw)?.fn === fn, expect: 1, timeout: 4000 + 1500 * seconds, seconds });
  const play = (c) => [M.setMode(c, MODE.performance)];
  const request = (label, fn) => ({ label, bytes: (ctx) => M.request(ch(ctx), fn) });

  return {
    coverage: `Edits every program, combination, drum kit, effect, performance (16 parts, arpeggiator, knobs) and the global settings, and stores them. Not offered: the parts 17-32 and the modify kits of multi mode, which the unit does not send. Built from Korg's documents; not checked on a ${NAME}.`,
    fromDocs: true, unitSetup: model.setup,
    sysex: { manufacturer: [0x42], model: X.FAMILY_ID, deviceIdDefault: 0 },
    unitName: NAME, simulate: () => demo(model, PARAMS), gapAfter, describe,
    recognise: isMsg, isOwn: isMsg, isRequest: (raw) => { const fn = X.parse(raw)?.fn; return fn === FN.modeReq || fn === FN.mapReq || (fn >= 0x20 && fn <= 0x2b); },
    identity: (raw) => X.identity(raw)?.member === model.member,
    libraryItems,
    awaitOnSend: (b) => {
      const m = X.parse(b);
      if (!m || (m.fn !== FN.mode && !X.sizeOf(m.fn) && !m.store)) return null;
      const mine = (raw) => { const r = X.parse(raw); return r?.fn === FN.reply && r.of === m.fn ? r : null; };
      return { timeout: 8000, answer: (raw) => !!mine(raw), ok: (raw) => mine(raw)?.code === X.REPLY.ok };
    },
    objects: [programObj, combiObj, performanceObj, effectObj, kitObj, globalObj],
    requests: [
      request('Current program (program edit)', FN.program), request('Current combination (combination edit)', FN.combi), request('Current drum kit (drum kit edit)', FN.kit), request('Current effect (effect edit)', FN.effect), request('Current performance', FN.performance), request('Global settings', FN.global),
      request('All programs', FN.programs), request('All combinations', FN.combis), request('User kits', FN.kits), request('All effects', FN.effects), request('All performances', FN.performances), { label: 'Mode', bytes: (ctx) => M.modeReq(ch(ctx)) },
    ],
    fullDump: [step('Global settings', FN.global, 0.1), step('Programs U', FN.programs, 6.6), step('Combinations U', FN.combis, 4.6), step('User kits', FN.kits, 1.1), step('Effects u and U', FN.effects, 2.9), step('Performances', FN.performances, 18, play), step('Current performance', FN.performance, 0.6, play)],
    _unit: unit, _params: PARAMS,
  };
}
/** What has to be set on the unit. */
export const setup = (rack = false) => {
  const page = rack ? 'Global mode, page <MIDI FILTER>' : '[GLOBAL] key, page <RX.MIDI>';
  return [
    { name: 'EXCL (MIDI filter)', value: 'O (received)', where: page, need: 'every message of this editor.', required: true },
    { name: 'PROTECT: Prg, Cmb, Drm, Eff', value: 'Not checked', where: page, need: 'changes and stores of that kind.' },
    { name: 'CH (exclusive channel)', value: 'The channel chosen on this page', where: rack ? 'Global mode, page <HARDWARE>' : '[GLOBAL] key, page <HARDWARE>', need: 'answers: it only takes messages on its own channel.', required: true },
  ];
};
