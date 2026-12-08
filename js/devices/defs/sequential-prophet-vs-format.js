// The Prophet VS program and messages, from its v1.2 OS (re/sequential/prophet-vs: the width table at 0x48F6, the
// unpacker 0x3E22, the MIDI parser 0x4A54, the NRPN path 0x500E / 0x3A44) and Vector Surgeon's parameter list (the
// same order and widths); docs/devices/sequential-prophet-vs.md, docs/devices/sequential-prophet-vs-handoff.md.
//
// A program is 82 bytes: 116 fields, MSB first (647 bits): the 102 parameters 0x00-0x65, then the seven routing
// rows as byte pairs (bit k of a row = its k-th destination). In a message each 16-bit word travels as 4 nibbles,
// high first.

export const PROGRAM_SIZE = 82;
export const NAME_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ12345 '; // the ROM's table at 0x1A2F
// the width table at 0x48F6 (116 fields)
export const WIDTHS = [7, 7, 7, 7, 5, 5, 5, 5, 7, 7, 7, 7, 7, 7, 7, 3, 3, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 3, 3, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7,
  3, 3, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 3, 3, 2, 7, 7, 5, 7, 3, 7, 2, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 5, 5, 5, 5, 5,
  5, 5, 5, 7, 2, 3, 2, 2, 2, 1, 1, 1, 1, 7, 7, 8, 8, 8, 8, 2, 8, 2, 8, 7, 8, 0, 5, 0, 4, 0, 2, 0, 3];
const START = WIDTHS.reduce((a, w, k) => { a.push(k ? a[k - 1] + WIDTHS[k - 1] : 0); return a; }, []);
/** Fields the unpacker sign-extends: the mix envelope's X / Y levels (47-56) and the voice pans (70-77); the four
 *  8-bit modulation amounts (98-101) are two's complement too. */
export const SIGNED = new Set([47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 70, 71, 72, 73, 74, 75, 76, 77, 98, 99, 100, 101]);

/** Field f of a packed program, signed where the OS keeps it signed. */
export function getField(d, f) {
  const w = WIDTHS[f];
  let v = 0;
  for (let b = 0; b < w; b++) { const p = START[f] + b; v = (v << 1) | ((d[p >> 3] >> (7 - (p & 7))) & 1); }
  return SIGNED.has(f) && w && v & (1 << (w - 1)) ? v - (1 << w) : v;
}
export function setField(d, f, value) {
  const w = WIDTHS[f];
  const v = value & ((1 << w) - 1);
  for (let b = 0; b < w; b++) {
    const p = START[f] + b, bit = (v >> (w - 1 - b)) & 1, m = 0x80 >> (p & 7);
    if (bit) d[p >> 3] |= m; else d[p >> 3] &= ~m;
  }
}

// ------------------------------------------------------------------ the routing rows (fields 102-115)
// sources and their destinations as the ROM's texts name them (0x1ABA, 0x1AF3...)
export const SOURCES = [
  ['LFO 1', ['FREQ A', 'FREQ B', 'FREQ C', 'FREQ D', 'FILTER', 'MIX A-C', 'MIX B-D', 'LFO2 RT', 'LFO2 AMT', 'PAN']],
  ['LFO 2', ['FREQ A', 'FREQ B', 'FREQ C', 'FREQ D', 'FILTER', 'MIX A-C', 'MIX B-D', 'LFO1 RT', 'LFO1 AMT', 'PAN']],
  ['PRESSURE', ['FREQ A', 'FREQ B', 'FREQ C', 'FREQ D', 'FILTER', 'MIX A-C', 'MIX B-D', 'LFO1 RT', 'LFO1 AMT', 'LFO2 RT', 'LFO2 AMT', 'AMP ENV', 'PAN', 'CHOR RT', 'CHOR DP']],
  ['VELOCITY', ['FIL ENV', 'MIX A-C', 'MIX B-D', 'AMP ENV', 'PAN']],
  ['KEYBOARD', ['FILTER', 'MIX A-C', 'MIX B-D', 'PAN']],
  ['FIL ENV', ['OSC FREQ', 'PAN']],
  ['MODWHEEL', ['LFO1 AMT', 'LFO2 AMT', 'CHOR DP']],
];
/** The 16-bit routing word of source s (fields 102 + 2s, 103 + 2s). */
export const getRoute = (d, s) => (getField(d, 102 + 2 * s) << 8) | getField(d, 103 + 2 * s);
export function setRoute(d, s, word) { setField(d, 102 + 2 * s, word >> 8); setField(d, 103 + 2 * s, word & 0xff); }

// ------------------------------------------------------------------ messages
export const HEADER = [0xf0, 0x01];
export const ENABLE = [0xf0, 0x01, 0x7e, 0xf7]; // all five MIDI receive options to TRANSMIT+RECEIVE (0x4BAC)
export const requestFrame = (pp) => [0xf0, 0x01, 0x00, pp & 0x7f, 0xf7];
export const BANK = 0x64; // pp >= 100 in a request or a dump: all 100 programs
export const WAVES = 0x7f;
/** The data of a dump: each 16-bit word as 4 nibbles, high first (0x4C38 / 0x581C). */
export function nibbles(bytes) {
  const out = [];
  for (let i = 0; i < bytes.length; i += 2) { const w = (bytes[i] << 8) | (bytes[i + 1] ?? 0); out.push((w >> 12) & 15, (w >> 8) & 15, (w >> 4) & 15, w & 15); }
  return out;
}
export function fromNibbles(raw, start = 4, count = (raw.length - start - 1) >> 2) {
  const out = new Uint8Array(count * 2);
  for (let k = 0; k < count; k++) {
    const i = start + 4 * k, w = ((raw[i] & 15) << 12) | ((raw[i + 1] & 15) << 8) | ((raw[i + 2] & 15) << 4) | (raw[i + 3] & 15);
    out[2 * k] = w >> 8; out[2 * k + 1] = w & 0xff;
  }
  return out;
}
export const dumpFrame = (pp, bytes) => [0xf0, 0x01, 0x0a, pp & 0x7f, ...nibbles(bytes), 0xf7];
export const programFrame = (d, pp) => dumpFrame(pp, d.subarray ? d.subarray(0, PROGRAM_SIZE) : d.slice(0, PROGRAM_SIZE));
const isDump = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x01 && raw[2] === 0x0a && raw[raw.length - 1] === 0xf7;
export const isProgram = (raw) => isDump(raw) && raw.length === 5 + 164 && raw[3] < 100;
export const isBank = (raw) => isDump(raw) && raw.length === 5 + 164 * 100 && raw[3] >= 100 && raw[3] < 0x7f;
export const isWaves = (raw) => isDump(raw) && raw.length === 5 + 384 * 32 && raw[3] === WAVES;
export function decodeProgram(raw) {
  if (!isProgram(raw)) throw new Error('Not a Prophet VS program message.');
  return { pp: raw[3], data: fromNibbles(raw) };
}
/** The 100 programs of a bank message. */
export const bankPrograms = (raw) => { const all = fromNibbles(raw); return Array.from({ length: 100 }, (_, i) => all.slice(82 * i, 82 * i + 82)); };
export const bankFrame = (progs) => { const all = new Uint8Array(8200); progs.forEach((p, i) => all.set(p.subarray(0, 82), 82 * i)); return dumpFrame(BANK, all); };

// ------------------------------------------------------------------ live edits (NRPN, 0x500E)
// CC 98 = the parameter, CC 99 = 0 (a routing bit: CC 99 = 1 and CC 98 = source << 4 | destination), CC 38 = the
// data's low bit in bit 6, CC 6 = its high 7 bits; the OS turns the 8-bit value v into floor(v * N / 256), minus N / 2
// for bipolar fields (0x3A44), and for a routing bit sets it when v >= 128. Received only with MIDI PARAMETERS on.
/** The 8-bit data value that gives field value x on a parameter with N values (offset: N / 2 for bipolar). */
export const nrpnValue = (x, n, offset = 0) => Math.max(0, Math.min(255, Math.ceil(((x + offset) * 256) / n)));
export function nrpn(ch, number, msb, v) {
  const s = 0xb0 | (ch & 15);
  return [[s, 98, number & 0x7f], [s, 99, msb], [s, 38, (v & 1) << 6], [s, 6, v >> 1]];
}

// ------------------------------------------------------------------ the mix (the vector)
/** The A / B / C / D mix (0..1 each) of a joystick position, as the VS's display shows it: the joystick square holds
 *  a diamond with A at the left (-64, 0), B at the bottom (0, -64), C at the right, D at the top; the square's corners
 *  are its edges' middles. Fitted to the display over an 81-point grid in the emulator (worst 1.6 points off: the
 *  OS's integer rounding). */
export function mixOf(x, y) {
  const cl = (v) => Math.max(0, Math.min(1, v));
  const S = cl((x + y) / 128 + 0.5), T = cl((y - x) / 128 + 0.5);
  return { a: (1 - S) * T, b: (1 - S) * (1 - T), c: S * (1 - T), d: S * T };
}

// ------------------------------------------------------------------ user waves (F0 01 0A 7F: 32 x 192 bytes)
// A wave is 128 12-bit samples: 128 bytes of the top 8 bits (offset binary: sign bit flipped), then 64 bytes of the
// low 4 bits, two samples a byte (Vector Surgeon's Wave.java; the OS's RAM at 0xFFA008 + 192 * n).
export const WAVE_COUNT = 32;
export const WAVE_SAMPLES = 128;
export const WAVE_BYTES = 192;
export const WAVES_BYTES = WAVE_COUNT * WAVE_BYTES; // 6144
/** Wave n of the waves memory as 128 signed samples (-2048..2047). */
export function waveSamples(mem, n) {
  const b = n * WAVE_BYTES;
  return Int16Array.from({ length: WAVE_SAMPLES }, (_, i) => {
    const top = ((mem[b + i] ^ 0x80) << 24) >> 24;
    const low = (mem[b + 128 + (i >> 1)] >> (i & 1 ? 0 : 4)) & 15;
    return top * 16 + low;
  });
}
/** Write 128 signed samples (clamped to -2048..2047) into wave n of the waves memory. */
export function setWaveSamples(mem, n, samples) {
  const b = n * WAVE_BYTES;
  for (let i = 0; i < WAVE_SAMPLES; i++) {
    const s = Math.max(-2048, Math.min(2047, Math.round(samples[i] ?? 0)));
    mem[b + i] = ((s >> 4) & 0xff) ^ 0x80;
    const k = b + 128 + (i >> 1);
    mem[k] = i & 1 ? (mem[k] & 0xf0) | (s & 15) : (mem[k] & 0x0f) | ((s & 15) << 4);
  }
  return mem;
}
export const wavesFrame = (mem) => dumpFrame(WAVES, mem.subarray ? mem.subarray(0, WAVES_BYTES) : mem.slice(0, WAVES_BYTES));
export const wavesOf = (raw) => fromNibbles(raw, 4, WAVES_BYTES / 2);

// ------------------------------------------------------------------ wave tools (the Waves page)
const clip12 = (v) => Math.max(-2048, Math.min(2047, Math.round(v)));
/** A whole sound file as one cycle: sample i is the average of the i-th 128th of the file (Vector Surgeon's import,
 *  Wave.java: the file is taken to hold one cycle). f32: -1..1. */
export function cycleFrom(f32) {
  const n = f32.length;
  if (!n) return new Int16Array(WAVE_SAMPLES);
  return Int16Array.from({ length: WAVE_SAMPLES }, (_, i) => {
    const a = Math.floor((i * n) / WAVE_SAMPLES);
    const b = Math.max(a + 1, Math.floor(((i + 1) * n) / WAVE_SAMPLES));
    let t = 0;
    for (let k = a; k < b; k++) t += f32[Math.min(k, n - 1)];
    return clip12((t / (b - a)) * 2048);
  });
}
/** A raw file (Vector Surgeon's RawFile: 8-bit unsigned, 128 to 2048 bytes, one cycle). */
export const rawCycle = (bytes) => cycleFrom(Float32Array.from(bytes, (b) => (b - 128) / 128));
const phase = (i) => i / WAVE_SAMPLES;
export const WAVE_SHAPES = [
  ['sine', 'Sine', (i) => Math.sin(2 * Math.PI * phase(i))],
  ['triangle', 'Triangle', (i) => { const p = (phase(i) + 0.25) % 1; return p < 0.5 ? 4 * p - 1 : 3 - 4 * p; }],
  ['saw', 'Sawtooth', (i) => 1 - 2 * phase(i)],
  ['square', 'Square', (i) => (i < WAVE_SAMPLES / 2 ? 1 : -1)],
  ['pulse25', 'Pulse 25%', (i) => (i < WAVE_SAMPLES / 4 ? 1 : -1)],
  ['pulse12', 'Pulse 12.5%', (i) => (i < WAVE_SAMPLES / 8 ? 1 : -1)],
  ['silence', 'Silence', () => 0],
];
/** A shape as 128 samples at full level (2047). */
export const waveShape = (id) => Int16Array.from({ length: WAVE_SAMPLES }, (_, i) => clip12(WAVE_SHAPES.find(([k]) => k === id)[2](i) * 2047));
export const WAVE_EDITS = [
  ['invert', 'Invert', (s) => s.map((v) => -v)],
  ['reverse', 'Reverse', (s) => s.slice().reverse()],
  ['normalise', 'Normalise', (s) => { const peak = Math.max(1, ...s.map((v) => Math.abs(v))); return s.map((v) => (v * 2047) / peak); }],
  ['centre', 'Remove the offset', (s) => { const m = s.reduce((a, v) => a + v, 0) / s.length; return s.map((v) => v - m); }],
  ['smooth', 'Smooth', (s) => s.map((_, i) => (s[(i + WAVE_SAMPLES - 1) % WAVE_SAMPLES] + 2 * s[i] + s[(i + 1) % WAVE_SAMPLES]) / 4)],
  ['octave', 'Octave up (two cycles)', (s) => s.map((_, i) => s[(2 * i) % WAVE_SAMPLES])],
  ['half', 'Half level', (s) => s.map((v) => v / 2)],
];
/** An edit of 128 samples (WAVE_EDITS), clamped. */
export function waveEdit(id, samples) {
  const s = Array.from(samples);
  return Int16Array.from(WAVE_EDITS.find(([k]) => k === id)[2](s), clip12);
}

// ------------------------------------------------------------------ one wave by MIDI Sample Dump (the ROM's 0x4C80, 0x5878)
// The VS takes a sample dump into user wave 0-31 (header F0 7E cc 01 nn: the bits decide 2, 3 or 4 bytes a sample;
// then packets; it reads 128 samples across them, takes no notice of the checksum and asks for no handshake; after
// the last sample it sends an ACK). Asked with F0 7E cc 03 nn it sends wave nn, 0-127 (32-127: the ROM's waves):
// the header (12 bits, length 255), about half a second later three packets of 60 samples, checksum 0, no handshake;
// the first 128 samples are the wave.
export const SDS_BITS = 12;
export const sdsRequest = (n, ch = 0) => [0xf0, 0x7e, ch & 0x7f, 0x03, n & 0x7f, 0x00, 0xf7];
const seven3 = (v) => [v & 0x7f, (v >> 7) & 0x7f, (v >> 14) & 0x7f];
/** Wave n (0-31) by sample dump: the header and three packets (12-bit samples, two bytes each, left-justified). */
export function sdsWave(n, samples, ch = 0) {
  const c = ch & 0x7f;
  const head = [0xf0, 0x7e, c, 0x01, n & 0x7f, 0x00, SDS_BITS, ...seven3(29861), ...seven3(WAVE_SAMPLES), ...seven3(0), ...seven3(WAVE_SAMPLES - 1), 0x00, 0xf7];
  const bytes = [];
  for (let i = 0; i < WAVE_SAMPLES; i++) { const u = Math.max(0, Math.min(4095, Math.round(samples[i] ?? 0) + 2048)); bytes.push((u >> 5) & 0x7f, (u << 2) & 0x7c); }
  const packets = [];
  for (let p = 0; p * 120 < bytes.length; p++) {
    const data = bytes.slice(p * 120, p * 120 + 120);
    while (data.length < 120) data.push(0);
    const body = [0x7e, c, 0x02, p & 0x7f, ...data];
    packets.push([0xf0, ...body, body.reduce((a, b) => a ^ b, 0) & 0x7f, 0xf7]);
  }
  return [head, ...packets];
}
export const isSdsHeader = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x01 && raw.length === 21;
export const isSdsPacket = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x02 && raw.length === 127;
/** The samples of a sample dump (the header, then its packets): the first 128, signed (-2048..2047). */
export function sdsSamples(header, packets) {
  const bits = header[6];
  const per = Math.ceil(bits / 7);
  const out = [];
  for (const p of packets) {
    for (let k = 5; k + per <= 125 && out.length < WAVE_SAMPLES; k += per) {
      let v = 0;
      for (let j = 0; j < per; j++) v = (v << 7) | p[k + j];
      v >>= per * 7 - bits;
      out.push(((v << (12 - Math.min(12, bits))) >> Math.max(0, bits - 12)) - 2048);
    }
  }
  return Int16Array.from({ length: WAVE_SAMPLES }, (_, i) => out[i] ?? 0);
}
