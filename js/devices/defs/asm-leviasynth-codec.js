// ASM Leviasynth: its messages, from ASM's "SysEx Specification" 1.2.0. docs/devices/asm-leviasynth.md.
//
// 1. The "Manager" messages of its USB serial port: F0 00 20 2B 00 6F <Base64 of CRC32, command, data> F7. A body of more than
//    8192 bytes goes in pieces, each acknowledged.
// 2. The dumps that the unit itself sends and takes over MIDI: F0 00 20 2B 31 <model> <session> <channel> <04 patch | 05 bank>
//    <data, 7 bytes in 8> <CRC16> F7.
// A sound here is its 5120 bytes, with the unit's own sequence block (SEQ) behind them when it has one. The block is kept whole.

export const PATCH = 5120;
export const MULTI = 256;
export const FULL_MULTI = MULTI + 2 * PATCH; // over MIDI: the Multi, its Lower and its Upper sound
export const SLOTS = 128;
export const SINGLES = 8;
export const MULTI_BANKS = 5;
export const BANKS = 18; // A-H, M1U-M5U, M1L-M5L
export const UPPER = 8; export const LOWER = 13;
export const bankName = (b) => (b < UPPER ? String.fromCharCode(65 + b) : `M${((b - UPPER) % MULTI_BANKS) + 1}${b < LOWER ? 'U' : 'L'}`);
export const BANK_LIST = Array.from({ length: BANKS }, (_, b) => bankName(b)).join(':');
export const slotName = (b, i) => `${bankName(b)}${b < UPPER ? '' : ' '}${String(i + 1).padStart(3, '0')}`;
export const multiName = (b, i) => `M${b + 1} ${String(i + 1).padStart(3, '0')}`;

const HEAD = [0xf0, 0x00, 0x20, 0x2b];
const u16 = (v) => [v & 255, (v >> 8) & 255];
export const rd16 = (d, i) => d[i] | (d[i + 1] << 8);
export const rd32 = (d, i) => (d[i] | (d[i + 1] << 8) | (d[i + 2] << 16) | (d[i + 3] << 24)) >>> 0;

// ------------------------------------------------------------------ 1. the serial port
export const CMD = { banks: 0, read: 4, write: 6, burn: 0x14, piece: 0x16, ack: 0x17, start: 0x18, end: 0x1a, readMulti: 0x20, writeMulti: 0x22, info: 0x28 };
/** Everything the editor may send there. The specification names no other command, and no other is built here. */
export const ALLOWED = Object.freeze(new Set(Object.values(CMD)));
export const PIECE = 8192;
export const SEQ_MAX = 1048576;

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
/** CRC-32 without the final inversion. */
export function crc32(d) { let c = 0xffffffff; for (const x of d) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return c >>> 0; }

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_AT = new Int16Array(128).fill(-1); [...B64].forEach((c, i) => { B64_AT[c.charCodeAt(0)] = i; });
function encode64(d) {
  const out = [];
  for (let i = 0; i < d.length; i += 3) {
    const n = (d[i] << 16) | ((d[i + 1] ?? 0) << 8) | (d[i + 2] ?? 0);
    out.push(B64.charCodeAt(n >> 18), B64.charCodeAt((n >> 12) & 63), i + 1 < d.length ? B64.charCodeAt((n >> 6) & 63) : 61, i + 2 < d.length ? B64.charCodeAt(n & 63) : 61);
  }
  return out;
}
function decode64(t) {
  if (t.length % 4) return null;
  const pad = t.length && t[t.length - 1] === 61 ? (t[t.length - 2] === 61 ? 2 : 1) : 0;
  const out = new Uint8Array((t.length / 4) * 3);
  for (let i = 0, o = 0; i < t.length; i += 4) {
    let n = 0;
    for (let k = 0; k < 4; k++) { const v = i + k >= t.length - pad ? 0 : B64_AT[t[i + k]] ?? -1; if (v < 0) return null; n = (n << 6) | v; }
    out[o++] = n >> 16; out[o++] = (n >> 8) & 255; out[o++] = n & 255;
  }
  return out.subarray(0, out.length - pad);
}

/** One message with `body` (command and data). */
export function frame(body) {
  const c = crc32(body);
  return Uint8Array.from([...HEAD, 0x00, 0x6f, ...encode64(Uint8Array.from([...u16(c), ...u16(c >>> 16), ...body])), 0xf7]);
}
const checkPlace = (bank, slot, banks) => { if (!Number.isInteger(bank) || !Number.isInteger(slot) || bank < 0 || bank >= banks || slot < 0 || slot >= SLOTS) throw new Error('That place does not exist on the Leviasynth.'); };
/** The body of a command; throws for any other command, place or length than the specification names. */
export function command(cmd, data = []) {
  if (!ALLOWED.has(cmd) || cmd === CMD.piece || cmd === CMD.ack) throw new Error('This message is not sent to a Leviasynth.');
  const need = { [CMD.read]: 2, [CMD.readMulti]: 2, [CMD.writeMulti]: 2 + MULTI }[cmd];
  if (cmd === CMD.write) {
    checkPlace(data[0], data[1], BANKS);
    const d = data.slice(2);
    if (!soundOk(d) || (data[0] >= LOWER && d.length !== PATCH)) throw new Error('This is not a whole sound of a Leviasynth.');
  } else if (data.length !== (need ?? 0)) throw new Error('This message is not sent to a Leviasynth.');
  if (cmd === CMD.read) checkPlace(data[0], data[1], BANKS);
  if (cmd === CMD.readMulti || cmd === CMD.writeMulti) checkPlace(data[0], data[1], MULTI_BANKS);
  if (cmd === CMD.writeMulti && !multiOk(data.slice(2))) throw new Error('This is not a Multi of a Leviasynth.');
  const body = Uint8Array.from([...u16(cmd), ...data]);
  if (!fits(body.length)) throw new Error('The unit cannot take a sequence of exactly this length. Change it on the unit by one note and try again.');
  return body;
}
/** The unit's sender fails at whole multiples of a piece (specification, 1.7). */
export const fits = (n) => n <= PIECE || (n % PIECE !== 0 && Math.ceil(n / PIECE) <= 255);
/** The messages of a body: one, or its pieces. */
export function messages(body) {
  if (body.length <= PIECE) return [frame(body)];
  const count = Math.ceil(body.length / PIECE);
  return Array.from({ length: count }, (_, i) => frame(Uint8Array.from([...u16(CMD.piece), i, count, ...body.subarray(PIECE * i, PIECE * (i + 1))])));
}
export const ack = (index, count) => frame(Uint8Array.from([...u16(CMD.ack), index, count]));

/** {cmd, data} of one whole message of the serial port, or null (another message, a damaged one). */
export function parse(m) {
  if (m.length < 15 || HEAD.some((x, i) => m[i] !== x) || m[4] !== 0 || m[5] !== 0x6f || m[m.length - 1] !== 0xf7) return null;
  const d = decode64(m.subarray ? m.subarray(6, m.length - 1) : Uint8Array.from(m.slice(6, -1)));
  if (!d || d.length < 6 || rd32(d, 0) !== crc32(d.subarray(4))) return null;
  return { cmd: rd16(d, 4), data: d.slice(6) };
}
const LONGEST = 4 * Math.ceil((8 + PIECE) / 3) + 7;
/** Cuts the bytes of the port into messages: each(message bytes). */
export class Reader {
  constructor(each) { this.each = each; this.at = 0; this.buf = new Uint8Array(LONGEST); }
  push(bytes) {
    for (const x of bytes) {
      if (x === 0xf0) { this.at = 1; this.buf[0] = x; continue; }
      if (!this.at) continue;
      if (this.at === LONGEST) { this.at = 0; continue; }
      this.buf[this.at++] = x;
      if (x === 0xf7) { const n = this.at; this.at = 0; this.each(this.buf.slice(0, n)); }
    }
  }
}

// ------------------------------------------------------------------ the sequence block
/** True for a block as the unit makes it: its length, a header, "ASM". */
export const seqOk = (s) => s.length >= 12 && s.length <= SEQ_MAX && rd32(s, 0) === s.length && rd16(s, 4) >= 12 && rd16(s, 4) <= s.length && s[8] === 0x41 && s[9] === 0x53 && s[10] === 0x4d && s[11] === 0;
/** True for a sound: 5120 bytes with a name, and a whole sequence block or nothing behind them. */
export const soundOk = (d) => d?.length >= PATCH && d[0] + 256 * d[1] > 0 && d[66] === 0x46 && d[67] === 0x4d && (d.length === PATCH || seqOk(d.slice(PATCH)));
export const multiOk = (d) => d?.length === MULTI && d[66] === 0x46 && d[67] === 0x4d;
export const seqOf = (d) => (d.length > PATCH ? d.slice(PATCH) : null);
export const hasSeq = (d) => d.length > PATCH && rd32(d, PATCH) > rd16(d, PATCH + 4);
/** The unit's answer as a sound: a tail that is no sequence block is refused. */
export function soundFrom(bytes) { const d = Uint8Array.from(bytes); return soundOk(d) ? d : null; }

// ------------------------------------------------------------------ 2. the dumps over MIDI
export const FAMILY = 0x31;
export const RAW = { din: 857, usb: 3489 }; // bytes of a piece before packing
export function pack7(d) {
  const out = [];
  for (let i = 0; i < d.length; i += 7) { const g = d.slice(i, i + 7); let c = 0; g.forEach((x, k) => { if (x & 128) c |= 64 >> k; }); out.push(c, ...Array.from(g, (x) => x & 127)); }
  return out;
}
export function unpack7(e) {
  const out = [];
  for (let i = 0; i < e.length; i += 8) for (let k = 0; k < 7 && i + 1 + k < e.length; k++) out.push(e[i + 1 + k] | ((e[i] << (k + 1)) & 128));
  return Uint8Array.from(out);
}
export function crc16(d) { let c = 0; for (const x of d) { c ^= x << 8; for (let k = 0; k < 8; k++) c = (c & 0x8000 ? (c << 1) ^ 0x1021 : c << 1) & 0xffff; } return c & 0x7f7f; }

/** Which: 'single' | 'lower' | 'upper' | 'multi'. */
export const STATES = [null, 'single', 'lower', 'upper', 'multi'];
/** {model, channel, bank (whole bank dump), state, kind, slotBank, slot, parts, part, bytes} or null. */
export function parseDump(m) {
  if (m.length < 25 || HEAD.some((x, i) => m[i] !== x) || m[4] !== FAMILY || m[m.length - 1] !== 0xf7 || (m[8] !== 4 && m[8] !== 5)) return null;
  const e = Array.from(m.slice(9, -3)); const c = crc16(e);
  if (m[m.length - 3] !== (c & 255) || m[m.length - 2] !== c >> 8) return null;
  const d = unpack7(e); const n = rd16(d, 8);
  if (d.length !== n + 10) return null;
  return { model: m[5], channel: m[7], whole: m[8] === 5, state: d[0], kind: d[1], slotBank: d[2], slot: d[3], parts: rd16(d, 4), part: rd16(d, 6), bytes: d.slice(10) };
}
/** Joins the pieces of dumps: [{...first piece, bytes, raws}], damaged or cut ones left out. */
export function joinDumps(list) {
  const out = []; let on = null;
  for (const raw of list) {
    const p = parseDump(raw);
    if (!p) continue;
    if (p.part === 0) on = { ...p, bytes: [], raws: [], next: 0 };
    if (!on || p.part !== on.next || p.parts !== on.parts || p.slot !== on.slot || p.slotBank !== on.slotBank || p.whole !== on.whole) { on = null; continue; }
    on.bytes.push(...p.bytes); on.raws.push(raw); on.next += 1;
    if (on.next === on.parts) { const { next, ...x } = on; out.push({ ...x, bytes: Uint8Array.from(x.bytes) }); on = null; }
  }
  return out;
}
/** {sound} | {multi, lower, upper} of a joined dump (the sequence behind the Upper or the Single sound), or null. */
export function contentOf(x) {
  const b = x.bytes; const single = x.whole ? x.slotBank < SINGLES : x.kind === 1;
  const need = single ? PATCH : FULL_MULTI;
  if (b.length < need || (b.length > need && !seqOk(b.slice(need)))) return null;
  const seq = b.slice(need);
  if (single) { const d = soundFrom(b); return d && { sound: d }; }
  const multi = b.slice(0, MULTI); const lower = b.slice(MULTI, MULTI + PATCH); const upper = Uint8Array.from([...b.slice(MULTI + PATCH, FULL_MULTI), ...seq]);
  return multiOk(multi) && soundOk(lower) && soundOk(upper) ? { multi, lower, upper } : null;
}
/** The messages of one sound for the place that is selected on the unit. */
export function dumpSound(d, { model = 1, channel = 0, piece = RAW.din, bank = 0, slot = 0 } = {}) {
  if (!soundOk(d)) throw new Error('This is not a whole sound of a Leviasynth.');
  if (d.length % piece === 0) throw new Error('The unit cannot take a sequence of exactly this length over MIDI.');
  const parts = Math.ceil(d.length / piece);
  return Array.from({ length: parts }, (_, i) => {
    const b = d.slice(piece * i, piece * (i + 1));
    const e = pack7(Uint8Array.from([d.length > PATCH ? 0x0e : 0, 1, bank, slot, ...u16(parts), ...u16(i), ...u16(b.length), ...b]));
    const c = crc16(e);
    return Uint8Array.from([...HEAD, FAMILY, model, i & 127, channel, 4, ...e, c & 255, c >> 8, 0xf7]);
  });
}

// ------------------------------------------------------------------ ASM's bank files (.Leviasynth)
const BANK_MARK = [...'LEVIASINGLEBANK\0'].map((c) => c.charCodeAt(0));
/** The sounds of a bank file: [{index, data}], or null for another file. */
export function readBankFile(b) {
  if (!BANK_MARK.every((x, i) => b[i] === x)) return null;
  const count = rd32(b, 21), at = rd32(b, 25), table = 29; const out = [];
  if (count > SLOTS || at !== table + 12 * count) throw new Error('This bank file has another layout.');
  for (let i = 0; i < count; i++) {
    const e = table + 12 * i; const from = at + rd32(b, e + 4), n = rd32(b, e + 8);
    const d = from + n <= b.length ? soundFrom(b.slice(from, from + n)) : null;
    if (!d) throw new Error('A sound in this bank file is damaged.');
    out.push({ index: rd32(b, e), data: d });
  }
  return out;
}
