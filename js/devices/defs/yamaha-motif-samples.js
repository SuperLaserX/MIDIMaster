// Yamaha Motif ES: the sound of its waveforms (.W8A, .W8V ...: the second file of every save) and WAV files, both ways. Layout from files the
// operating system 1.08 saved in the project's SH-3 emulator, of WAV files it had loaded (tests/yamaha-motif-es-files.test.js). No DOM.
//
// A waveform has one element (mono) or a left and a right one (stereo) for each key bank: a range of keys and velocities.
// element = { head: Uint8Array(64), data: Uint8Array }   16 bit, high byte first. The head is the RS7000's (yamaha-rs7000-samples.js):
//   +01 key, +08 samples before the loop, +10 played or looped samples, +18 place in the memory, +20 mode (20 once, 40 backwards, 00 loop),
//   +21 low key, +22 last element, +23 high key, +24 low and +25 high velocity, +26 semitones and +27 1/128 semitones around 40h (40 40 is
//   44.1 kHz), +2A start (of the loop), +32 samples from there, +3A pan, +3B 1 at the left one of a pair. Lengths and places: six half bytes.
// A WAV file made from one keeps the heads in a chunk "w8es": unchanged, it becomes the same bytes again.

import { WAVEFORMS, damaged } from './yamaha-motif-files.js';
import { readAudio } from '../../core/sample/file.js';
import { mono, resample, peak, normalize } from '../../core/sample/edit.js';
import { ONCE, BACKWARDS } from './yamaha-rs7000-samples.js';

export { soundsOf, bytesOf, elementsOf, setMode, modeOf } from './yamaha-rs7000-samples.js';

const HEAD = 64, ROWS = 0x200, FIRST = 0x4200, CHUNK = 'w8es', BASE = 44100, MOST = 48000, MEMORY = 0x28000, GAP = 3;
const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const six = (h, o) => { let v = 0; for (let i = 0; i < 6; i++) v = v * 16 + (h[o + i] & 15); return v; };
const putSix = (h, o, v) => { for (let i = 5; i >= 0; i--) { h[o + i] = v & 15; v = Math.floor(v / 16); } };
const even = (n, to) => Math.ceil(n / to) * to;

const placeOf = (e) => six(e.head, 0x18) - six(e.head, 0x2a);
/** Every element has a place in the memory of its own. */
function placed(elements) {
  const at = elements.map((e) => [placeOf(e), framesOf(e)]).sort((a, b) => a[0] - b[0]);
  return at.every(([p, n], i) => p >= MEMORY && (i === at.length - 1 || p + n <= at[i + 1][0]));
}
// ---- What an element is -------------------------------------------------------------------------------------------
const USUAL = [8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000];
const steps = (rate) => Math.round(12 * 128 * Math.log2(rate / BASE));
const rateOf = (h) => { const s = (h[0x26] - 64) * 128 + h[0x27] - 64; return USUAL.find((r) => steps(r) === s) ?? Math.round(BASE * 2 ** (s / 1536)); };
export const framesOf = (e) => e.data.length / 2;
/** { key, low, high, softest, loudest, rate, frames, loop: { start, end } | null } (end: its last sample) */
export function elementInfo(e) {
  const h = e.head, frames = framesOf(e), start = six(h, 0x2a), long = six(h, 0x10);
  return { key: h[1], low: h[0x21], high: h[0x23], softest: h[0x24], loudest: h[0x25], rate: rateOf(h), frames, backwards: !!(h[0x20] & BACKWARDS), loop: !(h[0x20] & (ONCE | BACKWARDS)) && long ? { start, end: Math.min(frames, start + long) - 1 } : null };
}
/** The keys and velocities a sound plays on, and its own key. */
export function setRange(sound, { key, low, high, softest, loudest }) {
  for (const { head: h } of sound) { if (key !== undefined) h[1] = key; if (low !== undefined) h[0x21] = low; if (high !== undefined) h[0x23] = high; if (softest !== undefined) h[0x24] = softest; if (loudest !== undefined) h[0x25] = loudest; }
}

// ---- WAV files ----------------------------------------------------------------------------------------------------
const tag = (b, o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
const chunk = (id, body) => { const o = new Uint8Array(8 + body.length + (body.length & 1)); for (let i = 0; i < 4; i++) o[i] = id.charCodeAt(i); view(o).setUint32(4, body.length, true); o.set(body, 8); return o; };
function chunks(b) { const v = view(b), out = {}; for (let p = 12; p + 8 <= b.length;) { const n = v.getUint32(p + 4, true); out[tag(b, p)] ??= b.subarray(p + 8, Math.min(b.length, p + 8 + n)); p += 8 + n + (n & 1); } return out; }
const join = (list) => { const o = new Uint8Array(list.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of list) { o.set(x, p); p += x.length; } return o; };
/** One sound (one element or a pair) as a WAV file with its key and loop. */
export function toWav(sound) {
  const i = elementInfo(sound[0]), ch = sound.length, n = i.frames, pcm = new Uint8Array(n * ch * 2);
  sound.forEach((e, c) => { for (let k = 0; k < n; k++) { pcm[(k * ch + c) * 2] = e.data[k * 2 + 1]; pcm[(k * ch + c) * 2 + 1] = e.data[k * 2]; } });
  const fmt = new Uint8Array(16), f = view(fmt), smpl = new Uint8Array(i.loop ? 60 : 36), s = view(smpl);
  f.setUint16(0, 1, true); f.setUint16(2, ch, true); f.setUint32(4, i.rate, true); f.setUint32(8, i.rate * ch * 2, true); f.setUint16(12, ch * 2, true); f.setUint16(14, 16, true);
  s.setUint32(8, Math.round(1e9 / i.rate), true); s.setUint32(12, i.key, true);
  if (i.loop) { s.setUint32(28, 1, true); s.setUint32(44, i.loop.start, true); s.setUint32(48, i.loop.end, true); }
  const body = join([chunk('fmt ', fmt), chunk('data', pcm), chunk('smpl', smpl), chunk(CHUNK, join([Uint8Array.of(1, ch), ...sound.map((e) => e.head)]))]), out = new Uint8Array(12 + body.length);
  out.set(chunk('RIFF', new Uint8Array(0))); out.set([87, 65, 86, 69], 8); view(out).setUint32(4, out.length - 8, true); out.set(body, 12);
  return out;
}
/** The same sound again from such a WAV file, or null: it is another file, or its rate, length, key or loop was changed. */
export function fromOwnWav(b) {
  if (b.length < 44 || tag(b, 0) !== 'RIFF' || tag(b, 8) !== 'WAVE') return null;
  const c = chunks(b), own = c[CHUNK], fmt = c['fmt '], pcm = c.data, smpl = c.smpl;
  if (!own || own[0] !== 1 || !fmt || !pcm || fmt.length < 16) return null;
  const ch = own[1], f = view(fmt), n = pcm.length / 2 / ch;
  if ((ch !== 1 && ch !== 2) || own.length !== 2 + ch * HEAD || f.getUint16(0, true) !== 1 || f.getUint16(2, true) !== ch || f.getUint16(14, true) !== 16 || !Number.isInteger(n)) return null;
  const sound = Array.from({ length: ch }, (_, k) => {
    const data = new Uint8Array(n * 2);
    for (let i = 0; i < n; i++) { data[i * 2] = pcm[(i * ch + k) * 2 + 1]; data[i * 2 + 1] = pcm[(i * ch + k) * 2]; }
    return { head: own.slice(2 + k * HEAD, 2 + (k + 1) * HEAD), data };
  });
  const i = elementInfo(sound[0]), h = sound[0].head, s = smpl?.length >= 36 ? view(smpl) : null, l = s && smpl.length >= 60 && s.getUint32(28, true) ? { start: s.getUint32(44, true), end: s.getUint32(48, true) } : null;
  const same = f.getUint32(4, true) === i.rate && (!s || s.getUint32(12, true) === i.key) && l?.start === i.loop?.start && l?.end === i.loop?.end && six(h, 0x2a) + six(h, 0x32) === n;
  return same ? sound : null;
}

/** A new element. loop: { start, end } or null; pair: 0 left, 1 right. */
function newElement(pcm, { rate, key, low, high, loop = null, pair = null }) {
  const n = pcm.length, h = new Uint8Array(HEAD), data = new Uint8Array(n * 2), s = steps(rate) + 64, start = loop ? loop.start : 0, long = loop ? loop.end - loop.start + 1 : n;
  for (let i = 0; i < n; i++) { data[i * 2] = (pcm[i] >> 8) & 255; data[i * 2 + 1] = pcm[i] & 255; }
  h[1] = key; h[2] = 1; putSix(h, 0x08, start); putSix(h, 0x10, long); h[0x17] = 4;
  h[0x20] = loop ? 0 : ONCE; h[0x21] = low; h[0x23] = high; h[0x24] = 1; h[0x25] = 127; h[0x26] = 64 + Math.floor(s / 128); h[0x27] = s & 127;
  putSix(h, 0x2a, start); putSix(h, 0x32, n - start); h[0x39] = pair === null ? 4 : 3; h[0x3a] = pair === null ? 64 : pair ? 127 : 1; h[0x3b] = Number(pair === 0); h.set([0, 255, 255, 255], 0x3c);
  return { head: h, data };
}
/** A WAV or AIFF file as a sound: { sound, own (its bytes were the unit's), text (what was done to it) }. key: its only key, null: all keys. */
export async function fromAudio(bytes, key = null, say = () => true) {
  const mine = fromOwnWav(bytes);
  if (mine) return { sound: mine, own: true, text: '' };
  const file = readAudio(bytes), done = [];
  if (!file.frames || !file.channels.length) throw new Error('There is no sound in the file.');
  const c = tag(bytes, 0) === 'RIFF' ? chunks(bytes).smpl : null, s = c?.length >= 36 ? view(c) : null;
  let ch = file.channels, rate = file.rate, loop = s && c.length >= 60 && s.getUint32(28, true) ? { start: s.getUint32(44, true), end: s.getUint32(48, true) } : null;
  if (ch.length > 2) { ch = mono(ch, 'mix'); done.push(`${file.channels.length} channels mixed to one`); }
  if (rate > MOST) { ch = await resample(ch, rate, BASE, say); if (loop) loop = { start: Math.round((loop.start * BASE) / rate), end: Math.round(((loop.end + 1) * BASE) / rate) - 1 }; done.push(`${rate / 1000} kHz changed to 44.1 kHz`); rate = BASE; }
  if (peak(ch) > 1) { ch = normalize(ch, 0); done.push('level lowered'); }
  const n = ch[0].length;
  if (loop && !(loop.start < loop.end && loop.start < n)) loop = null;
  if (loop) loop.end = Math.min(loop.end, n - 1);
  const root = s ? Math.min(127, s.getUint32(12, true)) : 60, o = { rate, loop, key: key ?? root, low: key ?? 0, high: key ?? 127 };
  const pcm = ch.map((x) => Int16Array.from(x, (v) => Math.max(-32768, Math.min(32767, Math.round(v * 32768)))));
  return { sound: pcm.map((x, i) => newElement(x, { ...o, pair: pcm.length === 2 ? i : null })), own: false, text: done.join(', ') };
}

// ---- The unit's file, of a unit of the line (F: motifFiles of yamaha-motif-files.js) -----------------------------------
export function motifSamples({ name }, { fileKind, soundHead, KINDS, extensions }) {
  const FILES = KINDS.map((k) => `.${extensions(k)[1]}`).join(', ');
  /** The sound in a .W8? file: Map(row -> elements); the first file says which waveform has which row. */
  function readWaves(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), v = view(b), out = new Map();
    if (fileKind(b) !== 'sound') throw new Error(`Not a ${name} sound file (${FILES}).`);
    if (b.length < FIRST) throw damaged();
    for (let row = 0; row < WAVEFORMS; row++) {
      let p = v.getUint32(ROWS + row * 16);
      const n = v.getUint32(ROWS + 4 + row * 16), list = [];
      if (p === 0xffffffff) continue;
      for (let i = 0; i < n; i++) {
        const from = p + 16 + HEAD, size = from <= b.length ? v.getUint32(p) : Infinity;
        if (from + size > b.length) throw damaged();
        list.push({ head: b.slice(p + 16, from), data: b.slice(from, from + size) });
        p = even(from + size, 16);
      }
      out.set(row, list);
    }
    return out;
  }
  /** samples: [{ no, elements }] as such a file, one row after the other. Places in the memory are counted anew when a new element has none. */
  function writeWaves(samples) {
    const list = samples.filter((s) => s.elements?.length).sort((a, b) => a.no - b.no), keep = placed(list.flatMap((s) => s.elements));
    const size = list.reduce((n, s) => s.elements.reduce((m, e) => m + even(16 + HEAD + e.data.length, 16), n), FIRST), o = new Uint8Array(size).fill(255), v = view(o);
    o.set(soundHead()); v.setUint32(0x80, 0x3d);
    let p = FIRST, place = MEMORY;
    for (const [row, s] of list.entries()) {
      v.setUint32(ROWS + row * 16, p); v.setUint32(ROWS + 4 + row * 16, s.elements.length);
      for (const e of s.elements) {
        const h = Uint8Array.from(e.head);
        if (!keep) putSix(h, 0x18, place + six(h, 0x2a));
        v.setUint32(p, e.data.length); o.set(h, p + 16); o.set(e.data, p + 16 + HEAD);
        place += framesOf(e) + GAP; p += even(16 + HEAD + e.data.length, 16);
      }
    }
    return o;
  }
  return { readWaves, writeWaves };
}
