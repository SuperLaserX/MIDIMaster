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
/** The event memory's RAM address on the TRITON Le OS 1.5.1 (FUN_0057eff4); the TR has its own (its model's eventStart). */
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
/** A song record's event addresses: tracks 1-16 and the master track (844-911), one more word (912-915), and each user
 *  pattern's (936 + 24 k). They say where the song's events are in the memory the record came from. */
export const EVENT_WORDS = [...Array.from({ length: 18 }, (_, i) => 844 + 4 * i), ...Array.from({ length: 100 }, (_, k) => 936 + 24 * k)];
/** `rec` with the event addresses of `own`: a song from a file, another slot or an older read put over a song keeps that
 *  song's events where they are. head: how much longer the model's record is before them (the TRITON-Rack's: 96). */
export function keepEvents(rec, own, head = 0) {
  const out = Uint8Array.from(rec);
  for (const o of EVENT_WORDS) out.set(own.subarray(o + head, o + head + 4), o + head);
  return out;
}
/** The image with song n's record replaced, its event addresses kept (null when n is not a valid song). */
export function withSong(d, n, rec) {
  const at = songAt(d, n);
  if (at == null) return null;
  const out = Uint8Array.from(d);
  out.set(keepEvents(rec.subarray(0, SONG), d.subarray(at, at + SONG)), at);
  return out;
}
/** The image as the OS keeps it when its event memory starts at `start` (TR 0x00582D6E, TRITON Le 0x00577EE2, which the
 *  48 and 50 go through): every address moved by the difference, no song playing. A memory of the TRITON Le loads on the
 *  TR this way, and back. */
export function relocate(d, start) {
  const by = start - be32(d, 0);
  if (!by) return d;
  const out = Uint8Array.from(d);
  const move = (o) => { const v = be32(d, o); if (v) put32(out, o, (v + by) >>> 0); };
  for (let n = 0; n < SONGS; n++) {
    const a = be32(d, 8 + 4 * n);
    if (!a) continue;
    const at = HEAD + a - be32(d, 0);
    if (at >= HEAD && at + SONG <= d.length) for (const o of EVENT_WORDS) if (o !== 912) move(at + o);
    move(8 + 4 * n);
  }
  move(0); move(4);
  out[810] = 0xff;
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

/** A cue list as the OS initialises one (0x00573EC0, run in re/korg/triton/tools/le_inits.py): "NEW CUELIST nn",
 *  tempo 120, Manual, every step End. */
export function initCue(k = 0) {
  const d = new Uint8Array(CUE);
  const name = `NEW CUELIST ${String(k).padStart(2, '0')}`;
  for (let i = 0; i < 16; i++) d[i] = name.charCodeAt(i) || 32;
  d[16] = 120;
  d[17] = 1;
  for (let s = 0; s < 100; s++) d[20 + 2 * s] = 0xff;
  return d;
}

/** Song record bytes 3316-3319, INT and EXT (tracks 9-16 in the first byte of each word): what each track's Status
 *  (130 + 28t, bits 5-7) leaves silent, as the OS's setter writes them (0x00576CD0: INT -> INT 0 EXT 1, Off -> 1 1,
 *  BTH -> 0 0, EXT / EX2 -> 1 0; its player rebuilds the status from them, 0x005605FC). A copy of the record with them
 *  in step (a status outside 0-4 keeps its track's bits). */
const ROUTE = [[0, 1], [1, 1], [0, 0], [1, 0], [1, 0]];
export function withRouting(rec) {
  const out = Uint8Array.from(rec);
  let int = (rec[3316] << 8) | rec[3317];
  let ext = (rec[3318] << 8) | rec[3319];
  for (let t = 0; t < 16; t++) {
    const r = ROUTE[(rec[130 + 28 * t] >> 5) & 7];
    if (!r) continue;
    int = (int & ~(1 << t)) | (r[0] << t);
    ext = (ext & ~(1 << t)) | (r[1] << t);
  }
  out[3316] = (int >> 8) & 255; out[3317] = int & 255; out[3318] = (ext >> 8) & 255; out[3319] = ext & 255;
  return out;
}

/** An image of `songs` ([{ n, record, events }]: each record followed by its events), with `current` the current song
 *  (the simulator's and the tests' sequencer); `start` the event memory's address. */
export function buildSeq(songs = [], { current = songs[0]?.n ?? 0, cues = null, start = EVENT_START } = {}) {
  const size = songs.reduce((a, s) => a + SONG + (s.events?.length || 0), 0);
  const d = new Uint8Array(HEAD + size);
  put32(d, 0, start);
  put32(d, 4, start + size);
  let at = 0;
  for (const s of songs) {
    const addr = start + at;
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

// ------------------------------------------------------------------ .SNG files
// The TRITON Le's own song file (Save All / Save SEQ; its writer 0x004328CE, reader 0x00426860, header 0x004263D8), the
// same on the TR (its writer 0x0043E1B0, run in the interpreter, writes these bytes):
//   0x000 "KORG", 'c' (0x63), 1 (SNG), 0, 0 (the version its reader takes), 8 zero bytes;
//   0x010 16 bytes 00 00 FF FF 00..00 (0x00426676; read past);
//   0x020 the CSeqdataMgr (1012 bytes, as in the 48), then five big-endian words: where the cue lists start, their size
//         (0x1130), where the songs start, where the song names start (0x428), their size (16 per song);
//   0x428 the valid songs' names (16 bytes each, in the list's order);
//   then the 20 cue lists (4400 bytes) and the songs: each valid song's record and events, in the list's order, from
//   its address up to the next one's (the last up to the event memory's end): its reader puts song k at its address
//   less the event memory's start, so the area is the event memory as the 48 carries it.
const SNG_HEAD = 0x20;
const SNG_DIR = 0x428;

/** A TRITON Le .SNG: { image (the sequencer memory as the 48 carries it), songs: [[n, name]], cues: [name x 20] },
 *  or null when it is not one (or is damaged). */
export function readLeSng(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  if (b.length < SNG_DIR || String.fromCharCode(...b.subarray(0, 4)) !== 'KORG' || b[4] !== 0x63 || b[5] !== 1) return null;
  if (b[6] !== 0 || (b[7] !== 0 && b[7] < 0x80)) return null;
  const mgr = b.subarray(SNG_HEAD, SNG_HEAD + MGR);
  const w = (k) => be32(b, SNG_HEAD + MGR + 4 * k);
  const [cueAt, cueSize, songAt0, dirAt, dirSize] = [0, 1, 2, 3, 4].map(w);
  const count = Math.min(mgr[811], SONGS);
  const size = be32(mgr, 4) - be32(mgr, 0);
  if (cueSize !== CUE * CUES || dirAt !== SNG_DIR || dirSize !== 16 * count || size < 0 || size > EVENT_MAX) return null;
  if (cueAt + cueSize > b.length || songAt0 + size > b.length) return null;
  const image = new Uint8Array(HEAD + size);
  image.set(mgr, 0);
  image.set(b.subarray(cueAt, cueAt + cueSize), MGR);
  image.set(b.subarray(songAt0, songAt0 + size), HEAD);
  const cueName = (k) => String.fromCharCode(...image.subarray(MGR + CUE * k, MGR + CUE * k + 16)).replace(/[^\x20-\x7e]/g, ' ').trimEnd();
  return { image, songs: songNames(image), cues: Array.from({ length: CUES }, (_, k) => cueName(k)) };
}

/** The sequencer memory (as the 48 carries it) as the TRITON Le and TR save it in a .SNG. */
export function writeLeSng(image) {
  const d = image instanceof Uint8Array ? image : new Uint8Array(image);
  if (d.length < HEAD) throw new Error('Not a sequencer memory.');
  const list = Array.from(d.subarray(812, 812 + Math.min(d[811], SONGS)));
  const start = be32(d, 0);
  const end = be32(d, 4);
  const addr = (k) => (k < list.length ? (list[k] < SONGS ? be32(d, 8 + 4 * list[k]) : 0) : end);
  const parts = list.map((_, k) => {
    const a = HEAD + addr(k) - start;
    const n = addr(k + 1) - addr(k);
    if (a < HEAD || n < 0 || a + n > d.length) throw new Error(`Song ${list[k]} lies outside the sequencer memory.`);
    return d.subarray(a, a + n);
  });
  const dirSize = 16 * list.length;
  const cueAt = SNG_DIR + dirSize;
  const songsAt = cueAt + CUE * CUES;
  const out = new Uint8Array(songsAt + parts.reduce((a, p) => a + p.length, 0));
  out.set([0x4b, 0x4f, 0x52, 0x47, 0x63, 1], 0);
  out.set([0, 0, 0xff, 0xff], 0x10);
  out.set(d.subarray(0, MGR), SNG_HEAD);
  [cueAt, CUE * CUES, songsAt, SNG_DIR, dirSize].forEach((v, k) => put32(out, SNG_HEAD + MGR + 4 * k, v));
  parts.forEach((p, k) => out.set(p.subarray(0, 16), SNG_DIR + 16 * k));
  out.set(d.subarray(MGR, HEAD), cueAt);
  let at = songsAt;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
