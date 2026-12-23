// Korg Trinity series messages, checked against the TR-Rack's own program (OS 1.04): F0 42 3g 3B <function> ... F7.
//
// Records travel as groups of seven bytes behind one byte with their top bits (bit k: byte k). A parameter change is
// 41 0m 00 ID 00 SUB vv ww: the high seven bits come first everywhere (the maker's document prints the other order).
//
// The Trinity's fifth program bank, S (SOLO-TRI) or M (MOSS-TRI), holds 521-byte records; a MOSS edit buffer is a message of its own (6C).

export const SIZE = { program: 433, solo: 521, moss: 521, combi: 388, multi: 4002, song: 3900, kit: 1426, global: 1172 };
export const FAMILY_ID = 0x3b;
export const FN = {
  modeReq: 0x12, programReq: 0x10, programsReq: 0x1c, combiReq: 0x19, combisReq: 0x1d, multiReq: 0x18, globalReq: 0x0e, kitReq: 0x0d, allReq: 0x0f,
  mode: 0x42, program: 0x40, programs: 0x4c, combi: 0x49, combis: 0x4d, multi: 0x48, global: 0x51, kit: 0x52, all: 0x50, moss: 0x6c,
  programWrite: 0x11, combiWrite: 0x1a, setMode: 0x4e, param: 0x41, kitParam: 0x53, written: 0x21, writeError: 0x22, ok: 0x23, error: 0x24, format: 0x26,
};
/** Modes of 4E, 41 and 42 (42 says 8 for Global). */
export const MODE = { combi: 0, combiEdit: 1, program: 2, programEdit: 3, multi: 4, global: 5 };
export const BANKS = ['A', 'B', 'C', 'D'];
/** The bank of the Solo or MOSS programs, and its letter once known. */
export const OPTION_BANK = 4;
export const option = { letter: null };
export const COUNT = 128;
export const KITS = 24;
/** Program / combination number as the unit shows it: A000. */
export const slotName = (b, n) => `${b === OPTION_BANK ? option.letter ?? 'S/M' : BANKS[b] ?? '?'}${String(n).padStart(3, '0')}`;
export const kitName = (n) => String(n).padStart(2, '0');

export function pack(d) {
  const out = [];
  for (let i = 0; i < d.length; i += 7) {
    let top = 0;
    const part = Array.from(d.slice(i, i + 7));
    part.forEach((v, k) => { top |= (v >> 7) << k; });
    out.push(top, ...part.map((v) => v & 0x7f));
  }
  return out;
}
export function unpack(b) {
  const out = new Uint8Array(b.length - Math.ceil(b.length / 8));
  let n = 0;
  for (let i = 0; i < b.length; i += 8) for (let k = 1; k < 8 && i + k < b.length; k++) out[n++] = b[i + k] | (((b[i] >> (k - 1)) & 1) << 7);
  return out;
}

export const frame = (ch, fn, ...body) => Uint8Array.from([0xf0, 0x42, 0x30 | (ch & 15), FAMILY_ID, fn, ...body.flat(), 0xf7]);
const v14 = (v) => [(v >> 7) & 0x7f, v & 0x7f];

/** Message builders; ch: the global channel. */
export const M = {
  modeReq: (ch) => frame(ch, FN.modeReq),
  setMode: (ch, m) => frame(ch, FN.setMode, m, 0),
  programReq: (ch) => frame(ch, FN.programReq, 0),
  program: (ch, d) => frame(ch, FN.program, 0, pack(d)),
  solo: (ch, d) => frame(ch, FN.program, 1, pack(d)),
  moss: (ch, d) => frame(ch, FN.moss, 2, pack(d)),
  programsReq: (ch, b, n = null) => frame(ch, FN.programsReq, (n === null ? 0x10 : 0x20) | b, n ?? 0, 0),
  programs: (ch, b, n, d) => frame(ch, FN.programs, 1, (n === null ? 0x10 : 0x20) | b, n ?? 0, 0, pack(d)),
  /** A Solo or MOSS program into its bank; the first byte tells the two apart, as in the unit's own dumps. */
  voices: (ch, kind, n, d) => frame(ch, FN.programs, kind === 'moss' ? 5 : 3, 0x20 | OPTION_BANK, n, 0, pack(d)),
  programWrite: (ch, b, n) => frame(ch, FN.programWrite, b, n),
  combiReq: (ch) => frame(ch, FN.combiReq, 0),
  combi: (ch, d) => frame(ch, FN.combi, 0, pack(d)),
  combisReq: (ch, b, n = null) => frame(ch, FN.combisReq, (n === null ? 0x10 : 0x20) | b, n ?? 0, 0),
  combis: (ch, b, n, d) => frame(ch, FN.combis, 1, (n === null ? 0x10 : 0x20) | b, n ?? 0, 0, pack(d)),
  combiWrite: (ch, b, n) => frame(ch, FN.combiWrite, b, n),
  multiReq: (ch) => frame(ch, FN.multiReq, 0),
  // the five bytes before the record as the unit itself sends them (the last three: the songs' length)
  multi: (ch, d) => frame(ch, FN.multi, 0, 0, ((d.length - 84) >> 14) & 0x7f, ...v14(d.length - 84), pack(d)),
  globalReq: (ch) => frame(ch, FN.globalReq, 0),
  global: (ch, d) => frame(ch, FN.global, 0, pack(d)),
  kitReq: (ch, n = null) => frame(ch, FN.kitReq, n === null ? 0 : 0x40 | n, 0),
  kit: (ch, n, d) => frame(ch, FN.kit, 1, n === null ? 0 : 0x40 | n, 0, pack(d)),
  /** The Trinity's all data; banks: as in a program dump. */
  allTrinity: (ch, banks, songs, d) => frame(ch, FN.all, banks, 0, 0, ((songs - 84) >> 14) & 0x7f, ...v14(songs - 84), pack(d)),
  allReq: (ch) => frame(ch, FN.allReq, 0),
  param: (ch, mode, id, sub, v) => frame(ch, FN.param, mode, 0, id, 0, sub, ...v14(v)),
  kitParam: (ch, kit, key, item, v) => frame(ch, FN.kitParam, kit, key, 0, item, ...v14(v)),
};

/** Bank select and program change, as the Trinity itself sends them. */
export const select = (ch, b, n) => [[0xb0 | ch, 0, 0], [0xb0 | ch, 32, b], [0xc0 | ch, n]].map((m) => Uint8Array.from(m));

/** Bytes between the function and the packed record. */
const LEAD = { [FN.program]: 1, [FN.moss]: 1, [FN.combi]: 1, [FN.global]: 1, [FN.programs]: 4, [FN.combis]: 4, [FN.multi]: 5, [FN.kit]: 3, [FN.all]: 2 };
const s14 = (h, l) => { const v = (h << 7) | l; return v & 0x2000 ? v - 0x4000 : v; };

/** A message of this family taken apart, or null. */
export function parse(raw) {
  const r = Uint8Array.from(raw || []);
  if (r.length < 6 || r[0] !== 0xf0 || r[1] !== 0x42 || (r[2] & 0xf0) !== 0x30 || r[3] !== FAMILY_ID || r[r.length - 1] !== 0xf7) return null;
  const fn = r[4];
  const body = r.slice(5, -1);
  const m = { ch: r[2] & 15, fn, body };
  const lead = LEAD[fn];
  if (lead !== undefined) {
    m.data = unpack(body.slice(lead));
    if (fn === FN.program || fn === FN.moss) m.type = body[0];
    if (fn === FN.programs || fn === FN.combis) Object.assign(m, { banks: body[0], kind: body[1] >> 4, bank: body[1] & 15, n: body[2] });
    if (fn === FN.kit) Object.assign(m, { kind: body[1] >> 6, n: body[1] & 0x3f });
  }
  if (fn === FN.programsReq || fn === FN.combisReq) Object.assign(m, { kind: body[0] >> 4, bank: body[0] & 15, n: body[1] });
  if (fn === FN.kitReq) Object.assign(m, { kind: body[0] >> 6, n: body[0] & 0x3f });
  if (fn === FN.programWrite || fn === FN.combiWrite) Object.assign(m, { bank: body[0], n: body[1] });
  if (fn === FN.mode) Object.assign(m, { mode: body[0] === 8 ? MODE.global : body[0], wordClock: !!(body[2] & 0x40), protect: body[3] & 7 });
  if (fn === FN.setMode) m.mode = body[0] & 15;
  if (fn === FN.param) Object.assign(m, { mode: body[0] & 15, id: (body[1] << 7) | body[2], sub: (body[3] << 7) | body[4], value: s14(body[5], body[6]) });
  if (fn === FN.kitParam) Object.assign(m, { kit: body[0], key: body[1], item: (body[2] << 7) | body[3], value: s14(body[4], body[5]) });
  return m;
}
/** What the unit answers to a refused message. */
export const REFUSED = { 0: 'the memory is protected (Memory Protect on the unit)', 1: 'no such bank, program or parameter', 2: 'the unit is in another mode' };

export const text = (d, at, n) => Array.from(d.slice(at, at + n), (c) => (c >= 32 && c < 127 ? String.fromCharCode(c) : ' ')).join('').trimEnd();
export const putText = (d, at, n, s) => { for (let i = 0; i < n; i++) d[at + i] = s.charCodeAt(i) || 32; return d; };

/** The records of a dump of several: [{bank, n, data}]. */
export function records(m, size) {
  const out = [];
  const one = m.kind === (m.fn === FN.kit ? 1 : 2);
  const start = one ? 0 : m.fn !== FN.kit && m.kind === 1 ? m.bank * COUNT : 0;
  for (let i = 0; (i + 1) * size <= m.data.length; i++) {
    const data = m.data.slice(i * size, (i + 1) * size);
    if (one) out.push({ bank: m.bank ?? 0, n: m.n, data });
    else if (m.fn === FN.kit) out.push({ bank: 0, n: i, data });
    else out.push({ bank: Math.floor((start + i) / COUNT), n: (start + i) % COUNT, data });
  }
  return out;
}
/** The records of a program dump (4C): [{object, bank, n, data}]; bank S (2, 3) or M (4, 5) in the dump's first byte. */
export function programRecords(m) {
  const own = m.banks >= 4 ? 'moss' : 'solo';
  if (m.kind && m.bank === OPTION_BANK) return records({ ...m, fn: FN.programs }, SIZE.solo).map((r) => ({ object: own, ...r }));
  if (m.kind) return records(m, SIZE.program).map((r) => ({ object: 'program', ...r }));
  const plain = (m.banks % 2 ? 4 : 2) * COUNT;
  const all = records({ ...m, data: m.data.slice(0, plain * SIZE.program) }, SIZE.program).map((r) => ({ object: 'program', ...r }));
  const rest = m.data.slice(plain * SIZE.program);
  for (let i = 0; (i + 1) * SIZE.solo <= rest.length; i++) all.push({ object: own, bank: OPTION_BANK, n: i, data: rest.slice(i * SIZE.solo, (i + 1) * SIZE.solo) });
  return all;
}
/** The parts of an all data dump (50). */
export function splitAll(d) {
  let at = 0;
  const take = (n) => { const x = d.slice(at, at + n); at += n; return x; };
  const list = (n, size) => Array.from({ length: n }, () => take(size));
  return { global: take(SIZE.global), kits: list(KITS, SIZE.kit), combis: list(4 * COUNT, SIZE.combi), programs: list(4 * COUNT, SIZE.program), multi: take(SIZE.multi) };
}
/** The same of the Trinity: two banks and 12 kits or, with the flash option, four and 24; the Solo or MOSS bank; the songs. */
export function splitTrinity(m) {
  const flash = m.body[0] & 1;
  const option = m.body[0] >> 1;
  const d = unpack(m.body.slice(6));
  let at = 0;
  const take = (n) => { const x = d.slice(at, at + n); at += n; return x; };
  const list = (n, size) => Array.from({ length: n }, () => take(size));
  const n = (flash ? 4 : 2) * COUNT;
  const songs = d.length - SIZE.global - (flash ? 24 : 12) * SIZE.kit - n * (SIZE.combi + SIZE.program);
  if (songs < 84) return null;
  const out = { global: take(SIZE.global), kits: list(flash ? 24 : 12, SIZE.kit), combis: list(n, SIZE.combi), programs: list(n, SIZE.program), option: option === 2 ? 'moss' : 'solo', voices: [] };
  // without the flash option the bank may hold 64 programs; the songs' length stands in the message
  const length = 84 + ((m.body[3] << 14) | (m.body[4] << 7) | m.body[5]);
  if (option) out.voices = list(Math.min(COUNT, Math.max(0, Math.floor((d.length - at - length) / SIZE.solo))), SIZE.solo);
  return { ...out, songs: d.slice(at) };
}
export const ALL_SIZE = SIZE.global + KITS * SIZE.kit + 4 * COUNT * (SIZE.combi + SIZE.program) + SIZE.multi;

export function identity(raw) {
  // the TR-Rack answers F0 7E ch 06 02 42 3B 00 20 00 04 00 01 00 F7: family 3Bh, member 20h, version 1.04
  const r = Array.from(raw || []);
  if (r[0] !== 0xf0 || r[1] !== 0x7e || r[3] !== 6 || r[4] !== 2 || r[5] !== 0x42 || r[6] !== FAMILY_ID) return null;
  return { channel: r[2] & 15, member: r[8], version: r.slice(10, 14) };
}
