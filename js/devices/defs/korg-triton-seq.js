// The classic Korg TRITON design: the sequencer memory as its dump (48) and the all data dump (50) carry it, and .SNG
// files. The image is the TRITON Le's (korg-tritonle-seq.js: 1012 bytes of addresses and lists, 20 cue lists of 220 bytes,
// the event memory) with 3992-byte records: the TRITON's 200 songs, on the TRITON-Rack its 200 multis (the editor's code
// calls both multis). The OS evidence: the memory blocks' registration (0x1130 bytes of cue lists; the MIDI
// Implementation's 203 a list is wrong), the 48's builder (Rack 0x00495148) and the .SNG writers and readers
// (re/korg/triton/work/rack_notes.txt, docs/devices/korg-triton.md). The Rack plays neither the cue lists nor the tracks'
// events (it has no sequencer): they are kept as they are.
// A TRITON STUDIO song has 484 more bytes (16 tracks x 6 Tone Adjusts of 4 bytes, the WAVE file's path, two audio tracks),
// which its OS keeps apart: they travel in a 6F behind the 48 or 50, and at the end of a .SNG (its word at 0x14 says
// where), one block per song in the order of the song list, then perhaps an "EXCL" chunk (exclusive messages recorded in
// tracks; kept as it is). The editor's image of a STUDIO memory is the 48's data followed by that (joinSeq / splitSeq),
// and its song record the 3992 bytes followed by the 484. docs/devices/korg-triton-studio.md. The TRITON Extreme's are the
// STUDIO's, with Valve Force settings in each song: its file says so in byte 8 (docs/devices/korg-triton-extreme.md).
// The KARMA's image keeps its own records (4952 bytes: the KARMA part and the Tone Adjusts are in them), which
// multiRecord and withMulti turn into the editor's (korg-karma-codec.js); its .SNG is korg-karma-files.js's.

import {
  MGR, CUE, CUES, HEAD, SONGS, EVENT_WORDS, validSongs, currentSong, withCurrent, seqSize, initCue, cueList, withCue, keepEvents, SONG,
} from './korg-tritonle-seq.js';
import { perModel, TRITON_RACK, withValveDefaults, withoutValve } from './korg-triton-model.js';
import { readKarmaSng, writeKarmaSng } from './korg-karma-files.js';

export { MGR, HEAD, CUE, CUES, seqSize, currentSong, withCurrent, initCue, cueList, withCue };
export const MULTI = 3992;
export const MULTIS = 200;
/** How much longer a record is than the TRITON Le's, before the event addresses. */
const LONGER = MULTI - SONG;

const be32 = (d, o) => ((d[o] << 24) | (d[o + 1] << 16) | (d[o + 2] << 8) | d[o + 3]) >>> 0;
const put32 = (d, o, v) => { d[o] = (v >>> 24) & 255; d[o + 1] = (v >>> 16) & 255; d[o + 2] = (v >>> 8) & 255; d[o + 3] = v & 255; };
const text = (d, at) => String.fromCharCode(...d.subarray(at, at + 16)).replace(/[^\x20-\x7e]/g, ' ').trimEnd();

/** The numbers of the multis there are, in the memory's order. */
export const validMultis = validSongs;
/** Where multi n's record starts in the image, or null when there is no such multi (or it lies outside the image). */
export function multiAt(d, n, size = MULTI) {
  if (!validSongs(d).includes(n)) return null;
  const at = HEAD + be32(d, 8 + 4 * n) - be32(d, 0);
  return at >= HEAD && at + size <= d.length ? at : null;
}
/** [[n, name]] of the multis there are. */
export const multiNames = (d) => validSongs(d).map((n) => { const at = multiAt(d, n); return [n, at == null ? '' : text(d, at)]; });

/** Bytes 3412-3415 (INT and EXT, a bit per track; tracks 9-16 in the first byte) follow each track's Status (byte
 *  226 + 28 t, bits 5-7), as on the TRITON Le: INT 0/1, Off 1/1, BTH 0/0, EXT and EX2 1/0. A copy of the record in step. */
const ROUTE = [[0, 1], [1, 1], [0, 0], [1, 0], [1, 0]];
export function withRouting(rec) {
  const out = Uint8Array.from(rec);
  for (let t = 0; t < 16; t++) {
    const r = ROUTE[(rec[226 + 28 * t] >> 5) & 7];
    if (!r) continue;
    const bit = 1 << (t & 7);
    const at = t < 8 ? 1 : 0;
    out[3412 + at] = (out[3412 + at] & ~bit) | (r[0] ? bit : 0);
    out[3414 + at] = (out[3414 + at] & ~bit) | (r[1] ? bit : 0);
  }
  return out;
}

// ------------------------------------------------------------------ .SNG files
// "KORG" 50 01 01 02, 8 zeros; 00 00 FF FF and 12 zeros; the 1012 bytes; five words (where the cue lists start, their size,
// where the songs start, 0x428, 16 x the count); the names from 0x428; the cue lists; the songs with their events in the
// list's order. A Rack's file has no cue lists (size 0); each unit's reader also takes the other's.
const SNG_HEAD = 0x20;
const SNG_DIR = 0x428;
const SNG_MORE = 0x14; // a STUDIO's file: where the songs' further bytes start (0 in the others)
const EMPTY_CUES = () => { const d = new Uint8Array(CUE * CUES); for (let k = 0; k < CUES; k++) d.set(initCue(k), CUE * k); return d; };

/** Where the event memory ends in the image, as its own addresses say. */
const seqEnd = (d) => (d.length < HEAD ? d.length : Math.min(d.length, HEAD + Math.max(0, be32(d, 4) - be32(d, 0))));

/** A model's event memory, the image of its songs and its .SNG files. */
export const seqFor = perModel((MODEL) => {
  /** The event memory's RAM address and the most it can hold. */
  const EVENT_START = MODEL.eventStart;
  const EVENT_MAX = MODEL.eventEnd - MODEL.eventStart;
  const SEQ_MAX = HEAD + EVENT_MAX;
  /** The words of a record the OS moves with its event memory (the word after the master track's only the TRITON). */
  const K = MODEL.karma;
  /** A song's record in the image, and how much longer it is than the TRITON Le's before the event addresses. */
  const RECORD = K ? K.WIRE.multi : MULTI;
  const AHEAD = K ? LONGER + 576 : LONGER;
  const MOVED = EVENT_WORDS.filter((o) => o !== 912 || MODEL.movesSpare).map((o) => o + AHEAD);
  const own = K ? (rec) => K.fromWire('multi', rec) : (rec) => rec;
  const wire = K ? (rec) => K.toWire('multi', rec) : (rec) => rec.subarray(0, MULTI);
  const multiAtOwn = (d, n) => multiAt(d, n, RECORD);

  const MORE = MODEL.songExtra;
  const INIT_MORE = MORE ? MODEL.data.INIT_MULTI.slice(MULTI) : null;
  /** The image of a 48's (or 50's) data and, on a STUDIO, the 6F's: a song without its block gets the initial one, as the
   *  OS gives it. */
  function joinSeq(d, extra = null) {
    if (!MORE || d.length < HEAD) return d;
    const end = seqEnd(d);
    const count = validSongs(d).length;
    const more = extra || d.subarray(end);
    const out = new Uint8Array(end + Math.max(count * MORE, more.length));
    out.set(d.subarray(0, end));
    for (let k = 0; k < count; k++) if ((k + 1) * MORE > more.length) out.set(INIT_MORE, end + k * MORE);
    out.set(more.subarray(0, more.length < count * MORE ? Math.floor(more.length / MORE) * MORE : more.length), end);
    return out;
  }
  /** The image's two parts: { seq: the 48's data, extra: the 6F's (null on the other models) }. */
  function splitSeq(d) {
    if (!MORE) return { seq: d, extra: null };
    const all = joinSeq(d);
    const end = seqEnd(all);
    return { seq: all.slice(0, end), extra: all.slice(end) };
  }
  /** Where song n's further bytes start in the image, or null when it has none. */
  function moreAt(d, n) {
    const k = MORE ? validSongs(d).indexOf(n) : -1;
    const at = seqEnd(d) + k * MORE;
    return k < 0 || at + MORE > d.length ? null : at;
  }
  /** Multi (song) n's record, or null when there is none. */
  function multiRecord(d, n) {
    const at = multiAtOwn(d, n);
    if (at == null) return null;
    if (!MORE) return own(d.slice(at, at + RECORD));
    const out = new Uint8Array(MULTI + MORE);
    out.set(d.subarray(at, at + MULTI));
    const more = moreAt(d, n);
    out.set(more == null ? INIT_MORE : d.subarray(more, more + MORE), MULTI);
    return out;
  }
  /** The image with multi n's record replaced, its event addresses kept, or null when there is no such multi. */
  function withMulti(d, n, rec) {
    const at = multiAtOwn(d, n);
    if (at == null) return null;
    const out = MORE ? joinSeq(d) : Uint8Array.from(d);
    out.set(keepEvents(wire(rec), d.subarray(at, at + RECORD), AHEAD), at);
    if (MORE && rec.length >= MULTI + MORE) out.set(rec.subarray(MULTI, MULTI + MORE), moreAt(out, n));
    return out;
  }

  /** The image with every song's record changed by fn. */
  const mapSongs = (d, fn) => validSongs(d).reduce((image, n) => { const rec = multiRecord(image, n); return rec ? withMulti(image, n, fn(rec)) : image; }, d);

  /** The image as the OS keeps it when it was made with another event memory's address (the 48 and 50 go through this: the
   *  Rack's 0x00589F7A, the TRITON's 0x00594318, run in the interpreter): every address moved, no song playing. */
  function relocate(d) {
    const by = EVENT_START - be32(d, 0);
    if (!by) return d;
    const out = Uint8Array.from(d);
    const move = (o) => { const v = be32(d, o); if (v) put32(out, o, (v + by) >>> 0); };
    for (let n = 0; n < SONGS; n++) {
      const a = be32(d, 8 + 4 * n);
      if (!a) continue;
      const at = HEAD + a - be32(d, 0);
      if (at >= HEAD && at + RECORD <= d.length) for (const o of MOVED) move(at + o);
      move(8 + 4 * n);
    }
    move(0); move(4);
    out[810] = 0xff;
    return out;
  }

  /** An image of `multis` ([{ n, record, events }]), `current` the current one (the simulator's and the tests' memory). */
  function buildSeq(multis = [], { current = multis[0]?.n ?? 0 } = {}) {
    const size = multis.reduce((a, s) => a + RECORD + (s.events?.length || 0), 0);
    const d = new Uint8Array(HEAD + size);
    put32(d, 0, EVENT_START);
    put32(d, 4, EVENT_START + size);
    let at = 0;
    for (const s of multis) {
      put32(d, 8 + 4 * s.n, EVENT_START + at);
      d.set(wire(s.record), HEAD + at);
      if (s.events?.length) d.set(s.events, HEAD + at + RECORD);
      at += RECORD + (s.events?.length || 0);
    }
    d[808] = current;
    d[810] = current;
    d[811] = multis.length;
    multis.forEach((s, i) => { d[812 + i] = s.n; });
    for (let k = 0; k < CUES; k++) d.set(initCue(k), MGR + CUE * k);
    if (!MORE) return d;
    const extra = new Uint8Array(multis.length * MORE);
    multis.forEach((s, i) => extra.set(s.record.length >= MULTI + MORE ? s.record.subarray(MULTI, MULTI + MORE) : INIT_MORE, i * MORE));
    return joinSeq(d, extra);
  }

  /** A .SNG of the family as { image, multis: [[n, name]] }, or null when it is not one (or is damaged). */
  function readSng(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
    if (b.length < SNG_DIR || String.fromCharCode(...b.subarray(0, 4)) !== 'KORG' || b[4] !== 0x50 || b[5] !== 1) return null;
    if (b[6] !== 1 || b[7] > 2) return null; // the versions the OS's own reader takes
    const mgr = b.subarray(SNG_HEAD, SNG_HEAD + MGR);
    const [cueAt, cueSize, songsAt, dirAt, dirSize] = [0, 1, 2, 3, 4].map((k) => be32(b, SNG_HEAD + MGR + 4 * k));
    const count = Math.min(mgr[811], MULTIS);
    const size = be32(mgr, 4) - be32(mgr, 0);
    if ((cueSize !== 0 && cueSize !== CUE * CUES) || dirAt !== SNG_DIR || dirSize !== 16 * count || size < 0 || size > EVENT_MAX) return null;
    if (cueAt + cueSize > b.length || songsAt + size > b.length) return null;
    const image = new Uint8Array(HEAD + size);
    image.set(mgr, 0);
    image.set(cueSize ? b.subarray(cueAt, cueAt + cueSize) : EMPTY_CUES(), MGR);
    image.set(b.subarray(songsAt, songsAt + size), HEAD);
    if (!validSongs(image).every((n) => multiAt(image, n) != null)) return null;
    const moreFrom = be32(b, SNG_MORE);
    const whole = joinSeq(image, MORE && moreFrom && moreFrom < b.length ? b.subarray(moreFrom) : null);
    // byte 8: the songs have Valve Force settings; an Extreme gives the songs of another file its defaults (Ctrl Ch 1)
    const valve = b[8] === 1;
    return { image: valve === MODEL.valve ? whole : mapSongs(whole, (d) => (MODEL.valve ? withValveDefaults('multi', d, 0) : withoutValve('multi', d))), multis: multiNames(image) };
  }

  /** The memory as the unit saves it in a .SNG. */
  function writeSng(memory) {
    if (memory.length < HEAD) throw new Error(`Not a ${MODEL.name} ${MODEL.words.memory}.`);
    const { seq: d, extra } = splitSeq(memory);
    const list = validSongs(d);
    const start = be32(d, 0);
    const addr = (k) => (k < list.length ? be32(d, 8 + 4 * list[k]) : be32(d, 4));
    const parts = list.map((n, k) => {
      const a = HEAD + addr(k) - start;
      const size = addr(k + 1) - addr(k);
      if (a < HEAD || size < MULTI || a + size > d.length) throw new Error(`${MODEL.words.One} ${n} lies outside the ${MODEL.words.memory}.`);
      return d.subarray(a, a + size);
    });
    const dirSize = 16 * list.length;
    const cueAt = SNG_DIR + dirSize;
    const cueSize = MODEL.cues ? CUE * CUES : 0;
    const at = cueAt + cueSize;
    const out = new Uint8Array(at + parts.reduce((a, p) => a + p.length, 0));
    out.set([0x4b, 0x4f, 0x52, 0x47, 0x50, 1, 1, 2], 0);
    if (MODEL.valve) out[8] = 1;
    out.set([0, 0, 0xff, 0xff], 0x10);
    out.set(d.subarray(0, MGR), SNG_HEAD);
    [cueAt, cueSize, at, SNG_DIR, dirSize].forEach((v, k) => put32(out, SNG_HEAD + MGR + 4 * k, v));
    out.set(d.subarray(MGR, MGR + cueSize), cueAt);
    let o = at;
    parts.forEach((p, k) => { out.set(p.subarray(0, 16), SNG_DIR + 16 * k); out.set(p, o); o += p.length; });
    if (!extra?.length) return out;
    put32(out, SNG_MORE, out.length);
    const whole = new Uint8Array(out.length + extra.length);
    whole.set(out);
    whole.set(extra, out.length);
    return whole;
  }

  if (K) {
    return {
      EVENT_START, EVENT_MAX, SEQ_MAX, joinSeq, splitSeq, multiRecord, withMulti, mapSongs, relocate, buildSeq, MULTI: RECORD, multiAt: multiAtOwn,
      readSng: (bytes) => { const image = readKarmaSng(bytes, { moved: MOVED, eventMax: EVENT_MAX, emptyCues: EMPTY_CUES() }); return image && validSongs(image).every((n) => multiAtOwn(image, n) != null) ? { image, multis: multiNames(image) } : null; },
      writeSng: (image) => { if (image.length < HEAD) throw new Error(`Not a ${MODEL.name} ${MODEL.words.memory}.`); return writeKarmaSng(image, { moved: MOVED }); },
    };
  }
  return { EVENT_START, EVENT_MAX, SEQ_MAX, joinSeq, splitSeq, multiRecord, withMulti, mapSongs, relocate, buildSeq, readSng, writeSng };
});
export const { EVENT_START, EVENT_MAX, SEQ_MAX, joinSeq, splitSeq, multiRecord, withMulti, relocate, buildSeq, readSng, writeSng } = seqFor(TRITON_RACK);
