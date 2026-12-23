// Korg Trinity songs: the whole sequencer memory (message 48, a .SNG file) taken apart, and a song's settings as a page.
//
// Memory: 21 addresses (the start, then songs S00-S19, 0: no such song), then the songs one after the other. A song is 3900 bytes
// of settings and its events; its own addresses (17 event lists, 100 patterns) are kept here as distances from the song's start.

import { text, putText } from './korg-trinity-codec.js';
import { LAYOUT, partAt, nameField, nameKeys, TRINITY, series } from './korg-trinity-params.js';
import { initMulti } from './korg-trinity-init.js';
import * as F from './korg-trinity-fx.js';

export const SONGS = 20;
export const SONG = 3900;
const HEAD = 84;
const START = 0xff016f08; // where the memory begins in OS 2.41; the unit moves what begins elsewhere
const POINTERS = [...Array.from({ length: 17 }, (_, t) => 804 + 4 * t), ...Array.from({ length: 100 }, (_, n) => 872 + 24 * n + 20)];
const get32 = (d, at) => ((d[at] << 24) | (d[at + 1] << 16) | (d[at + 2] << 8) | d[at + 3]) >>> 0;
const put32 = (d, at, v) => { d[at] = v >>> 24; d[at + 1] = (v >> 16) & 255; d[at + 2] = (v >> 8) & 255; d[at + 3] = v & 255; };
export const songName = (n) => `S${String(n).padStart(2, '0')}`;

/** Songs from their addresses in bytes that begin at address `start`, `base` bytes into d: [{n, data}]. */
function cut(d, pointers, start, base) {
  const there = pointers.map((p, n) => ({ n, p })).filter((x) => x.p);
  const out = [];
  there.forEach(({ n, p }, i) => {
    const from = p - start + base;
    const to = i + 1 < there.length ? there[i + 1].p - start + base : d.length;
    if (from < base || to > d.length || to - from < SONG) return;
    const data = Uint8Array.from(d.slice(from, to));
    for (const at of POINTERS) { const x = get32(data, at); if (x) put32(data, at, x - p); }
    out.push({ n, data });
  });
  return out;
}
/** The record of a 48 message -> its songs, or null. */
export function readMemory(d) {
  if (!d || d.length < HEAD) return null;
  return cut(d, Array.from({ length: SONGS }, (_, n) => get32(d, 4 + 4 * n)), get32(d, 0), HEAD);
}
function place(songs, start) {
  const pointers = Array(SONGS).fill(0);
  let at = start;
  const parts = [...songs].sort((a, b) => a.n - b.n).map(({ n, data }) => {
    const x = Uint8Array.from(data);
    for (const o of POINTERS) { const v = get32(x, o); if (v) put32(x, o, v + at); }
    pointers[n] = at; at += x.length;
    return x;
  });
  return { pointers, parts, end: at };
}
const join = (size, parts) => { const out = new Uint8Array(size); for (const [at, x] of parts) out.set(x, at); return out; };
/** The songs as the record of a 48 message. */
export function writeMemory(songs) {
  const { pointers, parts, end } = place(songs, START);
  const out = new Uint8Array(HEAD + end - START);
  put32(out, 0, START); pointers.forEach((p, n) => put32(out, 4 + 4 * n, p));
  let at = HEAD; for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

// ------------------------------------------------------------------ .SNG files: a head, 22 addresses, 20 names, the songs
const SNG = { pointers: 24, names: 112, songs: 452 };
export function readSng(b) {
  if (!b || b.length < SNG.songs || String.fromCharCode(...b.slice(0, 5)) !== 'KORG;' || b[5] !== 1) return null;
  return cut(b, Array.from({ length: SONGS }, (_, n) => get32(b, SNG.pointers + 4 + 4 * n)), get32(b, SNG.pointers), SNG.songs);
}
export function writeSng(songs) {
  const start = 0xff0170b0;
  const { pointers, parts, end } = place(songs, start);
  const out = join(SNG.songs + end - start, [[0, Uint8Array.from([0x4b, 0x4f, 0x52, 0x47, 0x3b, 1, 1, 2])]]);
  [start, ...pointers, end].forEach((p, i) => put32(out, SNG.pointers + 4 * i, p));
  for (const { n, data } of songs) out.set(data.slice(0, 16), SNG.names + 17 * n);
  let at = SNG.songs; for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

// ------------------------------------------------------------------ one song
/** A plain song: its settings, and the few bytes that stand for no events yet. */
export function newSong() {
  const d = initMulti().slice(HEAD);
  putText(d, 0, 16, 'NEW SONG');
  put32(d, 868, SONG); // the seventeenth list begins behind the settings
  d.fill(255, 3784, 3788); d[3784] = d[3785] = 0; // every track INT
  return d;
}
export const initSong = () => newSong().slice(0, SONG);
// what the unit keeps by itself: the time signature it works out from the events, where the events are
const OWN = [[540, 1], [804, 68], ...Array.from({ length: 100 }, (_, n) => [872 + 24 * n + 16, 8])];
/** The page's settings put into a song; its events stay. */
export function withSettings(song, page) {
  const out = Uint8Array.from(song);
  out.set(page.slice(0, SONG));
  for (const [at, n] of OWN) out.set(song.slice(at, at + n), at);
  return out;
}

// ------------------------------------------------------------------ the page
const L = LAYOUT.song;
const STATUS = ['BTH', 'EXT', 'INT', 'OFF']; // the unit's two masks: bit 0 of the value in 3784, bit 1 in 3786
const bit = (at, t) => [at + (t < 8 ? 1 : 0), t & 7];
const getBit = (d, at, t) => { const [b, k] = bit(at, t); return (d[b] >> k) & 1; };
const setBit = (d, at, t, v) => { const [b, k] = bit(at, t); d[b] = (d[b] & ~(1 << k)) | (v ? 1 << k : 0); };
const opts = (...t) => t.map((x, i) => [i, x]);
const common = (key, label, group, offset, more) => ({ key, label, group, section: 'common', offset, ...more });
const status = (t) => ({
  key: `t${t}Status`, label: 'Status', group: 'Part', section: `t${t}`, part: t, offset: 3784, size: 4, min: 0, max: 3, options: [[2, 'INT'], [1, 'EXT'], [0, 'BTH'], [3, 'OFF']],
  get: (d) => getBit(d, 3784, t) | (getBit(d, 3786, t) << 1), set: (d, v) => { setBit(d, 3784, t, v & 1); setBit(d, 3786, t, v >> 1); },
});
const mute = (t) => ({ key: `t${t}Mute`, label: 'Mute', group: 'Part', section: `t${t}`, part: t, offset: 802, size: 2, min: 0, max: 1, options: opts('OFF', 'ON'), get: (d) => getBit(d, 802, t), set: (d, v) => setBit(d, 802, t, v) });
const nameAt = (at, key, label, section, group) => nameKeys(at, key).map((p) => ({ ...p, label: `${label} ${p.label}`, section, group }));
const S = series(TRINITY);
export const SONG_PARAMS = [
  ...S.SONG_PARAMS.flatMap((p) => (/^t\d+Status$/.test(p.key) ? [status(p.part), mute(p.part)] : [p])),
  common('tempo', 'Tempo', 'Tempo', 541, { min: 40, max: 240 }), common('tempomode', 'Tempo Mode', 'Tempo', 545, { shift: 5, bits: 1, options: opts('Auto', 'Manual') }),
  common('precount', 'Precount', 'Metronome', 544, { min: 0, max: 2, options: opts('0', '1', '2') }), common('metroout', 'Output', 'Metronome', 543, { min: 0, max: 2, options: opts('L', 'L+R', 'R') }), common('metrolevel', 'Level', 'Metronome', 542, { min: 0, max: 99 }),
  common('chain', 'Chain To Song', 'Next Song', 545, { shift: 7, bits: 1, options: opts('OFF', 'ON') }), common('next', 'Song', 'Next Song', 545, { shift: 0, bits: 5, min: 0, max: SONGS - 1, options: Array.from({ length: SONGS }, (_, i) => [i, songName(i)]) }),
  common('continue', 'Continue', 'Next Song', 545, { shift: 6, bits: 1, options: opts('OFF', 'ON') }),
  ...Array.from({ length: 4 }, (_, n) => [
    { key: `a${n}level`, label: 'Level', group: `Audio track ${n + 1}`, section: 'audio', offset: 3788 + 28 * n + 16, min: 0, max: 127 }, { key: `a${n}pan`, label: 'Pan', group: `Audio track ${n + 1}`, section: 'audio', offset: 3788 + 28 * n + 17, min: 0, max: 127, format: F.panText },
    ...nameAt(3788 + 28 * n, `a${n}n`, `Audio ${n + 1}`, 'audio', `Audio track ${n + 1}`),
  ]).flat(),
  ...Array.from({ length: 16 }, (_, t) => nameAt(546 + 16 * t, `t${t}n`, `Track ${t + 1}`, 'names', 'Tracks')).flat(),
  ...Array.from({ length: 100 }, (_, n) => nameAt(872 + 24 * n, `p${n}n`, `Pattern ${n}`, 'names', 'Patterns')).flat(),
];
const field = (at, key, label, section, card) => nameField(at, { label, section, card, keys: Array.from({ length: 16 }, (_, k) => `${key}${k + 1}`), send: () => [] });
const two = (n) => String(n).padStart(2, '0');
export const SONG_NAMES = [
  { ...nameField(0, { keys: Array.from({ length: 16 }, (_, i) => `name${i + 1}`), send: () => [] }) },
  ...Array.from({ length: 16 }, (_, t) => field(546 + 16 * t, `t${t}n`, two(t + 1), 'names', 'Tracks')), ...Array.from({ length: 100 }, (_, n) => field(872 + 24 * n, `p${n}n`, `P${two(n)}`, 'names', 'Patterns')),
  ...Array.from({ length: 4 }, (_, n) => field(3788 + 28 * n, `a${n}n`, `Audio ${n + 1}`, 'audio', 'Audio track names')),
];
export const songText = (d) => text(d, 0, 16);
export { S as TRINITY_PAGES, partAt, STATUS };
