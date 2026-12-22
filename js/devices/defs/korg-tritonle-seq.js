// Korg TRITON Le: the sequencer memory as its sequence data dump (48) and all data dump (50) carry it (Korg's TRITON Le
// MIDI Implementation, TABLE 9-11; re/korg/triton/work/notes.txt). The image is
//   CSeqdataMgr (1012 bytes): the event memory's start and free-area addresses, each song's address (200), the current
//     song, pattern and FX song, the number of valid songs and their numbers;
//   20 cue lists (220 bytes each);
//   the event memory: each song's 3896-byte record (TABLE 11: the setup the Song page edits, the patterns, RPPR), then
//     its events.
// Addresses are the unit's RAM addresses (the event memory starts at 0x011B84A0 on OS 1.5.1): a song sits at its address
// less the start. The OS writes the Song page's edits into the current song's record (FUN_0040b7a4 / 0040b832 /
// 0040bb6c), so a 48 read after them holds them. Read from the firmware and the MIDI Implementation; no unit here.

export const MGR = 1012;
export const CUE = 220;
export const CUES = 20;
export const HEAD = MGR + CUE * CUES; // 5412: the event memory starts here in the image
export const SONG = 3896;
export const SONGS = 200;
/** The event memory's RAM address on OS 1.5.1 (FUN_0057eff4). */
export const EVENT_START = 0x011b84a0;
/** The most the event memory holds (0x011B84A0 up to the CSeqdataMgr at 0x012DE358). */
export const EVENT_MAX = 0x012de358 - EVENT_START;
/** The sequence data dump's largest size on the wire (the 7-in-8 packing and the header). */
export const SEQ_WIRE_MAX = Math.ceil(((HEAD + EVENT_MAX) * 8) / 7) + 16;

const be32 = (d, o) => ((d[o] << 24) | (d[o + 1] << 16) | (d[o + 2] << 8) | d[o + 3]) >>> 0;
const put32 = (d, o, v) => { d[o] = (v >>> 24) & 255; d[o + 1] = (v >>> 16) & 255; d[o + 2] = (v >>> 8) & 255; d[o + 3] = v & 255; };

/** The valid songs' numbers (TABLE 9 bytes 811-1011). */
export const validSongs = (d) => (d && d.length >= MGR ? Array.from(d.subarray(812, 812 + Math.min(d[811], SONGS))).filter((n) => n < SONGS) : []);
/** The current song (byte 808). */
export const currentSong = (d) => (d && d.length >= MGR ? d[808] : null);
/** Where song n's record starts in the image, or null when it is not a valid song (or lies outside the image). */
export function songAt(d, n) {
  if (!validSongs(d).includes(n)) return null;
  const at = HEAD + be32(d, 8 + 4 * n) - be32(d, 0);
  return at >= HEAD && at + SONG <= d.length ? at : null;
}
/** Song n's record (3896 bytes), or null. */
export const songRecord = (d, n) => { const at = songAt(d, n); return at == null ? null : d.slice(at, at + SONG); };
/** The image with song n's record replaced (null when n is not a valid song). */
export function withSong(d, n, rec) {
  const at = songAt(d, n);
  if (at == null) return null;
  const out = Uint8Array.from(d);
  out.set(rec.subarray(0, SONG), at);
  return out;
}
/** The image with song n current (what the unit shows on the Song page after taking it). */
export const withCurrent = (d, n) => { const out = Uint8Array.from(d); out[808] = n; out[810] = n; return out; };
/** Cue list k (220 bytes). */
export const cueList = (d, k) => d.slice(MGR + CUE * k, MGR + CUE * (k + 1));
/** The image with cue list k replaced. */
export function withCue(d, k, rec) {
  const out = Uint8Array.from(d);
  out.set(rec.subarray(0, CUE), MGR + CUE * k);
  return out;
}
/** The 48's "Seq. data Size": the event memory's bytes in the image. */
export const seqSize = (d) => Math.max(0, d.length - HEAD);
/** The songs' names: [[n, name]] of the valid songs. */
export function songNames(d) {
  return validSongs(d).map((n) => {
    const at = songAt(d, n);
    return [n, at == null ? '' : String.fromCharCode(...d.subarray(at, at + 16)).replace(/[^\x20-\x7e]/g, ' ').trimEnd()];
  });
}

/** A cue list as the unit initialises one: its name, tempo 120, step 01 End. */
export function initCue(k = 0) {
  const d = new Uint8Array(CUE);
  const name = `Cue List ${String(k).padStart(2, '0')}`;
  for (let i = 0; i < 16; i++) d[i] = name.charCodeAt(i) || 32;
  d[16] = 120;
  for (let s = 0; s < 100; s++) d[20 + 2 * s] = 0xff;
  return d;
}

/** An image of `songs` ([{ n, record, events }]: each record followed by its events), with `current` the current song
 *  (the simulator's and the tests' sequencer). Each track's and pattern's event address points past the record. */
export function buildSeq(songs = [], { current = songs[0]?.n ?? 0, cues = null } = {}) {
  const size = songs.reduce((a, s) => a + SONG + (s.events?.length || 0), 0);
  const d = new Uint8Array(HEAD + size);
  put32(d, 0, EVENT_START);
  put32(d, 4, EVENT_START + size);
  let at = 0;
  for (const s of songs) {
    const addr = EVENT_START + at;
    put32(d, 8 + 4 * s.n, addr);
    const rec = Uint8Array.from(s.record.subarray(0, SONG));
    d.set(rec, HEAD + at);
    if (s.events?.length) d.set(s.events, HEAD + at + SONG);
    at += SONG + (s.events?.length || 0);
  }
  d[808] = current;
  d[810] = current;
  d[811] = songs.length;
  songs.forEach((s, i) => { d[812 + i] = s.n; });
  for (let k = 0; k < CUES; k++) d.set(cues?.[k] || initCue(k), MGR + CUE * k);
  return d;
}
