// The SysEx of Korg's Pa arrangers, as far as the unit takes it: F0 42 3c 60 gg 01 <data packed 7 in 8> F7 (c, gg: the unit takes any c; effects: gg 40 or 41).
// Proven in the emulator with the Pa300's own receiver (docs/devices/korg-pa300.md). First two data bytes: type and version.
//   14 02 slot block 1 send track 0 number + 64 bytes   one effect. block 0 = FX A, 1 = FX B; slot 0 = FX 1, 1 = FX 2
//   17 00 slot block track      the modulating track of an effect (127 + 128 = off)
//   11 00 v / 10 00 v           FX 2 to FX 1 of block 0 / block 1
//   7D 00 + 12 signed bytes     the scale, C to B, in cents;   7E 00   scale off
export const BYTES = 64;

/** Eight bytes for each seven: first the top bits, bit 6 for the first byte. The last group may be shorter. */
export function pack(data) {
  const out = [];
  for (let i = 0; i < data.length; i += 7) { const g = Array.from(data.slice(i, i + 7)); out.push(g.reduce((s, x, k) => s | ((x >> 7) << (6 - k)), 0), ...g.map((x) => x & 127)); }
  return out;
}
export function unpack(bytes) {
  const out = [];
  for (let i = 0; i < bytes.length; i += 8) for (let k = 1; k < 8 && i + k < bytes.length; k++) out.push(bytes[i + k] | (((bytes[i] >> (7 - k)) & 1) << 7));
  return out;
}
export const wrap = (data) => [0xf0, 0x42, 0x30, 0x60, 0x40, 0x01, ...pack(data), 0xf7];
/** The data of such a message, or null. */
export const open = (b) => (b?.length > 7 && b[0] === 0xf0 && b[1] === 0x42 && (b[2] & 0xf0) === 0x30 && b[3] === 0x60 && b[5] === 1 && b[b.length - 1] === 0xf7 ? unpack(Array.from(b.slice(6, -1))) : null);

export const effectMessage = (block, slot, { number, send, track, data }) => wrap([0x14, 2, slot, block, 1, slot ? send : 0, track, 0, number, ...data]);
export const trackMessage = (block, slot, track) => wrap([0x17, 0, slot, block, track]);
export const sendMessage = (block, v) => wrap([block ? 0x10 : 0x11, 0, v]);
export const scaleMessage = (cents) => wrap([0x7d, 0, ...cents.map((c) => c & 255)]);
export const SCALE_OFF = wrap([0x7e, 0]);
export const volumeMessage = (v) => [0xf0, 0x7f, 0x7f, 4, 1, v & 127, v >> 7, 0xf7];
export const transposeMessage = (semitones) => [0xf0, 0x7f, 0x7f, 4, 4, 0, 64 + semitones, 0xf7];

/** Messages that must never reach a Pa: a factory test, and direct writes into the sound chips. */
export function harmful(b) {
  if (b?.[0] !== 0xf0 || b[1] !== 0x42) return null;
  if (b[3] === 0x22) return 'a factory test message of Korg';
  if ((b[3] === 0x78 && b[4] === 0 && b[5] === 0x10) || (b[3] === 0x60 && b[4] === 0x10)) return 'a message for the sound chips of a Pa';
  return null;
}
