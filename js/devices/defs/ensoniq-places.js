// The sequencer memory that the Ensoniq VFX-SD, SD-1 (ensoniq-vfx-sequences.js), TS-10 and TS-12 (ensoniq-ts-sequences.js) share: 60
// places, each with a sequence or a song of 12 tracks. The events are those of the SQ-1 (ensoniq-sq-sequences.js).
//
// A dump of everything: [front: other settings, kept as they are][data block][header block][tail].
//   data block   long the free space (VFX family: all there is, `whole`), long a mark, 61 longs: where each place's data starts (0: blank; the last a spare); the data
//   header block long its length, long a mark, 60 words: where each place's header starts; 60 headers (a blank place's is all FF)
//   tail         word the current place, long the data block's length, then the sequencer's settings
// One place's data: long its length, 15 longs: where the length track, tracks 1-12, a spare one and the song track start (in a
// sequence the last is left over from something else). A song track's own length is not kept up by the units: it ends at its E9.
// A header: 0 its place, 1 bit 0 a song, bit 1 loop, 2-12 name (bit 7 of 2-13: tracks 1-12 on), 14 bars, 16 beats, 17 the
// bar's note as a power of two, 26 tempo, 28 the twelve tracks as a preset packs them; then the family's own.
import { decodeTrack, noteBlocks, block, STEP_TRACK, TICKS_A_BEAT, LOW_NOTE, HIGH_NOTE } from './ensoniq-sq-sequences.js';

export { STEP_TRACK, TICKS_A_BEAT, LOW_NOTE, HIGH_NOTE };
export const PLACES = 60, TRACKS = 12, TEMPO = 26, BARS = 14, TRACKS_AT = 28;
const TRACK_LONGS = 15, SONG_TRACK = 14, DATA_FIRST = 12 + 4 * PLACES, HEADERS_FIRST = 8 + 2 * PLACES;
const w = (d, i) => (d[i] << 8) | d[i + 1];
const l = (d, i) => ((d[i] << 24) | (d[i + 1] << 16) | (d[i + 2] << 8) | d[i + 3]) >>> 0;
export const setW = (d, i, v) => { d[i] = (v >> 8) & 255; d[i + 1] = v & 255; };
export const setL = (d, i, v) => { setW(d, i, v >>> 16); setW(d, i + 2, v & 0xffff); };
const words = (...x) => x.flatMap((v) => [(v >> 8) & 255, v & 255]);

/** What the unit calls place n: the sequence bank and one of its six soft buttons. */
export const placeLabel = (n) => `${Math.floor(n / 6)}-${n % 6}`;

// ------------------------------------------------------------------ the whole memory
/** What reads and writes the memory of one family: the bytes in front of it, a header's and the tail's length, the two marks and
 * how a header holds its data's length; `whole`: the first long is the unit's whole memory, not what is free. */
export function sequencer({ FRONT, HEADER, TAIL, marks, setLength, whole = false }) {
  const HEADERS = HEADERS_FIRST + HEADER * PLACES;
  /** A dump of everything -> { front, places: [{ data, header } | null] x 60, tail, room }. */
  function splitMemory(mem) {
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
    return { front, places, tail, room: l(d, 0) + (whole ? 0 : size) };
  }

  /** Back to a dump: the places in number order, every pointer, length and number written anew. */
  function joinMemory(p) {
    const data = [], a = new Uint8Array(DATA_FIRST), b = new Uint8Array(HEADERS).fill(255);
    setL(b, 0, HEADERS); setL(b, 4, marks[1]);
    p.places.forEach((x, n) => {
      setW(b, 8 + 2 * n, HEADERS_FIRST + HEADER * n);
      if (!x) return;
      setL(a, 8 + 4 * n, DATA_FIRST + data.length);
      for (const v of x.data) data.push(v);
      const h = Uint8Array.from(x.header);
      h[0] = n; setLength(h, x.data.length);
      b.set(h, HEADERS_FIRST + HEADER * n);
    });
    const size = DATA_FIRST + data.length;
    if (size > p.room) throw new Error('This does not fit into the unit\'s memory.');
    setL(a, 0, p.room - (whole ? 0 : size)); setL(a, 4, marks[0]);
    const tail = Uint8Array.from(p.tail);
    setL(tail, 2, size);
    const out = new Uint8Array(FRONT + size + HEADERS + TAIL);
    out.set(p.front); out.set(a, FRONT); out.set(data, FRONT + DATA_FIRST); out.set(b, FRONT + size); out.set(tail, FRONT + size + HEADERS);
    return out;
  }
  /** What the unit says before a dump of everything, and wants before it takes one. */
  const memorySize = (mem) => { const n = new Uint8Array(4); setL(n, 0, FRONT + l(mem, mem.length - TAIL + 2)); return [...n]; };
  /** ... and before one place: its data's length. */
  const placeSize = (x) => [...x.data.slice(0, 4)];
  const placeBytes = (x) => Uint8Array.from([...x.data, ...x.header]);
  function splitPlace(bytes) {
    const n = bytes.length - HEADER;
    if (n < 4 + 4 * TRACK_LONGS || l(bytes, 0) !== n) throw new Error('This is not one sequence or song.');
    return { data: bytes.slice(0, n), header: bytes.slice(n) };
  }
  return { HEADER, splitMemory, joinMemory, memorySize, placeSize, placeBytes, splitPlace };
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
/** Track block i of a place's data, decoded. */
function trackIn(data, i) {
  const at = l(data, 4 + 4 * i);
  if (i !== SONG_TRACK) return decodeTrack(data, at, i - 1);
  const d = Uint8Array.from(data); setL(d, at, d.length - at);
  return decodeTrack(d, at, i - 1);
}
/** fn(where, type) for each raw event of the length track and tracks 1-12: at `where` the step, then the type and its data. */
export function eachEvent(data, fn) {
  for (let t = 0; t <= TRACKS; t++) {
    const at = l(data, 4 + 4 * t);
    if (!at) continue;
    const end = Math.min(data.length, at + l(data, at));
    for (let i = at + 4; i + 3 < end;) {
      const type = data[i + 1];
      if (type >= 0xdc && type !== 0xe6) break;
      const long = type < 0x58 && !(w(data, i + 2) & 0x3ff);
      fn(i, type); i += long ? 6 : 4;
    }
  }
}
/** A place with its notes: { name, song, signature, bar, bars, tempo, loop, events, notes, ticks, ok }. */
export function decodePlace(x) {
  const h = x.header, events = [], notes = [];
  let ticks = 0, ok = true;
  // the length track says how long it is; behind that the units leave what a shortened sequence had
  const own = l(x.data, 4) ? trackIn(x.data, 0).length : 0;
  for (let i = 0; i < (isSong(x) ? TRACK_LONGS : SONG_TRACK); i++) {
    if (!l(x.data, 4 + 4 * i)) continue;
    const t = trackIn(x.data, i);
    for (const e of t.events) events.push(e);
    for (const e of t.notes) notes.push(e);
    ok &&= t.ok || (own > 0 && t.length >= own); ticks = Math.max(ticks, t.length);
  }
  if (own) ticks = own;
  for (const list of [events, notes]) { const keep = list.filter((e) => e.tick <= ticks); list.length = 0; list.push(...keep); }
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
  if (!l(x.data, 4 + 4 * SONG_TRACK)) return [];
  return trackIn(x.data, SONG_TRACK).events.filter((e) => e.kind === 'step').map(({ bytes: b }) => {
    const mute = w(b, 2), move = w(b, 4), v = w(b, 6), tr = (v >> 10) & 31;
    return { place: w(b, 0), repeats: v & 0x7f, transpose: tr & 16 ? tr - 32 : tr, tracks: Array.from({ length: TRACKS }, (_, t) => ((mute >> t) & 1 ? 'M' : (move >> t) & 1 ? 'T' : 'P')).join('') };
  });
}
/** A song's data from its steps; what `from`, its data so far, has on its own tracks stays. */
export function encodeSong(steps, from = null) {
  const mask = (s, c) => { let m = 0; for (let t = 0; t < TRACKS; t++) if (s.tracks[t] === c) m |= 1 << t; return m; };
  const kept = from ? Array.from({ length: SONG_TRACK }, (_, i) => [i, l(from, 4 + 4 * i)]).filter(([, at]) => at).map(([i, at]) => [i, from.slice(at, at + l(from, at))]) : [];
  return place([...kept, [SONG_TRACK, block(steps.flatMap((s) => [0x80, 0xe7, ...words(s.place, mask(s, 'M'), mask(s, 'T'), ((s.transpose & 31) << 10) | s.repeats)]))]]);
}
