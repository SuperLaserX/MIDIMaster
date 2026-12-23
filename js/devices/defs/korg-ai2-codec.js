// Korg X5 family messages (X5, X5D, X5DR), checked against their own program (OS 1.2): F0 42 3g 36 <function> ... F7.
// makeCodec serves the 03R/W too: the same messages under its own number, with records of other sizes (korg-03rw-codec.js).
//
// Records travel as groups of seven bytes behind one byte with their top bits (bit k: byte k). 40, 49 and 68 have no byte between
// the function and the record; the others have one (00). A parameter change is 41 pl ph vl vh, the low seven bits first.

export const FAMILY_ID = 0x36;
export const SIZE = { program: 164, combi: 136, multi: 237, multiFx: 29, multiParts: 208, kit: 420, kits: 840, global: 28 };
export const COUNT = 100;
export const G_COUNT = 136;
export const FN = {
  modeReq: 0x12, programReq: 0x10, programsReq: 0x1c, combiReq: 0x19, combisReq: 0x1d, multiFxReq: 0x06, multiPartsReq: 0x33, globalReq: 0x0e, kitsReq: 0x0d, allReq: 0x0f,
  mode: 0x42, program: 0x40, programs: 0x4c, combi: 0x49, combis: 0x4d, multiFx: 0x55, multiParts: 0x68, global: 0x51, kits: 0x52, all: 0x50,
  programWrite: 0x11, combiWrite: 0x1a, setMode: 0x4e, param: 0x41, kitParam: 0x53, written: 0x21, writeError: 0x22, ok: 0x23, error: 0x24, format: 0x26,
};
export const MODE = { combi: 0, combiEdit: 1, program: 2, programEdit: 3, multi: 4, global: 5 };

export function pack(d) {
  const out = [];
  for (let i = 0; i < d.length; i += 7) {
    const part = Array.from(d.slice(i, i + 7));
    out.push(part.reduce((top, v, k) => top | ((v >> 7) << k), 0), ...part.map((v) => v & 0x7f));
  }
  return out;
}
export function unpack(b) {
  const out = new Uint8Array(b.length - Math.ceil(b.length / 8));
  let n = 0;
  for (let i = 0; i < b.length; i += 8) for (let k = 1; k < 8 && i + k < b.length; k++) out[n++] = b[i + k] | (((b[i] >> (k - 1)) & 1) << 7);
  return out;
}

const v14 = (v) => [v & 0x7f, (v >> 7) & 0x7f];
const s14 = (l, h) => { const v = (h << 7) | l; return v & 0x2000 ? v - 0x4000 : v; };

// The GM kits have their own bank, with the program numbers of the GS drum sets.
const KIT_BANK = 62;
const KIT_PROGRAMS = [0, 16, 25, 32, 40, 64, 24, 48];
/** Bank select and program change of a program: bank 0 (A) or 1 (G). The unit follows the bank with MIDI FILTER PRG on ENA only,
 *  and leaves the G and kit banks only when both bank bytes come. */
export function select(ch, bank, n) {
  const kit = bank && n >= 128;
  return [[0xb0 | ch, 0, !bank ? 0 : kit ? KIT_BANK : 56], [0xb0 | ch, 32, 0], [0xc0 | ch, kit ? KIT_PROGRAMS[n - 128] : n]].map((m) => Uint8Array.from(m));
}
/** The fixed program that bank byte and program number select. */
export const selected = (bankByte, pc) => (bankByte === KIT_BANK ? 128 + Math.max(0, KIT_PROGRAMS.indexOf(pc)) : pc);

export const text = (d, at = 0, n = 10) => Array.from(d.slice(at, at + n), (c) => (c >= 32 && c < 127 ? String.fromCharCode(c) : ' ')).join('').trimEnd();
export const slices = (d, size) => Array.from({ length: Math.floor(d.length / size) }, (_, i) => d.slice(i * size, (i + 1) * size));
/** The messages of a unit: family: its number in them; SIZE: its records; select, selected: how it takes a program. */
export function makeCodec({ family, SIZE, G_COUNT, select, selected, ...more }) {
  const frame = (ch, fn, ...body) => Uint8Array.from([0xf0, 0x42, 0x30 | (ch & 15), family, fn, ...body.flat(), 0xf7]);
  /** Message builders; ch: the global channel. */
  const M = {
    modeReq: (ch) => frame(ch, FN.modeReq),
    setMode: (ch, m) => frame(ch, FN.setMode, m, 0),
    programReq: (ch) => frame(ch, FN.programReq),
    program: (ch, d) => frame(ch, FN.program, pack(d)),
    programsReq: (ch) => frame(ch, FN.programsReq, 0),
    programs: (ch, d) => frame(ch, FN.programs, 0, pack(d)),
    programWrite: (ch, n, bank = 0) => frame(ch, FN.programWrite, bank, n),
    combiReq: (ch) => frame(ch, FN.combiReq),
    combi: (ch, d) => frame(ch, FN.combi, pack(d)),
    combisReq: (ch) => frame(ch, FN.combisReq, 0),
    combis: (ch, d) => frame(ch, FN.combis, 0, pack(d)),
    combiWrite: (ch, n, bank = 0) => frame(ch, FN.combiWrite, bank, n),
    multiFxReq: (ch) => frame(ch, FN.multiFxReq, 0),
    multiPartsReq: (ch) => frame(ch, FN.multiPartsReq, 0),
    /** A multi is two messages: its effects and its tracks. */
    multiFx: (ch, d) => frame(ch, FN.multiFx, 0, pack(d.slice(0, SIZE.multiFx))),
    multiParts: (ch, d) => frame(ch, FN.multiParts, pack(d.slice(SIZE.multiFx, SIZE.multi))),
    globalReq: (ch) => frame(ch, FN.globalReq, 0),
    global: (ch, d) => frame(ch, FN.global, 0, pack(d)),
    kitsReq: (ch) => frame(ch, FN.kitsReq, 0),
    kits: (ch, d) => frame(ch, FN.kits, 0, pack(d)),
    allReq: (ch) => frame(ch, FN.allReq, 0),
    param: (ch, no, v) => frame(ch, FN.param, v14(no), v14(v)),
    /** index: 0-59 of kit 1, 60-119 of kit 2. */
    kitParam: (ch, index, item, v) => frame(ch, FN.kitParam, 0, index, item, v14(v)),
  };
  /** Bytes between the function and the packed record. */
  const LEAD = { [FN.program]: 0, [FN.combi]: 0, [FN.multiParts]: 0, [FN.programs]: 1, [FN.combis]: 1, [FN.multiFx]: 1, [FN.global]: 1, [FN.kits]: 1, [FN.all]: 1 };

  /** A message of this family taken apart, or null. */
  function parse(raw) {
    const r = Uint8Array.from(raw || []);
    if (r.length < 6 || r[0] !== 0xf0 || r[1] !== 0x42 || (r[2] & 0xf0) !== 0x30 || r[3] !== family || r[r.length - 1] !== 0xf7) return null;
    const fn = r[4];
    const body = r.slice(5, -1);
    const m = { ch: r[2] & 15, fn, body };
    if (LEAD[fn] !== undefined) m.data = unpack(body.slice(LEAD[fn]));
    if (fn === FN.mode || fn === FN.setMode) m.mode = body[0] & 15;
    if (fn === FN.programWrite || fn === FN.combiWrite) Object.assign(m, { bank: body[0], n: body[1] });
    if (fn === FN.param) Object.assign(m, { no: body[0] | (body[1] << 7), value: s14(body[2], body[3]) });
    if (fn === FN.kitParam) Object.assign(m, { index: body[1], item: body[2], value: s14(body[3], body[4]) });
    return m;
  }
  /** The parts of an all data dump (50): the tracks of the multi are not in it. */
  function splitAll(d) {
    let at = 0;
    const take = (n) => { const x = d.slice(at, at + n); at += n; return x; };
    return { global: take(SIZE.global), kits: take(SIZE.kits), combis: slices(take(COUNT * SIZE.combi), SIZE.combi), programs: slices(take(COUNT * SIZE.program), SIZE.program), multiFx: take(SIZE.multiFx) };
  }
  const ALL_SIZE = SIZE.global + SIZE.kits + COUNT * (SIZE.combi + SIZE.program) + SIZE.multiFx;
  /** F0 7E ch 06 02 42 36 00 mm 00 0C 00 vv 00 F7: the member says which unit. */
  function identity(raw) {
    const r = Array.from(raw || []);
    if (r[0] !== 0xf0 || r[1] !== 0x7e || r[3] !== 6 || r[4] !== 2 || r[5] !== 0x42 || r[6] !== family) return null;
    return { channel: r[2] & 15, member: r[8] };
  }
  return { FAMILY_ID: family, SIZE, COUNT, G_COUNT, FN, MODE, pack, unpack, text, slices, select, selected, frame, M, parse, splitAll, ALL_SIZE, identity, ...more };
}
export const X5 = makeCodec({ family: FAMILY_ID, SIZE, G_COUNT, select, selected });
export const { frame, M, parse, splitAll, ALL_SIZE, identity } = X5;
