// Casio WK-3300 / 3800 / 8000 and PX-410R / 575R (and other units of model 11 02): the messages F0 44 11 02 <device> <action> <category>
// <parameter> <lengths> <number, 2 bytes> <index> <data> <sum> F7. From the MIDI Implementation, chapters 17 to 19.
// The commands have the names of casio-codec.js, so casio-image.js reads and writes these units too.

import { CMD } from './casio-codec.js';

const HEAD = [0xf0, 0x44, 0x11, 0x02], ALL = 0x7f;
const ACT = { set: 0, ask: 1, data: 4, request: 5, control: 7 };
/** The controls of a handshake: the set ends, got it, stop, damaged, busy, the session ends. */
export const CTL = { setEnd: 0, ack: 1, reject: 2, error: 3, busy: 4, end: 5 };
const r14 = (b, i) => b[i] | (b[i + 1] << 7), w14 = (v) => [v & 127, (v >> 7) & 127];
const frame = (act, cat, prm, len, number, rest = []) => Uint8Array.from([...HEAD, ALL, act, cat, prm, len, ...w14(number), ...rest, 0xf7]);
/** A control goes with the category and number of its set. */
const control = (code, cat = 0, number = 0) => frame(ACT.control, cat, 0, 0, number, [code]);
const askBulk = (cat, number) => frame(ACT.request, cat, 0, 0, number);
const sum = (l) => (128 - (l.reduce((a, x) => a + x, 0) & 127)) & 127;
/** One packet: up to 128 bytes, each word of 16 bits as 7 + 7 + 2 bits, the lowest first. */
function packet(cat, number, n, bytes) {
  const l = []; for (let i = 0; i < bytes.length; i += 2) { const v = (bytes[i] << 8) | (bytes[i + 1] ?? 0); l.push(v & 127, (v >> 7) & 127, v >> 14); }
  return frame(ACT.data, cat, 0, 0x4f, number, [...w14(n), l.length / 3, ...l, sum(l)]);
}
/** A whole set; the unit answers each packet before the next one goes (awaitOnSend). */
export function writeSet(cat, number, data) {
  const out = []; for (let i = 0; i < data.length; i += 128) out.push(packet(cat, number, i / 128, data.slice(i, i + 128)));
  return [...out, control(CTL.setEnd, cat, number), control(CTL.end, cat, number)];
}
/** What one message is, or null: {cmd: a CMD of casio-codec.js or null, cat, prm, number, code, packet, data, crc}. */
export function parse(raw) {
  if (!raw || raw.length < 12 || HEAD.some((b, i) => raw[i] !== b) || raw[raw.length - 1] !== 0xf7) return null;
  const act = raw[5], m = { dev: raw[4], act, cmd: null, cat: raw[6], prm: raw[7], mem: 0, number: r14(raw, 9), ilen: ((raw[8] >> 5) & 3) + 1, bits: (raw[8] & 31) + 1 }, b = raw.slice(11, -1);
  if (act === ACT.set || act === ACT.ask) { if (b.length < m.ilen) return null; m.cmd = act === ACT.set ? CMD.set : CMD.ask; m.index = Array.from(b.slice(0, m.ilen)); m.body = b.slice(m.ilen); } else if (act === ACT.request) m.cmd = CMD.askBulk;
  else if (act === ACT.control) { m.code = b[0]; m.cmd = { [CTL.setEnd]: CMD.setEnd, [CTL.ack]: CMD.ack, [CTL.reject]: CMD.reject, [CTL.error]: CMD.error, [CTL.busy]: CMD.wait, [CTL.end]: CMD.end }[b[0]] ?? null; } else if (act === ACT.data) {
    const l = b.slice(3, -1); if (b.length < 4 || l.length !== 3 * b[2]) return null;
    m.cmd = CMD.bulk; m.packet = r14(b, 0); m.crc = sum(l) === b[b.length - 1]; m.data = [];
    for (let i = 0; i < l.length; i += 3) { const v = l[i] | (l[i + 1] << 7) | ((l[i + 2] & 3) << 14); m.data.push(v >> 8, v & 255); }
  }
  return m;
}
/** The answer a packet waits for (def.answer), or null. */
export function answer(raw) { const m = parse(raw); return m?.cmd === CMD.bulk ? control(m.crc ? CTL.ack : CTL.error, m.cat, m.number) : null; }
/** The whole sets in a list of messages: [{cat, number, data, raws, complete, good}]. A packet sent again takes the place of the damaged one. */
export function sets(raws) {
  const out = []; let cur = null;
  for (const raw of raws) {
    const m = parse(raw);
    if (m?.cmd === CMD.bulk) {
      if (!cur || cur.cat !== m.cat || cur.number !== m.number || (m.packet === 0 && cur.packets[0]?.crc)) { cur = { cat: m.cat, mem: 0, number: m.number, packets: [], raws: [], complete: false }; out.push(cur); }
      if (!cur.packets[m.packet]?.crc) { cur.packets[m.packet] = m; cur.raws[m.packet] = raw; }
    } else if (m?.cmd === CMD.setEnd && cur && cur.cat === m.cat && cur.number === m.number) { cur.complete = true; cur.end = raw; cur = null; }
  }
  return out.map(({ packets, raws, end, ...s }) => { const l = Array.from(packets); return { ...s, good: l.length > 0 && l.every((p) => p?.crc), raws: [...raws.filter(Boolean), ...(end ? [end] : [])], data: Uint8Array.from(l.flatMap((p) => p?.data ?? [])) }; });
}

// ---------------------------------------------------------------- single parameters, as casio-image.js wants them: the block is the index byte
const askParam = ({ cat, number = 0, blocks = [0], param }) => frame(ACT.ask, cat, param, 0, number, [blocks[0]]);
function setParam({ cat, number = 0, blocks = [0], param }, values, bits) {
  const v = [].concat(values)[0]; return frame(ACT.set, cat, param, bits - 1, number, [blocks[0], ...Array.from({ length: Math.ceil(bits / 7) }, (_, i) => Math.floor(v / 2 ** (7 * i)) & 127)]);
}
function readParam(raw) {
  const m = parse(raw); if (!m || ![CMD.set, CMD.ask].includes(m.cmd) || m.ilen !== 1) return null;
  const values = (bits) => (m.body.length === Math.ceil(bits / 7) ? [m.body.reduce((a, x, i) => a + x * 2 ** (7 * i), 0)] : []);
  return { ...m, param: m.prm, blocks: m.index, index: 0, count: 1, values };
}
export const X = { askParam, setParam, readParam, parse, answer, sets, writeSet, askBulk, control, packet };
