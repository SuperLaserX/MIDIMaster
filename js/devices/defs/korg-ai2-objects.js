// Korg X5 family pages (X5, X5D, X5DR): program, combination, multi, drum kits, global; and the editor definition made of them.
//
// The unit takes a parameter change (41, 53) and gives its edit buffers only in the mode that edits them; whole objects are taken
// in every mode. A change therefore first puts the unit there and sends the object whole; later ones go alone. When the panel has
// left the mode the unit refuses (24), and the change goes again the same way.

import { korgRefusal } from './korg-refusal.js';
import { storeWatched } from '../generic/answers.js';
import { toast } from '../../core/ui/dom.js';
import { changedAt } from '../generic/namefield.js';
import { X5, MODE } from './korg-ai2-codec.js';
import * as X5_PARAMS from './korg-ai2-params.js';
import * as X5_INIT from './korg-ai2-init.js';
import * as X5_NAMES from './korg-ai2-data.js';
import { change as changeOf, applyChange, EDIT_MODE } from './korg-ai2-edit.js';
import { translators } from './korg-ai2-translate.js';
import { simulate } from './korg-ai2-sim.js';

const now = () => globalThis.performance?.now?.() ?? Date.now();
const list = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const same = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);
const KITS = ['Drum Kit 1', 'Drum Kit 2'];
const PATH = { program: [MODE.program, MODE.programEdit], combi: [MODE.combi, MODE.combiEdit], multi: [MODE.multi], kit: [MODE.global] };

/** The parts of the X5 family's editor. The 03R/W brings its own (korg-03rw.js), and in X what it does in another way:
 *  modal: whole objects are taken only in the mode that edits them; cards: two more banks on a program card; drumFirst: a drum change
 *  follows the choice of the drum (item 8); afterKits: what whole kits do not carry; steps: panel changes come as steps (CC 96, 97); modeTwice: a mode it is in already is answered 26. */
const X5_PARTS = { X: X5, P: X5_PARAMS, I: X5_INIT, G_PROGRAMS: X5_NAMES.G_PROGRAMS, names: X5_NAMES, translators, simulate };

/** member, version: the unit's identity; have: the sounds it has (P.FULL); os: its OS number in the identity;
 *  bankPage: where its MIDI FILTER PRG is; tracks: it gives and takes the tracks of its multi whole (33, 68);
 *  pageFirst: a whole object stops it for good when its display is on a page that the new object does not have. */
export function ai2Def({ name, member, version = 1, os = 12, have = X5_PARAMS.FULL, tracks = true, pageFirst = false, unitSetup, coverage, bankPage, deviceIds, parts: own = X5_PARTS }) {
  const { X, P, I, G_PROGRAMS } = own;
  const { M, FN, SIZE } = X;
  const change = (kind, p, d, c, kit) => changeOf(kind, p, d, c, kit, M);
  const pages = P.series(have, tracks);
  const T = own.translators(pages, name);
  // mode: the unit's, as far as known: it follows what is sent (track, in gapAfter), as pages also build messages that they do not
  // send; reading: edit buffers asked for or waiting; coming: the object that this turn of the page has sent whole; last: the change a refusal may answer; banks: the records as last read; kits: both, as last read
  const unit = { mode: null, reading: 0, coming: null, last: null, api: null, kit: 0, kits: null, banks: { program: null, combi: null }, tracks: null, heard: null, follows: false, card: [] };
  const ch = (ctx) => (ctx?.deviceId ?? 0) & 15;
  const track = (m) => { if (m?.fn === FN.setMode) unit.mode = m.mode; };
  const way = (kind, ctx) => (unit.mode === PATH[kind].at(-1) ? [] : PATH[kind].map((m) => M.setMode(ch(ctx), m)));
  /** Into the mode of a kind. A read that waits may take the unit elsewhere first: then all the way. */
  const enter = (kind, ctx) => (unit.reading ? PATH[kind].map((m) => M.setMode(ch(ctx), m)) : way(kind, ctx));
  /** Is the unit in the mode that takes single changes of a kind, or will it be: several changes made in one go follow the first. */
  const there = (kind) => (unit.mode === EDIT_MODE[kind] && !unit.reading) || unit.coming === kind;
  const comes = (kind) => { unit.coming = kind; setTimeout(() => { unit.coming = null; }, 0); };
  // the tracks as single changes, for a unit that takes them in no other way; it does not give them, so the page keeps what it sent
  const TRACK_PARAMS = pages.MULTI_PARAMS.filter((p) => p.part !== undefined && p.no !== undefined);
  const keepTracks = (d) => { if (!tracks) unit.tracks = Uint8Array.from(d.slice(SIZE.multiFx)); };
  const multiTracks = (c, d) => (tracks ? [M.multiParts(c, d)] : TRACK_PARAMS.map((p) => change('multi', p, d, c)));
  const putChange = (d, m) => applyChange('multi', pages.MULTI_PARAMS, d, m);
  const WHOLE = { program: (c, d) => [M.program(c, d)], combi: (c, d) => [M.combi(c, d)], multi: (c, d) => { keepTracks(d); return [M.multiFx(c, d), ...multiTracks(c, d)]; } };
  /** The display follows a change: one of the first page takes it to a page that every object has. */
  const TO_FIRST = { program: (d) => [0, d[10]], combi: (d) => [8, d[P.partAt(P.LAYOUT.combi, 0) + 1]], multi: (d) => [16, d[P.partAt(P.LAYOUT.multi, 0) + 1]] };
  const toFirst = (kind, c, d) => (pageFirst ? [M.param(c, ...TO_FIRST[kind](d))] : []);
  const whole = (kind) => (d, ctx) => [...enter(kind, ctx), ...toFirst(kind, ch(ctx), d), ...WHOLE[kind](ch(ctx), d)];
  const changed = (p, d, ctx) => { const one = change('multi', p, d, ch(ctx)); return one ? [one] : [...toFirst('multi', ch(ctx), d), M.multiFx(ch(ctx), d)]; };
  const sendParam = (kind) => (p, _v, d, ctx) => {
    unit.last = { kind, at: now() };
    if (kind === 'multi') keepTracks(d);
    if (!there(kind)) { comes(kind); return tracks || kind !== 'multi' ? whole(kind)(d, ctx) : [...enter(kind, ctx), ...changed(p, d, ctx)]; }
    if (!tracks && kind === 'multi') return changed(p, d, ctx);
    const one = change(kind, p, d, ch(ctx));
    if (one) return [one];
    return kind === 'multi' ? [p.fx ? M.multiFx(ch(ctx), d) : M.multiParts(ch(ctx), d)] : [...toFirst(kind, ch(ctx), d), ...WHOLE[kind](ch(ctx), d)];
  };
  /** A refusal of a change: the unit is in another mode now. There again, with the object whole. */
  function refused(kind, m, d, ctx) {
    if (storeWatched()) { if (m.fn === FN.error) unit.mode = null; return; } // a Store: the page says it, nothing goes again
    if (m.fn === FN.writeError) { if (kind === 'program') toast(`Not stored: memory protect is on (GLOBAL, page 3)${X.cards ? ', or no card that can be written' : ''}.`, 'warn', 6000); return; }
    if (m.fn !== FN.error || unit.last?.kind !== kind || now() - unit.last.at > 3000 || !unit.api) return;
    unit.last = null; unit.mode = null;
    if (kind === 'multi' && !tracks) keepTracks(d);
    unit.api.send(whole(kind)(d, ctx));
  }
  const setCard = (m) => { if (X.cards) unit.card = [true, true, X.hasBank(m, 2), X.hasBank(m, 3)]; };
  /** Which banks the card in the unit has: it answers a store "stored" for a second bank that is not there. */
  async function readCard(api) {
    const r = await api.g.client.request(M.modeReq(ch(api.ctx)), { match: (_m, raw) => X.parse(raw)?.fn === FN.mode, timeout: 3000 });
    setCard(X.parse(Uint8Array.from(r.raw ?? r)));
    return unit.card;
  }
  async function ask(api, bytes, fn, timeout = 3000) {
    unit.api = api;
    const r = await api.g.client.request(bytes, { match: (_m, raw) => X.parse(raw)?.fn === fn, timeout });
    return X.parse(Uint8Array.from(r.raw ?? r)).data;
  }
  /** An edit buffer: given in the modes of its kind only. A refusal means that the panel has gone elsewhere. */
  async function askEdit(kind, api, bytes, fn) {
    unit.api = api;
    for (const again of [false, true]) {
      if (again) unit.mode = null;
      api.send(way(kind, api.ctx));
      const r = await api.g.client.request(bytes, { match: (_m, raw) => [fn, FN.error].includes(X.parse(raw)?.fn), timeout: 3000 });
      const m = X.parse(Uint8Array.from(r.raw ?? r));
      if (m.fn === fn) return m.data;
    }
    throw new Error(`The ${name} did not give its current ${kind === 'combi' ? 'combination' : kind}.`);
  }
  /** What the panel changed: a change, or (steps) a step of the one it chose last. */
  function panel(raw, kind, params, d) {
    const m = X.parse(raw);
    if (!X.steps) return m;
    if (m?.fn === FN.param) unit.heard = { kind, m };
    if (m?.fn === FN.kitParam) unit.heard = { kind: 'kit', m };
    if ((raw[0] & 0xf0) !== 0xb0 || (raw[1] !== 96 && raw[1] !== 97) || unit.heard?.kind !== kind) return m;
    const h = unit.heard.m;
    const p = params.find((x) => (kind === 'kit' ? x.index === h.index % P.KIT_COUNT && x.item === h.item : x.no === h.no && !x.dynamic?.(d)?.hidden));
    const now1 = p && X.parse(changeOf(kind, { ...p, whole: false }, d, 0, 0, M));
    return now1 ? { ...h, value: now1.value + (raw[1] === 96 ? 1 : -1) } : null;
  }
  /** Reads that need a mode go one after the other: pages read at the same time. */
  let before = Promise.resolve();
  function inTurn(read) {
    unit.reading++;
    const mine = before.then(read).finally(() => { unit.reading--; });
    before = mine.catch(() => {});
    return mine;
  }
  const readEdit = {
    program: (api) => inTurn(() => askEdit('program', api, M.programReq(ch(api.ctx)), FN.program)),
    combi: (api) => inTurn(() => askEdit('combi', api, M.combiReq(ch(api.ctx)), FN.combi)),
    multi: async (api) => { const c = ch(api.ctx); const d = new Uint8Array(SIZE.multi); d.set(await ask(api, M.multiFxReq(c), FN.multiFx)); d.set(tracks ? await ask(api, M.multiPartsReq(c), FN.multiParts) : unit.tracks ?? I.powerOnMulti().slice(SIZE.multiFx), SIZE.multiFx); return d; },
  };
  const nameKeys = list(10, (i) => `name${i + 1}`);
  const first = (fn, size) => (msgs) => { for (const r of msgs) { const m = X.parse(r); if (m && fn.includes(m.fn) && m.data.length >= size) return m.data.slice(0, size); } return null; };
  const putName = (d, n) => { for (let i = 0; i < 10; i++) d[i] = n.charCodeAt(i) || 32; return d; };

  // ---------------------------------------------------------------- program and combination
  function sound(kind, o) {
    const size = SIZE[kind];
    /** The unit reads out its 100 records together only. */
    const readBank = async (api) => { const d = await ask(api, o.manyReq(ch(api.ctx)), o.many, 20000); unit.banks[kind] = X.slices(d, size).slice(0, X.COUNT); return unit.banks[kind]; };
    const fixed = (bank) => bank === 1;
    /** A bank of the program card: the unit stays in the bank it is in when it has no such card, and says nothing. */
    async function needCard(api, bank) {
      if (!(await readCard(api))[bank]) throw new Error(`No program card with a bank ${P.BANKS[bank]} in the ${name}.`);
      if (unit.follows) return;
      api.send([M.setMode(ch(api.ctx), MODE.program), ...X.select(ch(api.ctx), 1, 0), M.setMode(ch(api.ctx), MODE.programEdit)]);
      if (X.text(await ask(api, M.programReq(ch(api.ctx)), FN.program)) !== G_PROGRAMS[0]) throw new Error(`The ${name} does not follow the bank. Set MIDI FILTER PRG to ENA (GLOBAL, page ${bankPage}).`);
      unit.follows = true;
    }
    const choose = (bank, i, ctx) => {
      const c = ch(ctx);
      return [M.setMode(c, PATH[kind][0]), ...(kind === 'program' || X.cards ? X.select(c, bank, i) : [Uint8Array.from([0xc0 | c, i])]), M.setMode(c, PATH[kind][1])];
    };
    /** Selected on the unit and read back. A unit that ignored the selection answers with another one: then out of the whole bank. */
    async function open(api, bank, i) {
      if (bank > 1) await needCard(api, bank);
      api.send(choose(bank, i, api.ctx));
      const d = await ask(api, o.oneReq(ch(api.ctx)), o.one);
      if (bank > 1) return d;
      if (fixed(bank)) {
        if (X.text(d) === G_PROGRAMS[i]) return d;
        throw new Error(`The ${name} did not go to bank G. Set MIDI FILTER PRG to ENA (GLOBAL, page ${bankPage}).`);
      }
      if (same(d, unit.banks[kind]?.[i])) return d;
      const own = (await readBank(api))[i];
      if (!same(d, own)) api.send(whole(kind)(own, api.ctx));
      return own;
    }
    async function scanCard(api, bank, onName, shouldStop) {
      const now1 = await readEdit[kind](api); // before needCard, which may open another program
      try { await needCard(api, bank); for (let i = 0; i < X.COUNT && !shouldStop?.(); i++) onName(i, X.text(await open(api, bank, i))); } finally { api.send(whole(kind)(now1, api.ctx)); }
    }
    /** slots.stored (generic/storecheck.js), for the banks of a card. */
    async function stored(api, bank, i, d) {
      if (bank < 2) return true;
      if (!(await readCard(api))[bank]) { if (now() - (unit.said ?? -1e9) > 5000) toast(`No program card with a bank ${P.BANKS[bank]} in the ${name}.`, 'warn', 8000); unit.said = now(); return false; }
      return same(await open(api, bank, i), d);
    }
    const obj = {
      key: kind, size, cols: 3, autoLoad: true, params: o.params, page: o.label, label: o.label, icon: o.icon, sections: o.sections, init: o.init, ...o.more,
      name: (d) => X.text(d), setName: putName,
      nameField: P.nameField({ send: (d, ctx, before) => (changedAt(d, before, 0, 10).length ? whole(kind)(d, ctx) : []) }),
      fetch: async (api) => { if (X.cards) await readCard(api); return readEdit[kind](api); }, sendParam: sendParam(kind),
      sendAll: { label: 'Send', title: `Send the whole ${o.label.toLowerCase()} to the edit buffer; nothing is stored`, build: whole(kind) },
      toSyx: (d, ctx) => WHOLE[kind](ch(ctx), d)[0], fromSyx: first([o.one, o.many], size),
      receive: (raw, d, ctx) => {
        const m = panel(raw, kind, o.params, d);
        if (!m) return null;
        if (m.fn === FN.setMode || m.fn === FN.mode) { if (m.fn === FN.mode) setCard(m); unit.mode = m.mode; return null; }
        if (m.fn === o.one && m.data.length >= size) return m.data.slice(0, size);
        if (m.fn === FN.param && unit.mode === EDIT_MODE[kind]) { const out = Uint8Array.from(d); return applyChange(kind, o.params, out, m) ? out : null; }
        refused(kind, m, d, ctx);
        return null;
      },
      actions: [{ label: 'Init', title: 'A plain starting point; nothing is stored', run: (api) => { const d = o.init(); api.setData(d); api.send(whole(kind)(d, api.ctx)); } }],
      slots: {
        label: `${o.label}s`, banks: o.banks, count: (b) => (fixed(b) ? X.G_COUNT : X.COUNT), slotLabel: (b, i) => (b > 1 ? `${P.BANKS[b]}${P.aLabel(i).slice(1)}` : kind === 'combi' ? P.aLabel(i).slice(1) : b ? P.gLabel(i) : P.aLabel(i)), names: (b) => (fixed(b) ? G_PROGRAMS : null), name: (d) => X.text(d), writable: (b) => !fixed(b) && (b < 2 || !!unit.card[b]),
        scanBank: async (api, b, onName, shouldStop) => { if (b > 1) return scanCard(api, b, onName, shouldStop); (await readBank(api)).forEach((d, i) => onName(i, X.text(d))); },
        // a card gives its sounds only one by one, into the edit buffer: its names are read when asked for
        ...(X.cards ? {
          namesOnOpen: (b) => !b, scannable: (b) => b < 2 || !!unit.card[b], stored,
          scanNote: (b) => (b > 1 ? `The unit opens each ${o.label.toLowerCase()} of the card to tell its name (about a minute). The one it plays now is put back after that.` : null),
          note: (b) => (b > 1 && !unit.card[b] ? `No program card with a bank ${P.BANKS[b]} found. With one in, press Get from device.` : null),
        } : {}),
        recall: (b, i, ctx) => choose(b, i, ctx), fetch: open,
        store: (b, i, ctx, d) => { if (!b && unit.banks[kind]) unit.banks[kind][i] = Uint8Array.from(d); return [...whole(kind)(d, ctx), o.write(ch(ctx), i, b)]; },
      },
    };
    return obj;
  }
  const programObj = sound('program', {
    label: 'Program', icon: '◆', params: pages.PROGRAM_PARAMS, sections: P.PROGRAM_SECTIONS, init: I.initProgram, one: FN.program, oneReq: M.programReq, many: FN.programs, manyReq: M.programsReq, write: M.programWrite, banks: [[0, 'Bank A'], [1, 'Bank G (fixed)'], ...(X.cards ? [[2, 'Card C'], [3, 'Card D']] : [])],
    more: {
      note: 'Changes play at once; Store keeps them.', groupInfo: P.programGroups(pages.PROGRAM_PARAMS), namesFrom: [],
      emptySection: (s) => (/2$/.test(s) ? 'Oscillator 2 plays in DOUBLE mode (Common).' : null), toCommon: T.programToCommon, fromCommon: T.programFromCommon,
    },
  });
  const partTable = (kind) => {
    const L = P.LAYOUT[kind];
    return {
      tab: 'parts', label: `${L.name}s`, count: L.parts, section: (i) => `t${i}`, partLabel: (i) => `${L.name} ${i + 1}`, on: (i, d) => !!P.readProgram(d, P.partAt(L, i)),
      columns: [{ label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Program', params: ['Program'], role: 'patch' }, { label: 'Level', params: ['Level'] }, { label: 'Pan', params: ['Pan'] }],
    };
  };
  const combiObj = sound('combi', {
    label: 'Combination', icon: '▤', params: P.COMBI_PARAMS, sections: P.partSections(P.LAYOUT.combi), init: I.initCombi, one: FN.combi, oneReq: M.combiReq, many: FN.combis, manyReq: M.combisReq, write: M.combiWrite, banks: X.cards ? [[0, 'Bank A'], [2, 'Card C'], [3, 'Card D']] : [[0, 'Combinations']],
    more: { note: `Changes play at once; Store keeps them.${X.cards ? ' In a combination of a card, programs A00-A99 are those of its own bank.' : ''}`, groupInfo: P.FX_GROUPS, namesFrom: ['program'], multi: partTable('combi'), toCommon: T.combiToCommon, fromCommon: T.combiFromCommon },
  });

  // ---------------------------------------------------------------- the one multi
  const multiInit = tracks ? I.initMulti : I.powerOnMulti;
  /** The multi in these messages: its effects, with its tracks as one record or as changes. */
  function multiOf(parsed) {
    const fx = parsed.find((m) => m?.fn === FN.multiFx && m.data.length >= SIZE.multiFx);
    const own = parsed.find((m) => m?.fn === FN.multiParts && m.data.length >= SIZE.multiParts);
    const changes = parsed.filter((m) => m?.fn === FN.param && m.no < P.LAYOUT.multi.fxNo);
    if (!fx || (!own && !changes.length)) return null;
    const d = own ? Uint8Array.from([...fx.data.slice(0, SIZE.multiFx), ...own.data.slice(0, SIZE.multiParts)]) : I.powerOnMulti();
    d.set(fx.data.slice(0, SIZE.multiFx));
    changes.forEach((m) => putChange(d, m));
    return T.fitMulti(d);
  }
  const multiObj = {
    key: 'multi', page: 'Multi', icon: '≡', label: 'Multi', size: SIZE.multi, cols: 3, autoLoad: true, params: pages.MULTI_PARAMS, sections: P.partSections(P.LAYOUT.multi), init: multiInit, namesFrom: ['program'], groupInfo: P.FX_GROUPS, multi: partTable('multi'),
    note: tracks ? 'The one multi of the unit. There is nothing to store: it keeps every change.' : 'The unit does not give its tracks: they show as at power on, or as last sent from here. Send sets them all. They are lost at power off.',
    fetch: readEdit.multi, sendParam: sendParam('multi'), sendAll: { memory: true, label: 'Send', title: 'Replace the multi', build: whole('multi') },
    toSyx: (d, ctx) => WHOLE.multi(ch(ctx), d),
    fromSyx: (msgs) => multiOf(msgs.map((r) => X.parse(r))),
    receive: (raw, d, ctx) => {
      const m = panel(raw, 'multi', pages.MULTI_PARAMS, d);
      if (!m) return null;
      const out = Uint8Array.from(d);
      if (m.fn === FN.multiFx && m.data.length >= SIZE.multiFx) { out.set(m.data.slice(0, SIZE.multiFx)); return out; }
      if (m.fn === FN.multiParts && m.data.length >= SIZE.multiParts) { out.set(m.data.slice(0, SIZE.multiParts), SIZE.multiFx); return out; }
      if (m.fn === FN.param && unit.mode === MODE.multi) { if (!putChange(out, m)) return null; keepTracks(out); return out; }
      refused('multi', m, d, ctx);
      return null;
    },
    actions: [{ label: 'Init', title: 'A plain starting point; replaces the multi', run: (api) => { const d = multiInit(); api.setData(d); api.send(whole('multi')(d, api.ctx)); } }],
    toCommon: T.multiToCommon, fromCommon: T.multiFromCommon,
  };

  // ---------------------------------------------------------------- drum kits: changed in the unit's memory; both travel together
  const kitOf = (n) => unit.kits.slice(SIZE.kit * n, SIZE.kit * (n + 1));
  const keep = (n, d) => { if (!unit.kits) return false; unit.kits.set(d, SIZE.kit * n); return true; };
  const readKits = async (api) => { unit.kits = Uint8Array.from((await ask(api, M.kitsReq(ch(api.ctx)), FN.kits, 5000)).slice(0, SIZE.kits)); return unit.kits; };
  const kitsOut = (c, all) => [M.kits(c, all), ...(X.afterKits?.(c, all) ?? [])];
  const sendKits = (d, ctx, n = unit.kit) => { if (keep(n, d)) return kitsOut(ch(ctx), unit.kits); toast('Read the kits from the unit first: both are sent together.', 'warn', 6000); return []; };
  const rowOf = new Map(); // the index of each key in the kit shown
  const kitCell = new Map(pages.KIT_PARAMS.map((p) => [`${p.index}:${p.column}`, p]));
  const kitObj = {
    key: 'kit', page: 'Drum kits', icon: '▦', label: 'Drum kit', size: SIZE.kit, params: pages.KIT_PARAMS, sections: [{ key: 'keys', label: 'Keys' }], init: I.initKit, autoLoad: true,
    target: { label: 'Kit', title: 'The kit this page edits', options: () => KITS.map((t, n) => [n, t]), value: () => unit.kit, set: (v) => { unit.kit = Number(v) & 1; } },
    note: 'A kit is 60 drums, each on a key of its own. Each change goes into the unit\'s memory at once.',
    kit: {
      label: 'Keys', section: 'keys', columns: P.KIT_COLUMNS, param: (_m, col, note) => kitCell.get(`${rowOf.get(note)}:${col}`), channel: () => null,
      maps: (d) => {
        rowOf.clear();
        const notes = [];
        for (let i = 0; i < P.KIT_COUNT; i++) { const note = d[P.kitAt(i) + 1]; if (rowOf.has(note)) continue; rowOf.set(note, i); notes.push({ note, label: P.drumName(d[P.kitAt(i)]) }); }
        return [{ key: 'kit', label: 'Kit', kit: { label: KITS[unit.kit], notes } }];
      },
    },
    name: () => KITS[unit.kit],
    fetch: async (api) => { await readKits(api); return kitOf(unit.kit); },
    sendParam: (p, _v, d, ctx) => {
      unit.last = { kind: 'kit', at: now() };
      keep(unit.kit, d);
      return [...enter('kit', ctx), ...(X.drumFirst ? [M.kitParam(ch(ctx), P.KIT_COUNT * unit.kit + p.index, X.drumFirst, p.index)] : []), change('kit', p, d, ch(ctx), unit.kit)];
    },
    sendAll: { memory: true, label: 'Send', title: 'Replace the kit in the unit', build: (d, ctx) => sendKits(d, ctx) },
    /** The message holds both kits; one opened without a unit is in it twice. */
    toSyx: (d, ctx) => { const both = unit.kits ? Uint8Array.from(unit.kits) : Uint8Array.from([...d, ...d]); both.set(d, SIZE.kit * unit.kit); return M.kits(ch(ctx), both); },
    fromSyx: (msgs) => { const d = first([FN.kits], SIZE.kits)(msgs); return d ? T.fitKit(d.slice(SIZE.kit * unit.kit, SIZE.kit * (unit.kit + 1))) : null; },
    receive: (raw, d, ctx) => {
      const m = panel(raw, 'kit', pages.KIT_PARAMS, d);
      if (m?.fn === FN.kits && m.data.length >= SIZE.kits) { unit.kits = Uint8Array.from(m.data.slice(0, SIZE.kits)); return kitOf(unit.kit); }
      if (m?.fn === FN.kitParam) {
        const n = Math.floor(m.index / P.KIT_COUNT);
        if (n > 1 || (n !== unit.kit && !unit.kits)) return null;
        const out = n === unit.kit ? Uint8Array.from(d) : kitOf(n);
        if (!applyChange('kit', pages.KIT_PARAMS, out, m, n)) return null;
        keep(n, out);
        return n === unit.kit ? out : null;
      }
      if (m?.fn === FN.error && !storeWatched() && unit.last?.kind === 'kit' && now() - unit.last.at < 3000 && unit.api) { unit.last = null; unit.mode = null; unit.api.send(sendKits(d, ctx)); }
      return null;
    },
    slots: {
      label: 'Drum kits', banks: [[0, 'Kits']], count: 2, slotLabel: (_b, i) => String(i + 1), names: () => KITS, writable: () => true,
      fetch: async (api, _b, i) => { unit.kit = i; await readKits(api); return kitOf(i); }, store: (_b, i, ctx, d) => sendKits(d, ctx, i),
    },
    toCommon: T.kitToCommon, fromCommon: T.kitFromCommon,
  };

  // ---------------------------------------------------------------- global
  const sendGlobal = (d, ctx) => M.global(ch(ctx), d);
  const globalObj = {
    key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: SIZE.global, cols: 3, autoLoad: true, params: P.GLOBAL_PARAMS, sections: P.GLOBAL_SECTIONS, init: I.initGlobal,
    note: 'MIDI channel, MIDI filters, pedals and memory protect are set on the unit only.',
    fetch: (api) => ask(api, M.globalReq(ch(api.ctx)), FN.global), sendParam: (_p, _v, d, ctx) => sendGlobal(d, ctx), sendAll: { label: 'Send', title: 'Replace the unit\'s global settings', build: sendGlobal },
    toSyx: (d, ctx) => sendGlobal(d, ctx), fromSyx: first([FN.global], SIZE.global),
    receive: (raw) => { const m = X.parse(raw); return m?.fn === FN.global && m.data.length >= SIZE.global ? m.data.slice(0, SIZE.global) : null; },
  };

  // ---------------------------------------------------------------- files, dumps
  function libraryItems(msgs) {
    const parsed = msgs.map((r) => X.parse(r));
    // a multi is two messages: the tracks join the effects sent before them
    const tracksOf = new Map();
    let fx = -1;
    parsed.forEach((m, i) => {
      if (m?.fn === FN.multiFx) fx = i;
      else if (fx >= 0 && (m?.fn === FN.param || m?.fn === FN.multiParts)) tracksOf.set(fx, [...(tracksOf.get(fx) ?? []), i]);
      else fx = -1;
    });
    const taken = new Set([...tracksOf.values()].flat());
    return msgs.flatMap((r, i) => {
      const m = parsed[i];
      const c = m?.ch ?? 0;
      if (taken.has(i)) return [];
      const item = (key, label, object, data, out) => ({ key: `${i}${key}`, label, name: object === 'global' ? 'Global settings' : object === 'kit' || object === 'multi' ? label : X.text(data), object, data, msgs: out });
      const one = (label, object) => (m.data.length >= SIZE[object] ? [item('', label, object, m.data.slice(0, SIZE[object]), [r])] : null);
      /** A record for the edit buffer, with the way there for a unit that takes it nowhere else. */
      const alone = (items, kind) => { if (X.modal && items) items[0].msgs = [...PATH[kind].map((x) => M.setMode(c, x)), ...toFirst(kind, c, items[0].data), r]; return items; };
      // the records of a bank have no message of their own: each goes to the edit buffer and is stored from there
      const program = (d, n) => item(`:p${n}`, `Program ${P.aLabel(n)}`, 'program', d, [M.setMode(c, 2), M.setMode(c, 3), ...toFirst('program', c, d), M.program(c, d), M.programWrite(c, n)]);
      const combi = (d, n) => item(`:c${n}`, `Combination ${P.aLabel(n).slice(1)}`, 'combi', d, [M.setMode(c, 0), M.setMode(c, 1), ...toFirst('combi', c, d), M.combi(c, d), M.combiWrite(c, n)]);
      // a unit with fewer drum sounds takes a number it lacks for some other sound
      const kits = (raw, out) => {
        const d = T.fitKit(Uint8Array.from(raw)).slice(0, SIZE.kits);
        return kitItems(d, d.every((v, k) => v === raw[k]) ? [...out, ...kitsOut(c, d).slice(1)] : kitsOut(c, d));
      };
      const kitItems = (d, out) => [{ key: `${i}:kits`, label: 'Both drum kits', name: '', msgs: out }, ...KITS.map((t, n) => item(`:k${n}`, t, 'kit', d.slice(SIZE.kit * n, SIZE.kit * (n + 1)), []))];
      const parts = {
        [FN.program]: () => alone(one('Program (edit buffer)', 'program'), 'program'), [FN.combi]: () => alone(one('Combination (edit buffer)', 'combi'), 'combi'), [FN.global]: () => one('Global settings', 'global'),
        [FN.programs]: () => X.slices(m.data, SIZE.program).slice(0, X.COUNT).map(program), [FN.combis]: () => X.slices(m.data, SIZE.combi).slice(0, X.COUNT).map(combi),
        [FN.kits]: () => (m.data.length >= SIZE.kits ? kits(m.data, [r]) : null),
        [FN.multiFx]: () => { const t = tracksOf.get(i) ?? []; const d = multiOf([m, ...t.map((k) => parsed[k])]); return d ? [item('', 'Multi', 'multi', d, tracks ? [r, ...t.map((k) => msgs[k])] : [M.setMode(c, MODE.multi), ...toFirst('multi', c, d), r, ...multiTracks(c, d)])] : [{ key: `${i}`, label: 'Multi: effects', name: '', msgs: [r, ...t.map((k) => msgs[k])] }]; },
        [FN.multiParts]: () => [{ key: `${i}`, label: 'Multi: tracks', name: '', msgs: [r] }],
        [FN.all]: () => {
          if (m.data.length < X.ALL_SIZE) return null;
          const a = X.splitAll(m.data);
          return [item(':g', 'Global settings', 'global', a.global, [M.global(c, a.global)]), ...kits(a.kits, [M.kits(c, a.kits)]), ...a.programs.map(program), ...a.combis.map(combi), { key: `${i}:fx`, label: 'Multi: effects', name: '', msgs: [M.multiFx(c, a.multiFx)] }];
        },
      }[m?.fn]?.();
      return parts?.length ? parts : [{ key: `${i}`, label: `Message ${i + 1}`, name: '', msgs: [r] }];
    });
  }
  const MODES = ['combination', 'edit combination', 'program', 'edit program', 'multi', 'global'];
  const TEXT = {
    [FN.modeReq]: () => 'request mode', [FN.programReq]: () => 'request program', [FN.programsReq]: () => 'request all programs', [FN.combiReq]: () => 'request combination', [FN.combisReq]: () => 'request all combinations', [FN.multiFxReq]: () => 'request multi effects',
    [FN.multiPartsReq]: () => 'request multi tracks', [FN.globalReq]: () => 'request global settings', [FN.kitsReq]: () => 'request drum kits', [FN.allReq]: () => 'request all data', [FN.mode]: (m) => `mode: ${MODES[m.mode] ?? m.mode}`, [FN.setMode]: (m) => `mode: ${MODES[m.mode] ?? m.mode}`,
    [FN.program]: (m) => `program "${X.text(m.data)}"`, [FN.programs]: () => 'all programs', [FN.combi]: (m) => `combination "${X.text(m.data)}"`, [FN.combis]: () => 'all combinations', [FN.multiFx]: () => 'multi effects', [FN.multiParts]: () => 'multi tracks',
    [FN.global]: () => 'global settings', [FN.kits]: () => 'drum kits', [FN.all]: () => 'all data', [FN.programWrite]: (m) => `store program ${m.bank > 1 ? P.BANKS[m.bank] : 'A'}${P.aLabel(m.n).slice(1)}`, [FN.combiWrite]: (m) => `store combination ${P.aLabel(m.n).slice(1)}`,
    [FN.param]: (m) => `parameter ${m.no} = ${m.value}`, [FN.kitParam]: (m) => `drum kit ${Math.floor(m.index / 60) + 1}, #${m.index % 60}, ${P.KIT_COLUMNS[m.item - 1]?.label ?? 'drum number'} = ${m.value}`,
    [FN.written]: () => 'stored', [FN.writeError]: () => 'not stored', [FN.ok]: () => 'received', [FN.error]: () => 'refused (another mode, or memory protect)', [FN.format]: () => 'wrong format',
  };
  const isMsg = (raw) => !!X.parse(raw);
  const DUMPS = new Set([FN.program, FN.programs, FN.combi, FN.combis, FN.multiFx, FN.multiParts, FN.global, FN.kits, FN.all, FN.setMode]);
  const WRITES = new Set([FN.programWrite, FN.combiWrite]);
  const REQUESTS = new Set([FN.modeReq, FN.programReq, FN.programsReq, FN.combiReq, FN.combisReq, FN.multiFxReq, FN.multiPartsReq, FN.globalReq, FN.kitsReq, FN.allReq]);

  // Called for every message that goes out. In OS 1.2 a mode takes up to 82 ms, a program 148, other objects 75, a store 35, a change mostly 2 to 16. It keeps what comes meanwhile.
  function gapAfter(b) {
    if ((b[0] & 0xf0) === 0xc0) return 80;
    const m = X.parse(b);
    track(m);
    const fn = m?.fn;
    if (fn === undefined) return 0;
    if (fn === FN.param) return 32;
    if (fn === FN.kitParam) return 140;
    if (WRITES.has(fn)) return 80;
    return DUMPS.has(fn) ? (fn === FN.programs || fn === FN.combis || fn === FN.all ? 300 : fn === FN.program ? 200 : 160) : 0;
  }
  const step = (entry, label, bytes, fn, seconds) => ({ entry, label, group: entry, bytes: (ctx) => bytes(ch(ctx)), accept: (raw) => X.parse(raw)?.fn === fn, expect: 1, timeout: 4000 + 2000 * seconds, seconds });
  const request = (label, make) => ({ label, bytes: (ctx) => make(ch(ctx)) });

  return {
    unitSetup, coverage, gapAfter, ...(deviceIds ? { deviceIds } : {}),
    simulate: () => own.simulate({ member, version, os, pages, parts: own }),
    sysex: { manufacturer: [0x42], model: X.FAMILY_ID, deviceIdDefault: 0 },
    unitName: name,
    describe: (raw) => { const m = X.parse(raw); return m ? `${name} ${TEXT[m.fn]?.(m) ?? 'message'}` : null; },
    refusal: korgRefusal((raw) => X.parse(raw)?.fn, { [FN.error]: 'another mode, or memory protect', [FN.writeError]: `memory protect is on (GLOBAL, page 3)${X.cards ? ', or no card that can be written' : ''}` }),
    recognise: isMsg, isOwn: isMsg, isRequest: (raw) => REQUESTS.has(X.parse(raw)?.fn),
    identity: (raw) => X.identity(raw)?.member === member,
    libraryItems,
    // each dump sent from the library waits until the unit has taken it (23, a store 21), or refuses it
    awaitOnSend: (b) => {
      const fn = X.parse(b)?.fn;
      if (!DUMPS.has(fn) && !WRITES.has(fn)) return null;
      const good = WRITES.has(fn) ? FN.written : FN.ok;
      return { timeout: 8000, answer: (raw) => [good, FN.error, FN.writeError, FN.format].includes(X.parse(raw)?.fn), ok: (raw) => [good, X.modeTwice && fn === FN.setMode ? FN.format : good].includes(X.parse(raw)?.fn) };
    },
    objects: [programObj, combiObj, multiObj, kitObj, globalObj],
    requests: [
      request('Current program (program modes)', M.programReq), request('Current combination (combination modes)', M.combiReq), request('Multi effects', M.multiFxReq), ...(tracks ? [request('Multi tracks', M.multiPartsReq)] : []), request('Global settings', M.globalReq), request('Drum kits', M.kitsReq),
      request('All programs', M.programsReq), request('All combinations', M.combisReq), request('All data', M.allReq), request('Mode', M.modeReq),
    ],
    fullDump: [
      step('Global settings', 'Global settings', M.globalReq, FN.global, 0.1), step('Drum kits', 'Drum kits', M.kitsReq, FN.kits, 0.4), step('Programs', 'Programs A', M.programsReq, FN.programs, 6), step('Combinations', 'Combinations', M.combisReq, FN.combis, 5),
      step('Multi', 'Multi effects', M.multiFxReq, FN.multiFx, 0.1), ...(tracks ? [step('Multi', 'Multi tracks', M.multiPartsReq, FN.multiParts, 0.1)] : []),
    ],
    _unit: unit,
  };
}
