// Korg NS5R (system 1.15): its pages and the editor definition. docs/devices/korg-ns5r.md.
//
// The unit edits a program, combination or drum kit that a part of its multi plays, each in a mode of its own, and gives and takes
// their records in that mode only. The first change puts it there and sends the record whole; later ones go alone. Leaving the
// mode loses what was not stored there, so the page's record goes again when the unit comes back. The effect it edits is the multi's.

import { toast } from '../../core/ui/dom.js';
import { readParam } from '../../core/model/memmap.js';
import { changedAt } from '../generic/namefield.js';
import * as X from './korg-ns5r-codec.js';
import * as P from './korg-ns5r-params.js';
import * as I from './korg-ns5r-init.js';
import { translators } from './korg-ns5r-translate.js';
import { simulate } from './korg-ns5r-sim.js';

const { M, FN, MODE, SIZE, MULTI } = X;
const NAME = 'NS5R';
const now = () => globalThis.performance?.now?.() ?? Date.now();
const T = translators();
const ch = (ctx) => (ctx?.deviceId ?? 0) & 15;
const START = { program: [0, 0, 0], combi: [89, 0, 0], kit: [61, 0, 0] };
/** What is known of the unit, from what was sent to it (track). mode: as far as known; part: the part that the edit modes use, holds: the kind of sound it plays,
 *  at: the sound last opened of each kind; api: of the last read; kits: the records of its user kits when a modify kit needs them;
 *  from: the kits that the modify kits started from. */
const unit = { mode: null, part: 0, holds: null, partMode: 0, bank: [0, 0], at: { ...START }, api: null, kits: null, from: null, said: -1e9 };

// ------------------------------------------------------------------ messages
/** The sound of a part. It takes one only while its Rx Program Change is on: off again afterwards when d, the multi, says so. */
const partSound = (c, n, mode, place, d = page('multi')) => {
  const off = d && P.rxOff(d, n, P.RX_PROGRAM); const rx = (v) => M.address(c, [1, n, P.RX_PROGRAM], v);
  return [...(!d || off ? [rx(1)] : []), M.address(c, [1, n, 0x0a], mode), ...X.selectPart(c, n, place), ...(off ? [rx(0)] : [])];
};
/** Follows a message that goes out: only what was sent counts, a page also builds messages without sending them. */
function track(m) {
  if (m.fn === FN.mode) unit.mode = m.mode;
  if (m.fn === FN.multi && m.sum) unit.holds = kindOf(m.data, unit.part) ?? 'other';
  if (m.fn === FN.param && unit.mode === MODE.multi && !m.no[0] && m.no[1] === 1) unit.holds = 'other'; // another multi
  if (m.fn !== FN.address || m.at[0] !== 1 || m.at[1] !== unit.part) return;
  const [v] = m.values;
  if (m.at[2] === 10) unit.partMode = v;
  if (m.at[2] < 2) unit.bank[m.at[2]] = v;
  if (m.at[2] === 2) unit.holds = P.isCombiBank(P.bankOf(...unit.bank)) ? 'combi' : !unit.partMode ? 'program' : unit.partMode === 1 ? 'kit' : 'other';
}
/** Into the mode of a kind; open: with the sound last opened there, whatever the part plays; asIs: with the sound it plays. */
function enter(kind, ctx, open = false, asIs = false) {
  const c = ch(ctx);
  if (unit.mode === MODE[kind] && !open) return [];
  const out = [M.setMode(c, MODE.multi)];
  if (START[kind]) {
    out.push(M.part(c, unit.part));
    if (open || (unit.holds !== kind && !asIs)) { out.push(...partSound(c, unit.part, kind === 'kit' ? 1 : 0, unit.at[kind])); shareSound(unit.at[kind]); }
  }
  if (kind !== 'multi') out.push(M.setMode(c, MODE[kind]));
  return out;
}
/** The record into the edit buffer. While its page is open, the panel may put the old value of the field under its cursor back
 *  into a record that comes in (an effect type stayed the old one); a second time it keeps all. */
const panelOpen = (kind) => unit.mode === MODE[kind] && (kind === 'effect' || kind === 'program');
function record(kind, d, ctx) {
  const m = M.dump(ch(ctx), FN[kind], d);
  return panelOpen(kind) ? [m, m] : [...enter(kind, ctx), m];
}
const whole = (kind) => (d, ctx) => {
  const out = record(kind, d, ctx);
  if (kind === 'multi') { unit.from = P.startKits(d); shareFx(d.slice(MULTI.effect, MULTI.kits), 'effect'); }
  if (kind === 'effect') shareFx(d, 'multi');
  return out;
};
/** The change of one parameter in an edit mode, or null: it travels with the record. */
export function changeOf(p, d, c) {
  const no = p.whole ? null : p.no?.(d);
  if (!no) return null;
  const v = readParam(d, p);
  return M.param(c, no, p.message ? p.message(v, d) : v);
}
const kitsFrom = (d) => P.list(MULTI.kitCount, (m) => P.modifiedKit(d, m, unit.kits));
/** The change of a parameter of the multi, as messages, or null: it travels with the whole multi. */
export function addressOf(p, d, c) {
  const v = readParam(d, p);
  if (p.relative === undefined) {
    const one = M.address(c, p.at, ...[p.wire ? p.wire(v) : v].flat());
    const gate = (on) => M.address(c, [1, p.part, p.gate], on);
    return P.gateShut(p, d) ? [gate(1), one, gate(0)] : [one];
  }
  const base = P.kitValue((unit.from ??= kitsFrom(d))[p.map], p.note, p.relative, unit.kits);
  const w = v - base + 64;
  return base === null || w < 0 || w > 127 ? null : [M.address(c, p.at, w)];
}
const sendParam = (kind) => (p, _v, d, ctx) => {
  if (unit.mode !== MODE[kind]) return whole(kind)(d, ctx);
  if (kind === 'effect') shareFx(d, 'multi');
  const one = changeOf(p, d, ch(ctx));
  return one ? [one] : record(kind, d, ctx);
};
/** What kind of sound part n of a multi plays: a kit that a modify kit changes cannot be edited there. */
function kindOf(d, n) {
  const a = P.partAt(n);
  if (d[a + 7]) return d[a + 7] === 1 ? 'kit' : null;
  return P.isCombiBank(P.bankOf(d[a], d[a + 1])) ? 'combi' : 'program';
}

// ------------------------------------------------------------------ what two pages show of the same memory
const page = (key) => (unit.api?.g?.loadedKeys?.has?.(key) ? unit.api.g.objectData[key] : null);
/** The effect of the multi is the one of the effect page. to: the page that has not seen the change. */
function shareFx(fx, to) {
  const d = page(to);
  if (!d) return;
  if (to === 'effect') d.set(fx); else d.set(fx, MULTI.effect);
}
function shareSound(place, part = unit.part) { const d = page('multi'); if (d) P.putSound(d, P.partAt(part), place); }

// ------------------------------------------------------------------ reading
async function ask(api, bytes, fn, timeout = 4000) {
  unit.api = api;
  const r = await api.g.client.request(bytes, { match: (_m, raw) => { const m = X.parse(raw); return m?.fn === fn || (m?.fn === FN.reply && m.of === X.requestOf(fn)); }, timeout });
  const d = X.dataOf(X.parse(Uint8Array.from(r.raw ?? r)), fn);
  if (!d) unit.mode = null;
  return d;
}
const WHAT = { program: 'program', combi: 'combination', kit: 'drum kit', effect: 'effect', multi: 'multi' };
/** The user kits, when a modify kit starts from one. */
async function readKits(d, api) {
  if (!P.list(MULTI.parts, P.partAt).some((a) => d[a + 7] > 1 && P.kitAt(d, a) >= P.USER_KITS)) return;
  const all = await ask(api, M.request(ch(api.ctx), FN.kits), FN.kits, 7000);
  unit.kits = all && X.slices(all, SIZE.kit);
}
/** Reads go one after the other: each may need another mode. before: what goes to the unit first. */
let last = Promise.resolve();
function readEdit(kind, api, open = false, before = null) {
  const mine = last.then(() => { const out = before?.(); if (out?.length) api.send(out); return readNow(kind, api, open); });
  last = mine.catch(() => {});
  return mine;
}
async function readNow(kind, api, open) {
  unit.api = api;
  const mode = await api.g.client.request(M.modeReq(ch(api.ctx)), { match: (_m, raw) => X.parse(raw)?.fn === FN.mode, timeout: 3000 });
  unit.mode = X.parse(Uint8Array.from(mode.raw ?? mode)).mode; // the panel may have changed it
  const known = unit.holds;
  const out = enter(kind, api.ctx, open, !known); // what the part plays is not known: as it is
  if (out.length) api.send(out);
  const d = await ask(api, M.request(ch(api.ctx), FN[kind]), FN[kind], kind === 'multi' ? 9000 : 4000);
  if (d) { if (START[kind]) unit.holds = kind; if (kind === 'multi') { unit.holds = kindOf(d, unit.part) ?? 'other'; shareFx(d.slice(MULTI.effect, MULTI.kits), 'effect'); await readKits(d, api); unit.from = kitsFrom(d); } if (kind === 'effect') shareFx(d, 'multi'); return d; }
  throw new Error(START[kind] ? `Part ${unit.part + 1} plays no ${WHAT[kind]}, or its memory protect is on (Global). Open a ${WHAT[kind]} from the list.` : `The ${NAME} did not give its ${WHAT[kind]}.`);
}
/** After a change that loads something else into the multi, that part of it is read again. */
function again(what) {
  const { api } = unit;
  if (!api?.g?.client || typeof setTimeout !== 'function') return;
  clearTimeout(unit.timer);
  unit.timer = setTimeout(async () => {
    try {
      const d = await readEdit('multi', api);
      const old = page('multi');
      if (!old) return;
      const out = Uint8Array.from(old);
      const [from, to] = what === 'effect' ? [MULTI.effect, MULTI.kits] : [MULTI.kits, SIZE.multi];
      out.set(d.slice(from, to), from);
      api.g.setObjectData('multi', out);
    } catch { /* the page keeps what it had: Get from device reads it */ }
  }, 700);
  unit.timer?.unref?.();
}
const first = (fns, size) => (msgs) => { for (const r of msgs) { const m = X.parse(r); if (m && fns.includes(m.fn) && m.sum && m.data.length >= size) return m.data.slice(0, size); } return null; };
/** The unit says no: to a mode, or to a store. */
function refused(m) {
  if (m?.fn !== FN.reply || !m.code || now() - unit.said < 5000) return;
  const store = Object.values(FN.store).includes(m.of);
  if (!store && m.of !== FN.mode && !X.sizeOf(m.of)) return;
  unit.said = now();
  if (m.of !== FN.mode || m.code === X.REPLY.conditions) unit.mode = null;
  toast(store ? 'Not stored: memory protect is on (Global).' : `The ${NAME} did not take it: memory protect is on (Global), or its panel left the page. Press Send.`, 'warn', 7000);
}
const receiveAs = (kind) => (raw) => {
  const m = X.parse(raw);
  if (!m) return null;
  refused(m);
  return X.dataOf(m, FN[kind]);
};

// ------------------------------------------------------------------ programs, combinations, kits, effects
const partTarget = {
  label: 'Part', title: 'The part of the multi that plays the sound while it is edited', options: () => P.list(MULTI.parts, (n) => [n, `Part ${n + 1}`]), value: () => unit.part,
  set: (v) => { unit.part = Number(v) & 31; unit.mode = null; const d = page('multi'); unit.holds = d ? kindOf(d, unit.part) ?? 'other' : null; },
};
function sound(kind, o) {
  const send = whole(kind);
  const placed = !!START[kind];
  /** Opened on the unit and read back. */
  const open = (api, b, i) => readEdit(kind, api, true, () => { unit.at[kind] = o.place(b, i); return []; });
  return {
    key: kind, size: SIZE[kind], cols: 3, page: o.label, label: o.label, icon: o.icon, params: o.params, sections: o.sections, init: o.init,
    fetch: (api) => readEdit(kind, api), sendParam: sendParam(kind), receive: receiveAs(kind), ...(placed ? { target: partTarget } : {}),
    sendAll: { label: 'Send', title: `Send the whole ${WHAT[kind]} to the edit buffer; nothing is stored`, build: send },
    toSyx: (d, ctx) => M.dump(ch(ctx), FN[kind], d), fromSyx: first([FN[kind], o.all], SIZE[kind]),
    actions: [{ label: 'Init', title: 'A plain starting point; nothing is stored', run: (api) => { const d = o.init(); api.setData(d); api.send(send(d, api.ctx)); } }],
    slots: {
      label: `${o.label}s`, banks: o.banks, count: o.count ?? 128, slotLabel: (_b, i) => P.three(i + 1), names: o.names, writable: (b) => b === o.own,
      recall: (b, i, ctx) => { unit.at[kind] = o.place(b, i); return enter(kind, ctx, true); }, fetch: open,
      ...(o.named === false ? {} : { scanBank: async (api, _b, onName) => { const d = await ask(api, M.request(ch(api.ctx), o.all), o.all, 20000); if (!d) throw new Error(`The ${NAME} did not send its ${WHAT[kind]}s.`); X.slices(d, SIZE[kind]).forEach((x, i) => onName(i, X.text(x, 0, o.letters))); } }),
      store: (_b, i, ctx, d) => { if (kind === 'kit') unit.kits = unit.from = null; return [...send(d, ctx), M.store(ch(ctx), kind, i)]; },
    },
    toCommon: T[`${kind}ToCommon`], fromCommon: T[`${kind}FromCommon`], ...o.more,
  };
}
const named = (kind, n = 10) => ({
  name: (d) => X.text(d, 0, n), setName: (d, t) => P.names(n).set(d, t),
  nameField: P.names(n, { send: (d, ctx, before) => (changedAt(d, before, 0, n).length ? whole(kind)(d, ctx) : []) }),
});
const banksOf = (labels) => labels.map((l) => { const i = P.bankAt(l); return [i, l === 'PrgU' || l === 'CmbU' ? `${l} (own)` : l]; });
const placeOf = (b, i) => [P.BANKS[b].msb, P.BANKS[b].lsb, i];
const FIXED = P.BANKS.map((b) => b.label).filter((l) => !/^(Prg|Cmb|rDrm|kDrm|yDr)/.test(l));
const namesOf = (b) => P.BANKS[b].names?.map((x) => x || '-') ?? null;

const programObj = sound('program', {
  label: 'Program', icon: '◆', params: P.PROGRAM_PARAMS, sections: P.PROGRAM_SECTIONS, init: I.initProgram, all: FN.programs, own: P.bankAt('PrgU'), banks: banksOf(['PrgU', 'PrgA', 'PrgB', 'PrgC', ...FIXED]), names: namesOf, place: placeOf,
  more: { ...named('program'), autoLoad: true, namesFrom: ['effect'], groupInfo: P.PROGRAM_GROUPS, note: 'Changes play at once; Store keeps them in bank PrgU. You hear it on the MIDI channel of the part.', emptySection: (s) => (s === 'osc2' ? 'Oscillator 2 plays in DOUBLE mode (Common).' : null) },
});
const combiObj = sound('combi', {
  label: 'Combination', icon: '▤', params: P.COMBI_PARAMS, sections: P.COMBI_SECTIONS, init: I.initCombi, all: FN.combis, own: P.bankAt('CmbU'), banks: banksOf(['CmbU', 'CmbA', 'CmbB', 'CmbC']), names: namesOf, place: placeOf,
  more: { ...named('combi'), fetchOnOpen: false, namesFrom: ['program', 'effect'], note: 'Eight timbres that a part plays together. Changes play at once; Store keeps them in bank CmbU.' },
});
const kitMaps = (key, label, base) => ({ key, label, base });
/** The table of a kit: its drums by key, named by their drum samples. */
const kitView = (params, maps, more) => {
  const cells = new Map(params.filter((p) => p.column).map((p) => [`${p.map ?? 0}:${p.note}:${p.column}`, p]));
  return {
    label: 'Drums', columns: P.KIT_COLUMNS, param: (m, col, note) => cells.get(`${m}:${note}:${col}`), channel: () => null,
    maps: (d) => maps.map(({ key, label, base }) => ({ key, label, kit: { label: '', notes: P.list(P.KIT_KEYS[1] - P.KIT_KEYS[0] + 1, (i) => ({ note: P.KIT_KEYS[0] + i, label: P.drumSound(d, base + 14 * i) })) } })), ...more,
  };
};
const kitObj = sound('kit', {
  label: 'Drum kit', icon: '▦', params: P.KIT_PARAMS, sections: [{ key: 'keys', label: 'Drums' }], init: I.initKit, all: FN.kits, own: 0, banks: [[0, 'User kits'], [1, 'Fixed kits']], count: (b) => (b ? P.USER_KITS : 2),
  names: (b) => (b ? P.KITS.slice(0, P.USER_KITS) : P.KITS.slice(P.USER_KITS)), place: (b, i) => P.KIT_PLACES[b ? i : P.USER_KITS + i], named: false,
  more: {
    kit: kitView(P.KIT_PARAMS, [kitMaps(0, 'Kit', 0)], { section: 'keys' }), fetchOnOpen: false, note: 'A drum on each key from C0 to C8. Changes play at once; Store keeps them in a user kit.',
    name: () => { const k = P.KIT_PLACES.findIndex((x) => x.every((v, i) => v === unit.at.kit[i])); return P.KITS[k] ?? 'Drum kit'; },
  },
});
const effectObj = sound('effect', {
  label: 'Effect', icon: '≈', params: P.EFFECT_PARAMS, sections: P.EFFECT_SECTIONS, init: I.initEffect, all: FN.effects, own: 7, banks: [7, 0, 1, 2, 3, 4, 5, 6].map((b) => P.FX_BANK_NAMES[b]), names: (b) => P.EFFECT_NAMES[b] ?? null, letters: 8,
  more: { ...named('effect', 8), autoLoad: true, groupInfo: P.FX_GROUPS, note: 'The effect of the whole unit; the multi keeps it. Store keeps it in bank H.' },
});
{
  // an effect is opened by its number in the multi, not by a part
  const load = (b, i, ctx) => { const c = ch(ctx); page('multi')?.set(P.fxBytes(b, i), MULTI.common + 5); return [M.setMode(c, MODE.multi), M.address(c, [0, 0, 7], ...P.fxBytes(b, i)), M.setMode(c, MODE.effect)]; };
  effectObj.slots.recall = load;
  effectObj.slots.fetch = (api, b, i) => readEdit('effect', api, false, () => load(b, i, api.ctx));
}

// ------------------------------------------------------------------ the multi
const multiObj = {
  key: 'multi', page: 'Multi', icon: '≡', label: 'Multi', size: SIZE.multi, cols: 3, autoLoad: true, params: P.MULTI_PARAMS, sections: P.MULTI_SECTIONS, init: I.initMulti, namesFrom: ['program', 'combi', 'effect'], groupInfo: P.MULTI_GROUPS,
  note: 'The 32 parts, the master settings, the effect and four modify kits. The unit keeps changes until power off; Store keeps the multi.',
  multi: {
    tab: 'parts', label: 'Parts', count: MULTI.parts, section: (n) => `p${n}`, partLabel: (n) => `Part ${n + 1}`, on: (n, d) => d[P.partAt(n) + 3] < 32, channels: P.CHANNELS.slice(0, 32),
    columns: [{ label: 'Channel', params: ['MIDI Channel'], role: 'channel' }, { label: 'Bank', params: ['Bank'] }, { label: 'Program', params: ['Program'], role: 'patch' }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Panpot'] }],
  },
  kit: kitView(P.MULTI_PARAMS, P.list(MULTI.kitCount, (m) => kitMaps(m, `MDrm${m + 1}`, MULTI.kits + SIZE.kit * m)), { section: 'mdrm', label: 'Modify kits', note: 'Used by the parts in the mode of the same name. A new kit on such a part starts them again.' }),
  fetch: (api) => readEdit('multi', api),
  sendParam: (p, _v, d, ctx) => {
    const c = ch(ctx);
    if (p.effect) {
      const fx = d.slice(MULTI.effect, MULTI.kits);
      shareFx(fx, 'effect');
      if (unit.mode !== MODE.effect) return whole('effect')(fx, ctx);
      const one = changeOf(p, d, c);
      return one ? [one] : record('effect', fx, ctx);
    }
    const out = enter('multi', ctx);
    if (p.loads) { again('effect'); return [...out, M.address(c, p.at, ...d.slice(MULTI.common + 5, MULTI.common + 8))]; }
    if (p.sound) {
      const a = P.partAt(p.part);
      unit.from = null;
      if (d[a + 7] > 1) again('kits');
      return [...out, ...partSound(c, p.part, d[a + 7], [d[a], d[a + 1], d[a + 2]], d)];
    }
    const one = p.at && addressOf(p, d, c);
    return one ? [...out, ...one] : [...out, ...whole('multi')(d, ctx)];
  },
  sendAll: { label: 'Send', title: 'Replace the multi: all parts, its effect and modify kits', build: whole('multi') },
  toSyx: (d, ctx) => M.dump(ch(ctx), FN.multi, d), fromSyx: first([FN.multi, FN.multis], SIZE.multi),
  receive: (raw, d) => {
    const m = X.parse(raw);
    if (!m) return null;
    refused(m);
    for (const [fn, at] of [[FN.multi, 0], [FN.parts, 0], [FN.common, MULTI.common], [FN.effect, MULTI.effect]]) { const x = X.dataOf(m, fn); if (x) { const out = Uint8Array.from(d); out.set(x, at); return out; } }
    return null;
  },
  actions: [{ label: 'Init', title: 'As after power on; replaces the multi', run: (api) => { const d = I.initMulti(); api.setData(d); api.send(whole('multi')(d, api.ctx)); } }],
  slots: {
    label: 'Multis', banks: [[0, 'Multis']], count: 4, slotLabel: (_b, i) => String(i + 1), names: () => P.list(4, (i) => `Multi ${i + 1}`), writable: () => true,
    recall: (_b, i, ctx) => [...enter('multi', ctx), M.loadMulti(ch(ctx), i)],
    fetch: (api, _b, i) => readEdit('multi', api, false, () => [...enter('multi', api.ctx), M.loadMulti(ch(api.ctx), i)]),
    store: (_b, i, ctx, d) => [...whole('multi')(d, ctx), M.store(ch(ctx), 'multi', i)],
  },
  toCommon: T.multiToCommon, fromCommon: T.multiFromCommon,
};

// ------------------------------------------------------------------ global
const sendGlobal = (d, ctx) => { const out = unit.mode === MODE.effect || unit.mode === null ? enter('multi', ctx) : []; return [...out, M.dump(ch(ctx), FN.global, d)]; }; // refused in effect edit
const globalObj = {
  key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: SIZE.global, cols: 3, autoLoad: true, params: P.GLOBAL_PARAMS, sections: P.GLOBAL_SECTIONS, init: I.initGlobal,
  fetch: async (api) => { const d = await ask(api, M.request(ch(api.ctx), FN.global), FN.global); if (!d) throw new Error(`The ${NAME} did not give its global settings.`); return d; },
  sendParam: (_p, _v, d, ctx) => sendGlobal(d, ctx), sendAll: { label: 'Send', title: 'Replace the unit\'s global settings', build: sendGlobal },
  toSyx: (d, ctx) => M.dump(ch(ctx), FN.global, d), fromSyx: first([FN.global], SIZE.global), receive: receiveAs('global'),
};

// ------------------------------------------------------------------ files, dumps
const BANKS = { [FN.programs]: ['program', 'Program U', 'All programs (replaces bank PrgU)'], [FN.combis]: ['combi', 'Combination U', 'All combinations (replaces bank CmbU)'], [FN.kits]: ['kit', 'User Kit ', 'Both user kits'], [FN.effects]: ['effect', 'Effect H:', 'All effects (replaces bank H)'], [FN.multis]: ['multi', 'Multi ', 'All four multis'] };
const ONES = { [FN.program]: ['program', 'Program (edit buffer)'], [FN.combi]: ['combi', 'Combination (edit buffer)'], [FN.kit]: ['kit', 'Drum kit (edit buffer)'], [FN.effect]: ['effect', 'Effect (edit buffer)'], [FN.multi]: ['multi', 'Multi'], [FN.global]: ['global', 'Global settings'] };
const OWN_PLACE = { program: [80, 0, 0], combi: [88, 0, 0], kit: P.KIT_PLACES[P.USER_KITS] };
const nameOf = (kind, d, label) => (kind === 'program' || kind === 'combi' ? X.text(d) : kind === 'effect' ? X.text(d, 0, 8) : label);
/** The way of a record into the edit buffer from any state of the unit. */
const way = (c, kind) => [...(kind === 'global' ? [] : [M.setMode(c, MODE.multi)]), ...(OWN_PLACE[kind] ? [M.part(c, unit.part), ...partSound(c, unit.part, kind === 'kit' ? 1 : 0, OWN_PLACE[kind])] : []), ...(kind === 'multi' || kind === 'global' ? [] : [M.setMode(c, MODE[kind])])];
function libraryItems(msgs) {
  return msgs.flatMap((r, i) => {
    const m = X.parse(r);
    const plain = (label) => [{ key: `${i}`, label, name: '', msgs: [r] }];
    if (!m?.sum || !X.dataOf(m, m.fn)) return plain(m?.fn === FN.reply ? 'Reply' : `Message ${i + 1}`);
    const item = (key, label, kind, data, out) => ({ key: `${i}${key}`, label, name: nameOf(kind, data, label), object: kind, data, msgs: out });
    if (ONES[m.fn]) { const [kind, label] = ONES[m.fn]; return [item('', label, kind, X.dataOf(m, m.fn), [...way(m.ch, kind), r])]; }
    if (!BANKS[m.fn]) return [{ ...plain(m.fn === FN.common ? 'Multi: master settings' : 'Multi: parts')[0], msgs: [M.setMode(m.ch, MODE.multi), r] }];
    const [kind, label, all] = BANKS[m.fn];
    const small = X.COUNT[kind] < 9;
    return [{ key: `${i}:all`, label: all, name: '', msgs: [M.setMode(m.ch, MODE.multi), r] },
      ...X.slices(X.dataOf(m, m.fn), SIZE[kind]).map((d, n) => item(`:${n}`, `${label}${small ? n + 1 : `${kind === 'effect' ? '' : ' '}${P.three(n + 1)}`}`, kind, d, [...way(m.ch, kind), M.dump(m.ch, FN[kind], d), M.store(m.ch, kind, n)]))];
  });
}
const KIND_TEXT = { [FN.global]: 'global settings', [FN.program]: 'program', [FN.combi]: 'combination', [FN.kit]: 'drum kit', [FN.effect]: 'effect', [FN.multi]: 'multi', [FN.programs]: 'all programs', [FN.combis]: 'all combinations', [FN.kits]: 'user kits', [FN.effects]: 'all effects', [FN.multis]: 'all multis', [FN.common]: 'master settings of the multi', [FN.parts]: 'parts of the multi' };
const MODES = ['global', 'multi', 'edit program', 'edit combination', 'edit drum kit', 'edit effect'];
const REPLIES = ['done', 'wrong check sum', 'refused (memory protect, or another mode)', 'wrong value'];
function describe(raw) {
  const m = X.parse(raw);
  if (!m) return null;
  const { fn } = m;
  const t = m.store ? `store ${WHAT[m.store]} ${m.n + 1}` : m.mode !== undefined ? `mode: ${MODES[m.mode] ?? m.mode}` : fn === FN.reply ? REPLIES[m.code] ?? 'reply' : fn === FN.param ? `parameter ${m.no.join('/')} = ${m.value}` : fn === FN.address ? `address ${m.at.map((x) => x.toString(16).padStart(2, '0')).join(' ')} = ${m.values.join(' ')}`
    : KIND_TEXT[fn] ? `${KIND_TEXT[fn]}${fn === FN.program || fn === FN.combi ? ` "${X.text(m.data)}"` : ''}` : KIND_TEXT[fn + 0x10] ? `request ${KIND_TEXT[fn + 0x10]}` : fn === FN.modeReq ? 'request mode' : 'message';
  return `${NAME} ${t}`;
}
const isMsg = (raw) => !!X.parse(raw);
const isStore = (fn) => fn >= 0x41 && fn <= 0x45;
/** How long the system is busy with a message after its last byte (measured; docs/devices/korg-ns5r.md). It loses what comes during a store. */
const BUSY = { [FN.mode]: 150, [FN.global]: 200, [FN.program]: 150, [FN.combi]: 200, [FN.kit]: 650, [FN.effect]: 200, [FN.multi]: 600, [FN.programs]: 500, [FN.combis]: 500, [FN.kits]: 500, [FN.effects]: 400, [FN.multis]: 1500, [FN.common]: 500, [FN.parts]: 500, 0x41: 350, 0x42: 350, 0x43: 350, 0x44: 350, 0x45: 500 };
/** Called for every message that goes out. */
function gapAfter(b) {
  const m = X.parse(b);
  if (!m) return 0;
  track(m);
  if (m.fn === FN.param) return !m.no[0] && m.no[1] === 1 && unit.mode === MODE.multi ? 1000 : 40;
  if (m.fn === FN.address) return m.at[0] === 0 && m.at[2] === 7 && !m.at[1] ? 250 : m.at[0] === 1 && [0, 1, 2, 10].includes(m.at[2]) ? 40 : 12;
  return BUSY[m.fn] ?? 0;
}
const step = (entry, fn, seconds, before = () => []) => ({ entry, label: entry, group: entry, bytes: (ctx) => { const out = [...before(ch(ctx)), M.request(ch(ctx), fn)]; return out.length > 1 ? out : out[0]; }, accept: (raw) => X.parse(raw)?.fn === fn, expect: 1, timeout: 4000 + 1500 * seconds, seconds });
const multiMode = (c) => [M.setMode(c, MODE.multi)];
const request = (label, fn) => ({ label, bytes: (ctx) => M.request(ch(ctx), fn) });

export default {
  coverage: 'Edits every program, combination, drum kit, effect, the multi with its 32 parts and modify kits, and the global settings; reads, opens and stores the unit\'s own 128 programs, 128 combinations, 128 effects, 2 drum kits and 4 multis; opens its fixed programs, combinations, kits and effects.',
  sysex: { manufacturer: [0x42], model: X.FAMILY_ID, deviceIdDefault: 0 },
  unitName: NAME, simulate, gapAfter, describe,
  recognise: isMsg, isOwn: isMsg, isRequest: (raw) => { const fn = X.parse(raw)?.fn; return fn === FN.modeReq || fn === FN.mapReq || (fn >= 0x20 && fn <= 0x2c); },
  identity: (raw) => X.MEMBERS.includes(X.identity(raw)?.member),
  libraryItems,
  awaitOnSend: (b) => {
    const m = X.parse(b);
    if (!m || (m.fn !== FN.mode && !X.sizeOf(m.fn) && !isStore(m.fn))) return null;
    const mine = (raw) => { const r = X.parse(raw); return r?.fn === FN.reply && (r.of === m.fn || (r.of === FN.multi && (m.fn === FN.common || m.fn === FN.parts))) ? r : null; }; // both answer as a multi
    return { timeout: 8000, answer: (raw) => !!mine(raw), ok: (raw) => mine(raw)?.code === X.REPLY.ok };
  },
  objects: [programObj, combiObj, multiObj, effectObj, kitObj, globalObj],
  requests: [
    request('Current program (program edit)', FN.program), request('Current combination (combination edit)', FN.combi), request('Current drum kit (drum kit edit)', FN.kit), request('Current effect (effect edit)', FN.effect), request('Current multi (multi mode)', FN.multi), request('Global settings', FN.global),
    request('All programs', FN.programs), request('All combinations', FN.combis), request('User kits', FN.kits), request('All effects', FN.effects), request('All multis (multi mode)', FN.multis), { label: 'Mode', bytes: (ctx) => M.modeReq(ch(ctx)) },
  ],
  fullDump: [step('Global settings', FN.global, 0.1), step('Programs U', FN.programs, 7.8), step('Combinations U', FN.combis, 6.3), step('User kits', FN.kits, 1.3), step('Effects H', FN.effects, 2.1), step('Multis', FN.multis, 13, multiMode), step('Current multi', FN.multi, 3.4, multiMode)],
  _unit: unit,
};
