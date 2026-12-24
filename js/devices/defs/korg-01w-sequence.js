// Korg 01/W sequencer memory, as the unit gives and takes it (message 48, and the end of 50): 3462 bytes of settings, then the
// events. Checked against the unit's own program, which plays what is built here (docs/devices/korg-01w.md).
//
//   0  ten songs, 272 bytes each (korg-01w-params.js)     2720  a hundred patterns: time signature, bars
//   2920  addresses: per song 16 tracks and the tempo track, then the patterns, then the end; 1120h is the first event
// An address counts 16 bytes. A list of events takes whole sixteens, zeros behind its end; one without events takes nothing.
//
// Events are four bytes, turned here into the order of the unit's document (its memory has each pair the other way round):
//   1vvvvvvt tttttttt kkkkkkkg gggggggg  note: velocity (upper six bits), time in the bar, key, length; 1FEh: tied over the bar line
//   0001000t tttttttt 0hhhhhhh 0lllllll  pitch bend      0010000t tttttttt 00000000 0vvvvvvv  aftertouch
//   0011000t tttttttt 000000bb pppppppp  program         0100000t tttttttt vvvvvvvv 0ccccccc  controller; in the tempo track 6Bh: the tempo less 30
//   0101000t tttttttt 0vvvvvvv 0kkkkkkk  key pressure    011000bb bbbbbbbb xxssssss 0ppppppp  bar: number, time signature, pattern (x 3: starts, 2: goes on)
//   0111000t tttttttt 000000bb bbbbbbbb  end: length of the last bar, its number

import { writeSmf, isSmf } from '../../core/midi/smf.js';

export const SONG = 272, SONGS = 10, PATTERNS = 100, TRACKS = 16, CONTROL = 3462;
const PATTERN_AT = SONG * SONGS, ADDRESS_AT = 2920, LISTS = SONGS * (TRACKS + 1), START = 0x1120, UNIT = 16;
export const TIE = 0x1fe, MAX_BARS = 999, TEMPO_CC = 0x6b;
export const BEAT = 32, TEMPO = 33;
/** Tempos are kept from 0 on: the unit's display and clock say 30 more (its document does not). */
export const SLOWEST = 30;

const word = (d, o) => d[o] | (d[o + 1] << 8);
const EMPTY = new Uint8Array(0);
const turned = (d) => { const o = new Uint8Array(d.length); for (let i = 0; i < d.length; i++) o[i] = d[i ^ 1]; return o; };

/** The memory taken apart: { songs: [{ settings, tracks: [17 lists] }], patterns: [{ beat, bars, events }] }; null when it is none. */
export function splitMemory(d) {
  if (!d || d.length < CONTROL) return null;
  const at = (k) => CONTROL + (word(d, ADDRESS_AT + 2 * k) - START) * UNIT;
  const cut = (k) => {
    const a = at(k), b = at(k + 1);
    if (b === a) return EMPTY;
    if (a < CONTROL || b < a || b > d.length) throw new Error('These songs are damaged: a track points outside the memory.');
    const e = turned(d.slice(a, b));
    for (let i = 0; i < e.length; i += 4) if (e[i] >> 4 === 7) return e.slice(0, i + 4);
    throw new Error('These songs are damaged: a track has no end.');
  };
  return {
    songs: Array.from({ length: SONGS }, (_, s) => ({ settings: Uint8Array.from(d.slice(SONG * s, SONG * (s + 1))), tracks: Array.from({ length: TRACKS + 1 }, (_t, t) => cut(17 * s + t)) })),
    patterns: Array.from({ length: PATTERNS }, (_, p) => ({ beat: d[PATTERN_AT + 2 * p], bars: d[PATTERN_AT + 2 * p + 1], events: cut(LISTS + p) })),
  };
}
const units = (e) => Math.ceil(e.length / UNIT);
const lists = (m) => [...m.songs.flatMap((s) => s.tracks), ...m.patterns.map((p) => p.events)];
/** Events the memory takes: four per address. */
export const stepsUsed = (m) => 4 * lists(m).reduce((n, e) => n + units(e), 0);
export function joinMemory(m) {
  const all = lists(m), out = new Uint8Array(CONTROL + 4 * stepsUsed(m));
  m.songs.forEach((s, i) => out.set(s.settings, SONG * i));
  m.patterns.forEach((p, i) => { out[PATTERN_AT + 2 * i] = p.beat; out[PATTERN_AT + 2 * i + 1] = p.bars; });
  let a = START;
  const address = (k) => { out[ADDRESS_AT + 2 * k] = a & 255; out[ADDRESS_AT + 2 * k + 1] = a >> 8; };
  all.forEach((e, k) => { address(k); out.set(turned(e), CONTROL + (a - START) * UNIT); a += units(e); });
  address(all.length);
  return out;
}
/** The number before the record in a message: addresses used, seven bits each. */
export const sizeBytes = (d) => { const n = (d.length - CONTROL) / UNIT; return [n & 127, (n >> 7) & 127]; };

// ------------------------------------------------------------------ time
/** Ticks of a quarter note: the song's Base Resolution. */
export const quarter = (beat) => (beat & 0x80 ? 48 : 96);
export const beatText = (b) => { const k = (b >> 4) & 3; return k ? `${(b & 15) + 1}/${2 << k}` : '?'; };
export const barTicks = (b, ppq) => ((b & 15) + 1) * ((ppq * 2) >> ((b >> 4) & 3));

const quad = (a, t, c, d) => [(a << 4) | (t >> 8), t & 255, c, d];
/**
 * The events of a list on one time line: [{ tick, kind, ... }] with kinds note, bend, pressure, program, control, key; and
 * { bars: [{ tick, beat, pattern, first, length }], ticks }. A bar that plays a pattern gives that pattern's events when `patterns` is given.
 */
export function decodeList(e, ppq, patterns = null) {
  const out = [], bars = [], tied = new Map();
  let bar = null, next = 0, shown = 0;
  const add = (src, i, base, length) => {
    const kind = src[i] >> 4, t = ((src[i] & 1) << 8) | src[i + 1], c = src[i + 2], d = src[i + 3];
    if (kind > 7 && t !== TIE && t >= length) return; // behind the bar's end: the unit does not play it
    if (kind > 7) {
      const note = c >> 1, len = ((c & 1) << 8) | d, long = Math.min(len, length - (t === TIE ? 0 : t)), velocity = Math.max(1, src[i] & 0x7e);
      const id = 128 * velocity + note; // two notes of one key can be held at once
      let n = t === TIE ? tied.get(id) : null;
      if (n) n.length += long; else { n = { tick: base + (t === TIE ? 0 : t), kind: 'note', note, velocity, length: long }; out.push(n); }
      if (len === TIE) tied.set(id, n); else tied.delete(id);
    } else if (kind === 1) out.push({ tick: base + t, kind: 'bend', value: (c << 7) | d });
    else if (kind === 2) out.push({ tick: base + t, kind: 'pressure', value: d });
    else if (kind === 3) out.push({ tick: base + t, kind: 'program', bank: c & 3, value: d });
    else if (kind === 4) out.push({ tick: base + t, kind: 'control', control: d, value: c });
    else if (kind === 5) out.push({ tick: base + t, kind: 'key', note: d, value: c });
  };
  for (let i = 0; i < e.length; i += 4) {
    const kind = e[i] >> 4;
    if (kind === 7) break;
    if (kind !== 6) { if (bar) add(e, i, bar.tick, bar.length); continue; }
    const beat = e[i + 2] & 0x3f, use = e[i + 2] >> 6, length = barTicks(beat, ppq);
    bar = { tick: next, beat, length, pattern: use ? e[i + 3] : null, first: use === 3 };
    next += length;
    bars.push(bar);
    if (!use) continue;
    shown = use === 3 ? 0 : shown + 1;
    const p = patterns?.[e[i + 3]]?.events;
    if (!p) continue;
    let b = -1;
    for (let k = 0; k < p.length && p[k] >> 4 !== 7; k += 4) { if (p[k] >> 4 === 6) b++; else if (b === shown) add(p, k, bar.tick, length); }
  }
  return Object.assign(out, { bars, ticks: next });
}
export const listBars = (e) => { let n = 0; for (let i = 0; i < e.length; i += 4) if (e[i] >> 4 === 6) n++; return n; };
export const listNotes = (e) => { let n = 0; for (let i = 0; i < e.length; i += 4) if (e[i] > 127 && !((e[i] & 1) && e[i + 1] === (TIE & 255))) n++; return n; };

/** Events on one time line back into a list: `bars` bars of time signature `beat`. Notes over a bar line are tied, as the unit does it. */
export function encodeList(events, beat, bars, ppq) {
  const len = barTicks(beat, ppq), rows = Array.from({ length: bars }, () => []);
  const put = (tick, order, bytes) => { const b = Math.floor(tick / len); if (b >= 0 && b < bars) rows[b].push([tick - b * len, order, bytes(tick - b * len)]); };
  for (const e of events) {
    if (e.kind === 'note') {
      let tick = Math.max(0, e.tick), left = Math.max(1, e.length), tie = false;
      while (left > 0 && tick < bars * len) {
        const at = tick % len, room = len - at, over = left > room && tick + room < bars * len, g = over ? TIE : Math.min(left, room);
        const t = tie ? TIE : at, b = Math.floor(tick / len);
        rows[b].push([tie ? 0 : at, tie ? 0 : 2, [0x80 | Math.max(2, e.velocity & 0x7e) | (t >> 8), t & 255, (e.note << 1) | (g >> 8), g & 255]]);
        if (!over) break;
        tick += room; left -= room; tie = true;
      }
    } else if (e.kind === 'bend') put(e.tick, 1, (t) => quad(1, t, e.value >> 7, e.value & 127));
    else if (e.kind === 'pressure') put(e.tick, 1, (t) => quad(2, t, 0, e.value));
    else if (e.kind === 'program') put(e.tick, 1, (t) => quad(3, t, e.bank ?? 0, e.value));
    else if (e.kind === 'control') put(e.tick, 1, (t) => quad(4, t, e.value, e.control));
    else if (e.kind === 'key') put(e.tick, 1, (t) => quad(5, t, e.value, e.note));
  }
  const out = [];
  rows.forEach((r, b) => { out.push(0x60 | (b >> 8), b & 255, beat & 0x3f, 0); r.sort((x, y) => x[0] - y[0] || x[1] - y[1]).forEach((x) => out.push(...x[2])); });
  out.push(...quad(7, len, (bars - 1) >> 8, (bars - 1) & 255));
  return Uint8Array.from(out);
}
/** A tempo track without changes: every song with events has one. */
export const plainTempo = (beat, bars, ppq) => encodeList([], beat, bars, ppq);

// ------------------------------------------------------------------ MIDI files
const channelOf = (settings, t) => settings[t] & 15;
const lane = (ch, events) => events.flatMap((e) => {
  if (e.kind === 'note') return [{ tick: e.tick, bytes: [0x90 | ch, e.note, e.velocity] }, { tick: e.tick + e.length, off: true, bytes: [0x80 | ch, e.note, 64] }];
  if (e.kind === 'bend') return [{ tick: e.tick, bytes: [0xe0 | ch, e.value & 127, e.value >> 7] }];
  if (e.kind === 'pressure') return [{ tick: e.tick, bytes: [0xd0 | ch, e.value] }];
  if (e.kind === 'program') return [{ tick: e.tick, bytes: [0xb0 | ch, 0, 0] }, { tick: e.tick, bytes: [0xb0 | ch, 32, 2 * e.bank + (e.value > 99 ? 1 : 0)] }, { tick: e.tick, bytes: [0xc0 | ch, e.value % 100] }];
  if (e.kind === 'control') return e.control < 0x66 && e.value < 128 ? [{ tick: e.tick, bytes: [0xb0 | ch, e.control, e.value] }] : []; // the unit sends no others either
  return [{ tick: e.tick, bytes: [0xa0 | ch, e.note, e.value] }];
}).sort((a, b) => a.tick - b.tick || (b.off ? 1 : 0) - (a.off ? 1 : 0));
const usec = (v) => Math.round(60e6 / (v + SLOWEST));
const signature = (b) => [0xff, 0x58, 4, (b & 15) + 1, ((b >> 4) & 3) + 1, 24, 8];
/** The tempo changes and time signatures of a song as events of a MIDI file's first track. */
function conductor(tempoList, bars) {
  const out = [];
  let was = null;
  for (const b of bars) if (b.beat !== was) { out.push({ tick: b.tick, bytes: signature(b.beat) }); was = b.beat; }
  for (const e of tempoList) if (e.kind === 'control' && e.control === TEMPO_CC) { const u = usec(e.value); out.push({ tick: e.tick, bytes: [0xff, 0x51, 3, u >> 16, (u >> 8) & 255, u & 255] }); }
  return out.sort((a, b) => a.tick - b.tick);
}
export const songName = (s) => String.fromCharCode(...s.slice(37, 47)).replace(/[^\x20-\x7e]/g, ' ').trimEnd();
export function songToSmf(m, s) {
  const { settings, tracks } = m.songs[s], ppq = quarter(settings[BEAT]);
  const lines = tracks.map((e) => decodeList(e, ppq, m.patterns));
  const longest = lines.reduce((a, b) => (b.ticks > a.ticks ? b : a)), end = longest.ticks;
  return writeSmf({ ppq, tempo: usec(settings[TEMPO]), tracks: [
    { name: songName(settings), events: conductor(settings[262] & 1 ? lines[16] : [], longest.bars), end },
    ...lines.slice(0, 16).flatMap((l, t) => (l.length ? [{ name: `Track ${t + 1}`, events: lane(channelOf(settings, t), l), end }] : [])),
  ] });
}
export function patternToSmf(m, p, tempo = 120 - SLOWEST) {
  const x = m.patterns[p], ppq = quarter(x.beat), l = decodeList(x.events, ppq);
  return writeSmf({ ppq, tempo: usec(tempo), tracks: [{ name: `Pattern ${String(p).padStart(2, '0')}`, events: [...conductor([], l.bars), ...lane(0, l)].sort((a, b) => a.tick - b.tick), end: l.ticks }] });
}

/** The events of a MIDI file at `ppq` ticks a quarter: { lanes: Map(channel -> events), beat, tempo, tempos, ticks } or null. */
export function readSmf(bytes, ppq = 96) {
  if (!isSmf(bytes)) return null;
  const u16 = (p) => (bytes[p] << 8) | bytes[p + 1], u32 = (p) => ((bytes[p] << 24) >>> 0) + (bytes[p + 1] << 16) + (bytes[p + 2] << 8) + bytes[p + 3];
  const division = u16(12);
  if (division & 0x8000) throw new Error('A MIDI file with frames instead of beats cannot be imported.');
  const scale = (t) => Math.round((t * ppq) / division);
  const lanes = new Map(), tempos = [], open = new Map(), banks = new Map();
  let beat = null, ticks = 0, changes = 0, p = 8 + u32(4), dropped = 0;
  for (let k = u16(10); k > 0 && p + 8 <= bytes.length; k--) {
    const end = Math.min(bytes.length, p + 8 + u32(p + 4));
    let q = p + 8, tick = 0, status = 0;
    const isTrack = String.fromCharCode(...bytes.slice(p, p + 4)) === 'MTrk';
    const vlq = () => { let v = 0; for (let i = 0; i < 4; i++) { const x = bytes[q++]; v = (v << 7) | (x & 127); if (x < 128) break; } return v; };
    while (isTrack && q < end) {
      tick += vlq();
      const at = scale(tick);
      let s = bytes[q];
      if (s & 0x80) q++; else s = status;
      if (s === 0xf0 || s === 0xf7) { q += vlq(); continue; }
      if (s === 0xff) {
        const type = bytes[q++], n = vlq();
        if (type === 0x51 && n === 3) tempos.push({ tick: at, value: Math.round(60e6 / ((bytes[q] << 16) | (bytes[q + 1] << 8) | bytes[q + 2])) });
        if (type === 0x58 && n >= 2) { const b = signatureByte(bytes[q], bytes[q + 1]); if (beat === null) beat = b ?? 0x13; else if (b !== beat) changes++; }
        q += n;
        continue;
      }
      status = s;
      const hi = s >> 4, ch = s & 15, a = bytes[q], b = bytes[q + 1];
      q += hi === 0xc || hi === 0xd ? 1 : 2;
      ticks = Math.max(ticks, at);
      const list = lanes.get(ch) ?? lanes.set(ch, []).get(ch);
      if (hi === 8 || hi === 9) {
        const key = `${ch}:${a}`, was = open.get(key);
        if (was) { was.length = Math.max(1, at - was.tick); open.delete(key); }
        if (hi === 9 && b) { const n = { tick: at, kind: 'note', note: a, velocity: b, length: 1 }; list.push(n); open.set(key, n); }
      } else if (hi === 0xe) list.push({ tick: at, kind: 'bend', value: a | (b << 7) });
      else if (hi === 0xd) list.push({ tick: at, kind: 'pressure', value: a });
      else if (hi === 0xa) list.push({ tick: at, kind: 'key', note: a, value: b });
      else if (hi === 0xc) { const bank = banks.get(ch) ?? 0; if (a < 100) list.push({ tick: at, kind: 'program', bank: bank >> 1, value: a + 100 * (bank & 1) }); else dropped++; }
      else if (hi === 0xb && a === 32) banks.set(ch, b & 3);
      else if (hi === 0xb && a !== 0 && a < 0x66) list.push({ tick: at, kind: 'control', control: a, value: b });
    }
    p = end;
  }
  for (const n of open.values()) n.length = Math.max(1, ticks - n.tick);
  for (const [ch, l] of lanes) if (!l.length) lanes.delete(ch);
  tempos.sort((a, b) => a.tick - b.tick);
  const clamp = (v) => Math.max(40, Math.min(240, v)) - SLOWEST;
  return { lanes, beat: beat ?? 0x13, changes, tempo: clamp(tempos[0]?.value ?? 120), tempos: tempos.map((t) => ({ ...t, value: clamp(t.value) })), ticks, dropped };
}
/** A time signature as the unit keeps it, or null when it has none like that. */
export function signatureByte(top, power) {
  const most = { 2: 9, 3: 16, 4: 16 }[power];
  if (power === 1 && top <= 4) return 0x10 | (2 * top - 1); // halves as quarters
  return most && top >= 1 && top <= most ? ((power - 1) << 4) | (top - 1) : null;
}
/** A song made from a MIDI file: each channel is a track, sounding as the song's settings say; the changes of the tempo stay. */
export function songFromSmf(bytes, own) {
  const ppq = quarter(own.settings[BEAT]), r = readSmf(bytes, ppq);
  if (!r || ![...r.lanes.values()].some((l) => l.some((e) => e.kind === 'note'))) return null;
  const len = barTicks(r.beat, ppq), bars = Math.max(1, Math.min(MAX_BARS, Math.ceil(r.ticks / len)));
  const settings = Uint8Array.from(own.settings), tracks = Array.from({ length: TRACKS + 1 }, () => EMPTY);
  settings[BEAT] = (settings[BEAT] & 0x80) | r.beat; settings[TEMPO] = r.tempo; settings[262] = r.tempos.length > 1 ? 1 : 0;
  [...r.lanes].sort((a, b) => a[0] - b[0]).forEach(([ch, l], t) => { settings[t] = ch; tracks[t] = encodeList(l, r.beat, bars, ppq); });
  tracks[16] = encodeList(r.tempos.length > 1 ? r.tempos.map((t) => ({ tick: t.tick, kind: 'control', control: TEMPO_CC, value: t.value })) : [], r.beat, bars, ppq);
  return { song: { settings, tracks }, bars, changes: r.changes, lost: r.dropped, cut: r.ticks > bars * len };
}
/** A pattern made from a MIDI file: all channels in one. */
export function patternFromSmf(bytes, own) {
  const ppq = quarter(own.beat), r = readSmf(bytes, ppq);
  const all = r ? [...r.lanes.values()].flat().sort((a, b) => a.tick - b.tick) : [];
  if (!all.some((e) => e.kind === 'note')) return null;
  const len = barTicks(r.beat, ppq), bars = Math.max(1, Math.min(99, Math.ceil(r.ticks / len)));
  return { pattern: { beat: (own.beat & 0x80) | r.beat, bars, events: encodeList(all, r.beat, bars, ppq) }, bars, changes: r.changes, lost: r.dropped, cut: r.ticks > bars * len };
}
export const emptyMemory = (settings) => ({ songs: Array.from({ length: SONGS }, (_, s) => ({ settings: Uint8Array.from(settings(s)), tracks: Array.from({ length: TRACKS + 1 }, () => EMPTY) })), patterns: Array.from({ length: PATTERNS }, () => ({ beat: 0x13, bars: 1, events: EMPTY })) });
export { EMPTY };
