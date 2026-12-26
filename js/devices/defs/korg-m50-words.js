// Korg M50 family: the order of the bytes in a value of two or four bytes. The M50 and M3 keep the high byte first, the KROME (T.WORDS)
// the low byte first. The pages have the M50's order; this file turns the data of the KROME's messages and files. docs/devices/korg-krome.md.
import { places, SONG_SIZE } from './korg-m50-song.js';

const PART = 0xa44, EVENT = 8, TEMPO_CHANGE = 0x6b;
/** The values of one item: [offset, bytes]. T.WORDS: { kind: [[first, step, how many, step of the runs, how many runs]] }. */
function wordsOf(T, kind) {
  const kept = (T.wordLists ??= {});
  if (kept[kind]) return kept[kind];
  const from = (rows) => rows.flatMap(([a, step, n, far = 0, runs = 1]) => Array.from({ length: n * runs }, (_, i) => [a + step * (i % n) + far * Math.floor(i / n), 2]));
  const song = () => [...from(T.WORDS.song), [0xa48, 2], ...places(T.size.song - SONG_SIZE).map((at) => [at, 4])];
  const make = {
    song: () => [PART, song().filter(([o]) => o < PART)], control: () => [T.size.song - PART, song().filter(([o]) => o >= PART).map(([o, n]) => [o - PART, n])], whole: () => [T.size.song, song()],
    cue: () => [0x1ac, [[24, 2]]], drum: () => [32, [[28, 4]]],
  }[kind] ?? (() => [T.size[kind], from(T.WORDS[kind] ?? [])]);
  return (kept[kind] = make());
}
/** Song events: the place at 6-7 in all but the parts of a SysEx message (7), the value at 4-5 where it is one number (bars, patterns, the end,
 *  notes, tempo). Controllers, programs, bends and pressure have two single bytes there (KROME C02A28B4). */
function orderedEvents(d) {
  const out = Uint8Array.from(d), turn = (a) => { [out[a], out[a + 1]] = [out[a + 1], out[a]]; };
  for (let at = 0; at + EVENT <= out.length; at += EVENT) { const type = out[at]; if (type === 7) continue; turn(at + 6); if (type < 4 || type === 9 || (type === 11 && out[at + 1] === TEMPO_CHANGE)) turn(at + 4); }
  return out;
}
/** Data of one item or of several one after another, with the values turned: a copy. Twice gives the first back. The same data for a model with
 *  the pages' order. kind: as in the messages, or `whole`, a song in one piece, or `drums`, a drum pattern's record with its events. */
export function ordered(T, kind, d) {
  if (!T.WORDS || !kind) return d;
  if (kind === 'drums') { const out = new Uint8Array(d.length); out.set(ordered(T, 'drum', d.slice(0, 32))); out.set(ordered(T, 'events', d.slice(32)), 32); return out; }
  if (kind === 'drumEvents') return ordered(T, 'events', d);
  if (kind === 'events') return orderedEvents(d);
  const [size, words] = wordsOf(T, kind), out = Uint8Array.from(d);
  for (let at = 0; at < out.length; at += size) for (const [o, n] of words) { const a = at + o; if (a + n <= out.length) for (let i = 0; i < n >> 1; i++) { const x = out[a + i]; out[a + i] = out[a + n - 1 - i]; out[a + n - 1 - i] = x; } }
  return out;
}
