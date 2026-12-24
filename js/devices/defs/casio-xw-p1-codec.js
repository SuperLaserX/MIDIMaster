// Casio XW-P1, OS 1.11: the messages (F0 44 16 03 device command ...). docs/devices/casio-xw-p1.md has how each was read
// and checked in the unit's own OS (tests/casio-xw-p1-emu.test.js).

export const HEAD = [0xf0, 0x44, 0x16, 0x03];
export const ALL = 0x7f; // any device ID
/** Commands. "Handshake": each packet waits for an acknowledgement of the other side. */
export const CMD = { ask: 0, set: 1, request: 2, data: 3, askBulk: 4, bulk: 5, session: 8, wait: 9, ack: 10, reject: 11, setEnd: 13, end: 14, error: 15 };
export const SESSION = { send: 0, receive: 1, sendHandshake: 2, receiveHandshake: 3 };
/** Memory areas of a category. */
export const MEM = { edit: 0, preset: 1, user: 2 };
/** Categories: what a set of data is, with its size in bytes. */
export const CAT = { system: 0x00, performance: 0x02, tone: 0x03, pcm: 0x05, drums: 0x06, organ: 0x07, hex: 0x08, solo: 0x09, dsp: 0x13, sequence: 0x26, chain: 0x27, arpeggio: 0x28, phrase: 0x29, setup: 0x2a };
export const SIZE = { 0x02: 476, 0x03: 60, 0x05: 76, 0x06: 2830, 0x07: 16, 0x08: 174, 0x09: 460, 0x13: 38, 0x26: 4144, 0x27: 312, 0x28: 200, 0x2a: 80 };
export const PACKET = 128;

export const frame = (cmd, bytes = [], dev = ALL) => Uint8Array.from([...HEAD, dev, cmd, ...bytes, 0xf7]);
const w14 = (v) => [v & 127, (v >> 7) & 127];
const r14 = (b, i) => b[i] | (b[i + 1] << 7);

/** 8-bit bytes as a stream of bits, low bit first, 7 to a MIDI byte. */
export function pack(bytes) {
  const out = []; let acc = 0; let n = 0;
  for (const b of bytes) { acc |= b << n; n += 8; while (n >= 7) { out.push(acc & 127); acc >>= 7; n -= 7; } }
  if (n) out.push(acc & 127);
  return out;
}
export function unpack(b7, length) {
  const out = new Uint8Array(length); let acc = 0; let n = 0; let i = 0;
  for (const b of b7) { acc |= b << n; n += 7; if (n >= 8) { if (i < length) out[i++] = acc & 255; acc >>= 8; n -= 8; } }
  return out;
}

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
/** CRC-32 of everything after F0, as five 7-bit bytes, low first. */
export function check(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = TABLE[(c ^ b) & 255] ^ (c >>> 8);
  c = ~c >>> 0;
  return [c & 127, (c >>> 7) & 127, (c >>> 14) & 127, (c >>> 21) & 127, (c >>> 28) & 15];
}

/** One packet of a set. */
export function packet(cmd, cat, mem, number, bytes, dev = ALL) {
  const body = [...HEAD.slice(1), dev, cmd, cat, mem, ...w14(number), ...w14(bytes.length), ...pack(bytes)];
  return Uint8Array.from([0xf0, ...body, ...check(body), 0xf7]);
}

export const session = (kind) => frame(CMD.session, [kind]);
/** The end of a session names a set too: the OS reads four bytes there and answers error 1 without them. */
export const endSession = (cat = 0, mem = 0, number = 0) => frame(CMD.end, [cat, mem, ...w14(number)]);
export const request = (cat, mem, number) => frame(CMD.askBulk, [cat, mem, ...w14(number)]);
export const setEnd = (cat, mem, number) => frame(CMD.setEnd, [cat, mem, ...w14(number)]);

/** The messages that write one whole set, with the session around them. */
export function writeSet(cat, mem, number, data, { alone = true } = {}) {
  const out = alone ? [session(SESSION.receiveHandshake)] : [];
  for (let i = 0; i < data.length; i += PACKET) out.push(packet(CMD.bulk, cat, mem, number, data.slice(i, i + PACKET)));
  out.push(setEnd(cat, mem, number));
  if (alone) out.push(endSession(cat, mem, number));
  return out;
}

/** What one message is: {dev, cmd, cat, mem, number, data, crc} or null. */
export function parse(raw) {
  if (raw.length < 7 || HEAD.some((b, i) => raw[i] !== b) || raw[raw.length - 1] !== 0xf7) return null;
  const m = { dev: raw[4], cmd: raw[5], body: raw.slice(6, -1) };
  const b = m.body;
  if ((m.cmd <= 5 || [CMD.ack, CMD.reject, CMD.setEnd, CMD.end].includes(m.cmd)) && b.length >= 4) { m.cat = b[0]; m.mem = b[1]; m.number = r14(b, 2); }
  if (m.cmd === CMD.data || m.cmd === CMD.bulk) {
    if (b.length < 11) return null;
    const n = r14(b, 4);
    if (b.length - 11 !== Math.ceil((8 * n) / 7)) return null;
    m.data = unpack(b.slice(6, -5), n);
    m.crc = check(raw.slice(1, -6)).every((v, i) => v === b[b.length - 5 + i]);
  }
  if (m.cmd === CMD.session || m.cmd === CMD.error) m.code = b[0];
  return m;
}
export const isData = (m) => !!m && (m.cmd === CMD.data || m.cmd === CMD.bulk);

/** The acknowledgement a packet, or the end of a set, waits for (def.answer), or null. */
export function answer(raw) {
  const m = parse(raw);
  if (!m || (m.cmd !== CMD.bulk && m.cmd !== CMD.setEnd)) return null;
  if (m.cmd === CMD.bulk && !m.crc) return frame(CMD.error, [2]);
  return frame(CMD.ack, [m.cat, m.mem, ...w14(m.number)], m.dev);
}

/** The whole sets in a list of messages, in order: [{cat, mem, number, data, raws, complete}]. */
export function sets(raws) {
  const out = []; let cur = null;
  for (const raw of raws) {
    const m = parse(raw);
    if (!m) { cur = null; continue; }
    if (isData(m)) {
      if (!cur || cur.cat !== m.cat || cur.mem !== m.mem || cur.number !== m.number) { cur = { cat: m.cat, mem: m.mem, number: m.number, parts: [], raws: [], complete: false, good: true }; out.push(cur); }
      cur.parts.push(m.data); cur.raws.push(raw); cur.good &&= m.crc;
    } else if (m.cmd === CMD.setEnd && cur && cur.cat === m.cat && cur.number === m.number) { cur.raws.push(raw); cur.complete = true; cur = null; }
  }
  return out.map((s) => { const n = s.parts.reduce((a, p) => a + p.length, 0); const data = new Uint8Array(n); let o = 0; for (const p of s.parts) { data.set(p, o); o += p.length; } return { cat: s.cat, mem: s.mem, number: s.number, data, raws: s.raws, complete: s.complete, good: s.good }; });
}

// ---------------------------------------------------------------- single parameters
/** address: {cat, mem = 0, number = 0, block = [b0, b1, b2, b3], param, index = 0}; the message holds the last block first. */
const place = ({ cat, mem = 0, number = 0, blocks = [], param, index = 0 }, count) => [cat, mem, ...w14(number), ...[3, 2, 1, 0].flatMap((i) => w14(blocks[i] ?? 0)), ...w14(param), ...w14(index), ...w14(count - 1)];
export const askParam = (at, count = 1) => frame(CMD.ask, place(at, count));
/** values: one or more numbers of `bits` bits. */
export function setParam(at, values, bits) {
  const v = [].concat(values); const n = Math.ceil(bits / 7);
  return frame(CMD.set, [...place(at, v.length), ...v.flatMap((x) => Array.from({ length: n }, (_, i) => Math.floor(x / 2 ** (7 * i)) & 127))]);
}
/** A command 0 / 1 message read back: {cat, mem, number, blocks, param, index, count, values(bits)}. */
export function readParamMessage(raw) {
  const m = parse(raw);
  if (!m || m.cmd > 1 || m.body.length < 18) return null;
  const b = m.body;
  const values = (bits) => { const n = Math.ceil(bits / 7); const out = []; for (let i = 18; i + n <= b.length; i += n) { let v = 0; for (let k = n - 1; k >= 0; k--) v = v * 128 + b[i + k]; out.push(v); } return out; };
  return { ...m, blocks: [r14(b, 10), r14(b, 8), r14(b, 6), r14(b, 4)], param: r14(b, 12), index: r14(b, 14), count: r14(b, 16) + 1, values };
}
