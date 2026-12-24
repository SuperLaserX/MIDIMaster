// Elektron Machinedrum: the dumps of its OS 1.63 (kit 52h, pattern 67h, song 69h, global 50h) as plain byte images and
// back. A dump: F0 00 20 3C 02 00 id version revision slot data.. sum sum length length F7. The sum is of slot and
// data; the length counts from the slot to the sum. Blocks of 8-bit data go eight bytes for seven, the high bits first.
// Facts and offsets: docs/devices/elektron-machinedrum.md.
export const HEAD = [0xf0, 0x00, 0x20, 0x3c, 0x02, 0x00];
export const ID = { global: 0x50, kit: 0x52, pattern: 0x67, song: 0x69 };
export const VERSION = { global: 6, kit: 4, pattern: 3, song: 2 };
const NAMES = Object.fromEntries(Object.entries(ID).map(([k, v]) => [v, k]));
export const COUNT = { global: 8, kit: 64, pattern: 128, song: 32 };

export const isUnit = (m) => m.length > 7 && HEAD.every((v, i) => (i === 5 ? true : m[i] === v));
export const msg = (...bytes) => [...HEAD, ...bytes, 0xf7];
export const kindOf = (m) => (isUnit(m) ? NAMES[m[6]] ?? null : null);

/** 8-bit bytes as groups of up to seven with their high bits in front. */
export function pack(d) {
  const out = [];
  for (let i = 0; i < d.length; i += 7) {
    const g = d.slice(i, i + 7);
    let hi = 0;
    g.forEach((v, k) => { if (v & 0x80) hi |= 0x40 >> k; });
    out.push(hi, ...Array.from(g, (v) => v & 0x7f));
  }
  return out;
}
export const packedSize = (n) => n + Math.ceil(n / 7);
/** n bytes from m at `at` (pack turned round). */
export function unpack(m, at, n) {
  const out = new Uint8Array(n);
  for (let i = 0, p = at; i < n; i += 7) { const hi = m[p++]; for (let k = 0; k < 7 && i + k < n; k++) out[i + k] = (m[p++] & 0x7f) | ((hi << (k + 1)) & 0x80); }
  return out;
}

function wrap(kind, slot, data) {
  const body = [slot & 0x7f, ...data], sum = body.reduce((a, v) => a + v, 0) & 0x3fff, n = body.length + 4;
  return Uint8Array.from([...HEAD, ID[kind], VERSION[kind], kind === 'song' ? 2 : 1, ...body, sum >> 7, sum & 127, (n >> 7) & 127, n & 127, 0xf7]);
}
/** { kind, version, slot, at (first data byte), end (one past the data) } of a dump whose sum and length are right, else null. */
export function parse(m) {
  const kind = kindOf(m), z = m.length;
  if (!kind || z < 16 || m[z - 1] !== 0xf7) return null;
  if (m[z - 3] * 128 + m[z - 2] !== ((z - 10) & 0x3fff)) return null;
  let sum = 0;
  for (let i = 9; i < z - 5; i++) sum += m[i];
  if ((sum & 0x3fff) !== m[z - 5] * 128 + m[z - 4]) return null;
  if (m[9] >= COUNT[kind]) return null;
  return { kind, version: m[7], slot: m[9], at: 10, end: z - 5 };
}

// ---- kit: the unit's own 1120 bytes
export const KIT = { size: 0x460, params: 0x10, level: 0x190, machine: 0x1a0, lfo: 0x1e0, fx: 0x420, trig: 0x440, mute: 0x450 };
export const kitDump = (slot, d) => wrap('kit', slot, [
  ...Array.from(d.slice(0, 0x10), (v) => v & 0x7f), ...d.slice(0x10, 0x1a0),
  ...pack(d.slice(0x1a0, 0x1e0)), ...pack(d.slice(0x1e0, 0x420)), ...d.slice(0x420, 0x440), ...pack(d.slice(0x440, 0x460))]);
export function kitData(m) {
  const p = parse(m);
  if (p?.kind !== 'kit' || p.version !== 4 || p.end - p.at !== 0x1a0 + packedSize(0x40) + packedSize(0x240) + 0x20 + packedSize(0x20)) return null;
  const d = new Uint8Array(KIT.size);
  let i = p.at;
  d.set(m.slice(i, i + 0x1a0)); i += 0x1a0;
  d.set(unpack(m, i, 0x40), 0x1a0); i += packedSize(0x40);
  d.set(unpack(m, i, 0x240), 0x1e0); i += packedSize(0x240);
  d.set(m.slice(i, i + 0x20), 0x420); i += 0x20;
  d.set(unpack(m, i, 0x20), 0x440);
  return d;
}

// ---- global: 16 outputs, the key map of 128, then the bytes as they travel
export const GLOBAL = { size: 163, out: 0, map: 0x10, base: 0x90, knob: 0x91, tempo: 0x92, extended: 0x94, flags: 0x95, local: 0x96, trig: 0x97, prg: 0xa1, mapMode: 0xa2 };
export const globalDump = (slot, d) => wrap('global', slot, [...d.slice(0, 0x10), ...pack(d.slice(0x10, 0x90)), ...Array.from(d.slice(0x90), (v) => v & 0x7f)]);
export function globalData(m) {
  const p = parse(m);
  if (p?.kind !== 'global' || p.version !== 6 || p.end - p.at !== 16 + packedSize(128) + 19) return null;
  const d = new Uint8Array(GLOBAL.size);
  d.set(m.slice(p.at, p.at + 16));
  d.set(unpack(m, p.at + 16, 128), 16);
  d.set(m.slice(p.at + 16 + packedSize(128), p.end), 0x90);
  return d;
}

// ---- pattern: 2198 bytes, the 204 of the accents, slides and swings per track, and on a 64-step unit 2316 for steps 33-64
export const PATTERN = { base: 0x896, extra: 0xcc, more: 0x90c, trig: 0, mask: 0x40, accent: 0x80, slide: 0x84, swing: 0x88, amount: 0x8c, accentAmount: 0x90, length: 0x91, speed: 0x92, scale: 0x93, kit: 0x94, rows: 0x95, locks: 0x96 };
export const SHORT = PATTERN.base + PATTERN.extra, LONG = SHORT + PATTERN.more;
const BLOCKS = [0x40, 0x40, 0x10];
export const patternDump = (slot, d) => {
  const out = [];
  let i = 0;
  for (const n of BLOCKS) { out.push(...pack(d.slice(i, i + n))); i += n; }
  for (; i < 0x96; i++) out.push(d[i] & 0x7f);
  out.push(...pack(d.slice(0x96, 0x896)), ...pack(d.slice(0x896, SHORT)));
  if (d.length >= LONG) out.push(...pack(d.slice(SHORT, LONG)));
  return wrap('pattern', slot, out);
};
export function patternData(m) {
  const p = parse(m);
  if (p?.kind !== 'pattern' || p.version !== 3) return null;
  const short = BLOCKS.reduce((a, n) => a + packedSize(n), 0) + 6 + packedSize(0x800) + packedSize(0xcc), n = p.end - p.at;
  if (n !== short && n !== short + packedSize(0x90c)) return null;
  const d = new Uint8Array(n === short ? SHORT : LONG);
  let i = p.at, o = 0;
  const take = (k) => { d.set(unpack(m, i, k), o); i += packedSize(k); o += k; };
  BLOCKS.forEach(take);
  d.set(m.slice(i, i + 6), o); i += 6; o += 6;
  take(0x800); take(0xcc);
  if (n !== short) take(0x90c);
  return d;
}

// ---- song: the name, then rows of ten bytes, the last one END (first byte FF)
export const ROW = 10, END = [0xff, 0, 0, 0, 0, 0, 0, 0, 0, 0];
export const songDump = (slot, d) => {
  const out = Array.from(d.slice(0, 16), (v) => v & 0x7f);
  for (let i = 16; i + ROW <= d.length; i += ROW) { out.push(...pack(d.slice(i, i + ROW))); if (d[i] === 0xff) break; }
  return wrap('song', slot, out);
};
export function songData(m) {
  const p = parse(m), row = packedSize(ROW);
  if (p?.kind !== 'song' || p.version !== 2 || (p.end - p.at - 16) % row || p.end - p.at < 16 + row) return null;
  const n = (p.end - p.at - 16) / row, d = new Uint8Array(16 + ROW * n);
  d.set(m.slice(p.at, p.at + 16));
  for (let i = 0; i < n; i++) d.set(unpack(m, p.at + 16 + i * row, ROW), 16 + i * ROW);
  return d;
}

export const DECODE = { kit: kitData, global: globalData, pattern: patternData, song: songData };
export const ENCODE = { kit: kitDump, global: globalDump, pattern: patternDump, song: songDump };
export const REQUEST = { global: 0x51, kit: 0x53, pattern: 0x68, song: 0x6a };
/** What the status request 70h and the setting 71h name. */
export const STATUS = { global: 0x01, kit: 0x02, pattern: 0x04, song: 0x08, songMode: 0x10, extended: 0x20 };
