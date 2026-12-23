// Yamaha SY35 bulk data <-> the unit's own RAM layout (docs/devices/yamaha-sy35.md). The SY35 has two bulks, both
// headed 'PK  2203' (its RAM is marked 'SY22', the model before it):
//
//   AE  the voice being edited: F0 43 0n 7E cc cc 'PK  2203AE' <574 bytes> cs F7        (592 bytes)
//   VM  the whole memory, 64 voices and 16 multis, in one message of 17 blocks: 16 blocks of 4 voices (the first with
//       the header 'PK  2203VM'), then the 16 multis; each block has its count (7 + 7 bits) and checksum  (38 306 bytes)
//
// Requests: F0 43 2n 7E 'PK  2203' AE|VM F7. There is no parameter change and no bulk of the settings. A byte of RAM
// goes as its low 7 bits, or as two bytes (its top bit, then the low 7) where the OS's own table says so (IC7 928Ch for
// a voice, 92C2h for a multi). The last byte of a voice and of a multi is the unit's own check: the bytes add up to 0.

export const VOICE_SIZE = 428;
export const MULTI_SIZE = 68;
export const MEMORY_SIZE = 64 * VOICE_SIZE + 16 * MULTI_SIZE;
export const multiAt = (i) => 64 * VOICE_SIZE + i * MULTI_SIZE;

const flags = (size, list) => { const s = new Set(list); return Array.from({ length: size }, (_, i) => s.has(i)); };
const run = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
// the common bytes and the elements; then the time of every vector step (each third byte from 7Eh) and the check byte
export const VOICE_TWO = flags(VOICE_SIZE, [
  0x00, 0x0a, 0x0c, 0x0e, 0x0f, 0x11, 0x13, 0x14, 0x15, 0x1b, 0x1c, 0x1d, 0x24, 0x25, 0x27, 0x28, 0x29, 0x2e, 0x31, 0x32, 0x33, 0x3a,
  0x3d, 0x3e, 0x3f, 0x47, 0x49, 0x4a, 0x4b, 0x51, 0x52, 0x53, 0x5a, 0x5b, 0x5d, 0x5e, 0x5f, 0x64, 0x67, 0x68, 0x69, 0x70, 0x73, 0x74, 0x75,
  ...Array.from({ length: 100 }, (_, i) => 0x7e + 3 * i), 0x1ab,
]);
export const MULTI_TWO = flags(MULTI_SIZE, [0x00, ...run(0x22, 0x29), ...run(0x32, 0x41), 0x43]);
const sizeOf = (two) => two.length + two.filter(Boolean).length;
export const VOICE_BULK = sizeOf(VOICE_TWO); // 574
export const MULTI_BULK = sizeOf(MULTI_TWO); // 94
export const AE_LENGTH = VOICE_BULK + 18; // 592
export const VM_LENGTH = 38306;

/** The check byte of a voice or multi set (its last byte: all of them add up to 0), as the unit does when it stores one. */
export function checked(d) {
  const out = Uint8Array.from(d);
  out[out.length - 1] = -out.subarray(0, out.length - 1).reduce((a, b) => a + b, 0) & 0xff;
  return out;
}

/** RAM bytes -> bulk bytes. */
export function pack(ram, two) {
  const out = [];
  two.forEach((t, i) => { const b = ram[i] & 0xff; if (t) out.push(b >> 7); out.push(b & 0x7f); });
  return out;
}
/** Bulk bytes (from offset `at`) -> RAM bytes. */
export function unpack(bytes, two, at = 0) {
  const out = new Uint8Array(two.length);
  let p = at;
  two.forEach((t, i) => { const top = t ? (bytes[p++] & 1) << 7 : 0; out[i] = top | (bytes[p++] & 0x7f); });
  return out;
}

const HEADER = (type) => [...`PK  2203${type}`].map((c) => c.charCodeAt(0));
const checksum = (body) => -body.reduce((a, b) => a + b, 0) & 0x7f;
const block = (body) => [(body.length >> 7) & 0x7f, body.length & 0x7f, ...body, checksum(body)];
const start = (dev) => [0xf0, 0x43, dev & 0x0f, 0x7e];

/** The voice being edited (AE). */
export const voiceMessage = (d, dev = 0) => [...start(dev), ...block([...HEADER('AE'), ...pack(checked(d), VOICE_TWO)]), 0xf7];

/** The whole memory (VM): `mem` = 64 voices, then 16 multis, as the RAM holds them (what goes into it: checked()). */
export function memoryMessage(mem, dev = 0) {
  const out = start(dev);
  const add = (body) => { for (const b of block(body)) out.push(b); };
  for (let b = 0; b < 16; b++) {
    const body = [];
    for (let k = 0; k < 4; k++) body.push(...pack(voiceIn(mem, b * 4 + k), VOICE_TWO));
    add(b ? body : [...HEADER('VM'), ...body]);
  }
  add(Array.from({ length: 16 }, (_, i) => pack(multiIn(mem, i), MULTI_TWO)).flat());
  out.push(0xf7);
  return out;
}
export const voiceIn = (mem, i) => mem.slice(i * VOICE_SIZE, (i + 1) * VOICE_SIZE);
export const multiIn = (mem, i) => mem.slice(multiAt(i), multiAt(i + 1));
export const joinMemory = (voices, multis) => {
  const mem = new Uint8Array(MEMORY_SIZE);
  voices.forEach((v, i) => mem.set(v, i * VOICE_SIZE));
  multis.forEach((m, i) => mem.set(m, multiAt(i)));
  return mem;
};

/** A request: 'AE' or 'VM'. */
export const request = (type, dev = 0) => [0xf0, 0x43, 0x20 | (dev & 0x0f), 0x7e, ...HEADER(type), 0xf7];

const header = (raw, at) => String.fromCharCode(...raw.slice(at, at + 10));
/** 'AE' or 'VM' for a bulk of the SY35 (or SY22), 'request' for a request, else null. */
export function kind(raw) {
  if (!raw || raw[0] !== 0xf0 || raw[1] !== 0x43 || raw[3] !== 0x7e) return null;
  if ((raw[2] & 0xf0) === 0x20) return /^PK {2}2203(AE|VM)$/.test(header(raw, 4)) && raw.length === 15 ? 'request' : null;
  if (raw[2] & 0xf0) return null;
  const h = header(raw, 6);
  if (h === 'PK  2203AE') return raw.length === AE_LENGTH ? 'AE' : null;
  return h === 'PK  2203VM' && raw.length === VM_LENGTH ? 'VM' : null;
}

/** What a bulk holds: {kind: 'AE', voice, ok} or {kind: 'VM', memory, ok}; ok: every checksum fits. */
export function decode(raw) {
  const k = kind(raw);
  if (k !== 'AE' && k !== 'VM') return null;
  const bodies = [];
  let p = 4, ok = true;
  while (p + 3 < raw.length) {
    const n = (raw[p] << 7) | raw[p + 1];
    const body = raw.slice(p + 2, p + 2 + n);
    if (!n || body.length < n || checksum(Array.from(body)) !== raw[p + 2 + n]) ok = false;
    bodies.push(body);
    p += n + 3;
  }
  bodies[0] = bodies[0].slice(10);
  if (k === 'AE') return { kind: k, voice: unpack(bodies[0], VOICE_TWO), ok };
  if (bodies.length !== 17) return { kind: k, memory: null, ok: false };
  const voices = bodies.slice(0, 16).flatMap((b) => [0, 1, 2, 3].map((i) => unpack(b, VOICE_TWO, i * VOICE_BULK)));
  const multis = Array.from({ length: 16 }, (_, i) => unpack(bodies[16], MULTI_TWO, i * MULTI_BULK));
  return { kind: k, memory: joinMemory(voices, multis), ok };
}

/** The SY35 answers AE for a preset voice with every byte full: there is no voice in it. */
export const isEmptyVoice = (d) => d.subarray(0, 0x1ab).every((v, i) => v === (VOICE_TWO[i] ? 0xff : 0x7f));
