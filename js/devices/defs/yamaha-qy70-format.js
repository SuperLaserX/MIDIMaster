// Yamaha QY70: songs, styles and Utility settings over MIDI (SysEx model 5F, "bulk mode"). Messages, blocks and setups from the
// v1.10 operating system in the project's H8/300H emulator: its receiver, its sender and its screens. The tracks are the QY700's
// (yamaha-qy700-files.js): events, chords, meters, phrases. docs/devices/yamaha-qy70.md.
//
// song  = { no (0-19), tracks: [20 x Uint8Array], setup: Uint8Array(654) }   tracks 1-16, pattern, chord, tempo, meter
// style = { no (0-63), phrases: [48 x Uint8Array], setup: Uint8Array(546) }  the user phrases of this style
//
// A song or style travels as blocks of 128 bytes (147 on the cable), a track after the other, its setup last: with the setup the
// unit stores it. The first block of a song or style already empties the place it goes to.

import * as F from './yamaha-qy700-files.js';
import { getField, setField } from './yamaha-qy700-setup.js';

export { getField, setField };
export const SEQ = 0x5f;
export const SONGS = 20, STYLES = 64, TRACKS = 16, STYLE_TRACKS = 8, SECTIONS = 6, USER_PHRASES = 48, MAX_MEASURES = 8;
export const PATTERN_TRACK = 16, CHORD_TRACK = 17, TEMPO_TRACK = 18, METER_TRACK = 19;
export const SONG_SETUP = 654, STYLE_SETUP = 546, SETTINGS = 32;
/** The unit's memory for songs and styles, in blocks of 128 bytes. */
export const MEMORY_BLOCKS = 1654;
export const SECTION_NAMES = ['Intro', 'Main A', 'Main B', 'Fill AB', 'Fill BA', 'Ending'];
export const STYLE_TRACK_NAMES = ['D1', 'D2', 'PC', 'BA', 'C1', 'C2', 'C3', 'C4'];

// ------------------------------------------------------------------ messages
const HEAD = [0xf0, 0x43];
export const enterBulk = () => [...HEAD, 0x10, SEQ, 0, 0, 0, 1, 0xf7];
export const leaveBulk = () => [...HEAD, 0x10, SEQ, 0, 0, 0, 0, 0xf7];
export const askStatus = () => [...HEAD, 0x30, SEQ, 0, 0, 0, 0xf7];
export const ask = (kind, a = 0, b = 0) => [...HEAD, 0x20, SEQ, kind, a, b, 0xf7];
export const askSong = (no) => ask(1, no), askStyle = (no) => ask(2, no), askSettings = () => ask(3);
export const askSongList = () => ask(5, 0, 0), askStyleList = (half) => ask(5, 1, half);
/** The style the QY70 plays now, also a preset one. */
export const CURRENT = 0x7e;

export const isSeq = (raw) => raw?.length > 7 && raw[0] === 0xf0 && raw[1] === 0x43 && raw[3] === SEQ;
/** The bulk mode the unit says it is in: true, false, or null when `raw` is not that answer. */
export const statusOf = (raw) => (isSeq(raw) && raw.length === 9 && (raw[2] & 0xf0) === 0x10 && !raw[4] && !raw[5] && !raw[6] ? raw[7] === 1 : null);
/** Messages that erase: "clear" of songs, styles, settings or all of them. */
export const isClear = (raw) => isSeq(raw) && (raw[2] & 0xf0) === 0x10 && raw[4] === 8;

/** Bytes as 7-bit data, most significant bits first, and back. */
export function pack(b) {
  const o = [];
  let a = 0, n = 0;
  for (const x of b) { a = ((a << 8) | x) & 0xffffff; n += 8; while (n >= 7) { n -= 7; o.push((a >> n) & 127); } }
  if (n) o.push((a << (7 - n)) & 127);
  return o;
}
export function unpack(d) {
  const o = [];
  let a = 0, n = 0;
  for (const b of d) { a = ((a << 7) | (b & 127)) & 0xffffff; n += 7; if (n >= 8) { n -= 8; o.push((a >> n) & 255); } }
  return Uint8Array.from(o);
}
function bulk(addr, data) {
  const body = [data.length >> 7, data.length & 127, ...addr, ...data];
  return [...HEAD, 0, SEQ, ...body, -body.reduce((s, x) => s + x, 0) & 127, 0xf7];
}
/** A dump message: { addr: [kind, number, track], data (still 7-bit) }, or null (damaged, or none). The unit does not work out
 *  the checksum of its lists (kind 5): it is not looked at there. */
export function parseBulk(raw) {
  if (!isSeq(raw) || raw[2] & 0xf0 || raw.length < 12) return null;
  const n = raw[4] * 128 + raw[5];
  if (raw.length !== n + 11 || (raw[6] !== 5 && raw.slice(4, -1).reduce((s, x) => s + x, 0) & 127)) return null;
  return { addr: Array.from(raw.slice(6, 9)), data: raw.slice(9, -2) };
}
export const kindOf = (addr) => ({ 1: 'song', 2: 'style', 3: 'settings', 5: 'list' })[addr[0]] ?? null;

function blocksOf(kind, no, t, bytes) {
  const out = [];
  for (let i = 0; i < bytes.length; i += F.BLOCK) { const b = new Uint8Array(F.BLOCK); b.set(bytes.subarray(i, i + F.BLOCK)); out.push(bulk([kind, no, t], pack(b))); }
  return out;
}
const SONG_PLACES = [...Array.from({ length: TRACKS }, (_, i) => i), 0x19, 0x1a, 0x1b, 0x1c];
const SETUP = 0x7f;
export const songMessages = (s) => [...s.tracks.flatMap((t, i) => blocksOf(1, s.no, SONG_PLACES[i], t)), ...blocksOf(1, s.no, SETUP, s.setup)];
export const styleMessages = (s) => [...s.phrases.flatMap((t, i) => blocksOf(2, s.no, i, t)), ...blocksOf(2, s.no, SETUP, s.setup)];
export const messagesOf = (kind, x) => (kind === 'songs' ? songMessages(x) : styleMessages(x));
export const settingsMessage = (b) => bulk([3, 0, 0], pack(b));

/** The blocks an item takes in the unit. */
export const blocksUsed = (x) => [...(x.tracks ?? x.phrases), x.setup].reduce((n, t) => n + Math.ceil(t.length / F.BLOCK), 0);
/** The number of setup blocks that end a song or style. */
export const setupBlocks = (kind) => Math.ceil((kind === 'songs' ? SONG_SETUP : STYLE_SETUP) / F.BLOCK);
/** True for the last block of a song or a style, once `got` holds all of its setup. */
export function complete(kind, got) {
  const c = kind === 'songs' ? 1 : 2;
  return got.filter((raw) => { const m = parseBulk(raw); return m && m.addr[0] === c && m.addr[2] === SETUP; }).length >= setupBlocks(kind);
}

const join = (list) => { const o = new Uint8Array(list.length * F.BLOCK); list.forEach((b, i) => o.set(b, i * F.BLOCK)); return o; };
/** A track without the filling of its last block. */
function trim(b, head = 0) {
  if (!b.length) return b;
  let o = head + 2;
  if (b[head] !== 0xf0) throw new Error('This is not a QY70 track.');
  return { event: () => b.slice(0, head + F.readTrack(b, head).size), steps() { while (o < b.length && b[o] !== 0xf2) o += STEP_SIZE[b[o] >= 0xf0 ? b[o] : b[o] & 0xf0] ?? 1; return b.slice(0, o + 1); } };
}
const STEP_SIZE = { 0xc0: 2, 0x80: 2, 0xd0: 5, 0xf3: 2, 0xf4: 2, 0xf5: 2, 0xf7: 2 };

/** The songs, styles, settings and lists in a list of messages: { songs, styles, settings, lists, damaged }. An item without
 *  its whole setup is left out and counted as damaged. */
export function readMessages(msgs) {
  const found = new Map(), out = { songs: [], styles: [], settings: null, lists: { songs: null, styles: null }, damaged: 0 };
  for (const raw of msgs) {
    if (!isSeq(raw) || raw[2] & 0xf0) continue;
    const m = parseBulk(raw);
    if (!m) { out.damaged++; continue; }
    const [kind, no, t] = m.addr, b = unpack(m.data);
    if (kind === 3) out.settings = b.slice(0, SETTINGS);
    else if (kind === 5) readList(out.lists, no, t, m.data);
    else if ((kind === 1 || kind === 2) && b.length >= F.BLOCK) {
      const key = kind * 1000 + no;
      if (!found.has(key)) found.set(key, { kind, no, parts: new Map() });
      const { parts } = found.get(key);
      if (!parts.has(t)) parts.set(t, []);
      parts.get(t).push(b.slice(0, F.BLOCK));
    }
  }
  for (const { kind, no, parts } of found.values()) {
    const size = kind === 1 ? SONG_SETUP : STYLE_SETUP, setup = join(parts.get(SETUP) ?? []), at = (t) => join(parts.get(t) ?? []);
    if (setup.length < size) { out.damaged++; continue; }
    try {
      if (kind === 1) out.songs.push({ no, setup: setup.slice(0, size), tracks: SONG_PLACES.map((t, i) => { const b = at(t); if (!b.length) return b; const x = trim(b); return i < TRACKS || i === TEMPO_TRACK ? x.event() : x.steps(); }) });
      else out.styles.push({ no, setup: setup.slice(0, size), phrases: Array.from({ length: USER_PHRASES }, (_, t) => { const b = at(t); return b.length ? trim(b, F.PHRASE_HEAD).event() : b; }) });
    } catch { out.damaged++; }
  }
  return out;
}
/** The unit's list of songs or styles: [{ no, name, blocks } | null (empty)]. */
function readList(lists, styles, half, d) {
  const n = styles ? 32 : SONGS, kind = styles ? 'styles' : 'songs';
  const list = (lists[kind] ??= Array(styles ? STYLES : SONGS).fill(null));
  for (let i = 0; i < n && (i + 1) * 16 <= d.length; i++) {
    const e = d.slice(i * 16, i * 16 + 16), name = String.fromCharCode(...e.slice(0, 8)), blocks = e[8] * 128 + e[9];
    list[(styles ? half * 32 : 0) + i] = blocks ? { no: (styles ? half * 32 : 0) + i, name: name.trimEnd(), blocks } : null;
  }
}
/** The list messages as the unit answers them (the simulator). */
export function listMessage(styles, half, items) {
  const d = [];
  for (let i = 0; i < (styles ? 32 : SONGS); i++) {
    const x = items[(styles ? half * 32 : 0) + i], n = x ? blocksUsed(x) : 0;
    d.push(...[...(x ? nameOf(x).padEnd(8) : '********')].map((c) => c.charCodeAt(0) & 127), n >> 7, n & 127, 0, 0, 0, 0, 0, 0);
  }
  const m = bulk([5, styles ? 1 : 0, half], d);
  m[m.length - 2] = 0x6c;
  return m;
}

// ------------------------------------------------------------------ setups
const f = (at, { size = 1, n = 1, step = size, min = 0, max = 127, zero = 0, text = false, signed = false } = {}) => ({ at, size, n, step, min, max, zero, text, signed });
const arr = (at, n, o = {}) => f(at, { n, ...o });

export const SONG_FIELDS = {
  tempo: f(0, { size: 2, min: 250, max: 3000 }), effectsThru: f(2, { size: 2 }), mutes: f(4, { size: 2 }), jump: f(6, { size: 2, max: 998 }),
  name: f(0x0a, { size: 8, text: true }), jumpSet: f(0x12, { max: 1 }), specialMutes: f(0x13), // mutes: bit 0 pattern track, bit 2 tempo track
  masterVolume: f(0x14), masterTranspose: f(0x17, { min: 0x28, max: 0x58, zero: 0x40 }), patternVolume: f(0x18),
  // where the song was left: style (0-63 user, 126 off, 128-255 preset) and section
  lastStyle: f(0x15, { max: 255 }), lastSection: f(0x16), template: f(0x1a, { max: 255 }), chord: arr(0x1b, 3),
  playTranspose: f(0x1f, { min: 0x28, max: 0x58, zero: 0x40 }),
  bankMsb: arr(0x20, 16), bankLsb: arr(0x30, 16), program: arr(0x40, 16), partMode: arr(0x50, 16, { max: 3 }),
  volume: arr(0x60, 16), pan: arr(0x70, 16), dry: arr(0x80, 16), chorus: arr(0x90, 16), reverb: arr(0xa0, 16), variation: arr(0xb0, 16),
  cutoff: arr(0xc0, 16, { zero: 0x40 }), resonance: arr(0xd0, 16, { zero: 0x40 }), attack: arr(0xe0, 16, { zero: 0x40 }), decay: arr(0xf0, 16, { zero: 0x40 }), release: arr(0x100, 16, { zero: 0x40 }),
  bendRange: arr(0x110, 16, { min: 0x28, max: 0x58, zero: 0x40 }),
  drumKitBank: arr(0x120, 2), drumKit: arr(0x122, 2),
  grooveTemplate: arr(0x246, 16, { max: 100 }), grooveTiming: arr(0x256, 16, { max: 200 }), grooveVelocity: arr(0x266, 16, { max: 200 }), drumTable: arr(0x276, 16, { max: 24 }),
};
/** A part's XG parameters (08 pp xx) in a song's setup: xx -> the place of part 1. */
export const PART_AT = { 0x01: 0x20, 0x02: 0x30, 0x03: 0x40, 0x07: 0x50, 0x0b: 0x60, 0x0e: 0x70, 0x11: 0x80, 0x12: 0x90, 0x13: 0xa0, 0x14: 0xb0, 0x18: 0xc0, 0x19: 0xd0, 0x1a: 0xe0, 0x1b: 0xf0, 0x1c: 0x100, 0x23: 0x110 };
/** The drum parameters (3n rr xx) kept for the 16 instruments of EDIT_NOTES: xx -> place in a song (setup 1, then setup 2). */
export const DRUM_AT = { 0x00: 0x124, 0x02: 0x144, 0x04: 0x164, 0x05: 0x184, 0x07: 0x1a4, 0x0b: 0x1c4, 0x0c: 0x1e4, 0x0e: 0x204 };
/** The same in a style (one drum setup of its own). */
export const STYLE_DRUM_AT = { 0x00: 0x10c, 0x02: 0x11c, 0x04: 0x12c, 0x05: 0x13c, 0x07: 0x14c, 0x0b: 0x15c, 0x0c: 0x16c, 0x0e: 0x17c };
/** The effect parameters (02 01 xx) in a song: bytes, and the six variation parameters (1-5, 10) as words. */
export const EFFECT_AT = { 0x00: 0x224, 0x01: 0x225, 0x02: 0x226, 0x03: 0x227, 0x04: 0x228, 0x05: 0x229, 0x06: 0x22a, 0x20: 0x22b, 0x21: 0x22c, 0x22: 0x22d, 0x23: 0x22e, 0x24: 0x22f, 0x25: 0x230, 0x26: 0x231, 0x2e: 0x232,
  0x40: 0x233, 0x41: 0x234, 0x58: 0x242, 0x59: 0x243, 0x5a: 0x244, 0x5b: 0x245 };
export const VARIATION_AT = 0x236, VARIATION_PARAMS = [0, 1, 2, 3, 4, 9];
/** A style brings a variation effect only: type, parameters 1-5 and its sends; reverb and chorus stay the song's. */
export const STYLE_EFFECT_AT = { 0x40: 0x18c, 0x41: 0x18d, 0x58: 0x198, 0x59: 0x199 };
export const STYLE_VARIATION_AT = 0x18e, STYLE_VARIATION_PARAMS = [0, 1, 2, 3, 4];

export const STYLE_FIELDS = {
  tempo: f(0, { size: 2, min: 250, max: 3000 }), effectsThru: f(2, { size: 2 }), mutes: f(4, { size: 2 }), name: f(6, { size: 8, text: true }), meter: f(0x0e),
  measures: arr(0x0f, 6, { max: 7 }), category: arr(0x15, 48, { max: 255 }), phrase: arr(0x45, 48, { max: 255 }),
  root: arr(0x75, 6, { max: 11 }), type: arr(0x7b, 6, { max: 0x1b }), bass: arr(0x81, 6, { max: 12 }), ownVoice: f(0x88, { size: 2 }),
  bankMsb: arr(0x8a, 8), bankLsb: arr(0x92, 8), program: arr(0x9a, 8), partMode: arr(0xa2, 8, { max: 4 }),
  volume: arr(0xaa, 8), pan: arr(0xb2, 8), dry: arr(0xba, 8), chorus: arr(0xc2, 8), reverb: arr(0xca, 8), variation: arr(0xd2, 8),
  cutoff: arr(0xda, 8, { zero: 0x40 }), resonance: arr(0xe2, 8, { zero: 0x40 }), attack: arr(0xea, 8, { zero: 0x40 }), decay: arr(0xf2, 8, { zero: 0x40 }), release: arr(0xfa, 8, { zero: 0x40 }),
  bendRange: arr(0x102, 8, { min: 0x28, max: 0x58, zero: 0x40 }), drumKitBank: f(0x10a), drumKit: f(0x10b),
  grooveTemplate: arr(0x19a, 8, { max: 100 }), grooveTiming: arr(0x1a2, 8, { max: 200 }), grooveVelocity: arr(0x1aa, 8, { max: 200 }), drumTable: arr(0x1b2, 8, { max: 24 }),
};
export const NO_PHRASE = 0xfe, USER = 0xf8, NO_CHORD = 0x1b;
/** The name of a song or style. */
export const nameOf = (x) => getField(x.setup, x.tracks ? SONG_FIELDS.name : STYLE_FIELDS.name);

/** Where the unit keeps its own block numbers in a style's setup: it writes them itself when a style arrives. */
export const HANDLES = [0x1ba, 96], SONG_HANDLE = [8, 2];

// The setup of an empty song and an empty style, as the unit makes them. v*n: the byte n times.
const SONG = '4 b0 0*6 fe*2 20*8 0*2 7f 7e 0 40 7f 1c ff 0*2 c 0 40 0*9 7f 0*47 2 0*6 64*16 40*16 7f*16 0*16 28*16 0*16 40*80 42*16 7f*2 0*2 40*32 4f 4b 74 7f 66 7f 5d 7f 6e 7b 5b 5c 60 69 6b 6e 4f 4b 74 7f 66 7f 5d 7f 6e 7b 5b 5c 60 69 6b 6e 40*10 4d*3 22 2e*2 40*10 4d*3 22 2e*2 7f*2 20 7f 20*2 7f*4 20*3 7f*5 20 7f 20*2 7f*4 20*3 7f*35 40*96 1 0 12 a 8 d 31 41 0 6 36 4d 6a 0*2 5 0*2 d 5 6 83 13 88 13 88 0 4a 0 20 0*3 7f 0*16 64*32 0*24';
const STYLE = '4 b0 0*4 20*8 1c 1*3 0*2 1 fe*48 0*60 c*6 0*3 7f*3 0*16 20 0*4 1*3 0*5 64*8 40*8 7f*8 0*8 28*8 0*8 40*40 42*8 7f 0 40*16 4f 4b 74 7f 66 7f 5d 7f 6e 7b 5b 5c 60 69 6b 6e 40*10 4d*3 22 2e*2 7f*2 20 7f 20*2 7f*4 20*3 7f*19 40*48 5 0 d 5 6 83 13 88 13 88 0 4a 0*10 64*16 0*8 fe*96 0*8';
const bytes = (s) => Uint8Array.from(s.split(' ').flatMap((x) => { const [v, n] = x.split('*'); return Array(n ? Number(n) : 1).fill(parseInt(v, 16)); }));
export const emptySong = (no) => ({ no, tracks: Array.from({ length: 20 }, () => new Uint8Array(0)), setup: bytes(SONG) });
export const emptyStyle = (no) => ({ no, phrases: Array.from({ length: USER_PHRASES }, () => new Uint8Array(0)), setup: bytes(STYLE) });

// ------------------------------------------------------------------ the pattern track
/** [{ measure, style (0-63 user, 128-255 preset, 126 off, 127 end; left out: as before), section (0-5, 127 blank) }] */
export function readPatterns(b) {
  const r = F.readSteps(b, { 0xf3: 2, 0xf4: 2, 0xf5: 2 }), items = [];
  for (const { at, code: [c, v] } of r.items) {
    let it = items.at(-1);
    if (it?.measure !== at) items.push(it = { measure: at });
    if (c === 0xf3) it.section = v; else it.style = c === 0xf5 ? 128 + v : v;
  }
  return { items, measures: r.total };
}
export const writePatterns = ({ items, measures }) => F.writeSteps(items.flatMap((e) => [
  ...(e.style !== undefined ? [{ at: e.measure, code: e.style > 127 ? [0xf5, e.style - 128] : [0xf4, e.style] }] : []),
  ...(e.section !== undefined ? [{ at: e.measure, code: [0xf3, e.section] }] : [])]), measures);

/** The chord track. Its rests are 8h ll on the QY70, which does not know the QY700's Ch ll there. */
export function writeChords(c) {
  const b = F.writeChords(c);
  for (let o = 2; b[o] !== 0xf2;) { if ((b[o] & 0xf0) === 0xc0) { b[o] ^= 0x40; o += 2; } else o += 5; }
  return b;
}

// ------------------------------------------------------------------ Utility settings
const list = (...t) => t.map((x, i) => [i, x]);
/** [page, [label, place, what]...]: what: options, or a kind of its own. */
export const UTILITY = [
  ['System', [
    ['Click mode', 0, list('Off', 'Record', 'Rec/Play', 'Always')], ['Click beat', 1, list('16th note', '8th note', 'Quarter note', 'Half note', 'Whole note')],
    ['Record count', 2, list('Off', ...Array.from({ length: 8 }, (_, i) => `${i + 1} measure${i ? 's' : ''}`))], ['Master tune', 3, 'tune'],
    ['System exclusive interval time', 7, Array.from({ length: 10 }, (_, i) => [i, i ? `${i * 100} ms` : '0 ms'])]]],
  ['MIDI', [
    ['MIDI sync', 8, list('Internal', 'External')], ['MIDI control', 9, list('Off', 'In', 'Out', 'In/Out')], ['Echo back', 10, list('Off', 'Thru', 'RecMonitor')], ['Local on/off', 11, list('Off', 'On')],
    ['MIDI filter', 12, 'filter'], ['Pattern out channel', 14, list('Off', '1~8', '9~16')], ['XG parameter out', 15, list('Off', 'On')]]],
  ['Fingered zone', [
    ['Fingered chord', 19, list('Off', 'On')], ['Channel', 18, [[255, 'All'], ...Array.from({ length: 16 }, (_, c) => [c, String(c + 1).padStart(2, '0')])]], ['Lowest note', 16, 'note'], ['Highest note', 17, 'note']]],
];
/** MIDI filter: the bits that are let through (word at 12). */
export const FILTER = [[0xffff, 'Off'], [0xfffd, 'Pitch bend'], [0xfffb, 'Control change'], [0xffcf, 'After touch'], [0xffbf, 'System exclusive']];
