// The sequencer memory of the Ensoniq SQ-1, SQ-2, KS-32 and KT-76, and the presets of the SQ-R, as their OS keeps and dumps it
// (docs/devices/ensoniq-sq1.md, "Sequencer"): read from sequences recorded in the emulated units.
//
// A dump of everything: [data block][header block][tail of 21 bytes, the KT-76: 22].
//   tail         word the current place, long the data block's length, then 15 bytes of the sequencer's settings
//   data block   long the free space, long the tail's length, 100 longs: where each place's data starts (0: empty); the data
//   header block long its length, FFFF D9D2 (the KT-76: FFFF EA7A), 100 words: where each place's header starts (0: empty); headers of 168 bytes
// Places 00-69 hold presets (no notes) and sequences, 70-99 songs. The SQ-R holds presets in 00-79.
// One place's data: long its length, 11 longs: where the length track, tracks 1-8, a spare one and the song track start.
// A track: long its length (with itself), events, 80E9. 96 ticks a beat. An event starts with a word: 80h | ticks to the
// next event (7 bits), type:
//   00-57h note (+ 21 = the key), then a word: velocity (bits 14-10), length (bits 9-0; 0: the next word has it)
//   58-AFh key pressure, B0-D8h controller (B0 pitch bend, B1 mod wheel ...), D9-DBh, E6h wait: each with a word
//   E7h a step of a song: four words   E9h the end
// The header of a place (168 bytes) is a preset: see presetParams in ensoniq-sq.js.

export const TICKS_A_BEAT = 96, PLACES = 100, FIRST_SONG = 70, HEADER = 168, TAIL = 21, TRACKS = 8;
export const LOW_NOTE = 21, HIGH_NOTE = 108;
const TRACK_LONGS = 11, SONG_TRACK = 10, DATA_FIRST = 8 + 4 * PLACES, HEADERS_FIRST = 8 + 2 * PLACES;
const w = (d, i) => (d[i] << 8) | d[i + 1];
const l = (d, i) => ((d[i] << 24) | (d[i + 1] << 16) | (d[i + 2] << 8) | d[i + 3]) >>> 0;
const setW = (d, i, v) => { d[i] = (v >> 8) & 255; d[i + 1] = v & 255; };
const setL = (d, i, v) => { setW(d, i, v >>> 16); setW(d, i + 2, v & 0xffff); };
const words = (...x) => x.flatMap((v) => [(v >> 8) & 255, v & 255]);

/** What the unit calls place n: two digits. */
export const placeLabel = (n) => String(n).padStart(2, '0');

// ------------------------------------------------------------------ the whole memory
const tailOf = (mem) => (l(mem, 4) === TAIL + 1 ? TAIL + 1 : TAIL);
/** A dump of everything -> { places: [{ data, header } | null] x 100, tail, mark, room } (mark: the header block's second long; room: what the data may grow to). */
export function splitMemory(mem) {
  const bad = (why) => new Error(`This is not a whole sequencer memory (${why}).`);
  if (mem.length < DATA_FIRST + HEADERS_FIRST + TAIL) throw bad('too short');
  const end = mem.length - tailOf(mem), tail = mem.slice(end), size = l(tail, 2);
  if (size < DATA_FIRST || size + HEADERS_FIRST > end || l(mem, size) !== end - size) throw bad('its lengths do not agree');
  const places = Array.from({ length: PLACES }, (_, n) => {
    const at = l(mem, 8 + 4 * n), head = w(mem, size + 8 + 2 * n);
    if (!at && !head) return null;
    if (!at || !head || at + 4 > size || at + l(mem, at) > size || size + head + HEADER > end) throw bad(`place ${placeLabel(n)} is damaged`);
    return { data: mem.slice(at, at + l(mem, at)), header: mem.slice(size + head, size + head + HEADER) };
  });
  return { places, tail, mark: l(mem, size + 4), room: l(mem, 0) + size };
}

/** Back to a dump: the places in number order, every pointer, length and number written anew. */
export function joinMemory(p) {
  const data = [], heads = [];
  const a = new Uint8Array(DATA_FIRST), b = new Uint8Array(HEADERS_FIRST);
  p.places.forEach((x, n) => {
    if (!x) return;
    setL(a, 8 + 4 * n, DATA_FIRST + data.length);
    setW(b, 8 + 2 * n, HEADERS_FIRST + heads.length);
    data.push(...x.data);
    const h = Uint8Array.from(x.header);
    h[0] = n;
    heads.push(...h);
  });
  const size = DATA_FIRST + data.length;
  if (size > p.room) throw new Error('This does not fit into the unit\'s memory.');
  setL(a, 0, p.room - size); setL(a, 4, p.tail.length);
  setL(b, 0, HEADERS_FIRST + heads.length); setL(b, 4, p.mark ?? 0xffffd9d2);
  const tail = Uint8Array.from(p.tail);
  setL(tail, 2, size);
  if (!p.places[w(tail, 0)]) setW(tail, 0, Math.max(0, p.places.findIndex(Boolean)));
  return Uint8Array.from([...a, ...data, ...b, ...heads, ...tail]);
}
/** What the unit says before a dump of everything, and wants before it takes one: the data block's length, the places. */
export const memorySize = (mem) => [...mem.slice(mem.length - tailOf(mem) + 2, mem.length - tailOf(mem) + 6), countPlaces(mem)];
const countPlaces = (mem) => { let n = 0; for (let i = 0; i < PLACES; i++) if (l(mem, 8 + 4 * i)) n++; return n; };
/** ... and before one place: its data's length, 0 a preset or sequence / 1 a song. */
export const placeSize = (x) => [...x.data.slice(0, 4), x.header[1] & 1];
export const placeBytes = (x) => Uint8Array.from([...x.data, ...x.header]);
export function splitPlace(bytes) {
  const n = bytes.length - HEADER;
  if (n < 48 || l(bytes, 0) !== n) throw new Error('This is not one preset, sequence or song.');
  return { data: bytes.slice(0, n), header: bytes.slice(n) };
}
export const NO_DATA = (() => { const d = new Uint8Array(4 + 4 * TRACK_LONGS); d[3] = d.length; return d; })();

// ------------------------------------------------------------------ names
/** 16 characters; bit 7 of the first eight says which tracks are on. */
export const headerName = (h) => String.fromCharCode(...h.subarray(2, 18)).replace(/[\x80-\xff]/g, (c) => String.fromCharCode(c.charCodeAt(0) & 0x7f)).replace(/[^\x20-\x7e]/g, ' ').trimEnd();
export function setHeaderName(h, text) {
  const s = String(text ?? '').padEnd(16);
  for (let i = 0; i < 16; i++) { const c = s.charCodeAt(i); h[2 + i] = (h[2 + i] & (i < 8 ? 0x80 : 0)) | (c >= 32 && c < 127 ? c : 32); }
  return h;
}
export const isSong = (x) => !!(x.header[1] & 1);
/** A preset has no notes: every track start is 0. */
export const hasNotes = (x) => { for (let i = 0; i < TRACK_LONGS; i++) if (l(x.data, 4 + 4 * i)) return true; return false; };
export const signatureText = (h) => `${h[0x14]}/${1 << h[0x15]}`;
export const barTicks = (h) => Math.max(1, Math.round((h[0x14] * 4 * TICKS_A_BEAT) / (1 << h[0x15])));

// ------------------------------------------------------------------ events
// B0 the bend's high byte (40h: none); the others as the unit sends them when it plays (XCtrl: the number of its MIDI page)
const CONTROLS = { 0xb0: 'Pitch bend', 0xb1: 'Mod wheel', 0xb2: 'XCtrl', 0xb3: 'Breath', 0xb4: 'Foot', 0xb5: 'Volume pedal', 0xb6: 'Sustain pedal', 0xb7: 'Sostenuto' };
export const CONTROL_CC = { 0xb1: 1, 0xb3: 2, 0xb4: 4, 0xb5: 7, 0xb6: 64, 0xb7: 66 };
export const controlName = (type) => CONTROLS[type] || (type < 0xd9 ? `Controller ${type - 0xb0}` : { 0xd9: 'Program change', 0xda: 'Volume', 0xdb: 'Pan' }[type] || `Event ${type.toString(16).toUpperCase()}h`);

/** The events of one track block -> { events, notes, length, ok }. */
export function decodeTrack(d, at, track) {
  const events = [], notes = [], end = Math.min(d.length, at + l(d, at));
  let i = at + 4, tick = 0, ok = false;
  while (i + 1 < end) {
    const step = d[i] & 0x7f, type = d[i + 1];
    i += 2;
    if (type < 0x58) {
      const x = w(d, i); i += 2;
      let len = x & 0x3ff;
      if (!len) { len = w(d, i); i += 2; }
      const n = { kind: 'note', tick, track, note: type + LOW_NOTE, velocity: (x >> 8) & 0x7c, length: len };
      notes.push(n); events.push(n);
    } else if (type < 0xb0) { events.push({ kind: 'key pressure', tick, track, note: type - 0x58 + LOW_NOTE, value: w(d, i) & 0x7f }); i += 2; } else if (type < 0xdc) { events.push({ kind: 'controller', tick, track, type, value: w(d, i) }); i += 2; } else if (type === 0xe6) { tick += w(d, i); i += 2; continue; } else if (type === 0xe7) { events.push({ kind: 'step', tick, track, bytes: Array.from(d.subarray(i, i + 8)) }); i += 8; } else if (type === 0xe9) { ok = true; break; } else break;
    tick += step;
  }
  return { events, notes, length: tick, ok };
}

/** A place with its notes: { name, song, signature, bars, tempo, loop, events, notes, ticks, ok }. */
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
  return { name: headerName(h), song: isSong(x), preset: !hasNotes(x), signature: signatureText(h), bar: barTicks(h), bars: w(h, 0x12), tempo: h[0x1e], loop: !!(h[1] & 2), events, notes, ticks, ok };
}

const waits = (n) => { const out = []; while (n > 0) { const x = Math.min(0x3fff, n); out.push(...words(0x80e6, x)); n -= x; } return out; };
export const block = (events) => { const b = [0, 0, 0, 0, ...events, 0x80, 0xe9]; setL(b, 0, b.length); return b; };

/** The track blocks of a sequence from notes [{ start, end, note, velocity 1-127, track }] in ticks, `ticks` long: a Map, 0 the length track. */
export function noteBlocks(notes, ticks, tracks) {
  const fold = (n) => { let k = n; while (k < LOW_NOTE) k += 12; while (k > HIGH_NOTE) k -= 12; return k - LOW_NOTE; };
  const blocks = new Map([[0, block(waits(ticks))]]);
  for (let t = 0; t < tracks; t++) {
    const mine = notes.filter((n) => n.track === t && n.start < ticks).sort((a, b) => a.start - b.start || a.note - b.note);
    if (!mine.length) continue;
    const ev = waits(mine[0].start);
    mine.forEach((n, i) => {
      const next = (mine[i + 1]?.start ?? ticks) - n.start, len = Math.max(1, Math.min(0x3fff, n.end - n.start)), vel = Math.max(4, Math.min(127, n.velocity)) & 0x7c;
      ev.push(0x80 | (next < 128 ? next : 0), fold(n.note), ...words((vel << 8) | (len < 0x400 ? len : 0)), ...(len < 0x400 ? [] : words(len)), ...(next < 128 ? [] : waits(next)));
    });
    blocks.set(t + 1, block(ev));
  }
  return blocks;
}
export const buildData = (notes, ticks) => place(noteBlocks(notes, ticks, TRACKS));
function place(blocks) {
  const d = Array.from(NO_DATA);
  for (const [i, b] of blocks) { setL(d, 4 + 4 * i, d.length); d.push(...b); }
  setL(d, 0, d.length);
  return Uint8Array.from(d);
}

// ------------------------------------------------------------------ songs
export const STEP_TRACK = [['P', 'plays'], ['T', 'plays, transposed'], ['M', 'mute']];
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
  return place(new Map([[SONG_TRACK, block(steps.flatMap((s) => [0x80, 0xe7, ...words(s.place, mask(s, 'M'), mask(s, 'T'), ((s.transpose & 31) << 10) | s.repeats)]))]]));
}
