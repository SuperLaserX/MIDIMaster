// Korg Trinity series messages, checked against the TR-Rack's own program (OS 1.04): F0 42 3g 3B <function> ... F7.
//
// Records travel as groups of seven bytes behind one byte with their top bits (bit k: byte k). A parameter change is
// 41 0m 00 ID 00 SUB vv ww: the high seven bits come first everywhere (the maker's document prints the other order).

export const SIZE = { program: 433, combi: 388, multi: 4002, kit: 1426, global: 1172 };
export const FAMILY_ID = 0x3b;
export const FN = {
  modeReq: 0x12, programReq: 0x10, programsReq: 0x1c, combiReq: 0x19, combisReq: 0x1d, multiReq: 0x18, globalReq: 0x0e, kitReq: 0x0d, allReq: 0x0f,
  mode: 0x42, program: 0x40, programs: 0x4c, combi: 0x49, combis: 0x4d, multi: 0x48, global: 0x51, kit: 0x52, all: 0x50,
  programWrite: 0x11, combiWrite: 0x1a, setMode: 0x4e, param: 0x41, kitParam: 0x53, written: 0x21, writeError: 0x22, ok: 0x23, error: 0x24, format: 0x26,
};
/** Modes of 4E, 41 and 42 (42 says 8 for Global). */
export const MODE = { combi: 0, combiEdit: 1, program: 2, programEdit: 3, multi: 4, global: 5 };
export const BANKS = ['A', 'B', 'C', 'D'];
export const COUNT = 128;
export const KITS = 24;
/** Program / combination number as the unit shows it: A000. */
export const slotName = (b, n) => `${BANKS[b] ?? '?'}${String(n).padStart(3, '0')}`;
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
  programsReq: (ch, b, n = null) => frame(ch, FN.programsReq, (n === null ? 0x10 : 0x20) | b, n ?? 0, 0),
  programs: (ch, b, n, d) => frame(ch, FN.programs, 1, (n === null ? 0x10 : 0x20) | b, n ?? 0, 0, pack(d)),
  programWrite: (ch, b, n) => frame(ch, FN.programWrite, b, n),
  combiReq: (ch) => frame(ch, FN.combiReq, 0),
  combi: (ch, d) => frame(ch, FN.combi, 0, pack(d)),
  combisReq: (ch, b, n = null) => frame(ch, FN.combisReq, (n === null ? 0x10 : 0x20) | b, n ?? 0, 0),
  combis: (ch, b, n, d) => frame(ch, FN.combis, 1, (n === null ? 0x10 : 0x20) | b, n ?? 0, 0, pack(d)),
  combiWrite: (ch, b, n) => frame(ch, FN.combiWrite, b, n),
  multiReq: (ch) => frame(ch, FN.multiReq, 0),
  // the five bytes before the record as the unit itself sends them (the last two: the song's length)
  multi: (ch, d) => frame(ch, FN.multi, 0, 0, 0, ...v14(d.length - 84), pack(d)),
  globalReq: (ch) => frame(ch, FN.globalReq, 0),
  global: (ch, d) => frame(ch, FN.global, 0, pack(d)),
  kitReq: (ch, n = null) => frame(ch, FN.kitReq, n === null ? 0 : 0x40 | n, 0),
  kit: (ch, n, d) => frame(ch, FN.kit, 1, n === null ? 0 : 0x40 | n, 0, pack(d)),
  allReq: (ch) => frame(ch, FN.allReq, 0),
  param: (ch, mode, id, sub, v) => frame(ch, FN.param, mode, 0, id, 0, sub, ...v14(v)),
  kitParam: (ch, kit, key, item, v) => frame(ch, FN.kitParam, kit, key, 0, item, ...v14(v)),
};

/** Bytes between the function and the packed record. */
const LEAD = { [FN.program]: 1, [FN.combi]: 1, [FN.global]: 1, [FN.programs]: 4, [FN.combis]: 4, [FN.multi]: 5, [FN.kit]: 3, [FN.all]: 2 };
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
    if (fn === FN.programs || fn === FN.combis) Object.assign(m, { kind: body[1] >> 4, bank: body[1] & 15, n: body[2] });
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
/** The parts of an all data dump (50). */
export function splitAll(d) {
  let at = 0;
  const take = (n) => { const x = d.slice(at, at + n); at += n; return x; };
  const list = (n, size) => Array.from({ length: n }, () => take(size));
  return { global: take(SIZE.global), kits: list(KITS, SIZE.kit), combis: list(4 * COUNT, SIZE.combi), programs: list(4 * COUNT, SIZE.program), multi: take(SIZE.multi) };
}
export const ALL_SIZE = SIZE.global + KITS * SIZE.kit + 4 * COUNT * (SIZE.combi + SIZE.program) + SIZE.multi;

export function identity(raw) {
  // the TR-Rack answers F0 7E ch 06 02 42 3B 00 20 00 04 00 01 00 F7: family 3Bh, member 20h, version 1.04
  const r = Array.from(raw || []);
  if (r[0] !== 0xf0 || r[1] !== 0x7e || r[3] !== 6 || r[4] !== 2 || r[5] !== 0x42 || r[6] !== FAMILY_ID) return null;
  return { channel: r[2] & 15, member: r[8], version: r.slice(10, 14) };
}
