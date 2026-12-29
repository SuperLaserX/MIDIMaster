// Casio digital pianos and keyboards: the messages F0 44 <model> <device> <command> ..., for any model of the scheme.
// First user: the PX-5S (model bytes 17 02, docs/devices/casio-px-5s.md). The XW-P1 has its own (casio-xw-p1-codec.js),
// checked in that unit's OS; packing and checksum are the same and come from there.

import { pack, unpack, check, CMD, SESSION } from './casio-xw-p1-codec.js';

export { pack, unpack, check, CMD, SESSION };
const w14 = (v) => [v & 127, (v >> 7) & 127];
const r14 = (b, i) => b[i] | (b[i + 1] << 7);
const same = (a, b) => ['cat', 'mem', 'number'].every((k) => a[k] === b[k]);

/** The messages of one model. model: its two bytes; packetSize: data bytes in one packet sent to the unit. */
export function casioCodec(model, { packetSize = 128 } = {}) {
  const HEAD = [0xf0, 0x44, ...model], ALL = 0x7f;
  const frame = (cmd, bytes = [], dev = ALL) => Uint8Array.from([...HEAD, dev, cmd, ...bytes, 0xf7]);
  const session = (kind) => frame(CMD.session, [kind]);
  const at = (cat, mem, number) => [cat, mem, ...w14(number)];
  const endSession = (cat = 0, mem = 0, number = 0) => frame(CMD.end, at(cat, mem, number));
  const askBulk = (cat, mem, number) => frame(CMD.askBulk, at(cat, mem, number));
  const setEnd = (cat, mem, number) => frame(CMD.setEnd, at(cat, mem, number));
  function packet(cmd, cat, mem, number, bytes, dev = ALL) {
    const body = [...HEAD.slice(1), dev, cmd, ...at(cat, mem, number), ...w14(bytes.length), ...pack(bytes)];
    return Uint8Array.from([0xf0, ...body, ...check(body), 0xf7]);
  }
  /** A whole set, one way: no answer of the unit is waited for. */
  function writeSet(cat, mem, number, data) {
    const out = [session(SESSION.receive)];
    for (let i = 0; i < data.length; i += packetSize) out.push(packet(CMD.data, cat, mem, number, data.slice(i, i + packetSize)));
    return [...out, setEnd(cat, mem, number), endSession(cat, mem, number)];
  }
  /** What one message is: {dev, cmd, cat, mem, number, data, crc, code, body} or null. */
  function parse(raw) {
    if (!raw || raw.length < 7 || HEAD.some((b, i) => raw[i] !== b) || raw[raw.length - 1] !== 0xf7) return null;
    const b = raw.slice(6, -1), m = { dev: raw[4], cmd: raw[5], body: b };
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
  /** The answer a packet of a handshake waits for (def.answer), or null. */
  function answer(raw) {
    const m = parse(raw);
    if (m?.cmd !== CMD.bulk) return null;
    return m.crc ? frame(CMD.ack, at(m.cat, m.mem, m.number), m.dev) : frame(CMD.error, [2], m.dev);
  }
  /** The whole sets in a list of messages, in order: [{cat, mem, number, data, raws, complete, good}]. */
  function sets(raws) {
    const out = []; let cur = null;
    for (const raw of raws) {
      const m = parse(raw);
      if (!m) { cur = null; continue; }
      if (m.data) {
        if (!cur || !same(cur, m)) { cur = { cat: m.cat, mem: m.mem, number: m.number, data: [], raws: [], complete: false, good: true }; out.push(cur); }
        cur.data.push(...m.data); cur.raws.push(raw); cur.good &&= m.crc;
      } else if (m.cmd === CMD.setEnd && cur && same(cur, m)) { cur.raws.push(raw); cur.complete = true; cur = null; }
    }
    return out.map((s) => ({ ...s, data: Uint8Array.from(s.data) }));
  }
  // ---------------------------------------------------------------- single parameters
  /** place: {cat, mem, number, blocks = [b0, b1, b2, b3], param, index}; the message holds the last block first. */
  const place = ({ cat, mem = 0, number = 0, blocks = [], param, index = 0 }, count) => [cat, mem, ...w14(number), ...[3, 2, 1, 0].flatMap((i) => w14(blocks[i] ?? 0)), ...w14(param), ...w14(index), ...w14(count - 1)];
  const askParam = (p, count = 1) => frame(CMD.ask, place(p, count));
  /** values: one or more numbers of `bits` bits. */
  function setParam(p, values, bits) {
    const v = [].concat(values), n = Math.ceil(bits / 7);
    return frame(CMD.set, [...place(p, v.length), ...v.flatMap((x) => Array.from({ length: n }, (_, i) => Math.floor(x / 2 ** (7 * i)) & 127))]);
  }
  /** A command 0 / 1 message read back: {cmd, cat, mem, number, blocks, param, index, count, values(bits)}. */
  function readParam(raw) {
    const m = parse(raw);
    if (!m || m.cmd > 1 || m.body.length < 18) return null;
    const b = m.body;
    const values = (bits) => { const n = Math.ceil(bits / 7), out = []; for (let i = 18; i + n <= b.length; i += n) { let v = 0; for (let k = n - 1; k >= 0; k--) v = v * 128 + b[i + k]; out.push(v); } return out; };
    return { ...m, blocks: [r14(b, 10), r14(b, 8), r14(b, 6), r14(b, 4)], param: r14(b, 12), index: r14(b, 14), count: r14(b, 16) + 1, values };
  }
  return { HEAD, ALL, frame, session, endSession, askBulk, setEnd, packet, writeSet, parse, answer, sets, askParam, setParam, readParam };
}
