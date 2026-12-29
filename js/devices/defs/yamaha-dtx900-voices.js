// Yamaha DTX900: a user voice (one sample, mono or stereo) as the record of its files (VCE) and as a WAV file, both ways. Layout from files its operating
// system 1.10 saved after it had loaded WAV files (docs/devices/yamaha-dtx900.md). No DOM.
//
// record = 80 bytes of head, then 16-bit samples, high byte first: all of the left side, then all of the right side. Head: +00 name (10), +1F sides,
// +23 play mode, +34 sample rate, +38 start, +3C loop start, +40 end, +44 length (in samples of one side), +48 / +4C places in the memory.
// A WAV file made from one keeps the head in a chunk "dtx9": unchanged, it becomes the same bytes again.
import { readAudio } from '../../core/sample/file.js';
import { mono, resample, peak, normalize } from '../../core/sample/edit.js';

export const HEAD = 80, NAME = 10, MODES = ['Loop', 'Oneshot', 'Reverse'], VOICES = 1016;
const CHUNK = 'dtx9', BASE = 44100, PLACE = 0x40005010, view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength), clean = (s) => String(s).replace(/[^ -~]/g, ' ');
/** { name, sides, mode, rate, start, loop, end, frames } */
export function voiceInfo(d) {
  const v = view(d);
  if (d.length < HEAD) throw new Error('This voice is damaged.');
  const x = { name: String.fromCharCode(...d.subarray(0, NAME)).trimEnd(), sides: d[0x1f], mode: d[0x23], rate: v.getUint32(0x34), start: v.getUint32(0x38), loop: v.getUint32(0x3c), end: v.getUint32(0x40), frames: v.getUint32(0x44) };
  if ((x.sides !== 1 && x.sides !== 2) || d.length < HEAD + x.frames * x.sides * 2) throw new Error('This voice is damaged.');
  return x;
}
/** The same voice with other settings; the sound stays. */
export function setVoice(d, x) {
  const o = Uint8Array.from(d), v = view(o), n = voiceInfo(o).frames, at = (k) => Math.max(0, Math.min(n, Math.round(x[k])));
  if (x.name !== undefined) clean(x.name).padEnd(NAME).slice(0, NAME).split('').forEach((c, i) => { o[i] = c.charCodeAt(0); });
  if (x.mode !== undefined) o[0x23] = x.mode;
  if (x.start !== undefined) v.setUint32(0x38, at('start'));
  if (x.loop !== undefined) v.setUint32(0x3c, at('loop'));
  if (x.end !== undefined) v.setUint32(0x40, at('end'));
  return o;
}
/** Each side as numbers from -1 to 1. */
export function sidesOf(d) {
  const x = voiceInfo(d), v = view(d);
  return Array.from({ length: x.sides }, (_, s) => Float32Array.from({ length: x.frames }, (_n, i) => v.getInt16(HEAD + 2 * (s * x.frames + i)) / 32768));
}
function make(name, sides, rate, loop) {
  const n = sides[0].length, d = new Uint8Array(HEAD + 2 * n * sides.length), v = view(d);
  d.set([0, 1], 0x0c); d.set([0x7f, 1, 0x7f, 0x7f, 0x40, 0, 0, 0x3c, 0x40, 0x40], 0x15);
  d[0x1f] = sides.length; d[0x23] = loop ? 0 : 1;
  v.setUint32(0x34, rate); v.setUint32(0x38, 0); v.setUint32(0x3c, loop ? loop.start : 0); v.setUint32(0x40, loop ? loop.end + 1 : n); v.setUint32(0x44, n); v.setUint32(0x48, PLACE); if (sides[1]) v.setUint32(0x4c, PLACE + 2 * n);
  sides.forEach((x, s) => x.forEach((y, i) => v.setInt16(HEAD + 2 * (s * n + i), Math.max(-32768, Math.min(32767, Math.round(y * 32768))))));
  return setVoice(d, { name });
}
// ---------------------------------------------------------------- WAV files
const tag = (b, o) => String.fromCharCode(...b.subarray(o, o + 4));
function chunks(b) { const v = view(b), out = {}; if (b.length < 12 || tag(b, 0) !== 'RIFF' || tag(b, 8) !== 'WAVE') return out; for (let p = 12; p + 8 <= b.length;) { const n = v.getUint32(p + 4, true); out[tag(b, p)] ??= b.subarray(p + 8, Math.min(b.length, p + 8 + n)); p += 8 + n + (n & 1); } return out; }
const loopOf = (c) => { const s = c.smpl?.length >= 60 ? view(c.smpl) : null; return s && s.getUint32(28, true) ? { start: s.getUint32(44, true), end: s.getUint32(48, true) } : null; };
export function toWav(d) {
  const x = voiceInfo(d), n = x.frames * x.sides * 2, parts = [], v = view(d), looped = x.mode === 0 && x.loop < x.end;
  const chunk = (id, size, fill) => { const o = new Uint8Array(8 + size + (size & 1)), w = view(o); for (let i = 0; i < 4; i++) o[i] = id.charCodeAt(i); w.setUint32(4, size, true); fill(view(o.subarray(8)), o.subarray(8)); parts.push(o); };
  chunk('fmt ', 16, (w) => { w.setUint16(0, 1, true); w.setUint16(2, x.sides, true); w.setUint32(4, x.rate, true); w.setUint32(8, x.rate * x.sides * 2, true); w.setUint16(12, x.sides * 2, true); w.setUint16(14, 16, true); });
  chunk('data', n, (w) => { for (let s = 0; s < x.sides; s++) for (let i = 0; i < x.frames; i++) w.setInt16(2 * (i * x.sides + s), v.getInt16(HEAD + 2 * (s * x.frames + i)), true); });
  chunk('smpl', looped ? 60 : 36, (w) => { w.setUint32(8, Math.round(1e9 / x.rate), true); w.setUint32(12, 60, true); if (looped) { w.setUint32(28, 1, true); w.setUint32(44, x.loop, true); w.setUint32(48, x.end - 1, true); } });
  chunk(CHUNK, HEAD, (_w, o) => o.set(d.subarray(0, HEAD)));
  const size = parts.reduce((a, p) => a + p.length, 12), out = new Uint8Array(size); out.set([82, 73, 70, 70]); view(out).setUint32(4, size - 8, true); out.set([87, 65, 86, 69], 8);
  let p = 12; for (const q of parts) { out.set(q, p); p += q.length; }
  return out;
}
/** The same record again from such a WAV file, or null: another file, or its rate, length or loop was changed. */
function fromOwn(b) {
  const c = chunks(b), own = c[CHUNK], f = c['fmt '] && view(c['fmt ']);
  if (own?.length !== HEAD || !f || !c.data || f.getUint16(0, true) !== 1 || f.getUint16(14, true) !== 16) return null;
  const v = view(own), sides = own[0x1f], n = v.getUint32(0x44), w = view(c.data), l = loopOf(c), loop = v.getUint32(0x3c), end = v.getUint32(0x40);
  if (f.getUint16(2, true) !== sides || f.getUint32(4, true) !== v.getUint32(0x34) || c.data.length !== n * sides * 2 || (own[0x23] === 0 && loop < end ? l?.start !== loop || l?.end !== end - 1 : l)) return null;
  const d = new Uint8Array(HEAD + c.data.length), o = view(d); d.set(own);
  for (let s = 0; s < sides; s++) for (let i = 0; i < n; i++) o.setInt16(HEAD + 2 * (s * n + i), w.getInt16(2 * (i * sides + s), true));
  return d;
}
/** A WAV or AIFF file as a voice: { data, own, text (what was done to it) }. */
export async function fromAudio(bytes, name = 'Voice', say = () => true) {
  const mine = fromOwn(bytes);
  if (mine) return { data: mine, own: true, text: '' };
  const file = readAudio(bytes), done = [];
  if (!file.frames || !file.channels.length) throw new Error('There is no sound in the file.');
  let ch = file.channels, rate = file.rate, loop = loopOf(chunks(bytes));
  if (ch.length > 2) { ch = mono(ch, 'mix'); done.push(`${file.channels.length} channels mixed to one`); }
  if (rate > BASE) { ch = await resample(ch, rate, BASE, say); if (loop) loop = { start: Math.round(loop.start * BASE / rate), end: Math.round((loop.end + 1) * BASE / rate) - 1 }; done.push(`${rate / 1000} kHz changed to 44.1 kHz`); rate = BASE; }
  if (peak(ch) > 1) { ch = normalize(ch, 0); done.push('level lowered'); }
  const n = ch[0].length; if (loop) loop.end = Math.min(loop.end, n - 1);
  if (loop && loop.start >= loop.end) loop = null;
  return { data: make(name, ch, rate, loop), own: false, text: done.join(', ') };
}
// ---------------------------------------------------------------- numbers: USR-A 001 is 0, USR-B 001 is 256
export const placeOf = (no) => [no >> 8, (no & 255) + 1], PLACES = Array.from({ length: 8 * 127 }, (_, i) => Math.floor(i / 127) << 8 | i % 127);
export const placeText = (no) => `USR-${'ABCDEFGH'[no >> 8] ?? '?'} ${String((no & 255) + 1).padStart(3, '0')}`;
export const SHORTEST = 8; // samples between the start or the loop and the end: with 8 the unit takes the voice, with 1 it refuses it
