// Sample files for the sampler tools (no DOM): what a WAV / AIFF file is from its first bytes, its sound, and WAV files
// written in any of the usual formats.
//
//   probe(file)      (async; a File or Blob, read in small pieces) -> { kind: 'wav' | 'aiff' | 'other', rate, bits, float, channels,
//                    frames, extended, oddChunk, problem }   oddChunk: a chunk of odd length before the sound; problem: why the sound cannot be read, or null
//   readAudio(bytes) -> { rate, bits, float, channels: [Float32Array], frames }
//   wavBytes({ channels, rate, bits, float, dither }) -> Uint8Array   16, 24 or 32-bit whole numbers, or 32-bit float

import { parseWav, parseAiff } from '../wav.js';

export const AUDIO_FILE = /\.(wav|wave|aif|aiff|aifc)$/i;
const text = (v, o) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
const view = async (file, at, n) => new DataView(await file.slice(at, at + n).arrayBuffer());
const other = (problem) => ({ kind: 'other', rate: 0, bits: 0, float: false, channels: 0, frames: 0, extended: false, oddChunk: false, problem });

export async function probe(file) {
  if (file.size < 12) return other('The file is empty');
  const r = await view(file, 0, 12);
  const wav = text(r, 0) === 'RIFF' && text(r, 8) === 'WAVE';
  const aiff = text(r, 0) === 'FORM' && /^AIF[FC]$/.test(text(r, 8));
  if (!wav && !aiff) return other('Not a WAV or AIFF file');
  const out = { ...other(null), kind: wav ? 'wav' : 'aiff' };
  let align = 0; let have = false; let data = -1; let count = -1; let code = 1; let comp = 'NONE';
  for (let at = 12, k = 0; at + 8 <= file.size && k < 200; k++) {
    const c = await view(file, at, 48);
    const id = text(c, 0); const n = c.getUint32(4, wav); const got = c.byteLength - 8;
    if (wav && id === 'fmt ' && n >= 16 && got >= 16) {
      code = c.getUint16(8, true);
      if (code === 0xfffe && n >= 26 && got >= 26) { out.extended = true; code = c.getUint16(32, true); }
      out.channels = c.getUint16(10, true); out.rate = c.getUint32(12, true); align = c.getUint16(20, true); out.bits = c.getUint16(22, true); have = true;
    } else if (wav && id === 'data') data = Math.min(n, file.size - at - 8);
    else if (aiff && id === 'COMM' && n >= 18 && got >= 18) {
      out.channels = c.getUint16(8); count = c.getUint32(10); out.bits = c.getUint16(14);
      out.rate = Math.round((c.getUint32(18) * 2 ** 32 + c.getUint32(22)) * 2 ** ((c.getUint16(16) & 0x7fff) - 16383 - 63));
      if (n >= 22 && got >= 22) comp = text(c, 26);
      have = true;
    } else if (aiff && id === 'SSND') data = Math.min(n, file.size - at - 8) - 8;
    if (have && data >= 0) break;
    if (wav && n & 1) out.oddChunk = true;
    at += 8 + n + (n & 1);
  }
  if (!have || data < 0 || !out.channels || !out.rate) return { ...out, problem: 'The file is damaged' };
  out.float = wav ? code === 3 : /^fl32$/i.test(comp);
  if (wav ? !(code === 1 && [8, 16, 24, 32].includes(out.bits)) && !(code === 3 && out.bits === 32) : !['NONE', 'sowt', 'twos', 'fl32', 'FL32'].includes(comp) || out.bits > 32) return { ...out, problem: 'Compressed, or in a format that is not read here' };
  out.frames = Math.floor(data / (wav ? align || (out.channels * out.bits) / 8 : out.channels * Math.ceil(out.bits / 8)));
  if (aiff) out.frames = Math.min(out.frames, count);
  if (!out.frames) out.problem = 'There is no sound in the file';
  return out;
}

export function readAudio(bytes) {
  const b = bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : bytes;
  const buf = b.byteOffset === 0 && b.byteLength === b.buffer.byteLength ? b.buffer : b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  const v = new DataView(buf);
  const wav = buf.byteLength > 12 && text(v, 0) === 'RIFF';
  const w = wav ? parseWav(buf) : parseAiff(buf);
  let bits = 16; let float = false;
  for (let p = 12; p + 24 <= buf.byteLength;) {
    const id = text(v, p); const n = v.getUint32(p + 4, wav);
    if (id === 'fmt ') { bits = v.getUint16(p + 22, true); const code = v.getUint16(p + 8, true); float = code === 3 || (code === 0xfffe && v.getUint16(p + 32, true) === 3); break; }
    if (id === 'COMM') { bits = v.getUint16(p + 14); float = n >= 22 && /^fl32$/i.test(text(v, p + 26)); break; }
    p += 8 + n + (n & 1);
  }
  return { rate: w.sampleRate, bits, float, channels: w.channels, frames: w.channels[0]?.length ?? 0 };
}

export function wavBytes({ channels, rate, bits = 16, float = false, dither = false }) {
  const n = channels[0].length; const ch = channels.length; const width = bits / 8;
  if (![16, 24, 32].includes(bits) || (float && bits !== 32)) throw new Error(`No WAV with ${bits} bits is written here.`);
  const size = n * ch * width;
  const out = new Uint8Array(44 + size + (size & 1));
  const v = new DataView(out.buffer);
  const put = (o, s) => { for (let i = 0; i < 4; i++) out[o + i] = s.charCodeAt(i); };
  put(0, 'RIFF'); v.setUint32(4, out.length - 8, true); put(8, 'WAVE'); put(12, 'fmt '); v.setUint32(16, 16, true);
  v.setUint16(20, float ? 3 : 1, true); v.setUint16(22, ch, true); v.setUint32(24, rate, true); v.setUint32(28, rate * ch * width, true);
  v.setUint16(32, ch * width, true); v.setUint16(34, bits, true); put(36, 'data'); v.setUint32(40, size, true);
  const full = 2 ** (bits - 1);
  let seed = 0x2545f491; // the dither's noise: the same file each time
  const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; };
  let o = 44;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < ch; c++, o += width) {
      const x = channels[c][i];
      if (float) { v.setFloat32(o, x, true); continue; }
      const s = Math.max(-full, Math.min(full - 1, Math.round(x * full + (dither && x !== 0 ? rnd() - rnd() : 0))));
      if (bits === 16) v.setInt16(o, s, true);
      else if (bits === 24) { out[o] = s & 255; out[o + 1] = (s >> 8) & 255; out[o + 2] = (s >> 16) & 255; } else v.setInt32(o, s, true);
    }
  }
  return out;
}

/** "44.1 kHz 16-bit stereo" */
export function formatText({ rate, bits, float, channels }) {
  const ch = Array.isArray(channels) ? channels.length : channels;
  return `${rate / 1000} kHz ${bits}-bit${float ? ' float' : ''} ${ch === 1 ? 'mono' : ch === 2 ? 'stereo' : `${ch} channels`}`;
}
/** "0:03.250", or "12:00" with whole = true */
export function timeText(s, whole = false) {
  if (whole) { const t = Math.round(s); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; }
  const ms = Math.round(s * 1000);
  return `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
}
