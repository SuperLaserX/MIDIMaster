// The SysEx protocol of the Nords from the Electro 3 on (Electro 3 / 3 HP / 4, Stage 2, Wave): F0 33 id model service 1
// message ..., CRC, F7. Service 8 holds the programs: 0 send all controllers, 1 ask for the edited program, 2 that
// program, 3 ask for a stored one, 4 a stored one; service 7 message 0 asks for the OS version. The CRC is the top seven
// bits of a CRC-16 (1021, start FFFF) over all that goes before it. A program travels as [bank, number, x,
// format, 32 letters], then its bits, seven to a byte, highest first.
export const SERVICE = 8, SYSTEM = 7;
export const CONTROLLERS = 0, ASK_EDIT = 1, EDIT = 2, ASK_STORED = 3, STORED = 4;

export function crc(bytes) {
  let c = 0xffff;
  for (const b of bytes) { c ^= b << 8; for (let i = 0; i < 8; i++) c = (c & 0x8000 ? (c << 1) ^ 0x1021 : c << 1) & 0xffff; }
  return c >> 9;
}
export const message = (id, model, service, msg, data = [], version = 1) => { const m = [0xf0, 0x33, id, model, service, version, msg, ...data]; return [...m, crc(m), 0xf7]; };
export const crcOk = (m) => m[m.length - 1] === 0xf7 && m.length > 8 && crc(Array.from(m).slice(0, -2)) === m[m.length - 2];

/** Bytes to seven-bit groups and back; the bits left over at the end are zero in every program and are not sent. */
export function toSeven(d) {
  const o = [];
  for (let i = 0; i + 7 <= d.length * 8; i += 7) { let v = 0; for (let k = i; k < i + 7; k++) v = v * 2 + ((d[k >> 3] >> (7 - (k & 7))) & 1); o.push(v); }
  return o;
}
export function fromSeven(s, size) {
  const d = new Uint8Array(size);
  for (let i = 0; i < s.length * 7 && i < size * 8; i++) if ((s[Math.floor(i / 7)] >> (6 - (i % 7))) & 1) d[i >> 3] |= 128 >> (i & 7);
  return d;
}

export const NAME = 32;
/** The parts of a program message, or null: {stored, bank, number, kind, format, name (32 bytes), bits}. */
export function readProgram(m, model) {
  if (m[0] !== 0xf0 || m[1] !== 0x33 || m[3] !== model || m[4] !== SERVICE || (m[6] !== EDIT && m[6] !== STORED)) return null;
  const a = Array.from(m);
  return a.length < 11 + NAME + 2 ? null : { stored: m[6] === STORED, bank: a[7], number: a[8], kind: a[9], format: a[10], name: a.slice(11, 11 + NAME), bits: a.slice(11 + NAME, -2) };
}
