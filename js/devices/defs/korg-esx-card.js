// The ESX-1's file of all data (.ESX on a SmartMedia card): the unit's memory as it stands. No MIDI message carries a sample:
// they travel only this way. From the unit's own program (1.0.2) in an emulator; docs/devices/korg-esx1.md, "The card file".
//
//   000000 32 bytes of the unit's own (kept)   000020 global   000200 256 patterns   130000 64 songs, then their events
//   1B0000 "KORG" 71 "BPA " and a sum the unit makes only when it formats (kept); 1B0020 how many mono and stereo samples, bytes used
//   1B0100 256 mono entries of 40 bytes   1B2900 128 stereo entries of 44 bytes   1B4200 2048 bytes of slices for each mono one
//   250000 the sound: for each channel a head of 16 bytes (80007FFF, its place, its last place, number, kind 0 mono 1 left
//          2 right, FFFF), then 16-bit words, high byte first, and one word more: the word at the loop start, or 0
//
// An entry: name (8), first and last place (4 + 4, a stereo one twice; FFFFFFFF: empty), start, end, loop start (4 each; mono:
// loop start = end is no loop; stereo has none), rate (4), tune (2: sign bit, semitones, cents; it makes up for a rate other than 44100), 2 bytes kept, stretch step - 1 (80h: off),
// slices and 2 bytes of the slice settings.
import { writeWav, parseWav } from '../../core/wav.js';
import { unitData } from './korg-esx-data.js';

export const MONO = 256, STEREO = 128, ROOM = 0x1800000, SLICE = 2048, RATES = [11025, 96000];
const D = unitData('esx1'), HEAD = 0x1b0000, MONO_AT = HEAD + 0x100, STEREO_AT = HEAD + 0x2900, SLICES = HEAD + 0x4200, SOUND = 0x250000, SONGS = 0x130000, TAG = [0x4b, 0x4f, 0x52, 0x47, 0, 0, 0, 0x71];
const r32 = (b, o) => (b[o] << 24 | b[o + 1] << 16 | b[o + 2] << 8 | b[o + 3]) >>> 0, w32 = (b, o, v) => { b[o] = v >>> 24; b[o + 1] = v >>> 16; b[o + 2] = v >>> 8; b[o + 3] = v; };
const NONE = 0xffffffff, up4 = (n) => (n + 3) & ~3;
export const labelOf = (s) => `${String(s.n).padStart(3, '0')}${s.stereo ? ' stereo' : ''}`;
/** Its number in a pattern. */
export const numberOf = (s) => s.n + (s.stereo ? 256 : 0);
export const isCard = (b) => b?.length >= SOUND && b.length <= SOUND + ROOM && TAG.every((v, i) => b[HEAD + i] === v);
const BLANK_MONO = new Uint8Array(40), BLANK_STEREO = new Uint8Array(44);
BLANK_MONO.fill(32, 0, 8); BLANK_MONO.fill(255, 8, 12); w32(BLANK_MONO, 0x1c, 44100); BLANK_MONO[0x24] = 0x80;
BLANK_STEREO.fill(32, 0, 8); BLANK_STEREO.fill(255, 8, 12); BLANK_STEREO.fill(255, 16, 20); w32(BLANK_STEREO, 0x20, 44100); BLANK_STEREO[0x28] = 0x80;

const tuneIn = (hi, lo) => (hi & 0x80 ? -1 : 1) * ((hi & 127) * 100 + lo) / 100, tuneBytes = (t) => { const c = Math.min(6400, Math.round(Math.abs(t) * 100)); return [t < 0 && c ? 0x80 | Math.trunc(c / 100) : Math.trunc(c / 100), c % 100]; };
/** The tune in semitones that the unit gives a sound of this rate when it imports a file. */
export const tuneOf = (rate) => Math.floor(1200 * Math.log2(rate / 44100) + 1e-6) / 100;

const nameIn = (e) => String.fromCharCode(...e.subarray(0, 8)).replace(/[^ -~]/g, ' ').trimEnd();
/** What the entry (its bytes) says: { name, start, end, loop, rate, tune, stretch, slices }. loop: null without one. */
export function read(s) {
  const e = s.entry, m = !s.stereo, end = r32(e, m ? 0x14 : 0x1c), loop = m ? r32(e, 0x18) : end;
  return { name: nameIn(e), start: r32(e, m ? 0x10 : 0x18), end, loop: loop < end ? loop : null, rate: r32(e, m ? 0x1c : 0x20), tune: tuneIn(e[m ? 0x20 : 0x24], e[m ? 0x21 : 0x25]), stretch: e[m ? 0x24 : 0x28] & 0x80 ? 0 : e[m ? 0x24 : 0x28] + 1, slices: m ? e[0x25] : 0 };
}
/** The sample with these settings. */
export function change(s, p) {
  const e = Uint8Array.from(s.entry), m = !s.stereo, now = { ...read(s), ...p }, out = { ...s, entry: e };
  if ('name' in p) for (let i = 0; i < 8; i++) e[i] = p.name.charCodeAt(i) || 32;
  w32(e, m ? 0x10 : 0x18, now.start); w32(e, m ? 0x14 : 0x1c, now.end); if (m) w32(e, 0x18, now.loop ?? now.end);
  if ('tune' in p) e.set(tuneBytes(p.tune), m ? 0x20 : 0x24); e[m ? 0x24 : 0x28] = now.stretch ? now.stretch - 1 : 0x80;
  if (m && ('loop' in p || 'end' in p) && (now.loop ?? -1) !== (read(s).loop ?? -1)) { const w = Uint8Array.from(s.data[0]), o = w.length - 2; w[o] = now.loop === null ? 0 : w[2 * now.loop]; w[o + 1] = now.loop === null ? 0 : w[2 * now.loop + 1]; out.data = [w]; }
  return out;
}

/** A card file -> { bytes, samples: [{ n, stereo, frames, entry, data: [words of each channel], cuts }], bad } in the order they stand. */
export function openCard(bytes) {
  if (!isCard(bytes)) throw new Error('This is not a file of all data of the ESX-1 (.ESX).');
  const samples = [], bad = [];
  const add = (stereo, n) => {
    const o = stereo ? STEREO_AT + n * 44 : MONO_AT + n * 40, entry = bytes.slice(o, o + (stereo ? 44 : 40)); if (r32(entry, 8) === NONE) return;
    const places = (stereo ? [8, 16] : [8]).map((k) => [SOUND + r32(entry, k), SOUND + r32(entry, k + 4) + 2]), size = places[0][1] - places[0][0] - 16;
    if (size < 4 || size % 2 || places.some(([a, z]) => z - a - 16 !== size || z > bytes.length || r32(bytes, a) !== 0x80007fff)) { bad.push(labelOf({ n, stereo })); return; }
    samples.push({ n, stereo, frames: size / 2 - 1, entry, data: places.map(([a, z]) => bytes.slice(a + 16, z)), ...(stereo ? {} : { cuts: bytes.slice(SLICES + n * SLICE, SLICES + (n + 1) * SLICE) }), at: places[0][0] });
  };
  for (let n = 0; n < MONO; n++) add(false, n); for (let n = 0; n < STEREO; n++) add(true, n);
  samples.sort((a, b) => a.at - b.at);
  return { bytes, samples, bad };
}
const sizeOf = (s) => s.data.reduce((n, d) => n + up4(16 + d.length), 0);
export function room(samples) { const used = samples.reduce((n, s) => n + sizeOf(s), 0); return { used: used / ROOM, seconds: Math.max(0, ROOM - used - 18) / 2 / 44100 }; }

/** The card file with these samples, the rest of it as it was. The same samples give the same bytes. */
export function buildCard(bytes, samples) {
  const used = samples.reduce((n, s) => n + sizeOf(s), 0);
  if (used > ROOM - 16) throw new Error('The samples do not fit in the memory of the ESX-1. Remove some, or use shorter ones.');
  const out = new Uint8Array(SOUND + used); out.set(bytes.subarray(0, MONO_AT));
  for (let n = 0; n < MONO; n++) out.set(BLANK_MONO, MONO_AT + n * 40); for (let n = 0; n < STEREO; n++) out.set(BLANK_STEREO, STEREO_AT + n * 44);
  out.set(bytes.subarray(STEREO_AT + STEREO * 44, SLICES), STEREO_AT + STEREO * 44); out.fill(255, SLICES, SLICES + MONO * SLICE); out.set(bytes.subarray(SLICES + MONO * SLICE, SOUND), SLICES + MONO * SLICE);
  let at = 0;
  for (const s of samples) {
    const e = Uint8Array.from(s.entry);
    s.data.forEach((d, c) => {
      const last = at + 14 + d.length, o = SOUND + at; w32(e, 8 + 8 * c, at); w32(e, 12 + 8 * c, last);
      w32(out, o, 0x80007fff); w32(out, o + 4, at); w32(out, o + 8, last); out.set([s.n, s.stereo ? c + 1 : 0, 255, 255], o + 12); out.set(d, o + 16); at = up4(last + 2);
    });
    out.set(e, s.stereo ? STEREO_AT + s.n * 44 : MONO_AT + s.n * 40); if (s.cuts) out.set(s.cuts, SLICES + s.n * SLICE);
  }
  w32(out, HEAD + 0x20, samples.filter((s) => !s.stereo).length); w32(out, HEAD + 0x24, samples.filter((s) => s.stereo).length); w32(out, HEAD + 0x28, used);
  return out;
}

/** The parts of the file that MIDI carries too, in the form of its messages. */
export function partsOf(b) {
  const heads = b.subarray(SONGS, SONGS + 0x8400), events = Array.from({ length: 64 }, (_, i) => heads[i * 0x210 + 14] << 8 | heads[i * 0x210 + 15]).reduce((a, c) => a + c, 0);
  return { global: b.slice(0x20, 0x20 + 192), patterns: b.slice(0x200, 0x200 + 256 * D.PATTERN), songs: b.slice(SONGS, SONGS + 0x8400 + 8 * Math.min(events, 20000)) };
}
export function putParts(b, { global, patterns, songs }) {
  const out = Uint8Array.from(b);
  if (global) out.set(global, 0x20); if (patterns) out.set(patterns, 0x200);
  if (songs) { if (songs.length > 0x8400 + 160000) throw new Error('The songs have more than 20000 events.'); out.fill(0, SONGS + 0x8400, SONGS + 0x8400 + 160000); out.set(songs, SONGS); }
  return out;
}

// ------------------------------------------------------------------ WAV files
// 16-bit values go into a WAV file as they are. A chunk of its own ("esx ") carries the entry, the word behind the end and the
// slices: imported again unchanged, the file gives the same bytes.
const CHUNK = [0x65, 0x73, 0x78, 0x20];
export const soundOf = (s) => s.data.map((d) => Int16Array.from({ length: s.frames }, (_, i) => d[2 * i] << 8 | d[2 * i + 1]));
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

export function wavOfSample(s) {
  const r = read(s), wav = new Uint8Array(writeWav(soundOf(s), r.rate, r.loop === null ? null : { start: r.loop, end: r.end }));
  const more = [...s.entry, ...s.data.flatMap((d) => [...d.subarray(d.length - 2)]), ...(s.cuts?.some((v) => v !== 255) ? s.cuts : [])], out = new Uint8Array(wav.length + 8 + more.length), v = new DataView(out.buffer);
  out.set(wav); out.set(CHUNK, wav.length); v.setUint32(wav.length + 4, more.length, true); out.set(more, wav.length + 8); v.setUint32(4, out.length - 8, true);
  return out;
}
const toWords = (channel, extra) => { const d = new Uint8Array(2 * channel.length + 2); channel.forEach((v, i) => { d[2 * i] = v >> 8; d[2 * i + 1] = v; }); d.set(extra ?? [0, 0], 2 * channel.length); return d; };
/** The channels of a WAV file as 16-bit values, when it holds 16-bit values: { rate, channels, loop } or null. */
export function exactWav(bytes) {
  if (bytes[0] !== 0x52 || bytes[8] !== 0x57) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); let bits = 0, form = 0, loop = null, own = null;
  for (let p = 12; p + 8 <= bytes.length;) {
    const n = v.getUint32(p + 4, true), id = String.fromCharCode(...bytes.subarray(p, p + 4)), o = p + 8;
    if (id === 'fmt ') { form = v.getUint16(o, true); bits = v.getUint16(o + 14, true); } if (id === 'esx ') own = bytes.slice(o, o + n);
    if (id === 'smpl' && n >= 60 && v.getUint32(o + 28, true) > 0) loop = { start: v.getUint32(o + 44, true), end: v.getUint32(o + 48, true) };
    p = o + n + (n & 1);
  }
  if (bits !== 16 || ![1, 0xfffe].includes(form)) return null;
  let w; try { w = parseWav(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)); } catch { return null; }
  return { rate: w.sampleRate, channels: w.channels.map((c) => Int16Array.from(c, (x) => Math.round(x * 32768))), loop, own };
}
/** The unit's own bytes in such a WAV file, when its length and rate are still theirs: a sample, or null. */
export function ownSample(bytes) {
  const w = exactWav(bytes), own = w?.own; if (!own || w.channels.length > 2) return null;
  const stereo = w.channels.length === 2, size = stereo ? 44 : 40, tail = stereo ? 4 : 2; if (![size + tail, size + tail + (stereo ? 0 : SLICE)].includes(own.length)) return null;
  const entry = own.slice(0, size), frames = w.channels[0].length, s = { stereo, frames, entry, data: w.channels.map((c, i) => toWords(c, own.subarray(size + 2 * i, size + 2 * i + 2))) }, r = read(s);
  if (r.rate !== w.rate || r.end >= frames || r.start > r.end) return null;
  if (!stereo) s.cuts = own.length > size + tail ? own.slice(size + tail) : new Uint8Array(SLICE).fill(255);
  return s;
}
/** 16-bit channels -> a sample. old: the one it replaces (its bytes are kept when the sound is the same; else its name). */
export function sampleFrom(channels, rate, { name = '', loop = null, old = null } = {}) {
  const stereo = channels.length === 2, frames = channels[0].length; if (frames < 2) throw new Error('The sound is too short.');
  if (old && old.stereo === stereo && old.frames === frames && read(old).rate === rate && soundOf(old).every((x, c) => same(x, channels[c]))) return { ...old };
  const entry = Uint8Array.from(stereo ? BLANK_STEREO : BLANK_MONO), s = { stereo, frames, entry, data: channels.map((c) => toWords(c)), ...(stereo ? {} : { cuts: new Uint8Array(SLICE).fill(255) }) };
  w32(entry, stereo ? 0x20 : 0x1c, rate);
  const to = loop && loop.start < Math.min(loop.end, frames - 1) ? Math.min(loop.end, frames - 1) : frames - 1;
  w32(entry, stereo ? 0x1c : 0x14, to); if (!stereo) w32(entry, 0x18, to);
  return change(s, { tune: tuneOf(rate), name: (old ? read(old).name : name.replace(/[^ -~]/g, '_')).slice(0, 8), start: 0, end: to, ...(!stereo && loop && loop.start < to ? { loop: loop.start } : {}) });
}
