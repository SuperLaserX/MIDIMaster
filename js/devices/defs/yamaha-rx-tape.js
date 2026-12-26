// The cassette recordings of the Yamaha RX11, RX15 and RX21 as WAV files: one format for all three, read from the save, verify and load code of
// their program ROMs. No DOM. docs/devices/yamaha-rx15.md, "Tape".
//
// Every bit is one full cycle: 0 = two halves of 234 us, 1 = two of 474 us. A recording: 6,500 zeros; some ones, some zeros, a one; then each
// byte as a one and its 8 bits, highest first; the 16-bit sum of all bytes as two more; a one and 256 zeros.
import { parseWav, writeWav, floatToInt16 } from '../../core/wav.js';

export const HALF = [234e-6, 474e-6];
const LEADER = 6500, TAIL = 256, NOISE = 96 / 696;
export const sumOf = (bytes) => bytes.reduce((n, b) => (n + b) & 0xffff, 0);

/** The bits of a recording. marks: how many ones and zeros the unit writes after the leader. */
export function tapeBits(bytes, [ones, zeros]) {
  const out = [], some = (n, v) => { for (let i = 0; i < n; i++) out.push(v); }, sum = sumOf(bytes);
  some(LEADER, 0); some(ones, 1); some(zeros, 0); out.push(1);
  for (const b of [...bytes, sum >> 8, sum & 255]) { out.push(1); for (let i = 7; i >= 0; i--) out.push((b >> i) & 1); }
  out.push(1); some(TAIL, 0);
  return out;
}
/** The recording as samples from -1 to 1. A sample that an edge falls into gets the mean of it. */
export function tapeSamples(bytes, marks, rate = 44100) {
  const edges = [0.05]; // (seconds; the signal rises at the first)
  for (const b of tapeBits(bytes, marks)) edges.push(edges.at(-1) + HALF[b], edges.at(-1) + 2 * HALF[b]);
  const out = new Float32Array(Math.ceil((edges.at(-1) + 0.05) * rate));
  for (let i = 0; i + 1 < edges.length; i++) {
    const from = edges[i] * rate, to = edges[i + 1] * rate, v = i & 1 ? -0.7 : 0.7;
    for (let s = Math.floor(from); s < to; s++) out[s] += v * (Math.min(to, s + 1) - Math.max(from, s));
  }
  return out;
}
export const tapeWav = (bytes, marks) => writeWav([floatToInt16(tapeSamples(bytes, marks))], 44100);

/** The times (in samples) at which the signal rises through its middle, after it went clearly below it. */
function risesOf(x, rate) {
  const out = [], slow = 1 - Math.exp(-1 / (0.02 * rate)), fall = Math.exp(-1 / (0.03 * rate));
  let mean = 0, top = 0, low = false, last = 0;
  for (let i = 0; i < x.length; i++) {
    mean += (x[i] - mean) * slow;
    const v = x[i] - mean; top = Math.max(Math.abs(v), top * fall);
    if (v < -0.2 * top) low = true;
    else if (low && v >= 0) { low = false; out.push(i - (v > last ? v / (v - last) : 0)); }
    last = v;
  }
  return out;
}
/** Every recording in the samples of one channel -> [{ bytes, good }]. size: the bytes of one. The speed is measured from the leader. */
function recordings(x, rate, size) {
  const rises = risesOf(x, rate), wave = []; for (let i = 1; i < rises.length; i++) wave.push(rises[i] - rises[i - 1]);
  const found = [];
  for (let i = 200; i < wave.length; i++) {
    if (wave[i] < 1.3 * wave[i - 1]) continue;
    let even = 1; while (even < 200 && Math.abs(wave[i - 1 - even] - wave[i - 1]) < 0.35 * wave[i - 1]) even++;
    if (even < 200) continue; // (no leader before it: quickly past music)
    const zero = wave.slice(i - 200, i).sort((a, b) => a - b)[100], limit = zero * (696 / 468);
    if (!(zero > rate / 9000 && zero < rate / 700) || !(wave[i] > limit && wave[i + 1] > limit)) continue;
    // the ones and zeros after the leader; the unit wants about 20 of each
    let p = i, unit = zero;
    const bit = () => { // (follows slow changes of the speed; short spikes are noise, as for the unit)
      let w = wave[p++]; while (w < unit * 1.487 * NOISE) w += wave[p++] ?? NaN;
      if (Number.isNaN(w) || w === undefined) return -1;
      const one = w > unit * 1.487 ? 1 : 0, now = one ? w * (HALF[0] / HALF[1]) : w; if (now > unit * 0.8 && now < unit * 1.25) unit += (now - unit) * 0.05;
      return one;
    };
    let ones = 0, zeros = 0, b;
    while ((b = bit()) === 1) ones++;
    if (b < 0 || ones < 15 || ones > 25) { i = Math.max(i, p - 1); continue; }
    do zeros++; while ((b = bit()) === 0);
    if (b < 0 || zeros < 15 || zeros > 25) { i = p - 1; continue; }
    const bytes = new Uint8Array(size + 2); let n = 0;
    for (; n < bytes.length; n++) {
      let gap = 0; while ((b = bit()) === 0 && gap < 400) gap++;
      if (b !== 1) break;
      let v = 0; for (let k = 0; k < 8; k++) { b = bit(); if (b < 0) break; v = (v << 1) | b; }
      if (b < 0) break;
      bytes[n] = v;
    }
    const data = bytes.slice(0, size);
    found.push({ bytes: data, read: n, good: n === bytes.length && sumOf(data) === ((bytes[size] << 8) | bytes[size + 1]) });
    i = p + 200;
  }
  return found;
}
/** A recording (the bytes of a WAV) -> the memory in it. Takes either channel, either polarity, any speed. Throws with what is wrong. */
export function readTape(wav, size, name = 'unit') {
  const w = parseWav(wav.buffer ? wav.buffer.slice(wav.byteOffset, wav.byteOffset + wav.byteLength) : wav), all = [];
  for (const ch of w.channels) for (const sign of [1, -1]) {
    all.push(...recordings(sign > 0 ? ch : ch.map((v) => -v), w.sampleRate, size));
    const hit = all.find((r) => r.good); if (hit) return hit.bytes;
  }
  if (!all.length) throw new Error(`No ${name} recording found in this file.`);
  const best = all.sort((a, b) => b.read - a.read)[0];
  throw new Error(best.read < size + 2 ? `The recording ends too early, or is damaged after ${best.read} of ${size} bytes.` : `The recording is damaged: its sum is wrong. Record it again, a little louder or quieter.`);
}
