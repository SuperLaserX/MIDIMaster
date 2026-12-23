// The sequencer memory of the Ensoniq TS-10 and TS-12, as their OS keeps and dumps it (docs/devices/ensoniq-ts10.md,
// "Sequencer"): read from sequences recorded in the emulated unit. The events are those of the SQ-1 (ensoniq-sq-sequences.js).
//
// A dump of everything: [E00h bytes of other settings, kept as they are][data block][header block][tail of 38 bytes].
//   data block   long the free space, long FFFF AEB6, 61 longs: where each place's data starts (0: blank; the last a spare); the data
//   header block long its length, FFFF AEBA, 60 words: where each place's header starts; 60 headers of 338 bytes (a blank
//                place's is all FF)
//   tail         word the current place, long the data block's length, then the sequencer's settings
// One place's data: long its length, 15 longs: where the length track, tracks 1-12, a spare one and the song track start.
// A header: 0 its place, 1 bit 0 a song, bit 1 loop, 2-12 name (bit 7 of 2-13: tracks 1-12 on), 14 bars, 16 beats, 17 the
// bar's note as a power of two, 26 tempo, 28-279 twelve tracks of 21 bytes as in a preset, 280-290 as 63-65 of a preset,
// 292-331 the effect, 332 the length of its data.
import { decodeTrack, noteBlocks, block, controlName as sqControl, STEP_TRACK, TICKS_A_BEAT, LOW_NOTE, HIGH_NOTE } from './ensoniq-sq-sequences.js';

export { STEP_TRACK, TICKS_A_BEAT, LOW_NOTE, HIGH_NOTE };
export const PLACES = 60, HEADER = 338, TRACKS = 12, TEMPO = 26, BARS = 14, TRACKS_AT = 28, HEADER_EFFECT = 292;
const FRONT = 0xe00, TAIL = 38, TRACK_LONGS = 15, SONG_TRACK = 14, DATA_FIRST = 12 + 4 * PLACES, HEADERS_FIRST = 8 + 2 * PLACES, LENGTH = 332;
const HEADERS = HEADERS_FIRST + HEADER * PLACES;
const w = (d, i) => (d[i] << 8) | d[i + 1];
const l = (d, i) => ((d[i] << 24) | (d[i + 1] << 16) | (d[i + 2] << 8) | d[i + 3]) >>> 0;
const setW = (d, i, v) => { d[i] = (v >> 8) & 255; d[i + 1] = v & 255; };
const setL = (d, i, v) => { setW(d, i, v >>> 16); setW(d, i + 2, v & 0xffff); };
const words = (...x) => x.flatMap((v) => [(v >> 8) & 255, v & 255]);

/** What the unit calls place n: the sequence bank and one of its six soft buttons. */
export const placeLabel = (n) => `${Math.floor(n / 6)}-${n % 6}`;

// ------------------------------------------------------------------ the whole memory
/** A dump of everything -> { front, places: [{ data, header } | null] x 60, tail, room }. */
export function splitMemory(mem) {
  const bad = (why) => new Error(`This is not a whole sequencer memory (${why}).`);
  if (mem.length < FRONT + DATA_FIRST + HEADERS + TAIL) throw bad('too short');
  const front = mem.slice(0, FRONT), tail = mem.slice(mem.length - TAIL), d = mem.subarray(FRONT, mem.length - TAIL), size = l(tail, 2);
  if (size < DATA_FIRST || size + HEADERS !== d.length || l(d, size) !== HEADERS) throw bad('its lengths do not agree');
  const places = Array.from({ length: PLACES }, (_, n) => {
    const at = l(d, 8 + 4 * n), head = size + w(d, size + 8 + 2 * n);
    if (!at) return null;
    if (at + 4 > size || at + l(d, at) > size || head + HEADER > d.length) throw bad(`place ${placeLabel(n)} is damaged`);
    return { data: d.slice(at, at + l(d, at)), header: d.slice(head, head + HEADER) };
  });
  return { front, places, tail, room: l(d, 0) + size };
}

/** Back to a dump: the places in number order, every pointer, length and number written anew. */
export function joinMemory(p) {
  const data = [], a = new Uint8Array(DATA_FIRST), b = new Uint8Array(HEADERS).fill(255);
  setL(b, 0, HEADERS); setL(b, 4, 0xffffaeba);
  p.places.forEach((x, n) => {
    setW(b, 8 + 2 * n, HEADERS_FIRST + HEADER * n);
    if (!x) return;
    setL(a, 8 + 4 * n, DATA_FIRST + data.length);
    for (const v of x.data) data.push(v);
    const h = Uint8Array.from(x.header);
    h[0] = n; setL(h, LENGTH, x.data.length); h[LENGTH + 4] = 0; h[LENGTH + 5] = 255;
    b.set(h, HEADERS_FIRST + HEADER * n);
  });
  const size = DATA_FIRST + data.length;
  if (size > p.room) throw new Error('This does not fit into the unit\'s memory.');
  setL(a, 0, p.room - size); setL(a, 4, 0xffffaeb6);
  const tail = Uint8Array.from(p.tail);
  setL(tail, 2, size);
  const out = new Uint8Array(FRONT + size + HEADERS + TAIL);
  out.set(p.front); out.set(a, FRONT); out.set(data, FRONT + DATA_FIRST); out.set(b, FRONT + size); out.set(tail, FRONT + size + HEADERS);
  return out;
}
/** What the unit says before a dump of everything, and wants before it takes one. */
export const memorySize = (mem) => { const n = new Uint8Array(4); setL(n, 0, FRONT + l(mem, mem.length - TAIL + 2)); return [...n]; };
/** ... and before one place: its data's length. */
export const placeSize = (x) => [...x.data.slice(0, 4)];
export const placeBytes = (x) => Uint8Array.from([...x.data, ...x.header]);
export function splitPlace(bytes) {
  const n = bytes.length - HEADER;
  if (n < 4 + 4 * TRACK_LONGS || l(bytes, 0) !== n) throw new Error('This is not one sequence or song.');
  return { data: bytes.slice(0, n), header: bytes.slice(n) };
}

// ------------------------------------------------------------------ headers
export const headerName = (h) => String.fromCharCode(...h.subarray(2, 13).map((c) => c & 0x7f)).replace(/[^\x20-\x7e]/g, ' ').trimEnd();
export function setHeaderName(h, text) {
  const s = String(text ?? '').toUpperCase().replace(/[^\x20-\x5f]/g, ' ').slice(0, 11).padEnd(11);
  for (let i = 0; i < 11; i++) h[2 + i] = (h[2 + i] & 0x80) | s.charCodeAt(i);
  return h;
}
export const trackOn = (h, t) => !!(h[2 + t] & 0x80);
export const setTrackOn = (h, t, on) => { h[2 + t] = (h[2 + t] & 0x7f) | (on ? 0x80 : 0); };
export const isSong = (x) => !!(x.header[1] & 1);
export const hasNotes = (x) => { for (let i = 0; i < SONG_TRACK; i++) if (l(x.data, 4 + 4 * i)) return true; return false; };
export const signatureText = (h) => `${h[16]}/${1 << h[17]}`;
export const barTicks = (h) => Math.max(1, Math.round((h[16] * 4 * TICKS_A_BEAT) / (1 << h[17])));

// ------------------------------------------------------------------ events
const CONTROLS = { 0xb2: 'Patch select', 0xb3: 'Foot', 0xb4: 'Volume pedal', 0xb5: 'Sustain', 0xb6: 'Sostenuto', 0xb8: 'XCtrl', 0xb9: 'Timbre', 0xba: 'Brightness', 0xbb: 'Release', 0xbc: 'Attack', 0xbd: 'Rate', 0xbe: 'Pressure', 0xc0: 'Pan' };
/** The controllers the unit sends for them when it plays. */
export const CONTROL_CC = { 0xb1: 1, 0xb2: 70, 0xb3: 4, 0xb4: 7, 0xb5: 64, 0xb6: 66, 0xb9: 71, 0xba: 74, 0xbb: 72, 0xbc: 73, 0xbd: 75, 0xc0: 10 };
export const controlName = (type) => CONTROLS[type] ?? sqControl(type);

/** A place with its notes: { name, song, signature, bar, bars, tempo, loop, events, notes, ticks, ok }. */
export function decodePlace(x) {
  const h = x.header, events = [], notes = [];
  let ticks = 0, ok = true;
  for (let i = 0; i < TRACK_LONGS; i++) {
    const at = l(x.data, 4 + 4 * i);
    if (!at) continue;
    const t = decodeTrack(x.data, at, i - 1);
    events.push(...t.events); notes.push(...t.notes); ok &&= t.ok; ticks = Math.max(ticks, t.length);
  }
  events.sort((a, b) => a.tick - b.tick || a.track - b.track);
  return { name: headerName(h), song: isSong(x), signature: signatureText(h), bar: barTicks(h), bars: w(h, BARS), tempo: h[TEMPO], loop: !!(h[1] & 2), events, notes, ticks, ok };
}
function place(blocks) {
  const d = new Array(4 + 4 * TRACK_LONGS).fill(0);
  for (const [i, b] of blocks) { setL(d, 4 + 4 * i, d.length); for (const v of b) d.push(v); }
  setL(d, 0, d.length);
  return Uint8Array.from(d);
}
/** The data of a sequence from notes [{ start, end, note, velocity 1-127, track 0-11 }] in ticks, `ticks` long (0: none). */
export const buildData = (notes, ticks) => place(ticks ? noteBlocks(notes, ticks, TRACKS) : []);

// ------------------------------------------------------------------ songs
/** A song's steps: { place, repeats, transpose (semitones), tracks: 'PPTM....' as the unit shows them }. */
export function decodeSong(x) {
  const at = l(x.data, 4 + 4 * SONG_TRACK);
  if (!at) return [];
  return decodeTrack(x.data, at, -1).events.filter((e) => e.kind === 'step').map(({ bytes: b }) => {
    const mute = w(b, 2), move = w(b, 4), v = w(b, 6), tr = (v >> 10) & 31;
    return { place: w(b, 0), repeats: v & 0x7f, transpose: tr & 16 ? tr - 32 : tr, tracks: Array.from({ length: TRACKS }, (_, t) => ((mute >> t) & 1 ? 'M' : (move >> t) & 1 ? 'T' : 'P')).join('') };
  });
}
export function encodeSong(steps) {
  const mask = (s, c) => { let m = 0; for (let t = 0; t < TRACKS; t++) if (s.tracks[t] === c) m |= 1 << t; return m; };
  return place([[SONG_TRACK, block(steps.flatMap((s) => [0x80, 0xe7, ...words(s.place, mask(s, 'M'), mask(s, 'T'), ((s.transpose & 31) << 10) | s.repeats)]))]]);
}
