// Korg M50 family songs with their notes: the event memory (messages 72 and 73, type 9), and a song as a Standard MIDI File. From the
// unit's own program: events as its MIDI file writer 08518554 reads them, checked against that writer in an emulator
// (tests/korg-m50-emu.test.js). docs/devices/korg-m50.md.
//
// A song here is { data, events }: data its 8468 bytes as the page has them, in which the places of the tracks (0xA50 + 0x24 t, t 16: the
// master track) and patterns (0x10B0 + 0x20 k) count from the first event, FFFFFFFF for none.
// An event is 8 bytes. Byte 0 says what it is; bytes 6-7 are its place in the bar (480 for a quarter note):
//   1 a bar: byte 3 the meter (master track), 4-5 the events up to the next bar, 6-7 its number     3 the end
//   2 a bar played by a pattern: byte 3 zero, 4-5 the pattern; else the pattern goes on
//   9 a note: 2 the note, 3 the velocity, 4-5 the length.  A note over the bar line has the length 7FFF; in the next bar the same note
//     at place 7FFF has the rest of its length
//   A poly pressure, B control, E bend: bytes 5 and 4 the two data bytes.  D pressure: byte 5
//   C a program change: byte 4 the bank as the unit counts it, 5 the program.  F a SysEx message, in the
//   7s after it: bytes 7 to 1, up to an FF.  Master track: B, byte 1 6B: tempo * 100
import { writeSmf } from '../../core/midi/smf.js';

export const PPQ = 480, NONE = 0xffffffff, SONG_SIZE = 0x2114, TRACK_COUNT = 17, PATTERN_COUNT = 100;
const MASTER = 16, HOLD = 0x7fff, TEMPO_CHANGE = 0x6b;
/** The bytes a model has more than the M50 before the tracks (the KROME 54h, the M3 1300h), from the length of a song's data. */
export const extra = (data) => data.length - SONG_SIZE;
export const trackAt = (t, x = 0) => 0xa50 + x + 0x24 * t, patternAt = (k, x = 0) => 0x10b0 + x + 0x20 * k;
/** Every place in a song's data that says where events are. */
export const places = (x = 0) => [...Array.from({ length: TRACK_COUNT }, (_, t) => trackAt(t, x)), ...Array.from({ length: PATTERN_COUNT }, (_, k) => patternAt(k, x))];
const PLACES = new Map([0, 0x54, 0x1300].map((x) => [x, places(x)]));
export const placesIn = (data) => PLACES.get(extra(data)) ?? null;
/** The M3 has its KARMA before the parts: they, the tempo and all behind lie as far on. The KROME's 54h come after the tempo. */
const partShift = (data) => (extra(data) === 0x1300 ? 0x1300 : 0);
const u16 = (d, o) => (d[o] << 8) | d[o + 1], u32 = (d, o) => ((d[o] << 24) | (d[o + 1] << 16) | (d[o + 2] << 8) | d[o + 3]) >>> 0;
export const placeOf = (d, at) => { const v = u32(d, at); return v === NONE ? null : v; };

/** Whether the places of a song fit its events: each at the start of an event, inside. */
export const songFits = ({ data, events }) => !!placesIn(data) && events.length % 8 === 0 && placesIn(data).every((at) => { const p = placeOf(data, at); return p === null || (p % 8 === 0 && p < events.length); });

/** The song without the room that a unit keeps behind its last note (the M3 does for a song loaded from a file). */
export function trimmed(song) {
  let end = 0;
  for (const at of placesIn(song.data)) { let p = placeOf(song.data, at); if (p === null) continue; while (p + 8 <= song.events.length && song.events[p] !== 3) p += 8; end = Math.max(end, p + 8); }
  return end < song.events.length ? { ...song, events: song.events.slice(0, end) } : song;
}

/** The bars from place p: [{ type, bar, meter, pattern, more, events: [{ type, at, v (4-5), b (1-3) }] }]. */
export function barsAt(ev, p) {
  const bars = [];
  for (let o = p; o + 8 <= ev.length; o += 8) {
    const type = ev[o];
    if (type === 3) return bars;
    if (type === 1 || type === 2) bars.push({ type, bar: u16(ev, o + 6), meter: ev[o + 3], pattern: type === 2 && !ev[o + 3] ? u16(ev, o + 4) : null, events: [] });
    else if (type === 7) { const e = bars.at(-1)?.events.at(-1); for (let i = 7; e?.type === 15 && i && ev[o + i] !== 0xff; i--) e.sysex.push(ev[o + i]); }
    else bars.at(-1)?.events.push({ type, sysex: [], at: u16(ev, o + 6), v: u16(ev, o + 4), b: [ev[o + 1], ev[o + 2], ev[o + 3]] });
  }
  return bars; // (no end: cut off)
}
const barsOf = (song, at) => { const p = placeOf(song.data, at); return p === null ? null : barsAt(song.events, p); };
/** A meter byte: beats, the power of two under it, ticks of a bar as the unit counts them. */
export const meterOf = (m) => { const beats = (m & 15) + 1, k = (m >> 4) & 3; return { beats, pow: k + 1, ticks: beats * (PPQ >> Math.max(0, k - 1)) }; };

/** The master track in time: tempo at the start, tempo and meter events, start and length of each bar. */
function timeline(song) {
  const shift = partShift(song.data), master = barsOf(song, trackAt(MASTER, extra(song.data))) || [], start = [], length = [], events = [];
  // with the tempo on Auto, a tempo at the very start stands for the song's own; when it is the only event, it counts for nothing
  const opening = master[0]?.events.find((e) => e.at === 0 && e.type === 11), auto = opening && song.data[0xa47 + shift] === 1;
  const only = auto && master.every((b, i) => b.events.length === (i ? 0 : 1));
  let tempo = (auto && !only ? opening.v : u16(song.data, 0xa48 + shift)) || 12000, meter = -1, at = 0;
  const first = tempo;
  for (const { bar, meter: m, events: list } of master) {
    const { beats, pow, ticks } = meterOf(m);
    start[bar] = at; length[bar] = ticks;
    if (m !== meter) { events.push({ tick: at, bytes: [0xff, 0x58, 4, beats, pow, (24 >> (pow - 2)) & 255, 8] }); meter = m; }
    for (const e of list) {
      if (only || e.type !== 11 || e.b[0] !== TEMPO_CHANGE || !e.v || e.v === tempo) continue;
      tempo = e.v;
      const us = Math.floor(6000000000 / tempo);
      events.push({ tick: at + Math.min(e.at, ticks), bytes: [0xff, 0x51, 3, us >> 16, (us >> 8) & 255, us & 255] });
    }
    at += ticks;
  }
  return { tempo: first, events, start, length, end: at };
}

/** A program's bank as the unit counts it -> Bank Select, with Bank Map KORG. null: none (the GM drums' own number). */
const bankSelect = (n) => (n < 6 ? [0, n] : n < 16 ? [0x79, n - 6] : n > 16 ? [0, n - 9] : [0x78, 0]); // (above 16: USER-A to G of the M3)
/** What the unit sets a track to at the start: [bank and program, volume, pan, sends], each only when the track does not say it itself. */
function setup(song, track, ch, first) {
  const at = 0x344 + partShift(song.data) + 0x70 * track, d = song.data, own = first?.events.filter((e) => e.at === 0) ?? [], out = [];
  const says = (type, cc) => own.some((e) => e.type === type && (type !== 11 || (e.v & 255) === cc)), cc = (n, v) => out.push([0xb0 | ch, n, v]);
  if (!says(12)) {
    const ext = d[at + 2] >> 5 === 4, [hi, lo] = ext ? [d[at + 3], d[at + 4]] : bankSelect((d[at + 1] === 5 && !extra(d)) || (d[at + 1] > 16 && !partShift(d)) ? 0 : d[at + 1]);
    cc(0, hi); cc(32, lo); out.push([0xc0 | ch, d[at]]);
  }
  for (const [n, o] of [[7, 5], [10, 0xe], [0x5d, 0xf], [0x5b, 0x10]]) if (!says(11, n)) cc(n, d[at + o] || (n === 10 ? 64 : 0));
  return out;
}

/** Controllers that go back when a pattern starts or stops, as the unit's own writer does: controller (or status) -> its rest. */
const RESTS = new Map([[0xe0, 0x4000], [0xd0, 0], [1, 0], [2, 0], [0x40, 0], [0x0b, 0x7f], [0x48, 0x40], [0x49, 0x40], [0x4a, 0x40]]);

/** A track's MIDI events; `left` counts the pattern parts that are not in the song's own data (preset and user drum patterns). */
function trackEvents(song, track, time) {
  const bars = barsOf(song, trackAt(track, extra(song.data)));
  if (!bars) return null;
  const ch = song.data[0x346 + partShift(song.data) + 0x70 * track] & 15, events = [], held = [], moved = new Map();
  let left = 0, own = null, from = 0, notes = 0, cut = false; // cut: the song ends inside a pattern's bar
  const off = (note, tick) => events.push({ tick, order: 0, bytes: [0x80 | ch, note, 0x40] });
  const add = (tick, bytes) => events.push({ tick, order: 1, bytes });
  for (const b of setup(song, track, ch, bars[0])) add(0, b);
  const release = (tick) => { for (const h of held.splice(0)) off(h.note, tick); };
  const rest = (tick) => {
    release(tick);
    for (const [k, v] of RESTS) if (moved.has(k) && moved.get(k) !== v) add(tick, k === 0xe0 ? [k | ch, 0, 0x40] : k === 0xd0 ? [k | ch, 0] : [0xb0 | ch, k, v]);
    moved.clear();
  };
  for (const { type, bar, pattern, events: list } of bars) {
    const start = time.start[bar], length = time.length[bar];
    if (start === undefined) break;
    if (type === 1 && own) { rest(start); own = null; }
    if (pattern !== null) { rest(start); own = pattern < PATTERN_COUNT ? barsOf(song, patternAt(pattern, extra(song.data))) : null; from = bar; if (!own) left++; }
    if (own && bar - from >= own.length) { rest(start); own = null; }
    const last = bar === bars.at(-1).bar;
    for (const e of own ? [...list, ...own[bar - from].events] : list) {
      if (last && e.at > length && e.at !== HOLD) { cut = true; continue; }
      const a = e.v & 255, b = e.v >> 8, tick = start + Math.min(e.at, length); // (a pattern can have longer bars than the song)
      if (e.type === 9 && e.at === HOLD) { // the rest of a note from the bar before
        const i = held.findIndex((h) => h.note === e.b[1] && h.velocity === e.b[2]);
        if (i >= 0 && e.v !== HOLD) off(held.splice(i, 1)[0].note, start + Math.min(e.v, length));
      } else if (e.type === 9) {
        if (e.at >= length) continue;
        add(tick, [0x90 | ch, e.b[1], e.b[2]]); notes++;
        if (e.v === HOLD) held.push({ note: e.b[1], velocity: e.b[2] }); else off(e.b[1], start + Math.min(e.at + e.v, length));
      } else if (e.type === 10 || e.type === 11 || e.type === 14) { add(tick, [(e.type << 4) | ch, a, b]); if (e.type === 14) moved.set(0xe0, e.v); else if (e.type === 11 && RESTS.has(a)) moved.set(a, b); }
      else if (e.type === 13) { add(tick, [0xd0 | ch, a]); moved.set(0xd0, a); }
      else if (e.type === 15) { const x = e.sysex.filter((v) => v < 0x80); if (x.length) add(tick, [0xf0, ...varLen(x.length + 1), ...x, 0xf7]); }
      else if (e.type === 12) { if (b !== 0x8b) { const n = b < 0x80 ? [0, b] : bankSelect(b - (b < 0x8c ? 0x7a : b < 0xfa ? 0x8c : 0xfa)); add(tick, [0xb0 | ch, 0, n[0]]); add(tick, [0xb0 | ch, 32, n[1]]); } add(tick, [0xc0 | ch, a]); }
    }
  }
  if (own && !cut && (bars.at(-1)?.bar ?? 0) + 1 - from >= own.length) rest(time.end); else release(time.end);
  return { events: events.map((e, i) => ({ ...e, i })).sort((x, y) => x.tick - y.tick || x.order - y.order || x.i - y.i), left, notes };
}

const varLen = (n) => { const out = [n & 127]; while ((n >>= 7)) out.unshift((n & 127) | 128); return out; };
const nameAt = (d, at) => String.fromCharCode(...d.subarray(at, at + 24)).replace(/[\0 ]+$/, '');
/** The song as a MIDI file: { bytes, tracks (with notes), notes, left }. */
export function songSmf(song) {
  const time = timeline(song), tracks = [{ name: nameAt(song.data, 0), events: time.events, end: time.end }];
  let notes = 0, left = 0, used = 0;
  for (let t = 0; t < MASTER; t++) {
    const tr = trackEvents(song, t, time);
    if (!tr) continue;
    left += tr.left;
    notes += tr.notes; used += tr.notes ? 1 : 0;
    tracks.push({ name: nameAt(song.data, trackAt(t, extra(song.data)) + 4) || `Track ${t + 1}`, events: tr.events, end: time.end });
  }
  return { bytes: writeSmf({ ppq: PPQ, tempo: Math.floor(6000000000 / time.tempo), tracks }), tracks: used, notes, left };
}
