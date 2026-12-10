// Prophet-5 Rev 3 cassette interface: programs as audio, as the OS writes and reads them (Rev 3.0 OS V8.1, re/sequential/
// prophet-5/work/p5_v81.bin; the Rev 2 OS 7.0c with the cassette retrofit has the same code at other addresses).
//
// - TO CASS (held with RECORD; 0x086C) writes all 40 programs (0C00-0FBF, 960 bytes), or with BANK SELECT held the
//   current bank's 8 (192 bytes), then their sum (mod 256). FROM CASS (with RECORD, the RECORD ENABLE switch up; 0x0855)
//   reads the same length into the program memory and restarts the unit when the sum matches; pressed again after a
//   save (I = FFh) it compares instead (verify), restarting when all match.
// - The signal (0x097E, 2.5 MHz CPU): each bit is a gap of about 0.87 ms, then 13 level changes 234 us apart (a 1) or 4
//   changes 937 us apart (a 0). A leader of 5632 ones (22 x 256), one 0, then each byte from bit 7 down.
// - The reader (0x08DC): waits for 0.35 ms without a change, takes the next change as the start of a bit and counts
//   the changes in the 3.22 ms after it (158 samples of 51 T-states): over 7 is a 1. The leader needs a count over 7,
//   then ones until a bit with 2-4 changes (the start bit).
import { writeWav, floatToInt16, mixToMono } from '../../core/wav.js';

export const CLOCK = 2_500_000;
// T-states (2.5 MHz) the writer spends between level changes: in a bit (toggle); before a bit (the gap after the last
// change of the bit before, as measured on the OS in tools/sequential/check_p5.mjs): leader, every 256th leader bit,
// the start bit, the first data bit, a bit in a byte, the first bit of a byte (another address page / the last page),
// the checksum's first bit
export const TAPE_T = { toggle: 586, leader: 2160, leader256: 2185, start: 2170, first: 2204, bit: 2168, byte: 2255, byteLastPage: 2279, sum: 2271 };
export const LEADER_BITS = 22 * 256;
export const WINDOW = (158 * 51) / CLOCK; // seconds the reader counts after a bit's first change
export const QUIET = (17 * 51) / CLOCK; // the reader's silence before the first bit
export const BYTES_ALL = 960; // 40 programs of 24 bytes
export const BYTES_BANK = 192; // one bank of 8

export const checksum = (bytes) => bytes.reduce((a, x) => (a + x) & 0xff, 0);

/** The bits on tape for `bytes`: the leader, the start bit, the bytes MSB first, the checksum. */
export function tapeBits(bytes) {
  const bits = new Uint8Array(LEADER_BITS + 1 + 8 * (bytes.length + 1));
  bits.fill(1, 0, LEADER_BITS);
  let k = LEADER_BITS + 1;
  for (const x of [...bytes, checksum(bytes)]) for (let b = 7; b >= 0; b--) bits[k++] = (x >> b) & 1;
  return bits;
}

/**
 * The times (seconds) of every level change the OS's writer makes for `bytes` (from 0 at the first change); `start` is
 * the address of the first byte (0C00 for the whole memory, 0C00 + 192 x bank for a bank), which sets the byte gaps.
 */
export function edgeTimes(bytes, { clock = CLOCK, start = 0x0c00 } = {}) {
  const bits = tapeBits(bytes);
  const out = new Float64Array(bits.length * 13);
  const endHi = ((start + bytes.length) >> 8) & 0xff;
  const D = LEADER_BITS + 1; // the first data bit
  let n = 0, t = 0;
  for (let i = 0; i < bits.length; i++) {
    if (i) {
      if (i < LEADER_BITS) t += i % 256 ? TAPE_T.leader : TAPE_T.leader256;
      else if (i === LEADER_BITS) t += TAPE_T.start;
      else if (i === D) t += TAPE_T.first;
      else if ((i - D) % 8) t += TAPE_T.bit;
      else {
        const j = (i - D) / 8; // the byte this bit starts
        if (j === bytes.length) t += TAPE_T.sum;
        else t += ((start + j) >> 8) !== endHi ? TAPE_T.byte : TAPE_T.byteLastPage;
      }
    }
    out[n++] = t / clock;
    for (let k = 1; k <= 12; k++) {
      t += TAPE_T.toggle;
      if (bits[i] || k % 4 === 0) out[n++] = t / clock;
    }
  }
  return out.subarray(0, n);
}

/** The audio of `bytes` as a square wave (Float32Array at `rate`), with `pad` seconds of silence at both ends. */
export function tapeAudio(bytes, { rate = 44100, amplitude = 0.5, pad = 0.5, start = 0x0c00 } = {}) {
  const edges = edgeTimes(bytes, { start });
  const total = Math.ceil((edges[edges.length - 1] + 2 * pad + 0.01) * rate);
  const out = new Float32Array(total);
  let level = -amplitude, e = 0;
  const first = Math.round(pad * rate), end = Math.round((pad + edges[edges.length - 1] + 0.002) * rate);
  for (let i = first; i < end; i++) {
    const t = (i - first) / rate;
    while (e < edges.length && edges[e] <= t) { level = -level; e++; }
    out[i] = level;
  }
  return out;
}

/** A 16-bit mono WAV file (ArrayBuffer) of `bytes` for the unit's CASSETTE IN. */
export function tapeWav(bytes, { rate = 44100, start = 0x0c00 } = {}) {
  return writeWav([floatToInt16(tapeAudio(bytes, { rate, start }))], rate);
}

/**
 * The level changes in a recording (seconds): the signal less its running mean, a change when it crosses the other
 * side of a band of +-`hyst` x its typical level (tape hiss and a wandering DC level ignored).
 */
export function edgesFromAudio(f32, rate, { hyst = 0.25 } = {}) {
  const n = f32.length;
  const w = Math.max(3, Math.round(rate * 0.004)); // 4 ms running mean
  const ac = new Float32Array(n);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += f32[i];
    if (i >= w) sum -= f32[i - w];
    ac[i] = f32[i] - sum / Math.min(i + 1, w);
  }
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(ac[i]));
  const th = peak * hyst;
  const out = [];
  let state = 0;
  for (let i = 1; i < n; i++) {
    const v = ac[i];
    if (state <= 0 && v > th) {
      if (state < 0) out.push(cross(ac, i, rate));
      state = 1;
    } else if (state >= 0 && v < -th) {
      if (state > 0) out.push(cross(ac, i, rate));
      state = -1;
    }
  }
  return Float64Array.from(out);
}
// the zero crossing before sample i (linear between the two samples around it)
function cross(ac, i, rate) {
  let k = i;
  while (k > 1 && Math.sign(ac[k - 1]) === Math.sign(ac[i])) k--;
  const a = ac[k - 1], b = ac[k];
  const f = a === b ? 0 : a / (a - b);
  return (k - 1 + Math.max(0, Math.min(1, f))) / rate;
}

/**
 * Bits from level changes as the OS's reader takes them: { bits after the start bit, start (seconds) } or null when
 * no leader and start bit are found. `speed` scales the reader's windows (a tape running slow or fast).
 */
export function readBits(edges, { speed = 1 } = {}) {
  const win = WINDOW / speed, quiet = QUIET / speed;
  let i = 0;
  const bit = () => { // edges[i] starts a bit: the changes in the window after it
    const t0 = edges[i];
    let j = i + 1;
    while (j < edges.length && edges[j] <= t0 + win) j++;
    const d = j - i - 1;
    i = j;
    return d;
  };
  for (;;) {
    // sync (0x08DF): a quiet stretch, then the next change starts a bit
    while (i < edges.length && !(i > 0 && edges[i] - edges[i - 1] >= quiet)) i++;
    if (i >= edges.length) return null;
    if (bit() <= 7) continue;
    let d;
    do { if (i >= edges.length) return null; d = bit(); } while (d > 4);
    if (d <= 1) continue;
    const start = edges[i - 1];
    const bits = [];
    while (i < edges.length) bits.push(bit() > 7 ? 1 : 0);
    return { bits, start };
  }
}

/**
 * Decode a recording of TO CASS: { bytes, sum (the checksum on tape), ok (the sum matches), length (960 or 192 when it
 * is a whole memory or bank), extra (bits after the last whole byte) } or null.
 */
export function decodeTape(f32, rate, opts = {}) {
  const edges = edgesFromAudio(f32, rate, opts);
  return decodeEdges(edges, opts);
}
export function decodeEdges(edges, opts = {}) {
  for (const speed of opts.speed ? [opts.speed] : [1, 0.97, 1.03, 0.94, 1.06]) {
    const r = readBits(edges, { speed });
    if (!r || r.bits.length < 16) continue;
    const all = [];
    for (let k = 0; k + 8 <= r.bits.length; k += 8) all.push(r.bits.slice(k, k + 8).reduce((a, b) => (a << 1) | b, 0));
    const bytes = Uint8Array.from(all.slice(0, -1));
    const sum = all[all.length - 1];
    const ok = checksum(bytes) === sum;
    const out = { bytes, sum, ok, length: bytes.length, extra: r.bits.length % 8, speed };
    if (ok || opts.speed) return out;
  }
  return null;
}

/** Decode a WAV file (ArrayBuffer) recorded from CASSETTE OUT (any rate, mono or stereo). */
export async function decodeTapeWav(buffer, parseWav) {
  const w = parseWav(buffer);
  return decodeTape(mixToMono(w.channels), w.sampleRate);
}
