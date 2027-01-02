// Korg KRONOS: its messages, from Korg's MIDI implementation (KRONOS_MIDI_SysEx, version 1.27). docs/devices/korg-kronos.md.
//   F0 42 3g 68 fn ... F7: g the global MIDI channel. Data: 7 bytes in 8, the high bits first.
//   72 obj bank nn nn -> 73 obj bank nn nn vv data     one item of the memory; 73 to the unit: into its memory until power off
//   77 obj bank -> 73 for every item of the bank       76 obj bank: keeps the bank
//   74 obj -> 75 obj vv data                           what is being edited; 75 to the unit replaces it
//   43 TYP SOC SUB PID IDX v v v                       one setting (6D: of KARMA, 6E: of the drum track's trigger); 44: a sample bank's id
//   24 code                                            the answer: 0 done, else why not
//   30 kind bank -> 31 ...                             names of sample banks, multisamples, drum samples
//   60 -> 61 bits                                      which program banks hold EXi programs
import { pack, unpack } from './korg-microx-midi.js';
import { SIZE, BANKS, bankOf, bankByCode, slotLabel, learned, text, pad, list } from './korg-kronos-params.js';

export { pack, unpack };
export const FN = { modeRequest: 0x12, mode: 0x42, setMode: 0x4e, param: 0x43, binary: 0x44, karma: 0x6d, drum: 0x6e, request: 0x72, data: 0x73, editRequest: 0x74, edit: 0x75, keep: 0x76, bank: 0x77, answer: 0x24, sampleRequest: 0x30, samples: 0x31, typesRequest: 0x60, types: 0x61 };
export const MODE = { combi: 0, program: 2, song: 4, sampling: 6, global: 7, disk: 8, setlist: 9 };
const MODES = { 0: 'Combination', 2: 'Program', 4: 'Sequencer', 6: 'Sampling', 7: 'Global', 8: 'Disk', 9: 'Set List' };
export const REFUSED = { 0: 'done', 1: 'it is in another mode', 2: 'it does not know this setting', 3: 'the message was not understood', 4: 'there is no such memory', 5: 'its resources are used up', 6: 'the value is out of range', 7: 'an internal error', 64: 'the program bank holds the other kind of program (HD-1 or EXi)', 65: 'Memory Protect is on', 66: 'its memory is full' };
/** Objects: number, version, bytes, items in a bank. */
export const OBJECT = {
  program: { obj: 0, version: 5, count: 128 }, combi: { obj: 1, version: 3, size: SIZE.combi, count: 128 }, global: { obj: 3, version: 1, size: SIZE.global, count: 1 }, kit: { obj: 4, version: 3, size: 38424 }, wave: { obj: 5, version: 1, size: 2216 },
  ge: { obj: 0x0c, version: 0, size: 1952 }, setlist: { obj: 0x0d, version: 0, size: 69416, count: 128 }, combiName: { obj: 0x12, version: 0, size: 24, count: 128 }, programName: { obj: 0x13, version: 0, size: 24, count: 128 }, waveName: { obj: 0x15, version: 0, size: 24 }, kitName: { obj: 0x16, version: 0, size: 24 }, setlistName: { obj: 0x17, version: 0, size: 24, count: 128 },
};
const KIND = new Map(Object.entries(OBJECT).map(([k, v]) => [v.obj, k]));
export const NAMES_OF = { program: 'programName', combi: 'combiName', wave: 'waveName', kit: 'kitName', setlist: 'setlistName' };
export const plainKind = (k) => k.replace(/Name$/, '');
/** Banks of the drum kits and wave sequences: code in a message, items, first number on the pages, name. */
const USER = [...'ABCDEFG'];
export const BLOCKS_OF = {
  kit: [{ code: 0, count: 40, from: 0, label: 'I' }, ...USER.map((x, i) => ({ code: 0x40 + i, count: 16, from: 40 + 16 * i, label: `U-${x}` })), { code: 0x10, count: 9, from: 152, label: 'GM', rom: true }, ...USER.map((x, i) => ({ code: 0x47 + i, count: 16, from: 161 + 16 * i, label: `U-${x}${x}` }))],
  wave: [{ code: 0, count: 150, from: 0, label: 'I' }, ...USER.map((x, i) => ({ code: 0x40 + i, count: 32, from: 150 + 32 * i, label: `U-${x}` })), ...USER.map((x, i) => ({ code: 0x47 + i, count: 32, from: 374 + 32 * i, label: `U-${x}${x}` }))],
};
const seven = (n) => [(n >> 7) & 127, n & 127];
export const packedSize = (n) => 12 + n + Math.ceil(n / 7);
const ch = (ctx) => (ctx?.deviceId ?? 0) & 15;
const frame = (ctx, ...b) => { const out = [0xf0, 0x42, 0x30 | ch(ctx), 0x68]; for (const x of b) if (typeof x === 'number') out.push(x); else for (const y of x) out.push(y); out.push(0xf7); return out; };
/** Where item n of bank b stands: [code of the bank, number]. */
export function place(kind, b, n) {
  const k = plainKind(kind);
  if (k === 'program' || k === 'combi') return [bankOf(k, b)?.code ?? 0x7f, n];
  if (BLOCKS_OF[k]) { const x = BLOCKS_OF[k].find((y) => n >= y.from && n < y.from + y.count); return x ? [x.code, n - x.from] : [0x7f, 0]; }
  return [0, n];
}
/** The other way: { bank, n } as the pages count. */
function placed(kind, code, n) {
  const k = plainKind(kind);
  if (k === 'program' || k === 'combi') return { bank: bankByCode(k, code)?.id ?? -1, n };
  if (BLOCKS_OF[k]) { const x = BLOCKS_OF[k].find((y) => y.code === code); return x ? { bank: 0, n: x.from + n } : { bank: -1, n }; }
  return { bank: 0, n };
}
const from21 = (h, m, l) => ((((h << 14) | (m << 7) | l) << 11) >> 11);
const WORD = { program: 'program', combi: 'combination', global: 'global settings', kit: 'drum kit', wave: 'wave sequence', ge: 'GE info', setlist: 'set list', programName: 'program name', combiName: 'combination name', waveName: 'wave sequence name', kitName: 'drum kit name', setlistName: 'set list name' };
export const itemLabel = (kind, b, n) => { const k = plainKind(kind); return k === 'program' || k === 'combi' ? slotLabel(k, b, n) : BLOCKS_OF[k] ? (() => { const x = BLOCKS_OF[k].find((y) => n >= y.from && n < y.from + y.count); return x ? `${x.label}${pad(n - x.from, k === 'kit' ? 2 : 3)}` : pad(n); })() : k === 'global' ? '' : pad(n); };

export const M = {
  frame, word: (k) => WORD[k] ?? 'data',
  modeRequest: (ctx) => frame(ctx, FN.modeRequest), setMode: (ctx, m) => frame(ctx, FN.setMode, m), typesRequest: (ctx) => frame(ctx, FN.typesRequest),
  editRequest: (ctx, kind) => frame(ctx, FN.editRequest, OBJECT[kind].obj), edit: (ctx, kind, d) => frame(ctx, FN.edit, OBJECT[kind].obj, OBJECT[kind].version, pack(d)),
  request: (ctx, kind, b, n) => { const [c, i] = place(kind, b, n); return frame(ctx, FN.request, OBJECT[kind].obj, c, seven(i)); },
  data: (ctx, kind, b, n, d) => { const [c, i] = place(kind, b, n); return frame(ctx, FN.data, OBJECT[kind].obj, c, seven(i), OBJECT[kind].version, pack(d)); },
  /** After data: the bank as it is in the unit now stays after power off. */
  keep: (ctx, kind, b, n) => frame(ctx, FN.keep, OBJECT[kind].obj, place(kind, b, n)[0]),
  bankRequest: (ctx, kind, code) => frame(ctx, FN.bank, OBJECT[kind].obj, code),
  param: (ctx, fn, ids, v) => frame(ctx, fn, ids.map((x) => x & 127), (v >> 14) & 127, (v >> 7) & 127, v & 127),
  binary: (ctx, ids, bytes) => frame(ctx, FN.binary, ids.map((x) => x & 127), 2, pack(bytes)),
  sampleRequest: (ctx, kind, bank = new Array(16).fill(0)) => frame(ctx, FN.sampleRequest, kind, pack(bank)),
  select: (ctx, kind, b, n, gm = false) => { const x = bankOf(kind, b), c = ch(ctx); return [[0xb0 | c, 0, x.msb ?? (gm ? 63 : 0)], [0xb0 | c, 32, x.lsb], [0xc0 | c, n & 127]]; },
  /** F0 7E 0g 06 02 42 68 00 mm 00 version F7 */
  identity: (raw) => (raw?.length >= 15 && raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 0x42 && raw[6] === 0x68 && raw[7] === 0 ? { channel: raw[2] & 15, member: raw[8], version: Array.from(raw.slice(10, 13)) } : null),
  /** A message of the unit -> { fn, ch, ... }, else null. */
  parse(raw) {
    if (!raw || raw.length < 6 || raw[0] !== 0xf0 || raw[1] !== 0x42 || (raw[2] & 0xf0) !== 0x30 || raw[3] !== 0x68 || raw[raw.length - 1] !== 0xf7) return null;
    const fn = raw[4], m = { fn, ch: raw[2] & 15 }, end = raw.length - 1;
    if (fn === FN.answer) return { ...m, code: raw[5] };
    if (fn === FN.setMode) return { ...m, mode: raw[5] };
    if (fn === FN.mode) return raw.length < 10 ? null : { ...m, mode: raw[5], protect: raw[end - 2], protect2: raw[end - 1] };
    if (fn === FN.param || fn === FN.karma || fn === FN.drum) return raw.length < 14 ? null : { ...m, ids: Array.from(raw.slice(5, 10)), value: from21(raw[10], raw[11], raw[12]) };
    if (fn === FN.binary) return raw.length < 13 ? null : { ...m, ids: Array.from(raw.slice(5, 10)), bytes: unpack(raw.slice(11, end)) };
    if (fn === FN.types) return { ...m, count: raw[5], bits: Array.from(raw.slice(6, end)) };
    if (fn === FN.samples) return raw.length < 30 ? null : { ...m, kind: null, info: raw[5], bank: unpack(raw.slice(6, 25)), data: unpack(raw.slice(29, end)) };
    if (fn < FN.request || fn > FN.bank) return m;
    m.type = raw[5]; m.kind = KIND.get(raw[5]) ?? null;
    if (fn === FN.edit) return { ...m, version: raw[6], data: unpack(raw.slice(7, end)) };
    if (fn === FN.editRequest) return m;
    m.code = raw[6];
    if (fn === FN.keep || fn === FN.bank) return m.kind ? { ...m, bank: placed(m.kind, raw[6], 0).bank } : m;
    const n = (raw[7] << 7) | raw[8];
    Object.assign(m, m.kind ? placed(m.kind, raw[6], n) : { bank: raw[6], n });
    return fn === FN.data ? { ...m, version: raw[9], data: unpack(raw.slice(10, end)) } : m;
  },
  describe(raw) {
    const m = M.parse(raw); if (!m) return null;
    const what = m.kind ? `${WORD[m.kind]}${m.n === undefined ? '' : ` ${itemLabel(m.kind, m.bank, m.n)}`}`.trim() : 'data', named = m.data && m.kind && m.kind !== 'global' && m.kind !== 'ge' ? ` "${text(m.data)}"` : '';
    const say = {
      [FN.modeRequest]: () => 'request mode', [FN.mode]: () => `mode: ${MODES[m.mode] ?? m.mode}`, [FN.setMode]: () => `mode: ${MODES[m.mode] ?? m.mode}`, [FN.answer]: () => (m.code ? `refused: ${REFUSED[m.code] ?? `error ${m.code}`}` : 'done'), [FN.param]: () => `setting ${m.ids.join('.')} = ${m.value}`, [FN.karma]: () => `KARMA setting ${m.ids.join('.')} = ${m.value}`,
      [FN.drum]: () => `drum track setting ${m.ids.join('.')} = ${m.value}`, [FN.binary]: () => `sample bank of setting ${m.ids.join('.')}`, [FN.request]: () => `request ${what}`, [FN.data]: () => `${what}${named}`, [FN.editRequest]: () => `request the ${WORD[m.kind] ?? 'data'} being edited`, [FN.edit]: () => `${WORD[m.kind] ?? 'data'} being edited${named}`,
      [FN.keep]: () => `keep the ${WORD[m.kind] ?? 'data'} bank`, [FN.bank]: () => `request a ${WORD[m.kind] ?? 'data'} bank`, [FN.sampleRequest]: () => 'request sample names', [FN.samples]: () => 'sample names', [FN.typesRequest]: () => 'request the bank types', [FN.types]: () => 'bank types',
    }[m.fn];
    return `KRONOS ${say ? say() : `message ${m.fn.toString(16).toUpperCase()}`}`;
  },
  /** Why a message must never go to the unit, or null: 7C erases a program bank; a place that the unit has not, or that is read-only. */
  never(raw) {
    const m = M.parse(raw); if (!m) return null;
    if (m.fn === 0x7c) return 'a message that erases a whole program bank';
    if (m.fn === FN.data || m.fn === FN.keep) {
      if (!m.kind || m.kind === 'ge') return 'a kind of data that this editor does not write';
      if (m.bank < 0) return 'a write to a place that the KRONOS has not';
      const k = plainKind(m.kind);
      if ((k === 'program' || k === 'combi') && bankOf(k, m.bank)?.rom) return 'a write to a read-only bank';
      if (BLOCKS_OF[k]?.find((x) => x.code === m.code)?.rom) return 'a write to a read-only bank';
      if (m.fn === FN.data && (((k === 'program' || k === 'combi') && m.n > 127) || (BLOCKS_OF[k] && itemLabel(k, 0, m.n) === pad(m.n)) || (k === 'setlist' && m.n > 127) || (k === 'global' && m.n > 0))) return 'a write to a place that the KRONOS has not';
    }
    if ((m.fn === FN.data || m.fn === FN.edit) && m.kind && !rightSize(m.kind, m.data.length)) return 'data of another length than the KRONOS has';
    return null;
  },
};
export const rightSize = (kind, n) => (kind === 'program' ? n === SIZE.program || n === SIZE.exi : n === OBJECT[kind]?.size);

/** The unit's state as far as known, and asking it one thing at a time. */
export function talkTo() {
  const unit = { mode: null, protect: null, protect2: null, api: null };
  const note = (m) => {
    if (!m) return;
    if ((m.fn === FN.data || m.fn === FN.edit) && m.kind && rightSize(m.kind, m.data.length)) OBJECT[m.kind].version = m.version; // as this unit's system has it
    if (m.fn === FN.mode) Object.assign(unit, { mode: m.mode, protect: m.protect, protect2: m.protect2 }); else if (m.fn === FN.setMode) unit.mode = m.mode;
    if (m.fn === FN.types) { // bit 0: the program being edited; then I-A to I-F, U-A to U-G, U-AA to U-GG, seven in a byte
      const bit = (i) => ((m.bits[Math.floor(i / 7)] ?? 0) >> (i % 7)) & 1;
      BANKS.program.filter((b) => !b.rom).forEach((b, i) => { if (i + 1 < m.count) learned.types.set(b.id, bit(i + 1)); }); learned.stamp++;
    }
  };
  let busy = Promise.resolve();
  const serial = (f) => (...a) => { const run = busy.then(() => f(...a)); busy = run.catch(() => {}); return run; };
  const pace = (api) => { const s = api?.g?.client?.s || {}, bps = s.replyBps || s.bytesPerSecond || 2900; return api?.ctx?.link?.key === 'din' ? Math.min(bps, 3000) : bps; };
  const timeout = (api, bytes) => (api?.g?.client?.s?.timeout ?? 2500) + 2000 + (bytes / pace(api)) * 1300;
  const refusal = (code) => Object.assign(new Error(`The KRONOS did not answer the request: ${REFUSED[code] ?? `error ${code}`}.`), { code });
  async function ask(api, bytes, ok, size = 0) {
    unit.api = api;
    const r = await api.g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => { const m = M.parse(raw); return !!m && (ok(m) || (m.fn === FN.answer && m.code !== 0)); }, timeout: timeout(api, packedSize(size) + bytes.length) });
    const m = M.parse(Uint8Array.from(r.raw ?? r));
    if (m.fn === FN.answer && m.code) throw refusal(m.code);
    note(m); return m;
  }
  const readEdit = serial(async (api, kind) => (await ask(api, M.editRequest(api.ctx, kind), (m) => m.fn === FN.edit && m.kind === kind && rightSize(kind, m.data.length), OBJECT[kind].size ?? SIZE.exi)).data);
  const readItem = serial(async (api, kind, b, n) => (await ask(api, M.request(api.ctx, kind, b, n), (m) => m.fn === FN.data && m.kind === kind && m.bank === b && m.n === n && (kind === 'global' || m.data.length > 0), OBJECT[kind].size ?? SIZE.exi)).data);
  const readMode = serial(async (api) => { await ask(api, M.modeRequest(api.ctx), (m) => m.fn === FN.mode); return unit.mode; });
  const readTypes = serial(async (api) => ask(api, M.typesRequest(api.ctx), (m) => m.fn === FN.types));
  const readSamples = serial(async (api, info, bank) => (await ask(api, M.sampleRequest(api.ctx, info, bank), (m) => m.fn === FN.samples && m.info === info, 60000)).data);
  /** All items of a bank: the unit sends one message for each. */
  const readBank = serial(async (api, kind, code, count, onItem) => {
    unit.api = api; const got = new Map(), size = OBJECT[kind].size ?? SIZE.exi; let refused = null;
    const mine = (raw) => { const m = M.parse(raw); return m?.fn === FN.data && m.kind === kind && m.code === code ? m : null; };
    await api.g.client.request(Uint8Array.from(M.bankRequest(api.ctx, kind, code)), {
      timeout: timeout(api, packedSize(size)), quiet: timeout(api, packedSize(size)), resolveOnQuiet: true, complete: () => got.size >= count, collect: (_m, raw) => { const m = mine(raw); if (!m) return false; if (!got.has(m.n)) { got.set(m.n, m); onItem?.(m); } return true; },
      match: (_m, raw) => { const m = M.parse(raw); if (m?.fn === FN.answer && m.code) refused = m.code; return !!refused; },
    });
    if (refused) throw refusal(refused);
    return [...got.values()].sort((a, b) => a.n - b.n);
  });
  return { unit, note, serial, ask, readEdit, readItem, readMode, readTypes, readSamples, readBank };
}
/** The data of the answers 31: banks of samples; names of the samples of a bank. */
export const bankList = (b) => list(Math.floor(b.length / 177), (i) => { const at = 177 * i, s = (o) => String.fromCharCode(...b.slice(at + o, at + o + 80)).split('\0')[0].trim(); return { id: Array.from(b.slice(at, at + 16), (x) => x.toString(16).padStart(2, '0')).join(''), type: b[at + 16], name: s(17), long: s(97) }; });
export const nameList = (b) => new Map(list(Math.floor(b.length / 27), (i) => { const at = 27 * i; return [(b[at] << 8) | b[at + 1], text(b, at + 2, 24)]; }));
