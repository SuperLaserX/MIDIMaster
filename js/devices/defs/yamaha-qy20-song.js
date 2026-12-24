// Yamaha QY20: its songs and patterns as its Bulk Dump sends and takes them, and a MIDI file as a song. Read out of its operating
// system and run in it (docs/devices/yamaha-qy20.md, tests/yamaha-qy20-emu.test.js). The QY300 takes the song form too.
//
//   F0 43 0n 7E|0A  [size (2), "LM  0086" + type, data, checksum]...  F7      any number of blocks; 512 characters each, the last filled up with "F8"
//   7E SQ  the header of one song (40 bytes)      0A QY  its tracks       0A PT  one pattern
//   7E AS  all songs: tracks, then the header, song by song                0A AP  all patterns: number, 0, data
//   7E SS  all: the songs, the patterns (number + 14h, from 32h on + 15h), 79h and 21 bytes of settings
// Track and pattern data are written as hex digits, two characters a byte; headers and settings are plain bytes.
//
// Song header (40): number, name (8), voices (8), volumes (8), pans (8), tempo (two hex digits), pattern: bank 0 preset 1 user, number,
// section, 0, 0. The eight parts are the tracks 1-4 and the backing parts C1, C2, bass, drums. Voice 100-107: a drum kit, 108: none.
//
// A track: F0, song * 5 + its number, events, F2. 96 steps a quarter note:
//   80-9F            wait 0-31 steps               A0-BF ll          wait up to 4095
//   Cg nn vv         note, gate 0-15               Dg gg nn vv       gate up to 2047            Eg gg gg nn vv   up to 262143
//   FB cc vv         controller                    FC pp             voice                      FE ll hh         pitch bend
// The backing track (4): F0, song * 5 + 4, the places of its three parts from F0 on (two bytes each, FE FE: none), the parts, F1:
//   patterns  F4 nn preset, F5 nn user, F3 nn section, F7 mm time signature, F9 nn repeat, Cx nn measures to wait; F2
//   chords    Dr tt (40h: push), Eb 00 bass, 80|n>>7 n&7F beats to wait; F2          tempo: as it is
// A pattern: 40 bytes (F3, time signature, .., name at 3-10, places of its tracks, .., tempo at 32, ..), four tracks, F1.

import { readMidi, writeMidi } from './yamaha-qy700-smf.js';
import { meterOf } from './yamaha-qy700-files.js';

export const TRACKS = 4, PARTS = 8, PPQ = 96, NAME = 8, SONGS = 20, PATTERNS = 100, SETTINGS = 21, MIN_TEMPO = 30, MAX_TEMPO = 250;
export const NO_VOICE = 108, NO_BASS = 12, ALL_4 = 0x1c, SECTIONS = ['Intro', 'Normal', 'Variation', 'Fill 1', 'Fill 2', 'Ending'];
const FILE_PPQ = 480, BLOCK = 512, HEAD = 40, PATTERN_HEAD = 40;
const lim = (v, a, b) => Math.max(a, Math.min(b, v));
const plain = (s) => String(s ?? '').replace(/[^\x20-\x7d]/g, ' ').slice(0, NAME).padEnd(NAME);
const ascii = (s) => [...s].map((c) => c.charCodeAt(0)), str = (b) => String.fromCharCode(...b);
const steps = (tick) => Math.round((tick * PPQ) / FILE_PPQ), ticks = (n) => (n * FILE_PPQ) / PPQ;

/** A song of the unit: { name, voices, volumes, pans, tempo, pattern, tracks: four and the backing track, each null or bytes }. */
export const emptySong = () => ({ name: 'NEW SONG', voices: [0, 0, 0, 0, 95, 95, 77, 103], volumes: new Array(PARTS).fill(100), pans: new Array(PARTS).fill(8), tempo: 120, pattern: { user: false, no: 0, section: 1 }, tracks: new Array(TRACKS + 1).fill(null) });
/** All that a dump can hold. */
export const emptySet = () => ({ songs: new Array(SONGS).fill(null), patterns: new Array(PATTERNS).fill(null), settings: null });

// ------------------------------------------------------------------ messages
const HEAD_OF = { SQ: 0x7e, QY: 0x0a, AS: 0x7e, PT: 0x0a, AP: 0x0a, SS: 0x7e };
const hex2 = (b) => ascii(b.toString(16).toUpperCase().padStart(2, '0'));
const hexes = (bytes) => { const o = []; for (const b of bytes) o.push(...hex2(b)); return o; };
function message(type, dev, list) {
  const data = Array.from(list), size = BLOCK; if (type !== 'SQ') while (data.length % size) data.push(0x46, 0x38); // the unit fills its last block with F8 too
  const out = [0xf0, 0x43, dev & 15, HEAD_OF[type]], head = ascii(`LM  0086${type}`);
  for (let i = 0; i < data.length; i += size) { const b = [...head, ...data.slice(i, i + size)]; out.push(b.length >> 7, b.length & 127, ...b, -b.reduce((s, x) => s + x, 0) & 127); }
  return Uint8Array.from([...out, 0xf7]);
}
const isQy20 = (raw) => raw[0] === 0xf0 && raw[1] === 0x43 && !(raw[2] & 0xf0) && (raw[3] === 0x7e || raw[3] === 0x0a);
/** The type of a message (SQ, QY, AS, PT, AP, SS), or null. */
export const typeOf = (raw) => { const t = isQy20(raw) ? str(raw.slice(6, 16)) : ''; return t.startsWith('LM  0086') && HEAD_OF[t.slice(8)] === raw[3] ? t.slice(8) : null; };
/** The data of its blocks put together. */
function dataOf(raw) {
  const out = [];
  for (let o = 4; raw[o] !== 0xf7;) {
    const n = (raw[o] << 7) | raw[o + 1], end = o + 2 + n;
    if (!(n > 10) || end >= raw.length) throw new Error('This dump is cut off.');
    let sum = 0; for (let i = o + 2; i <= end; i++) sum += raw[i];
    if (sum & 127) throw new Error('This dump is damaged (checksum).');
    for (let i = o + 12; i < end; i++) out.push(raw[i]);
    o = end + 1; if (o >= raw.length) throw new Error('This dump is cut off.');
  }
  return out;
}

const headerBytes = (s, no) => [no, ...ascii(plain(s.name)), ...s.voices, ...s.volumes, ...s.pans, ...hex2(lim(Math.round(s.tempo), 0, 255)), s.pattern.user ? 1 : 0, s.pattern.no, s.pattern.section, 0, 0].map((x) => x & 127);
function readHeader(b) {
  const at = (i, n) => b.slice(i, i + n);
  return { name: str(at(1, NAME)).trimEnd(), voices: at(9, PARTS), volumes: at(17, PARTS), pans: at(25, PARTS), tempo: parseInt(str(at(33, 2)), 16) || 120, pattern: { user: b[35] === 1, no: b[36], section: b[37] } };
}
/** Takes bytes written as hex digits from a list; `until(bytes)` says when a piece is complete. */
class Reader {
  constructor(data) { this.d = data; this.o = 0; }
  get left() { return this.d.length - this.o; }
  /** Nothing left but the filling of the last block. */
  get done() { return !this.left || (this.d[this.o] === 0x46 && this.d[this.o + 1] === 0x38); }
  plain(n) { if (this.left < n) throw new Error('This dump is cut off.'); this.o += n; return this.d.slice(this.o - n, this.o); }
  hex() { const v = parseInt(str(this.plain(2)), 16); if (Number.isNaN(v)) throw new Error('This dump holds something else than QY20 data.'); return v; }
  /** To the end mark; the first `skip` bytes (numbers and places) are not looked at. */
  piece(end, skip) { const o = []; for (;;) { const v = this.hex(); o.push(v); if (o.length > skip && v === end) return Uint8Array.from(o); } }
  track() { const a = this.hex(), no = this.hex(); if (a !== 0xf0) throw new Error('This dump holds something else than QY20 data.'); this.o -= 4; const t = no % 5; const bytes = t < TRACKS ? this.piece(0xf2, 2) : this.piece(0xf1, 10); bytes[1] = t; return { song: (no - t) / 5, no: t, bytes }; }
  pattern() { return this.piece(0xf1, PATTERN_HEAD); }
}

/**
 * The messages of a dump -> { kind: 'song' | 'songs' | 'pattern' | 'patterns' | 'all', song?, no?, pattern?, set? }, or null. A song
 * without its header or tracks is taken as far as it is there.
 */
export function parseDump(messages) {
  const list = messages.map((m) => Array.from(m)).filter(typeOf);
  if (!list.length) return null;
  const last = list.at(-1), type = typeOf(last), r = new Reader(dataOf(last));
  if (type === 'QY' || type === 'SQ') {
    const song = emptySong(), head = list.findLast((m) => typeOf(m) === 'SQ'), body = list.findLast((m) => typeOf(m) === 'QY');
    let no = 0; song.tracks = song.tracks.map(() => null);
    if (body) { const b = new Reader(dataOf(body)); while (!b.done) { const t = b.track(); song.tracks[t.no] = t.bytes; no = t.song; } }
    if (head) { const b = dataOf(head); Object.assign(song, readHeader(b)); no = b[0]; }
    return { kind: 'song', song, no };
  }
  if (type === 'PT') return { kind: 'pattern', pattern: r.pattern() };
  const set = emptySet(); let tracks = new Array(TRACKS + 1).fill(null);
  while (!r.done) {
    const c = r.d[r.o];
    if (type !== 'AP' && c === 0x46) { const t = r.track(); tracks[t.no] = t.bytes; } // "F" of F0
    else if (type !== 'AP' && c < SONGS) { set.songs[c] = { ...readHeader(r.plain(HEAD)), tracks }; tracks = new Array(TRACKS + 1).fill(null); }
    else if (type === 'SS' && c === 0x79) { r.plain(1); set.settings = Uint8Array.from(r.plain(SETTINGS)); }
    else if (type !== 'AS') { const v = r.plain(2)[0], no = type === 'AP' ? v : v - 20 - (v > 0x46 ? 1 : 0); if (no < 0 || no >= PATTERNS) throw new Error('This dump holds something else than QY20 data.'); set.patterns[no] = r.pattern(); }
    else throw new Error('This dump holds something else than QY20 data.');
  }
  return { kind: { AS: 'songs', AP: 'patterns', SS: 'all' }[type], set };
}

const withNo = (bytes, song, t) => { const b = Array.from(bytes); b[1] = song * (TRACKS + 1) + t; return b; };
const songData = (s, no) => s.tracks.flatMap((b, t) => (b ? withNo(b, no, t) : []));
export const isEmpty = (s) => !s || s.tracks.every((t) => !t);
/** One song for the place the unit shows: its header, then its tracks. */
export const songDump = (s, { deviceId = 0, no = 0 } = {}) => [message('SQ', deviceId, headerBytes(s, no)), message('QY', deviceId, hexes(songData(s, no)))];
/** One pattern for the user pattern the unit shows. */
export const patternDump = (bytes, { deviceId = 0 } = {}) => [message('PT', deviceId, hexes(bytes))];
const songsData = (set) => set.songs.flatMap((s, i) => (isEmpty(s) ? [] : [...hexes(songData(s, i)), ...headerBytes(s, i)]));
/** All songs, all patterns or all: what is not in the set is deleted by the unit. */
export function setDump(set, kind, { deviceId = 0 } = {}) {
  if (kind === 'songs') return [message('AS', deviceId, songsData(set))];
  if (kind === 'patterns') return [message('AP', deviceId, set.patterns.flatMap((p, i) => (p ? [i, 0, ...hexes(p)] : [])))];
  return [message('SS', deviceId, [...songsData(set), ...set.patterns.flatMap((p, i) => (p ? [i + 20 + (i >= 50 ? 1 : 0), 0, ...hexes(p)] : [])), ...(set.settings ? [0x79, ...set.settings] : [])])];
}

// ------------------------------------------------------------------ events
const LENGTHS = { 8: 1, 9: 1, 10: 2, 11: 2, 12: 3, 13: 4, 14: 5 }, F_LENGTHS = [2, 1, 1, 0, 0, 0, 1, 1, 1, 0, 3, 3, 2, 2, 3, 2];
/** The bytes a track event has (its own table of them), 0 for none. */
export const eventLength = (c) => (c < 0x80 ? 0 : c < 0xf0 ? LENGTHS[c >> 4] : F_LENGTHS[c & 15]);
/** A track -> { events (ticks of 1/480 quarter note), length } */
export function readTrack(b) {
  const events = []; let at = 0, o = 2;
  while (o < b.length && b[o] !== 0xf2) {
    const c = b[o], n = eventLength(c) || 1, d = b.subarray ? b.subarray(o + 1, o + n) : b.slice(o + 1, o + n), tick = ticks(at); o += n;
    if (c < 0x80) continue;
    if (c < 0xa0) at += c & 31; else if (c < 0xc0) at += ((c & 31) << 7) | d[0];
    else if (c < 0xd0) events.push({ tick, note: d[0], vel: d[1], gate: ticks(c & 15) });
    else if (c < 0xe0) events.push({ tick, note: d[1], vel: d[2], gate: ticks(((c & 15) << 7) | d[0]) });
    else if (c < 0xf0) events.push({ tick, note: d[2], vel: d[3], gate: ticks(((c & 15) << 14) | (d[0] << 7) | d[1]) });
    else if (c === 0xfb) events.push({ tick, ctl: d[0], value: d[1] });
    else if (c === 0xfc) events.push({ tick, program: d[0] });
    else if (c === 0xfe) events.push({ tick, bend: ((d[1] << 7) | d[0]) - 8192 });
  }
  return { events, length: ticks(at) };
}
/** The backing track -> { meters: [{ measure, meter }], patterns: [{ measure, user?, no?, section? }], chords, measures } */
export function readBacking(b) {
  const out = { meters: [], patterns: [], chords: [], measures: 0 }; if (!b) return out;
  const place = (i) => { const p = (b[2 + 2 * i] << 8) | b[3 + 2 * i]; return b[2 + 2 * i] === 0xfe || p >= b.length ? -1 : p; };
  let o = place(0), m = 0;
  if (o >= 0) while (o < b.length && b[o] !== 0xf2 && b[o] !== 0xf1) {
    const c = b[o], v = b[o + 1];
    const here = () => { if (out.patterns.at(-1)?.measure !== m) out.patterns.push({ measure: m }); return out.patterns.at(-1); };
    if (c === 0xf7) out.meters.push({ measure: m, meter: v }); else if (c === 0xf4 || c === 0xf5) Object.assign(here(), { user: c === 0xf5, no: v }); else if (c === 0xf3) here().section = v;
    else if (c < 0xf0) m += ((c & 0x3f) << 7) | v;
    o += 2;
  }
  out.measures = m; o = place(1); let beat = 0;
  if (o >= 0) while (o < b.length && b[o] !== 0xf2 && b[o] !== 0xf1) {
    const c = b[o], v = b[o + 1];
    if (c >= 0xd0 && c < 0xe0) out.chords.push({ beat, root: c & 15, type: v & 31, bass: NO_BASS, bassType: 0x1c, push: v & 0x40 ? 1 : 0 }); else if (c >= 0xe0 && c < 0xf0 && out.chords.length) out.chords.at(-1).bass = c & 15;
    else if (c < 0xc0) beat += ((c & 0x3f) << 7) | v;
    o += 2;
  }
  out.meters = out.meters.filter((x, i, l) => !i || x.meter !== l[i - 1].meter);
  return out;
}

function wait(out, n) {
  for (let left = n; left > 0;) {
    if (left < 32) { out.push(0x80 | left); return; }
    const x = Math.min(left, 0xfff); out.push(0xa0 | (x >> 7), x & 127); left -= x;
  }
}
export const gateSteps = (gate) => lim(steps(gate), 1, 0x3ffff);
function noteBytes({ note, vel }, gate) {
  if (gate < 16) return [0xc0 | gate, note, vel];
  if (gate < 0x800) return [0xd0 | (gate >> 7), gate & 127, note, vel];
  return [0xe0 | (gate >> 14), (gate >> 7) & 127, gate & 127, note, vel];
}
function eventBytes(e, unit) {
  if (e.note !== undefined) return e.vel ? noteBytes(e, gateSteps(e.gate)) : [];
  if (e.ctl !== undefined) return unit.controls.has(e.ctl) ? [0xfb, e.ctl, e.value] : [];
  if (e.param === 'rpn' && !e.msb && e.lsb < 3) return [101, 0, 100, e.lsb, 6, e.dataMsb].flatMap((v, i) => (i % 2 ? [v] : [0xfb, v]));
  if (e.program !== undefined) { const v = unit.voice ? unit.voice(e.program) : e.program; return v === null ? [] : [0xfc, v]; }
  if (e.bend !== undefined) { const v = lim(e.bend + 8192, 0, 16383); return [0xfe, v & 127, v >> 7]; }
  return [];
}
/** { events, length } -> track bytes. unit: { controls: the controllers kept, voice: program -> voice number or null } */
export function writeTrack(no, t, unit) {
  const out = [0xf0, no]; let at = 0;
  for (const e of t?.events ?? []) { const b = eventBytes(e, unit); if (!b.length) continue; const to = steps(e.tick); wait(out, to - at); at = Math.max(at, to); out.push(...b); }
  if (t) wait(out, steps(t.length) - at);
  return Uint8Array.from([...out, 0xf2]);
}

// ------------------------------------------------------------------ measures of a song with { tracks, meters, chords }
const ticksOf = (meter) => { const m = meterOf(meter); return (m.num * FILE_PPQ * 4) / m.den; };
const beatsOf = (meter) => Math.ceil(ticksOf(meter) / FILE_PPQ);
const meterAt = (song, m) => song.meters.filter((x) => x.measure <= m).at(-1)?.meter ?? ALL_4;
/** How many measures the tracks fill. */
export function measuresOf(song) {
  const end = Math.max(0, ...song.tracks.filter(Boolean).map((t) => t.length));
  let m = 0; for (let at = 0; at < end && m < 999; m++) at += ticksOf(meterAt(song, m));
  return Math.max(1, m);
}
/** The measure (from 0) a tick is in. */
export function measureAt(song, tick) { let m = 0; for (let at = ticksOf(meterAt(song, 0)); at <= tick; at += ticksOf(meterAt(song, m))) m++; return m; }
/** The backing track of such a song; `pattern`: { user, no, section } plays from the start. */
export function writeBacking(song, pattern = null) {
  const measures = measuresOf(song), times = pattern ? [pattern.user ? 0xf5 : 0xf4, pattern.no, 0xf3, pattern.section] : [];
  let beats = 0; for (let m = 0; m < measures; m++) { times.push(0xf7, meterAt(song, m), 0xc0, 1); beats += beatsOf(meterAt(song, m)); }
  const list = song.chords.filter((c) => c.beat < beats && c.type < 27).map((c) => (c.type === 25 ? { ...c, type: 2 } : c)), chords = []; // 25, 6(9), is "THRU" in its numbers: a plain 6
  const gap = (n) => { for (let left = n; left > 0; left -= 0x7ff) { const x = Math.min(left, 0x7ff); chords.push(0x80 | (x >> 7), x & 127); } };
  if (list.length) gap(list[0].beat); // until its first chord the unit has none
  list.forEach((c, i) => {
    chords.push(0xd0 | c.root, c.type | (c.push ? 0x40 : 0)); if (c.bass < NO_BASS) chords.push(0xe0 | c.bass, 0);
    gap((list[i + 1]?.beat ?? beats) - c.beat);
  });
  const second = 8 + times.length + 1;
  return Uint8Array.from([0xf0, TRACKS, 0, 8, second >> 8, second & 255, 0xfe, 0xfe, ...times, 0xf2, ...chords, 0xf2, 0xf1]);
}

// ------------------------------------------------------------------ MIDI files
/** { name, tempo, meters, chords, sources: [{ label, notes, channel, events, length }], report } */
export function fromMidi(bytes, name = '', { model = 'QY20', min = MIN_TEMPO, max = MAX_TEMPO } = {}) {
  const m = readMidi(bytes), report = m.report.map((t) => t.replaceAll('QY700', model));
  if (m.tempos.length) report.push('Tempo changes are left out: a song sent over MIDI has one tempo.');
  const tempo = lim(Math.round(m.tempo), min, max);
  if (Math.round(m.tempo) !== tempo) report.push(`The tempo became ${tempo}, the ${tempo === max ? 'highest' : 'lowest'} a song sent over MIDI can have.`); else if (tempo !== m.tempo) report.push(`The tempo became ${tempo}: whole numbers only.`);
  const sources = m.tracks.filter((t) => t.events.some((e) => e.note !== undefined)).map((t) => {
    const notes = t.events.filter((e) => e.note !== undefined).length;
    return { label: `${t.to + 1} ${t.name}`.trim() + ` (${notes} note${notes === 1 ? '' : 's'}${t.channel === null ? '' : `, channel ${t.channel + 1}`})`, notes, channel: t.channel, events: t.events, length: Math.max(t.length, ...t.events.map((e) => e.tick + (e.gate ?? 0))) };
  });
  return { name: plain(m.name || name).trimEnd(), tempo, meters: m.meters, chords: m.chords, sources, report };
}
/** A song of the unit as a MIDI file: its tracks, time signatures and chords. The backing parts play the unit's patterns: not here. */
export function toMidi(song, voiceName = () => '') {
  const back = readBacking(song.tracks[TRACKS]);
  const tracks = song.tracks.slice(0, TRACKS).map((b, i) => (b ? { name: `TR${i + 1} ${voiceName(song.voices[i])}`.trim(), channel: i, ...readTrack(b) } : null)).filter(Boolean);
  return writeMidi({ name: song.name.trim(), tempo: song.tempo, meters: back.meters, chords: back.chords, tracks });
}
/** How many measures a song has. */
export function songMeasures(song) {
  const back = readBacking(song.tracks[TRACKS]), tracks = song.tracks.slice(0, TRACKS).map((b) => (b ? readTrack(b) : null));
  return Math.max(back.measures, tracks.some((t) => t?.length) ? measuresOf({ tracks, meters: back.meters }) : 0);
}
/** Name, time signature and tempo of a user pattern. */
export const patternInfo = (b) => { const m = meterOf(b[1]); return { name: str(b.slice(3, 11)).trimEnd(), meter: `${m.num}/${m.den}`, tempo: b[32] }; };
export const renamePattern = (b, name) => { const o = Uint8Array.from(b); o.set(ascii(plain(name)), 3); return o; };

// ------------------------------------------------------------------ memory of the unit
/** Its memory for songs and user patterns: blocks of 128 bytes. */
export const MEMORY = 896;
const blocks = (b) => (b ? Math.ceil(b.length / 128) : 0);
export const blocksUsed = (set) => set.songs.reduce((n, s) => n + (s ? s.tracks.reduce((k, t) => k + blocks(t), 0) : 0), 0) + set.patterns.reduce((n, p) => n + blocks(p), 0);

// ------------------------------------------------------------------ settings, the 21 bytes at the end of an "all" dump
const upTo = (names) => names.map((n, i) => [i, n]), offOn = upTo(['Off', 'On']), signed = (zero, max) => Array.from({ length: max + 1 }, (_, i) => [i, i === zero ? '0' : i > zero ? `+${i - zero}` : `${i - zero}`]);
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const zone = (from) => Array.from({ length: 128 - from }, (_, i) => [from + i, `${NOTES[(from + i) % 12]}${Math.floor((from + i) / 12) - 2}`]);
/** Its display counts songs from 1, preset patterns from 1 and user patterns from 101. `wide`: two bytes, hundreds and the rest. */
export const readSetting = (d, x) => (x.wide ? d[x.at] * 100 + d[x.at + 1] : d[x.at]);
export const writeSetting = (d, x, v) => { if (x.wide) d[x.at + 1] = v % 100; d[x.at] = x.wide ? Math.floor(v / 100) : v; };
export const SETTINGS_LIST = [
  { at: 0, label: 'MIDI Sync', options: upTo(['Internal', 'External']) },
  { at: 1, label: 'MIDI Control', options: offOn },
  { at: 2, label: 'Device No.', options: [[0, 'Off'], ...Array.from({ length: 16 }, (_, i) => [i + 1, `${i + 1}`]), [17, 'All']], help: 'The device number it takes song and pattern dumps with' },
  { at: 3, label: 'Master Tune', options: signed(64, 127) },
  { at: 4, label: 'Metronome', options: upTo(['Off', 'Record', 'Record and play', 'Always']) },
  { at: 5, label: 'Pgc Mode', options: upTo(['Normal', 'GM']), help: 'Normal: programs are its own voice numbers. GM: General MIDI' },
  { at: 6, label: 'Keyboard transpose', options: signed(12, 24), help: 'Semitones' },
  { at: 20, label: 'ABC mode', options: offOn, help: 'Auto Bass Chord: chords played in the ABC zone lead the backing' },
  { at: 7, label: 'ABC zone from', options: zone(24) },
  { at: 8, label: 'ABC zone to', options: zone(24) },
  { at: 14, label: 'Repeat', options: offOn, help: 'The song starts again at its end' },
  { at: 9, label: 'Song shown', options: Array.from({ length: SONGS }, (_, i) => [i, `${i + 1}`]) },
  { at: 10, wide: true, label: 'Pattern shown', options: Array.from({ length: 2 * PATTERNS }, (_, i) => [i, `${i + 1} ${i < PATTERNS ? 'preset' : 'user'}`]) },
  { at: 12, label: 'Pattern section', options: upTo(SECTIONS) },
  { at: 17, label: 'Step length', options: upTo(['1/32', '1/16 triplet', '1/16', '1/8 triplet', '1/8', '1/4 triplet', '1/4', '1/2 triplet', '1/2']), help: 'Step recording' },
  { at: 18, label: 'Step velocity', options: upTo(['p', 'mf', 'f', 'ext']), help: 'Step recording. ext: as played' },
  { at: 19, label: 'Step gate', options: upTo(['Staccato', 'Normal', 'Slur']), help: 'Step recording' },
];
