// Kurzweil K1000 family SysEx, read from the unit's own operating system (docs/devices/kurzweil-k1000.md).
//
// Commands:   F0 07 <unit> 64 <command> ... F7      1 = panel buttons, 3 = send objects, 4 = channel and program
// Handshake:  F0 07 <to> 78|79|7A|7B <from> 1 1 01 00 F7   four steps; then the data packets are taken
// Data:       F0 07 <to> 7C <from> <number> <length 14 bits> <packed> <checksum 2 x 7 bits> F7, answered 7E or 7F <from> <number>
// Packed: up to seven bytes with their top bits taken off, then one byte with these, the last byte's lowest.
// Inside a packet: 64 <operation> <type> <id> <size, 4 bytes> <offset, 4 bytes> <data>.

export const MODEL = 0x64;
export const HOST = 0x7e; // the address the unit itself puts on its unasked dumps
export const CMD = { BUTTONS: 1, SCREEN: 2, SEND: 3, CHANNEL: 4 };
export const F = { OPEN: 0x78, SYNC: 0x79, AGREE: 0x7a, READY: 0x7b, DATA: 0x7c, ACK: 0x7e, NAK: 0x7f };
export const OP = { ASK: 0, INFO: 1, READ: 2, BLOCK: 3, NEW: 4, NEWED: 5, WRITE: 6, WRITTEN: 7, DELETE: 8, DELETED: 9 };
export const CHUNK = 116; // data bytes in one packet, as the unit sends them

export const isKurz = (b) => b[0] === 0xf0 && b[1] === 7 && b.length > 5;
const FRAMES = new Set(Object.values(F));

export function pack(data) {
  const out = [];
  for (let i = 0; i < data.length; i += 7) { let top = 0; for (const v of data.slice(i, i + 7)) { out.push(v & 127); top = top << 1 | v >> 7; } out.push(top); }
  return out;
}
export function unpack(b, length) {
  const out = new Uint8Array(length);
  for (let i = 0, p = 0; i < length; i += 7) { const n = Math.min(7, length - i), top = b[p + n]; for (let k = 0; k < n; k++) out[i + k] = b[p + k] | (top >> (n - 1 - k) & 1) << 7; p += n + 1; }
  return out;
}
export function checksum(packed) { let c = 0; for (const v of packed) c = ((c << 1 | c >> 15) + v) & 0xffff; return [c >> 8 & 127, c & 127]; }

export const command = (unit, cmd, ...data) => [0xf0, 7, unit, MODEL, cmd, ...data, 0xf7];
/** Ask for an object as an unasked dump; ram: not when it is in ROM. */
export const askDump = (unit, type, id, ram = 0) => command(unit, CMD.SEND, type >> 7, type & 127, id >> 7, id & 127, ram ? 1 : 0);
export const frame = (to, f, from = HOST) => [0xf0, 7, to, f, from, 1, 1, 1, 0, 0xf7];
/** The four steps that open a conversation. */
export const opening = (to, from = HOST) => [F.OPEN, F.SYNC, F.AGREE, F.READY].map((f) => frame(to, f, from));
export const answer = (to, seq, ok = true, from = HOST) => [0xf0, 7, to, ok ? F.ACK : F.NAK, from, seq & 127, 0xf7];
export function packet(to, seq, data, from = HOST) {
  const p = pack(Array.from(data));
  return [0xf0, 7, to, F.DATA, from, seq & 127, data.length >> 7, data.length & 127, ...p, ...checksum(p), 0xf7];
}
const u32 = (v) => [v >>> 24 & 255, v >>> 16 & 255, v >>> 8 & 255, v & 255];
export const op = (code, type, id, size = 0, offset = 0, data = []) => [MODEL, code, type, id, ...u32(size), ...u32(offset), ...data];

/** Any message of the family, read: {kind: 'command' | 'frame' | 'answer' | 'data' | 'identity', ...}, or null. */
export function parse(raw) {
  if (raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 7 && raw[6] === MODEL) return { kind: 'identity', unit: raw[2], keyboard: raw[7], model: raw[8] };
  if (!isKurz(raw)) return null;
  const unit = raw[2], f = raw[3];
  if (f === MODEL) return { kind: 'command', unit, cmd: raw[4], data: Array.from(raw.slice(5, -1)) };
  if (!FRAMES.has(f)) return null;
  const from = raw[4];
  if (f === F.ACK || f === F.NAK) return { kind: 'answer', unit, from, seq: raw[5], ok: f === F.ACK };
  if (f !== F.DATA) return { kind: 'frame', unit, from, f };
  const length = raw[6] << 7 | raw[7], n = length + Math.ceil(length / 7), p = raw.slice(8, 8 + n), c = checksum(p);
  if (raw.length !== n + 11) return { kind: 'data', unit, from, seq: raw[5], ok: false };
  const d = unpack(p, length), at = (o) => (d[o] << 24 | d[o + 1] << 16 | d[o + 2] << 8 | d[o + 3]) >>> 0;
  return { kind: 'data', unit, from, seq: raw[5], ok: c[0] === raw[8 + n] && c[1] === raw[9 + n], op: d[1], type: d[2], id: d[3], size: length >= 8 ? at(4) : 0, offset: length >= 12 ? at(8) : 0, data: d.slice(12), bytes: d };
}

/** An object as messages the unit takes, the way it dumps one itself. */
export function objectMessages(unit, type, id, bytes, { from = HOST } = {}) {
  const out = opening(unit, from), data = Uint8Array.from(bytes); let seq = 0;
  data[1] = id; // OS 2.1 files it under the ID in the object, OS 5 under the packet's
  out.push(packet(unit, seq++, op(OP.NEW, type, id, data.length), from));
  for (let o = 0; o < data.length; o += CHUNK) { const part = data.slice(o, o + CHUNK); out.push(packet(unit, seq++, op(OP.WRITE, type, id, part.length, o, Array.from(part)), from)); }
  out.push(packet(unit, seq++, op(OP.WRITE, type, id, 0, 0), from));
  return out;
}
/** Collects dumps: feed(raw) gives {type, id, data} when an object is complete, else null. */
export function collector() {
  let cur = null;
  return (raw) => {
    const m = parse(raw);
    if (m?.kind === 'frame' && m.f === F.OPEN) { cur = null; return null; }
    if (m?.kind !== 'data' || !m.ok) return null;
    if (m.op === OP.NEW) { cur = { type: m.type, id: m.id, data: new Uint8Array(m.size), got: 0, msgs: [raw] }; return null; }
    if (!cur || m.op !== OP.WRITE || m.type !== cur.type || m.id !== cur.id) return null;
    cur.msgs.push(raw);
    if (!m.size) { const o = cur; cur = null; return o.got >= o.data.length ? o : null; }
    if (m.offset + m.size <= cur.data.length) { cur.data.set(m.data.slice(0, m.size), m.offset); cur.got += m.size; }
    return null;
  };
}
