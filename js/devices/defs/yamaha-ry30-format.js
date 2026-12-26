// Yamaha RY30: its messages, a voice, and the whole memory (voices, pad banks, setup, songs, patterns), from its OS 1.10.
// No DOM. yamaha-ry30.js is the definition, yamaha-ry30-model.js the editor's copy and the pages' models.
//
// Messages (n = device number - 1; id = "LM  0017  "; hex = each byte as two ASCII digits; cs = 7-bit negative sum of id to data):
//   F0 43 2n 7E id F7                          asks for the whole memory; it comes as one message of blocks:
//   F0 43 0n 7E { cH cL id hex cs } ... F7     a block has 2043 bytes, the last fewer
//   F0 43 2n 7A id 14x00 v w F7                asks for voice v (0-127)
//   F0 43 0n 7A cH cL id 14x00 v w hex cs F7   a voice of 46 bytes; received, it is stored as voice w (0-95) and heard at once
//   F0 43 1n 30 00 00 V 00 00 00 F7            sync clock: 0 internal, 1 MIDI
// It takes none of them while it plays. F0 43 1n 18 5A 00 F7 starts its test program and must never be sent.
export const YAMAHA = 0x43, ID = Array.from('LM  0017  ', (c) => c.charCodeAt(0));
export const VOICES = 96, ALL_VOICES = 128, VOICE_SIZE = 46, CARD_SIZE = 43, PATTERNS = 100, SONGS = 20;
export const BASE = 0x147c, SONG_AT = 0x3362, SONG_END = 0x3812, PAT_AT = 0x3bfa, PAT_END = 0x7693;
const NAMES_AT = 0x3812, DIR_AT = 0x3a6a, SONG_PTR = 0x329a, SONG_TEMPO = 0x32c2, SONG_NAME = 0x32ea, VOICE_AT = 0x1bfa, CARD_AT = 0x2d3a;
export const HEAD_SIZE = SONG_AT - BASE, SONG_ROOM = SONG_END - SONG_AT, PATTERN_ROOM = PAT_END - PAT_AT;
const BLOCK = 2043, HEX = '0123456789ABCDEF';
const hexOf = (d) => Array.from(d).flatMap((b) => [HEX.charCodeAt(b >> 4), HEX.charCodeAt(b & 15)]);
const digit = (c) => (c >= 48 && c < 58 ? c - 48 : c >= 65 && c < 71 ? c - 55 : -1);
const sum = (b) => -b.reduce((a, x) => a + x, 0) & 0x7f;
const devOf = (ctx) => (ctx?.deviceId ?? 0) & 15;
const block = (body) => [body.length >> 7, body.length & 0x7f, ...body, sum(body)];
/** The bytes of a block at p of r: { data, next }, or null when it is damaged. skip: bytes between the id and the digits. */
function readBlock(r, p, skip = 0) {
  const n = (r[p] << 7) | r[p + 1], end = p + 2 + n;
  if (end + 1 >= r.length || n < 10 + skip || (n - skip) & 1 || ID.some((c, i) => r[p + 2 + i] !== c)) return null;
  let s = 0;
  for (let i = p + 2; i <= end; i++) s += r[i];
  if (s & 0x7f) return null;
  const data = new Uint8Array((n - 10 - skip) / 2);
  for (let i = 0, q = p + 12 + skip; i < data.length; i++, q += 2) { const a = digit(r[q]), b = digit(r[q + 1]); if (a < 0 || b < 0) return null; data[i] = (a << 4) | b; }
  return { data, next: end + 1 };
}
export const isRy30 = (r, kind = null, act = null) => r[0] === 0xf0 && r[1] === YAMAHA && (act === null || r[2] >> 4 === act) && (kind === null || r[3] === kind)
  && ((r[2] >> 4 === 0 && ID.every((c, i) => r[6 + i] === c)) || (r[2] >> 4 === 2 && ID.every((c, i) => r[4 + i] === c)));
export const askMemory = (ctx) => [0xf0, YAMAHA, 0x20 | devOf(ctx), 0x7e, ...ID, 0xf7];
export const askVoice = (ctx, v) => [0xf0, YAMAHA, 0x20 | devOf(ctx), 0x7a, ...ID, ...Array(14).fill(0), v, 0, 0xf7];
export const syncMessage = (ctx, midi) => [0xf0, YAMAHA, 0x10 | devOf(ctx), 0x30, 0, 0, midi ? 1 : 0, 0, 0, 0, 0xf7];
export const voiceMessage = (ctx, to, d, from = to) => [0xf0, YAMAHA, devOf(ctx), 0x7a, ...block([...ID, ...Array(14).fill(0), from, to, ...hexOf(d)]), 0xf7];
/** A voice message: { from, to, data }, or null. */
export function parseVoice(r) {
  if (!isRy30(r, 0x7a, 0)) return null;
  const b = readBlock(r, 4, 16);
  return b && b.data.length === VOICE_SIZE && r[b.next] === 0xf7 ? { from: r[30], to: r[31], data: b.data } : null;
}
export function memoryMessage(ctx, bytes) {
  const out = [0xf0, YAMAHA, devOf(ctx), 0x7e];
  for (let i = 0; i < bytes.length; i += BLOCK) out.push(...block([...ID, ...hexOf(bytes.subarray(i, i + BLOCK))]));
  return [...out, 0xf7];
}
export const isMemory = (r) => isRy30(r, 0x7e, 0);
/** The bytes of a whole memory message; throws when it is damaged. */
export function memoryBytes(r) {
  const out = [];
  let p = 4;
  while (r[p] !== 0xf7) { const b = p < r.length ? readBlock(r, p) : null; if (!b) throw new Error('This RY30 memory is damaged or cut short.'); out.push(b.data); p = b.next; }
  const d = new Uint8Array(out.reduce((n, x) => n + x.length, 0));
  let at = 0;
  for (const x of out) { d.set(x, at); at += x.length; }
  return d;
}

// ------------------------------------------------------------------ patterns and songs
/** Meter byte -> [beats, unit]: 1/4-8/4, 1/8-16/8, 1/16-23/16. */
export const METERS = [...Array.from({ length: 8 }, (_, i) => [i + 1, 4]), ...Array.from({ length: 16 }, (_, i) => [i + 1, 8]), ...Array.from({ length: 23 }, (_, i) => [i + 1, 16])];
export const PPQ = 24;
export const barTicks = (meter) => { const [n, u] = METERS[meter] ?? METERS[3]; return (n * 4 * PPQ) / u; };
export const patternTicks = (p) => barTicks(p.meter) * ((p.flags & 3) + 1);
/** The extras of a hit, in the order they are kept: [key, bit, lowest, highest, value 0 is stored as]. */
export const EXTRAS = [['pitch', 0x10, -60, 60, 0], ['decay', 0x08, -63, 63, 63], ['pan', 0x04, -32, 32, 32], ['filter', 0x02, -63, 63, 63], ['balance', 0x01, -63, 63, 63]];
/** Walk a pattern's bytes from p until `total` ticks: { hits: [{ tick, voice, vel, pitch? ... }], end }. */
export function readPattern(b, p, total, end = b.length) {
  const hits = [];
  let tick = 0;
  for (;;) {
    if (p >= end) throw new Error('A pattern has no end.');
    // (a pattern that ends with one byte is followed by the 80h of the next one: that is no second byte)
    if (b[p] & 0x80) { let t = b[p++] & 0x7f; if (tick + t < total && p < end && b[p] & 0x80) t = (t << 7) | (b[p++] & 0x7f); tick += t; if (tick >= total) return { hits, end: p }; continue; }
    const h = { tick, voice: b[p++] }, v = b[p++];
    h.vel = (v & 0x3f) + 1;
    if (v & 0x40) { const f = b[p++]; for (const [key, bit, , , zero] of EXTRAS) if (f & bit) { const x = b[p++]; h[key] = key === 'pitch' ? (f & 0x40 ? -x : x) : x - zero; } }
    hits.push(h);
  }
}
const time = (t) => (t > 0x7f ? [0x80 | (t >> 7), 0x80 | (t & 0x7f)] : [0x80 | t]);
/** The bytes of a pattern of `total` ticks; null when it has no hit. */
export function writePattern(hits, total) {
  const list = hits.map((h, i) => ({ ...h, i })).filter((h) => h.tick >= 0 && h.tick < total && h.voice >= 0 && h.voice < ALL_VOICES).sort((a, b) => a.tick - b.tick || a.i - b.i);
  if (!list.length) return null;
  const out = [];
  let tick = -1;
  for (const h of list) {
    if (h.tick !== tick) { out.push(...time(h.tick - Math.max(0, tick))); tick = h.tick; }
    const on = EXTRAS.map(([key, bit, lo, hi, zero]) => [key, bit, Math.max(lo, Math.min(hi, Math.round(h[key] ?? 0))), zero]).filter(([, , v]) => v);
    out.push(h.voice, (Math.max(1, Math.min(64, h.vel)) - 1) | (on.length ? 0x40 : 0));
    if (on.length) out.push(on.reduce((f, [key, bit, v]) => f | bit | (key === 'pitch' && v < 0 ? 0x40 : 0), 0), ...on.map(([key, , v, zero]) => (key === 'pitch' ? Math.abs(v) : v + zero)));
  }
  return Uint8Array.from([...out, ...time(total - tick)]);
}
/** Song parts by their first byte; F1-F5 have three more bytes, the last one the first again. */
export const PART = { START: 0xf0, END: 0xf1, TEMPO_UP: 0xf2, TEMPO_DOWN: 0xf3, VEL_UP: 0xf4, VEL_DOWN: 0xf5 };
export function readSong(b, p, end = b.length) {
  const parts = [];
  for (;;) {
    if (p >= end) throw new Error('A song has no end.');
    const c = b[p++];
    if (c === 0xff) return { parts, end: p };
    if (c >= 0xf1) { parts.push({ type: c, a: b[p], b: b[p + 1] }); p += 3; } else parts.push(c === 0xf0 ? { type: c } : { pattern: c });
  }
}
export const writeSong = (parts) => (parts.length ? Uint8Array.from([...parts.flatMap((x) => (x.type === undefined ? [x.pattern] : x.type === 0xf0 ? [0xf0] : [x.type, x.a, x.b, x.type])), 0xff]) : null);

// ------------------------------------------------------------------ the whole memory
const text = (d, a, n) => Array.from(d.subarray(a, a + n), (c) => String.fromCharCode(c)).join('');
const codes = (t, n) => Array.from({ length: n }, (_, i) => { const c = String(t ?? '').charCodeAt(i); return c >= 32 && c < 128 ? c : 32; });
export const emptyPattern = () => ({ name: '      ', meter: 3, flags: 4, data: null });
export const emptySong = () => ({ name: '      ', own: 0, tempo: 120, data: null });
/** Bytes of a dump -> { head (147C-3361 without what songs say), songs, patterns, tail }. */
export function parseMemory(d) {
  const w = (a) => (d[a - BASE] << 8) | d[a - BASE + 1], songEnd = w(BASE), patEnd = w(BASE + 2);
  if (d.length < HEAD_SIZE || songEnd < SONG_AT || songEnd > SONG_END || patEnd < PAT_AT || patEnd > PAT_END || d.length < songEnd - BASE + (patEnd - NAMES_AT) + 2) throw new Error('This is no whole RY30 memory.');
  const high = d.subarray(songEnd - BASE), h = (a) => a - NAMES_AT, top = patEnd - NAMES_AT;
  const songs = Array.from({ length: SONGS }, (_, i) => {
    const at = w(SONG_PTR + 2 * i), s = { name: text(d, SONG_NAME - BASE + 6 * i, 6), own: d[SONG_TEMPO - BASE + 2 * i], tempo: d[SONG_TEMPO - BASE + 2 * i + 1], data: null };
    if (!at) return s;
    if (at < SONG_AT || at >= songEnd) throw new Error(`Song ${i} points outside the memory.`);
    return { ...s, data: d.slice(at - BASE, readSong(d, at - BASE, songEnd - BASE).end) };
  });
  const patterns = Array.from({ length: PATTERNS }, (_, i) => {
    const e = h(DIR_AT) + 4 * i, p = { name: text(high, 6 * i, 6), meter: high[e + 2], flags: high[e + 3], data: null };
    if (!(high[e] & 0x80)) return p;
    const at = h(PAT_AT) + (((high[e] & 0x7f) << 8) | high[e + 1]);
    if (at >= top) throw new Error(`Pattern ${i} points outside the memory.`);
    return { ...p, data: high.slice(at, readPattern(high, at, patternTicks(p), top).end) };
  });
  const head = d.slice(0, HEAD_SIZE);
  head.fill(0, 0, 4); head.fill(0, SONG_PTR - BASE, HEAD_SIZE);
  return { head, songs, patterns, tail: high.slice(top, top + 2) };
}
const total = (list) => list.reduce((n, x) => n + (x.data?.length ?? 0), 0);
export const songBytes = (m) => total(m.songs), patternBytes = (m) => total(m.patterns);
/** -> the bytes of a dump; throws when songs or patterns are too long. */
export function buildMemory(m) {
  const s = songBytes(m), p = patternBytes(m);
  if (s > SONG_ROOM) throw new Error(`The songs do not fit: ${s - SONG_ROOM} bytes too many.`);
  if (p > PATTERN_ROOM) throw new Error(`The patterns do not fit: ${p - PATTERN_ROOM} bytes too many.`);
  const d = new Uint8Array(HEAD_SIZE + s + (PAT_AT - NAMES_AT) + p + 2), put = (a, v) => { d[a] = v >> 8; d[a + 1] = v & 255; };
  d.set(m.head);
  put(0, SONG_AT + s); put(2, PAT_AT + p);
  let at = SONG_AT;
  m.songs.forEach((x, i) => {
    put(SONG_PTR - BASE + 2 * i, x.data ? at : 0);
    d[SONG_TEMPO - BASE + 2 * i] = x.own; d[SONG_TEMPO - BASE + 2 * i + 1] = x.tempo; d.set(codes(x.name, 6), SONG_NAME - BASE + 6 * i);
    if (x.data) { d.set(x.data, at - BASE); at += x.data.length; }
  });
  const h = HEAD_SIZE + s;
  let to = 0;
  m.patterns.forEach((x, i) => {
    d.set(codes(x.name, 6), h + 6 * i);
    const e = h + DIR_AT - NAMES_AT + 4 * i;
    put(e, x.data ? 0x8000 | to : 0); d[e + 2] = x.meter; d[e + 3] = x.flags;
    if (x.data) { d.set(x.data, h + PAT_AT - NAMES_AT + to); to += x.data.length; }
  });
  d.set(m.tail, d.length - 2);
  return d;
}
/** Voice n (0-127) of a memory as its own 46 bytes; 96-127 (from a voice card) are kept without three of them. */
export function voiceIn(head, n) {
  if (n < VOICES) return head.slice(VOICE_AT - BASE + VOICE_SIZE * n, VOICE_AT - BASE + VOICE_SIZE * (n + 1));
  const at = CARD_AT - BASE + CARD_SIZE * (n - VOICES), d = new Uint8Array(VOICE_SIZE);
  d.set(head.subarray(at, at + 13)); d.set(head.subarray(at + 13, at + CARD_SIZE), 16);
  return d;
}
export const putVoice = (head, n, d) => { if (n < VOICES) head.set(d.subarray(0, VOICE_SIZE), VOICE_AT - BASE + VOICE_SIZE * n); return head; };
export const nameIn = (d) => text(d, 5, 8).trimEnd();
/** Letters for a name; the two arrows and the yen sign of its display are not used. */
export const nameOut = (t, n) => codes(t, n).map((c) => (c === 92 || c > 125 ? 32 : c));
export const nameText = (t, n) => nameOut(t, n).map((c) => String.fromCharCode(c)).join('');
/** Where wave 1 and wave 2 begin in a voice. */
export const WAVE = [16, 31];
export const pad2 = (n) => String(n).padStart(2, '0'), pad3 = (n) => String(n).padStart(3, '0');
/** I00-I95, C00-C31, as the display names a voice's place. */
export const placeName = (n) => (n < VOICES ? `I${pad2(n)}` : `C${pad2(n - VOICES)}`);
