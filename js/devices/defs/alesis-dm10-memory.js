// The Alesis DM10's stored memory as its backup carries it (OS 1.00): SysEx packets of 64-byte flash blocks, the unit's file
// system on them, packed files, and what is in them: the setup, the kits and the sequences somebody stored on the unit.
// Pure functions, used by alesis-dm10.js. Read from the OS and checked by running it: the emulated unit takes what
// buildBackup writes and gives it back the same (tools/alesis/emu/check_dm10.mjs). See docs/devices/alesis-dm10.md.
//
// Backup: F0 00 00 0E 2F 04 "V1.00q" 0 "V1.03" 0 F7, a packet 05 for each used block, 06 with their number.
// Block:  a 32-bit word (type 0-3, file 4-11, place in the file 12-23, bytes used 24-29, state 30-31) and 60 bytes.
// File:   parts of up to 2048 bytes: packed size, size, CRC-32 of both, packed data; then a byte that makes the sum FFh.
export const HDR = [0xf0, 0x00, 0x00, 0x0e, 0x2f];
export const KITS = 200, SEQUENCES = 100;
export const KIT_SIZE = 2992, NAME = 13, KIT_FILE = 1 + NAME + KIT_SIZE, SETUP_SIZE = 268;
export const TRIGGERS_AT = 0x44, TRIGGERS_SIZE = 188; // the part of the setup message 08 carries
const T_SETUP = 1, T_SEQ = 2, T_KIT = 4;
const BLOCKS = 32768, BLOCK = 60, PART = 2048, FILE_BLOCKS = 4096;
const DRUM_COUNT_AT = 0x22, EVENT = 10;

// ---------------------------------------------------------------- SysEx
/** This unit's messages (31h: the same OS's other model). */
export const isUnit = (r) => r?.[0] === 0xf0 && r[1] === 0 && r[2] === 0 && r[3] === 0x0e && (r[4] === 0x2f || r[4] === 0x31) && r.length >= 7 && r[r.length - 1] === 0xf7;
/** Up to 7 bytes go as a byte of their top bits (the first byte's in bit 6) and their low bits. */
export function pack(data) {
  const o = [];
  for (let i = 0; i < data.length; i += 7) {
    const g = Array.from(data.slice(i, i + 7));
    o.push(g.reduce((a, b, j) => a | ((b >> 7) << (6 - j)), 0), ...g.map((b) => b & 0x7f));
  }
  return o;
}
export function unpack(raw) {
  const o = [];
  for (let i = 0; i < raw.length; i += 8) for (let j = 1; j < 8 && i + j < raw.length; j++) o.push(raw[i + j] | (((raw[i] >> (7 - j)) & 1) << 7));
  return Uint8Array.from(o);
}
const sum = (d) => { let s = 0; for (const b of d) s += b; return s & 0xff; };
export const isStart = (r) => isUnit(r) && r[5] === 0x04;
export const isPacket = (r) => isUnit(r) && r[5] === 0x05 && r.length === 87;
export const isEnd = (r) => isUnit(r) && r[5] === 0x06;
export const isBackup = (r) => isStart(r) || isPacket(r) || isEnd(r);
export const isTriggers = (r) => isUnit(r) && r[5] === 0x08 && r.length === 7 + 188 + Math.ceil(188 / 7);
export const triggersMessage = (setup) => [...HDR, 0x08, ...pack(setup.slice(TRIGGERS_AT, TRIGGERS_AT + TRIGGERS_SIZE)), 0xf7];
export const triggersOf = (r) => unpack(r.slice(6, -1)).slice(0, TRIGGERS_SIZE);

/** A file or stream of bytes as its messages. */
export function split(bytes) {
  const out = []; let s = -1;
  for (let i = 0; i < bytes.length; i++) { if (bytes[i] === 0xf0) s = i; else if (bytes[i] === 0xf7 && s >= 0) { out.push(Uint8Array.from(bytes.slice(s, i + 1))); s = -1; } }
  return out;
}

// ---------------------------------------------------------------- packing of a file's parts
const CRC = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; return c >>> 0; });
export function crc32(d) { let c = 0xffffffff; for (const b of d) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

export function depack(s, size) {
  const o = new Uint8Array(size); let p = 0, n = 0, tag = 0, left = 0;
  const byte = () => { if (p >= s.length) throw new Error('damaged'); return s[p++]; };
  const bit = () => { if (!left) { tag = byte(); tag |= byte() << 8; left = 16; } left--; const b = (tag >> 15) & 1; tag = (tag << 1) & 0xffff; return b; };
  const gamma = () => { let r = 1; do r = (r << 1) | bit(); while (bit()); return r; };
  if (size) o[n++] = byte();
  while (n < size) {
    if (!bit()) { o[n++] = byte(); continue; }
    const len = gamma() + 2, back = ((gamma() - 2) << 8) + byte() + 1;
    if (back > n || n + len > size) throw new Error('damaged');
    for (let i = 0; i < len; i++, n++) o[n] = o[n - back];
  }
  return o;
}
export function packPart(d) {
  const o = [d[0]]; let tagAt = -1, tag = 0, left = 0;
  const bit = (b) => {
    if (!left) { if (tagAt >= 0) { o[tagAt] = tag & 255; o[tagAt + 1] = tag >> 8; } tagAt = o.length; o.push(0, 0); tag = 0; left = 16; }
    left--; if (b) tag |= 1 << left;
  };
  const gamma = (v) => { const top = 31 - Math.clz32(v); for (let i = top - 1; i >= 0; i--) { bit((v >> i) & 1); bit(i > 0); } };
  const seen = new Map(), key = (i) => d[i] | (d[i + 1] << 8) | (d[i + 2] << 16) | (d[i + 3] << 24);
  const note = (i) => { if (i + 3 < d.length) seen.set(key(i), i); };
  note(0);
  for (let i = 1; i < d.length;) {
    const from = i + 3 < d.length ? seen.get(key(i)) : undefined;
    let len = 0;
    if (from !== undefined) while (i + len < d.length && d[from + len] === d[i + len]) len++;
    note(i);
    if (len >= 4) {
      const back = i - from - 1;
      bit(1); gamma(len - 2); gamma((back >> 8) + 2); o.push(back & 255);
      for (let k = 1; k < len; k++) note(i + k);
      i += len;
    } else { bit(0); o.push(d[i++]); }
  }
  if (tagAt >= 0) { o[tagAt] = tag & 255; o[tagAt + 1] = tag >> 8; }
  return Uint8Array.from(o);
}
const le16 = (v) => [v & 255, (v >> 8) & 255], le32 = (v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, v >>> 24];
const u16 = (d, i) => d[i] | (d[i + 1] << 8), u32 = (d, i) => (d[i] | (d[i + 1] << 8) | (d[i + 2] << 16) | (d[i + 3] << 24)) >>> 0;
function packFile(d) {
  const o = [];
  for (let i = 0; i < d.length; i += PART) { const part = d.slice(i, i + PART), p = packPart(part); o.push(...le16(p.length), ...le16(part.length), ...le32(crc32(p)), ...le32(crc32(part))); for (const b of p) o.push(b); }
  o.push((0xff - sum(o)) & 255);
  return o;
}
function unpackFile(d) {
  if (sum(d) !== 0xff) throw new Error('damaged');
  const o = [];
  for (let i = 0; i + 12 < d.length;) {
    const n = u16(d, i), size = u16(d, i + 2), p = d.slice(i + 12, i + 12 + n);
    if (p.length !== n || size > PART || crc32(p) !== u32(d, i + 4)) throw new Error('damaged');
    const part = depack(p, size);
    if (crc32(part) !== u32(d, i + 8)) throw new Error('damaged');
    for (const b of part) o.push(b);
    i += 12 + n;
  }
  return Uint8Array.from(o);
}

// ---------------------------------------------------------------- names: 8-bit characters; 1Fh is the unit's n with tilde
export const getName = (d, at = 1) => { let t = ''; for (let i = at; i < at + NAME && d[i]; i++) t += d[i] === 0x1f ? 'ñ' : String.fromCharCode(d[i]); return t.trimEnd(); };
export function setName(d, text, at = 1) { const t = Array.from(String(text).slice(0, NAME - 1), (c) => (c === 'ñ' ? 0x1f : c.charCodeAt(0) >= 32 && c.charCodeAt(0) < 127 ? c.charCodeAt(0) : 32)); for (let i = 0; i < NAME; i++) d[at + i] = t[i] ?? 0; return d; }

// ---------------------------------------------------------------- the memory
/** { setup (268 bytes or null), kits [200], sequences [100] (their files, null: the unit's own), other [[type, file, bytes]], versions } */
export const emptyMemory = () => ({ setup: null, kits: Array(KITS).fill(null), sequences: Array(SEQUENCES).fill(null), other: [], versions: ['V1.00q', 'V1.03'] });

/** The messages of a backup (others are skipped) -> memory. Throws when something is missing or damaged. */
export function parseBackup(messages) {
  const files = new Map(), m = emptyMemory(); let start = false, count = null, got = 0;
  for (const r of messages) {
    if (isStart(r)) { start = true; got = 0; count = null; files.clear(); const t = String.fromCharCode(...r.slice(6, -1)).split('\0'); m.versions = [t[0], t[1] ?? '']; }
    else if (isEnd(r)) { count = u16(unpack(r.slice(6, -1)), 0); break; }
    else if (isPacket(r) && start) {
      const p = unpack(r.slice(6, -1)).slice(0, 70);
      if (sum(p) !== 0xff || u16(p, 0) !== got) throw new Error('The backup is damaged or a part is missing.');
      got++;
      const w = u32(p, 6), type = w & 15, id = (w >> 4) & 255;
      if (type === 15 || w >>> 30) continue; // free, or an old copy
      const k = `${type}:${id}`; if (!files.has(k)) files.set(k, []);
      files.get(k)[(w >> 12) & 0xfff] = p.slice(10, 10 + ((w >> 24) & 63));
    }
  }
  if (!start || count === null || count !== got) throw new Error('The backup is not complete.');
  for (const [k, parts] of files) {
    const [type, id] = k.split(':').map(Number);
    let d;
    try { const raw = []; for (let i = 0; i < parts.length; i++) { if (!parts[i]) throw new Error('damaged'); raw.push(...parts[i]); } d = unpackFile(raw); } catch { throw new Error(`The backup is damaged (${type === T_KIT ? `kit ${id}` : type === T_SEQ ? `sequence ${id}` : 'setup'}).`); }
    if (type === T_SETUP && id === 0 && d.length === SETUP_SIZE) m.setup = d;
    else if (type === T_KIT && id < KITS && d.length === KIT_FILE) m.kits[id] = d;
    else if (type === T_SEQ && id < SEQUENCES && isSequence(d)) m.sequences[id] = d;
    else m.other.push([type, id, d]);
  }
  return m;
}
const filesOf = (m) => [...(m.setup ? [[T_SETUP, 0, m.setup]] : []), ...m.kits.flatMap((d, i) => (d ? [[T_KIT, i, d]] : [])), ...m.sequences.flatMap((d, i) => (d ? [[T_SEQ, i, d]] : [])), ...m.other];
const packed = new WeakMap(); // a file is packed once
const packedOf = (d) => { if (!packed.has(d)) packed.set(d, packFile(d)); return packed.get(d); };
/** How many of the unit's 32768 blocks the memory takes. */
export const blocksOf = (m) => filesOf(m).reduce((a, [, , d]) => a + Math.ceil(packedOf(d).length / BLOCK), 0);
/** Memory -> the messages of a complete backup. */
export function buildBackup(m) {
  const text = (t) => [...Array.from(t, (c) => c.charCodeAt(0) & 0x7f), 0];
  const out = [Uint8Array.from([...HDR, 0x04, ...text(m.versions[0]), ...text(m.versions[1]), 0xf7])];
  let n = 0;
  for (const [type, id, d] of filesOf(m)) {
    const raw = packedOf(d);
    if (raw.length > FILE_BLOCKS * BLOCK) throw new Error('One file is too long for the unit.');
    for (let i = 0; i * BLOCK < raw.length; i++, n++) {
      if (n >= BLOCKS) throw new Error('This is more than the memory of the DM10 holds.');
      const part = raw.slice(i * BLOCK, (i + 1) * BLOCK), p = new Uint8Array(70);
      p.set([...le16(n), 0, 0, ...le16(n), ...le32((type | (id << 4) | (i << 12) | (part.length << 24)) >>> 0), ...part]);
      p.fill(0xff, 10 + part.length);
      p[2] = (0xff - sum(p)) & 255;
      out.push(Uint8Array.from([...HDR, 0x05, ...pack(p), 0xf7]));
    }
  }
  out.push(Uint8Array.from([...HDR, 0x06, ...pack(le16(n)), 0xf7]));
  return out;
}

// ---------------------------------------------------------------- sequences
const accompAt = (d) => DRUM_COUNT_AT + 4 + u32(d, DRUM_COUNT_AT) * EVENT;
function isSequence(d) {
  if (d.length < DRUM_COUNT_AT + 8 || d[0] !== 1) return false;
  const a = accompAt(d);
  return a + 4 <= d.length && a + 4 + u32(d, a) * EVENT === d.length;
}
/** { name, beats, unit, bars, loop, tempo, drums, accomp }: events { tick (384 a quarter note), note, vel, pedal, gate (96 a quarter note) },
 * or a pitch wheel move { tick, bend (8192 the middle) }, marked by the top bit of its velocity */
export function decodeSequence(d) {
  const track = (at) => Array.from({ length: u32(d, at) }, (_, i) => { const e = at + 4 + i * EVENT; const tick = u32(d, e); return d[e + 5] & 0x80 ? { tick, bend: u16(d, e + 4) & 0x3fff } : { tick, note: d[e + 4], vel: d[e + 5], pedal: u16(d, e + 6), gate: u16(d, e + 8) }; });
  return { name: getName(d), beats: d[0x0e], unit: d[0x0f], bars: d[0x10], loop: d[0x11], tempo: u16(d, 0x12), drums: track(DRUM_COUNT_AT), accomp: track(accompAt(d)) };
}
export function encodeSequence(s) {
  const head = new Uint8Array(DRUM_COUNT_AT); head[0] = 1;
  setName(head, s.name);
  head.set([s.beats, s.unit, s.bars, s.loop ? 1 : 0, ...le16(s.tempo)], 0x0e);
  const track = (l) => [...le32(l.length), ...[...l].sort((a, b) => a.tick - b.tick).flatMap((e) => [...le32(e.tick), ...(e.bend === undefined ? [e.note & 0x7f, e.vel & 0x7f, ...le16(e.pedal ?? 0), ...le16(e.gate)] : [...le16(0x8000 | (e.bend & 0x3fff)), 0, 0, 0, 0])])];
  return Uint8Array.from([...head, ...track(s.drums), ...track(s.accomp)]);
}
/** Ticks (384 a quarter note) of a sequence's bars. */
export const PPQ = 384;
export const barTicks = (s) => (s.beats * PPQ * 4) / s.unit;
