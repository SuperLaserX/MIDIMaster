// Korg Trinity series pages: program, combination, multi, drum kits, global; and the editor definition made of them.
//
// The unit takes a parameter change (41, 53) only in the mode that edits it; dumps work in every mode. A change therefore first puts
// the unit there and sends the object whole; later ones go alone. The unit does not tell when its panel leaves the mode: it refuses
// the next change (24 02), which is then sent again the same way.

import { korgRefusal } from './korg-refusal.js';
import { storeWatched } from '../generic/answers.js';
import { toast } from '../../core/ui/dom.js';
import { changedAt } from '../generic/namefield.js';
import * as X from './korg-trinity-codec.js';
import * as P from './korg-trinity-params.js';
import * as F from './korg-trinity-fx.js';
import * as I from './korg-trinity-init.js';
import * as T from './korg-trinity-translate.js';
import { VOICES } from './korg-trinity-voice.js';
import { address, changes, applyChange, kitParam, listsOf } from './korg-trinity-edit.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { readMemory, songName } from './korg-trinity-song.js';
import { simulate } from './korg-trinity-sim.js';

const { M, FN, MODE, SIZE } = X;
const now = () => globalThis.performance?.now?.() ?? Date.now();
const list = (n, f) => Array.from({ length: n }, (_, i) => f(i));

const VOICE_WORD = { solo: 'Solo', moss: 'MOSS' };

/** pages: the unit's parameters (P.series); T: its translators; build(tools): further objects and parts of a unit (the Trinity's). */
export function trinityDef({ name, unitSetup, coverage, pages = P.TR, translate = T, globalPage = {}, build = () => ({}), extra = {} }) {
  const lists = listsOf(pages);
  const T2 = translate;
  // mode: the unit's, as far as known; program: the kind of its current program (null: unknown); last: the change that a refusal may answer
  const unit = { mode: null, program: null, last: null, api: null, kit: 0, check: null, warned: -1e9 };
  const ch = (ctx) => (ctx?.deviceId ?? 0) & 15;
  const WHOLE = { program: (c, d) => M.program(c, d), solo: (c, d) => M.solo(c, d), moss: (c, d) => M.moss(c, d), combi: (c, d) => M.combi(c, d), multi: (c, d) => M.multi(c, d) };
  const PATH = { program: [MODE.program, MODE.programEdit], solo: [MODE.program, MODE.programEdit], moss: [MODE.program, MODE.programEdit], combi: [MODE.combi, MODE.combiEdit], multi: [MODE.multi], kit: [MODE.global] };
  const PROGRAMS = new Set(['program', 'solo', 'moss']);
  const enter = (kind, ctx) => { const path = PATH[kind]; const m = path.at(-1); if (unit.mode === m) return []; unit.mode = m; return path.map((x) => M.setMode(ch(ctx), x)); };
  /** Whether the unit's edit buffer holds a program of another kind: the page's then goes whole. */
  // (a Solo or MOSS program is selected again after another mode: what the panel did there is not known)
  const otherKind = (kind) => PROGRAMS.has(kind) && ((unit.program ?? 'program') !== kind || (kind !== 'program' && unit.mode !== MODE.programEdit));
  // where each kind was last opened: selecting it there makes the unit play that kind. A dump alone does not.
  const opened = { program: [0, 0], solo: [X.OPTION_BANK, 0], moss: [X.OPTION_BANK, 0] };
  /** The unit put into the mode and the kind of program that `kind` needs, and d whole. The unit takes a selection in program mode only,
   *  and changes of the program after it only when the whole program came before the edit mode. */
  function whole(kind) {
    return (d, ctx) => {
      const one = WHOLE[kind](ch(ctx), d);
      if (!otherKind(kind)) { if (PROGRAMS.has(kind)) unit.program = kind; return [...enter(kind, ctx), one]; }
      const [before, after] = select(kind, ctx);
      return [...before, one, after];
    };
  }
  function select(kind, ctx) {
    const c = ch(ctx);
    const [b, n] = opened[kind];
    unit.program = kind; unit.mode = MODE.programEdit; unit.check = { kind, at: null };
    return [[M.setMode(c, MODE.program), ...X.select(c, b, n), M.programReq(c)], M.setMode(c, MODE.programEdit)];
  }
  /** The answer to select()'s question: true when m is one. The page keeps its data. */
  function checked(m) {
    const { check } = unit;
    if (!check || !kindOf(m) || (check.at !== null && now() - check.at > 100)) return false;
    if (check.at !== null) return true;
    check.at = now();
    unit.program = kindOf(m);
    if (unit.program !== check.kind && !(now() - unit.warned < 10000)) { unit.warned = now(); toast(`The ${name} still plays another kind of program. Turn on Enable Program Change and Enable Bank Change (GLOBAL, page 2).`, 'warn', 9000); }
    return true;
  }
  const sendParam = (kind) => (p, _v, d, ctx) => {
    unit.last = { kind, at: now() };
    if (otherKind(kind) || unit.mode !== PATH[kind].at(-1)) return whole(kind)(d, ctx);
    if (PROGRAMS.has(kind)) unit.program = kind;
    // a timbre's insert size goes with the whole combination: what the unit does to the slots depends on its program
    return (/inserts$/.test(p.key) ? null : changes(kind, p, d, ch(ctx))) ?? [WHOLE[kind](ch(ctx), d)];
  };
  /** A refusal: of a change, because the unit is in another mode now: there again, with the whole object; of a store: said. */
  function refused(kind, m, d, ctx) {
    if (storeWatched()) { if (m.fn === FN.error) unit.mode = null; return; } // a Store: the page says it, nothing goes again
    if (m.fn === FN.writeError || (m.fn === FN.error && !m.body[0])) { if (kind === 'program') toast(`Not stored: ${X.REFUSED[0]}.`, 'warn', 6000); return; }
    if (m.fn !== FN.error || m.body[0] !== 2 || unit.last?.kind !== kind || now() - unit.last.at > 3000 || !unit.api) return;
    unit.last = null; unit.mode = null;
    unit.api.send(whole(kind)(d, ctx));
  }
  async function askMessage(api, bytes, ok, timeout = 3000) {
    unit.api = api;
    const r = await api.g.client.request(bytes, { match: (_m, raw) => { const m = X.parse(raw); return !!m && (ok(m) || (m.fn === FN.error && m.body[0] === 1)); }, timeout });
    const m = X.parse(Uint8Array.from(r.raw ?? r));
    if (m.fn === FN.error) throw new Error(`The ${name} has ${X.REFUSED[1]}.`);
    return m;
  }
  const ask = async (...a) => (await askMessage(...a)).data;
  const kindOf = (m) => (m.fn === FN.moss ? 'moss' : m.fn === FN.program ? (m.type === 1 ? 'solo' : 'program') : null);
  /** The current program; one of another kind goes to its own page, and this page says so. */
  async function currentProgram(api, kind) {
    const m1 = await askMessage(api, M.programReq(ch(api.ctx)), (m) => !!kindOf(m));
    const [got, d] = [kindOf(m1), m1.data];
    unit.program = got;
    X.option.letter = got === 'solo' ? 'S' : got === 'moss' ? 'M' : X.option.letter;
    if (got === kind) return d.slice(0, SIZE[kind]);
    api.g?.setObjectData?.(got, d.slice(0, SIZE[got]));
    throw new Error(got === 'program' ? `The ${name}'s current program is not a ${VOICE_WORD[kind]} program: it is on the Program page.` : `The ${name}'s current program is a ${VOICE_WORD[got]} program: it is on the ${VOICE_WORD[got]} program page.`);
  }
  const readEdit = { ...Object.fromEntries([...PROGRAMS].map((k) => [k, (api) => currentProgram(api, k)])), combi: (api) => ask(api, M.combiReq(ch(api.ctx)), (m) => m.fn === FN.combi), multi: (api) => ask(api, M.multiReq(ch(api.ctx)), (m) => m.fn === FN.multi, 6000) };
  const nameKeys = list(16, (i) => `name${i + 1}`);
  const first = (fn, size) => (msgs) => { for (const r of msgs) { const m = X.parse(r); if (m && fn.includes(m.fn) && m.data.length >= size) return m.data.slice(0, size); } return null; };

  // ---------------------------------------------------------------- program and combination
  function sound(kind, o) {
    const voice = PROGRAMS.has(kind);
    const banks = o.banks ?? X.BANKS.map((b, i) => [i, `Bank ${b}`]);
    const letter = { solo: 'S', moss: 'M' }[kind];
    /** A dump of the unit's fifth bank says which kind it holds; the records look alike. */
    const learn = (m) => { if (m.fn === FN.programs && m.banks > 1 && m.bank === X.OPTION_BANK) X.option.letter = m.banks > 3 ? 'M' : 'S'; };
    const wrongBank = () => !!letter && X.option.letter !== null && X.option.letter !== letter;
    const wrongText = () => `This ${name} holds ${X.option.letter === 'M' ? 'MOSS' : 'Solo'} programs: see the ${X.option.letter === 'M' ? 'MOSS' : 'Solo'} program page.`;
    /** The records asked for; an error when the bank is of the other option. */
    async function askRecords(api, bytes, ok, timeout) { const m = await askMessage(api, bytes, ok, timeout); learn(m); if (wrongBank()) throw new Error(wrongText()); return m.data; }
    const isOne = (m) => (voice ? kindOf(m) === kind : m.fn === o.one);
    const obj = {
      key: kind, size: SIZE[kind], cols: 3, autoLoad: true, params: o.params, page: o.page, label: o.label, icon: o.icon, sections: o.sections, init: o.init, namesFrom: o.namesFrom ?? [], ...o.more,
      name: (d) => X.text(d, 0, 16), setName: (d, n) => X.putText(d, 0, 16, n),
      nameField: P.nameField(0, { keys: nameKeys, send: (d, ctx, before) => (changedAt(d, before, 0, 16).length ? whole(kind)(d, ctx) : []) }),
      fetch: (api) => readEdit[kind](api),
      sendParam: sendParam(kind),
      sendAll: { label: 'Send', title: `Send the whole ${o.label.toLowerCase()} to the edit buffer; nothing is stored`, build: whole(kind) },
      toSyx: (d, ctx) => WHOLE[kind](ch(ctx), d),
      fromSyx: (msgs) => { for (const r of msgs) { const m = X.parse(r); if (m && (isOne(m) || (m.fn === o.many && (!voice || (kind === 'program' ? m.bank !== X.OPTION_BANK : m.bank === X.OPTION_BANK && (m.banks > 3) === (kind === 'moss'))))) && m.data.length >= SIZE[kind]) return m.data.slice(0, SIZE[kind]); } return null; },
      receive: (raw, d, ctx) => {
        const m = X.parse(raw);
        if (!m) return null;
        if (m.fn === FN.mode) { unit.mode = m.mode; return null; }
        if (checked(m)) return null;
        if (kindOf(m)) unit.program = kindOf(m);
        if (isOne(m)) return m.data;
        if (m.fn === FN.param && m.mode === PATH[kind].at(-1) && (!voice || (unit.program ?? 'program') === kind)) { unit.mode = m.mode; const out = Uint8Array.from(d); return applyChange(kind, out, m, lists) ? out : null; }
        refused(kind, m, d, ctx);
        return null;
      },
      actions: [{ label: 'Init', title: 'A plain starting point; nothing is stored', run: (api) => { const d = o.init(); api.setData(d); api.send(whole(kind)(d, api.ctx)); } }],
      slots: {
        label: `${o.label}s`, banks, count: X.COUNT, slotLabel: (b, i) => (kind === 'solo' ? `S${X.slotName(0, i).slice(1)}` : kind === 'moss' ? `M${X.slotName(0, i).slice(1)}` : X.slotName(b, i)), name: (d) => X.text(d, 0, 16), writable: () => true, recall: () => null,
        fetchName: async (api, b, i) => X.text(await askRecords(api, o.req(ch(api.ctx), b, i), (m) => m.fn === o.many && m.bank === b && m.n === i), 0, 16),
        scanBank: async (api, b, onName) => { const d = await askRecords(api, o.req(ch(api.ctx), b), (m) => m.fn === o.many && m.kind === 1 && m.bank === b, 60000); for (let i = 0; i < X.COUNT && (i + 1) * SIZE[kind] <= d.length; i++) onName(i, X.text(d, i * SIZE[kind], 16)); },
        play: async (api, b, i) => { await obj.slots.fetch(api, b, i); },
        fetch: async (api, b, i) => { const d = await askRecords(api, o.req(ch(api.ctx), b, i), (m) => m.fn === o.many && m.bank === b && m.n === i); if (voice) opened[kind] = [b, i]; api.send(whole(kind)(d, api.ctx)); return d; },
        store: (b, i, ctx, d) => { if (wrongBank()) { toast(`Not stored. ${wrongText()}`, 'warn', 8000); return []; } return o.write(ch(ctx), b, i, d); },
      },
    };
    return obj;
  }
  const programObj = sound('program', {
    page: 'Program', label: 'Program', icon: '◆', params: pages.PROGRAM_PARAMS, sections: P.PROGRAM_SECTIONS, init: I.initProgram, one: FN.program, many: FN.programs, req: M.programsReq, write: M.programs,
    more: {
      note: 'Changes play at once; Store keeps them.', emptySection: (s) => (/2$/.test(s) ? 'OSC 2 plays in Double mode (Common).' : null),
      toCommon: T2.programToCommon, fromCommon: T2.programFromCommon, generator: { exclude: ['Category', 'Master'] },
    },
  });
  const partTable = (L, plays = null) => ({
    tab: 'parts', label: `${L.name}s`, count: L.parts, section: (i) => `${L.section}${i}`, partLabel: (i) => `${L.name} ${i + 1}`, on: plays ?? ((i, d) => !((d[P.partAt(L, i) + 2] >> 5) & 3)),
    columns: [
      { label: 'Status', params: ['Status'], role: 'on' }, { label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Program', params: ['Program'], role: 'patch' }, { label: 'Level', params: ['Level'] }, { label: 'Pan', params: ['Pan'] },
    ],
  });
  const combiObj = sound('combi', {
    page: 'Combination', label: 'Combination', icon: '▤', params: pages.COMBI_PARAMS, sections: P.partSections(P.LAYOUT.combi), init: I.initCombi, one: FN.combi, many: FN.combis, req: M.combisReq, write: M.combis, namesFrom: pages.V.trinity ? ['program', 'solo', 'moss'] : ['program'],
    more: { multi: partTable(P.LAYOUT.combi), note: 'Changes play at once; Store keeps them.', toCommon: T2.combiToCommon, fromCommon: T2.combiFromCommon },
  });

  // ---------------------------------------------------------------- multi: one, changed as a whole
  const L = P.LAYOUT.multi;
  const multiObj = {
    key: 'multi', page: 'Multi', icon: '≡', label: 'Multi', size: SIZE.multi, cols: 3, autoLoad: true, params: pages.MULTI_PARAMS, sections: P.partSections(L), init: I.initMulti, namesFrom: ['program'], multi: partTable(L),
    note: 'The one multi of the unit. Each change sends it whole (1.5 s over MIDI).',
    name: (d) => X.text(d, L.at, 16), setName: (d, n) => X.putText(d, L.at, 16, n),
    nameField: P.nameField(L.at, { keys: nameKeys, send: (d, ctx) => whole('multi')(d, ctx) }),
    fetch: readEdit.multi, sendParam: (_p, _v, d, ctx) => whole('multi')(d, ctx),
    sendAll: { memory: true, label: 'Send', title: 'Replace the multi', build: whole('multi') },
    toSyx: (d, ctx) => M.multi(ch(ctx), d), fromSyx: first([FN.multi], SIZE.multi),
    receive: (raw) => { const m = X.parse(raw); return m?.fn === FN.multi && m.data.length >= SIZE.multi ? m.data : null; },
    actions: [{ label: 'Init', title: 'A plain starting point; replaces the multi', run: (api) => { const d = I.initMulti(); api.setData(d); api.send(whole('multi')(d, api.ctx)); } }],
    toCommon: T.multiToCommon, fromCommon: T.multiFromCommon,
  };

  // ---------------------------------------------------------------- drum kits: changed in the unit's memory
  const readKit = (api, n) => ask(api, M.kitReq(ch(api.ctx), n), (m) => m.fn === FN.kit && m.kind === 1 && m.n === n);
  const kitObj = {
    key: 'kit', page: 'Drum kits', icon: '▦', label: 'Drum kit', size: SIZE.kit, params: pages.KIT_PARAMS, sections: [{ key: 'keys', label: 'Keys' }], init: I.initKit, autoLoad: true,
    target: { label: 'Kit', title: 'The kit this page edits', options: () => list(X.KITS, (n) => [n, X.kitName(n)]), value: () => unit.kit, set: (v) => { unit.kit = Number(v); } },
    note: 'Each change goes into the unit\'s memory at once, for every program that uses the kit.',
    kit: {
      label: 'Keys', section: 'keys', columns: P.KIT_COLUMNS, param: (_m, col, note) => kitByColumn.get(`${note}:${col}`), channel: () => null,
      maps: (d) => [{ key: 'kit', label: 'Kit', kit: { label: X.text(d, 0, 16), notes: list(P.KIT_KEYS, (k) => ({ note: P.KIT_FIRST + k, label: pages.drumName(readParam(d, kitParam(P.KIT_FIRST + k, 1))) })) } }],
    },
    name: (d) => X.text(d, 0, 16), setName: (d, n) => X.putText(d, 0, 16, n),
    nameField: P.nameField(0, { keys: nameKeys, send: (d, ctx) => M.kit(ch(ctx), unit.kit, d) }),
    fetch: (api) => readKit(api, unit.kit),
    sendParam: (p, _v, d, ctx) => { unit.last = { kind: 'kit', at: now() }; return p.note === undefined ? M.kit(ch(ctx), unit.kit, d) : [...enter('kit', ctx), M.kitParam(ch(ctx), unit.kit, p.note, p.item, readParam(d, p))]; },
    sendAll: { memory: true, label: 'Send', title: 'Replace the kit in the unit', build: (d, ctx) => M.kit(ch(ctx), unit.kit, d) },
    toSyx: (d, ctx) => M.kit(ch(ctx), unit.kit, d), fromSyx: first([FN.kit], SIZE.kit),
    receive: (raw, d, ctx) => {
      const m = X.parse(raw);
      if (m?.fn === FN.kitParam && m.kit === unit.kit) { const p = kitParam(m.key, m.item); if (!p) return null; const out = Uint8Array.from(d); writeParam(out, p, m.value); return out; }
      if (m?.fn === FN.error && !storeWatched() && m.body[0] === 2 && unit.last?.kind === 'kit' && now() - unit.last.at < 3000 && unit.api) { unit.last = null; unit.mode = null; unit.api.send(M.kit(ch(ctx), unit.kit, d)); }
      return null;
    },
    slots: {
      label: 'Drum kits', banks: [[0, 'Kits']], count: X.KITS, slotLabel: (_b, i) => X.kitName(i), name: (d) => X.text(d, 0, 16), writable: () => true, autoNames: [0],
      fetchName: async (api, _b, i) => X.text(await readKit(api, i), 0, 16),
      fetch: async (api, _b, i) => { unit.kit = i; return readKit(api, i); },
      store: (_b, i, ctx, d) => { unit.kit = i; return M.kit(ch(ctx), i, d); },
    },
    toCommon: T2.kitToCommon, fromCommon: T2.kitFromCommon,
  };
  const kitByColumn = new Map(pages.KIT_PARAMS.filter((p) => p.column).map((p) => [`${p.note}:${p.column}`, p]));

  // ---------------------------------------------------------------- global
  const sendGlobal = (d, ctx) => { P.readCategories(d); return M.global(ch(ctx), d); };
  const globalObj = {
    key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: SIZE.global, cols: 3, autoLoad: true, params: P.GLOBAL_PARAMS, sections: P.GLOBAL_SECTIONS, init: I.initGlobal, namesFrom: [],
    note: `MIDI channel, MIDI filter and Memory Protect are set on the ${name} only.`, ...globalPage,
    nameField: P.CATEGORY_FIELDS.map((f) => ({ ...f, send: (d, ctx) => sendGlobal(d, ctx) })),
    fetch: async (api) => { const d = await ask(api, M.globalReq(ch(api.ctx)), (m) => m.fn === FN.global); P.readCategories(d); return d; },
    sendParam: (_p, _v, d, ctx) => sendGlobal(d, ctx),
    sendAll: { label: 'Send', title: 'Replace the unit\'s global settings', build: sendGlobal },
    toSyx: (d, ctx) => M.global(ch(ctx), d), fromSyx: first([FN.global], SIZE.global),
    receive: (raw) => { const m = X.parse(raw); if (m?.fn !== FN.global) return null; P.readCategories(m.data); return m.data; },
  };

  // ---------------------------------------------------------------- files, dumps
  const item = (key, label, object, data, msgs) => ({ key, label, name: object === 'global' ? 'Global settings' : X.text(data, object === 'multi' ? L.at : 0, 16), object, data, msgs });
  /** The songs of the Trinity travel together: one item to send, and each song to look at. */
  const songItems = (i, memory, msg) => {
    const songs = readMemory(memory) ?? [];
    return [{ key: `${i}:songs`, label: `All songs (${songs.length})`, name: '', msgs: [msg] }, ...songs.map((s) => ({ key: `${i}:song:${s.n}`, label: `Song ${songName(s.n)}`, name: X.text(s.data, 0, 16), object: 'song', data: s.data.slice(0, SIZE.song), msgs: [] }))];
  };
  function libraryItems(msgs) {
    return msgs.flatMap((r, i) => {
      const m = X.parse(r);
      const c = m?.ch ?? 0;
      const whole1 = (label, object, size) => (m.data.length >= size ? [item(`${i}`, label, object, m.data.slice(0, size), [r])] : null);
      const many = (recs, one, object, make) => recs.map((x) => item(`${i}:${object ?? 'program'}:${x.bank}:${x.n}`, `${one} ${object === 'kit' ? X.kitName(x.n) : x.object === 'moss' ? `M${X.slotName(0, x.n).slice(1)}` : x.object === 'solo' ? `S${X.slotName(0, x.n).slice(1)}` : X.slotName(x.bank, x.n)}`, object ?? x.object, x.data, recs.length > 1 ? [make(x)] : [r]));
      const parts = {
        [FN.program]: () => (m.type === 1 ? whole1('Solo program (edit buffer)', 'solo', SIZE.solo) : whole1('Program (edit buffer)', 'program', SIZE.program)), [FN.combi]: () => whole1('Combination (edit buffer)', 'combi', SIZE.combi), [FN.multi]: () => (pages.V.trinity ? songItems(i, m.data, r) : whole1('Multi', 'multi', SIZE.multi)), [FN.global]: () => whole1('Global settings', 'global', SIZE.global),
        [FN.moss]: () => whole1('MOSS program (edit buffer)', 'moss', SIZE.moss), [FN.programs]: () => many(X.programRecords(m), 'Program', null, (x) => (x.object === 'program' ? M.programs(c, x.bank, x.n, x.data) : M.voices(c, x.object, x.n, x.data))), [FN.combis]: () => many(X.records(m, SIZE.combi), 'Combination', 'combi', (x) => M.combis(c, x.bank, x.n, x.data)),
        [FN.kit]: () => many(X.records(m, SIZE.kit), 'Drum kit', 'kit', (x) => M.kit(c, x.n, x.data)),
        [FN.all]: () => {
          const a = pages.V.trinity ? X.splitTrinity(m) : m.data.length < X.ALL_SIZE ? null : X.splitAll(m.data);
          if (!a) return null;
          const at = (recs, one, object, make) => recs.map((data, n) => { const x = { bank: object === 'kit' ? 0 : n >> 7, n: object === 'kit' ? n : n & 127, data }; return item(`${i}:${object}:${n}`, `${one} ${object === 'kit' ? X.kitName(n) : X.slotName(x.bank, x.n)}`, object, data, [make(x)]); });
          return [item(`${i}:global`, 'Global settings', 'global', a.global, [M.global(c, a.global)]), ...at(a.kits, 'Drum kit', 'kit', (x) => M.kit(c, x.n, x.data)), ...at(a.combis, 'Combination', 'combi', (x) => M.combis(c, x.bank, x.n, x.data)),
            ...at(a.programs, 'Program', 'program', (x) => M.programs(c, x.bank, x.n, x.data)),
            ...(a.songs ? [...a.voices.map((data, n) => item(`${i}:${a.option}:${n}`, `Program ${a.option === 'moss' ? 'M' : 'S'}${X.slotName(0, n).slice(1)}`, a.option, data, [M.voices(c, a.option, n, data)])), ...songItems(i, a.songs, M.multi(c, a.songs))] : [item(`${i}:multi`, 'Multi', 'multi', a.multi, [M.multi(c, a.multi)])])];
        },
      }[m?.fn]?.();
      return parts?.length ? parts : [{ key: `${i}`, label: `Message ${i + 1}`, name: '', msgs: [r] }];
    });
  }
  const place = (m, one) => (m.kind === 2 ? `${one} ${X.slotName(m.bank, m.n)}` : m.kind === 1 ? `${one}s, bank ${m.bank === X.OPTION_BANK ? X.option.letter ?? 'S/M' : X.BANKS[m.bank] ?? '?'}` : `all ${one}s`);
  const TEXT = {
    [FN.modeReq]: () => 'request mode', [FN.programReq]: () => 'request program', [FN.combiReq]: () => 'request combination', [FN.multiReq]: () => 'request multi', [FN.globalReq]: () => 'request global settings', [FN.allReq]: () => 'request all data',
    [FN.programsReq]: (m) => `request ${place(m, 'program')}`, [FN.combisReq]: (m) => `request ${place(m, 'combination')}`, [FN.kitReq]: (m) => `request ${m.kind ? `drum kit ${X.kitName(m.n)}` : 'all drum kits'}`,
    [FN.mode]: (m) => `mode ${m.mode}`, [FN.setMode]: (m) => `mode ${m.mode}`, [FN.program]: (m) => `program "${X.text(m.data, 0, 16)}"`, [FN.combi]: (m) => `combination "${X.text(m.data, 0, 16)}"`, [FN.multi]: (m) => `multi "${X.text(m.data, L.at, 16)}"`, [FN.global]: () => 'global settings', [FN.all]: () => 'all data',
    [FN.programs]: (m) => place(m, 'program'), [FN.combis]: (m) => place(m, 'combination'), [FN.kit]: (m) => (m.kind ? `drum kit ${X.kitName(m.n)}` : 'all drum kits'), [FN.programWrite]: (m) => `store program ${X.slotName(m.bank, m.n)}`, [FN.combiWrite]: (m) => `store combination ${X.slotName(m.bank, m.n)}`,
    [FN.param]: (m) => `${m.mode === MODE.programEdit ? 'program' : 'combination'} parameter ${m.id}.${m.sub} = ${m.value}`, [FN.kitParam]: (m) => `drum kit ${X.kitName(m.kit)}, key ${m.key}, ${P.KIT_COLUMNS[m.item]?.label ?? 'parameter'} = ${m.value}`,
    [FN.written]: () => 'stored', [FN.writeError]: () => 'not stored', [FN.ok]: () => 'received', [FN.error]: (m) => `refused: ${X.REFUSED[m.body[0]] ?? `error ${m.body[0]}`}`, [FN.format]: () => 'wrong format',
  };
  TEXT[FN.moss] = (m) => `MOSS program "${X.text(m.data, 0, 16)}"`;
  const isMsg = (raw) => !!X.parse(raw);
  const DUMPS = new Set([FN.program, FN.moss, FN.programs, FN.combi, FN.combis, FN.multi, FN.global, FN.kit, FN.all]);
  const REPLY = { [FN.modeReq]: FN.mode, [FN.programReq]: FN.program, [FN.programsReq]: FN.programs, [FN.combiReq]: FN.combi, [FN.combisReq]: FN.combis, [FN.multiReq]: FN.multi, [FN.globalReq]: FN.global, [FN.kitReq]: FN.kit, [FN.allReq]: FN.all };

  // In OS 1.04 a mode takes up to 100 ms and an edit buffer, an insert size or a chain switch about 70 ms before the next message is taken; doubled and more.
  // Solo and MOSS: an oscillator or instrument type, a master effect
  const SLOW = new Set(['28.0', '59.0', '59.1', '88.0', '89.0', '57.3', '57.4', '93.3', '93.4']);
  function gapAfter(b) {
    if ((b[0] & 0xf0) === 0xc0) return 400; // a program selected before it goes whole
    const m = X.parse(b);
    if (!m) return 0;
    if ([FN.setMode, FN.combi, FN.multi, FN.all].includes(m.fn)) return 400;
    if (m.fn === FN.programReq) return 250; // the answer's way back
    if (m.fn === FN.program || m.fn === FN.moss) return 250;
    if (DUMPS.has(m.fn)) return m.data.length > 4000 ? 1000 : 120;
    if (m.fn === FN.param) return (m.mode === MODE.programEdit && ((m.id === 19 && (m.sub < 12 || m.sub > 27)) || (m.id === 0 && m.sub === 2) || (m.id === 24 && (m.sub === 3 || m.sub === 4)) || SLOW.has(`${m.id}.${m.sub}`) || ((m.id === 0x38 || m.id === 0x5c) && m.sub < 9))) || (m.mode === MODE.combiEdit && (m.id === 8 || m.id === 1 || (m.id > 8 && m.id < 17 && (m.sub < 12 || m.sub > 27)) || (m.id === 49 && (m.sub === 3 || m.sub === 4)))) ? 250 : 20;
    return m.fn === FN.kitParam ? 20 : 0;
  }
  const step = (entry, label, bytes, fn, seconds, more = {}) => ({ entry, label, group: entry, bytes: (ctx) => bytes(ch(ctx)), accept: (raw) => X.parse(raw)?.fn === fn, expect: 1, timeout: 4000 + 2000 * seconds, seconds, ...more });

  const tools = { unit, ch, ask, sound, whole, partTable, step, ctxOf: (api) => api.ctx, multiObj, globalObj, programObj, combiObj, kitObj, name, enter, nameKeys, toast };
  const more = build(tools);
  const { objects = [programObj, combiObj, multiObj, kitObj, globalObj], dump, texts, ...rest } = more;
  Object.assign(TEXT, texts);
  return {
    unitSetup, coverage,
    gapAfter,
    simulate: () => simulate({ pages, trinity: !!pages.V.trinity }),
    sysex: { manufacturer: [0x42], model: X.FAMILY_ID, deviceIdDefault: 0 },
    unitName: name,
    describe: (raw) => { const m = X.parse(raw); return m ? `${name} ${TEXT[m.fn]?.(m) ?? 'message'}` : null; },
    refusal: korgRefusal((raw) => X.parse(raw)?.fn, { [FN.error]: (raw) => X.REFUSED[X.parse(raw).body[0]] ?? `error ${X.parse(raw).body[0]}`, [FN.writeError]: X.REFUSED[0] }),
    recognise: isMsg, isOwn: isMsg, isRequest: (raw) => { const m = X.parse(raw); return !!m && m.fn in REPLY; },
    identity: (raw) => X.identity(raw)?.member === (pages.V.trinity ? 0 : 0x20),
    libraryItems,
    // each dump sent from the library waits until the unit has taken it (23), or refuses it (24)
    awaitOnSend: (b) => { const m = X.parse(b); return m && DUMPS.has(m.fn) ? { timeout: 8000, answer: (raw) => [FN.ok, FN.error, FN.format].includes(X.parse(raw)?.fn), ok: (raw) => X.parse(raw)?.fn === FN.ok } : null; },
    objects,
    requests: [
      { label: 'Current program', bytes: (ctx) => M.programReq(ch(ctx)) }, { label: 'Current combination', bytes: (ctx) => M.combiReq(ch(ctx)) }, { label: 'Multi', bytes: (ctx) => M.multiReq(ch(ctx)) },
      { label: 'Global settings', bytes: (ctx) => M.globalReq(ch(ctx)) }, { label: 'All drum kits', bytes: (ctx) => M.kitReq(ch(ctx)) }, { label: 'All data', bytes: (ctx) => M.allReq(ch(ctx)) }, { label: 'Mode', bytes: (ctx) => M.modeReq(ch(ctx)) },
    ],
    fullDump: dump ?? [
      step('Global settings', 'Global settings', M.globalReq, FN.global, 0.5), step('Drum kits', 'Drum kits', (c) => M.kitReq(c), FN.kit, 13),
      ...X.BANKS.map((b, i) => step(`Programs ${b}`, `Programs, bank ${b}`, (c) => M.programsReq(c, i), FN.programs, 21)), ...X.BANKS.map((b, i) => step(`Combinations ${b}`, `Combinations, bank ${b}`, (c) => M.combisReq(c, i), FN.combis, 19)),
      step('Multi', 'Multi', M.multiReq, FN.multi, 1.6),
    ],
    _unit: unit,
    ...rest,
    ...extra,
  };
}
export { address, F, VOICES };
