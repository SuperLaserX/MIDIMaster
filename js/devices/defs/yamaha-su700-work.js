// Yamaha SU700: what is open in the editor (one disk of up to 20 songs with their samples) and what its pages do with it. No screens here:
// tests/yamaha-su700.test.js. An opened disk is never changed: every save is a new image or a new set of images.
//
// ws = { name, songs: [20 x item | null], others: [{ name, bytes, date }] (files the editor does not know), list: what
//   the disk's list of songs said }
// item = { no, name, song (yamaha-su700-files.js), samples: [40 x sample | null] (yamaha-su700-samples.js) }

import * as F from './yamaha-su700-files.js';
import * as SMP from './yamaha-su700-samples.js';
import * as U from './yamaha-item-undo.js';
import { EFFECTS, setEffect, SLOT } from './yamaha-su700-params.js';
import { FLOPPY_FORMATS, floppyRoom, floppyUse, buildFloppy } from '../../core/disk/fatwrite.js';

const { T, V, C, FN, SEQ } = F;
const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const n2 = (v) => String(v).padStart(2, '0');
export const newWork = () => ({ name: '', songs: Array(F.SONGS).fill(null), others: [], list: null });
export const songsOf = (ws) => ws.songs.filter(Boolean);
export const itemLabel = (x) => `${n2(x.no + 1)} ${x.name}`;
export const freeNo = (ws) => ws.songs.findIndex((x) => !x);

// ---- A new song -------------------------------------------------------------------------------------------------------
const START_EFFECTS = [15, 35, 38]; // amp simulator, delay, hall
function newEffects() {
  const b = new Uint8Array(F.FX);
  F.effectOf(b, 1).set([3, 0x40, 0x40, 0x40, 0, 0x40, 0x7f, 0x40, 0x40, 0x36, 0x0c, 1]);
  F.effectOf(b, 2).set([3, 0, 0, 0, 0, 0x40, 0x4d, 0x40, 0x40, 0x36, 0x0c, 1]);
  for (let t = 0; t < F.TRACKS; t++) F.effectOf(b, t + F.FIRST_TRACK).set([3, 0, 0, 0, 0, 0x40, 0x64, 0x40, 0x40, 0x36, 0x0c, 1]);
  START_EFFECTS.forEach((type, s) => { const x = F.slotOf(b, s); x[0] = 0x2b; x[2] = 4; setEffect(x, type); x[SLOT.level] = 100; x[SLOT.pan] = 64; });
  return b;
}
export function newSong(no) {
  const common = new Uint8Array(F.COMMON), scene = new Uint8Array(F.SCENE), v = view(common);
  v.setUint16(0, 1200); common[C.beats[0]] = 4; common[C.unit[0]] = 0x18;
  common.fill(255, C.markers[0], C.mtc[0]); common.set(F.DEFAULT_CONTROLS, C.controls[0]);
  for (let t = 0; t < F.TRACKS; t++) scene[t * F.STATE] = 255;
  const list = (type, track) => ({ type, track, events: [], end: null, raw: null });
  return { no, name: F.songFile(no), samples: Array(F.TRACKS).fill(null),
    song: { common, tracks: Array.from({ length: F.TRACKS }, () => F.emptyTrack()), scenes: [scene, ...Array(7).fill(null)], effects: [newEffects(), ...Array(7).fill(null)], used: Array(8).fill(0),
      seq: [list(SEQ.conductor, 0), list(SEQ.master, 1), list(SEQ.audio, 2)] } };
}

// ---- Song settings ----------------------------------------------------------------------------------------------------
export const tempoOf = (item) => F.get(item.song.common, C.tempo) / 10;
export const setTempo = (item, bpm) => F.set(item.song.common, C.tempo, Math.round(bpm * 10));
/** Time signatures 1/4 to 4/4: a song starts in 4/4, each change is an event of the conductor's list. [{ pos (sixteenths), beats }] */
export const metersOf = (item) => controlList(item, 'meter').events.filter((e) => e.fn === FN.meter).map((e) => ({ pos: e.pos, beats: e.value >> 8 }));
export function setMeters(item, list) {
  const l = controlList(item, 'meter'), at = new Map(list.map((e) => [e.pos, e.beats]));
  setEvents(item, l, [...l.events.filter((e) => e.fn !== FN.meter), ...[...at].map(([pos, beats]) => ({ pos, tick: 0, fn: FN.meter, value: (beats << 8) | 4 }))]);
}
/** Where a sixteenth stands: { measure, beat, sixteenth }, all from 0; and the sixteenth a measure starts at. */
export function placeOf(item, pos) {
  let measure = 0, at = 0, len = 16;
  for (const e of [...metersOf(item).sort((a, b) => a.pos - b.pos), { pos: Infinity }]) {
    const end = Math.min(e.pos, pos), n = Math.floor((end - at) / len);
    if (pos < e.pos) { const r = pos - at - n * len; return { measure: measure + n, beat: r >> 2, sixteenth: r & 3 }; }
    measure += Math.ceil((e.pos - at) / len); at = e.pos; len = e.beats * 4;
  }
  return { measure, beat: 0, sixteenth: 0 };
}
export function measureStart(item, measure) {
  let m = 0, at = 0, len = 16;
  for (const e of metersOf(item).sort((a, b) => a.pos - b.pos)) { const n = Math.ceil((e.pos - at) / len); if (measure < m + n) break; m += n; at = e.pos; len = e.beats * 4; }
  return at + (measure - m) * len;
}
export const markerOf = (item, i) => { const v = view(item.song.common).getUint16(C.markers[0] + i * 2); return v === 0xffff ? null : v; };
export const setMarker = (item, i, at) => view(item.song.common).setUint16(C.markers[0] + i * 2, at ?? 0xffff);

// ---- Samples on tracks ------------------------------------------------------------------------------------------------
export const defaultSampleName = (no, t) => `S${n2(no + 1)}${F.trackName(t)}`;
const namesOf = (ws, but = null) => new Set(songsOf(ws).flatMap((x) => x.song.tracks.map((b, t) => (x === but?.item && t === but.t ? '' : F.sampleName(b)))).filter(Boolean));
/** A sample name no other track has: it is also the name of its file. */
export function freeName(ws, wanted, no, t, but = null) {
  const used = namesOf(ws, but), first = SMP.cleanName(wanted) || defaultSampleName(no, t);
  if (!used.has(first.padEnd(8)) && !used.has(first)) return first;
  if (!used.has(defaultSampleName(no, t).padEnd(8))) return defaultSampleName(no, t);
  for (let i = 1; ; i++) { const s = `${first.slice(0, 5).trimEnd()}${String(i).padStart(3, '0')}`; if (!used.has(s.padEnd(8))) return s; }
}
/** What the file of a song says about the sample of a track, from the sample itself. */
function describe(b, s) {
  F.set(b, T.stereo, s.channels.length - 1); F.set(b, T.frames, SMP.framesOf(s)); F.set(b, T.rate, s.rate); F.set(b, T.bits, s.bits === 8 ? 0x80 : 0);
  F.set(b, T.start, s.start); F.set(b, T.end, s.end);
  const loop = SMP.findLoop(s.end - s.start + 1, s.rate);
  F.set(b, T.beats, loop?.beats ?? 0); F.set(b, T.tempo, loop?.tempo ?? 0);
  return loop;
}
/** Put a sample on track t (0-39). A track that was empty gets the unit's starting values in every scene, and its lists of events. */
export function putSample(ws, item, t, sample) {
  const { song } = item, b = song.tracks[t], fresh = !F.sampleName(b), kind = F.kindOf(t);
  if (kind === 'loop' && !SMP.findLoop(sample.end - sample.start + 1, sample.rate)) throw new Error('A loop track needs a sound of 1 to 128 beats at 50 to 190 beats per minute. Put it on a CL or FR track.');
  const s = { ...sample, name: freeName(ws, sample.name, item.no, t, { item, t }) };
  F.setSampleName(b, s.name);
  const loop = describe(b, s);
  if (kind === 'loop') F.set(b, T.length, loop.beats);
  item.samples[t] = s;
  if (!fresh) return s;
  for (const scene of song.scenes) if (scene && F.isEmptyState(F.stateOf(scene, t))) F.stateOf(scene, t).set(F.initState(t));
  for (const type of F.seqTypes(t)) if (!F.seqOf(song, type, t + F.FIRST_TRACK)) F.setSeq(song, type, t + F.FIRST_TRACK, [], type === SEQ.notes ? F.get(b, T.length) * 4 : null);
  return s;
}
/** Take the sample off a track: its events and values go with it, as on the unit. */
export function clearTrack(item, t) {
  const { song } = item;
  song.tracks[t] = F.emptyTrack(); item.samples[t] = null;
  for (const scene of song.scenes) if (scene) { const s = F.stateOf(scene, t); s.fill(0); s[0] = 255; }
  song.seq = song.seq.filter((s) => s.track !== t + F.FIRST_TRACK);
}
export function renameSample(ws, item, t, name) {
  const s = freeName(ws, name, item.no, t, { item, t });
  F.setSampleName(item.song.tracks[t], s);
  if (item.samples[t]) item.samples[t].name = s;
  return s;
}
/** The part of the sample that plays; on a loop track its beats and tempo are found anew. */
export function setRange(item, t, start, end) {
  const s = item.samples[t], b = item.song.tracks[t], n = F.get(b, T.frames), from = Math.max(0, Math.min(start, n - 16)), to = Math.max(from + 15, Math.min(end, n - 1));
  if (F.kindOf(t) === 'loop' && !SMP.findLoop(to - from + 1, F.get(b, T.rate))) throw new Error('This part is too short or too long for a loop track.');
  F.set(b, T.start, from); F.set(b, T.end, to);
  if (s) { s.start = from; s.end = to; }
  const loop = SMP.findLoop(to - from + 1, F.get(b, T.rate));
  F.set(b, T.beats, loop?.beats ?? 0); F.set(b, T.tempo, loop?.tempo ?? 0);
  if (F.kindOf(t) === 'loop') F.set(b, T.length, loop.beats);
}
/** What the pages change of a song, for their undo (yamaha-item-undo.js). */
export const snapshot = (item) => U.snapshot(item);
/** Names are names of files on the disk: one that another song took in between comes back as the next free one (s says so too). */
export function putBack(ws, item, s) {
  U.putBack(item, s);
  const songs = new Set(songsOf(ws).filter((x) => x !== item).map((x) => x.name));
  let other = false;
  if (songs.has(item.name)) { item.name = Array.from({ length: F.SONGS + 1 }, (_, i) => `NEW${n2(i + 1)}`).find((n) => !songs.has(n)); other = true; }
  item.song.tracks.forEach((b, t) => { const name = F.sampleName(b); if (name && namesOf(ws, { item, t }).has(name)) { renameSample(ws, item, t, name.trimEnd()); other = true; } });
  if (other) Object.assign(s, U.snapshot(item));
}
export const usedTracks = (item) => item.song.tracks.map((b, t) => (F.sampleName(b) ? t : -1)).filter((t) => t >= 0);

// ---- Scenes -----------------------------------------------------------------------------------------------------------
/** Scene 1-8 as 0-7: stored? The first record is also the state the song starts with. */
export const hasScene = (item, s) => !!item.song.used[s];
export function copyScene(item, from, to) {
  const { song } = item;
  song.scenes[to] = Uint8Array.from(song.scenes[from]); song.effects[to] = Uint8Array.from(song.effects[from]); song.used[to] = 1;
}
export function deleteScene(item, s) { const { song } = item; song.used[s] = 0; if (s) { song.scenes[s] = null; song.effects[s] = null; } }
export const stateOf = (item, s, t) => F.stateOf(item.song.scenes[s], t);
export const valueOf = (item, s, t, key) => F.get(stateOf(item, s, t), V[key]);
export const setValue = (item, s, t, key, v) => F.set(stateOf(item, s, t), V[key], v);

// ---- Events -----------------------------------------------------------------------------------------------------------
/** The lists a track's page edits: { type, no (its number in the file) }. t: 0-39, 'master', 'audio' or 'meter'. */
export const notesList = (item, t) => F.seqOf(item.song, F.kindOf(t) === 'phrase' ? SEQ.notes : SEQ.free, t + F.FIRST_TRACK);
export const controlList = (item, t) => (t === 'meter' ? F.seqOf(item.song, SEQ.conductor, 0) : t === 'master' ? F.seqOf(item.song, SEQ.master, 1) : t === 'audio' ? F.seqOf(item.song, SEQ.audio, 2)
  : F.seqOf(item.song, { loop: SEQ.loop, phrase: SEQ.phrase, free: SEQ.free }[F.kindOf(t)], t + F.FIRST_TRACK));
export function setEvents(item, list, events, end = list.end) {
  const s = F.setSeq(item.song, list.type, list.track, events, end);
  return s;
}
export const TICKS = 256; // of a sixteenth
export const PPQ = 1024;
/** Notes of a list: { at (ticks), long, velocity }. A note that starts while the last one sounds ends it. */
export function notesOf(list) {
  const out = [];
  let open = null;
  for (const e of list?.events ?? []) {
    const at = e.pos * TICKS + e.tick;
    if (e.fn === FN.on) { if (open) open.long = Math.max(1, at - open.at); open = { at, long: 0, velocity: e.value & 127 }; out.push(open); } else if (e.fn === FN.off && open) { open.long = Math.max(1, at - open.at); open = null; }
  }
  if (open) open.long = Math.max(1, (list.end ? list.end * TICKS : open.at + TICKS) - open.at);
  return out;
}
/** Put notes in the place of a list's notes; its other events stay. */
export function setNotes(item, list, notes) {
  const sorted = [...notes].sort((a, b) => a.at - b.at), events = list.events.filter((e) => e.fn !== FN.on && e.fn !== FN.off), max = list.end ? list.end * TICKS : 0xfffe * TICKS;
  const place = (at) => ({ pos: Math.floor(at / TICKS), tick: at % TICKS });
  sorted.forEach((n, i) => {
    if (n.at >= max) return;
    const next = sorted[i + 1]?.at ?? Infinity;
    if (next === n.at) return; // two at one time: the unit plays the last
    const stop = Math.min(n.at + Math.max(1, n.long), max - 1);
    events.push({ ...place(n.at), fn: FN.on, value: Math.max(1, Math.min(127, n.velocity)) });
    if (stop < next) events.push({ ...place(Math.max(stop, n.at + 1)), fn: FN.off, value: 0 });
  });
  return setEvents(item, list, events);
}
/** The length of a track in beats. A composed loop repeats its notes after it: those behind it go. */
export function setLength(item, t, beats) {
  F.set(item.song.tracks[t], T.length, beats);
  const list = notesList(item, t);
  if (F.kindOf(t) !== 'phrase' || !list) return;
  setEvents(item, list, list.events.filter((e) => e.pos < beats * 4), beats * 4);
}
/** The last sixteenth something is recorded at. */
export const lengthOf = (item) => Math.max(0, ...item.song.seq.map((s) => s.events.at(-1)?.pos ?? 0));

// ---- The note editors (generic/groove/model.js) ------------------------------------------------------------------------
/** What the note editors open: the free tracks together, and the composed loops of the same length together: [{ key, label, tracks, beats }] */
export function noteGroups(item) {
  const used = usedTracks(item), free = used.filter((t) => F.kindOf(t) === 'free'), out = [], by = new Map();
  for (const t of used) if (F.kindOf(t) === 'phrase') { const n = F.get(item.song.tracks[t], T.length); by.set(n, [...(by.get(n) ?? []), t]); }
  for (const [n, tracks] of [...by].sort((a, b) => a[0] - b[0])) out.push({ key: `c${n}`, label: `Composed loops of ${n} beat${n === 1 ? '' : 's'}`, tracks, beats: n });
  if (free.length) out.push({ key: 'free', label: 'Free tracks', tracks: free, beats: null });
  return out;
}
export const NOTE = 60;
export function groupPattern(item, group) {
  const lists = group.tracks.map((t) => notesOf(notesList(item, t))), last = Math.max(0, ...lists.flat().map((n) => n.at + n.long));
  return { name: item.name, ppq: PPQ, timeSig: [4, 4], tempo: tempoOf(item), swing: 0.5, length: group.beats ? group.beats * PPQ : Math.max(8, Math.ceil(last / (4 * PPQ))) * 4 * PPQ,
    parts: group.tracks.map((t) => { const ch = F.get(item.song.tracks[t], T.receive); return { key: `t${t}`, label: `${F.trackName(t)} ${F.sampleName(item.song.tracks[t]).trimEnd()}`, kind: 'drum', kit: `t${t}`, channel: ch < 16 ? ch : null, sound: { label: F.sampleName(item.song.tracks[t]).trimEnd() } }; }),
    events: lists.flatMap((l, i) => l.map((n) => ({ part: `t${group.tracks[i]}`, tick: n.at, note: NOTE, vel: n.velocity, gate: n.long }))).sort((a, b) => a.tick - b.tick) };
}
export function keepGroup(item, group, p) {
  const old = groupPattern(item, group), sign = (q, key) => q.events.filter((e) => e.part === key).map((e) => [e.tick, e.vel, e.gate].join()).join(';');
  if (group.beats && p.length !== old.length) { group.beats = Math.max(1, Math.min(128, Math.round(p.length / PPQ))); for (const t of group.tracks) setLength(item, t, group.beats); }
  for (const t of group.tracks) if (sign(p, `t${t}`) !== sign(old, `t${t}`)) setNotes(item, notesList(item, t), p.events.filter((e) => e.part === `t${t}` && e.note !== undefined).map((e) => ({ at: Math.round(e.tick), long: Math.round(e.gate ?? 1), velocity: Math.round(e.vel ?? 100) })));
  if (p.tempo !== old.tempo) setTempo(item, Math.max(40, Math.min(299.9, p.tempo)));
}
/** The song as a MIDI file: a track for each track with notes; a composed loop repeats to the end of the song. */
export function toMidi(item) {
  const DIV = 8, ppq = PPQ / DIV, groups = noteGroups(item), end = Math.max(4 * PPQ, ...groups.map((x) => groupPattern(item, x).length), Math.ceil((lengthOf(item) + 1) / 16) * 4 * PPQ);
  const tracks = [{ name: item.name, events: [] }];
  for (const x of groups) for (const t of x.tracks) {
    const b = item.song.tracks[t], tx = F.get(b, T.transmit), ch = tx < 16 ? tx : 9, note = tx < 16 ? F.get(b, T.note) : Math.min(127, 36 + t), loop = x.beats ? x.beats * PPQ : end, notes = notesOf(notesList(item, t)), events = [];
    for (let from = 0; notes.length && from < end; from += loop) for (const n of notes) if (from + n.at < end) {
      events.push({ tick: Math.round((from + n.at) / DIV), bytes: [0x90 | ch, note, n.velocity] }, { tick: Math.max(1, Math.round((from + n.at + n.long) / DIV)), bytes: [0x80 | ch, note, 0] });
    }
    if (events.length) tracks.push({ name: `${F.trackName(t)} ${F.sampleName(b).trimEnd()}`, events: events.sort((a, c) => a.tick - c.tick || a.bytes[0] - c.bytes[0]) });
  }
  return { ppq, tempo: Math.round(60000000 / tempoOf(item)), tracks };
}

// ---- Numbers of songs -------------------------------------------------------------------------------------------------
export function putSong(ws, item) { ws.songs[item.no] = item; }
export function renumber(ws, item, to) {
  const from = item.no, other = ws.songs[to];
  ws.songs[to] = item; ws.songs[from] = other;
  for (const x of [item, other]) if (x) { const plain = x.name === F.songFile(x.no); x.no = x === item ? to : from; if (plain) x.name = F.songFile(x.no); }
  return other;
}
/** Songs of another disk, put on free numbers. Names of samples and songs that are taken are changed: the lines say which. */
export function addSongs(ws, from) {
  const report = [], added = [];
  for (const x of songsOf(from)) {
    const no = ws.songs[x.no] ? freeNo(ws) : x.no;
    if (no < 0) { report.push(`${x.name}: a disk holds 20 songs.`); continue; }
    const plain = x.name === F.songFile(x.no);
    if (no !== x.no) report.push(`${x.name} is now song ${no + 1}.`);
    x.no = no;
    if (plain) x.name = F.songFile(no); else if (songsOf(ws).some((y) => y.name === x.name)) x.name = F.songFile(no);
    for (const t of usedTracks(x)) { const was = F.sampleName(x.song.tracks[t]).trimEnd(), now = renameSample(ws, x, t, was); if (now !== was) report.push(`${x.name}, ${F.trackName(t)}: the sample ${was} is now ${now}.`); }
    putSong(ws, x); added.push(x);
  }
  return { report, added };
}
export function copySong(ws, item) {
  const no = freeNo(ws);
  if (no < 0) throw new Error('All 20 songs are used.');
  const x = { no, name: F.songFile(no), song: F.readSong(F.writeSong(item.song)), samples: [...item.samples].map((s) => (s ? { ...s } : null)) };
  for (const t of usedTracks(x)) renameSample(ws, x, t, defaultSampleName(no, t));
  putSong(ws, x);
  return x;
}
export const cleanSongName = (s) => SMP.cleanName(s);

// ---- Disks ------------------------------------------------------------------------------------------------------------
const SET = /^FDDIV_(\d\d)\.DAT$/i, HEAD = 0x200, KIND = { song: 0x100, songEnd: 0x101, mono: 0x201, left: 0x202, right: 0x203, end: 0 };
const isSetPart = (f) => SET.test(f.name);
/** Does this look like a disk of the SU700? */
export const isDisk = (files) => files.some((f) => f.name.toUpperCase() === F.LIST || isSetPart(f) || (/\.SSQ$/i.test(f.name) && F.isSong(f.bytes)));

/** The files of a disk set, joined: [{ name, kind, track, song, bytes }]. */
function readSet(parts) {
  const list = parts.map((f) => ({ n: Number(SET.exec(f.name)[1]), bytes: f.bytes })).sort((a, b) => a.n - b.n);
  const missing = list.findIndex((x, i) => x.n !== i + 1), b = F.join(list.map((x) => x.bytes)), v = view(b), out = [];
  if (missing >= 0) throw new Error(`Disk ${missing + 1} of the set is missing. Open the images of all its disks together.`);
  for (let p = 0; ;) {
    if (p + HEAD > b.length) throw new Error(`The set needs disk ${list.length + 1}. Open the images of all its disks together.`);
    const size = v.getUint32(p + 8), room = v.getUint32(p + 4), kind = v.getUint32(p + 0x8c);
    if (v.getUint32(p) !== HEAD) throw new Error('The disk set is damaged.');
    if (kind === KIND.end) return out;
    p += HEAD;
    if (p + room > b.length) throw new Error(`The set needs disk ${list.length + 1}. Open the images of all its disks together.`);
    if (kind !== KIND.songEnd) out.push({ name: F.tag(b, p - HEAD + 12, 8).trimEnd(), kind, song: v.getUint32(p - HEAD + 0x90), track: v.getUint32(p - HEAD + 0x94), bytes: b.slice(p, p + size), tail: b.slice(p + size, p + room) });
    p += room;
  }
}
/** A side of a sample without its head, from a disk set: what it is stands in the song. */
function fromSet(track, sides) {
  const bits = F.get(track, T.bits) & 0x80 ? 8 : 16, frames = F.get(track, T.frames);
  return SMP.fromSides(sides.map((s) => F.join([s.bytes, s.tail])), { bits, frames, rate: F.get(track, T.rate), start: F.get(track, T.start), end: F.get(track, T.end), name: F.sampleName(track).trimEnd() });
}
/** Files of one disk, or of all disks of a set, as { ws, report }. */
export function readDisk(files) {
  const ws = newWork(), report = [], by = new Map(files.map((f) => [f.name.toUpperCase(), f])), used = new Set();
  const listFile = by.get(F.LIST), list = listFile ? F.readList(listFile.bytes) : null, parts = files.filter(isSetPart);
  used.add(listFile); ws.list = list;
  if (parts.length) {
    for (const f of parts) used.add(f);
    const all = readSet(parts);
    for (const f of all.filter((x) => x.kind === KIND.song)) {
      const song = F.readSong(f.bytes), item = { no: f.song, name: f.name, song, samples: Array(F.TRACKS).fill(null) };
      song.tracks.forEach((b, t) => { const sides = all.filter((x) => x.song === f.song && x.kind !== KIND.song && x.track === t + F.FIRST_TRACK); if (F.sampleName(b) && sides.length) item.samples[t] = fromSet(b, sides); });
      ws.songs[item.no] = item;
    }
  }
  const songFiles = files.filter((f) => /\.SSQ$/i.test(f.name)), stem = (f) => f.name.toUpperCase().replace(/\.[^.]*$/, '');
  for (const f of songFiles) {
    used.add(f);
    let no = list ? list.findIndex((e) => e.used && e.name === stem(f)) : -1;
    if (no < 0) { const m = /^SONG(\d\d)$/.exec(stem(f)); no = m && !ws.songs[m[1] - 1] ? m[1] - 1 : freeNo(ws); if (list) report.push(`${f.name} is not in the song list of the disk: it is opened as song ${no + 1}.`); }
    let song;
    try { song = F.readSong(f.bytes); } catch (err) { report.push(`${f.name}: ${err.message}`); ws.others.push(f); continue; }
    const item = { no, name: stem(f), song, samples: Array(F.TRACKS).fill(null) };
    song.tracks.forEach((b, t) => {
      const name = F.sampleName(b).trimEnd(), s = name && by.get(`${name}.SSP`);
      if (!name) return;
      if (!s) { report.push(`${item.name}, ${F.trackName(t)}: the sample ${name}.SSP is missing.`); return; }
      used.add(s);
      try { item.samples[t] = SMP.readSample(s.bytes); } catch (err) { report.push(`${s.name}: ${err.message}`); }
    });
    ws.songs[no] = item;
  }
  for (const e of list ?? []) if (e.used && !songsOf(ws).some((x) => x.name === e.name)) report.push(`${e.name}: the song is in the list of the disk, but its file is missing.`);
  ws.others.push(...files.filter((f) => !used.has(f)));
  return { ws, report };
}

/** The files of the whole disk, in the order the unit writes them. */
export function volumeFiles(ws, date = new Date()) {
  const songs = songsOf(ws), files = [{ name: F.LIST, bytes: songList(ws), date }], seen = new Map();
  for (const x of songs) {
    for (const t of usedTracks(x)) {
      const s = x.samples[t], name = F.sampleName(x.song.tracks[t]).trimEnd();
      if (!s) continue; // its file was missing already
      const bytes = SMP.writeSample({ ...s, name });
      if (seen.has(name)) throw new Error(`Two tracks have a sample named ${name}. Rename one of them.`);
      seen.set(name, 1); files.push({ name: `${name}.SSP`, bytes, date });
    }
    files.push({ name: `${x.name}.SSQ`, bytes: F.writeSong(x.song), date });
  }
  const mine = new Set(files.map((f) => f.name));
  return [...files, ...ws.others.filter((f) => !mine.has(f.name.toUpperCase()))];
}
function songList(ws) {
  return F.writeList(Array.from({ length: F.SONGS }, (_, no) => { const x = ws.songs[no]; return x ? { name: x.name, samples: x.song.tracks.map((b) => F.sampleName(b)), used: 1 } : { ...(ws.list && !ws.list[no].used ? ws.list[no] : { name: F.songFile(no), samples: Array(F.TRACKS).fill('') }), used: 0 }; }));
}
/** The same as one run of data over several disks, as the unit saves what does not fit on one. */
function setStream(ws) {
  const out = [], head = (name, ext, size, room, kind, song = 0, track = 0) => {
    const h = new Uint8Array(HEAD), v = view(h);
    v.setUint32(0, HEAD); v.setUint32(4, room); v.setUint32(8, size); if (name) F.put(h, 12, name.padEnd(8) + ext);
    v.setUint32(0x8c, kind); v.setUint32(0x90, song); v.setUint32(0x94, track);
    out.push(h);
  };
  const add = (name, ext, bytes, size, kind, song, track) => { const room = Math.ceil(size / HEAD) * HEAD, o = new Uint8Array(room); o.set(bytes.subarray(0, room)); head(name, ext, size, room, kind, song, track); out.push(o); };
  for (const x of songsOf(ws)) {
    const song = F.writeSong(x.song);
    add(x.name, '.SSQ', song, song.length, KIND.song, x.no, 0);
    for (const t of usedTracks(x)) {
      const s = x.samples[t];
      if (!s) continue;
      const sides = SMP.toSides(s), name = F.sampleName(x.song.tracks[t]);
      sides.forEach((b, c) => add(name, '.SSP', b, SMP.roundSize(SMP.framesOf(s) * (s.bits / 8)), sides.length === 1 ? KIND.mono : c ? KIND.right : KIND.left, x.no, t + F.FIRST_TRACK));
    }
    head('', '', 0, 0, KIND.songEnd, x.no);
  }
  head('', '', 0, 0, KIND.end);
  return F.join(out);
}
const OEM = 'SU700_00', PLAIN = /^[0-9A-Z_#-]+\.[0-9A-Z]*$/;
/** A floppy image. `mark`, at 1F0: which disk this is, SU700_00 the only one, SU700_01 the first of a set, SU700E03 the third and last. The unit's own names may hold + and spaces, which the image builder refuses: such a file gets its name in the directory. */
function floppy(files, format, mark = OEM) {
  const f = FLOPPY_FORMATS[format], root = (1 + 2 * f.fatSectors) * 512;
  const img = buildFloppy(files.map((x, i) => (PLAIN.test(x.name) ? x : { ...x, name: `~SU700~${i % 10}.${n2(i)}` })), format, { oem: OEM });
  files.forEach((x, i) => { if (!PLAIN.test(x.name)) { const [base, ext] = x.name.split('.'); F.put(img, root + i * 32, base.slice(0, 8).padEnd(8) + ext.slice(0, 3).padEnd(3)); } });
  F.put(img, 0x1f0, mark);
  return img;
}
/** Does everything fit on one floppy? */
export function use(ws, format = '1440') {
  const files = volumeFiles(ws), room = floppyRoom(format), bytes = floppyUse(files, format);
  return { bytes, room: room.bytes, fits: bytes <= room.bytes && files.length <= room.files };
}
/** The images: one floppy, or a set of them: [{ name, bytes }]. */
export function images(ws, format = '1440') {
  if (use(ws, format).fits) return [{ name: 'SU700', bytes: floppy(volumeFiles(ws), format) }];
  const stream = setStream(ws), out = [], date = new Date(), room = floppyRoom(format), list = { name: F.LIST, bytes: songList(ws), date };
  for (let p = 0, n = 1; p < stream.length; n++) {
    const first = n === 1 ? [list] : [], free = room.bytes - floppyUse(first, format), size = Math.floor(((free / HEAD) * 9) / 10) * HEAD; // the unit leaves a tenth free
    if (n > 99) throw new Error('This is more than 99 floppies.');
    out.push({ name: `SU700-${n2(n)}`, bytes: floppy([...first, { name: `FDDIV_${n2(n)}.DAT`, bytes: stream.slice(p, p + size), date }], format, `SU700${p + size < stream.length ? '_' : 'E'}${n2(n)}`) });
    p += size;
  }
  return out;
}
export { EFFECTS, FLOPPY_FORMATS };
