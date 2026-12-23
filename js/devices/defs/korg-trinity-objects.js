// Korg Trinity series pages: program, combination, multi, drum kits, global; and the editor definition made of them.
//
// The unit takes a parameter change (41, 53) only in the mode that edits it; dumps work in every mode. A change therefore first puts
// the unit there and sends the object whole; later ones go alone. The unit does not tell when its panel leaves the mode: it refuses
// the next change (24 02), which is then sent again the same way.

import { toast } from '../../core/ui/dom.js';
import { changedAt } from '../generic/namefield.js';
import * as X from './korg-trinity-codec.js';
import * as P from './korg-trinity-params.js';
import * as F from './korg-trinity-fx.js';
import * as I from './korg-trinity-init.js';
import * as T from './korg-trinity-translate.js';
import { address, changes, applyChange, kitParam } from './korg-trinity-edit.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { simulate } from './korg-trinity-sim.js';

const { M, FN, MODE, SIZE } = X;
const now = () => globalThis.performance?.now?.() ?? Date.now();
const list = (n, f) => Array.from({ length: n }, (_, i) => f(i));

export function trinityDef({ name, unitSetup, coverage, extra = {} }) {
  // mode: the unit's, as far as known; last: the change that a refusal may answer
  const unit = { mode: null, last: null, api: null, kit: 0 };
  const ch = (ctx) => (ctx?.deviceId ?? 0) & 15;
  const WHOLE = { program: (c, d) => M.program(c, d), combi: (c, d) => M.combi(c, d), multi: (c, d) => M.multi(c, d) };
  const PATH = { program: [MODE.program, MODE.programEdit], combi: [MODE.combi, MODE.combiEdit], multi: [MODE.multi], kit: [MODE.global] };
  const enter = (kind, ctx) => { const path = PATH[kind]; const m = path.at(-1); if (unit.mode === m) return []; unit.mode = m; return path.map((x) => M.setMode(ch(ctx), x)); };
  const whole = (kind) => (d, ctx) => [...enter(kind, ctx), WHOLE[kind](ch(ctx), d)];
  const sendParam = (kind) => (p, _v, d, ctx) => {
    unit.last = { kind, at: now() };
    const pre = enter(kind, ctx);
    // a timbre's insert size goes with the whole combination: what the unit does to the slots depends on its program
    const own = pre.length || /inserts$/.test(p.key) ? null : changes(kind, p, d, ch(ctx));
    return own ?? [...pre, WHOLE[kind](ch(ctx), d)];
  };
  /** A refusal: of a change, because the unit is in another mode now: there again, with the whole object; of a store: said. */
  function refused(kind, m, d, ctx) {
    if (m.fn === FN.writeError || (m.fn === FN.error && !m.body[0])) { if (kind === 'program') toast(`Not stored: ${X.REFUSED[0]}.`, 'warn', 6000); return; }
    if (m.fn !== FN.error || m.body[0] !== 2 || unit.last?.kind !== kind || now() - unit.last.at > 3000 || !unit.api) return;
    unit.last = null; unit.mode = null;
    unit.api.send(whole(kind)(d, ctx));
  }
  async function ask(api, bytes, ok, timeout = 3000) {
    unit.api = api;
    const r = await api.g.client.request(bytes, { match: (_m, raw) => { const m = X.parse(raw); return !!m && ok(m); }, timeout });
    return X.parse(Uint8Array.from(r.raw ?? r)).data;
  }
  const readEdit = { program: (api) => ask(api, M.programReq(ch(api.ctx)), (m) => m.fn === FN.program), combi: (api) => ask(api, M.combiReq(ch(api.ctx)), (m) => m.fn === FN.combi), multi: (api) => ask(api, M.multiReq(ch(api.ctx)), (m) => m.fn === FN.multi, 6000) };
  const nameKeys = list(16, (i) => `name${i + 1}`);
  const first = (fn, size) => (msgs) => { for (const r of msgs) { const m = X.parse(r); if (m && fn.includes(m.fn) && m.data.length >= size) return m.data.slice(0, size); } return null; };

  // ---------------------------------------------------------------- program and combination
  function sound(kind, o) {
    const obj = {
      key: kind, size: SIZE[kind], cols: 3, autoLoad: true, params: o.params, page: o.page, label: o.label, icon: o.icon, sections: o.sections, init: o.init, namesFrom: o.namesFrom ?? [], ...o.more,
      name: (d) => X.text(d, 0, 16), setName: (d, n) => X.putText(d, 0, 16, n),
      nameField: P.nameField(0, { keys: nameKeys, send: (d, ctx, before) => (changedAt(d, before, 0, 16).length ? whole(kind)(d, ctx) : []) }),
      fetch: (api) => readEdit[kind](api),
      sendParam: sendParam(kind),
      sendAll: { label: 'Send', title: `Send the whole ${o.label.toLowerCase()} to the edit buffer; nothing is stored`, build: whole(kind) },
      toSyx: (d, ctx) => WHOLE[kind](ch(ctx), d),
      fromSyx: first([o.one, o.many], SIZE[kind]),
      receive: (raw, d, ctx) => {
        const m = X.parse(raw);
        if (!m) return null;
        if (m.fn === FN.mode) { unit.mode = m.mode; return null; }
        if (m.fn === o.one) return m.data;
        if (m.fn === FN.param && m.mode === PATH[kind].at(-1)) { unit.mode = m.mode; const out = Uint8Array.from(d); return applyChange(kind, out, m) ? out : null; }
        refused(kind, m, d, ctx);
        return null;
      },
      actions: [{ label: 'Init', title: 'A plain starting point; nothing is stored', run: (api) => { const d = o.init(); api.setData(d); api.send(whole(kind)(d, api.ctx)); } }],
      slots: {
        label: `${o.label}s`, banks: X.BANKS.map((b, i) => [i, `Bank ${b}`]), count: X.COUNT, slotLabel: X.slotName, name: (d) => X.text(d, 0, 16), writable: () => true, recall: () => null,
        fetchName: async (api, b, i) => X.text(await ask(api, o.req(ch(api.ctx), b, i), (m) => m.fn === o.many && m.bank === b && m.n === i), 0, 16),
        scanBank: async (api, b, onName) => { const d = await ask(api, o.req(ch(api.ctx), b), (m) => m.fn === o.many && m.kind === 1 && m.bank === b, 60000); for (let i = 0; i < X.COUNT; i++) onName(i, X.text(d, i * SIZE[kind], 16)); },
        play: async (api, b, i) => { await obj.slots.fetch(api, b, i); },
        fetch: async (api, b, i) => { const d = await ask(api, o.req(ch(api.ctx), b, i), (m) => m.fn === o.many && m.bank === b && m.n === i); api.send(whole(kind)(d, api.ctx)); return d; },
        store: (b, i, ctx, d) => o.write(ch(ctx), b, i, d),
      },
    };
    return obj;
  }
  const programObj = sound('program', {
    page: 'Program', label: 'Program', icon: '◆', params: P.PROGRAM_PARAMS, sections: P.PROGRAM_SECTIONS, init: I.initProgram, one: FN.program, many: FN.programs, req: M.programsReq, write: M.programs,
    more: {
      note: 'Changes play at once; Store keeps them.', emptySection: (s) => (/2$/.test(s) ? 'OSC 2 plays in Double mode (Common).' : null),
      toCommon: T.programToCommon, fromCommon: T.programFromCommon, generator: { exclude: ['Category', 'Master'] },
    },
  });
  const partTable = (L) => ({
    tab: 'parts', label: `${L.name}s`, count: L.parts, section: (i) => `${L.section}${i}`, partLabel: (i) => `${L.name} ${i + 1}`, on: (i, d) => !((d[P.partAt(L, i) + 2] >> 5) & 3),
    columns: [
      { label: 'Status', params: ['Status'], role: 'on' }, { label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Program', params: ['Program'], role: 'patch' }, { label: 'Level', params: ['Level'] }, { label: 'Pan', params: ['Pan'] },
    ],
  });
  const combiObj = sound('combi', {
    page: 'Combination', label: 'Combination', icon: '▤', params: P.COMBI_PARAMS, sections: P.partSections(P.LAYOUT.combi), init: I.initCombi, one: FN.combi, many: FN.combis, req: M.combisReq, write: M.combis, namesFrom: ['program'],
    more: { multi: partTable(P.LAYOUT.combi), note: 'Changes play at once; Store keeps them.', toCommon: T.combiToCommon, fromCommon: T.combiFromCommon },
  });

  // ---------------------------------------------------------------- multi: one, changed as a whole
  const L = P.LAYOUT.multi;
  const multiObj = {
    key: 'multi', page: 'Multi', icon: '≡', label: 'Multi', size: SIZE.multi, cols: 3, autoLoad: true, params: P.MULTI_PARAMS, sections: P.partSections(L), init: I.initMulti, namesFrom: ['program'], multi: partTable(L),
    note: 'The one multi of the unit. Each change sends it whole (1.5 s over MIDI).',
    name: (d) => X.text(d, L.at, 16), setName: (d, n) => X.putText(d, L.at, 16, n),
    nameField: P.nameField(L.at, { keys: nameKeys, send: (d, ctx) => whole('multi')(d, ctx) }),
    fetch: readEdit.multi, sendParam: (_p, _v, d, ctx) => whole('multi')(d, ctx),
    sendAll: { label: 'Send', title: 'Replace the multi', build: whole('multi') },
    toSyx: (d, ctx) => M.multi(ch(ctx), d), fromSyx: first([FN.multi], SIZE.multi),
    receive: (raw) => { const m = X.parse(raw); return m?.fn === FN.multi && m.data.length >= SIZE.multi ? m.data : null; },
    actions: [{ label: 'Init', title: 'A plain starting point; replaces the multi', run: (api) => { const d = I.initMulti(); api.setData(d); api.send(whole('multi')(d, api.ctx)); } }],
    toCommon: T.multiToCommon, fromCommon: T.multiFromCommon,
  };

  // ---------------------------------------------------------------- drum kits: changed in the unit's memory
  const readKit = (api, n) => ask(api, M.kitReq(ch(api.ctx), n), (m) => m.fn === FN.kit && m.kind === 1 && m.n === n);
  const kitObj = {
    key: 'kit', page: 'Drum kits', icon: '▦', label: 'Drum kit', size: SIZE.kit, params: P.KIT_PARAMS, sections: [{ key: 'keys', label: 'Keys' }], init: I.initKit, autoLoad: true,
    target: { label: 'Kit', title: 'The kit this page edits', options: () => list(X.KITS, (n) => [n, X.kitName(n)]), value: () => unit.kit, set: (v) => { unit.kit = Number(v); } },
    note: 'Each change goes into the unit\'s memory at once, for every program that uses the kit.',
    kit: {
      label: 'Keys', section: 'keys', columns: P.KIT_COLUMNS, param: (_m, col, note) => kitByColumn.get(`${note}:${col}`), channel: () => null,
      maps: (d) => [{ key: 'kit', label: 'Kit', kit: { label: X.text(d, 0, 16), notes: list(P.KIT_KEYS, (k) => ({ note: P.KIT_FIRST + k, label: P.drumName(readParam(d, kitParam(P.KIT_FIRST + k, 1))) })) } }],
    },
    name: (d) => X.text(d, 0, 16), setName: (d, n) => X.putText(d, 0, 16, n),
    nameField: P.nameField(0, { keys: nameKeys, send: (d, ctx) => M.kit(ch(ctx), unit.kit, d) }),
    fetch: (api) => readKit(api, unit.kit),
    sendParam: (p, _v, d, ctx) => { unit.last = { kind: 'kit', at: now() }; return p.note === undefined ? M.kit(ch(ctx), unit.kit, d) : [...enter('kit', ctx), M.kitParam(ch(ctx), unit.kit, p.note, p.item, readParam(d, p))]; },
    sendAll: { label: 'Send', title: 'Replace the kit in the unit', build: (d, ctx) => M.kit(ch(ctx), unit.kit, d) },
    toSyx: (d, ctx) => M.kit(ch(ctx), unit.kit, d), fromSyx: first([FN.kit], SIZE.kit),
    receive: (raw, d, ctx) => {
      const m = X.parse(raw);
      if (m?.fn === FN.kitParam && m.kit === unit.kit) { const p = kitParam(m.key, m.item); if (!p) return null; const out = Uint8Array.from(d); writeParam(out, p, m.value); return out; }
      if (m?.fn === FN.error && m.body[0] === 2 && unit.last?.kind === 'kit' && now() - unit.last.at < 3000 && unit.api) { unit.last = null; unit.mode = null; unit.api.send(M.kit(ch(ctx), unit.kit, d)); }
      return null;
    },
    slots: {
      label: 'Drum kits', banks: [[0, 'Kits']], count: X.KITS, slotLabel: (_b, i) => X.kitName(i), name: (d) => X.text(d, 0, 16), writable: () => true, recall: () => null, autoNames: [0],
      fetchName: async (api, _b, i) => X.text(await readKit(api, i), 0, 16),
      fetch: async (api, _b, i) => { unit.kit = i; return readKit(api, i); },
      store: (_b, i, ctx, d) => { unit.kit = i; return M.kit(ch(ctx), i, d); },
    },
    toCommon: T.kitToCommon, fromCommon: T.kitFromCommon,
  };
  const kitByColumn = new Map(P.KIT_PARAMS.filter((p) => p.column).map((p) => [`${p.note}:${p.column}`, p]));

  // ---------------------------------------------------------------- global
  const sendGlobal = (d, ctx) => { P.readCategories(d); return M.global(ch(ctx), d); };
  const globalObj = {
    key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: SIZE.global, cols: 3, autoLoad: true, params: P.GLOBAL_PARAMS, sections: P.GLOBAL_SECTIONS, init: I.initGlobal, namesFrom: [],
    note: `MIDI channel, MIDI filter and Memory Protect are set on the ${name} only.`,
    nameField: P.CATEGORY_FIELDS.map((f) => ({ ...f, send: (d, ctx) => sendGlobal(d, ctx) })),
    fetch: async (api) => { const d = await ask(api, M.globalReq(ch(api.ctx)), (m) => m.fn === FN.global); P.readCategories(d); return d; },
    sendParam: (_p, _v, d, ctx) => sendGlobal(d, ctx),
    sendAll: { label: 'Send', title: 'Replace the unit\'s global settings', build: sendGlobal },
    toSyx: (d, ctx) => M.global(ch(ctx), d), fromSyx: first([FN.global], SIZE.global),
    receive: (raw) => { const m = X.parse(raw); if (m?.fn !== FN.global) return null; P.readCategories(m.data); return m.data; },
  };

  // ---------------------------------------------------------------- files, dumps
  const item = (key, label, object, data, msgs) => ({ key, label, name: object === 'global' ? 'Global settings' : X.text(data, object === 'multi' ? L.at : 0, 16), object, data, msgs });
  function libraryItems(msgs) {
    return msgs.flatMap((r, i) => {
      const m = X.parse(r);
      const c = m?.ch ?? 0;
      const whole1 = (label, object, size) => (m.data.length >= size ? [item(`${i}`, label, object, m.data.slice(0, size), [r])] : null);
      const many = (recs, one, object, make) => recs.map((x) => item(`${i}:${object}:${x.bank}:${x.n}`, `${one} ${object === 'kit' ? X.kitName(x.n) : X.slotName(x.bank, x.n)}`, object, x.data, recs.length > 1 ? [make(x)] : [r]));
      const parts = {
        [FN.program]: () => whole1('Program (edit buffer)', 'program', SIZE.program), [FN.combi]: () => whole1('Combination (edit buffer)', 'combi', SIZE.combi), [FN.multi]: () => whole1('Multi', 'multi', SIZE.multi), [FN.global]: () => whole1('Global settings', 'global', SIZE.global),
        [FN.programs]: () => many(X.records(m, SIZE.program), 'Program', 'program', (x) => M.programs(c, x.bank, x.n, x.data)), [FN.combis]: () => many(X.records(m, SIZE.combi), 'Combination', 'combi', (x) => M.combis(c, x.bank, x.n, x.data)),
        [FN.kit]: () => many(X.records(m, SIZE.kit), 'Drum kit', 'kit', (x) => M.kit(c, x.n, x.data)),
        [FN.all]: () => {
          if (m.data.length < X.ALL_SIZE) return null;
          const a = X.splitAll(m.data);
          const at = (recs, one, object, make) => recs.map((data, n) => { const x = { bank: object === 'kit' ? 0 : n >> 7, n: object === 'kit' ? n : n & 127, data }; return item(`${i}:${object}:${n}`, `${one} ${object === 'kit' ? X.kitName(n) : X.slotName(x.bank, x.n)}`, object, data, [make(x)]); });
          return [item(`${i}:global`, 'Global settings', 'global', a.global, [M.global(c, a.global)]), ...at(a.kits, 'Drum kit', 'kit', (x) => M.kit(c, x.n, x.data)), ...at(a.combis, 'Combination', 'combi', (x) => M.combis(c, x.bank, x.n, x.data)),
            ...at(a.programs, 'Program', 'program', (x) => M.programs(c, x.bank, x.n, x.data)), item(`${i}:multi`, 'Multi', 'multi', a.multi, [M.multi(c, a.multi)])];
        },
      }[m?.fn]?.();
      return parts?.length ? parts : [{ key: `${i}`, label: `Message ${i + 1}`, name: '', msgs: [r] }];
    });
  }
  const place = (m, one) => (m.kind === 2 ? `${one} ${X.slotName(m.bank, m.n)}` : m.kind === 1 ? `${one}s, bank ${X.BANKS[m.bank] ?? '?'}` : `all ${one}s`);
  const TEXT = {
    [FN.modeReq]: () => 'request mode', [FN.programReq]: () => 'request program', [FN.combiReq]: () => 'request combination', [FN.multiReq]: () => 'request multi', [FN.globalReq]: () => 'request global settings', [FN.allReq]: () => 'request all data',
    [FN.programsReq]: (m) => `request ${place(m, 'program')}`, [FN.combisReq]: (m) => `request ${place(m, 'combination')}`, [FN.kitReq]: (m) => `request ${m.kind ? `drum kit ${X.kitName(m.n)}` : 'all drum kits'}`,
    [FN.mode]: (m) => `mode ${m.mode}`, [FN.setMode]: (m) => `mode ${m.mode}`, [FN.program]: (m) => `program "${X.text(m.data, 0, 16)}"`, [FN.combi]: (m) => `combination "${X.text(m.data, 0, 16)}"`, [FN.multi]: (m) => `multi "${X.text(m.data, L.at, 16)}"`, [FN.global]: () => 'global settings', [FN.all]: () => 'all data',
    [FN.programs]: (m) => place(m, 'program'), [FN.combis]: (m) => place(m, 'combination'), [FN.kit]: (m) => (m.kind ? `drum kit ${X.kitName(m.n)}` : 'all drum kits'), [FN.programWrite]: (m) => `store program ${X.slotName(m.bank, m.n)}`, [FN.combiWrite]: (m) => `store combination ${X.slotName(m.bank, m.n)}`,
    [FN.param]: (m) => `${m.mode === MODE.programEdit ? 'program' : 'combination'} parameter ${m.id}.${m.sub} = ${m.value}`, [FN.kitParam]: (m) => `drum kit ${X.kitName(m.kit)}, key ${m.key}, ${P.KIT_COLUMNS[m.item]?.label ?? 'parameter'} = ${m.value}`,
    [FN.written]: () => 'stored', [FN.writeError]: () => 'not stored', [FN.ok]: () => 'received', [FN.error]: (m) => `refused: ${X.REFUSED[m.body[0]] ?? `error ${m.body[0]}`}`, [FN.format]: () => 'wrong format',
  };
  const isMsg = (raw) => !!X.parse(raw);
  const DUMPS = new Set([FN.program, FN.programs, FN.combi, FN.combis, FN.multi, FN.global, FN.kit, FN.all]);
  const REPLY = { [FN.modeReq]: FN.mode, [FN.programReq]: FN.program, [FN.programsReq]: FN.programs, [FN.combiReq]: FN.combi, [FN.combisReq]: FN.combis, [FN.multiReq]: FN.multi, [FN.globalReq]: FN.global, [FN.kitReq]: FN.kit, [FN.allReq]: FN.all };

  // In OS 1.04 a mode takes up to 100 ms and an edit buffer or an insert size about 70 ms before the next message is taken; doubled and more.
  function gapAfter(b) {
    const m = X.parse(b);
    if (!m) return 0;
    if ([FN.setMode, FN.combi, FN.multi, FN.all].includes(m.fn)) return 400;
    if (m.fn === FN.program) return 250;
    if (DUMPS.has(m.fn)) return m.data.length > 4000 ? 1000 : 120;
    if (m.fn === FN.param) return (m.mode === MODE.programEdit && ((m.id === 19 && m.sub < 12) || (m.id === 0 && m.sub === 2) || (m.id === 24 && (m.sub === 3 || m.sub === 4)))) || (m.mode === MODE.combiEdit && (m.id === 8 || m.id === 1 || (m.id > 8 && m.id < 17 && m.sub < 12) || (m.id === 49 && (m.sub === 3 || m.sub === 4)))) ? 250 : 20;
    return m.fn === FN.kitParam ? 20 : 0;
  }
  const step = (entry, label, bytes, fn, seconds, more = {}) => ({ entry, label, group: entry, bytes: (ctx) => bytes(ch(ctx)), accept: (raw) => X.parse(raw)?.fn === fn, expect: 1, timeout: 4000 + 2000 * seconds, seconds, ...more });

  return {
    unitSetup, coverage,
    gapAfter,
    simulate: () => simulate(),
    sysex: { manufacturer: [0x42], model: X.FAMILY_ID, deviceIdDefault: 0 },
    unitName: name,
    describe: (raw) => { const m = X.parse(raw); return m ? `${name} ${TEXT[m.fn]?.(m) ?? 'message'}` : null; },
    recognise: isMsg, isOwn: isMsg, isRequest: (raw) => { const m = X.parse(raw); return !!m && m.fn in REPLY; },
    identity: (raw) => !!X.identity(raw),
    libraryItems,
    // each dump sent from the library waits until the unit has taken it (23), or refuses it (24)
    awaitOnSend: (b) => { const m = X.parse(b); return m && DUMPS.has(m.fn) ? { timeout: 8000, answer: (raw) => [FN.ok, FN.error, FN.format].includes(X.parse(raw)?.fn), ok: (raw) => X.parse(raw)?.fn === FN.ok } : null; },
    objects: [programObj, combiObj, multiObj, kitObj, globalObj],
    requests: [
      { label: 'Current program', bytes: (ctx) => M.programReq(ch(ctx)) }, { label: 'Current combination', bytes: (ctx) => M.combiReq(ch(ctx)) }, { label: 'Multi', bytes: (ctx) => M.multiReq(ch(ctx)) },
      { label: 'Global settings', bytes: (ctx) => M.globalReq(ch(ctx)) }, { label: 'All drum kits', bytes: (ctx) => M.kitReq(ch(ctx)) }, { label: 'All data', bytes: (ctx) => M.allReq(ch(ctx)) }, { label: 'Mode', bytes: (ctx) => M.modeReq(ch(ctx)) },
    ],
    fullDump: [
      step('Global settings', 'Global settings', M.globalReq, FN.global, 0.5), step('Drum kits', 'Drum kits', (c) => M.kitReq(c), FN.kit, 13),
      ...X.BANKS.map((b, i) => step(`Programs ${b}`, `Programs, bank ${b}`, (c) => M.programsReq(c, i), FN.programs, 21)), ...X.BANKS.map((b, i) => step(`Combinations ${b}`, `Combinations, bank ${b}`, (c) => M.combisReq(c, i), FN.combis, 19)),
      step('Multi', 'Multi', M.multiReq, FN.multi, 1.6),
    ],
    _unit: unit,
    ...extra,
  };
}
export { address, F };
