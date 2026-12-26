// Wavetable files (no DOM): reading WAV / AIFF / raw sound into frames, and writing tables as WAV.
//
// Frame length (fairwave's table-format rules, README "Table format"): never assumed. A WAV may state it, in a
// `clm ` chunk ("<!>2048 ...", as wavetable synths write it), a `srge` chunk (a version, then the length), or a
// `smpl` loop one cycle long; otherwise it is guessed as the longest of 2048, 1024, 512, 256 that divides the
// samples evenly, and the guess is reported so the page offers the other lengths. A file's sample rate never sets a
// table's pitch (a frame is one cycle); it is kept for information and for reading a long sample by its pitch.
//
// Ways to read a sound into frames (`readFrames`):
//   frames   cut into frames of the stated or chosen length (a wavetable file)
//   cycle    the whole file is one cycle (a single-cycle wave; several files: one frame each, in name order)
//   stretch  the whole file spread over N frames (WaveEdit's import at "zoom fit")
//   pitch    resynthesis: the sound's pitch is followed and one cycle taken at N places (a long sample)

import { parseWav, parseAiff, mixToMono } from '../wav.js';
import { resampleCycle, FRAME_LENGTHS, MIN_FRAME, MAX_FRAME, MAX_FRAMES, isPow2 } from './table.js';
import { bins, fromBins, nextPow2 } from './fft.js';
import { alignPhase } from './dsp.js';

const tag4 = (v, o) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
const usable = (n) => (isPow2(n) && n >= MIN_FRAME && n <= MAX_FRAME ? n : null);

/** The wavetable chunks of a WAV: {clm, srge, loop: {start, end} | null, clmText}. */
export function wavChunks(buffer) {
  const v = new DataView(buffer);
  const out = { clm: null, clmText: null, srge: null, loop: null };
  if (v.byteLength < 12 || tag4(v, 0) !== 'RIFF' || tag4(v, 8) !== 'WAVE') return out;
  let p = 12;
  while (p + 8 <= v.byteLength) {
    const id = tag4(v, p), size = v.getUint32(p + 4, true), body = p + 8;
    const end = Math.min(v.byteLength, body + size);
    if (id === 'clm ') {
      const text = String.fromCharCode(...new Uint8Array(buffer, body, Math.max(0, end - body)));
      out.clmText = text;
      const m = /^<!>(\d{1,5})/.exec(text);
      if (m) out.clm = usable(Number(m[1]));
    } else if (id === 'srge' && size >= 8) {
      out.srge = usable(v.getUint32(body + 4, true));
    } else if (id === 'smpl' && size >= 60 && v.getUint32(body + 28, true) > 0) {
      out.loop = { start: v.getUint32(body + 44, true), end: v.getUint32(body + 48, true) };
    }
    p = body + size + (size & 1);
  }
  return out;
}

/**
 * Any supported sound as mono floats: {samples: Float32Array, rate, channels, format, stated: {clm, srge, loop}}.
 * format: 'wav' | 'aiff' | 'raw'. Raw needs opts.raw: 'u8' | 's8' | 's16le' | 's16be' | 'f32le' (default 'u8').
 */
export function readSound(buffer, opts = {}) {
  const v = new DataView(buffer);
  const head = v.byteLength >= 4 ? tag4(v, 0) : '';
  if (head === 'RIFF') {
    const w = parseWav(buffer);
    return { samples: mixToMono(w.channels), rate: w.sampleRate, channels: w.channels.length, format: 'wav', stated: wavChunks(buffer) };
  }
  if (head === 'FORM') {
    const a = parseAiff(buffer);
    return { samples: mixToMono(a.channels), rate: a.sampleRate, channels: a.channels.length, format: 'aiff', stated: {} };
  }
  return { samples: readRaw(buffer, opts.raw || 'u8'), rate: opts.rate || 44100, channels: 1, format: 'raw', stated: {} };
}

/** Raw sample data as floats: 'u8' unsigned 8-bit, 's8', 's16le', 's16be', 'f32le'. */
export function readRaw(buffer, kind = 'u8') {
  const v = new DataView(buffer);
  const n = v.byteLength;
  switch (kind) {
    case 's8': return Float32Array.from({ length: n }, (_, i) => v.getInt8(i) / 128);
    case 's16le': case 's16be': return Float32Array.from({ length: n >> 1 }, (_, i) => v.getInt16(2 * i, kind === 's16le') / 32768);
    case 'f32le': return Float32Array.from({ length: n >> 2 }, (_, i) => v.getFloat32(4 * i, true));
    default: return Float32Array.from({ length: n }, (_, i) => (v.getUint8(i) - 128) / 128);
  }
}
export const RAW_KINDS = [['u8', '8-bit unsigned'], ['s8', '8-bit signed'], ['s16le', '16-bit little-endian'], ['s16be', '16-bit big-endian'], ['f32le', '32-bit float']];

/**
 * The frame length to cut a sound into: {length, from: 'clm' | 'srge' | 'loop' | 'guess' | 'cycle', guessed, frames,
 * left}. A stated length wins; then the longest of 2048..256 dividing the samples evenly; a sound no longer than a
 * frame that nothing divides is one cycle ('cycle', its own length).
 */
export function frameLengthOf(sound) {
  const n = sound.samples.length;
  const s = sound.stated || {};
  const loopLen = s.loop ? usable(s.loop.end - s.loop.start + 1) : null;
  const stated = s.clm ? ['clm', s.clm] : s.srge ? ['srge', s.srge] : loopLen ? ['loop', loopLen] : null;
  if (stated) return { length: stated[1], from: stated[0], guessed: false, frames: Math.floor(n / stated[1]), left: n % stated[1] };
  for (const L of [2048, 1024, 512, 256]) if (n >= L && n % L === 0) return { length: L, from: 'guess', guessed: true, frames: n / L, left: 0 };
  if (n <= MAX_FRAME) return { length: n, from: 'cycle', guessed: true, frames: 1, left: 0 };
  return { length: 2048, from: 'guess', guessed: true, frames: Math.floor(n / 2048), left: n % 2048 };
}

/** Frames of `length` samples cut from a sound, at most `max` (more: picked evenly through it, 'pick'; or the first 'first'). */
export function cutFrames(samples, length, { max = MAX_FRAMES, how = 'pick', offset = 0 } = {}) {
  const total = Math.floor((samples.length - offset) / length);
  if (total < 1) throw new Error(`The sound is shorter than one frame of ${length} samples.`);
  const count = Math.min(total, max);
  return Array.from({ length: count }, (_, k) => {
    const f = how === 'first' || count === total ? k : Math.round((k * (total - 1)) / Math.max(1, count - 1));
    return Float32Array.from(samples.subarray(offset + f * length, offset + (f + 1) * length));
  });
}

/** A whole sound spread over `frames` frames of `length` (read between its samples; WaveEdit's "zoom fit"). */
export function stretchFrames(samples, frames, length) {
  const total = frames * length;
  const n = samples.length;
  const out = [];
  for (let k = 0; k < frames; k++) {
    const f = new Float32Array(length);
    for (let i = 0; i < length; i++) {
      const x = ((k * length + i) * (n - 1)) / Math.max(1, total - 1), a = Math.floor(x), u = x - a;
      f[i] = samples[a] + ((samples[Math.min(n - 1, a + 1)] ?? 0) - samples[a]) * u;
    }
    out.push(f);
  }
  return out;
}

// ------------------------------------------------------------------ resynthesis from a long sample
/** The period (in samples, fractional) near `at`, searched between minP and maxP (YIN's normalised difference). */
export function periodAt(x, at, minP, maxP, threshold = 0.15) {
  const W = Math.min(Math.ceil(maxP * 2), 4096);
  const start = Math.max(0, Math.min(x.length - W - Math.ceil(maxP) - 2, Math.round(at - W / 2)));
  if (start < 0) return null;
  const top = Math.min(Math.ceil(maxP) + 1, x.length - start - W - 1);
  if (top <= minP) return null;
  const d = new Float64Array(top + 1);
  for (let tau = 1; tau <= top; tau++) { let s = 0; for (let i = 0; i < W; i++) { const e = x[start + i] - x[start + i + tau]; s += e * e; } d[tau] = s; }
  let sum = 0, best = -1, bestV = Infinity;
  const dn = new Float64Array(top + 1);
  for (let tau = 1; tau <= top; tau++) { sum += d[tau]; dn[tau] = sum ? (d[tau] * tau) / sum : 1; }
  for (let tau = Math.max(2, Math.floor(minP)); tau < top; tau++) {
    if (dn[tau] < threshold) { while (tau + 1 < top && dn[tau + 1] < dn[tau]) tau++; best = tau; break; }
    if (dn[tau] < bestV) { bestV = dn[tau]; best = tau; }
  }
  if (best < 2 || best >= top) return best > 0 ? best : null;
  const a = dn[best - 1], b = dn[best], c = dn[best + 1], den = a - 2 * b + c;
  return best + (den ? (0.5 * (a - c)) / den : 0);
}

/** One cycle of period P (fractional) read from x at `start`, band-limited to `length` samples. */
export function cycleAt(x, start, P, length) {
  const M = nextPow2(Math.max(4, Math.ceil(P)));
  const buf = new Float64Array(M);
  for (let i = 0; i < M; i++) {
    const t = start + (i * P) / M, a = Math.floor(t), u = t - a;
    buf[i] = (x[a] ?? 0) + ((x[a + 1] ?? 0) - (x[a] ?? 0)) * u;
  }
  const keep = Math.min(Math.ceil(length / 2), Math.ceil(M / 2), Math.max(1, Math.floor(P / 2)));
  return fromBins(bins(buf, keep), length);
}

/**
 * Frames resynthesised from a long sound: its pitch followed (minHz..maxHz at `rate`) and one cycle taken at `frames`
 * evenly spaced places between `from` and `to` (0..1 of the sound), each band-limited to `length` and, with align,
 * turned so their fundamentals line up (a smooth morph). {frames, periods, hz}.
 */
export function resynthesize(samples, rate, { frames = 64, length = 2048, minHz = 30, maxHz = 2000, from = 0, to = 1, align = true } = {}) {
  const x = samples;
  const minP = rate / maxHz, maxP = rate / minHz;
  const a = Math.floor(from * x.length), b = Math.floor(to * x.length);
  if (b - a < maxP * 3) throw new Error('The sound is too short to follow its pitch.');
  // a first look: the period at a few places, the median kept to search near it
  const probes = [0.2, 0.35, 0.5, 0.65, 0.8].map((u) => periodAt(x, a + (b - a) * u, minP, maxP)).filter((p) => p && Number.isFinite(p)).sort((p, q) => p - q);
  if (!probes.length) throw new Error('No pitch found in the sound.');
  const median = probes[probes.length >> 1];
  const out = [], periods = [];
  let last = median;
  for (let k = 0; k < frames; k++) {
    const at = a + ((b - a - maxP * 2) * (frames === 1 ? 0.5 : k / (frames - 1))) + maxP;
    let P = periodAt(x, at, Math.max(minP, median * 0.6), Math.min(maxP, median * 1.6));
    if (!P || !Number.isFinite(P)) P = last;
    last = P;
    const cyc = cycleAt(x, Math.max(0, Math.round(at - P / 2)), P, length);
    out.push(align ? alignPhase(cyc) : cyc);
    periods.push(P);
  }
  return { frames: out, periods, hz: rate / median };
}

/**
 * Frames from a sound, by one of the ways above. opts: {how: 'frames' | 'cycle' | 'stretch' | 'pitch', length (the
 * table's frame length), cut (the length to cut by, for 'frames'; default the file's), frames (for stretch / pitch),
 * max, pick}. Every frame comes out at `length` (band-limited). {frames, info}.
 */
export function readFrames(sound, opts = {}) {
  const length = opts.length || 2048;
  const how = opts.how || 'frames';
  const fl = frameLengthOf(sound);
  let frames, info = { ...fl };
  if (how === 'cycle') frames = [resampleCycle(sound.samples, length)];
  else if (how === 'stretch') frames = stretchFrames(sound.samples, opts.frames || 64, length);
  else if (how === 'pitch') { const r = resynthesize(sound.samples, sound.rate, { ...opts, frames: opts.frames || 64, length }); frames = r.frames; info = { ...info, hz: r.hz }; }
  else {
    const cut = opts.cut || fl.length;
    frames = cutFrames(sound.samples, cut, { max: opts.max || MAX_FRAMES, how: opts.pick || 'pick' }).map((f) => (cut === length ? f : resampleCycle(f, length)));
    info = { ...info, cut, total: Math.floor(sound.samples.length / cut) };
  }
  return { frames, info };
}

/** Natural order of file names (01-sine before 10-saw; "wave 2" before "wave 10"). */
export const byName = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

// ------------------------------------------------------------------ writing
/**
 * A table as a WAV: mono, the frames end to end, 32-bit float (bits 32) or 16-bit PCM (bits 16), with a `clm `
 * chunk stating the frame length (how wavetable synths read a file's frames) and, for one frame, a `smpl` loop over
 * the cycle. rate: the header's sample rate (information only).
 */
export function tableToWav(table, { bits = 32, rate = 48000 } = {}) {
  const L = table.frameLength, n = L * table.frames.length;
  const bytes = bits === 16 ? 2 : 4;
  const clmText = `<!>${L} 00000000 wavetable (www.xferrecords.com)`;
  const clm = new TextEncoder().encode(clmText);
  const clmSize = clm.length + (clm.length & 1);
  const loop = table.frames.length === 1;
  const smplSize = loop ? 60 : 0;
  const dataSize = n * bytes;
  const fmtSize = 16;
  const total = 12 + 8 + fmtSize + 8 + clmSize + 8 + dataSize + (loop ? 8 + smplSize : 0);
  const buf = new ArrayBuffer(total);
  const v = new DataView(buf);
  const put = (o, s) => { for (let i = 0; i < 4; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  put(0, 'RIFF'); v.setUint32(4, total - 8, true); put(8, 'WAVE');
  put(12, 'fmt '); v.setUint32(16, fmtSize, true);
  v.setUint16(20, bits === 16 ? 1 : 3, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * bytes, true); v.setUint16(32, bytes, true); v.setUint16(34, bits === 16 ? 16 : 32, true);
  let o = 36;
  put(o, 'clm '); v.setUint32(o + 4, clm.length, true); new Uint8Array(buf, o + 8, clm.length).set(clm); o += 8 + clmSize;
  put(o, 'data'); v.setUint32(o + 4, dataSize, true); o += 8;
  for (const f of table.frames) {
    for (let i = 0; i < L; i++) {
      if (bits === 16) v.setInt16(o, Math.max(-32768, Math.min(32767, Math.round(f[i] * 32768))), true);
      else v.setFloat32(o, f[i], true);
      o += bytes;
    }
  }
  if (loop) {
    put(o, 'smpl'); v.setUint32(o + 4, smplSize, true);
    const b = o + 8;
    v.setUint32(b + 8, Math.round(1e9 / rate), true);
    v.setUint32(b + 12, 60, true);
    v.setUint32(b + 28, 1, true);
    v.setUint32(b + 44, 0, true);
    v.setUint32(b + 48, L - 1, true);
  }
  return buf;
}

/** Each frame as its own single-cycle WAV (16-bit), for tools that take one wave a file. [{name, buffer}] */
export function framesToWavs(table, { rate = 48000, bits = 16 } = {}) {
  const digits = String(table.frames.length).length;
  return table.frames.map((f, k) => ({ name: `${String(k + 1).padStart(Math.max(2, digits), '0')}-${table.name || 'wave'}.wav`, buffer: tableToWav({ ...table, frames: [f] }, { bits, rate }) }));
}

export { FRAME_LENGTHS };
