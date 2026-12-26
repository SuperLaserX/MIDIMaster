// Yamaha SU700: its samples (.SSP files) and WAV files, both ways. A .SSP is an AIFF file whose sound stands in a chunk of the maker's own:
// the samples in turned groups of four bytes, the left and the right channel one after the other, each at a multiple of 512. Layout from
// files the operating system 1.03 saved in the project's emulator, of files it had imported (tests/yamaha-su700-emu.test.js). No DOM.
//
// sample = { channels: [Int16Array | Int8Array], bits: 16 | 8, rate, start, end, name, head, sides: [{ head, tail }] | null }
// A WAV file made from one keeps what a WAV has no place for in a chunk "su7k": unchanged, it becomes the same bytes again.

import { tag, put, join } from './yamaha-su700-files.js';
import { readAudio } from '../../core/sample/file.js';
import { mono, resample, peak, normalize } from '../../core/sample/edit.js';

const BLOCK = 0x200, CHUNK = 'su7k', START = 0x32, STOP = 0x44, NAME = 0x5a, APPL = 0x7e;
/** The rates it takes as they are: its import took 16 kHz too. */
export const LOWEST = 8000, HIGHEST = 48000;
const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const pad = (n) => Math.ceil(n / BLOCK) * BLOCK;
const wide = (bits) => bits / 8;
/** The length the unit writes: whole groups of four bytes. */
export const roundSize = (size) => (size + 3) & ~3;

export const isSample = (b) => b.length >= BLOCK && tag(b, 0) === 'FORM' && tag(b, 8) === 'AIFF' && tag(b, APPL) === 'APPL' && tag(b, APPL + 8) === 'SU7M';
/** A rate as the 80 bit number AIFF has, and back. */
function putRate(b, o, rate) { const e = Math.floor(Math.log2(rate)); view(b).setUint16(o, 16383 + e); view(b).setUint32(o + 2, rate * 2 ** (31 - e)); }
const getRate = (b, o) => Math.round(view(b).getUint32(o + 2) * 2 ** (view(b).getUint16(o) - 16383 - 31));

/** The sound of one side out of its bytes: groups of four bytes are turned round. */
function unpack(b, frames, bits) {
  const o = bits === 16 ? new Int16Array(frames) : new Int8Array(frames);
  if (bits === 16) for (let i = 0; i < frames; i++) { const p = (i ^ 1) * 2; o[i] = (b[p] << 8) | b[p + 1]; } else for (let i = 0; i < frames; i++) o[i] = b[i ^ 3];
  return o;
}
function pack(x, bits, size) {
  const o = new Uint8Array(size);
  if (bits === 16) for (let i = 0; i < x.length; i++) { const p = (i ^ 1) * 2; o[p] = (x[i] >> 8) & 255; o[p + 1] = x[i] & 255; } else for (let i = 0; i < x.length; i++) o[i ^ 3] = x[i] & 255;
  return o;
}

export function readSample(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), v = view(b);
  if (!isSample(b)) throw new Error('Not an SU700 sample (.SSP).');
  const ch = v.getUint16(0x14), frames = v.getUint32(0x16), bits = v.getUint16(0x1a), sides = [], channels = [];
  for (let c = 0, p = 0; c < ch; c++) {
    const size = frames * wide(bits), from = p + BLOCK;
    if (from + size > b.length) throw new Error('The sample is damaged or cut short.');
    channels.push(unpack(b.subarray(from, from + pad(size)), frames, bits));
    sides.push({ head: b.slice(p, from), tail: b.slice(from + (size & ~3), Math.min(b.length, from + pad(size))) });
    p = from + pad(size);
  }
  return { channels, bits, rate: getRate(b, 0x1c), start: v.getUint32(START), end: v.getUint32(STOP), name: tag(b, NAME, 8).trimEnd(), sides };
}

/** The first 512 bytes of a file, and the 512 before the right side. */
function heads({ channels, bits, rate, start, end, name }) {
  const n = channels[0].length, size = n * wide(bits), long = pad(size), h = new Uint8Array(BLOCK), v = view(h);
  put(h, 0, 'FORM'); v.setUint32(4, channels.length * (BLOCK + long) - 8);
  put(h, 8, 'AIFFCOMM'); v.setUint32(0x10, 18); v.setUint16(0x14, channels.length); v.setUint32(0x16, n); v.setUint16(0x1a, bits); putRate(h, 0x1c, rate);
  put(h, 0x26, 'MARK'); v.setUint32(0x2a, 0x24); v.setUint16(0x2e, 2);
  v.setUint16(0x30, 1); v.setUint32(START, start); h[0x36] = 11; put(h, 0x37, 'START POINT');
  v.setUint16(0x42, 2); v.setUint32(STOP, end); h[0x48] = 9; put(h, 0x49, 'END POINT');
  put(h, 0x52, 'NAME'); v.setUint32(0x56, 8); put(h, NAME, name.slice(0, 8).padEnd(8));
  put(h, 0x62, 'INST'); v.setUint32(0x66, 20); h.set([0x3c, 0, 0, 0x7f, 1, 0x7f, 0, 0, 0, 0, 0, 1, 0, 2, 0, 0, 0, 1, 0, 2], 0x6a);
  put(h, APPL, 'APPL'); v.setUint32(APPL + 4, BLOCK + long - APPL - 8); put(h, APPL + 8, 'SU7M'); v.setUint32(APPL + 12, roundSize(size)); v.setUint16(APPL + 16, BLOCK - APPL - 18);
  if (channels.length === 1) return [h];
  const r = new Uint8Array(BLOCK), w = view(r);
  put(r, 0, 'APPL'); w.setUint32(4, BLOCK + long - 8); put(r, 8, 'SU7R'); w.setUint32(12, roundSize(size)); w.setUint16(16, BLOCK - 18);
  return [h, r];
}
/** The file. `sides` holds what stood in it beside the sound, so that a sample that was only opened becomes the same bytes. */
export function writeSample(s) {
  const size = s.channels[0].length * wide(s.bits), at = size & ~3, list = heads(s);
  return join(s.channels.flatMap((x, c) => {
    const data = pack(x, s.bits, pad(size)), side = s.sides?.[c], from = c ? 18 : APPL + 18;
    if (side) { list[c].set(side.head.subarray(from), from); data.set(side.tail, at); }
    return [list[c], data];
  }));
}
/** The sound alone, as a set of floppies holds it: each side to a multiple of 512, and back. */
export const toSides = (s) => s.channels.map((x, c) => { const size = x.length * wide(s.bits), o = pack(x, s.bits, pad(size)); if (s.sides?.[c]) o.set(s.sides[c].tail, size & ~3); return o; });
export function fromSides(list, { bits, frames, rate, start, end, name }) {
  const size = frames * wide(bits);
  if (list.some((b) => b.length < size)) throw new Error(`The sample ${name} is damaged.`);
  return { channels: list.map((b) => unpack(b, frames, bits)), bits, rate, start, end, name, sides: list.map((b) => ({ head: new Uint8Array(BLOCK), tail: b.slice(size & ~3) })) };
}
/** Bytes the file takes. */
export const sizeOf = (s) => s.channels.length * (BLOCK + pad(s.channels[0].length * wide(s.bits)));
export const framesOf = (s) => s.channels[0].length;

/**
 * The beats of a loop and its tempo, as the unit finds them for a new sample: a power of two from 1 to 128 beats, the tempo between 50 and 190
 * and as near to 120 as can be. null: it finds none ("CANNOT FIND LOOP"). { beats, tempo (x 10) }
 */
export function findLoop(frames, rate) {
  const round = (a, b) => Math.floor(a / b) + (a % b > b >> 1 ? 1 : 0), long = round(frames, 75);
  if (!long) return null;
  for (let beats = 4, k = 0; k < 16; k++) {
    const tempo = round(rate * 8 * beats, long);
    if (tempo > 1900) { if (beats === 1) return null; beats >>= 1; continue; }
    if (tempo < 500) { if (beats === 128) return null; beats <<= 1; continue; }
    if (tempo >= 1200) {
      const half = tempo >> 1;
      if (half >= 1200) { if (beats === 1) return null; beats >>= 1; continue; }
      return tempo - 1200 <= 1200 - half || beats === 1 ? { beats, tempo } : { beats: beats >> 1, tempo: half };
    }
    const twice = tempo * 2;
    if (twice < 1200) { if (beats === 128) return { beats, tempo }; beats <<= 1; continue; }
    return 1200 - tempo <= twice - 1200 || beats === 128 ? { beats, tempo } : { beats: beats << 1, tempo: twice };
  }
  return null;
}

// ---- WAV files --------------------------------------------------------------------------------------------------------
const chunk = (id, body) => { const o = new Uint8Array(8 + body.length + (body.length & 1)); put(o, 0, id); view(o).setUint32(4, body.length, true); o.set(body, 8); return o; };
function chunks(b) { const v = view(b), out = {}; for (let p = 12; p + 8 <= b.length;) { const n = v.getUint32(p + 4, true); out[tag(b, p)] ??= b.subarray(p + 8, Math.min(b.length, p + 8 + n)); p += 8 + n + (n & 1); } return out; }
/** A sample as a WAV file (8 or 16 bit, as it is) with its start and end as cue points. */
export function toWav(s) {
  const ch = s.channels.length, n = framesOf(s), w = wide(s.bits), pcm = new Uint8Array(n * ch * w);
  s.channels.forEach((x, c) => { for (let i = 0; i < n; i++) { const p = (i * ch + c) * w; if (w === 1) pcm[p] = x[i] + 128; else { pcm[p] = x[i] & 255; pcm[p + 1] = (x[i] >> 8) & 255; } } });
  const fmt = new Uint8Array(16), f = view(fmt), cue = new Uint8Array(4 + 48), q = view(cue);
  f.setUint16(0, 1, true); f.setUint16(2, ch, true); f.setUint32(4, s.rate, true); f.setUint32(8, s.rate * ch * w, true); f.setUint16(12, ch * w, true); f.setUint16(14, s.bits, true);
  q.setUint32(0, 2, true);
  [s.start, s.end].forEach((at, i) => { const o = 4 + i * 24; q.setUint32(o, i + 1, true); q.setUint32(o + 4, at, true); put(cue, o + 8, 'data'); q.setUint32(o + 20, at, true); });
  const own = join([Uint8Array.of(1, ch), Uint8Array.from(s.name.padEnd(8), (c) => c.charCodeAt(0)), ...(s.sides ?? []).flatMap((x) => [x.head, x.tail])]);
  const body = join([chunk('fmt ', fmt), chunk('data', pcm), chunk('cue ', cue), chunk(CHUNK, own)]), out = new Uint8Array(12 + body.length);
  put(out, 0, 'RIFF'); view(out).setUint32(4, out.length - 8, true); put(out, 8, 'WAVE'); out.set(body, 12);
  return out;
}
/** The same sample again from such a WAV file, or null when the sound was changed or it is another file. */
export function fromOwnWav(b) {
  if (b.length < 44 || tag(b, 0) !== 'RIFF' || tag(b, 8) !== 'WAVE') return null;
  const c = chunks(b), own = c[CHUNK], fmt = c['fmt '], pcm = c.data, cue = c['cue '];
  if (!own || own[0] !== 1 || !fmt || !pcm || fmt.length < 16) return null;
  const f = view(fmt), ch = f.getUint16(2, true), bits = f.getUint16(14, true), rate = f.getUint32(4, true), w = bits / 8;
  if (f.getUint16(0, true) !== 1 || ch !== own[1] || ch < 1 || ch > 2 || (bits !== 8 && bits !== 16)) return null;
  const n = pcm.length / ch / w, size = n * w, behind = pad(size) - (size & ~3), sides = [];
  if (!Number.isInteger(n)) return null;
  if (own.length > 10) {
    if (own.length !== 10 + ch * (BLOCK + behind)) return null;
    for (let i = 0, p = 10; i < ch; i++) { sides.push({ head: own.slice(p, p + BLOCK), tail: own.slice(p + BLOCK, p + BLOCK + behind) }); p += BLOCK + behind; }
    const h = view(sides[0].head);
    if (h.getUint32(0) && (h.getUint32(0x16) !== n || h.getUint16(0x1a) !== bits || getRate(sides[0].head, 0x1c) !== rate)) return null;
  }
  const channels = Array.from({ length: ch }, (_, k) => { const o = bits === 16 ? new Int16Array(n) : new Int8Array(n); for (let i = 0; i < n; i++) { const p = (i * ch + k) * w; o[i] = w === 1 ? pcm[p] - 128 : pcm[p] | (pcm[p + 1] << 8); } return o; });
  const q = cue?.length >= 52 ? view(cue) : null, at = (i, or) => (q ? Math.min(n - 1, q.getUint32(4 + i * 24 + 20, true)) : or);
  const start = at(0, 0), end = at(1, n - 1);
  // the last group of four holds bytes behind the sound: they count only while the sound ends as it did
  for (const [k, s] of sides.entries()) { const last = pack(channels[k].subarray((size & ~3) / w), bits, 4); for (let i = 0; i < (size & 3); i++) { const p = bits === 16 ? i ^ 2 : i ^ 3; if (s.tail[p] !== last[p]) return null; } }
  return { channels, bits, rate, start: start < end ? start : 0, end: start < end ? end : n - 1, name: tag(own, 2, 8).trimEnd(), sides: sides.length ? sides : null };
}
const NAME_SIGNS = /[^0-9A-Z #+-]/g;
export const cleanName = (name) => String(name).toUpperCase().replace(NAME_SIGNS, '').trim().slice(0, 8);
/** A WAV or AIFF file as a sample: { sample, own (it came from here unchanged), text (what was done to it) }. */
export async function fromAudio(bytes, name = '', say = () => true) {
  const mine = fromOwnWav(bytes);
  if (mine) return { sample: mine, own: true, text: '' };
  const file = readAudio(bytes), done = [];
  if (!file.frames || !file.channels.length) throw new Error('There is no sound in the file.');
  let ch = file.channels, rate = file.rate;
  if (ch.length > 2) { ch = mono(ch, 'mix'); done.push(`${file.channels.length} channels mixed to one`); }
  if (rate < LOWEST || rate > HIGHEST) { const to = rate > HIGHEST ? 44100 : 11025; ch = await resample(ch, rate, to, say); done.push(`${rate / 1000} kHz changed to ${to / 1000} kHz`); rate = to; }
  if (peak(ch) > 1) { ch = normalize(ch, 0); done.push('level lowered'); }
  const bits = file.bits === 8 ? 8 : 16, top = bits === 8 ? 127 : 32767;
  const channels = ch.map((x) => (bits === 8 ? Int8Array : Int16Array).from(x, (v) => Math.max(-top - 1, Math.min(top, Math.round(v * (top + 1))))));
  const n = channels[0].length;
  if (n < 16) throw new Error('The sound is too short.');
  return { sample: { channels, bits, rate, start: 0, end: n - 5, name: cleanName(name), sides: null }, own: false, text: done.join(', ') };
}
