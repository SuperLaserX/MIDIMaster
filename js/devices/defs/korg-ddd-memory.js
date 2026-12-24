// The memory of the Korg DDD-1 and DDD-5 and their one dump (data transfer over MIDI), from their own programs (uPD7810) and
// checked against them in an emulator (tools/korg/ddd/board.mjs, tests/korg-ddd1-emu.test.js, tests/korg-ddd5-emu.test.js);
// docs/devices/korg-ddd1.md, korg-ddd5.md. No DOM; the editor's copy is at the end.
//
// The unit takes and sends system exclusive only while its page DATA TRANSFER, MIDI shows:
//   F0 42 40 F7             -> F0 42 30 id F7 (it names itself)
//   F0 42 30 id 10 F7       -> the dump: a start block, data blocks, an end block (about 6 seconds)
//   F0 42 30 id 48 7F id x 56 F7   start block (the 56 bytes are the unit's own number, also in a SAVE from its panel)
//   F0 42 30 id 48 [7 groups of 8] F7   data block: a group is a byte with the top bits of the seven bytes after it
//   F0 42 30 id 4F F7       end block
// id is 12h (DDD-1) or 16h (DDD-5); a SAVE started on the DDD-1's panel says 07h (as a Korg SQD-1 takes it). A dump that
// arrives starts MIDI LOAD by itself.
// The bytes of all data blocks are one stream: the memory from `from` upward, 80 as 80 80 and FF as 80 7F; after a group in
// which the place reaches `edit`, the stream goes on from `top` downward until the first byte of pattern 00; FF FF ends it.
// So the free memory between the two is left out.
//
// The memory: `sets` instrument settings (16 entries of `entry` bytes: instrument, tune, decay, level and output, assign
// mode, touch sense), the songs of `songSize` bytes, a directory of 15 bytes a pattern (place, size, bars, time signature,
// swing and flam, name), the free bytes (a word), and at the top the patterns' data, one after the other up to `top` - 1.
// The DDD-1 keeps them in that order, the DDD-5 has the directory first and, after it, the 8 combinations (`combis`).
//   songHead: where a song's parts begin; songPart: a song as a part is this plus its number; maxParts: the bytes for parts
//   kept: what the unit writes into every instrument setting when it loads a dump, whatever was sent: [place, value].
//         Entry 4 is the metronome's voice (no key, no page): RIMSHOT, decay 0
export const MODELS = {
  ddd1: { name: 'DDD-1', id: 0x12, panelId: 0x07, from: 0x875c, edit: 0x99e8, top: 0xbe2c, topByte: 0xff, sets: 6, setAt: 0x875c, setSize: 96, entry: 6, songs: 10, songAt: 0x899c, songSize: 267, songHead: 11, songPart: 0x70, maxParts: 255,
    dirAt: 0x940a, patterns: 100, freeAt: 0x99e6, songWord: 'SONG', songDigits: 1, combis: 0,
    kept: [[4 * 6, 0x0c], [4 * 6 + 2, 0]] },
  ddd5: { name: 'DDD-5', id: 0x16, panelId: 0x07, from: 0xc697, edit: 0xd955, top: 0xfe2c, topByte: 0, sets: 6, setAt: 0xccab, setSize: 80, entry: 5, songs: 24, songAt: 0xce8b, songSize: 115, songHead: 15, songPart: 0x64, maxParts: 100,
    dirAt: 0xc697, patterns: 100, freeAt: 0xd953, songWord: 'SNG', songDigits: 2, combis: 8, combiAt: 0xcc73, combiSize: 7,
    kept: [] },
};
export const DIR = 15, NAME = 8, HEAD = 11;
export const TICKS = 24; // a quarter note
export const DENOMS = [[4, 24, 8], [8, 12, 16], [16, 6, 32], [32, 3, 64]]; // [the note, its ticks, the most of them in a bar]
const u8 = (x) => Uint8Array.from(x);
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
export const same = (a, b) => (a?.length ?? 0) === (b?.length ?? 0) && (!a || a.every((v, i) => v === b[i]));
const word = (d, i) => d[i] | d[i + 1] << 8;
const putWord = (d, i, v) => { d[i] = v & 255; d[i + 1] = v >> 8 & 255; };
const bad = (L, what) => { throw new Error(`The ${L.name}'s memory is damaged: ${what}.`); };
export const sizeOf = (L) => L.top - L.from + 1;
/** The most messages a whole memory takes: every byte sent as two, 49 bytes a data block, the start and the end block. */
export const mostMessages = (L) => Math.ceil((2 * sizeOf(L) + 2) / 49) + 2;

// ------------------------------------------------------------------ the messages
const head = (L, id = L.id) => [0xf0, 0x42, 0x30, id];
export const identityRequest = () => u8([0xf0, 0x42, 0x40, 0xf7]);
export const dumpRequest = (L) => u8([...head(L), 0x10, 0xf7]);
export const endBlock = (L, id = L.id) => u8([...head(L, id), 0x4f, 0xf7]);
export const startBlock = (L, id = L.id) => u8([...head(L, id), 0x48, 0x7f, ...Array(56).fill(L.id), 0xf7]);
/** What a message of the unit is: 'identity', 'request', 'start', 'data', 'end', 'error', or null. */
export function kindOf(raw, L) {
  if (raw?.[0] !== 0xf0 || raw[1] !== 0x42 || raw[2] !== 0x30 || (raw[3] !== L.id && raw[3] !== L.panelId) || raw.at(-1) !== 0xf7) return null;
  if (raw.length === 5) return 'identity';
  if (raw.length === 6) return { 0x10: 'request', 0x4f: 'end', 0x20: 'error' }[raw[4]] ?? null;
  if (raw[4] !== 0x48) return null;
  if (raw.length === 63 && raw.slice(6, 62).every((v) => v === L.id)) return 'start';
  return raw.length === 62 ? 'data' : null;
}
export const isOwn = (raw, L) => kindOf(raw, L) !== null;

/** The memory image (`from` to `top`) that a dump's messages carry; throws when it is not a whole one. */
export function decodeDump(msgs, L) {
  const kinds = msgs.map((m) => kindOf(m, L)), first = kinds.indexOf('start'), last = kinds.indexOf('end', first + 1);
  if (first < 0) bad(L, 'the dump has no start block');
  if (last < 0) bad(L, 'the dump has no end block');
  const image = new Uint8Array(sizeOf(L));
  // The unit steps its pointer when it reads a byte, and looks where it is after every seventh byte of the stream. The second
  // half of an 80 or FF may so come in the next group, after the turn: `at` is the place of a byte that waits for its half.
  let p = L.from, down = false, at = -1, done = false;
  const step = () => { if (p < L.from || p > L.top) bad(L, 'the dump holds more than the memory'); const was = p; p += down ? -1 : 1; return was - L.from; };
  for (let k = first + 1; k < last && !done; k++) {
    if (kinds[k] !== 'data') continue;
    const m = msgs[k];
    for (let g = 0; g < 7 && !done; g++) {
      for (let i = 0; i < 7; i++) {
        const raw = m[6 + 8 * g + i] | (m[5 + 8 * g] >> (6 - i) & 1) << 7;
        if (at >= 0) { image[at] = raw === 0x7f ? 0xff : raw; at = -1; continue; }
        if (raw === 0xff) { done = true; break; }
        if (raw === 0x80) at = step(); else image[step()] = raw;
      }
      if (!down && p >= L.edit) { down = true; p = L.top; }
    }
  }
  if (!done || !down) bad(L, 'the dump ends too early');
  if (p + 1 !== word(image, L.dirAt - L.from)) bad(L, 'the pattern data do not end where the directory says');
  return image;
}
/** The messages of a memory image, as the unit itself sends them: start block, data blocks, end block. */
export function encodeDump(image, L, id = L.id) {
  const stream = [], low = word(image, L.dirAt - L.from);
  let p = L.from, down = false;
  const put = (v) => { if (v === 0x80) stream.push(0x80, 0x80); else if (v === 0xff) stream.push(0x80, 0x7f); else stream.push(v); };
  // the unit looks where it is after every seventh byte of the stream; half of an escape may wait for the next group
  let checked = 0;
  for (;;) {
    while (stream.length < checked + 7) {
      if (down && p < low) break;
      put(image[p - L.from]); p += down ? -1 : 1;
    }
    if (stream.length < checked + 7) break;
    checked += 7;
    if (!down && p >= L.edit) { down = true; p = L.top; }
  }
  stream.push(0xff, 0xff);
  while (stream.length % 49) stream.push(0);
  const out = [startBlock(L, id)];
  for (let at = 0; at < stream.length; at += 49) {
    const m = [...head(L, id), 0x48];
    for (let g = 0; g < 7; g++) {
      const seven = stream.slice(at + 7 * g, at + 7 * g + 7);
      m.push(seven.reduce((a, v, i) => a | (v >> 7) << (6 - i), 0), ...seven.map((v) => v & 0x7f));
    }
    out.push(u8([...m, 0xf7]));
  }
  return [...out, endBlock(L, id)];
}

// ------------------------------------------------------------------ names
// The display's own characters: ASCII, with the yen sign and the two arrows of its character set.
const GLYPHS = { '¥': 0x5c, '→': 0x7e, '←': 0x7f }, BY_CODE = new Map(Object.entries(GLYPHS).map(([c, v]) => [v, c]));
export const CHARS = ` !"#$%&'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[¥]^_\`abcdefghijklmnopqrstuvwxyz{|}→←`;
export const cleanName = (s) => [...String(s ?? '')].map((c) => (CHARS.includes(c) ? c : ' ')).join('').slice(0, NAME).trimEnd();
export const nameOut = (s) => [...cleanName(s).padEnd(NAME)].map((c) => GLYPHS[c] ?? c.charCodeAt(0));
export const nameIn = (d) => [...d].map((v) => BY_CODE.get(v) ?? (v >= 0x20 && v < 0x7e ? String.fromCharCode(v) : ' ')).join('').trimEnd();
const pp = (n) => String(n).padStart(2, '0');
export const patternName = (i) => `*PTN-${pp(i)}*`;
export const songName = (i, L = MODELS.ddd1) => `*${L.songWord}-${String(i).padStart(L.songDigits, '0')}*`;

// ------------------------------------------------------------------ patterns
// A pattern here is one record: bars, time signature (beats << 2 | 0-3 for /4 /8 /16 /32; 64 beats as 0), swing << 4 | flam,
// the name, then its data: a word W, a byte for each bar (its number of events), the events. The events are a ring in the
// order of time: W is the place of the first one (the unit's own recording leaves it anywhere, this editor writes it first).
// An event is [tick in its bar][key << 4 | dynamics] or, with its own tune or decay or as a flam,
// [tick][C0 | dynamics][key << 4 | decay][80 | 40 flam | tune + 12].
export const sigByte = (num, den) => (num & 63) << 2 | Math.max(0, DENOMS.findIndex((x) => x[0] === den));
export const sigOf = (v) => { const [den, ticks, most] = DENOMS[v & 3], num = v >> 2 || 64; return { num, den, ticks, most, bar: num * ticks }; };
/** The nearest time signature the unit has. */
export function sigFor([n, d] = [4, 4]) {
  const row = DENOMS.find((x) => x[0] === d) ?? DENOMS[0];
  return [clamp(n, 1, row[2]), row[0]];
}
export const emptyPattern = (i, bars = 1) => u8([bars, sigByte(4, 4), 0x03, ...nameOut(patternName(i)), bars + 2, 0, ...Array(bars).fill(0)]);
export const isEmptyPattern = (rec) => !rec || rec.length <= HEAD + 2 + rec[0];
/** -> { bars, num, den, swing, flam, name, hits: [{ tick (from the start), key (0-15), dyn, tune (-12..12), decay, flam }] } */
export function decodePattern(rec) {
  const s = sigOf(rec[1]), bars = rec[0], d = rec.subarray(HEAD), first = 2 + bars, hits = [];
  const p = { bars, num: s.num, den: s.den, swing: rec[2] >> 4, flam: rec[2] & 15, name: nameIn(rec.subarray(3, HEAD)), hits };
  let at = word(d, 0);
  if (d.length < first || (d.length > first && (at < first || at >= d.length))) throw new Error('a pattern is damaged');
  for (let b = 0; b < bars; b++) {
    for (let n = d[2 + b]; n > 0; n--) {
      const tick = d[at], x = d[at + 1], long = (x & 0xf0) === 0xc0, size = long ? 4 : 2;
      if (at + size > d.length) throw new Error('a pattern is damaged');
      const key = long ? d[at + 2] >> 4 : x >> 4, own = long && d[at + 3] & 0x80;
      hits.push({ tick: b * s.bar + tick, key, dyn: x & 15, tune: own ? (d[at + 3] & 0x3f) - 12 : 0, decay: own ? d[at + 2] & 15 : 15, flam: long && !!(d[at + 3] & 0x40) });
      at += size; if (at >= d.length) at = first;
    }
  }
  return p;
}
export const hitSize = (h) => (h.tune || h.decay !== 15 || h.flam ? 4 : 2);
export function encodePattern(p) {
  const [num, den] = sigFor([p.num, p.den]), s = sigOf(sigByte(num, den)), bars = clamp(p.bars, 1, 99);
  const counts = Array(bars).fill(0), ev = [];
  const hits = p.hits.map((h, i) => [h, i]).filter(([h]) => h.tick >= 0 && h.tick < bars * s.bar && h.key >= 0 && h.key < 16 && h.key !== 4 && h.key !== 12)
    .sort((a, b) => a[0].tick - b[0].tick || a[1] - b[1]).map(([h]) => h);
  for (const h of hits) {
    const b = Math.floor(h.tick / s.bar), dyn = clamp(h.dyn, 0, 15);
    if (counts[b] === 255) continue; // a bar counts its events in one byte
    counts[b]++;
    const tune = clamp(h.tune ?? 0, -12, 12), decay = clamp(h.decay ?? 15, 0, 15);
    if (hitSize({ tune, decay, flam: h.flam }) === 2) ev.push(h.tick % s.bar, h.key << 4 | dyn);
    else ev.push(h.tick % s.bar, 0xc0 | dyn, h.key << 4 | decay, 0x80 | (h.flam ? 0x40 : 0) | tune + 12);
  }
  return u8([bars, sigByte(num, den), clamp(p.swing ?? 0, 0, 9) << 4 | clamp(p.flam ?? 3, 0, 9), ...nameOut(p.name), bars + 2, 0, ...counts, ...ev]);
}

// ------------------------------------------------------------------ songs
// The bytes used by the parts, the name, the tempo (40-250), the instrument setting, then (from `songHead`) the parts: a
// pattern (00-63h) or a song (`songPart` + its number); after one, a repeat [80h + times][the place of the first part to
// repeat] and a tempo change [FF][the amount, bit 7: down]. The unit numbers only patterns and songs as parts.
// DDD-5: four more bytes in the head (11-14, `marks`): the patterns the song plays in its other way of working (CHANGE
// OPERATION), in the order of SECTIONS. 7F: none. Bit 7 of ENDING: the unit does not play it (no page sets the bit).
/** -> { name, tempo, set, marks, parts: [{ pattern | song, repeat: null | { from (part from 1), times }, tempoBy, more }] } */
export function decodeSong(rec, L = MODELS.ddd1) {
  const used = Math.min(rec[0], L.maxParts), d = rec.subarray(L.songHead, L.songHead + used), parts = [], at = [];
  for (let k = 0; k < d.length;) {
    const v = d[k];
    if (v < 0x80) { at.push(k); parts.push(v >= L.songPart ? { song: v - L.songPart, repeat: null, tempoBy: 0 } : { pattern: v, repeat: null, tempoBy: 0 }); k++; continue; }
    const last = parts.at(-1), b = d[k + 1] ?? 0;
    if (!last) { k += 2; continue; }
    if (v === 0xff) { if (last.tempoBy) (last.more ??= []).push(v, b); else last.tempoBy = b & 0x80 ? -(b & 0x7f) : b; }
    else if (last.repeat || !at.includes(b)) (last.more ??= []).push(v, b);
    else last.repeat = { from: at.indexOf(b) + 1, times: v & 0x7f };
    k += 2;
  }
  return { name: nameIn(rec.subarray(1, 9)), tempo: rec[9], set: rec[10], marks: [...rec.subarray(SONG_FIXED, L.songHead)], parts };
}
const SONG_FIXED = 11;
export function encodeSong(s, L = MODELS.ddd1) {
  const out = [], at = [];
  for (const x of s.parts ?? []) {
    const own = [x.song !== undefined && x.song !== null ? L.songPart + clamp(x.song, 0, L.songs - 1) : clamp(x.pattern, 0, L.patterns - 1)];
    const from = x.repeat ? clamp(x.repeat.from, 1, at.length + 1) : 0;
    if (from) own.push(0x80 | clamp(x.repeat.times, 1, 99), from > at.length ? out.length : at[from - 1]);
    if (x.tempoBy) own.push(0xff, x.tempoBy < 0 ? 0x80 | clamp(-x.tempoBy, 1, 99) : clamp(x.tempoBy, 1, 99));
    if (x.more) own.push(...x.more);
    if (out.length + own.length > L.maxParts) break;
    at.push(out.length); out.push(...own);
  }
  const rec = new Uint8Array(L.songSize), marks = Array.from({ length: L.songHead - SONG_FIXED }, (_, k) => s.marks?.[k] ?? 0x7f);
  rec.set([out.length, ...nameOut(s.name), clamp(s.tempo ?? 120, 40, 250), clamp(s.set ?? 0, 0, L.sets - 1), ...marks, ...out]);
  return rec;
}
export const emptySong = (i, L = MODELS.ddd1) => encodeSong({ name: songName(i, L), tempo: 120, set: 0, parts: [] }, L);
export const isEmptySong = (rec, L = MODELS.ddd1) => !rec || (!rec[0] && rec.subarray(SONG_FIXED, L.songHead).every((v) => (v & 0x7f) === NONE));
export const partBytes = (x) => 1 + (x.repeat ? 2 : 0) + (x.tempoBy ? 2 : 0) + (x.more?.length ?? 0);

// ------------------------------------------------------------------ the DDD-5's other way of working: sections, combinations
// The names are those of its page SONG CREATE; the letters those of its displays ("S00R", "C41Ra=S00R:CMBN1").
export const NONE = 0x7f;
export const SECTIONS = [['R', 'RHYTHM'], ['I', 'INTRO'], ['F', 'FILL-IN'], ['E', 'ENDING']];
// A combination: six steps, each a song's section (song << 2 | section; song 1Fh: none; bit 7 has no effect), and a tempo.
// Pages: CMBN1-8, numbers 41-48. [the display's letters, what the step is, its own section]
export const STEPS = [['Ra', 'RHYTHM a', 0], ['Fa', 'FILL-IN a', 2], ['Rb', 'RHYTHM b', 0], ['Fb', 'FILL-IN b', 2], ['I', 'INTRO', 1], ['E', 'ENDING', 3]];
const NO_SONG = 0x1f;
export const emptyCombi = () => u8([...STEPS.map(() => NO_SONG << 2), 120]);
export const isEmptyCombi = (rec) => !rec || STEPS.every((_x, k) => (rec[k] >> 2 & 31) === NO_SONG);
/** -> { steps: [{ song: 0-23 | null, section: 0-3, flag }], tempo } */
export const decodeCombi = (rec) => ({ steps: STEPS.map((_x, k) => { const n = rec[k] >> 2 & 31; return { song: n === NO_SONG ? null : n, section: rec[k] & 3, flag: rec[k] >> 7 }; }), tempo: rec[6] });
export const encodeCombi = (c, L = MODELS.ddd5) => u8([...c.steps.map((x) => (x.flag ? 0x80 : 0) | (x.song === null ? NO_SONG : clamp(x.song, 0, L.songs - 1)) << 2 | x.section & 3), clamp(c.tempo, 40, 250)]);
/**
 * The fill-in steps without a song beside a rhythm that has one: ['Fa', 'Fb']. The unit's program looks for them in the wrong
 * place: the fill-in key during that rhythm makes it run wild, reset and clear its memory (tests/korg-ddd5-emu.test.js).
 */
export const riskOf = (rec) => { const { steps } = decodeCombi(rec); return [0, 2].filter((k) => steps[k].song !== null && steps[k + 1].song === null).map((k) => STEPS[k + 1][0]); };
/** The same fault the other way round: a fill-in step whose pattern is PTN31 (1Fh) counts as none and does not play. */
export const muteFills = (rec, songOf) => { const { steps } = decodeCombi(rec); return [1, 3].filter((k) => steps[k].song !== null && songOf(steps[k].song)[SONG_FIXED + steps[k].section] === NO_SONG).map((k) => STEPS[k][0]); };

// ------------------------------------------------------------------ the whole memory
/** -> { sets: [bytes], songs: [bytes], patterns: [record], combis: [bytes] }; throws when the image is not a memory. */
export function parseMemory(image, L) {
  if (image?.length !== sizeOf(L)) bad(L, 'it has the wrong size');
  const at = (a) => a - L.from, part = (a, n) => u8(image.subarray(at(a), at(a) + n));
  const m = { sets: [], songs: [], patterns: [], combis: [] };
  for (let i = 0; i < L.sets; i++) m.sets.push(part(L.setAt + L.setSize * i, L.setSize));
  for (let i = 0; i < L.songs; i++) m.songs.push(part(L.songAt + L.songSize * i, L.songSize));
  for (let i = 0; i < L.combis; i++) m.combis.push(part(L.combiAt + L.combiSize * i, L.combiSize));
  let next = word(image, at(L.dirAt));
  for (let i = 0; i < L.patterns; i++) {
    const e = at(L.dirAt + DIR * i), p = word(image, e), len = word(image, e + 2), bars = image[e + 4];
    if (p !== next || p < L.edit || p + len > L.top || bars < 1 || bars > 99 || len < bars + 2) bad(L, `pattern ${pp(i)} is not where it should be`);
    const rec = u8([...image.subarray(e + 4, e + DIR), ...image.subarray(at(p), at(p) + len)]);
    try { decodePattern(rec); } catch { bad(L, `pattern ${pp(i)} does not read`); }
    m.patterns.push(rec); next = p + len;
  }
  if (next !== L.top) bad(L, 'the patterns do not end at the top');
  return m;
}
export const usedBytes = (m) => m.patterns.reduce((n, r) => n + r.length - HEAD, 0);
export const roomBytes = (L) => L.top - L.edit;
export const freeBytes = (m, L) => roomBytes(L) - usedBytes(m);
/** The image of a memory; throws when the patterns do not fit. */
export function buildMemory(m, L) {
  const free = freeBytes(m, L);
  if (free < 0) throw new Error(`Too much for the ${L.name}: the patterns are ${-free} bytes over. Clear or shorten patterns.`);
  const image = new Uint8Array(sizeOf(L)), at = (a) => a - L.from;
  m.sets.forEach((s, i) => image.set(s.subarray(0, L.setSize), at(L.setAt + L.setSize * i)));
  m.songs.forEach((s, i) => image.set(s.subarray(0, L.songSize), at(L.songAt + L.songSize * i)));
  for (let i = 0; i < L.combis; i++) image.set((m.combis?.[i] ?? emptyCombi()).subarray(0, L.combiSize), at(L.combiAt + L.combiSize * i));
  let p = L.top - usedBytes(m);
  putWord(image, at(L.freeAt), p - L.edit);
  m.patterns.forEach((rec, i) => {
    const e = at(L.dirAt + DIR * i), len = rec.length - HEAD;
    putWord(image, e, p); putWord(image, e + 2, len); image.set(rec.subarray(0, HEAD), e + 4);
    image.set(rec.subarray(HEAD), at(p)); p += len;
  });
  image[at(L.top)] = L.topByte;
  return image;
}
/** A memory as the unit keeps it after a load (MODELS.kept): what the editor sends, so that it reads back the same. */
export function asKept(m, L) {
  const sets = m.sets.map((s) => { const d = u8(s); for (const [at, v] of L.kept ?? []) d[at] = v; return d; });
  return { ...m, sets };
}
export const emptyMemory = (L, sets = null) => ({
  sets: Array.from({ length: L.sets }, (_, i) => u8(sets?.[i] ?? new Uint8Array(L.setSize))),
  songs: Array.from({ length: L.songs }, (_, i) => emptySong(i, L)),
  patterns: Array.from({ length: L.patterns }, (_, i) => emptyPattern(i)),
  combis: Array.from({ length: L.combis }, emptyCombi),
});

// ------------------------------------------------------------------ the editor's copy, a state per open device
export const WHAT = ['patterns', 'songs', 'combis'];
/** A place with nothing in it, as the unit keeps it. */
export const emptyOf = (what, i, L = MODELS.ddd1) => (what === 'patterns' ? emptyPattern(i) : what === 'songs' ? emptySong(i, L) : emptyCombi());
const states = new WeakMap();
export function stateOf(x) {
  const key = x?.loadedKeys ?? x?.loaded ?? x;
  if (!states.has(key)) states.set(key, { copy: null, at: 0, before: null, patterns: new Map(), songs: new Map(), combis: new Map(), place: { patterns: 0, songs: 0 }, tempo: null });
  return states.get(key);
}
export const itemAt = (st, what, i, L = MODELS.ddd1) => (st[what].has(i) ? st[what].get(i) : st.copy ? st.copy[what][i] : emptyOf(what, i, L));
/** Keep an edit; one that is as the copy holds it is no edit. */
export function keep(st, what, i, rec, L = MODELS.ddd1) {
  if (same(rec, st.copy ? st.copy[what][i] : emptyOf(what, i, L))) st[what].delete(i); else st[what].set(i, u8(rec));
}
export const flat = (sets) => u8(sets.flatMap((s) => [...s]));
/** The memory `base` with every change on top. Of the settings only the bytes changed here: what changed on the panel stays. */
export function merged(st, sets, base, L = MODELS.ddd1) {
  const m = { ...base, sets: base.sets.map(u8), songs: [...base.songs], patterns: [...base.patterns], combis: [...base.combis] };
  for (const what of WHAT) for (const [i, rec] of st[what]) m[what][i] = rec;
  if (sets && st.copy) { const old = flat(st.copy.sets); sets.forEach((v, k) => { if (v !== old[k]) m.sets[Math.floor(k / L.setSize)][k % L.setSize] = v; }); }
  return m;
}
export const clearEdits = (st) => WHAT.forEach((what) => st[what].clear());
/** After a read: edits that say the same as the unit are done. */
export const settle = (st) => WHAT.forEach((what) => { for (const [i, rec] of st[what]) if (same(st.copy[what][i], rec)) st[what].delete(i); });
export const placeName = (what, i, L = MODELS.ddd1) => (what === 'patterns' ? `PTN${pp(i)}` : what === 'songs' ? `${L.songWord}${String(i).padStart(L.songDigits, '0')}` : what === 'combis' ? `CMBN${i + 1}` : `Instrument setting ${i}`);
export const differences = (a, b, L = MODELS.ddd1) => ['sets', ...WHAT].flatMap((what) => a[what].flatMap((rec, i) => (same(rec, b[what][i]) ? [] : [placeName(what, i, L)])));
