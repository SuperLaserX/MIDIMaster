// Yamaha W7: the files of its disks (docs/devices/yamaha-w7.md): all data (.A1A), voices (.A1V), one song (.A1Q), a song with voices
// (.A1S). They hold the notes of the songs, which the W7 does not send over MIDI. Read from files that its own program wrote and took.
// No DOM.
import * as F from './yamaha-w7-format.js';
import { BytesSource } from '../../core/disk/source.js';
import { FatVolume, isFatBootSector } from '../../core/disk/fat.js';
import { fromHfe, isHfe } from '../../core/disk/hfe.js';
import { buildFloppy } from '../../core/disk/fatwrite.js';
import { writeSmf, isSmf } from '../../core/midi/smf.js';

export const PPQ = 96, SONGS = 16, TRACKS = 16, TEMPO_TRACK = 16, METER_TRACK = 17, LISTS = 18;
const BLOCK = 0x80, SONG_HEAD = 0x180, CLUSTER = 0x400, VOICES = 128, KIT_FILE = 0x312, VOICE_PART = 0x80, NAMES = VOICES * 16;
const DRUMS_AT = VOICE_PART + VOICES * 256, SYSTEM_AT = DRUMS_AT + 2 * KIT_FILE, TONES_AT = 0x8700, SYSTEM_BYTES = 88;
export const KINDS = { ALL: { ext: 'A1A', label: 'All data' }, VCE: { ext: 'A1V', label: 'Voices' }, SNG: { ext: 'A1Q', label: 'Song' }, SV: { ext: 'A1S', label: 'Song with voices' } };
const tag = (b, at = 0) => String.fromCharCode(...b.subarray(at, at + 16)), w = (b, o) => (b[o] << 8) | b[o + 1], up = (n, k) => Math.ceil(n / k) * k;
const is = (b, at, id) => tag(b, at) === `#A0147${id}  v1.00`, head = (b, at, id) => { for (let i = 0; i < 16; i++) b[at + i] = `#A0147${id}  v1.00`.charCodeAt(i); };

// ------------------------------------------------------------------ containers
/** Which kind of file it is, or null. A song file with a voice block behind the song is a song with voices. */
export function kindOf(b) {
  if (!b || b.length < SONG_HEAD) return null;
  if (is(b, 0, 'ALL')) return 'ALL'; if (is(b, 0, 'VCE')) return 'VCE';
  return is(b, 0, 'SNG') ? (is(b, songEnd(b, 0), 'VCE') ? 'SV' : 'SNG') : null;
}
const blocksAt = (b, at, i) => w(b, at + 0x10 + 2 * i);
function songEnd(b, at) { let n = 0; for (let i = 0; i < LISTS; i++) n += blocksAt(b, at, i); return at + SONG_HEAD + n * BLOCK; }
/** The five settings that a song keeps in other places than the unit's working memory has them. */
const MOVED = [[0x77, 0x0d], [0x73, 0x0f], [0x74, 0x11], [0x75, 0x4e], [0x76, 0x4f]], SHORT = 0x70;
export function multiFromFile(b) {
  const d = new Uint8Array(F.SIZE.multi); d.set(b.subarray(0, SHORT)); d.set(b.subarray(SHORT, SHORT + 160), F.SONG);
  for (const [to, from] of MOVED) d[to] = b[from]; d[0x78] = b[0x0a]; d[0x79] = b[0x0b]; return d;
}
export function multiToFile(d) {
  const b = new Uint8Array(SHORT + 160); b.set(d.subarray(0, SHORT)); b.set(d.subarray(F.SONG, F.SONG + 160), SHORT); for (const [from, to] of MOVED) b[to] = d[from]; return b;
}
function readSong(b, at) {
  const lists = []; let p = at + SONG_HEAD;
  for (let i = 0; i < LISTS; i++) { const n = blocksAt(b, at, i) * BLOCK; lists.push(n ? b.slice(p, p + n) : null); p += n; }
  if (p > b.length) throw new Error('The file ends inside a song.');
  return { multi: multiFromFile(b.subarray(at + 0x70, at + SONG_HEAD)), lists };
}
function songBytes(s, tail = 0) {
  const out = new Uint8Array(SONG_HEAD + s.lists.reduce((n, l) => n + (l?.length ?? 0), 0)); head(out, 0, 'SNG'); let p = SONG_HEAD;
  s.lists.forEach((l, i) => { const n = (l?.length ?? 0) / BLOCK; out[0x10 + 2 * i] = n >> 8; out[0x11 + 2 * i] = n & 255; if (l) { out.set(l, p); p += l.length; } });
  out[0x10 + 2 * LISTS + 1] = tail; out.set(multiToFile(s.multi), 0x70); return out;
}
/** A drum voice has two bytes more behind its common part and one more behind each key in a file. */
function kitFrom(b) { const d = new Uint8Array(F.SIZE.drum); d.set(b.subarray(0, F.KIT)); for (let i = 0; i < F.KEYS; i++) d.set(b.subarray(F.KIT + 2 + 10 * i, F.KIT + 11 + 10 * i), F.keyAt(i)); return d; }
function kitTo(d) { const b = new Uint8Array(KIT_FILE); b.set(d.subarray(0, F.KIT)); for (let i = 0; i < F.KEYS; i++) b.set(d.subarray(F.keyAt(i), F.keyAt(i) + F.KEY), F.KIT + 2 + 10 * i); return b; }
const inMap = (map) => Array.from({ length: 128 }, (_, i) => i).filter((i) => map[i >> 3] & (1 << (i & 7)));
function readVoices(b, at, names) {
  const o = at + (names ? NAMES : 0), map = b.slice(at + 0x10, at + 0x20), nos = inMap(map), end = o + TONES_AT + nos.length * BLOCK;
  if (end > b.length) throw new Error('The file ends inside the voices.');
  return { end, map, voices: Array.from({ length: VOICES }, (_, i) => b.slice(o + VOICE_PART + 256 * i, o + VOICE_PART + 256 * (i + 1))), drums: [0, 1].map((i) => kitFrom(b.subarray(o + DRUMS_AT + KIT_FILE * i))),
    tones: nos.map((no, i) => ({ no, data: b.slice(o + TONES_AT + i * BLOCK, o + TONES_AT + i * BLOCK + F.SIZE.tone) })), system: names ? null : b.slice(o + SYSTEM_AT, o + SYSTEM_AT + SYSTEM_BYTES) };
}
function voiceBytes(v, names, system = null) {
  const o = names ? NAMES : 0, b = new Uint8Array(o + TONES_AT + v.tones.length * BLOCK); head(b, 0, 'VCE'); b.set(v.map, 0x10);
  v.voices.forEach((d, i) => { b.set(d, o + VOICE_PART + 256 * i); if (names) b.set(d.subarray(0, 16), VOICE_PART + 16 * i); }); v.drums.forEach((d, i) => b.set(kitTo(d), o + DRUMS_AT + KIT_FILE * i));
  v.tones.forEach((t, i) => b.set(t.data, o + TONES_AT + i * BLOCK)); if (system) b.set(system, o + SYSTEM_AT); return b;
}
/** A W7 file: { kind, songs: [{ no, multi, lists }], voices, drums, tones, map, system }. */
export function readFile(b) {
  const kind = kindOf(b); if (!kind) throw new Error('This is not a file of the W7.');
  if (kind === 'SNG') return { kind, songs: [{ no: 0, ...readSong(b, 0) }] };
  if (kind === 'VCE') return { kind, songs: [], ...readVoices(b, 0, true) };
  if (kind === 'SV') return { kind, songs: [{ no: 0, ...readSong(b, 0) }], ...readVoices(b, songEnd(b, 0), false) };
  const v = readVoices(b, SONG_HEAD, false), songs = []; let at = v.end;
  for (let no = 0; no < SONGS; no++) { if (!is(b, at, 'SNG')) throw new Error(`Song ${no + 1} is not in the file.`); songs.push({ no, ...readSong(b, at) }); at = songEnd(b, at); }
  return { kind, songs, ...v, system: b.slice(0x80, 0x80 + SYSTEM_BYTES) };
}
/** The file again; what was not changed keeps its bytes. */
export function writeFile(f) {
  const parts = f.kind === 'SNG' ? [songBytes(f.songs[0])] : f.kind === 'VCE' ? [voiceBytes(f, true)] : f.kind === 'SV' ? [songBytes(f.songs[0], 2 + f.tones.length), voiceBytes(f, false, f.system)] : null;
  if (!parts) { const top = new Uint8Array(SONG_HEAD); head(top, 0, 'ALL'); top.set(f.system, 0x80); return pad([top, voiceBytes(f, false), ...f.songs.map((s) => songBytes(s))]); }
  return pad(parts);
}
function pad(parts) { const out = new Uint8Array(up(parts.reduce((n, x) => n + x.length, 0), CLUSTER)); let p = 0; for (const x of parts) { out.set(x, p); p += x.length; } return out; }

/** What a file holds as the messages of a dump, so that the Branch Library and the Head Library take it. */
export function messagesOf(f, ctx = {}) {
  const out = []; if (f.system) out.push(F.dumpMsg(ctx, 'system', 0, 0, f.system.subarray(0, F.SIZE.system)));
  if (f.voices) { if (f.tones.length) out.push(F.dumpMsg(ctx, 'map', 0, 0, f.map)); for (const t of f.tones) out.push(F.dumpMsg(ctx, 'tone', F.TONE_BANK, t.no, t.data)); f.voices.forEach((d, i) => out.push(F.dumpMsg(ctx, 'voice', 3, i, d))); f.drums.forEach((d, i) => out.push(F.dumpMsg(ctx, 'drum', 3, i, d))); }
  for (const s of f.songs) if (hasNotes(s) || f.kind !== 'ALL') out.push(F.dumpMsg(ctx, 'multi', F.EDIT, 0, s.multi));
  return out;
}

// ------------------------------------------------------------------ songs
// A track: F0 number, events, F2, then zeros to a multiple of 80h. Waits: 80 | n (to 31), A0 | n >> 7, n & 127 (to 4095). A note: its length, note,
// velocity; the length is C0 | n (to 15), D0 | n >> 7, n & 127 (to 2047) or E0 | n >> 14, two bytes (to 65535). In the list of meters C0 | n >> 7, n & 127 counts bars.
export const hasNotes = (s) => s.lists.slice(0, TRACKS).some((l) => l);
export const channelOf = (s, t) => s.multi[0x60 + t] & 15;
/** The events of a list: [{ tick, type, ... }]; tick counts bars in the list of meters. */
export function events(l) {
  const out = []; if (!l) return out;
  let p = l[0] === 0xf0 ? 2 : 0, tick = 0; const end = l.length;
  while (p < end) {
    const s = l[p++];
    if (s === 0xf2) return out;
    if (s >= 0x80 && s < 0xa0) tick += s & 31; else if (s >= 0xa0 && s < 0xc0) tick += ((s & 31) << 7) | l[p++];
    else if (s >= 0xc0 && s < 0xf0) { const gate = s < 0xd0 ? s & 15 : s < 0xe0 ? ((s & 15) << 7) | l[p++] : ((s & 15) << 14) | (l[p++] << 7) | l[p++]; out.push({ tick, type: 'note', gate, note: l[p++], velocity: l[p++] }); }
    else if (s === 0xf5) out.push({ tick, type: 'tempo', tempo: (l[p++] | (l[p++] << 7)) / 10 });
    else if (s === 0xf6) { const a = [0xf0]; while (p < end && l[p] < 0x80) a.push(l[p++]); if (l[p] === 0xf7) p++; out.push({ tick, type: 'msg', bytes: [...a, 0xf7] }); }
    else if (s === 0xfa || s === 0xfb) out.push({ tick, type: 'msg', bytes: [s === 0xfa ? 0xa0 : 0xb0, l[p++], l[p++]] });
    else if (s === 0xfc) { const [bank, msb, lsb, no] = [l[p++], l[p++], l[p++], l[p++]]; if (bank) out.push({ tick, type: 'msg', bytes: [0xb0, 0, msb] }, { tick, type: 'msg', bytes: [0xb0, 32, lsb] }); out.push({ tick, type: 'msg', bytes: [0xc0, no] }); }
    else if (s === 0xfd) out.push({ tick, type: 'msg', bytes: [0xd0, l[p++]] }); else if (s === 0xfe) out.push({ tick, type: 'msg', bytes: [0xe0, l[p++], l[p++]] });
    // other bytes are single marks, which the unit's own program passes over too
  }
  throw new Error('A track has no end mark.');
}
export function meters(l) {
  const out = []; let bar = 0; if (!l) return out;
  for (let p = 2; p < l.length && l[p] !== 0xf2;) { const s = l[p++]; if (s === 0xf7) { const v = l[p++], e = { bar, num: (v >> 3) + 1, den: 16 / (v & 7) }; if (out.at(-1)?.bar === bar) out.pop(); out.push(e); } else if (s >= 0xc0 && s < 0xe0) bar += ((s & 31) << 7) | l[p++]; }
  return out;
}
const ticksOf = (m) => (PPQ * 4 * m.num) / m.den;
/** The meters with their places in ticks. */
const metersAt = (l) => { let tick = 0, last = null; return meters(l).map((m) => { tick += last ? (m.bar - last.bar) * ticksOf(last) : m.bar * PPQ * 4; last = m; return { ...m, tick }; }); };
export const tempoOf = (s) => (s.multi[0x0a] << 8) | s.multi[0x0b];
/** A song in numbers: { name, tempo, tracks, notes, seconds }. */
export function about(s) {
  const lists = s.lists.slice(0, TRACKS).map(events), ends = lists.flatMap((l) => l.map((e) => e.tick + (e.gate ?? 0))), end = ends.reduce((a, b) => Math.max(a, b), 0);
  let sec = 0, at = 0, t = tempoOf(s) || 120; for (const e of events(s.lists[TEMPO_TRACK])) { if (e.tick >= end) break; sec += ((e.tick - at) * 60) / PPQ / t; at = e.tick; t = e.tempo || t; }
  return { name: F.nameOf(s.multi).trim(), tempo: tempoOf(s), tracks: s.lists.slice(0, TRACKS).filter(Boolean).length, notes: lists.reduce((n, l) => n + l.filter((e) => e.type === 'note').length, 0), seconds: sec + ((end - at) * 60) / PPQ / t };
}
const usec = (bpm) => Math.round(6e7 / bpm);
/** A song as a Standard MIDI File: tempo and meter first, then a track for each of the song's, on the channel that it plays. (The unit's own MIDI files
 *  have the number of the track as the channel.) */
export function songToMidi(s) {
  const lead = [], first = usec(tempoOf(s) || 120); let tempo = first;
  for (const e of events(s.lists[TEMPO_TRACK])) { const t = usec(e.tempo || 120); if (e.tick === 0) tempo = t; else lead.push({ tick: e.tick, bytes: [0xff, 0x51, 3, t >> 16, (t >> 8) & 255, t & 255] }); }
  const m = metersAt(s.lists[METER_TRACK]); if (m[0]?.tick !== 0) m.unshift({ tick: 0, num: 4, den: 4 });
  for (const e of m) lead.push({ tick: e.tick, bytes: [0xff, 0x58, 4, e.num, Math.log2(e.den), 24, 8] });
  const tracks = [{ name: F.nameOf(s.multi).trim() || 'Song', events: lead }];
  s.lists.slice(0, TRACKS).forEach((l, t) => {
    if (!l) return; const ch = channelOf(s, t), out = [];
    for (const e of events(l)) {
      if (e.type === 'note') { out.push({ tick: e.tick, bytes: [0x90 | ch, e.note, e.velocity] }, { tick: e.tick + Math.max(1, e.gate), off: true, bytes: [0x80 | ch, e.note, 64] }); }
      else if (e.type === 'msg') out.push({ tick: e.tick, bytes: e.bytes[0] === 0xf0 ? [0xf0, ...vlq(e.bytes.length - 1), ...e.bytes.slice(1)] : [e.bytes[0] | ch, ...e.bytes.slice(1)] });
    }
    // an end before a start at the same place, so that a repeated note sounds
    tracks.push({ name: `Track ${t + 1}`, events: out.map((e, i) => [e, i]).sort(([a, i], [b, j]) => a.tick - b.tick || !!b.off - !!a.off || i - j).map(([e]) => e) });
  });
  return writeSmf({ ppq: PPQ, tempo, tracks });
}
const vlq = (v) => { const out = [v & 127]; while ((v >>= 7)) out.unshift((v & 127) | 128); return out; };

function readSmf(b) {
  if (!isSmf(b)) throw new Error('This is not a MIDI file.');
  const u32 = (p) => b[p] * 0x1000000 + (b[p + 1] << 16) + w(b, p + 2), format = w(b, 8), division = w(b, 12), tracks = []; let p = 8 + u32(4);
  if (format === 2) throw new Error('A MIDI file of format 2 (separate patterns) is not a song.'); if (division & 0x8000 || !division) throw new Error('This MIDI file counts in film frames, not in beats.');
  for (let t = 0; t < w(b, 10) && p + 8 <= b.length; t++) {
    const ours = tag(b, p).startsWith('MTrk'), end = Math.min(b.length, p + 8 + u32(p + 4)), list = []; let q = p + 8, status = 0, at = 0;
    const len = () => { let v = 0, x; do { x = b[q++]; v = v * 128 + (x & 127); } while (x & 128 && q < end); return v; };
    while (ours && q < end) {
      at += len(); const tick = Math.round((at * PPQ) / division); let s = b[q]; if (s & 128) q++; else s = status;
      if (s === 0xff) { const meta = b[q++], n = len(); if (meta === 0x2f) break; list.push({ tick, meta, data: b.slice(q, q + n) }); q += n; }
      else if (s >= 0xf0) { const n = len(); if (s === 0xf0) list.push({ tick, bytes: [0xf0, ...b.subarray(q, q + n)] }); q += n; }
      else if (s & 128) { status = s; const n = (s & 0xe0) === 0xc0 ? 1 : 2; list.push({ tick, bytes: [s, ...b.subarray(q, q + n)] }); q += n; } else throw new Error('This MIDI file is damaged.');
    }
    if (ours) tracks.push(list); p = end;
  }
  return tracks;
}
const wait = (out, n) => { let left = n; while (left > 4095) { out.push(0xbf, 127); left -= 4095; } if (left > 31) out.push(0xa0 | (left >> 7), left & 127); else if (left) out.push(0x80 | left); };
const length = (n) => (n < 16 && n ? [0xc0 | n] : n < 2048 && n ? [0xd0 | (n >> 7), n & 127] : [0xe0 | (n >> 14), (n >> 7) & 127, n & 127]);
const LONGEST = 0xffff; // the unit counts the length of a note in 16 bits
function closed(no, body) { const out = new Uint8Array(up(body.length + 3, BLOCK)); out[0] = 0xf0; out[1] = no; out.set(body, 2); out[body.length + 2] = 0xf2; return out; }
/** A list of events as the unit writes it; null when it holds nothing. */
function track(no, list) {
  const out = [], open = new Map(), done = []; let bank = null;
  for (const { tick, bytes } of list) {
    const [s, a, b] = bytes, hi = s & 0xf0;
    if (hi === 0x90 && b) { const e = { tick, note: a, velocity: b, gate: 0 }; done.push(e); open.set(a, [...(open.get(a) ?? []), e]); }
    else if (hi === 0x80 || hi === 0x90) { const e = open.get(a)?.shift(); if (e) e.gate = Math.max(1, Math.min(LONGEST, tick - e.tick)); }
    else if (hi === 0xb0 && (a === 0 || a === 32)) { bank ??= [0, 0]; bank[a ? 1 : 0] = b; }
    else if (hi === 0xc0) done.push({ tick, raw: [0xfc, bank ? 1 : 0, ...(bank ?? [0, 0]), a] }); else if (hi === 0xa0) done.push({ tick, raw: [0xfa, a, b] }); else if (hi === 0xb0) done.push({ tick, raw: [0xfb, a, b] });
    else if (hi === 0xd0) done.push({ tick, raw: [0xfd, a] }); else if (hi === 0xe0) done.push({ tick, raw: [0xfe, a, b] });
    else if (s === 0xf0) { const x = bytes.slice(1), n = x.findIndex((v) => v > 127); done.push({ tick, raw: [0xf6, ...(n < 0 ? x : x.slice(0, n)), 0xf7] }); }
  }
  const last = list.at(-1)?.tick ?? 0; for (const l of open.values()) for (const e of l) e.gate = Math.max(1, Math.min(LONGEST, last - e.tick)); // a note without an end
  let at = 0; for (const e of done) { wait(out, e.tick - at); at = e.tick; if (e.raw) out.push(...e.raw); else out.push(...length(e.gate), e.note, e.velocity); }
  return done.length ? closed(no, out) : null;
}
/** The notes of a MIDI file as a song: { song, report }. `multi`: the setup that the song gets; the channels of the tracks and the tempo come from the file. */
export function midiToSong(bytes, multi, name = null) {
  const all = readSmf(bytes), report = [], isCh = (e) => e.bytes && e.bytes[0] < 0xf0, d = Uint8Array.from(multi), lists = new Array(LISTS).fill(null);
  let src = all.filter((l) => l.some(isCh)); if (!src.length) throw new Error('This MIDI file has no notes.');
  if (src.length === 1 && new Set(src[0].filter(isCh).map((e) => e.bytes[0] & 15)).size > 1) src = Array.from({ length: 16 }, (_, ch) => src[0].filter((e) => e.bytes && (isCh(e) ? (e.bytes[0] & 15) === ch : ch === 0)));
  if (src.length > TRACKS) { report.push(`The file has ${src.length} tracks and the W7 has 16: the last ${src.length - TRACKS} are left out.`); src.length = TRACKS; }
  src.forEach((l, t) => {
    const own = l.filter((e) => e.bytes), chs = [...new Set(own.filter(isCh).map((e) => e.bytes[0] & 15))]; lists[t] = track(t, own); if (!chs.length) return;
    if (chs.length > 1) report.push(`Track ${t + 1} uses ${chs.length} channels: all of it now plays on channel ${chs[0] + 1}.`); d[0x60 + t] = 0x30 | chs[0];
  });
  const metas = all.flat().filter((e) => e.meta !== undefined).sort((a, b) => a.tick - b.tick), tempi = metas.filter((e) => e.meta === 0x51 && e.data.length === 3).map((e) => ({ tick: e.tick, bpm: 6e7 / ((e.data[0] << 16) | w(e.data, 1)) }));
  const fit = (bpm) => { const v = Math.max(30, Math.min(250, bpm)); if (Math.abs(v - bpm) > 0.05) report.push(`Tempo ${bpm.toFixed(1)} is now ${v}: the W7 plays 30 to 250.`); return Math.round(v * 10); };
  const start = tempi.filter((e) => e.tick === 0).at(-1), first = start ? fit(start.bpm) : 1200, t0 = Math.round(first / 10), body = []; let at = 0;
  d[0x0a] = d[0x78] = t0 >> 8; d[0x0b] = d[0x79] = t0 & 255; const put = (v) => body.push(0xf5, v & 127, v >> 7); if (first % 10) put(first);
  for (const e of tempi) { if (!e.tick) continue; wait(body, e.tick - at); at = e.tick; put(fit(e.bpm)); } if (body.length) lists[TEMPO_TRACK] = closed(0x1a, body);
  const bars = []; let bar = 0, tick = 0, now = { num: 4, den: 4 };
  for (const e of metas) {
    if (e.meta !== 0x58 || e.data.length < 2) continue; let num = e.data[0], den = 1 << e.data[1]; if (den === 2 && num <= 8) { num *= 2; den = 4; }
    if (![4, 8, 16].includes(den) || num < 1 || num > 16) { report.push(`Meter ${e.data[0]}/${1 << e.data[1]} is left out: the W7 does not have it.`); continue; }
    const n = (e.tick - tick) / ticksOf(now), k = Math.round(n); if (k !== n) report.push(`Meter ${num}/${den} started inside a bar: it is now at bar ${bar + k + 1}.`);
    bar += k; tick += k * ticksOf(now); now = { num, den }; if (bars.at(-1)?.bar === bar) bars.pop(); bars.push({ bar, ...now });
  }
  if (bars.length && !(bars.length === 1 && bars[0].bar === 0 && bars[0].num === 4 && bars[0].den === 4)) { const b = []; let last = 0; for (const m of bars) { let n = m.bar - last; while (n > 0) { const k = Math.min(n, 4095); b.push(0xc0 | (k >> 7), k & 127); n -= k; } last = m.bar; b.push(0xf7, ((m.num - 1) << 3) | (16 / m.den)); } lists[METER_TRACK] = closed(0x20, b); }
  if (name !== null) F.setName(d, name);
  return { song: { no: 0, multi: d, lists }, report };
}

// ------------------------------------------------------------------ disks
const hfe = (n, gap, rate) => ({ name: 'the W7', tracks: 80, sides: 2, sectors: Array.from({ length: n }, (_, i) => [i + 1, 512]), order: Array.from({ length: n }, (_, i) => i + 1), rate, gap: [80, gap], drive: n === 9 ? 1 : 0 });
export const DISKS = [hfe(9, 80, 250), hfe(18, 84, 500)];
/** Files or disk images as W7 files: [{ name, f }]. others: the names of what is not of the W7. */
export async function openFiles(list) {
  const out = [], others = [];
  const add = (name, bytes) => { if (kindOf(bytes)) out.push({ name: name.replace(/^.*[\\/]/, ''), f: readFile(bytes) }); else if (isSmf(bytes)) out.push({ name, midi: bytes }); else others.push(name); };
  for (const { name, bytes } of list) {
    let raw = bytes;
    if (isHfe(raw)) { const [r] = DISKS.map((l) => { try { return fromHfe(bytes, l); } catch { return null; } }).filter(Boolean); if (!r) throw new Error(`${name} does not hold a PC disk of 720 KB or 1.44 MB.`); if (r.bad.length) throw new Error(`${name}: ${r.bad.length} sectors cannot be read.`); raw = r.bytes; }
    if (!isFatBootSector(raw.subarray(0, 512)) || kindOf(raw)) { add(name, raw); continue; }
    const src = new BytesSource(raw), vol = await FatVolume.open(src);
    for await (const { path, entry } of vol.walk()) add(path, await vol.fileSource(entry).read(0, entry.size));
  }
  return { files: out, others };
}
/** A disk that the W7 loads from. files: [{ name, bytes }]. */
export const diskImage = (files) => buildFloppy(files, files.reduce((n, x) => n + up(x.bytes.length, CLUSTER), 0) > 700000 ? '1440' : '720');
export const diskName = (name, ext, used = []) => { const base = name.toUpperCase().replace(/\.[^.]*$/, '').replace(/[^A-Z0-9_-]/g, '_').slice(0, 8) || 'SONG'; let n = `${base}.${ext}`, i = 1; while (used.includes(n)) { const k = `_${++i}`; n = `${base.slice(0, 8 - k.length)}${k}.${ext}`; } return n; };
