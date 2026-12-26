// Korg 01/W family pages (01/W, FD, Pro, ProX, 01R/W): program, combination, song settings, drum kits, global; songs and patterns
// (korg-01w-songs-view.js); and the editor definition made of them.
//
// Checked against the units' own programs (OS 35, 39, 58, 62; docs/devices/korg-01w.md). Three habits shape what is sent:
//   a whole program or combination that arrives while the unit is in the edit mode gets its first value set to 0 a moment later
//   (39, 58 and 62): it goes in the play mode, and the edit mode is opened after it for the single changes;
//   a drum kit's single change names kit 1 or 2 of whichever bank was played last: the four kits go together instead;
//   a mode that the unit is in already is not answered: nothing waits for an answer to it.

import { korgRefusal } from './korg-refusal.js';
import { storeWatched } from '../generic/answers.js';
import { toast } from '../../core/ui/dom.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { changedAt } from '../generic/namefield.js';
import { X, M, FN, MODE, SIZE, COUNT, BANK, select, complete, damaged } from './korg-01w-codec.js';
import * as P from './korg-01w-params.js';
import * as I from './korg-01w-init.js';
import * as Q from './korg-01w-sequence.js';
import { translators } from './korg-01w-translate.js';
import { simulate } from './korg-01w-sim.js';

const now = () => globalThis.performance?.now?.() ?? Date.now();
const sleep = (ms) => new Promise((done) => { setTimeout(done, ms); });
const list = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const same = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);
const two = (n) => String(n).padStart(2, '0');
/** The play mode and the edit mode of a kind. */
const PATH = { program: [MODE.program, MODE.programEdit], combi: [MODE.combi, MODE.combiEdit] };
const REPLY = [FN.ok, FN.error, FN.format];
/** Events (steps) a unit's sequencer holds, by its number in the identity. */
const STEPS = { 0: 48000, 1: 7320, 2: 7320, 3: 48000, 4: 48000 };

/** Milliseconds from a change to its answer, by page, line and place (OS 39 and 62 in our emulator). Most take 10-40, a program's
 *  oscillators, envelopes and velocity 110-145, a timbre's key and velocity limits 140, an effect's type and outputs up to 202; the
 *  first change on another page 40-60 more, as the display is drawn again. A change that comes in before the answer to the one
 *  before it can be answered and still be lost. */
const SLOW = [/^0\.[0-6]|^1\.[45]|^[23]\.2\.4|^[2345]\.5|^[45]\.0/, /^2\.[345]/];
const changeTime = (no, combi, turn) => {
  const page = no >> 6, at = `${page}.${(no >> 3) & 7}.${no & 7}`;
  if (page === 8) return (/^8\.(5|[03]\.0)/.test(at) ? 210 : 70) + (turn ? 50 : 0);
  if (turn) return combi ? (page === 2 ? 210 : 90) : 160;
  return SLOW[combi ? 1 : 0].test(at) ? 150 : combi ? 75 : 60;
};

const noOf = (p, d) => (typeof p.no === 'function' ? p.no(d) : p.no);
/** The change messages of p, or null: it travels with the whole object. */
export function change(params, p, d, ch) {
  const no = noOf(p, d);
  if (no === undefined || no === null || (typeof p.whole === 'function' ? p.whole(d) : p.whole)) return null;
  const v = readParam(d, p);
  const out = [M.param(ch, no, p.message ? p.message(v, d) : v)];
  const also = p.also?.(d);
  return also ? [...out, ...(change(params, params.find((q) => q.key === also), d, ch) ?? [])] : out;
}
/** A change put into d (in place): its parameter, or null when it is none of these pages. */
export function applyChange(params, d, m) {
  const p = params.find((x) => x.no !== undefined && noOf(x, d) === m.no && !x.dynamic?.(d)?.hidden);
  if (p) writeParam(d, p, p.received ? p.received(m.value, d) : m.value);
  return p ?? null;
}

/** members: the unit's numbers in the identity; os: its OS number there; pro: with the Pro's own sounds. */
export function w01Def({ name, members, os = 62, pro = false, unitSetup, coverage }) {
  const pages = P.series(pro);
  const T = translators(pages, name);
  // mode: the unit's, as far as known (what was sent: gapAfter; what it says); reading: edit buffers asked for or waiting; coming: the
  // object this turn of the page has sent whole; last: what a refusal may answer; banks: records as last read, at: when; kits: all four;
  // heard: the change the panel made last; song: the one shown; shows: the page of the last change
  const unit = { mode: null, reading: 0, coming: null, last: null, api: null, kit: 0, kits: null, banks: {}, at: {}, heard: null, song: 0, member: null, timers: {}, shows: null };
  const ch = (ctx) => (ctx?.deviceId ?? 0) & 15;
  const setMode = (c, m) => M.setMode(c, m);
  const there = (kind) => (unit.mode === PATH[kind][1] && !unit.reading) || unit.coming === kind;
  const WHOLE = { program: M.program, combi: M.combi };
  const whole = (kind) => (d, ctx) => { const c = ch(ctx); return [setMode(c, PATH[kind][0]), WHOLE[kind](c, d), setMode(c, PATH[kind][1])]; };
  /** Once, a little later: the panel changed something that its message does not say in full. */
  const later = (key, run, ms = 600) => { clearTimeout(unit.timers[key]); unit.timers[key] = setTimeout(() => { Promise.resolve(run()).catch(() => {}); }, ms); unit.timers[key]?.unref?.(); };

  // ---------------------------------------------------------------- reading
  /** A record asked for; one with a damaged start or a wrong length is asked for again. */
  async function ask(api, bytes, fn, timeout = 3000) {
    unit.api = api;
    for (let i = 0; i < 4; i++) {
      if (i) await sleep(150);
      const r = await api.g.client.request(bytes, { match: (_m, raw) => X.parse(raw)?.fn === fn || damaged(raw, fn), timeout });
      const m = X.parse(Uint8Array.from(r.raw ?? r));
      if (complete(m)) return m.data;
    }
    throw new Error(`The ${name} sent damaged data four times. Try again.`);
  }
  /** An edit buffer: given in the two modes of its kind only. */
  async function askEdit(kind, api, bytes, fn) {
    unit.api = api;
    for (const again of [false, false, true]) {
      if (again || !PATH[kind].includes(unit.mode)) api.send(PATH[kind].map((m) => setMode(ch(api.ctx), m)));
      const r = await api.g.client.request(bytes, { match: (_m, raw) => [fn, FN.error].includes(X.parse(raw)?.fn), timeout: 3000 });
      const m = X.parse(Uint8Array.from(r.raw ?? r));
      if (m.fn === fn && complete(m)) return m.data.slice(0, SIZE[kind]);
      if (m.fn === FN.error) unit.mode = null;
    }
    throw new Error(`The ${name} did not give its current ${kind === 'combi' ? 'combination' : 'program'}. Leave its disk or song mode and try again.`);
  }
  /** Reads that need a mode go one after the other: pages read at the same time. */
  let before = Promise.resolve();
  function inTurn(read) {
    unit.reading++;
    const mine = before.then(read).finally(() => { unit.reading--; });
    before = mine.catch(() => {});
    return mine;
  }
  const buffer = { program: (api) => askEdit('program', api, M.programReq(ch(api.ctx)), FN.program), combi: (api) => askEdit('combi', api, M.combiReq(ch(api.ctx)), FN.combi) };

  // ---------------------------------------------------------------- what the unit says by itself
  function follow(m) {
    if (m?.fn !== FN.setMode && m?.fn !== FN.mode) return false;
    if (m.mode !== unit.mode) unit.heard = null;
    unit.mode = m.mode;
    return true;
  }
  /** The panel sends a value when its cursor stands on it, and then steps (CC 96 up, 97 down). */
  function panel(raw, kind, params, d) {
    const m = X.parse(raw);
    if (m?.fn === FN.param) unit.heard = { kind, m };
    if ((raw[0] & 0xf0) !== 0xb0 || (raw[1] !== 96 && raw[1] !== 97)) return m;
    if (unit.heard?.kind !== kind || unit.mode !== PATH[kind][1]) return null;
    const h = unit.heard.m;
    const p = params.find((x) => x.no !== undefined && noOf(x, d) === h.no && !x.dynamic?.(d)?.hidden);
    if (!p) return null;
    const v = readParam(d, p);
    return { ...h, value: (p.message ? p.message(v, d) : v) + (raw[1] === 96 ? 1 : -1) };
  }
  /** A refusal of a change (another mode now) or of a whole object (a byte was lost on the way): once more, whole. */
  function refused(kind, m, d, ctx, again) {
    if (storeWatched()) { if (m.fn === FN.error) unit.mode = null; return; } // a Store: the page says it, nothing goes again
    if (m.fn === FN.writeError) { if (kind === 'program') toast('Not stored: Protect is ON (GLOBAL, page 4).', 'warn', 6000); return; }
    if ((m.fn !== FN.error && m.fn !== FN.format) || unit.last?.kind !== kind || now() - unit.last.at > 3000 || !unit.api) return;
    unit.last = null;
    if (kind !== 'kit') unit.mode = null;
    unit.api.send(again(d, ctx));
  }

  const first = (fn, size) => (msgs) => { for (const r of msgs) { const m = X.parse(r); if (m && fn.includes(m.fn) && m.data?.length >= size) return m.data.slice(0, size); } return null; };
  const putName = (at) => (d, n) => { for (let i = 0; i < 10; i++) d[at + i] = n.charCodeAt(i) || 32; return d; };
  const nameAt = (at) => (d) => X.text(d, at);
  const slotLabel = (b, i) => P.slotName(BANK * b + i);

  // ---------------------------------------------------------------- program and combination
  function sound(kind, o) {
    const size = SIZE[kind];
    /** The unit gives the records of its two banks together only (10 or 13 seconds): the second bank comes out of the same read. */
    async function readBanks(api, fresh = 0) {
      if (unit.banks[kind] && now() - unit.at[kind] < fresh) return unit.banks[kind];
      const d = await ask(api, o.manyReq(ch(api.ctx)), o.many, 30000);
      unit.at[kind] = now();
      return (unit.banks[kind] = X.slices(d, size).slice(0, COUNT));
    }
    /** Selected on the unit and read back. Where nothing changed (the same one, or program change filtered), out of the whole bank. */
    async function open(api, bank, i) {
      const c = ch(api.ctx), n = BANK * bank + i;
      const was = await buffer[kind](api);
      api.send([setMode(c, PATH[kind][0]), ...select(c, bank, i)]);
      let d = await buffer[kind](api);
      if (!same(d, unit.banks[kind]?.[n]) && same(d, was)) {
        const own = (await readBanks(api))[n];
        if (!same(d, own)) { api.send([WHOLE[kind](c, own)]); d = own; }
      }
      api.send(setMode(c, PATH[kind][1]));
      return Uint8Array.from(d);
    }
    const send = whole(kind);
    const obj = {
      key: kind, size, cols: 3, autoLoad: true, params: o.params, page: o.label, label: o.label, icon: o.icon, sections: o.sections, init: o.init, ...o.more,
      name: nameAt(0), setName: putName(0),
      nameField: P.nameField(0, { send: (d, ctx, old) => (changedAt(d, old, 0, 10).length ? send(d, ctx) : []) }),
      fetch: (api) => inTurn(() => buffer[kind](api)),
      sendParam: (p, _v, d, ctx) => {
        unit.last = { kind, at: now() };
        const one = there(kind) ? change(o.params, p, d, ch(ctx)) : null;
        if (one) return one;
        unit.coming = kind; setTimeout(() => { unit.coming = null; }, 0);
        return send(d, ctx);
      },
      sendAll: { label: 'Send', title: `Send the whole ${o.label.toLowerCase()} to the edit buffer; nothing is stored`, build: (d, ctx) => { unit.last = { kind, at: now() }; return send(d, ctx); } },
      toSyx: (d, ctx) => WHOLE[kind](ch(ctx), d), fromSyx: first([o.one, o.many], size),
      receive: (raw, d, ctx) => {
        const m = panel(raw, kind, o.params, d);
        if (!m || follow(m)) return null;
        if (m.fn === o.one && complete(m)) return m.data.slice(0, size);
        if (m.fn === FN.param && unit.mode === PATH[kind][1]) {
          const out = Uint8Array.from(d);
          const p = applyChange(o.params, out, m);
          // leaving DRUMS brings back a sound that only the unit knows
          if (p?.key === 'mode' && d[10] === 2 && out[10] !== 2 && unit.api) later(kind, async () => unit.api.setData(await obj.fetch(unit.api)));
          return p ? out : null;
        }
        refused(kind, m, d, ctx, send);
        return null;
      },
      actions: [{ label: 'Init', title: 'A plain starting point; nothing is stored', run: (api) => { const d = o.init(); api.setData(d); api.send(send(d, api.ctx)); } }],
      slots: {
        label: `${o.label}s`, banks: [[0, 'Bank A'], [1, 'Bank B']], count: BANK, slotLabel, name: nameAt(0), writable: () => true,
        scanBank: async (api, b, onName) => { (await readBanks(api, 60000)).slice(BANK * b, BANK * (b + 1)).forEach((d, i) => onName(i, X.text(d))); },
        recall: (b, i, ctx) => { const c = ch(ctx); return [setMode(c, PATH[kind][0]), ...select(c, b, i), setMode(c, PATH[kind][1])]; },
        fetch: (api, b, i) => inTurn(() => open(api, b, i)),
        store: (b, i, ctx, d) => { const n = BANK * b + i; if (unit.banks[kind]) unit.banks[kind][n] = Uint8Array.from(d); const c = ch(ctx); return [setMode(c, PATH[kind][0]), WHOLE[kind](c, d), o.write(c, i, b), setMode(c, PATH[kind][1])]; },
        // a byte lost on the way would be stored too: the place is read back
        stored: (api, b, i, d) => inTurn(async () => { const c = ch(api.ctx); api.send([setMode(c, PATH[kind][0]), ...select(c, b, i)]); const back = await buffer[kind](api); api.send(setMode(c, PATH[kind][1])); return same(back, d); }),
      },
    };
    return obj;
  }
  const partTable = (L, on) => ({
    tab: 'parts', label: `${L.name}s`, count: L.parts, section: (i) => `t${i}`, partLabel: (i) => `${L.name} ${i + 1}`, on,
    columns: [{ label: 'Channel', params: ['Channel'], role: 'channel' }, { label: L.name === 'Track' ? 'Status' : 'Mode', params: [L.name === 'Track' ? 'Status' : 'Mode'] }, { label: 'Program', params: ['Program'], role: 'patch' }, { label: 'Level', params: ['Level'] }, { label: 'Pan', params: ['Pan'] }],
  });
  const KEEP = 'Changes play at once; Store keeps them.';
  const programObj = sound('program', {
    label: 'Program', icon: '◆', params: pages.PROGRAM_PARAMS, sections: P.PROGRAM_SECTIONS, init: I.initProgram, one: FN.program, many: FN.programs, manyReq: M.programsReq, write: M.programWrite,
    more: {
      note: KEEP, groupInfo: P.programGroups(pages.PROGRAM_PARAMS), namesFrom: [], emptySection: (s) => (/2$/.test(s) ? 'Oscillator 2 plays in DOUBLE mode (Common).' : null),
      toCommon: T.programToCommon, fromCommon: T.programFromCommon,
    },
  });
  const combiObj = sound('combi', {
    label: 'Combination', icon: '▤', params: P.COMBI_PARAMS, sections: P.partSections(P.LAYOUT.combi), init: I.initCombi, one: FN.combi, many: FN.combis, manyReq: M.combisReq, write: M.combiWrite,
    more: { note: KEEP, groupInfo: P.FX_GROUPS, namesFrom: ['program'], multi: partTable(P.LAYOUT.combi, (i, d) => P.readMode(d, P.partAt(P.LAYOUT.combi, i)) === 1), toCommon: T.combiToCommon, fromCommon: T.combiFromCommon },
  });

  // ---------------------------------------------------------------- drum kits: in the unit's memory, all four in one message
  const kitOf = (n) => unit.kits.slice(SIZE.kit * n, SIZE.kit * (n + 1));
  const readKits = async (api) => { unit.kits = Uint8Array.from((await ask(api, M.kitsReq(ch(api.ctx)), FN.kits, 6000)).slice(0, SIZE.kits)); return unit.kits; };
  const sendKits = (d, ctx, n = unit.kit) => {
    if (!unit.kits) { toast('Read the kits from the unit first: all four are sent together.', 'warn', 6000); return []; }
    unit.last = { kind: 'kit', at: now() };
    unit.kits.set(d, SIZE.kit * n);
    return M.kits(ch(ctx), unit.kits);
  };
  const rowOf = new Map(); // the index of each key in the kit shown
  const kitCell = new Map(pages.KIT_PARAMS.filter((p) => p.column).map((p) => [`${p.index}:${p.column}`, p]));
  const kitObj = {
    key: 'kit', page: 'Drum kits', icon: '▦', label: 'Drum kit', size: SIZE.kit, params: pages.KIT_PARAMS, sections: [{ key: 'keys', label: 'Keys' }], init: I.initKit, autoLoad: true,
    target: { label: 'Kit', title: 'The kit this page edits', options: () => P.KITS.map((t, n) => [n, t]), value: () => unit.kit, set: (v) => { unit.kit = Number(v) & 3; } },
    note: 'A kit is 60 drums, each on a key of its own. Programs of bank A play the kits of bank A, those of bank B the others. Changes go into the unit\'s memory at once.',
    kit: {
      label: 'Keys', section: 'keys', columns: P.KIT_COLUMNS, param: (_m, col, note) => kitCell.get(`${rowOf.get(note)}:${col}`), channel: () => null,
      maps: (d) => {
        rowOf.clear();
        const notes = [];
        for (let i = 0; i < P.KIT_COUNT; i++) { const note = d[P.kitAt(i) + 1]; if (rowOf.has(note)) continue; rowOf.set(note, i); notes.push({ note, label: P.drumName(d[P.kitAt(i)]) }); }
        return [{ key: 'kit', label: 'Kit', kit: { label: P.KITS[unit.kit], notes } }];
      },
    },
    name: () => P.KITS[unit.kit],
    fetch: async (api) => { await readKits(api); return kitOf(unit.kit); },
    sendParam: (_p, _v, d, ctx) => sendKits(d, ctx),
    sendAll: { memory: true, label: 'Send', title: 'Replace the kit in the unit', build: (d, ctx) => sendKits(d, ctx) },
    /** The message holds all kits; one opened without a unit is in it four times. */
    toSyx: (d, ctx) => { const all = unit.kits ? Uint8Array.from(unit.kits) : Uint8Array.from([...d, ...d, ...d, ...d]); all.set(d, SIZE.kit * unit.kit); return M.kits(ch(ctx), all); },
    fromSyx: (msgs) => { const d = first([FN.kits], SIZE.kits)(msgs); return d ? d.slice(SIZE.kit * unit.kit, SIZE.kit * (unit.kit + 1)) : null; },
    receive: (raw, d, ctx) => {
      const m = X.parse(raw);
      if (m?.fn === FN.kits && complete(m)) { unit.kits = Uint8Array.from(m.data.slice(0, SIZE.kits)); return kitOf(unit.kit); }
      // a change on the panel does not say whose kit it is, and goes on in steps: the kits are read again when it rests
      if (m?.fn === FN.kitParam) unit.heard = { kind: 'kit', m };
      if ((m?.fn === FN.kitParam || ((raw[0] & 0xf0) === 0xb0 && (raw[1] === 96 || raw[1] === 97) && unit.heard?.kind === 'kit')) && unit.api) { later('kit', async () => { await readKits(unit.api); unit.api.g.setObjectData?.('kit', kitOf(unit.kit)); }, 900); return null; }
      if (m) refused('kit', m, d, ctx, sendKits);
      return null;
    },
    slots: {
      label: 'Drum kits', banks: [[0, 'Kits']], count: 4, slotLabel: (_b, i) => `${i < 2 ? 'A' : 'B'}${(i & 1) + 1}`, names: () => P.KITS, writable: () => true,
      fetch: async (api, _b, i) => { unit.kit = i; await readKits(api); return kitOf(i); }, store: (_b, i, ctx, d) => sendKits(d, ctx, i),
      stored: async (api, _b, i, d) => { await readKits(api); return same(kitOf(i), d); },
    },
    toCommon: T.kitToCommon, fromCommon: T.kitFromCommon,
  };

  // ---------------------------------------------------------------- songs: the sequencer's memory travels whole
  const memory = {
    name,
    /** Steps the unit holds, or null while its model is not known. */
    limit: () => STEPS[unit.member] ?? (members.length === 1 ? STEPS[members[0]] : null),
    async read(api) { return Q.splitMemory(await ask(api, M.sequenceReq(ch(api.ctx)), FN.sequence, 95000)); },
    /** Sent and read back; once more when a byte was lost on the way. */
    async write(api, m) {
      const steps = Q.stepsUsed(m), most = memory.limit();
      if (most && steps > most) throw new Error(`Too many events: ${steps} steps, and the ${name} holds ${most}. Nothing was sent.`);
      const want = Q.joinMemory(m), bytes = M.sequence(ch(api.ctx), want);
      for (let i = 0; i < 3; i++) {
        const r = await api.g.client.request(bytes, { match: (_m, raw) => REPLY.includes(X.parse(raw)?.fn), timeout: 10000 + bytes.length / 2 });
        const a = X.parse(Uint8Array.from(r.raw ?? r)).fn;
        if (a === FN.error) throw new Error(`The ${name} refused the songs: Protect Seq is ON (GLOBAL, page 4), or they are too long for it.`);
        if (a === FN.ok && same(Q.joinMemory(await memory.read(api)), want)) return;
      }
      throw new Error(`The ${name} did not keep the songs as sent. Try again: what it holds now is damaged.`);
    },
    /** For files: the message that holds the memory, and the memory in messages. */
    toSyx: (m, ctx) => M.sequence(ch(ctx), Q.joinMemory(m)),
    fromSyx: (msgs) => { for (const r of msgs) { const m = X.parse(r); if (m?.fn === FN.sequence && complete(m)) return Q.splitMemory(m.data); if (m?.fn === FN.all && complete(m)) return Q.splitMemory(X.splitAll(m.data).sequence); } return null; },
  };
  const songLabel = (n) => `Song ${n}`;
  const songObj = {
    key: 'song', page: 'Song settings', icon: '≡', label: 'Song', size: SIZE.song, cols: 3, params: P.SONG_PARAMS, init: I.initSong, namesFrom: ['program'], notLive: true, groupInfo: P.FX_GROUPS,
    sections: [P.partSections(P.LAYOUT.song)[0], { key: 'song', label: 'Song' }, ...P.partSections(P.LAYOUT.song).slice(1)], multi: partTable(P.LAYOUT.song, (i, d) => !!(d[16 + i] & 1)),
    target: { label: 'Song', title: 'The song this page shows', options: () => list(Q.SONGS, (n) => [n, songLabel(n)]), value: () => unit.song, set: (v) => { unit.song = Number(v); } },
    note: 'The programs, channels and effects of a song. Changes are not sent as you make them: Store reads all songs, changes this one and sends them back. Its events stay.',
    name: nameAt(37), setName: putName(37), nameField: P.nameField(37),
    fetch: async (api) => (await memory.read(api)).songs[unit.song].settings, receive: (raw) => { follow(X.parse(raw)); return null; },
    fromSyx: (msgs) => memory.fromSyx(msgs)?.songs[unit.song].settings ?? null,
    toSyx: (d, ctx) => { const m = Q.emptyMemory(I.initSong); m.songs[unit.song].settings = Uint8Array.from(d); return memory.toSyx(m, ctx); },
    actions: [{
      label: `Store in the ${name}...`, title: 'These settings into a song; the other songs and all events stay', needs: 'reply', sends: true,
      run: async (api) => {
        const f = await api.form('Store the song settings', [{ key: 'n', label: 'Song', type: 'select', value: String(unit.song), options: list(Q.SONGS, (n) => ({ value: String(n), label: songLabel(n) })) }], 'Store');
        if (!f) return;
        const n = Number(f.n), page = Uint8Array.from(api.data);
        const m = await memory.read(api); // a failed read ends here: nothing is written
        // the events of the song count in its own resolution
        page[Q.BEAT] = (page[Q.BEAT] & 0x7f) | (m.songs[n].settings[Q.BEAT] & 0x80);
        m.songs[n].settings = page;
        await memory.write(api, m);
        unit.song = n;
        api.toast(`Stored in ${songLabel(n)}; its events stay.`, 'good', 5000);
        return true;
      },
    }],
    slots: {
      label: 'Songs', banks: [[0, 'Songs']], count: Q.SONGS, slotLabel: (_b, i) => String(i), name: nameAt(37), writable: () => false,
      scanBank: async (api, _b, onName) => { (await memory.read(api)).songs.forEach((s, i) => onName(i, Q.songName(s.settings))); },
      fetch: async (api, _b, i) => { const m = await memory.read(api); unit.song = i; return m.songs[i].settings; },
    },
    toCommon: T.songToCommon, fromCommon: T.songFromCommon,
  };

  // ---------------------------------------------------------------- global
  const sendGlobal = (d, ctx) => M.global(ch(ctx), d);
  const globalObj = {
    key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: SIZE.global, cols: 3, autoLoad: true, params: P.GLOBAL_PARAMS, sections: P.GLOBAL_SECTIONS, init: I.initGlobal,
    note: 'MIDI channel, clock, MIDI filters and protect are set on the unit only.',
    fetch: async (api) => (await ask(api, M.globalReq(ch(api.ctx)), FN.global)).slice(0, SIZE.global), sendParam: (_p, _v, d, ctx) => sendGlobal(d, ctx), sendAll: { label: 'Send', title: 'Replace the unit\'s global settings', build: sendGlobal },
    toSyx: sendGlobal, fromSyx: first([FN.global], SIZE.global),
    receive: (raw) => { const m = X.parse(raw); return m?.fn === FN.global && complete(m) ? m.data.slice(0, SIZE.global) : null; },
  };

  // ---------------------------------------------------------------- files, dumps
  function libraryItems(msgs) {
    return msgs.flatMap((r, i) => {
      const m = X.parse(r);
      const c = m?.ch ?? 0;
      const item = (key, label, object, data, out, title) => ({ key: `${i}${key}`, label, name: title ?? X.text(data, object === 'song' ? 37 : 0), object, data, msgs: out });
      // the records of a bank have no message of their own: each goes to the edit buffer and is stored from there
      const stored = (kind, what, write) => (d, n) => item(`:${kind[0]}${n}`, `${what} ${P.slotName(n)}`, kind, d, [setMode(c, PATH[kind][0]), WHOLE[kind](c, d), write(c, n % BANK, Math.floor(n / BANK))]);
      const program = stored('program', 'Program', M.programWrite), combi = stored('combi', 'Combination', M.combiWrite);
      const alone = (kind, label) => [item('', `${label} (edit buffer)`, kind, m.data.slice(0, SIZE[kind]), [setMode(c, PATH[kind][0]), r, setMode(c, PATH[kind][1])])];
      const kits = (d, out) => [{ key: `${i}:kits`, label: 'All four drum kits', name: '', msgs: out }, ...P.KITS.map((t, n) => item(`:k${n}`, t, 'kit', d.slice(SIZE.kit * n, SIZE.kit * (n + 1)), [], t))];
      const songs = (d, out) => [{ key: `${i}:q`, label: 'All songs and patterns (replaces them)', name: '', msgs: out }, ...Q.splitMemory(d).songs.map((s, n) => item(`:s${n}`, `Settings of song ${n}`, 'song', s.settings, []))];
      const parts = complete(m) ? {
        [FN.program]: () => alone('program', 'Program'), [FN.combi]: () => alone('combi', 'Combination'), [FN.global]: () => [item('', 'Global settings', 'global', m.data.slice(0, SIZE.global), [r], 'Global settings')],
        [FN.programs]: () => X.slices(m.data, SIZE.program).slice(0, COUNT).map(program), [FN.combis]: () => X.slices(m.data, SIZE.combi).slice(0, COUNT).map(combi),
        [FN.kits]: () => kits(m.data, [r]), [FN.sequence]: () => songs(m.data, [r]),
        [FN.all]: () => {
          const a = X.splitAll(m.data);
          return [item(':g', 'Global settings', 'global', a.global, [M.global(c, a.global)], 'Global settings'), ...kits(a.kits, [M.kits(c, a.kits)]), ...a.programs.map(program), ...a.combis.map(combi), ...songs(a.sequence, [M.sequence(c, a.sequence)])];
        },
      }[m.fn]?.() : null;
      return parts?.length ? parts : [{ key: `${i}`, label: `Message ${i + 1}`, name: '', msgs: [r] }];
    });
  }
  const MODES = { 0: 'combination', 1: 'edit combination', 2: 'program', 3: 'edit program', 4: 'global', 6: 'song', 8: 'disk' };
  const TEXT = {
    [FN.modeReq]: () => 'request mode', [FN.programReq]: () => 'request program', [FN.programsReq]: () => 'request all programs', [FN.combiReq]: () => 'request combination', [FN.combisReq]: () => 'request all combinations',
    [FN.globalReq]: () => 'request global settings', [FN.kitsReq]: () => 'request drum kits', [FN.sequenceReq]: () => 'request songs', [FN.allReq]: () => 'request all data', [FN.mode]: (m) => `mode: ${MODES[m.mode] ?? m.mode}`, [FN.setMode]: (m) => `mode: ${MODES[m.mode] ?? m.mode}`,
    [FN.program]: (m) => `program "${X.text(m.data)}"`, [FN.programs]: () => 'all programs', [FN.combi]: (m) => `combination "${X.text(m.data)}"`, [FN.combis]: () => 'all combinations', [FN.global]: () => 'global settings', [FN.kits]: () => 'drum kits', [FN.sequence]: () => 'songs and patterns', [FN.all]: () => 'all data',
    [FN.programWrite]: (m) => `store program ${'ABCD'[m.bank] ?? '?'}${two(m.n)}`, [FN.combiWrite]: (m) => `store combination ${'ABCD'[m.bank] ?? '?'}${two(m.n)}`,
    [FN.param]: (m) => `change page ${m.no >> 6}, line ${(m.no >> 3) & 7}, place ${m.no & 7} = ${m.value}`, [FN.kitParam]: (m) => `drum kit ${m.kit + 1}, #${two(m.index)}, ${P.KIT_COLUMNS[m.item - 1]?.label ?? 'drum number'} = ${m.value}`,
    [FN.written]: () => 'stored', [FN.writeError]: () => 'not stored', [FN.ok]: () => 'received', [FN.error]: () => 'refused (another mode, or protect)', [FN.format]: () => 'wrong format',
  };
  const isMsg = (raw) => !!X.parse(raw);
  const DUMPS = new Set([FN.program, FN.programs, FN.combi, FN.combis, FN.global, FN.kits, FN.sequence, FN.all]);
  const WRITES = new Set([FN.programWrite, FN.combiWrite]);
  const LONG = new Set([FN.programs, FN.combis, FN.sequence, FN.all]);
  const REQUESTS = new Set([FN.modeReq, FN.programReq, FN.programsReq, FN.combiReq, FN.combisReq, FN.globalReq, FN.kitsReq, FN.sequenceReq, FN.allReq]);

  /** Called for every message that goes out: the time the unit takes for it (its own program, by the clock of our emulator). */
  function gapAfter(b) {
    if ((b[0] & 0xf0) === 0xc0) return 150; // answered after 66-147 ms
    const m = X.parse(b);
    const fn = m?.fn;
    if (fn === undefined) return 0;
    if (fn === FN.setMode) { follow(m); unit.shows = null; return m.mode === MODE.song ? 450 : 170; }
    if (fn === FN.param) { const turn = unit.shows !== m.no >> 6; unit.shows = m.no >> 6; return changeTime(m.no, unit.mode === MODE.combiEdit, turn); }
    if (WRITES.has(fn)) return 110;
    return !DUMPS.has(fn) ? 0 : LONG.has(fn) ? 400 : fn === FN.program || fn === FN.combi ? 240 : 60;
  }
  // a dump with a damaged start is not taken for an answer: the step asks again after its wait
  const step = (entry, bytes, fn, seconds) => ({ entry, label: entry, group: entry, bytes: (ctx) => bytes(ch(ctx)), accept: (raw) => { const m = X.parse(raw); return m?.fn === fn && complete(m); }, expect: 1, retry: 3, timeout: 3000 + 1500 * seconds, seconds });
  const request = (label, make) => ({ label, bytes: (ctx) => make(ch(ctx)) });

  return {
    unitSetup, coverage, gapAfter,
    simulate: () => simulate({ member: members[0], os, pages }),
    sysex: { manufacturer: [0x42], model: X.FAMILY_ID, deviceIdDefault: 0 },
    unitName: name,
    describe: (raw) => { const m = X.parse(raw); return m ? `${name} ${TEXT[m.fn]?.(m) ?? 'message'}` : null; },
    refusal: korgRefusal((raw) => X.parse(raw)?.fn, { [FN.error]: 'another mode, or protect', [FN.writeError]: 'Protect is ON (GLOBAL, page 4)' }),
    recognise: isMsg, isOwn: isMsg, isRequest: (raw) => REQUESTS.has(X.parse(raw)?.fn),
    identity: (raw) => { const m = X.identity(raw)?.member; if (!members.includes(m)) return false; unit.member = m; return true; },
    libraryItems,
    // each record sent from the library waits until the unit has taken it (23, a store 21), or refuses it
    awaitOnSend: (b) => {
      const fn = X.parse(b)?.fn;
      if (!DUMPS.has(fn) && !WRITES.has(fn)) return null;
      const good = WRITES.has(fn) ? FN.written : FN.ok;
      return { timeout: LONG.has(fn) ? 20000 : 8000, answer: (raw) => [good, FN.error, FN.writeError, FN.format].includes(X.parse(raw)?.fn), ok: (raw) => X.parse(raw)?.fn === good };
    },
    objects: [programObj, combiObj, kitObj, songObj, globalObj],
    pages: [{
      key: 'songs', label: 'Songs', icon: '♫',
      view: (root, g) => {
        let v = null;
        import('./korg-01w-songs-view.js').then((m) => { v = m.songsView(root, g, { name, memory, unit }); }).catch((err) => g.error(err, 'Songs page'));
        return { destroy: () => v?.destroy?.() };
      },
    }],
    requests: [
      request('Current program (program modes)', M.programReq), request('Current combination (combination modes)', M.combiReq), request('Global settings', M.globalReq), request('Drum kits', M.kitsReq),
      request('All programs', M.programsReq), request('All combinations', M.combisReq), request('Songs and patterns', M.sequenceReq), request('All data', M.allReq), request('Mode', M.modeReq),
    ],
    fullDump: [step('Global settings', M.globalReq, FN.global, 0.1), step('Drum kits', M.kitsReq, FN.kits, 0.7), step('Programs A and B', M.programsReq, FN.programs, 13), step('Combinations A and B', M.combisReq, FN.combis, 10), step('Songs and patterns', M.sequenceReq, FN.sequence, 10)],
    _unit: unit, _memory: memory,
  };
}
