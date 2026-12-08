// Yamaha TG33 bulk data <-> the OS's own RAM layout (docs/devices/yamaha-tg33-handoff.md, re/tg33).
//
// Every TG33 bulk is "F0 43 0n 7E <count hi lo (7-bit)> 'LM  0012' <type 2> <data> <checksum> F7"; the checksum is
// the two's complement of the 7-bit sum of the header and data. The data is the RAM structure written out byte by
// byte: a byte whose bit is set in the OS's table (ic3 at B8000 for a voice, B8038 for a multi: one bit per RAM
// byte) goes as two bytes, its top bit then its low 7 bits (OS 1.05 serializer at B8EE2 / B8F9A). Found in the
// firmware and checked against the user's unit: every dump read back decodes to exactly the RAM size.
//
//   voice   444 RAM bytes, 587 in a bulk (VE: the edit buffer; VC: the 64 internal voices, 16 blocks of 4 in one
//           message, the first block with the header, the others a count of 92Ch and their checksum)
//   multi   176 RAM bytes, 208 in a bulk (ME: the edit buffer, Multi mode only; MU: the 16 multis)
//   system  6 RAM bytes (47A0C-47A11), 9 in a bulk (SY)

const bits = (words, size) => Array.from({ length: size }, (_, i) => !!((words[i >> 4] >> (i & 15)) & 1));

// One bit per RAM byte: sent as two bytes
export const VOICE_TWO = bits([0x0000, 0xeb40, 0x00e0, 0xe43b, 0x0e40, 0x83a0, 0xec03, 0x0390, 0x0039, 0x9249, 0x4924, 0x2492, 0x9249, 0x4924,
  0x2492, 0x9249, 0x4924, 0x2492, 0x9249, 0x4924, 0x2492, 0x9249, 0x4924, 0x2492, 0x9249, 0x4924, 0x2492, 0x0249], 444);
export const MULTI_TWO = bits([0x0000, 0x0000, 0x6030, 0x80c0, 0x0301, 0x0c06, 0x3018, 0xc060, 0x0180, 0x0603, 0x180c], 176);
// the system bulk (OS B88F0): 47A0C one byte, 47A0D two, 47A0E one, 47A0F one, 47A10 two, 47A11 two
export const SYSTEM_TWO = [false, true, false, false, true, true];

export const VOICE_SIZE = 444;
export const MULTI_SIZE = 176;
export const SYSTEM_SIZE = 6;
const sizeOf = (two) => two.reduce((n, t) => n + (t ? 2 : 1), 0);
export const VOICE_BULK = sizeOf(VOICE_TWO); // 587
export const MULTI_BULK = sizeOf(MULTI_TWO); // 208

/** RAM bytes -> bulk bytes. */
export function pack(ram, two) {
  const out = [];
  two.forEach((t, i) => { const b = ram[i] & 0xff; if (t) out.push(b >> 7, b & 0x7f); else out.push(b & 0x7f); });
  return out;
}

/** Bulk bytes (from offset `at`) -> RAM bytes. */
export function unpack(bytes, two, at = 0) {
  const out = new Uint8Array(two.length);
  let p = at;
  two.forEach((t, i) => { if (t) { out[i] = ((bytes[p] & 1) << 7) | (bytes[p + 1] & 0x7f); p += 2; } else { out[i] = bytes[p++] & 0x7f; } });
  return out;
}

export const HEADER = (type) => [...'LM  0012'].map((c) => c.charCodeAt(0)).concat([type.charCodeAt(0), type.charCodeAt(1)]);
const checksum = (body) => (-body.reduce((a, b) => a + b, 0)) & 0x7f;
const count = (n) => [(n >> 7) & 0x7f, n & 0x7f];

/** A bulk message of one block: type 'VE' / 'ME' / 'SY' / 'MU' and its data bytes; dev 0-15. */
export function bulk(type, data, dev = 0) {
  const body = [...HEADER(type), ...data];
  return [0xf0, 0x43, dev & 0x0f, 0x7e, ...count(body.length), ...body, checksum(body), 0xf7];
}

/** The 64-voice bank (VC): 16 blocks of 4 voices in one message. */
export function bankMessage(voices, dev = 0) {
  const out = [0xf0, 0x43, dev & 0x0f, 0x7e];
  for (let b = 0; b < 16; b++) {
    const data = voices.slice(b * 4, b * 4 + 4).flatMap((v) => pack(v, VOICE_TWO));
    const body = b === 0 ? [...HEADER('VC'), ...data] : data;
    out.push(...count(body.length), ...body, checksum(body));
  }
  out.push(0xf7);
  return out;
}

/** A request: 'VE' 'VC' 'ME' 'MU' 'SY'. */
export const request = (type, dev = 0) => [0xf0, 0x43, 0x20 | (dev & 0x0f), 0x7e, ...HEADER(type), 0xf7];

/** The type of a TG33 bulk message ('VE'...), or null. */
export function bulkType(raw) {
  if (!raw || raw[0] !== 0xf0 || raw[1] !== 0x43 || (raw[2] & 0xf0) !== 0 || raw[3] !== 0x7e || raw.length < 18) return null;
  const h = String.fromCharCode(...raw.slice(6, 14));
  return h === 'LM  0012' ? String.fromCharCode(raw[14], raw[15]) : null;
}

/** The blocks of a bulk message: [{count, body (Uint8Array), ok}]. */
export function blocks(raw) {
  const out = [];
  let p = 4;
  while (p + 2 < raw.length && raw[p] !== 0xf7) {
    const n = (raw[p] << 7) | raw[p + 1];
    const body = raw.slice(p + 2, p + 2 + n);
    out.push({ count: n, body: Uint8Array.from(body), ok: checksum(Array.from(body)) === raw[p + 2 + n] });
    p += 2 + n + 1;
  }
  return out;
}

/** Decode: VE -> one voice, VC -> 64 voices, ME -> one multi, MU -> 16 multis, SY -> the system. */
export function decode(raw) {
  const type = bulkType(raw);
  if (!type) return null;
  const bl = blocks(raw);
  if (!bl.length) return null;
  const data = (i) => (i === 0 ? bl[0].body.subarray(10) : bl[i].body);
  switch (type) {
    case 'VE': return { type, voice: unpack(data(0), VOICE_TWO) };
    case 'VC': return { type, voices: bl.flatMap((_, i) => [0, 1, 2, 3].map((k) => unpack(data(i), VOICE_TWO, k * VOICE_BULK))) };
    case 'ME': return { type, multi: unpack(data(0), MULTI_TWO) };
    case 'MU': return { type, multis: Array.from({ length: 16 }, (_, k) => unpack(data(0), MULTI_TWO, k * MULTI_BULK)) };
    case 'SY': return { type, system: unpack(data(0), SYSTEM_TWO) };
    default: return { type };
  }
}
