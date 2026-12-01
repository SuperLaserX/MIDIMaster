// Yamaha EX family (EX5, EX5R, EX7) SysEx: bulk dumps, dump requests, parameter changes and the 7-to-8
// packing of the voice and performance bulks. docs/devices/yamaha-ex5.md ("Protocol").
//
// Model IDs: 5Bh (voices, performances, remote switches) and 57h (the VL element, shared with Yamaha's
// VL70-m format; js/devices/defs/yamaha-vl.js).
//   bulk dump      F0 43 0n id bh bl ah am al dd.. cc F7   (bh bl: 7-bit byte count of dd; cc: count + address +
//                                                           data + cc = 0 mod 128)
//   dump request   F0 43 2n id ah am al F7                  (3n is taken too: the receiver at 2C80BC)
//   parameter      F0 43 1n id ah am al dd.. F7             (2 data bytes for common values, 3 for element values,
//                                                           1 or 2 for VL values: 7 bits each, high first)
// Voice (40 00 00, 5b 00 nn) and performance (10 00 00, 3p 00 00, 11 00 nn) bulks are packed: every 7 bytes
// are followed by a byte holding their top bits (bit j = byte j). The VL bulk (20 00 00, 31 00 nn) is not.
// The unit's own answer for a voice of four elements (764 bytes, 110 groups) says 880 bytes but carries
// 879: the last group's top-bit byte is left out (only padding there). parseExBulk accepts both.

export const YAMAHA = 0x43;
export const EX_ID = 0x5b;
export const VL_ID = 0x57;

/** Unpack the 7-to-8 packing: bytes in groups of up to 7, each group followed by its top bits. */
export function unpack7(d) {
  const out = [];
  for (let i = 0; i < d.length; i += 8) {
    const n = Math.min(8, d.length - i);
    if (n < 2) break;
    const msb = d[i + n - 1];
    for (let j = 0; j < n - 1; j++) out.push((d[i + j] & 0x7f) | ((msb >> j) & 1 ? 0x80 : 0));
  }
  return Uint8Array.from(out);
}

/** Pack 8-bit data into 7-bit groups (padded with zeros to a multiple of 7 bytes). */
export function pack7(u) {
  const out = [];
  for (let i = 0; i < u.length; i += 7) {
    let msb = 0;
    for (let j = 0; j < 7; j++) {
      const b = u[i + j] ?? 0;
      out.push(b & 0x7f);
      msb |= ((b >> 7) & 1) << j;
    }
    out.push(msb);
  }
  return out;
}

export const checksum = (bytes) => (0x80 - (bytes.reduce((s, b) => s + b, 0) & 0x7f)) & 0x7f;

/** A bulk dump of raw 7-bit data (dd) at address [ah, am, al]. */
export function exBulk(dev, id, addr, data) {
  const n = data.length;
  const body = [(n >> 7) & 0x7f, n & 0x7f, ...addr, ...data];
  return [0xf0, YAMAHA, dev & 0x0f, id, ...body, checksum(body), 0xf7];
}

/** A packed bulk (voice, performance) of 8-bit data. */
export const exPackedBulk = (dev, id, addr, data) => exBulk(dev, id, addr, pack7(data));

export const exRequest = (dev, id, addr) => [0xf0, YAMAHA, 0x20 | (dev & 0x0f), id, ...addr, 0xf7];

/** A parameter change: value split into `bytes` 7-bit bytes, high first. */
export function exParam(dev, id, addr, value, bytes) {
  const d = [];
  for (let k = bytes - 1; k >= 0; k--) d.push((value >> (7 * k)) & 0x7f);
  return [0xf0, YAMAHA, 0x10 | (dev & 0x0f), id, ...addr, ...d, 0xf7];
}

/** Remote switch (Table 16): a panel key pressed (on) and released (off) through 0A 00 nn. */
export const exRemoteKey = (dev, key) => [exParam(dev, EX_ID, [0x0a, 0x00, key], 1, 1), exParam(dev, EX_ID, [0x0a, 0x00, key], 0, 1)];

export const isEx = (raw, id) => raw?.length > 4 && raw[0] === 0xf0 && raw[1] === YAMAHA && (id === undefined || raw[3] === id);

/**
 * A bulk dump: {dev, id, addr: [ah, am, al], count, raw (the 7-bit data), ok}. `ok` is the checksum; the
 * count may be one more than the data (the four-element voice, above).
 */
export function parseExBulk(raw) {
  if (!raw || raw.length < 11 || raw[0] !== 0xf0 || raw[1] !== YAMAHA || (raw[2] & 0xf0) !== 0 || raw[raw.length - 1] !== 0xf7) return null;
  if (raw[3] !== EX_ID && raw[3] !== VL_ID) return null;
  const count = raw[4] * 128 + raw[5];
  const data = raw.slice(9, raw.length - 2);
  let sum = 0;
  for (let i = 4; i < raw.length - 1; i++) sum += raw[i];
  const ok = (sum & 0x7f) === 0 && (data.length === count || data.length === count - 1);
  return { dev: raw[2] & 0x0f, id: raw[3], addr: [raw[6], raw[7], raw[8]], count, raw: Uint8Array.from(data), ok };
}

export function parseExParam(raw) {
  if (!raw || raw.length < 9 || raw[0] !== 0xf0 || raw[1] !== YAMAHA || (raw[2] & 0xf0) !== 0x10 || raw[raw.length - 1] !== 0xf7) return null;
  const d = raw.slice(7, raw.length - 1);
  let value = 0;
  for (const b of d) value = value * 128 + b;
  return { dev: raw[2] & 0x0f, id: raw[3], addr: [raw[4], raw[5], raw[6]], bytes: d.length, value };
}

export const isExRequest = (raw) => raw?.length === 8 && raw[0] === 0xf0 && raw[1] === YAMAHA && (raw[2] & 0xe0) === 0x20 && (raw[3] === EX_ID || raw[3] === VL_ID);
