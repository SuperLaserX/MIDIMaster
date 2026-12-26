// WAV parsing (PCM 8/16/24/32-bit and float32, any channel count) and
// 16-bit WAV writing with an optional 'smpl' loop chunk.

export function parseWav(buffer) {
  const v = new DataView(buffer);
  const tag = (o) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('Not a WAV file');
  let fmt = null;
  let data = null;
  let loop = null;
  let vp = null; // Roland V-Synth sample settings (vpsc / vpno chunks)
  let p = 12;
  while (p + 8 <= v.byteLength) {
    const id = tag(p);
    const size = v.getUint32(p + 4, true);
    const body = p + 8;
    if (id === 'fmt ') {
      fmt = {
        format: v.getUint16(body, true), channels: v.getUint16(body + 2, true),
        rate: v.getUint32(body + 4, true), bits: v.getUint16(body + 14, true),
      };
      if (fmt.format === 0xfffe && size >= 26) fmt.format = v.getUint16(body + 24, true);
    } else if (id === 'data') {
      data = { offset: body, size: Math.min(size, v.byteLength - body) };
    } else if (id === 'smpl' && size >= 60 && v.getUint32(body + 28, true) > 0) {
      loop = { start: v.getUint32(body + 36 + 8, true), end: v.getUint32(body + 36 + 12, true) };
      if (v.getUint32(body + 36 + 4, true) === 1) loop.alternate = true; // forwards and backwards in turn
    } else if (id === 'vpsc' && size >= 32) {
      vp = { ...vp, ...vsynthSettings(v, body) };
    } else if (id === 'vpno' && size >= 8) {
      vp = { ...vp, events: v.getUint32(body + 4, true) };
    }
    p = body + size + (size & 1);
  }
  if (!fmt || !data) throw new Error('WAV file has no fmt or data chunk');
  const { channels, bits, format } = fmt;
  const bytes = bits / 8;
  const frames = Math.floor(data.size / (bytes * channels));
  const chans = Array.from({ length: channels }, () => new Float32Array(frames));
  for (let f = 0; f < frames; f++) {
    for (let c = 0; c < channels; c++) {
      const o = data.offset + (f * channels + c) * bytes;
      let s;
      if (format === 3 && bits === 32) s = v.getFloat32(o, true);
      else if (bits === 8) s = (v.getUint8(o) - 128) / 128;
      else if (bits === 16) s = v.getInt16(o, true) / 32768;
      else if (bits === 24) s = ((v.getUint8(o + 2) << 24) | (v.getUint8(o + 1) << 16) | (v.getUint8(o) << 8)) / 2147483648;
      else if (bits === 32) s = v.getInt32(o, true) / 2147483648;
      else throw new Error(`Unsupported WAV bit depth ${bits}`);
      chans[c][f] = s;
    }
  }
  return { sampleRate: fmt.rate, channels: chans, frames, loop, ...(vp ? { vsynth: vp } : {}) };
}

/**
 * The V-Synth's sample settings (chunk "vpsc", 8 x 32-bit LE), as far as they are known: word 0
 * bytes = 0Bh Variphrase-encoded / 0Ah not, the encode type (1, 3, 5: "A01".."A05" in the "rdmd"
 * chunk's text), 0 mono / 1 stereo; word 1 the sample frames; word 2 byte 2 the original key;
 * words 4 and 5 start and end in 1/16 samples; word 7 the tempo x 10000. Checked on 35 samples
 * against their names (tempos) and the "rdmd" text ("A01_MO_63_110_44000": type, mono, key 63).
 */
function vsynthSettings(v, o) {
  const w = (k) => v.getUint32(o + 4 * k, true);
  return {
    encoded: (w(0) & 0xff) === 0x0b, encodeType: (w(0) >> 8) & 0xff, stereo: ((w(0) >> 16) & 0xff) === 1,
    frames: w(1), originalKey: (w(2) >> 16) & 0xff, start: w(4) / 16, end: w(5) / 16, tempo: w(7) / 10000,
  };
}

export function floatToInt16(f32) {
  const out = new Int16Array(f32.length);
  for (let i = 0; i < f32.length; i++) out[i] = Math.max(-32768, Math.min(32767, Math.round(f32[i] * 32768)));
  return out;
}

export function mixToMono(channels) {
  if (channels.length === 1) return channels[0];
  const out = new Float32Array(channels[0].length);
  for (const ch of channels) for (let i = 0; i < out.length; i++) out[i] += ch[i] / channels.length;
  return out;
}

/** Write 16-bit PCM WAV. `channels` is an array of Int16Array; loop: {start, end (its last frame), alternate: true for back and forth}. */
export function writeWav(channels, sampleRate, loop = null) {
  const n = channels[0].length;
  const ch = channels.length;
  const dataSize = n * ch * 2;
  const smplSize = loop ? 60 : 0;
  const total = 12 + 24 + 8 + dataSize + (loop ? 8 + smplSize : 0);
  const buf = new ArrayBuffer(total);
  const v = new DataView(buf);
  const put = (o, s) => { for (let i = 0; i < 4; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  put(0, 'RIFF'); v.setUint32(4, total - 8, true); put(8, 'WAVE');
  put(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * ch * 2, true); v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true);
  put(36, 'data'); v.setUint32(40, dataSize, true);
  let o = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { v.setInt16(o, channels[c][i], true); o += 2; }
  if (loop) {
    put(o, 'smpl'); v.setUint32(o + 4, smplSize, true);
    const b = o + 8;
    v.setUint32(b + 8, Math.round(1e9 / sampleRate), true);
    v.setUint32(b + 12, 60, true);
    v.setUint32(b + 28, 1, true);
    v.setUint32(b + 36 + 4, loop.alternate ? 1 : 0, true);
    v.setUint32(b + 36 + 8, loop.start, true);
    v.setUint32(b + 36 + 12, loop.end, true);
  }
  return buf;
}

/** Simple linear resampler for converting to rates the K2000 handles well. */
export function resampleLinear(f32, fromRate, toRate) {
  if (fromRate === toRate) return f32;
  const ratio = fromRate / toRate;
  const n = Math.floor(f32.length / ratio);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = i * ratio;
    const k = Math.floor(x);
    const fr = x - k;
    out[i] = f32[k] * (1 - fr) + (f32[Math.min(k + 1, f32.length - 1)] * fr);
  }
  return out;
}

/**
 * AIFF / AIFF-C parsing (PCM 8/16/24/32-bit big-endian; AIFF-C 'NONE', 'sowt' little-endian, 'fl32'), the
 * same shape as parseWav: {sampleRate, channels: [Float32Array], frames, loop: null}.
 */
export function parseAiff(buffer) {
  const v = new DataView(buffer);
  const tag = (o) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
  if (tag(0) !== 'FORM' || !['AIFF', 'AIFC'].includes(tag(8))) throw new Error('Not an AIFF file');
  let comm = null;
  let data = null;
  let p = 12;
  while (p + 8 <= v.byteLength) {
    const id = tag(p);
    const size = v.getUint32(p + 4);
    const body = p + 8;
    if (id === 'COMM') {
      // the rate: an 80-bit extended float (sign + 15-bit exponent, 64-bit mantissa)
      const exp = (v.getUint16(body + 8) & 0x7fff) - 16383;
      const mant = v.getUint32(body + 10) * 2 ** 32 + v.getUint32(body + 14);
      comm = { channels: v.getUint16(body), frames: v.getUint32(body + 2), bits: v.getUint16(body + 6), rate: Math.round(mant * 2 ** (exp - 63)), kind: size >= 22 ? tag(body + 18) : 'NONE' };
    } else if (id === 'SSND') {
      data = { offset: body + 8 + v.getUint32(body), size: Math.min(size - 8, v.byteLength - body - 8) };
    }
    p = body + size + (size & 1);
  }
  if (!comm || !data) throw new Error('AIFF file has no COMM or SSND chunk');
  const { channels, bits, kind } = comm;
  const little = kind === 'sowt';
  const float = kind === 'fl32' || kind === 'FL32';
  if (!['NONE', 'sowt', 'twos', 'fl32', 'FL32'].includes(kind)) throw new Error(`Compressed AIFF-C (${kind}) is not supported`);
  const bytes = Math.ceil(bits / 8);
  const frames = Math.min(comm.frames, Math.floor(data.size / (bytes * channels)));
  const chans = Array.from({ length: channels }, () => new Float32Array(frames));
  for (let f = 0; f < frames; f++) {
    for (let c = 0; c < channels; c++) {
      const o = data.offset + (f * channels + c) * bytes;
      let s;
      if (float) s = v.getFloat32(o, little);
      else if (bytes === 1) s = v.getInt8(o) / 128;
      else if (bytes === 2) s = v.getInt16(o, little) / 32768;
      else if (bytes === 3) s = little ? ((v.getUint8(o + 2) << 24) | (v.getUint8(o + 1) << 16) | (v.getUint8(o) << 8)) / 2147483648 : ((v.getUint8(o) << 24) | (v.getUint8(o + 1) << 16) | (v.getUint8(o + 2) << 8)) / 2147483648;
      else if (bytes === 4) s = v.getInt32(o, little) / 2147483648;
      else throw new Error(`Unsupported AIFF bit depth ${bits}`);
      chans[c][f] = s;
    }
  }
  return { sampleRate: comm.rate, channels: chans, frames, loop: null };
}

/**
 * An AIFF / AIFF-C file as a WAV with the same samples (8, 16, 24 or 32-bit, or 32-bit float; 8-bit becomes unsigned as
 * WAV wants it). The sustain loop (INST and MARK chunks) becomes a `smpl` loop.
 */
export function aiffToWav(bytes) {
  const a = parseAiff(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)); // checks the file
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (o) => String.fromCharCode(...bytes.subarray(o, o + 4));
  const chunks = {};
  for (let p = 12; p + 8 <= bytes.length;) {
    const size = v.getUint32(p + 4);
    chunks[tag(p)] = { at: p + 8, size: Math.min(size, bytes.length - p - 8) };
    p += 8 + size + (size & 1);
  }
  const comm = chunks.COMM.at;
  const bits = v.getUint16(comm + 6);
  const kind = chunks.COMM.size >= 22 ? tag(comm + 18) : 'NONE';
  const width = Math.ceil(bits / 8);
  const n = a.frames * a.channels.length;
  const from = chunks.SSND.at + 8 + v.getUint32(chunks.SSND.at);
  const marks = new Map();
  if (chunks.MARK) {
    for (let i = 0, p = chunks.MARK.at + 2; i < v.getUint16(chunks.MARK.at) && p + 7 <= bytes.length; i++) { marks.set(v.getUint16(p), v.getUint32(p + 2)); p += 6 + ((bytes[p + 6] + 2) & ~1); }
  }
  const inst = chunks.INST;
  const loop = inst && inst.size >= 14 && v.getUint16(inst.at + 8) ? { start: marks.get(v.getUint16(inst.at + 10)), end: marks.get(v.getUint16(inst.at + 12)) - 1 } : null;
  const loops = loop && loop.end > loop.start && loop.end < a.frames;
  const size = n * width;
  const pad = size & 1;
  const out = new Uint8Array(44 + size + pad + (loops ? 68 : 0));
  const w = new DataView(out.buffer);
  const put = (o, s) => { for (let i = 0; i < 4; i++) out[o + i] = s.charCodeAt(i); };
  put(0, 'RIFF'); w.setUint32(4, out.length - 8, true); put(8, 'WAVE'); put(12, 'fmt '); w.setUint32(16, 16, true);
  w.setUint16(20, /^fl32$/i.test(kind) ? 3 : 1, true); w.setUint16(22, a.channels.length, true); w.setUint32(24, a.sampleRate, true);
  w.setUint32(28, a.sampleRate * a.channels.length * width, true); w.setUint16(32, a.channels.length * width, true); w.setUint16(34, width * 8, true);
  put(36, 'data'); w.setUint32(40, size, true);
  const little = kind === 'sowt';
  for (let i = 0; i < n; i++) {
    const p = from + i * width;
    for (let k = 0; k < width; k++) out[44 + i * width + k] = bytes[little ? p + k : p + width - 1 - k];
    if (width === 1) out[44 + i] ^= 0x80;
  }
  if (loops) {
    const o = 44 + size + pad;
    put(o, 'smpl'); w.setUint32(o + 4, 60, true); w.setUint32(o + 16, Math.round(1e9 / a.sampleRate), true); w.setUint32(o + 20, 60, true);
    w.setUint32(o + 36, 1, true); w.setUint32(o + 48, v.getUint16(inst.at + 8) === 2 ? 1 : 0, true); w.setUint32(o + 52, loop.start, true); w.setUint32(o + 56, loop.end, true);
  }
  return out;
}
