// Korg M50 family: SysEx messages, what they mean, the unit's mode, reading and the connection. From the unit's own program (receiver
// 085A0600, dispatcher 0859F4F4), run in an emulator against this file (tests/korg-m50-emu.test.js). docs/devices/korg-m50.md.
//
// F0 42 3g 00 01 pp fn ... F7: g the global MIDI channel, pp the product (05 M50). Data: 7 bytes in 8, the high bits first.
//   12 -> 42 mode ...            4E mm: mode change, both ways
//   74 type -> 75 type vv data   the program (0), combination (1) or song (2: its first 0xA44 bytes) being edited
//   72 type bank nn nn -> 73 type bank nn nn vv data      one item of the memory; 73 to the unit: into its memory until power off
//   72 9 0 0 nn -> 73 9 block 0 nn ...                   a song's notes, 24000 bytes a message; 73 0D 0 0 nn: a cue list, taken only
//   76 type bank                 keeps on: that bank of programs or combinations, all drum kits, all arpeggio patterns
//   77 type bank nn nn           stores the program or combination being edited
//   72 0B 00 nn nn -> 73 0B 00 nn nn 00 (a user drum pattern's record), 73 0C block nn nn 00 (its events), 76 0B 00. The OS takes the number
//     from a place that only another request fills, with 8 bits: readDrum asks for a bank that is not there first. 0-255 can be read so
//   41 mm gg gg ii ii v*5        one setting; taken in its own mode only, no answer
//   53 key bank nn ii ii v*5     a setting of a drum kit key (Global mode);  54 0 nn nn step tone ii ii v*5: of an arpeggio pattern
//   24 code                      the answer to 72-77 when there is no data, and to every write

import { pack, unpack } from './korg-microx-midi.js';
import { list, pad, text } from './korg-m50-params.js';
import { layoutOf, bankLabel, bankOf, banksOf, kitAddress, kitBlocks, kitNumber } from './korg-m50-layout.js';
import { ordered } from './korg-m50-words.js';

export { pack, unpack };
export const FN = { modeRequest: 0x12, mode: 0x42, setMode: 0x4e, param: 0x41, kitParam: 0x53, patternParam: 0x54, request: 0x72, data: 0x73, editRequest: 0x74, edit: 0x75, keep: 0x76, store: 0x77, answer: 0x24 };
export const MODE = { combi: 0, combiEdit: 1, program: 2, programEdit: 3, song: 4, media: 5, global: 6 };
/** What the unit answers with 24. */
export const REFUSED = { 0: 'done', 1: 'not possible now', 2: 'Memory Protect is on', 3: 'there is no such memory', 4: 'the unit is in another mode', 5: 'its memory is full', 0x40: 'the message was not understood' };
/** Data with a version byte (T.version). */
const VERSIONED = ['song', 'control', 'global', 'cue'];

const seven = (n) => [(n >> 7) & 127, n & 127];
/** The five bytes of a value. */
export const value5 = (v) => [(v >>> 28) & 15, (v >>> 21) & 127, (v >>> 14) & 127, (v >>> 7) & 127, v & 127];
const from5 = (b, at) => ((b[at] << 28) | (b[at + 1] << 21) | (b[at + 2] << 14) | (b[at + 3] << 7) | b[at + 4]) | 0;

/** The mode and group of a change message for group g of the tables. */
const objectGroup = (T, G) => ({ program: (g) => (g < G.programEdit ? [MODE.program, g - G.program] : [MODE.programEdit, g - G.programEdit]), combi: (g) => [MODE.combi, g], song: (g) => [MODE.song, g - G.song], global: (g) => [MODE.global, g - T.globalGroup] });

/** The messages of a model T. */
export function m50Messages(T) {
  const L = layoutOf(T), TYPE = L.types, KIND = Object.fromEntries(Object.entries(TYPE).map(([k, v]) => [v, k])), BANKS_OF = L.bankTypes, MODES = L.modes;
  const HEAD = T.head ?? [0, 1, T.product]; // the bytes after the channel
  /** Which type byte a kind's data have, and the bytes that go: T.packed(kind, bytes) -> [type, bytes] where the model has kinds of a kind (M3: RADIAS programs). */
  const packed = (kind, d) => T.packed?.(kind, d) ?? [TYPE[kind], d];
  /** An item as the pages have it. */
  const whole = (kind, d) => (d.length < (T.size[kind] ?? 0) && T.shortest?.[kind] <= d.length ? (() => { const x = new Uint8Array(T.size[kind]); x.set(d); return x; })() : d);
  const OBJECT_GROUP = objectGroup(T, L.groups), version = (kind) => (VERSIONED.includes(kind) ? T.version : 0);
  const ch = (ctx) => (ctx?.deviceId ?? 0) & 15;
  const frame = (ctx, ...b) => { const out = [0xf0, 0x42, 0x30 | ch(ctx), ...HEAD]; for (const x of b) if (typeof x === 'number') out.push(x); else for (const y of x) out.push(y); out.push(0xf7); return out; };
  const place = (kind, bank, n) => (kind === 'kit' ? [kitAddress(T, n)[0], 0, kitAddress(T, n)[1]] : kind === 'global' ? [0, 0, 0] : [codeOf(kind, bank), ...seven(n)]);
  /** A bank's code in a message <-> its number on the pages. */
  const codeOf = (kind, bank) => (kind === 'program' || kind === 'combi' ? bankOf(T, kind, bank)?.code ?? bank : bank);
  const idOf = (kind, code) => (kind === 'program' || kind === 'combi' ? banksOf(T, kind).find((b) => b.code === code)?.id ?? (T.banks ? -1 - code : code) : code);
  const M = {
    ch, frame,
    modeRequest: (ctx) => frame(ctx, FN.modeRequest),
    setMode: (ctx, m) => frame(ctx, FN.setMode, m),
    editRequest: (ctx, kind) => frame(ctx, FN.editRequest, TYPE[kind]),
    edit: (ctx, kind, d) => { const [type, x] = packed(kind, d); return frame(ctx, FN.edit, type, version(kind), pack(ordered(T, kind, x))); },
    request: (ctx, kind, bank, n) => frame(ctx, FN.request, TYPE[kind], place(kind, bank, n)),
    data: (ctx, kind, bank, n, d) => { if ((kind === 'drum' || kind === 'drumEvents') && !(n >= 0 && n < 1000)) throw new RangeError(`No drum pattern ${n}.`); const [type, x] = packed(kind, d); return frame(ctx, FN.data, type, place(kind, bank, n), version(kind), pack(ordered(T, kind, x))); },
    /** After M.data: what is in the unit's memory now stays after power off. */
    keep: (ctx, kind, bank, n) => frame(ctx, FN.keep, TYPE[kind], kind === 'kit' ? kitAddress(T, n)[0] : kind === 'pattern' ? 0 : codeOf(kind, bank)),
    param: (ctx, object, g, i, v) => { const [mm, gg] = OBJECT_GROUP[object](g); return frame(ctx, FN.param, mm, seven(gg), seven(i), value5(v)); },
    kitParam: (ctx, kit, key, i, v) => frame(ctx, FN.kitParam, key, kitAddress(T, kit), seven(i), value5(v)),
    patternParam: (ctx, n, step, tone, i, v) => frame(ctx, FN.patternParam, 0, seven(n), step, tone, seven(i), value5(v)),
    parse, codeOf, idOf, norm,
  };
  /** A message with the M50's three bytes after the channel: the M3 has one there. */
  function norm(raw) { if (HEAD.length === 3 || !raw || raw[0] !== 0xf0 || raw[1] !== 0x42 || (raw[2] & 0xf0) !== 0x30) return raw; const x = new Uint8Array(raw.length + 2); x.set([0xf0, 0x42, raw[2], raw[3] === HEAD[0] ? 0 : 0x7f, 1, raw[3]]); x.set(raw.slice(4), 6); return x; }
  /** A message of this model -> { fn, ch, ... }, else null. kind, bank, n, data for 72-77. */
  function parse(message) {
    const raw = norm(message);
    if (!raw || raw.length < 8 || raw[0] !== 0xf0 || raw[1] !== 0x42 || (raw[2] & 0xf0) !== 0x30 || raw[3] !== 0 || raw[4] !== 1 || raw[5] !== T.product || raw[raw.length - 1] !== 0xf7) return null;
    const fn = raw[6], m = { fn, ch: raw[2] & 15 }, body = raw.length - 1;
    if (fn === FN.answer) return { ...m, code: raw[7] };
    if (fn === FN.setMode) return { ...m, mode: raw[7] };
    if (fn === FN.mode) return raw.length < 13 ? null : { ...m, mode: raw[7], receive: raw[9] & 3, external: !!(raw[9] & 8), protect: raw[10] };
    if (fn === FN.param) return raw.length < 17 ? null : { ...m, mode: raw[7], group: (raw[8] << 7) | raw[9], index: (raw[10] << 7) | raw[11], value: from5(raw, 12) };
    if (fn === FN.kitParam) return raw.length < 18 ? null : { ...m, key: raw[7], kit: kitNumber(T, raw[8], raw[9]), index: (raw[10] << 7) | raw[11], value: from5(raw, 12) };
    if (fn === FN.patternParam) return raw.length < 20 ? null : { ...m, n: (raw[8] << 7) | raw[9], step: raw[10], tone: raw[11], index: (raw[12] << 7) | raw[13], value: from5(raw, 14) };
    if (fn < FN.request || fn > FN.store) return m;
    const type = raw[7];
    m.kind = KIND[type] ?? BANKS_OF[type] ?? T.moreTypes?.[type] ?? null; m.type = type; m.all = type in BANKS_OF;
    if (fn === FN.edit) return { ...m, data: whole(m.kind, ordered(T, m.kind, unpack(raw.slice(9, body)))) };
    if (fn === FN.editRequest) return m;
    m.bank = idOf(m.kind, raw[8]); m.code = raw[8];
    if (fn === FN.keep) return m;
    m.n = m.all ? 0 : m.kind === 'kit' ? kitNumber(T, raw[8], raw[10]) : (raw[9] << 7) | raw[10];
    if ((m.kind === 'kit' && !m.all) || m.kind === 'global') m.bank = 0;
    if (fn === FN.data) { if (raw.length < 13) return null; m.data = whole(m.all ? null : m.kind, ordered(T, m.kind, unpack(raw.slice(12, body)))); }
    return m;
  }
  /** Whether a write goes to a memory that is not there. */
  function outside(m, raw) {
    if (m.fn !== FN.data && m.fn !== FN.store) return false;
    const n = (raw[9] << 7) | raw[10];
    if (m.kind === 'program' || m.kind === 'combi') return !bankOf(T, m.kind, m.bank) || n > 127;
    if (m.kind === 'kit') { const b = kitBlocks(T).find((x) => x.code === raw[8]); return !b || n >= b.count; }
    return ['song', 'control', 'events'].includes(m.kind) && n > 127;
  }
  /** Why a message must never go to the unit, or null (docs/devices/korg-m50.md): the loader's and test functions; a user drum pattern
   *  with a number above 999, at which the OS erases all of them; a place that the unit has not: the OS does not check the numbers of programs,
   *  combinations, songs and kits and writes over other data (korg-m50-emu.js). */
  M.never = (raw) => {
    if (!raw || raw[0] !== 0xf0 || raw[1] !== 0x42) return null;
    if (raw[2] === 0x22) return `a factory test message for the ${T.name}`;
    const m = parse(raw);
    if (!m) return null;
    if (m.fn < 0x0a || m.fn === 0x3c || m.fn === 0x6f || m.fn === 0x7f || (m.fn === FN.keep && m.type === 0x18)) return `a system message for the ${T.name}`;
    return m.fn === FN.data && (m.kind === 'drum' || m.kind === 'drumEvents') && m.n > 999 ? 'a message that erases all user drum patterns' : outside(m, norm(raw)) ? `a write to a place that the ${T.name} has not` : T.never?.(m) ?? null;
  };
  /** A whole bank in one message, as the unit sends it. */
  M.bankData = (ctx, type, code, d) => frame(ctx, FN.data, type, code, 0, 0, 0, pack(ordered(T, BANKS_OF[type], d)));
  /** The items in a 73: one, or those of a bank. */
  M.items = (m) => {
    if (m?.fn !== FN.data || !m.kind) return [];
    const size = m.kind === 'song' ? T.size.combi : m.kind === 'control' ? T.size.song - T.size.combi : T.size[m.kind];
    if (['events', 'cue', 'drum', 'drumEvents'].includes(m.kind)) return [];
    if (!m.all) return m.data.length >= size ? [{ kind: m.kind, bank: m.bank, n: m.n, data: m.data.slice(0, size) }] : [];
    const first = m.kind === 'kit' ? kitNumber(T, m.code, 0) : 0;
    return list(Math.floor(m.data.length / size), (i) => ({ kind: m.kind, bank: m.kind === 'program' || m.kind === 'combi' ? m.bank : 0, n: first + i, data: m.data.slice(i * size, (i + 1) * size) }));
  };

  const WORD = { ...T.words,  program: 'program', combi: 'combination', song: 'song', control: 'song details', events: 'notes of song', cue: 'cue list', drum: 'drum pattern', drumEvents: 'notes of drum pattern', global: 'global settings', kit: 'drum kit', pattern: 'arpeggio pattern' };
  M.slot = (kind, bank, n) => (kind === 'program' || kind === 'combi' ? `${bankLabel(T, kind, bank)}${pad(n)}` : kind === 'pattern' ? `U${pad(n, 4)}` : kind === 'drum' || kind === 'drumEvents' ? `U${pad(n)}` : kind === 'kit' ? pad(n, 2) : kind === 'global' ? '' : pad(n));
  M.word = (kind) => WORD[kind];
  M.describe = (raw) => {
    const m = parse(raw);
    if (!m) return null;
    const what = m.kind ? (m.all ? `${WORD[m.kind]}s${m.kind === 'program' || m.kind === 'combi' ? `, bank ${bankLabel(T, m.kind, m.bank)}` : ''}` : `${WORD[m.kind]} ${m.n === undefined ? '' : M.slot(m.kind, m.bank, m.n)}`.trim()) : 'data';
    const named = m.data && !m.all && m.kind !== 'global' && m.kind !== 'control' && m.kind !== 'events' && m.kind !== 'drumEvents' ? ` "${text(m.data)}"` : '';
    const say = {
      [FN.modeRequest]: () => 'request mode', [FN.mode]: () => `mode: ${MODES[m.mode] ?? m.mode}`, [FN.setMode]: () => `mode: ${MODES[m.mode] ?? m.mode}`, [FN.answer]: () => (m.code ? `refused: ${REFUSED[m.code] ?? `error ${m.code}`}` : 'done'),
      [FN.param]: () => `setting ${m.mode}.${m.group}.${m.index} = ${m.value}`, [FN.kitParam]: () => `drum kit ${pad(m.kit ?? 0, 2)}, key ${m.key}, setting ${m.index} = ${m.value}`, [FN.patternParam]: () => `arpeggio pattern U${pad(m.n, 4)}, setting ${m.index} = ${m.value}`,
      [FN.request]: () => `request ${what}`, [FN.data]: () => `${what}${named}`, [FN.editRequest]: () => `request the ${WORD[m.kind] ?? 'data'} being edited`, [FN.edit]: () => `${WORD[m.kind] ?? 'data'} being edited${named}`, [FN.keep]: () => `keep ${WORD[m.kind] ?? 'data'}s`, [FN.store]: () => `store in ${what}`,
    }[m.fn];
    return `${T.name} ${say ? say() : `message ${m.fn.toString(16).toUpperCase()}`}`;
  };

  /** Bank select and program change on the global channel. Banks A-E and A-D: 00.00-04, with Bank Map GM(2) 63.00-04. */
  M.select = (ctx, bank, n, gmMap = false, kind = 'program') => { const c = ch(ctx); return [[0xb0 | c, 0, gmMap ? 63 : 0], [0xb0 | c, 32, bankOf(T, kind, bank)?.lsb ?? bank], [0xc0 | c, n & 127]]; };
  M.identityRequest = () => [0xf0, 0x7e, 0x7f, 6, 1, 0xf7];
  /** F0 7E 0g 06 02 42 pp 01 05 00 version F7 */
  M.identity = (raw) => (raw?.length >= 15 && raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 0x42 && raw[6] === T.product && raw[7] === (T.head ? 0 : 1) ? { channel: raw[2] & 15, version: Array.from(raw.slice(10, 14)) } : null);
  return M;
}

/** Bytes a message of n data bytes has. */
export const packedSize = (n) => 13 + n + Math.ceil(n / 7);
const nowMs = () => globalThis.performance?.now?.() ?? Date.now();

/** The unit's mode as far as known, and asking it one thing at a time. */
export function m50Talk(T, M) {
  const unit = { mode: null, protect: null, last: null, api: null };
  const note = (m) => { if (!m) return; if (m.fn === FN.mode) { unit.mode = m.mode; unit.protect = m.protect; } else if (m.fn === FN.setMode) unit.mode = m.mode; };
  let busy = Promise.resolve();
  const serial = (f) => (...a) => { const run = busy.then(() => f(...a)); busy = run.catch(() => {}); return run; };
  const pace = (api) => { const s = api?.g?.client?.s || {}, bps = s.replyBps || s.bytesPerSecond || 2900; return api?.ctx?.link?.key === 'din' ? Math.min(bps, 3000) : bps; };
  const timeout = (api, bytes) => (api?.g?.client?.s?.timeout ?? 2500) + 1500 + (bytes / pace(api)) * 1300;
  /** Send `bytes` and wait for the message ok() takes, or a refusal. size: data bytes in the answer. */
  async function ask(api, bytes, ok, size = 0) {
    unit.api = api;
    const r = await api.g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => { const m = M.parse(raw); return !!m && (ok(m) || (m.fn === FN.answer && m.code !== 0)); }, timeout: timeout(api, packedSize(size) + bytes.length) });
    const m = M.parse(Uint8Array.from(r.raw ?? r));
    T.learn?.(m);
    if (m.fn === FN.answer && m.code) throw Object.assign(new Error(`The ${T.name} did not answer the request: ${T.refused?.[m.code] ?? REFUSED[m.code] ?? `error ${m.code}`}.`), { code: m.code });
    return m;
  }
  const readEdit = serial(async (api, kind) => { const size = kind === 'song' ? T.size.combi : T.size[kind]; return (await ask(api, M.editRequest(api.ctx, kind), (m) => m.fn === FN.edit && m.kind === kind && m.data.length >= size, size)).data.slice(0, size); });
  const readItem = serial(async (api, kind, bank, n) => {
    const size = kind === 'song' ? T.size.combi : kind === 'control' ? T.size.song - T.size.combi : T.size[kind];
    const m = await ask(api, M.request(api.ctx, kind, bank, n), (x) => x.fn === FN.data && !x.all && x.kind === kind && (kind === 'global' || (x.n === n && x.bank === bank)) && x.data.length >= size, size);
    return m.data.slice(0, size);
  });
  /** The notes of song n: the unit sends them in messages of `block` bytes, the last one shorter. */
  const readBlocks = serial(async (api, n, block) => {
    unit.api = api;
    const got = [], wait = timeout(api, packedSize(block));
    const mine = (raw) => { const m = M.parse(raw); return m?.fn === FN.data && m.kind === 'events' && m.n === n ? m : null; };
    let refused = null;
    await api.g.client.request(Uint8Array.from(M.request(api.ctx, 'events', 0, n)), { timeout: wait, quiet: wait, resolveOnQuiet: true, collect: (_m, raw) => { const m = mine(raw); if (m) got[m.bank] = m.data; return !!m; },
      complete: () => got.length > 0 && got.at(-1).length < block, match: (_m, raw) => { const m = M.parse(raw); if (m?.fn === FN.answer && m.code) refused = m.code; return !!refused; } });
    if (refused) throw Object.assign(new Error(`The ${T.name} did not send the notes: ${REFUSED[refused] ?? `error ${refused}`}.`), { code: refused });
    return Array.from(got, (b) => b ?? new Uint8Array(0));
  });
  /** User drum pattern n (0-255; the M3 all): { data: its record, then its events }. */
  const readDrum = serial(async (api, n) => {
    unit.api = api;
    if (!T.drumByNumber && n > 255) throw new Error(`The ${T.name} sends the drum patterns U256 to U999 only from its own menu.`);
    const got = [], wait = timeout(api, packedSize(24000)); let head = null, over = false;
    // the M3 takes the number from the request and ends with the last event; no message closes the answer
    const size = () => (head?.data.length >= 32 ? (head.data[28] << 24) | (head.data[29] << 16) | (head.data[30] << 8) | head.data[31] : -1), whole = () => size() === got.reduce((x, p) => x + p.length, 0);
    if (!T.drumByNumber) await api.g.client.request(Uint8Array.from(M.request(api.ctx, 'program', 0x7f, n)), { match: (_m, raw) => M.parse(raw)?.fn === FN.answer, timeout: timeout(api, 0) });
    await api.g.client.request(Uint8Array.from(M.request(api.ctx, 'drum', 0, T.drumByNumber ? n : 0)), { timeout: wait, quiet: wait, complete: () => over, match: () => false, collect: (_m, raw) => {
      const m = M.parse(raw); if (m?.fn === FN.keep && m.kind === 'drum') { over = true; return true; }
      if (m?.fn !== FN.data) return false; if (m.kind === 'drum') { head = m; if (T.drumByNumber) over = whole(); return true; } if (m.kind === 'drumEvents') { got[m.bank] = m.data; if (T.drumByNumber) over = whole(); return true; } return false; } });
    if (!head || head.n !== n || head.data.length < 32) throw new Error(`Drum pattern U${pad(n)} did not arrive. Try again.`);
    const parts = [head.data.slice(0, 32), ...got], data = new Uint8Array(parts.reduce((s, p) => s + (p?.length ?? 0), 0)); let at = 0;
    for (const p of parts) if (p) { data.set(p, at); at += p.length; }
    if (((data[28] << 24) | (data[29] << 16) | (data[30] << 8) | data[31]) !== data.length - 32) throw new Error(`Drum pattern U${pad(n)} did not arrive whole. Try again.`);
    return data;
  });
  const readMode = serial(async (api) => { note(await ask(api, M.modeRequest(api.ctx), (m) => m.fn === FN.mode)); return unit.mode; });
  return { unit, note, ask, serial, readEdit, readItem, readBlocks, readDrum, readMode, now: nowMs };
}
