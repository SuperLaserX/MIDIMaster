// The patch file (.MV0) of the Roland MV-8000 and MV-8800: one patch with its samples. Read from the units' own reader and
// writer, which give and take the same bytes (docs/devices/roland-mv-8000.md). All numbers have the high byte first.
//
//   "MVFF" size, 117, "PAT ", then
//     "FMT " size, version 0, 1, number of samples
//     "PRM " size, version 3, part number, the patch (15,854 bytes)
//     "SMPL" size, version 0, then for each sample
//       "PRM " size, version 2, sample number, 30 bytes: name, points, key, tempo
//       "WAVE" size, version 0, 16-bit words, left and right in turn
// A size counts the bytes after itself. Older files: patch version 2, sample version 0 (48 bytes) and 1 (no points: the
// unit then ends the sample four bytes early, and so does this page).
import { resample } from '../../core/sample/edit.js';
import { PATCH, NAME, NAME_CHARS, PARTIALS, LAYERS, layer, setLayer, common, setCommon, samplesOf } from './roland-mv8000-patch.js';

export const RATE = 44100, RECORD = 30, MAX_NUMBER = 9999;
const u32 = (b, at) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0, u16 = (b, at) => (b[at] << 8) | b[at + 1];
const put32 = (b, at, v) => { b[at] = v >>> 24; b[at + 1] = v >>> 16; b[at + 2] = v >>> 8; b[at + 3] = v; }, put16 = (b, at, v) => { b[at] = v >> 8; b[at + 1] = v; };
const nameAt = (b, at) => String.fromCharCode(...b.subarray(at, at + 4));

/** The chunks in b from `at` to `end`: [{ id, at, end }], at behind the size. */
function chunks(b, at, end) {
  const out = [];
  while (at + 8 <= end) { const n = u32(b, at + 4), c = { id: nameAt(b, at), at: at + 8, end: at + 8 + n }; if (c.end > end) throw new Error('The file is not complete.'); out.push(c); at = c.end; }
  return out;
}

/** One sample of a file: { number, record (30 bytes), data (words, high byte first) } with its values by name. */
export class Sample {
  constructor(number, record, data) { this.number = number; this.record = record; this.data = data; }
  get name() { return String.fromCharCode(...this.record.subarray(0, NAME)).replace(/\0/g, ' ').trimEnd(); }
  set name(t) { for (let i = 0; i < NAME; i++) this.record[i] = (NAME_CHARS.includes(t[i] ?? ' ') ? t[i] ?? ' ' : ' ').charCodeAt(0); }
  get start() { return u32(this.record, 12); } set start(v) { put32(this.record, 12, v); }
  get loop() { return u32(this.record, 16); } set loop(v) { put32(this.record, 16, v); }
  get end() { return u32(this.record, 20); } set end(v) { put32(this.record, 20, v); }
  get category() { return this.record[24]; } set category(v) { this.record[24] = v; }
  get key() { return this.record[25]; } set key(v) { this.record[25] = v; }
  get stereo() { return this.record[26] === 1; } set stereo(v) { this.record[26] = v ? 1 : 0; }
  get bpm() { return u16(this.record, 28) / 100; } set bpm(v) { put16(this.record, 28, Math.round(v * 100)); }
  get frames() { return this.data.length / (this.stereo ? 4 : 2); }
  /** 16-bit values, one array for each channel. */
  channels() { const n = this.frames, c = this.stereo ? 2 : 1; return Array.from({ length: c }, (_, k) => Int16Array.from({ length: n }, (_, i) => (u16(this.data, 2 * (i * c + k)) << 16) >> 16)); }
  setChannels(pcm) { const c = pcm.length, n = pcm[0].length, b = new Uint8Array(2 * c * n); for (let k = 0; k < c; k++) for (let i = 0; i < n; i++) put16(b, 2 * (i * c + k), pcm[k][i] & 0xffff); this.data = b; this.stereo = c === 2; }
}

/** A sample as version 0 of the file holds it (48 bytes), as the unit takes it. */
function oldRecord(b, at) { const r = new Uint8Array(RECORD); r.set(b.subarray(at + 14, at + 26)); r.set(b.subarray(at, at + 12), 12); r.set(b.subarray(at + 26, at + 30), 24); r.set(b.subarray(at + 12, at + 14), 28); return r; }

/** A patch of version 2, as the unit takes it: the sample places at 9999 become empty, two depths get their new first value. */
function newer(d) {
  const empty = { smp: 0, on: 0, stereo: 0, kf: 0, level: 0, pan: 0, coarse: 0, fine: 0, low: 1, lowFade: 0, high: 127, highFade: 0, start: 0, startFine: 0, loop: 0, loopFine: 0, end: 0, endFine: 0, mode: 0, tune: 0 };
  for (let n = 0; n < PARTIALS; n++) for (let l = 0; l < LAYERS; l++) if (layer(d, n, l, 'smp') === MAX_NUMBER) for (const [k, v] of Object.entries(empty)) setLayer(d, n, l, k, v);
  if (common(d, 'aftLfoPitch') === 35) setCommon(d, 'aftLfoPitch', 10); if (common(d, 'modLfoPitch') === 30) setCommon(d, 'modLfoPitch', 10);
}

export const isFile = (b) => b.length > 28 && nameAt(b, 0) === 'MVFF' && nameAt(b, 12) === 'PAT ';
/** -> { patch, part, samples: [Sample] } */
export function readFile(b) {
  if (!isFile(b)) throw new Error('This is not a patch file of the MV-8000 or MV-8800.');
  const out = { patch: null, part: 0, samples: [] };
  for (const c of chunks(b, 16, Math.min(b.length, 8 + u32(b, 4)))) {
    const v = u32(b, c.at), at = c.at + 4;
    if (c.id === 'PRM ') {
      if (v !== 2 && v !== 3) throw new Error(`The patch has the unknown version ${v}.`); if (c.end - at - 4 !== PATCH) throw new Error('The patch has the wrong length.');
      out.part = u32(b, at); out.patch = b.slice(at + 4, c.end); if (v === 2) newer(out.patch);
    } else if (c.id === 'SMPL') {
      let s = null, version = 0;
      for (const x of chunks(b, at, c.end)) {
        const from = x.at + 4;
        if (x.id === 'PRM ') { version = u32(b, x.at); if (version > 2 || x.end - from - 4 !== (version ? RECORD : 48)) throw new Error('A sample has an unknown version.'); s = new Sample(u32(b, from), version ? b.slice(from + 4, x.end) : oldRecord(b, from + 4), null); }
        if (x.id === 'WAVE' && s) { s.data = b.slice(from, x.end); if (version === 1) { s.start = 0; s.loop = 0; s.end = Math.max(0, (s.data.length - 4) / (s.stereo ? 4 : 2)); } out.samples.push(s); s = null; }
      }
      if (s) throw new Error('A sample in the file is not complete.');
    }
  }
  if (!out.patch) throw new Error('The file has no patch.');
  return out;
}

export function writeFile({ patch, part = 0, samples = [] }) {
  const sounds = samples.reduce((n, s) => n + 16 + RECORD + 12 + s.data.length, 4), size = 16 + 20 + 16 + PATCH + 8 + sounds, b = new Uint8Array(size); let at = 0;
  const id = (t, n) => { for (let i = 0; i < 4; i++) b[at + i] = t.charCodeAt(i); put32(b, at + 4, n); at += 8; }, num = (v) => { put32(b, at, v); at += 4; }, raw = (x) => { b.set(x, at); at += x.length; };
  id('MVFF', size - 8); num(117); raw([80, 65, 84, 32]); id('FMT ', 12); num(0); num(1); num(samples.length); id('PRM ', 8 + PATCH); num(3); num(part); raw(patch); id('SMPL', sounds); num(0);
  for (const s of samples) { id('PRM ', 8 + RECORD); num(2); num(s.number); raw(s.record); id('WAVE', 4 + s.data.length); num(0); raw(s.data); }
  return b;
}

/** The sample numbers that the patch plays and the file does not hold. */
export const missing = (patch, samples) => { const have = new Set(samples.map((s) => s.number)); return [...samplesOf(patch).keys()].filter((n) => !have.has(n)); };

/** The words of a sound (readSound of core/sample/keep.js) at the unit's 44.1 kHz: { pcm, loop: { start, end } | null }. */
export async function pcmOf(sound, say = () => true) {
  let ch = sound.channels.slice(0, 2); if (sound.rate !== RATE) ch = await resample(ch, sound.rate, RATE, say); if (!ch) return null;
  const pcm = ch.map((x) => Int16Array.from(x, (v) => Math.max(-32768, Math.min(32767, Math.round(v * 32768))))), n = pcm[0].length, at = (v) => Math.min(n, Math.round((v * RATE) / sound.rate)); if (!n) throw new Error('There is no sound in the file.');
  return { pcm, loop: sound.loop ? { start: at(sound.loop.start), end: at(sound.loop.end + 1) } : null };
}
/** A new sample. */
export function makeSample(number, name, { pcm, loop }) {
  const s = new Sample(number, new Uint8Array(RECORD), new Uint8Array(0)); s.name = [...name].map((c) => (NAME_CHARS.includes(c) ? c : ' ')).join('').trim().slice(0, NAME); s.setChannels(pcm);
  s.start = 0; s.loop = loop?.start ?? 0; s.end = loop?.end ?? s.frames; s.key = 60; s.bpm = 120; return s;
}
/** Other sound in a sample. True where the words are new; the same words keep everything. */
export function replaceSound(s, x) {
  const old = { data: s.data, stereo: s.stereo }; s.setChannels(x.pcm);
  if (old.stereo === s.stereo && old.data.length === s.data.length && old.data.every((v, i) => v === s.data[i])) return false;
  s.start = 0; s.loop = x.loop?.start ?? 0; s.end = x.loop?.end ?? s.frames; return true;
}
