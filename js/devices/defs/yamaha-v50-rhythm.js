// Yamaha V50 rhythm machine: the memory of its 100 patterns and 8 rhythm songs ("LM  8073RY") as groove patterns and songs.
// From the V50 V1.03 program; checked in its emulator (tools/yamaha/check_v50.mjs). docs/devices/yamaha-v50.md.
//
//   F0 43 0n 7E  { hh ll  "LM  8073RY"  characters  checksum } ...  F7      each byte as two characters 0-9 A-F, up to
//                                                                          2043 bytes a block; the whole area each time
//   the area (addresses from 0): 000 100 pattern pointers, 0C8 8 song pointers (bit 15: there is one; from 1E2),
//     0D8 bytes used, 0DA 100 time signatures (bits 0-4 beats - 1, 5-6: /4, /8, /16), 13E 100 lengths (bars - 1),
//     1A2 8 song names of 8, 1E2 the patterns and songs one after the other
//   pattern (48 ticks a quarter note): 80-FF wait (b & 7Fh) ticks, else an instrument (0-60; + 40h: a level byte
//     follows, -5..+2 as 7 bits)
//   song: 00-C7 pattern (100 up: preset), C8 repeat from here, C9 n C9 repeat to here n times, CA v CA volume, CB t n CB
//     tempo change t over n bars, CC c CC mark (character c + 20h)

import { checksum } from './yamaha-dx-sysex.js';
import { sortEvents, barTicks, isNote } from '../generic/groove/model.js';

export const PPQ = 48;
export const PATTERNS = 100;
export const SONGS = 8;
export const NOTE0 = 36; // the pattern page's note of instrument 0 (the V50 numbers them 0-60)
/** The 61 instruments, as the V50 writes them (program ROM IC723, bank 4, 9AB4h). */
export const INSTRUMENTS = [
  'BD 1', 'BD 2', 'BD 3', 'H.BD', 'GateBD', 'E.BD', 'SD 1', 'SD 2', 'PiclSD', 'H.SD 1',
  'H.SD 2', 'GateSD', 'E.SD', 'Rim 1', 'Rim 2', 'Tom 1', 'Tom 2', 'Tom 3', 'Tom 4', 'F.Tom1',
  'F.Tom2', 'F.Tom3', 'F.Tom4', 'E.Tom1', 'E.Tom2', 'E.Tom3', 'E.Tom4', 'HHclos', 'HHopen', 'HH1/4o',
  'HHpdl', 'Ride', 'Edge', 'Crash', 'FMprc1', 'FMprc2', 'FMprc3', 'GlsCsh', 'BellTr', 'TimpnH',
  'TimpnL', 'Claps', 'Shaker', 'Cowbel', 'TimblH', 'TimblL', 'WhstlS', 'WhstlL', 'CgaHMT', 'CgaHOP',
  'Cga LO', 'Bgo HI', 'Bgo LO', 'CuicaH', 'CuicaL', 'Ago HI', 'Ago LO', 'Tambrn', 'Claves', 'Cstnt',
  'VbrSlp',
];
/** The velocities the rhythm machine plays its levels -5..+2 with. */
export const LEVEL_VEL = [10, 16, 28, 40, 52, 64, 86, 127];
const SONG_PTR = 0xc8, USED = 0xd8, SIG = 0xda, LEN = 0x13e, NAMES = 0x1a2;
export const DATA = 0x1e2;
/** The area's size in the V50 (3800h-5FFFh). */
export const AREA = 0x2800;
const HEADER = [...'LM  8073RY'].map((c) => c.charCodeAt(0));
const BLOCK = 0x7fb;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));
const word = (d, a) => (d[a] << 8) | d[a + 1];

/** The rhythm memory message of the area's bytes. */
export function rhythmMessage(ch, area) {
  const out = [0xf0, 0x43, ch & 15, 0x7e];
  for (let p = 0; p < area.length; p += BLOCK) {
    const data = [...HEADER, ...Array.from(area.slice(p, p + BLOCK)).flatMap((b) => [...b.toString(16).toUpperCase().padStart(2, '0')].map((c) => c.charCodeAt(0)))];
    out.push(data.length >> 7, data.length & 0x7f);
    for (const b of data) out.push(b);
    out.push(checksum(data));
  }
  out.push(0xf7);
  return out;
}
/** { bytes, ok, channel } of a rhythm memory message, or null for another message. */
export function parseRhythm(raw) {
  if (!raw || raw[0] !== 0xf0 || raw[1] !== 0x43 || raw[2] & 0xf0 || raw[3] !== 0x7e || raw.at?.(-1) !== 0xf7) return null;
  if (String.fromCharCode(...raw.slice(6, 16)) !== 'LM  8073RY') return null;
  const bytes = [];
  let ok = true;
  for (let p = 4; p < raw.length - 1;) {
    const n = (raw[p] << 7) | raw[p + 1];
    if (n < 10 || p + 2 + n >= raw.length - 1) { ok = false; break; }
    const data = Array.from(raw.slice(p + 2, p + 2 + n));
    if (checksum(data) !== raw[p + 2 + n]) ok = false;
    for (let i = 10; i + 1 < n; i += 2) bytes.push(parseInt(String.fromCharCode(data[i], data[i + 1]), 16) & 0xff);
    p += n + 3;
  }
  if (bytes.length < DATA || bytes.length < DATA + word(bytes, USED)) ok = false;
  return { bytes: Uint8Array.from(bytes), ok, channel: raw[2] & 15 };
}

const SIG_DEN = [4, 8, 16, 16];
/** The area as { patterns: [{ bytes, sig, bars } | null], songs: [{ name, bytes }] }. */
export function openArea(area) {
  const used = word(area, USED);
  const at = (a) => { const v = word(area, a); return v & 0x8000 ? v & 0x7fff : null; };
  const all = [...Array.from({ length: PATTERNS }, (_, i) => at(2 * i)), ...Array.from({ length: SONGS }, (_, i) => at(SONG_PTR + 2 * i))];
  const starts = all.filter((x) => x !== null).sort((a, b) => a - b);
  const cut = (from) => (from === null ? null : Array.from(area.slice(DATA + from, DATA + Math.min(used, starts.find((x) => x > from) ?? used))));
  return {
    patterns: Array.from({ length: PATTERNS }, (_, i) => ({ bytes: cut(all[i]), sig: area[SIG + i], bars: (area[LEN + i] & 3) + 1 })),
    songs: Array.from({ length: SONGS }, (_, i) => ({ name: Array.from(area.slice(NAMES + 8 * i, NAMES + 8 * i + 8)), bytes: cut(all[PATTERNS + i]) })),
  };
}
/** The area of openArea's parts, packed from its start. */
export function closeArea({ patterns, songs }) {
  const head = new Uint8Array(DATA), data = [];
  const put = (a, bytes) => {
    if (!bytes) return;
    const at = data.length | 0x8000;
    head[a] = at >> 8; head[a + 1] = at & 255;
    for (const b of bytes) data.push(b);
  };
  patterns.forEach((p, i) => { put(2 * i, p.bytes); head[SIG + i] = p.sig; head[LEN + i] = p.bars - 1; });
  songs.forEach((s, i) => { put(SONG_PTR + 2 * i, s.bytes?.length ? s.bytes : null); head.set(s.name, NAMES + 8 * i); });
  if (DATA + data.length > AREA) throw new Error(`The V50's rhythm memory is full: ${data.length} bytes of ${AREA - DATA}. Shorten or clear a pattern.`);
  head[USED] = data.length >> 8; head[USED + 1] = data.length & 255;
  const out = new Uint8Array(DATA + data.length);
  out.set(head); out.set(data, DATA);
  return out;
}
export const emptyArea = () => closeArea({
  patterns: Array.from({ length: PATTERNS }, () => ({ bytes: null, sig: 3, bars: 1 })),
  songs: Array.from({ length: SONGS }, () => ({ name: [...'NewSong '].map((c) => c.charCodeAt(0)), bytes: null })),
});

// ------------------------------------------------------------------ patterns
export const RHYTHM_PARTS = [{ key: 'r', label: 'Rhythm', kind: 'drum', kit: 'v50', channel: 9, range: [NOTE0, NOTE0 + 60] }];
export const kit = () => ({ key: 'v50', label: 'V50 rhythm', map: INSTRUMENTS.map((sound, i) => ({ note: NOTE0 + i, sound, label: sound })) });
const levelOf = (vel) => LEVEL_VEL.reduce((b, v, i) => (Math.abs(v - vel) < Math.abs(LEVEL_VEL[b] - vel) ? i : b), 0) - 5;

/** One of openArea's patterns as a groove pattern. */
export function toPattern({ bytes, sig = 3, bars = 1 }, { tempo = 120, channel = 9 } = {}) {
  const p = { name: '', ppq: PPQ, timeSig: [(sig & 31) + 1, SIG_DEN[(sig >> 5) & 3]], tempo, swing: 0.5, parts: RHYTHM_PARTS.map((x) => ({ ...x, channel })), events: [] };
  p.length = barTicks(p) * bars;
  let tick = 0;
  for (let i = 0; i < (bytes?.length ?? 0); i++) {
    const b = bytes[i];
    if (b & 0x80) { tick += b & 0x7f; continue; }
    const level = b & 0x40 ? ((bytes[++i] & 0x7f) << 25) >> 25 : 0;
    if ((b & 0x3f) < INSTRUMENTS.length) p.events.push({ part: 'r', tick, note: NOTE0 + (b & 0x3f), vel: LEVEL_VEL[clamp(level, -5, 2) + 5], gate: PPQ / 8 });
  }
  return sortEvents(p);
}
/** A groove pattern as openArea's { bytes, sig, bars } (bytes null: an empty place). */
export function fromPattern(p) {
  const bar = barTicks(p);
  const bars = clamp(p.length / bar, 1, 4);
  const den = SIG_DEN.indexOf(p.timeSig?.[1] ?? 4);
  if (den < 0) throw new Error(`The V50's rhythm patterns have no ${p.timeSig.join('/')} time.`);
  const sig = ((p.timeSig?.[0] ?? 4) - 1) | (den << 5);
  const ev = p.events.filter((e) => isNote(e) && e.tick < bars * bar && e.note >= NOTE0 && e.note < NOTE0 + INSTRUMENTS.length)
    .map((e, i) => ({ e, i })).sort((a, b) => a.e.tick - b.e.tick || a.i - b.i).map((x) => x.e);
  if (!ev.length) return { bytes: null, sig, bars };
  const out = [0x80];
  const wait = (n) => { for (let left = n; left > 0; left -= 127) out.push(0x80 | Math.min(127, left)); };
  let at = 0;
  for (const e of ev) {
    wait(e.tick - at); at = e.tick;
    const level = levelOf(e.vel);
    out.push((e.note - NOTE0) | (level ? 0x40 : 0));
    if (level) out.push(level & 0x7f);
  }
  wait(bars * bar - at);
  return { bytes: out, sig, bars };
}

// ------------------------------------------------------------------ rhythm songs
export const NONE = 200;
const CMD = { 0xc8: 1, 0xc9: 3, 0xca: 3, 0xcb: 4, 0xcc: 3 }; // the bytes of each command
const signed8 = (b) => (b << 24) >> 24;
/** What a step's commands say: the first of each kind (before the pattern: mark, volume, tempo, repeats from here; after it: repeat to here). */
function fieldsOf(raw) {
  const f = { mark: 0, vol: NONE, tempoBy: NONE, over: 1, from: 0, to: -1 };
  for (let i = 0; i < raw.pre.length; i += CMD[raw.pre[i]] ?? 1) {
    const [c, a, b] = raw.pre.slice(i, i + 3);
    if (c === 0xc8) f.from++;
    else if (c === 0xca && f.vol === NONE) f.vol = signed8(a);
    else if (c === 0xcb && f.tempoBy === NONE) { f.tempoBy = signed8(a); f.over = b; } else if (c === 0xcc && !f.mark) f.mark = a + 1;
  }
  if (raw.post[0] === 0xc9) f.to = raw.post[1];
  return f;
}
const KEYS = ['mark', 'vol', 'tempoBy', 'over', 'from', 'to'];
function bytesOf(s) {
  if (s.raw) { const f = fieldsOf(s.raw); if (KEYS.every((k) => f[k] === s[k])) return [...s.raw.pre, s.pattern, ...s.raw.post]; }
  return [
    ...(s.mark ? [0xcc, s.mark - 1, 0xcc] : []), ...((s.vol ?? NONE) !== NONE ? [0xca, s.vol & 255, 0xca] : []),
    ...((s.tempoBy ?? NONE) !== NONE ? [0xcb, s.tempoBy & 255, s.over ?? 1, 0xcb] : []), ...Array(s.from ?? 0).fill(0xc8),
    s.pattern, ...((s.to ?? -1) >= 0 ? [0xc9, s.to, 0xc9] : []),
  ];
}
/** A rhythm song's bytes as a groove song; what its columns cannot show is kept (step.raw, song.tail). */
export function toSong(name, bytes) {
  const steps = [];
  let pre = [];
  for (let i = 0; i < (bytes?.length ?? 0);) {
    const b = bytes[i];
    if (b < NONE) { steps.push({ pattern: b, raw: { pre, post: [] } }); pre = []; i++; continue; }
    const cmd = bytes.slice(i, i + (CMD[b] ?? 1));
    if (b === 0xc9 && steps.length && !pre.length) steps.at(-1).raw.post.push(...cmd); else pre.push(...cmd);
    i += cmd.length;
  }
  return { name, steps: steps.map((s) => ({ ...s, ...fieldsOf(s.raw) })), tail: pre };
}
export const fromSong = (song) => [...song.steps.flatMap(bytesOf), ...(song.tail ?? [])];

const sgn = (v) => (v > 0 ? `+${v}` : String(v));
const change = (what) => [[NONE, '–'], ...Array.from({ length: 199 }, (_, i) => [i - 99, `${what} ${sgn(i - 99)}`])];
export const SONG_COLUMNS = [
  { key: 'mark', label: 'Mark', options: [[0, '–'], ...Array.from({ length: 95 }, (_, i) => [i + 1, i ? String.fromCharCode(32 + i) : 'space'])] },
  { key: 'vol', label: 'Volume', options: change('Vol') },
  { key: 'tempoBy', label: 'Tempo', options: change('Tempo') },
  { key: 'over', label: 'over bars', min: 0, max: 99 },
  { key: 'from', label: 'Repeat from', options: [[0, '–'], [1, 'here'], [2, 'here, twice'], [3, 'here, 3 times']] },
  { key: 'to', label: 'Repeat to', options: [[-1, '–'], ...Array.from({ length: 100 }, (_, n) => [n, `here × ${n}`])] },
];
