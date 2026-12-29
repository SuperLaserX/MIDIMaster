// Casio CTK-4000 / 5000 and CTK-4200 / 5300 with their LK, WK and CDP models: the messages F0 44 16 01 7F <action> <category> <area>
// <set number, 2 bytes> ... F7, from the MIDI Implementations (chapters 19 to 21). The commands have the names of casio-codec.js, so
// casio-image.js reads and writes these units too.

import { CMD } from './casio-codec.js';

// 16 01 in both documents (19.3.3); the chapter 18.2 of the CTK-4200 one says 16 02, which is the CTK-6000 family with other messages
const HEAD = [0xf0, 0x44, 0x16, 0x01], ALL = 0x7f, SIZE = 128;
const ACT = { ask: 1, set: 2, request: 3, data: 4, requestHand: 5, dataHand: 6 };
const REST = { 0x0a: CMD.ack, 0x0b: CMD.wait, 0x0c: CMD.reject, 0x0d: CMD.setEnd, 0x0e: CMD.end, 0x0f: CMD.error };
const r14 = (b, i) => b[i] | (b[i + 1] << 7), w14 = (v) => [v & 127, (v >> 7) & 127], r21 = (b, i) => r14(b, i) | (b[i + 2] << 14), w21 = (v) => [...w14(v), (v >> 14) & 127];
const frame = (act, cat, mem, number, rest = []) => Uint8Array.from([...HEAD, ALL, act, cat, mem, ...w14(number), ...rest, 0xf7]);
const control = (cmd, cat = 0, mem = 0, number = 0) => frame(Number(Object.keys(REST).find((k) => REST[k] === cmd)), cat, mem, number);
const askBulk = (cat, mem, number) => frame(ACT.requestHand, cat, mem, number);
const sum = (l) => (128 - (l.reduce((a, x) => a + x, 0) & 127)) & 127;
/** One packet: up to 128 bytes, each word of 16 bits as 7 + 7 + 2 bits, the lowest first. */
function packet(cat, mem, number, n, bytes) {
  const l = []; for (let i = 0; i < bytes.length; i += 2) { const v = (bytes[i] << 8) | (bytes[i + 1] ?? 0); l.push(v & 127, (v >> 7) & 127, v >> 14); }
  return frame(ACT.dataHand, cat, mem, number, [...w21(n), ...w14(bytes.length), ...l, sum(l)]);
}
/** A whole set; the unit answers each packet before the next one goes (awaitOnSend). */
function writeSet(cat, mem, number, data) {
  const out = []; for (let i = 0; i < data.length; i += SIZE) out.push(packet(cat, mem, number, i / SIZE, data.slice(i, i + SIZE)));
  return [...out, control(CMD.setEnd, cat, mem, number), control(CMD.end, cat, mem, number)];
}
/** What one message is, or null: {cmd, cat, mem, number, body, packet, data, crc, hand}. */
export function parse(raw) {
  if (!raw || raw.length < 11 || HEAD.some((b, i) => raw[i] !== b) || raw[raw.length - 1] !== 0xf7) return null;
  const act = raw[5], b = raw.slice(10, -1), m = { dev: raw[4], cmd: REST[act] ?? null, cat: raw[6], mem: raw[7], number: r14(raw, 8), body: b };
  if (act === ACT.ask || act === ACT.set) return b.length < 9 ? null : { ...m, cmd: act === ACT.ask ? CMD.ask : CMD.set };
  if (act === ACT.request || act === ACT.requestHand) return { ...m, cmd: CMD.askBulk };
  if (act !== ACT.data && act !== ACT.dataHand) return m;
  const len = r14(b, 3), l = b.slice(5, -1); if (b.length < 6 || l.length !== 3 * Math.ceil(len / 2)) return null;
  const data = []; for (let i = 0; i < l.length; i += 3) { const v = l[i] | (l[i + 1] << 7) | ((l[i + 2] & 3) << 14); data.push(v >> 8, v & 255); }
  return { ...m, cmd: CMD.bulk, hand: act === ACT.dataHand, packet: r21(b, 0), data: data.slice(0, len), crc: sum(l) === b[b.length - 1] };
}
/** The answer a packet of a handshake waits for (def.answer), or null. */
function answer(raw) { const m = parse(raw); return m?.cmd === CMD.bulk && m.hand ? control(m.crc ? CMD.ack : CMD.error, m.cat, m.mem, m.number) : null; }
/** The whole sets in a list of messages: [{cat, mem, number, data, raws, complete, good}]. A packet sent again takes the place of the damaged one. */
function sets(raws) {
  const out = []; let cur = null; const same = (m) => cur && cur.cat === m.cat && cur.mem === m.mem && cur.number === m.number;
  for (const raw of raws) {
    const m = parse(raw);
    if (m?.cmd === CMD.bulk) {
      if (!same(m) || (m.packet === 0 && cur.packets[0]?.crc)) { cur = { cat: m.cat, mem: m.mem, number: m.number, packets: [], raws: [], complete: false }; out.push(cur); }
      if (!cur.packets[m.packet]?.crc) { cur.packets[m.packet] = m; cur.raws[m.packet] = raw; }
    } else if (m?.cmd === CMD.setEnd && same(m)) { cur.complete = true; cur.end = raw; cur = null; }
  }
  return out.map(({ packets, raws: r, end, ...s }) => { const l = Array.from(packets); return { ...s, good: l.length > 0 && l.every((p) => p?.crc), raws: [...r.filter(Boolean), ...(end ? [end] : [])], data: Uint8Array.from(l.flatMap((p) => p?.data ?? [])) }; });
}

// ---------------------------------------------------------------- single parameters, as casio-image.js wants them
const place = ({ cat, mem = 0, number = 0, blocks: [block = 0] = [], param, index = 0 }, count) => [cat, mem, number, [...w21(block), ...w14(param), ...w14(index), ...w14(count - 1)]];
const askParam = (p, count = 1) => frame(ACT.ask, ...place(p, count));
function setParam(p, values, bits) {
  const v = [].concat(values), n = Math.ceil(bits / 7), [cat, mem, number, at] = place(p, v.length);
  return frame(ACT.set, cat, mem, number, [...at, ...v.flatMap((x) => Array.from({ length: n }, (_, i) => Math.floor(x / 2 ** (7 * i)) & 127))]);
}
function readParam(raw) {
  const m = parse(raw); if (!m || ![CMD.set, CMD.ask].includes(m.cmd)) return null;
  const b = m.body, count = r14(b, 7) + 1, l = Array.from(b.slice(9));
  const values = (bits) => { const n = Math.ceil(bits / 7); return l.length === n * count ? Array.from({ length: count }, (_, i) => l.slice(n * i, n * (i + 1)).reduce((a, x, k) => a + x * 2 ** (7 * k), 0)) : []; };
  return { ...m, blocks: [r21(b, 0)], param: r14(b, 3), index: r14(b, 5), count, values };
}
export const X = { askParam, setParam, readParam, parse, answer, sets, writeSet, askBulk, control, packet };
