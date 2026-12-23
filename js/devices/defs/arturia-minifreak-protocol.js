// MiniFreak 5.0.1: the messages of its own USB interface (vendor class, interface 0), as its OS reads and writes them
// (docs/devices/arturia-minifreak.md; checked against the OS in tests/arturia-minifreak-link-emu.test.js).
//
// Frame: byte 0 = 10 | channel << 1 (bit 0: a filler byte ends the frame), length (2, little-endian), 0, flags (40: we are
// here), then the content. Channel 0 holds protobuf messages, each answered; channel 1 short packets of parameter changes.
//
// What goes out is built here and nowhere else, and each frame passes `refused` before it is sent. It lets through the few
// messages below and nothing more. NEVER names what the unit also takes and this app must not send.

export const VENDOR = 0x1c75;
export const PRODUCT = 0x0602;
export const PRESET_BYTES = 3424;
export const PLAYING = 0x200; // the number of the sound playing; 0-1FF: the stored presets
export const CHUNK = 210;
export const FILE = { preset: 3, header: 6 };
export const HEADER_BYTES = 128;

/** Messages the unit takes that erase, format, restart, update or calibrate it. None can be built here. */
export const NEVER = [
  'run command (3.1.1.20): fs::rm, fs::format, sys::reboot and any other command',
  'delete a file (3.2.1.13)',
  'write a file by its path (3.2.1.11 with type 0) or any type but a preset',
  'panel parameters (group 7): menu actions such as Preset Erase, Reset Settings, Format FileSystem, Calib Analog, Calib Cutoff, Resonance min / max, VCA min / max / offset, VCA_Offset_Reset',
  'settings that no menu of the unit shows (group 9: 0C, 13-1F, 28, 2F-6F), the panel hardware (1F) among them',
  'the Firmware Updater interface (USB interface 1)',
  'the service SysEx (F0 00 20 6B 09)',
];
/** The settings of the unit's Utility menu: the only ones that are set. */
export const SETTING_IDS = [0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a, 0x0b, 0x0d, 0x0e, 0x0f, 0x11, 0x12, 0x20, 0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x29, 0x2a, 0x2b, 0x2c, 0x2d, 0x2e];
const SOUND_IDS = { 1: [1, 223], 2: [0, 30], 3: [0, 131], 4: [0, 53], 5: [0, 34], 6: [0, 64 * 24 - 1], 8: [0, 383] };
const settable = (id) => { const g = id >> 12, n = id & 0xfff; return g === 9 ? SETTING_IDS.includes(n) : !!SOUND_IDS[g] && n >= SOUND_IDS[g][0] && n <= SOUND_IDS[g][1]; };

// ------------------------------------------------------------------ protobuf, as much as these messages need
const varint = (v) => {
  const out = [];
  if (v < 0) { let x = BigInt.asUintN(64, BigInt(v)); while (x > 127n) { out.push(Number(x & 127n) | 128); x >>= 7n; } out.push(Number(x)); return out; }
  while (v > 127) { out.push((v & 127) | 128); v = Math.floor(v / 128); }
  out.push(v);
  return out;
};
/** A field: a number, or bytes / nested fields (an array). */
const f = (n, v) => (typeof v === 'number' ? [...varint(n << 3), ...varint(v)] : [...varint((n << 3) | 2), ...varint(v.length), ...v]);
/** [[field, value]...]: numbers (their low 32 bits) or bytes; null when it is not protobuf. */
export function decode(b) {
  const out = []; let i = 0;
  const num = () => { let v = 0, s = 0, c; do { if (i >= b.length || s > 63) throw new Error('cut'); c = b[i++]; if (s < 32) v |= (c & 127) << s; s += 7; } while (c > 127); return v >>> 0; };
  try {
    while (i < b.length) {
      const t = num(); const w = t & 7; let v;
      if (w === 0) v = num(); else if (w === 2) { const n = num(); if (i + n > b.length) return null; v = b.subarray(i, i + n); i += n; } else if (w === 5) { v = b.subarray(i, i + 4); i += 4; } else if (w === 1) { v = b.subarray(i, i + 8); i += 8; } else return null;
      out.push([t >>> 3, v]);
    }
  } catch { return null; }
  return out;
}
/** The value at a path of field numbers (the first of each), or undefined. */
export function at(b, ...path) {
  let v = b;
  for (const n of path) { if (!(v instanceof Uint8Array)) return undefined; v = decode(v)?.find((x) => x[0] === n)?.[1]; }
  return v;
}
const all = (b, n) => (b instanceof Uint8Array ? decode(b) ?? [] : []).filter((x) => x[0] === n).map((x) => x[1]);
const int16 = (v) => (v << 16) >> 16;

// ------------------------------------------------------------------ frames
export function frame(channel, content) {
  const out = new Uint8Array(5 + content.length);
  out.set([0x10 | (channel << 1), content.length & 255, content.length >> 8, 0, 0x40]); out.set(content, 5);
  return out;
}
/** Packets of the unit into {channel, content}: feed(bytes) -> the frames now complete. Empty ones (it is there) are left out. */
export class Frames {
  constructor() { this.held = new Uint8Array(0); }
  feed(packet) {
    const b = new Uint8Array(this.held.length + packet.length); b.set(this.held); b.set(packet, this.held.length);
    const out = []; let i = 0;
    while (b.length - i >= 5) {
      const n = b[i + 1] | (b[i + 2] << 8);
      if (b[i] >> 4 !== 1 || b[i + 3] !== 0 || n > 0x400) { i = b.length; break; } // not the start of a frame: wait for the next packet
      const end = i + 5 + n;
      if (end > b.length) break;
      if (n) out.push({ channel: (b[i] >> 1) & 7, content: b.slice(i + 5, end) });
      i = end;
    }
    this.held = b.slice(i);
    return out;
  }
}

// ------------------------------------------------------------------ messages to the unit
const path = (n) => [n & 255, n >> 8];
export const KIND = { app: 1, proto: 4 };
export const M = {
  /** Nothing: tells the unit that we are here. Without one it stops answering after a second. */
  here: () => frame(0, []),
  versions: (id) => frame(0, [...f(1, id), ...f(3, f(1, f(1, f(10, f(1, [...f(1, 1), ...f(2, 1), ...f(3, 15)])))))]),
  read: (id, number, type = FILE.preset, length = PRESET_BYTES) => frame(0, [...f(1, id), ...f(3, f(2, f(1, f(12, [...f(1, path(number)), ...f(2, type), ...f(3, 0), ...f(4, length), ...f(5, 1)]))))]),
  /** One part of a preset; the unit keeps the parts in its memory and stores them when the last one has come. */
  write: (id, number, first, part) => frame(0, [...f(1, id), ...f(3, f(2, f(1, f(11, [...f(1, path(number)), ...f(2, FILE.preset), ...f(3, first ? 1 : 0), ...f(4, part), ...f(5, PRESET_BYTES)]))))]),
  get: (id, ids) => frame(0, [...f(1, id), ...f(4, f(1, f(12, ids.flatMap((x) => f(1, f(1, x))))))]),
  set: (id, list) => frame(0, [...f(1, id), ...f(4, f(1, f(13, list.flatMap(([x, v]) => f(1, [...f(1, f(1, x)), ...f(3, f(4, v))])))))]),
};
export const PER_MESSAGE = 4; // parameters in one get or set

/** Why a frame must not be sent, or null: only the messages above pass, with nothing else in them. */
export function refused(b) {
  if (!(b instanceof Uint8Array) || b.length < 5 || b[0] !== 0x10 || b[3] || b[4] !== 0x40) return 'not a frame of this app';
  const c = b.subarray(5);
  if (c.length !== (b[1] | (b[2] << 8))) return 'wrong length';
  if (!c.length) return null;
  const fields = (x, ...allowed) => { const d = x instanceof Uint8Array ? decode(x) : null; return d && d.length && d.every(([n]) => allowed.includes(n)) ? d : null; };
  const one = (x, n) => { const d = fields(x, n); return d?.length === 1 ? d[0][1] : null; };
  const root = fields(c, 1, 3, 4);
  if (!root || root.length !== 2 || root[0][0] !== 1) return 'unknown message';
  const [what, body] = root[1];
  if (what === 3) {
    const part = fields(body, 1, 2);
    if (part?.length !== 1) return 'unknown message';
    const op = decode(one(part[0][1], 1) ?? new Uint8Array(0));
    if (op?.length !== 1) return 'unknown message';
    const [n, v] = op[0];
    if (part[0][0] === 1) return n === 10 ? null : 'a command';
    if (n !== 11 && n !== 12) return n === 13 ? 'a delete' : 'an unknown file message';
    const p = at(v, 1), type = at(v, 2), number = p?.length === 2 ? p[0] | (p[1] << 8) : -1;
    if (number < 0 || number > PLAYING) return 'a file that is not a preset';
    if (n === 12) return type === FILE.preset || type === FILE.header ? null : 'a file that is not a preset';
    return type === FILE.preset && at(v, 5) === PRESET_BYTES && at(v, 4)?.length <= CHUNK ? null : 'a file that is not a preset';
  }
  const op = decode(one(body, 1) ?? new Uint8Array(0));
  if (op?.length !== 1) return 'unknown message';
  const [n, v] = op[0];
  if (n === 12) return null;
  if (n !== 13) return 'unknown message';
  const list = all(v, 1);
  return list.length && list.length <= PER_MESSAGE && list.every((x) => settable(at(x, 1, 1) ?? 0)) ? null : 'a parameter that is not a sound\'s or a setting of the menu';
}

// ------------------------------------------------------------------ messages from the unit
const text = (b) => new TextDecoder().decode(b ?? new Uint8Array(0));
/** What an answer on channel 0 says: {id, kind, ...}; null for others. */
export function answer(c) {
  const id = at(c, 1);
  if (typeof id !== 'number') return null;
  const file = at(c, 3, 2, 2);
  if (file) {
    const status = at(file, 1) ?? 0, d = at(file, 12);
    return d ? { id, kind: 'data', status, data: at(d, 1) ?? new Uint8Array(0), offset: at(d, 2) ?? 0, total: at(d, 3) ?? 0 } : { id, kind: 'done', status, error: at(file, 2) };
  }
  const system = at(c, 3, 1, 2);
  if (system) return { id, kind: 'versions', texts: strings(system) };
  const got = at(c, 4, 2, 12);
  if (got) return { id, kind: 'values', values: all(got, 1).map((x) => ({ id: at(x, 1, 1), ok: at(x, 2) === 1, value: int16(at(x, 3, 4) ?? 0) })) };
  return at(c, 4, 2) ? { id, kind: 'done', status: 0 } : { id, kind: 'other' };
}
function strings(b, out = []) {
  for (const [, v] of decode(b) ?? []) { if (!(v instanceof Uint8Array)) continue; if (v.length > 5 && v.every((x) => x >= 32 && x < 127) && /: /.test(text(v))) out.push(text(v)); else strings(v, out); }
  return out;
}
/** The parameter changes of a channel 1 packet: [{id, value}]; a text value is a string. */
export function changes(c) {
  if (c.length < 4 || c[2] !== 5) return [];
  const out = []; let i = 4;
  for (let k = 0; k < c[3] && i < c.length; k++) {
    const h = c[i++]; let id;
    if (h >> 4) { id = c[i] | (c[i + 1] << 8) | (c[i + 2] << 16) | (c[i + 3] << 24); i += 4; } else { id = c[i] | (c[i + 1] << 8); i += 2; }
    if ((h & 15) === 0) { if (i + 2 > c.length) break; out.push({ id, value: int16(c[i] | (c[i + 1] << 8)) }); i += 2; } else if ((h & 15) === 1) { if (i + 4 > c.length) break; out.push({ id, value: c[i] | (c[i + 1] << 8) | (c[i + 2] << 16) | (c[i + 3] << 24) }); i += 4; } else {
      const e = c.indexOf(0, i); if (e < 0) break; out.push({ id, value: text(c.subarray(i, e)) }); i = e + 1;
    }
  }
  return out;
}
