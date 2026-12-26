// Yamaha Motif ES: the 256 user arpeggios of a .W7A or .W7G file. Layout from files its operating system 1.08 saved after its own job "Put
// Track To Arp" (tests/yamaha-motif-es-files.test.js). No DOM.
//
// data (76800 bytes): 256 x 20 bytes, five addresses each in the memory of the unit: tracks 1-4 (0: off) and the head; then tracks and heads.
// A track is a song track whose notes are numbers 0-15 of a list in the head. Head, 80 bytes: +00 category (FF none), +01 20h, +02 its number,
// +03 name (8), +0B time signature, +0C measures - 1, +12 1 when the list has notes, +13 the list: 16 notes, FF: a key that is held (the first
// FF is the lowest key), +23 for each note 0 fixed, 1 follows the held chord ("original notes"), +33 the root of those, +34 1.
//
// arpeggio = { no, name, category (-1 none), meter, measures, root, tracks: [{ type: 'normal' | 'fixed' | 'chord', events, length } | null x 4], raw }
// The notes of a normal track are keys: 0 the lowest one held. raw: the bytes it was read from, written again when nothing was changed.

import { ARPEGGIOS, readTrack, writeTrack, meterTicks, damaged } from './yamaha-motif-files.js';

export const ARPS = 256, ARP_TRACKS = 4, LIST = 16, NAME = 8, MOST_MEASURES = 256;
const POOL = 0x1400, HEAD = 80, END = 0xf2;
export const CATEGORIES = [[-1, 'None'], ...['Seq Synth sequence', 'ChSq Chord sequence', 'HySq Hybrid sequence', 'ApKb Piano, keyboard', 'Orgn Organ', 'GtPl Guitar, plucked', 'GtKM Guitar, key mega voice', 'Bass', 'BaKM Bass, key mega voice', 'Strn Strings', 'Bras Brass', 'RdPp Reed, pipe', 'Lead Synth lead', 'PdMe Pad, musical effect', 'CPrc Chromatic percussion', 'DrPc Drums, percussion', 'Comb Combination', 'Cntr Control'].map((t, i) => [i, t])];
export const TYPES = [['normal', 'Normal'], ['fixed', 'Fixed'], ['chord', 'Original notes']];
const KIND = { fixed: 0, chord: 1 }, DRUMS = 15;
const w32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0, put32 = (b, o, v) => { for (let i = 0; i < 4; i++) b[o + i] = (v >>> (24 - i * 8)) & 255; };
const none = () => Array(ARP_TRACKS).fill(null);

/** The notes of the tracks as the list of the head: { list: [[note, kind]], error } */
function noteList(a) {
  const used = new Map(), held = new Set();
  for (const t of a.tracks) for (const e of t?.events ?? []) if (e.note !== undefined) { if (t.type === 'normal') held.add(e.note); else used.set(e.note * 2 + 1 - KIND[t.type], [e.note, KIND[t.type]]); }
  const list = [...used].sort((x, y) => x[0] - y[0]).map(([, v]) => v), need = list.length + (held.size ? Math.max(...held) + 1 : 0);
  return { list, need };
}
/** How many of the 16 places an arpeggio needs: one for each different note, and one for each key. */
export const placesOf = (a) => noteList(a).need;
export const label = (a) => `${String(a.no + 1).padStart(3, '0')} ${a.name || '(no name)'}`;
export const newArp = (no) => ({ no, name: `User${String(no + 1).padStart(3, '0')}`, category: -1, meter: 0x1c, measures: 1, root: 60, tracks: none(), raw: null });
/** A changed copy: written anew. */
export const change = (a, o) => ({ ...a, ...o, raw: null });
/** A track of another type. Keys and notes change places: key 0 is the lowest note, a key becomes a note from the root upward. */
export function retype(track, type, root) {
  if (track.type === type) return track;
  const notes = [...new Set(track.events.filter((e) => e.note !== undefined).map((e) => e.note))].sort((a, b) => a - b);
  const to = type === 'normal' ? (n) => notes.indexOf(n) : track.type === 'normal' ? (n) => Math.min(127, root + n) : (n) => n;
  return { ...track, type, events: track.events.map((e) => (e.note === undefined ? e : { ...e, note: to(e.note) })) };
}
/** Measures of a song's or phrase's track as a track of an arpeggio, as the unit's job "Put Track To Arp". from, length: in clocks. */
export function takeTrack(events, from, length, type) {
  const list = events.filter((e) => e.tick >= from && e.tick < from + length).map((e) => ({ ...e, tick: e.tick - from }));
  return retype({ type: 'fixed', length, events: list }, type, 60);
}

// ---- The record of a unit of the line: its addresses are those of its memory --------------------------------------------
export function motifArps({ name, arpMemory: MEMORY }) {
  /** The arpeggios of a record's data: [arpeggio], only those that exist. */
  function readArps(d) {
    if (d.length !== ARPEGGIOS) throw damaged();
    const out = [];
    for (let no = 0; no < ARPS; no++) {
      const at = Array.from({ length: 5 }, (_, i) => { const v = w32(d, no * 20 + i * 4); return v ? v - MEMORY : 0; }), h = d.slice(at[4], at[4] + HEAD);
      if (!at[4]) continue;
      if (at.some((p) => p && (p < POOL || p >= d.length)) || h.length < HEAD) throw damaged();
      const list = Array.from(h.subarray(0x13, 0x23)), kinds = h.subarray(0x23, 0x33), held = (i) => i - list.slice(0, i).filter((n) => n < 128).length;
      const raw = { head: h, tracks: none() };
      const tracks = at.slice(0, 4).map((p, t) => {
        if (!p) return null;
        let e = p; while (e < d.length && d[e] !== END) e++;
        raw.tracks[t] = d.slice(p, e + 1);
        const k = readTrack(raw.tracks[t]), first = k.events.find((x) => x.note !== undefined), type = !first || list[first.note] === undefined || list[first.note] > 127 ? 'normal' : kinds[first.note] ? 'chord' : 'fixed';
        return { type, length: k.length, events: k.events.map((x) => (x.note === undefined || x.note >= LIST ? x : { ...x, note: list[x.note] > 127 ? held(x.note) : list[x.note] })) };
      });
      out.push({ no, name: String.fromCharCode(...h.subarray(3, 3 + NAME)).replace(/\0/g, ' ').trimEnd(), category: h[0] > 127 ? -1 : h[0], meter: h[0x0b], measures: h[0x0c] + 1, root: h[0x33], tracks, raw });
    }
    return out;
  }

  function bytesOf(a) {
    if (a.raw) return { head: a.raw.head, tracks: a.raw.tracks };
    const { list, need } = noteList(a), h = new Uint8Array(HEAD);
    if (need > LIST) throw new Error(`Arpeggio ${label(a)} uses ${need} different notes and keys. The ${name} takes ${LIST}.`);
    h[0] = a.category < 0 ? 255 : a.category; h[1] = 0x20; h[2] = a.no;
    h.set(Array.from(a.name.padEnd(NAME).slice(0, NAME), (c) => c.charCodeAt(0)), 3);
    h[0x0b] = a.meter; h[0x0c] = a.measures - 1; h[0x12] = Number(list.length > 0);
    h.fill(255, 0x13, 0x23); list.forEach(([n, k], i) => { h[0x13 + i] = n; h[0x23 + i] = k; });
    h[0x33] = a.root; h[0x34] = 1;
    const length = a.measures * meterTicks(a.meter), place = (t, n) => (t.type === 'normal' ? list.length + n : list.findIndex(([x, k]) => x === n && k === KIND[t.type]));
    return { head: h, tracks: a.tracks.map((t) => (t?.events.length ? writeTrack({ length, events: t.events.filter((e) => e.tick < length).map((e) => (e.note === undefined ? e : { ...e, note: place(t, e.note) })) }) : null)) };
  }
  /** The data of the record again. */
  function writeArps(arps) {
    const d = new Uint8Array(ARPEGGIOS);
    let p = POOL;
    const add = (b) => { if (p + b.length > d.length) throw new Error(`The arpeggios need more memory than the ${name} has for them.`); d.set(b, p); p += b.length; return p - b.length + MEMORY; };
    for (const a of [...arps].sort((x, y) => x.no - y.no)) {
      const b = bytesOf(a), h = Uint8Array.from(b.head);
      h[2] = a.no;
      b.tracks.forEach((t, i) => { if (t) put32(d, a.no * 20 + i * 4, add(t)); });
      put32(d, a.no * 20 + 16, add(h));
    }
    return d;
  }
  /** How much of the memory for arpeggios is used, in percent. */
  const memoryUsed = (arps) => { try { const n = arps.reduce((m, a) => { const b = bytesOf(a); return b.tracks.reduce((k, t) => k + (t?.length ?? 0), m + HEAD); }, 0); return Math.ceil((100 * n) / (ARPEGGIOS - POOL)); } catch { return null; } };
  return { readArps, writeArps, memoryUsed, isDrums: (category) => category === DRUMS };
}
