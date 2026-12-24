// GEM Equinox: the SysEx dump protocol ("Sys Exc v2.0" in the OS), traced in the unit's own OS and checked against it running in
// tools/gem/mios_board.mjs (tests/gem-equinox-emu.test.js).
//   F0 2F 5n <step> 01 <encoding> <data> [checksum] F7      n = channel (the Global page's), 2F = Generalmusic
// Steps: 01 header, 02 packet, 03 request, 7D cancel, 7F packet received, 7E send it again.
// The byte after the step of a header or packet is the version: 01, but 00 in the WK6 / WK8 LE and PS2600 (gem-wk-common.js).
// Encoding: low nibble 3 = seven bytes in eight, bit 4 = checksum (XOR of everything between F0 and F7 = 0).
export const MAKER = 0x2f;
export const STEP = { header: 1, packet: 2, request: 3, directory: 0x40, cancel: 0x7d, again: 0x7e, ack: 0x7f };
/** What a dump holds, as the unit's MIDI DUMP page lists it: the byte in the header. Types 0 and 3 to 8 replace everything of their kind. */
export const DUMPS = {
  global: { type: 0, name: 'Setup' }, sounds: { type: 1, name: 'Sound' }, kits: { type: 2, name: 'Drum Kit' }, performances: { type: 3, name: 'Performance' },
  drawbars: { type: 4, name: 'Drawbar' }, songs: { type: 5, name: 'Song' }, grooves: { type: 6, name: 'Groove' }, arpeggios: { type: 7, name: 'Arpeggiator' }, panels: { type: 8, name: 'User Panel' },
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

export function buildHeader(type, count, size, name, { channel = 0, version = 1 } = {}) {
  const raw = [type, count, ...be32(size), ...[...name.padEnd(15).slice(0, 15)].map((c) => c.charCodeAt(0) & 0x7f), 0];
  return [0xf0, MAKER, 0x50 | channel, STEP.header, version, 3, ...pack7(raw), 0xf7];
}
/** A packet always carries 105 bytes: the unit's checksum covers its whole buffer, so a short last packet is refused. */
export function buildPacket(seq, data, { channel = 0, version = 1 } = {}) {
  const m = [MAKER, 0x50 | channel, STEP.packet, version, 0x13, seq & 0x7f, ...pack7([...data, ...Array(PACKET - data.length).fill(0)])];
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

// Inside the packets: one block a file of the unit's RAM disk: "data", u32 length of the rest, type, bank, program, 0, name 8, extension 3
// (the program in hex), attributes, date and time, u32 size, content. A sound's program byte also is its place: 00-7F the sound, 80-FF the
// program that plays it (effects, zones), and the unit only sends the two together.
export const FILE_HEAD = 0x20;
const text = (b, o, n) => String.fromCharCode(...b.slice(o, o + n)).replace(/[\0 ]+$/, '').replace(/\0/g, ' ');
export function parseFiles(data, size = data.length) {
  const out = [];
  for (let o = 0; o + FILE_HEAD <= size;) {
    if (text(data, o, 4) !== 'data') throw new Error('Damaged dump');
    const len = u32(data, o + 4), n = u32(data, o + 0x1c);
    if (o + FILE_HEAD + n > data.length) throw new Error('Dump cut short');
    out.push({ type: data[o + 8], bank: data[o + 9], program: data[o + 10], name: text(data, o + 12, 8), ext: text(data, o + 20, 3), content: data.slice(o + FILE_HEAD, o + FILE_HEAD + n) });
    o += len + 4;
  }
  return out;
}
/** The unit keys its files by the extension, "0" and the program in hex; the name only has to be there and hold no path characters. */
export function buildFile(type, { bank, program, name, ext, content }) {
  const e = ext ?? `0${program.toString(16).toUpperCase().padStart(2, '0')}`, n = (name ?? `S${e}`).toUpperCase().replace(/[^A-Z0-9_]/g, '_').padEnd(8).slice(0, 8);
  return [...'data'].map((c) => c.charCodeAt(0)).concat(be32(content.length + 0x1c), [type, bank, program, 0], [...n, ...e].map((c) => c.charCodeAt(0)), [0, 0, 0, 0, 0], be32(content.length), content);
}
/** A whole dump: header and packets. The unit holds it until Resource Receive is pressed on its MIDI DUMP page. */
export function buildDump(type, files, name, opts = {}) {
  const data = files.flatMap((f) => buildFile(type, f)), out = [buildHeader(type, files.length, data.length, name, opts)];
  for (let i = 0, seq = 0; i < data.length; i += PACKET, seq++) out.push(buildPacket(seq, data.slice(i, i + PACKET), opts));
  return out;
}
/** The same message for another Sysex I.D.; a packet's checksum follows. */
export function rechannel(m, channel) {
  const out = [...m]; out[2] = (out[2] & 0xf0) | (channel & 15);
  if (out[3] === STEP.packet && (out[2] & 0xf0) === 0x50) { out[out.length - 2] = 0; out[out.length - 2] = xor(out.slice(1, -1)); }
  return out;
}
/** Every whole dump in a list of messages: {type, count, name, files, msgs}. A dump cut short or damaged throws. */
export function readDumps(msgs) {
  const out = []; let cur = null;
  for (const raw of msgs) {
    const m = parseMessage(Array.from(raw)); if (!m) continue;
    if (m.step === STEP.header) { cur = { type: m.type, count: m.count, name: m.name, size: m.size, data: [], msgs: [raw] }; out.push(cur); }
    else if (m.step === STEP.packet && cur) { if (!m.ok) throw new Error('Damaged dump'); for (const v of m.data) cur.data.push(v); cur.msgs.push(raw); }
  }
  return out.map((d) => { if (d.data.length < d.size) throw new Error('Dump cut short'); return { type: d.type, count: d.count, name: d.name, msgs: d.msgs, files: parseFiles(d.data, d.size) }; });
}
export const packetsOf = (size) => Math.ceil(size / PACKET);

// Single settings of what is played now: F0 2F 3n <1 set, 0 ask> 01 ... with the setting's object, its track and its number.
/** Sets consecutive bytes from one setting on (a 16-bit setting takes two). */
export const setLive = (object, track, field, bytes, { channel = 0 } = {}) => [0xf0, MAKER, 0x30 | channel, 1, 1, 4, track, object, field, ...bytes.flatMap((v) => [(v >> 4) & 15, v & 15]), 0xf7];
/** Asks for `count` bytes of the unit's memory from one setting on; an answer holds 58 at most. */
export const askLive = (object, track, field, count, { channel = 0 } = {}) => [0xf0, MAKER, 0x30 | channel, 0, 1, track, object, field, 0, 0, count, 0xf7];
/** An answer: `bias` is what the unit adds to every byte (it goes by the first setting's kind). */
export function parseLive(m, bias = 0) {
  if (m[0] !== 0xf0 || m[1] !== MAKER || (m[2] & 0xf0) !== 0x30 || m[3] !== 1 || m.length < 11) return null;
  const enc = m[5], raw = Array.from(m.slice(9, enc & 0x10 ? -2 : -1)), out = [];
  if (enc & 0x10 && xor(Array.from(m.slice(1, -1)))) return null;
  if ((enc & 15) === 2) for (let i = 0; i + 1 < raw.length; i += 2) out.push(((raw[i] << 4) | raw[i + 1])); else out.push(...raw);
  return { channel: m[2] & 15, track: m[6], object: m[7], field: m[8], data: out.map((v) => (v - bias) & 255) };
}
