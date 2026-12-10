// Sequential Circuits Drumtraks (Model 400, 1983-1984): what its MIDI messages and its program memory mean. The OS
// (v0.5, 8 KB Z80; re/sequential/drumtraks) and the "400 DRUMTRAKS MIDI IMPLEMENTATION" (December 17, 1983, the last
// pages of the Operation Manual CM400A) agree on everything here; docs/devices/seq-drumtraks.md has the evidence.
//
// - Program Dump Request `F0 01 00 F7` (the receiver at 0CDC reads F0 01 00 and answers at once); the answer and the
//   load are `F0 01 06 <data> F7`: the 7680 bytes at 2200-3FFF (its battery-backed program: song and pattern
//   pointers, songs, unused memory, patterns) as 15360 nibbles, the low one first. A received dump is written in
//   place and the OS restarts (JP 0000); at the restart it keeps the memory only when song 00 starts at 2392 and
//   every pattern's previous byte has bit 7 set (1113), else it clears everything (99 empty songs and patterns).
// - The manual's Table 2 swaps the two pointer tables: in the OS (and in every dump) 2200-22C7 points at the songs
//   (song 00 always at 2392, songs growing up, 2390 the end of song 99) and 22C8-238F at the patterns (packed at the
//   top, pattern 99 ending at 3FFF).
// - Pattern Marker `F0 01 7F F7`: sent at the end of every pattern loop while playing (0465).
// - Notes 35-58 play the instruments (Table 1; the receive table at 1FE7), 65-80 held set the tuning 15-0 of the
//   notes after them, velocity 64 plays at the instrument's own volume, any other velocity sets the hit's volume
//   (velocity / 8); CC 1 sets the volume and pitch bend the tuning the next note keeps (it stays the instrument's
//   mix); CC 124 / 125 Omni Off / On (receive channel at 21FD, 15 from the factory); Song Select, Start, Stop, Clock.
//   With Pads Out MIDI on (ENTER + 4) each hit goes out as the tune key (80 - tuning) at velocity 64, the
//   instrument's key at its volume x 8, then both released (1012).

// ------------------------------------------------------------------ the program memory
export const BASE = 0x2200; // the dump's first byte in the unit's RAM
export const SIZE = 0x1e00; // 7680 bytes, 2200-3FFF
export const COUNT = 100; // songs 00-99 and patterns 00-99 (99 is always empty: the "stop" number)
export const USER = 99; // songs and patterns a user records: 00-98
const SONG_PTRS = 0x0000, PATTERN_PTRS = 0x00c8, SONG_END = 0x0190;
export const SONG_START = 0x2392; // song 00 always starts here
export const TOP = 0x4000; // pattern 99 ends at 3FFF
const off = (addr) => addr - BASE;
const ptr = (m, o) => m[o] | (m[o + 1] << 8);
const putPtr = (m, o, v) => { m[o] = v & 0xff; m[o + 1] = (v >> 8) & 0xff; };

// ------------------------------------------------------------------ the instruments (Table 1, Table 7, 1D23, 1FE7, 1EB7)
/** Drum numbers 0-12 as Table 7 and the panel keys name them; ch: the audio channel (CH 1-6: one instrument of a
 *  channel sounds at a time); keys: the MIDI keys that play it (1FE7); send: the key sent for it (1D23). */
export const DRUMS = [
  { name: 'Bass', ch: 1, keys: [35, 36], send: 36 },
  { name: 'Snare', ch: 2, keys: [38, 40], send: 40 },
  { name: 'Rim', ch: 2, keys: [37], send: 37 },
  { name: 'Tom 1', ch: 3, keys: [41, 43], send: 43 },
  { name: 'Tom 2', ch: 3, keys: [45, 47], send: 47 },
  { name: 'Crash Cymbal', ch: 4, keys: [49], send: 49 },
  { name: 'Ride Cymbal', ch: 4, keys: [51], send: 51 },
  { name: 'Closed Hi-Hat', ch: 5, keys: [42, 44], send: 44 },
  { name: 'Open Hi-Hat', ch: 5, keys: [46], send: 46 },
  { name: 'Claps', ch: 6, keys: [39], send: 39 },
  { name: 'Tamb', ch: 6, keys: [54], send: 54 },
  { name: 'Cowbell', ch: 6, keys: [56], send: 56 },
  { name: 'Cabasa', ch: 6, keys: [58], send: 58 },
];
/** The drum a received key plays (keys 35-58; null: ignored). */
export const drumOfKey = (k) => { const i = DRUMS.findIndex((d) => d.keys.includes(k)); return i < 0 ? null : i; };
/** Keys 65-80 held set the tuning of the next notes: 65 = 15 ... 80 = 0 (0B8A); 81-84 = 0. */
export const TUNE_KEY = 65;
export const tuneKey = (tuning) => 80 - (tuning & 15);
export const tuningOfKey = (k) => Math.max(0, 15 - (k - TUNE_KEY));

// ------------------------------------------------------------------ the pattern settings (Table 7; 1F85, 1F8F)
/** Beat value (the time signature's denominator) D 0-7 and its ticks (96 a whole note: 24 a quarter). */
export const BEAT_NOTES = ['1/2', '1/4', '1/6', '1/8', '1/12', '1/16', '1/24', '1/32'];
export const ERROR_CORRECT = ['1/2', '1/4', '1/6', '1/8', '1/12', '1/16', '1/24', '1/32', '1/48', '1/96'];
const DIV = [2, 4, 6, 8, 12, 16, 24, 32, 48, 96];
export const ticksOfNote = (i) => 96 / DIV[i];
export const SWING = [50, 54, 58, 62, 66, 70]; // %, swing values 0-5
export const TICKS_PER_QUARTER = 24;

/** The tempo values the panel shows ("T" and BPM) for tempo numbers 0-127 (1E37): 250 down to 40 BPM. */
export const TEMPO_BPM = [250, 240, 231, 222, 214, 207, 200, 193, 187, 182, 176, 171, 167, 162, 158, 154, 150, 146, 143, 139,
  136, 133, 130, 128, 125, 122, 120, 118, 115, 113, 111, 109, 107, 105, 103, 102, 100, 98, 97, 95, 94, 92, 91, 89, 88, 87,
  86, 84, 83, 82, 81, 80, 79, 78, 77, 76, 75, 74, 73, 72, 71, 71, 70, 69, 68, 67, 67, 66, 65, 64, 64, 63, 62, 62, 61, 61,
  60, 59, 59, 58, 58, 57, 57, 56, 56, 55, 55, 54, 54, 53, 53, 52, 52, 51, 51, 50, 50, 50, 49, 49, 48, 48, 48, 47, 47, 46,
  46, 46, 45, 45, 45, 44, 44, 44, 43, 43, 43, 43, 42, 42, 42, 41, 41, 41, 41, 40, 40, 40];
export const POWER_ON_TEMPO = 36; // 100 BPM (04C0)
/** The tempo's exact BPM: the internal clock is 2 MHz / 417 / (number + 24) at 48 pulses a quarter note. */
export const exactBpm = (n) => 2e6 / 417 / (n + 24) / 48 * 60;

// ------------------------------------------------------------------ patterns (Table 6)
export const EV = { EXTEND: 0x20, ACCENT: 0x10, DYNAMIC: 0x40, END: 0x80 };
export const SPACER = 252; // the OS's own time fillers carry 252 ticks each (1A47)

/**
 * A pattern's bytes as the OS reads them (08C8 for the prologue, 00FE for the events):
 *   d2nnnnnnn beats per measure, d1 sss eeee swing / error correct, d0 mmmmmmm measures (D = d2 d1 d0 the beat value);
 *   then events: [time, 0 0 E A dddd] two bytes, [time, 0 1 E A dddd, vvvv pppp] three bytes, [time, 1 xxx xxxx] END.
 *   time: ticks since the event before (24 a quarter note); E (clock extend): the event only carries time (the OS's
 *   time fillers, 0x20, and notes taken out with ERASE INSTRUMENT, which sets E and keeps the rest); A accent; d the
 *   drum (0-12); v / p the hit's own volume / tuning (0-15).
 * Returns the prologue's fields, the notes with their ticks, the END's tick (the loop length) and what was kept.
 */
export function decodePattern(bytes) {
  const b = bytes;
  const out = { beats: b[0] & 0x7f, beatNote: ((b[0] >> 5) & 4) | ((b[1] >> 6) & 2) | ((b[2] >> 7) & 1), swing: (b[1] >> 4) & 7, errorCorrect: b[1] & 15, measures: b[2] & 0x7f, events: [], extends: 0, erased: 0, length: 0, ended: false };
  let i = 3, tick = 0;
  while (i + 1 < b.length) {
    tick += b[i];
    const code = b[i + 1];
    if (code & EV.END) { out.length = tick; out.ended = true; out.endCode = code; i += 2; break; }
    const dyn = !!(code & EV.DYNAMIC);
    const size = dyn ? 3 : 2;
    if (code & EV.EXTEND) {
      if ((code & 0x5f) === 0) out.extends++; else out.erased++; // a time filler, or a note taken out (its bits kept)
    } else {
      const e = { tick, drum: code & 15, accent: !!(code & EV.ACCENT) };
      if (dyn) { e.volume = b[i + 2] >> 4; e.pitch = b[i + 2] & 15; }
      out.events.push(e);
    }
    i += size;
  }
  out.size = i;
  return out;
}

/** The ticks of a measure and of the whole pattern by its time signature and measures (1A3D). */
export const measureTicks = (p) => p.beats * ticksOfNote(p.beatNote);
export const patternTicks = (p) => p.measures * measureTicks(p);

/**
 * A pattern's bytes from its fields and notes: events in time order, the time from one to the next in fillers of
 * 252 ticks (as the OS lays them, 1A47) where it is longer, then the END at `length` ticks (default: the time
 * signature's length).
 */
export function encodePattern(p) {
  const D = p.beatNote & 7;
  const out = [((D & 4) << 5) | (p.beats & 0x7f), ((D & 2) << 6) | ((p.swing & 7) << 4) | (p.errorCorrect & 15), ((D & 1) << 7) | (p.measures & 0x7f)];
  const evs = (p.events || []).map((e, k) => ({ ...e, k })).sort((a, b) => a.tick - b.tick || a.k - b.k);
  const length = Math.max(p.length ?? patternTicks(p), evs.length ? evs[evs.length - 1].tick : 0);
  let at = 0;
  const gap = (t) => { let d = t - at; while (d > SPACER) { out.push(SPACER, EV.EXTEND); d -= SPACER; } at = t; return d; };
  for (const e of evs) {
    const d = gap(Math.max(at, Math.round(e.tick)));
    const dyn = e.volume != null || e.pitch != null;
    out.push(d, (dyn ? EV.DYNAMIC : 0) | (e.accent ? EV.ACCENT : 0) | (e.drum & 15));
    if (dyn) out.push(((e.volume ?? 15) & 15) << 4 | ((e.pitch ?? 8) & 15));
  }
  out.push(gap(length), EV.END);
  return Uint8Array.from(out);
}

/** An empty pattern (ERASE PATTERN): 4/4 by quarter notes, error correct 1/16, swing 50 %, one measure, END at 0. */
export const EMPTY_PATTERN = Uint8Array.of(0x04, 0x05, 0x81, 0x00, 0x80);

// ------------------------------------------------------------------ songs (Table 5)
/** Song bytes: the initial tempo (0-127, 80h none), steps (0-99 a pattern; 100 s vvvv a volume change, 101 s tttt a
 *  tempo change: s = 1 down / slower, vvvv / tttt 0-15; E0 an empty step), C0 the END (0336, 034C, 035C, 0375). */
export function decodeSong(bytes) {
  const b = bytes;
  const out = { tempo: b[0] & 0x80 ? null : b[0], tempoCode: b[0], steps: [], ended: false };
  let i = 1;
  for (; i < b.length; i++) {
    const x = b[i];
    if (x === 0xc0) { out.ended = true; i++; break; }
    if (x < 0x80) out.steps.push({ kind: 'pattern', pattern: x });
    else if ((x & 0xe0) === 0x80) out.steps.push({ kind: 'volume', amount: x & 0x10 ? -(x & 15) : x & 15, code: x });
    else if ((x & 0xe0) === 0xa0) out.steps.push({ kind: 'tempo', amount: x & 0x10 ? -(x & 15) : x & 15, code: x });
    else out.steps.push({ kind: 'empty', code: x });
  }
  out.size = i;
  return out;
}
/** A song's bytes: tempo, steps, END. amount: +1..+15 louder / faster, -1..-15 softer / slower (0: +0). */
export function encodeSong(s) {
  const out = [s.tempo == null ? 0x80 : s.tempo & 0x7f];
  for (const st of s.steps || []) {
    if (st.kind === 'pattern') out.push(Math.max(0, Math.min(99, st.pattern)));
    else if (st.kind === 'volume' || st.kind === 'tempo') {
      const a = Math.max(-15, Math.min(15, Math.round(st.amount || 0)));
      out.push((st.kind === 'volume' ? 0x80 : 0xa0) | (a < 0 ? 0x10 | -a : a));
    } else out.push(0xe0);
  }
  out.push(0xc0);
  return Uint8Array.from(out);
}
export const EMPTY_SONG = Uint8Array.of(0x80, 0xc0);
export const MAX_STEPS = 100;
/** How a tempo change moves the tempo number (0 = 250 BPM, 127 = 40): faster lowers it (035C). */
export const tempoAfter = (n, amount) => Math.max(0, Math.min(127, n - amount));

// ------------------------------------------------------------------ the whole memory
/** The memory's songs and patterns, each with its bytes (the slices the pointers give), and the free space. */
export function parseMemory(mem) {
  const m = mem;
  const songPtr = (k) => ptr(m, SONG_PTRS + 2 * k);
  const patPtr = (k) => ptr(m, PATTERN_PTRS + 2 * k);
  const songsEnd = ptr(m, SONG_END);
  const songs = [], patterns = [];
  let valid = songPtr(0) === SONG_START;
  for (let k = 0; k < COUNT; k++) {
    const a = songPtr(k), z = k < COUNT - 1 ? songPtr(k + 1) : songsEnd;
    const ok = a >= SONG_START && z >= a && z <= TOP;
    const bytes = ok ? m.slice(off(a), off(z)) : new Uint8Array(0);
    songs.push({ n: k, addr: a, bytes, ...decodeSong(bytes.length ? bytes : EMPTY_SONG) });
    if (!ok) valid = false;
  }
  for (let k = 0; k < COUNT; k++) {
    const a = patPtr(k), z = k < COUNT - 1 ? patPtr(k + 1) : TOP;
    const ok = a >= songsEnd && z >= a && z <= TOP;
    const bytes = ok ? m.slice(off(a), off(z)) : new Uint8Array(0);
    patterns.push({ n: k, addr: a, bytes, ...decodePattern(bytes.length >= 5 ? bytes : EMPTY_PATTERN) });
    if (!ok) valid = false;
    if (k > 0 && ok && !(m[off(a) - 1] & 0x80)) valid = false; // the OS's check at a restart (1113)
  }
  return { songs, patterns, songsEnd, patternsStart: patPtr(0), free: patPtr(0) - songsEnd, valid };
}

/** The memory the OS would hold with these song and pattern bytes (100 each): songs packed from 2392, patterns
 *  packed down to 3FFF, the space between zero (or kept from `base` when the layout is the same). */
export function buildMemory(songBytes, patternBytes, base = null) {
  const m = new Uint8Array(SIZE);
  let a = SONG_START;
  for (let k = 0; k < COUNT; k++) {
    const s = songBytes[k] && songBytes[k].length ? songBytes[k] : EMPTY_SONG;
    putPtr(m, SONG_PTRS + 2 * k, a);
    m.set(s, off(a));
    a += s.length;
  }
  putPtr(m, SONG_END, a);
  const patOf = (k) => (patternBytes[k] && patternBytes[k].length ? patternBytes[k] : EMPTY_PATTERN);
  let total = 0;
  for (let k = 0; k < COUNT; k++) total += patOf(k).length;
  let p = TOP - total;
  if (p < a) throw new Error(`The songs and patterns need ${a - SONG_START + total} bytes; the Drumtraks holds ${TOP - SONG_START}.`);
  if (base) {
    const old = parseMemory(base);
    if (old.songsEnd === a && old.patternsStart === p) m.set(base.subarray(off(a), off(p)), off(a));
  }
  for (let k = 0; k < COUNT; k++) {
    const b = patOf(k);
    putPtr(m, PATTERN_PTRS + 2 * k, p);
    m.set(b, off(p));
    p += b.length;
  }
  return m;
}
/** The memory of a Drumtraks cleared (1130): every song and pattern empty. */
export const emptyMemory = () => buildMemory([], []);
/** The OS's "% memory remaining" (hold INC and DEC, 1C28): 1 + the free bytes / 66, at most 99 (a cleared memory has
 *  6578 free: 3289 notes of 2 bytes). */
export const percentFree = (mem) => Math.max(0, Math.min(99, 1 + Math.floor(parseMemory(mem).free / 66)));
/** Notes of 2 bytes that still fit (the manual's capacity, 3289 in a cleared memory). */
export const notesFree = (mem) => Math.max(0, Math.floor(parseMemory(mem).free / 2));
/** A copy of the memory with song k's or pattern k's bytes replaced (the rest kept as they are). */
export function replaceSong(mem, k, bytes) {
  const p = parseMemory(mem);
  return buildMemory(p.songs.map((s, i) => (i === k ? bytes : s.bytes)), p.patterns.map((x) => x.bytes), mem);
}
export function replacePattern(mem, k, bytes) {
  const p = parseMemory(mem);
  return buildMemory(p.songs.map((s) => s.bytes), p.patterns.map((x, i) => (i === k ? bytes : x.bytes)), mem);
}

// ------------------------------------------------------------------ messages
export const REQUEST = [0xf0, 0x01, 0x00, 0xf7];
export const DUMP_LENGTH = 4 + 2 * SIZE;
export const isRequest = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x01 && raw[2] === 0x00 && (raw.length === 4 || raw.length === 3);
export const isDump = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x01 && raw[2] === 0x06 && raw.length === DUMP_LENGTH && raw[raw.length - 1] === 0xf7;
export const isMarker = (raw) => raw?.length === 4 && raw[0] === 0xf0 && raw[1] === 0x01 && raw[2] === 0x7f && raw[3] === 0xf7;
/** `F0 01 06`, each byte as its low then its high nibble, `F7` (0CEE). */
export function dumpFrame(mem) {
  const out = new Array(DUMP_LENGTH);
  out[0] = 0xf0; out[1] = 0x01; out[2] = 0x06;
  for (let i = 0; i < SIZE; i++) { out[3 + 2 * i] = mem[i] & 15; out[4 + 2 * i] = mem[i] >> 4; }
  out[DUMP_LENGTH - 1] = 0xf7;
  return out;
}
/** The memory a dump carries (the load at 0D1E ORs the low nibble with the high one shifted up). */
export function decodeDump(raw) {
  const m = new Uint8Array(SIZE);
  for (let i = 0; i < SIZE; i++) m[i] = (raw[3 + 2 * i] | (raw[4 + 2 * i] << 4)) & 0xff;
  return m;
}
