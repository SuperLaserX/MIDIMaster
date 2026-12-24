// GEM Equinox: the SysEx dump protocol ("Sys Exc v2.0" in the OS), traced in the unit's own OS and checked against it running in
// tools/gem/mios_board.mjs (tests/gem-equinox-emu.test.js).
//   F0 2F 5n <step> 01 <encoding> <data> [checksum] F7      n = channel (the Global page's), 2F = Generalmusic
// Steps: 01 header, 02 packet, 03 request, 7D cancel, 7F packet received, 7E send it again.
// Encoding: low nibble 3 = seven bytes in eight, bit 4 = checksum (XOR of everything between F0 and F7 = 0).
export const MAKER = 0x2f;
export const STEP = { header: 1, packet: 2, request: 3, directory: 0x40, cancel: 0x7d, again: 0x7e, ack: 0x7f };
/** What a dump holds: the byte in the header, the folder in the unit's memory and the class byte of the objects in it. */
export const DUMPS = {
  global: { type: 0, name: 'Global' }, sounds: { type: 1, name: 'Sounds' }, sounds2: { type: 2, name: 'Sounds (2)' },
  performances: { type: 3, name: 'Performances' }, performances2: { type: 4, name: 'Performances (bank 8)' }, songs: { type: 5, name: 'Songs' },
  grooves: { type: 6, name: 'Grooves' }, arpeggios: { type: 7, name: 'Arpeggios' }, patterns: { type: 8, name: 'User patterns' },
};
export const PACKET = 105; // bytes of data in a full packet

/** Seven bytes become eight: each without its lowest bit, then the seven lowest bits (byte 0 in bit 0). */
export function pack7(data) {
  const out = [];
  for (let i = 0; i < data.length; i += 7) {
    let low = 0;
    for (let k = 0; k < 7; k++) { const v = data[i + k] ?? 0; out.push(v >> 1); if (v & 1) low |= 1 << k; }
    out.push(low);
  }
  return out;
}
export function unpack7(bytes) {
  const out = [];
  for (let i = 0; i + 7 < bytes.length; i += 8) for (let k = 0; k < 7; k++) out.push((bytes[i + k] << 1) | ((bytes[i + 7] >> k) & 1));
  return out;
}
const u32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const be32 = (v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
const xor = (m) => m.reduce((a, v) => a ^ v, 0);

/** Asks for a dump. bank -1 = every bank. */
export const requestDump = (type, { channel = 0, bank = -1 } = {}) => [0xf0, MAKER, 0x50 | channel, STEP.request, 1, 0, type, bank + 1, 0, 0xf7];
export const ack = (seq, { channel = 0 } = {}) => [0xf0, MAKER, 0x50 | channel, STEP.ack, 1, 0, seq & 0x7f, 0xf7];
export const cancel = ({ channel = 0 } = {}) => [0xf0, MAKER, 0x50 | channel, STEP.cancel, 1, 0, 0xf7];

export function buildHeader(type, count, size, name, { channel = 0 } = {}) {
  const raw = [type, count, ...be32(size), ...[...name.padEnd(15).slice(0, 15)].map((c) => c.charCodeAt(0) & 0x7f), 0];
  return [0xf0, MAKER, 0x50 | channel, STEP.header, 1, 3, ...pack7(raw), 0xf7];
}
/** A packet always carries 105 bytes: the unit's checksum covers its whole buffer, so a short last packet is refused. */
export function buildPacket(seq, data, { channel = 0 } = {}) {
  const m = [MAKER, 0x50 | channel, STEP.packet, 1, 0x13, seq & 0x7f, ...pack7([...data, ...Array(PACKET - data.length).fill(0)])];
  return [0xf0, ...m, xor(m), 0xf7];
}
/** One message, or null when it is not one of the dump messages. */
export function parseMessage(m) {
  if (m[0] !== 0xf0 || m[1] !== MAKER || (m[2] & 0xf0) !== 0x50 || m.length < 7) return null;
  const step = m[3], enc = m[5], body = m.slice(6, -1), channel = m[2] & 15;
  if (step === STEP.header) {
    const raw = unpack7(body);
    return { step, channel, type: raw[0], count: raw[1], size: u32(raw, 2), name: String.fromCharCode(...raw.slice(6, 22)).replace(/\0.*$/s, '').trimEnd() };
  }
  if (step === STEP.packet) {
    const ok = !(enc & 0x10) || xor(m.slice(1, -1)) === 0;
    return { step, channel, seq: body[0], ok, data: unpack7(body.slice(1, enc & 0x10 ? -1 : undefined)) };
  }
  return { step, channel, seq: body[0] };
}
