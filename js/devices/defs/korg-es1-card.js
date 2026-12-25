// The ES-1's card file (1.ES1 ... 9.ES1): everything the unit holds, as it stands in its flash memory from 060000 on.
// The samples travel only this way: no MIDI message carries them. docs/devices/korg-es1.md, "The card file".
//
//   000000 "KORG"      010000... all as MIDI sends it: 000010 global (its first 64 bytes), 000050 pattern set list,
//   000100 128 patterns, 036300 16 songs, 038360 song events; 080000 "KORG", 080010 the list of samples, 080FB4 the slices of
//   the 100 mono samples, 09250C the list again, 0A0000 the samples in blocks (korg-es1-codec.js), FF behind the last one.
//
// The list: the end of the samples (4 bytes), 100 mono entries of 26 bytes, 50 stereo entries of 28 bytes. An entry: where the
// sample goes in the sound memory, first and last (3 bytes each), its first and last byte here (3 each, from 100000), the
// points Start, End and Fadeout (3 each), its number (FF: empty); mono: a zero, slices, tempo x 128; stereo: the first place
// of the right channel in the sound memory and here (3 each). Between two samples in the sound memory 528h are free.
import { BLOCK, RATE, decode, encode } from './korg-es1-codec.js';
import { writeWav, parseWav } from '../../core/wav.js';

export const FILE_SIZE = 0x3a0000, MONO = 100, STEREO = 50, SLICE = 710;
const HEAD = 0x80000, LIST = 0x80010, SLICES = 0x80fb4, LIST2 = 0x9250c, LIST_SIZE = 4 + MONO * 26 + STEREO * 28, DATA = 0xa0000, FLASH = 0x100000;
const SOUND_FROM = 0x200000, SOUND_TO = 0x540740, GAP = 0x528;
const TAG = [0x4b, 0x4f, 0x52, 0x47, 1, 0, 0x57];
const get = (b, o) => b[o] << 16 | b[o + 1] << 8 | b[o + 2];
const put = (b, o, v) => { b[o] = v >> 16; b[o + 1] = v >> 8; b[o + 2] = v; };
const blocksFor = (n) => Math.ceil(n / 32) * BLOCK;
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

export const labelOf = (s) => `${String(s.n).padStart(2, '0')}${s.stereo ? '.S' : ''}`;
export const isCard = (b) => b?.length === FILE_SIZE && TAG.every((v, i) => b[i] === v && b[HEAD + i] === v) && b[7] === 2 && b[HEAD + 7] === 1;

/** A card file -> { bytes, samples: [{ n, stereo, frames, data: [blocks of each channel], start, end, fade, slices, tempo, cuts }] } in the order they stand. */
export function openCard(bytes) {
  if (!isCard(bytes)) throw new Error('This is not a card file of the ES-1 (1.ES1 to 9.ES1).');
  const samples = [], bad = [];
  const add = (stereo, n, o) => {
    if (bytes[o + 21] === 0xff) return;
    const from = get(bytes, o), at = get(bytes, o + 6) - FLASH + DATA, right = stereo ? get(bytes, o + 22) : 0;
    const frames = stereo ? right - from - GAP : get(bytes, o + 3) - from + 1, size = blocksFor(frames), places = stereo ? [at, get(bytes, o + 25) - FLASH + DATA] : [at];
    if (frames < 1 || places.some((p) => p < DATA || p + size > FILE_SIZE)) { bad.push(labelOf({ n, stereo })); return; }
    const s = { n, stereo, frames, data: places.map((p) => bytes.slice(p, p + size)), start: get(bytes, o + 12), end: get(bytes, o + 15), fade: get(bytes, o + 18), at };
    if (!stereo) Object.assign(s, { slices: bytes[o + 22] << 8 | bytes[o + 23], tempo: (bytes[o + 24] << 8 | bytes[o + 25]) / 128, cuts: bytes.slice(SLICES + n * SLICE, SLICES + (n + 1) * SLICE), tail: bytes.slice(o + 22, o + 26) });
    samples.push(s);
  };
  for (let n = 0; n < MONO; n++) add(false, n, LIST + 4 + n * 26);
  for (let n = 0; n < STEREO; n++) add(true, n, LIST + 4 + MONO * 26 + n * 28);
  samples.sort((a, b) => a.at - b.at);
  return { bytes, samples, bad };
}

/** What the samples take, and what fits: { flash, sound } as parts of 1 (the smaller room counts). seconds: left for one mono sample. */
export function room(samples) {
  const flash = samples.reduce((n, s) => n + s.data.reduce((k, d) => k + d.length, 0), 0), sound = samples.reduce((n, s) => n + (s.frames + GAP) * s.data.length, 0);
  const left = Math.min(FILE_SIZE - DATA - flash, SOUND_TO - SOUND_FROM - sound - GAP);
  return { flash: flash / (FILE_SIZE - DATA), sound: sound / (SOUND_TO - SOUND_FROM), left: Math.max(0, left), seconds: Math.max(0, left) / RATE };
}

/** The card file with these samples (the rest of it as it was). The same samples give the same bytes. */
export function buildCard(bytes, samples) {
  const out = Uint8Array.from(bytes), list = new Uint8Array(LIST_SIZE), cuts = new Uint8Array(MONO * SLICE);
  for (let n = 0; n < MONO; n++) list[4 + n * 26 + 21] = 0xff;
  for (let n = 0; n < STEREO; n++) list[4 + MONO * 26 + n * 28 + 21] = 0xff;
  let at = DATA, sound = SOUND_FROM;
  for (const s of samples) {
    const o = 4 + (s.stereo ? MONO * 26 + s.n * 28 : s.n * 26), size = blocksFor(s.frames), channels = s.stereo ? 2 : 1, last = sound + channels * s.frames + (channels - 1) * GAP - 1;
    if (at + channels * size > FILE_SIZE || last >= SOUND_TO) throw new Error('The samples do not fit in the memory of the ES-1. Remove some, or use shorter ones.');
    put(list, o, sound); put(list, o + 3, last);
    put(list, o + 6, at - DATA + FLASH); put(list, o + 9, at + channels * size - 1 - DATA + FLASH);
    put(list, o + 12, s.start); put(list, o + 15, s.end); put(list, o + 18, s.fade); list[o + 21] = s.n;
    if (s.stereo) { put(list, o + 22, sound + s.frames + GAP); put(list, o + 25, at + size - DATA + FLASH); } else { if (s.tail) list.set(s.tail, o + 22); if (s.cuts) cuts.set(s.cuts, s.n * SLICE); }
    for (const d of s.data) { out.set(d, at); at += size; }
    sound = last + 1 + GAP;
  }
  put(list, 1, at - DATA + FLASH);
  out.set(list, LIST); out.set(list, LIST2); out.set(cuts, SLICES);
  out.fill(0xff, at);
  return out;
}

/** An empty card file: no patterns (128 empty ones), songs or samples of the maker's. parts: { global, sets, patterns, songs } bytes. */
export function newCard(parts) {
  const b = new Uint8Array(FILE_SIZE).fill(0xff);
  b.fill(0, 0, HEAD); b.fill(0, HEAD, LIST2 + LIST_SIZE);
  b.set([...TAG, 2], 0); b.set([...TAG, 1], HEAD);
  return buildCard(putParts(b, parts), []);
}
/** The parts of the file that MIDI carries too, in the form of its messages. */
export function partsOf(b) {
  const songs = b.subarray(0x36300, 0x36300 + 16 * 0x206), events = Array.from({ length: 16 }, (_, i) => songs[i * 0x206 + 4] << 8 | songs[i * 0x206 + 5]).reduce((a, c) => a + c, 0);
  const global = new Uint8Array(128);
  global.set(b.subarray(0x10, 0x50)); global.set(b.subarray(0x50, 0x90), 64);
  return { global, patterns: b.slice(0x100, 0x100 + 128 * 1732), songs: b.slice(0x36300, 0x38360 + 4 * events) };
}
export function putParts(b, { global, patterns, songs }) {
  const out = Uint8Array.from(b);
  if (global) { out.set(global.subarray(0, 64), 0x10); out.set(global.subarray(64, 128), 0x50); }
  if (patterns) out.set(patterns, 0x100);
  if (songs) { out.fill(0, 0x38360, HEAD); out.set(songs, 0x36300); }
  return out;
}

// ------------------------------------------------------------------ WAV files
// A WAV file of a sample carries the unit's own blocks in a chunk of its own ("es1 "): as long as nobody changes the sound,
// the same bytes go back. A program that drops the chunk but keeps the sound: the sound is compared with the sample it replaces.
const CHUNK = [0x65, 0x73, 0x31, 0x20];
export const soundOf = (s) => s.data.map((d) => decode(d, s.frames));

export function wavOfSample(s) {
  const wav = new Uint8Array(writeWav(soundOf(s), RATE)), size = 12 + s.data.reduce((n, d) => n + d.length, 0) + (s.stereo ? 0 : 4 + SLICE), out = new Uint8Array(wav.length + 8 + size), v = new DataView(out.buffer);
  out.set(wav); out.set(CHUNK, wav.length); v.setUint32(wav.length + 4, size, true);
  let o = wav.length + 8;
  v.setUint32(o, s.frames, true); put(out, o + 4, s.start); put(out, o + 7, s.fade); o += 12; // (End is found again from the frames)
  v.setUint16(o - 2, 1, true);
  if (!s.stereo) { out.set(s.tail ?? [0, 0, 0, 0], o); out.set(s.cuts ?? new Uint8Array(SLICE), o + 4); o += 4 + SLICE; }
  for (const d of s.data) { out.set(d, o); o += d.length; }
  v.setUint32(4, out.length - 8, true);
  return out;
}
/** The unit's own blocks in such a WAV file, when its sound is still theirs: { stereo, frames, data, ... } or null. */
export function ownSample(bytes) {
  let w, at = -1, size = 0;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes[0] !== 0x52 || bytes[8] !== 0x57) return null;
  for (let p = 12; p + 8 <= bytes.length;) { const n = v.getUint32(p + 4, true); if (CHUNK.every((c, i) => bytes[p + i] === c)) { at = p + 8; size = Math.min(n, bytes.length - at); } p += 8 + n + (n & 1); }
  if (at < 0) return null;
  try { w = parseWav(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)); } catch { return null; }
  const frames = v.getUint32(at, true), stereo = w.channels.length === 2, one = blocksFor(frames), more = stereo ? 0 : 4 + SLICE;
  if (w.sampleRate !== RATE || w.channels.length > 2 || w.frames !== frames || size !== 12 + more + w.channels.length * one) return null;
  const from = at + 12 + more, data = w.channels.map((_, i) => bytes.slice(from + i * one, from + (i + 1) * one));
  if (!data.every((d, c) => { const x = decode(d, frames); return x.every((y, i) => y === Math.round(w.channels[c][i] * 32768)); })) return null;
  const s = { stereo, frames, data, start: get(bytes, at + 4), end: frames - 1, fade: get(bytes, at + 7) };
  if (!stereo) { s.tail = bytes.slice(at + 12, at + 16); s.cuts = bytes.slice(at + 16, at + 16 + SLICE); s.slices = s.tail[0] << 8 | s.tail[1]; s.tempo = (s.tail[2] << 8 | s.tail[3]) / 128; }
  return s;
}
/** 16-bit channels at 32 kHz -> a sample. old: the one it replaces (its blocks are kept when the sound is the same). */
export async function sampleFrom(channels, old = null, onProgress = null) {
  const stereo = channels.length === 2, frames = channels[0].length;
  if (old && old.stereo === stereo && old.frames === frames && soundOf(old).every((x, c) => same(x, channels[c]))) return { ...old };
  const data = [];
  for (let c = 0; c < channels.length; c++) data.push(await encode(channels[c], onProgress && ((f) => onProgress((c + f) / channels.length))));
  return { stereo, frames, data, start: 0, end: frames - 1, fade: Math.min(160, frames), ...(stereo ? {} : { slices: 0, tempo: 0 }) };
}
