// Drawmer M500 SysEx, as its receiver takes it and its transmitter makes it (OS 3.27, DE46-DFE3 / D83B-D9A0; see
// docs/devices/drawmer-m500.md):
//   F0 32 dd 4t F7                     ask for dump t (dd = MIDI page DEVICE number - 1; a unit set to Omni takes any)
//   F0 32 dd 0t lenH lenL blocks F7    dump t; every 8-bit byte is two MIDI bytes: its bit 7 (0 / 1), then its low 7
//                                      bits. A block is up to 256 bytes and then a checksum byte (the negated sum)
// There is no parameter change message: the unit takes whole patches only.

export const DRAWMER = 0x32;
export const PATCH = 128;
export const USER = 50;
export const T = { patch: 1, starred: 2, bank: 3, env: 4, envs: 5, functions: 6, everything: 7, envName: 8 };
/** The data length of each dump type (7 is sent as 6, 5, 3 and 1). */
export const LENGTH = { 1: 0x80, 2: 0x500, 3: 0x1900, 4: 0x80, 5: 0x8b0, 6: 0x80, 8: 0x0b };
export const CHECK = 0x0c; // a patch's own check byte
export const SHAPE = 128; // an envelope's levels; then 10 characters and the record rate
export const ENVELOPE = SHAPE + 11;
export const ENVELOPES = 16;

/** Active sensing bytes after each full block of a long dump. The unit stores a block inside its MIDI interrupt and
 *  loses what arrives meanwhile; these it ignores. */
export const PAD = 160;

export const request = (dev, t) => [0xf0, DRAWMER, dev & 0x7f, 0x40 + t, 0xf7];

export function dump(dev, t, data, { pad = PAD } = {}) {
  const out = [0xf0, DRAWMER, dev & 0x7f, t];
  const put = (v) => out.push((v >> 7) & 1, v & 0x7f);
  put(data.length >> 8); put(data.length & 0xff);
  for (let at = 0; at < data.length; at += 256) {
    let sum = 0;
    const end = Math.min(at + 256, data.length);
    for (let i = at; i < end; i++) { put(data[i]); sum = (sum - data[i]) & 0xff; }
    put(sum);
    if (data.length > 256) for (let i = 0; i < pad; i++) out.push(0xfe);
  }
  out.push(0xf7);
  return out;
}

/** {kind: 'request' | 'dump', t, dev, data, ok} or null for anything that is not the M500's. */
export function parse(raw) {
  const b = Array.from(raw || []).filter((x) => x < 0xf8);
  if (b[0] !== 0xf0 || b[1] !== DRAWMER || b.length < 5 || b[b.length - 1] !== 0xf7) return null;
  const [, , dev, t] = b;
  if (t >= 0x41 && t <= 0x48) return { kind: 'request', t: t - 0x40, dev };
  if (!LENGTH[t] || b.length < 9) return null;
  let at = 4, ok = true;
  const get = () => { const h = b[at++], l = b[at++]; if (h > 1 || l === undefined || l > 0x7f) ok = false; return (((h & 1) << 7) | (l & 0x7f)) & 0xff; };
  const len = (get() << 8) | get();
  if (len !== LENGTH[t]) return null;
  if (b.length !== 9 + 2 * (len + Math.ceil(len / 256))) return { kind: 'dump', t, dev, data: new Uint8Array(len), ok: false };
  const data = new Uint8Array(len);
  for (let p = 0; p < len;) {
    let sum = 0;
    for (const end = Math.min(p + 256, len); p < end; p++) { data[p] = get(); sum = (sum - data[p]) & 0xff; }
    if (get() !== sum) ok = false;
  }
  return { kind: 'dump', t, dev, data, ok };
}

/** A patch's check byte: the negated sum of its other bytes. */
export function check(d) {
  let sum = 0;
  for (let i = 0; i < PATCH; i++) if (i !== CHECK) sum = (sum - d[i]) & 0xff;
  return sum;
}
/** The patch with its check byte right. */
export const sealed = (d) => { const out = Uint8Array.from(d.subarray(0, PATCH)); out[CHECK] = check(out); return out; };
