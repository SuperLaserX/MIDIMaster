// Behringer RD-8, OS 2.0.6: its SysEx messages and the three kinds of data they carry. From its own OS, run in an emulator
// (tools/behringer/rd8_emu.py); docs/devices/behringer-rd8.md.
//
//   F0 00 20 32 00 01 1E dev cmd ... F7      dev: 0-15; 0 reaches any unit
//   77 flags song pattern                    asks for a dump
//   78 flags song pattern <packed data>      a dump. Flags: 00 / 01 the song / pattern in use, 10 / 11 as stored, 20 the
//                                            settings. Written with 40 / 41 it is stored, and in use too when it is of the
//                                            song in use. 10 is never written: the OS then stores the song in use instead.
// Never sent from here: 7D (starts all over) and 03 30 (its loader).

export const PATTERN = 888, SONG = 116, SETTINGS = 128, SONGS = 16, STEPS = 64;
export const F = { SONG: 0x00, PATTERN: 0x01, STORED_SONG: 0x10, STORED_PATTERN: 0x11, SETTINGS: 0x20, STORE_SONG: 0x40, STORE_PATTERN: 0x41 };
const SIZES = { [F.SONG]: SONG, [F.PATTERN]: PATTERN, [F.SETTINGS]: SETTINGS };
const kindOf = (flags) => (flags & 0x20 ? F.SETTINGS : flags & 1);
const HEAD = [0xf0, 0x00, 0x20, 0x32, 0x00, 0x01, 0x1e];

/** Eight bytes for seven: first their high bits, then the rest; the last group is filled with zeros. */
export function pack(d) {
  const out = [];
  for (let i = 0; i < d.length; i += 7) {
    let high = 0;
    for (let k = 0; k < 7; k++) high |= ((d[i + k] ?? 0) >> 7) << k;
    out.push(high);
    for (let k = 0; k < 7; k++) out.push((d[i + k] ?? 0) & 127);
  }
  return out;
}
export function unpack(p, size) {
  const out = new Uint8Array(size);
  for (let i = 0, o = 0; o < size; i += 8) for (let k = 0; k < 7 && o < size; k++) out[o++] = (p[i + 1 + k] ?? 0) | (((p[i] >> k) & 1) << 7);
  return out;
}
const packed = (size) => Math.ceil(size / 7) * 8;

export const message = (id, cmd, ...data) => [...HEAD, id & 15, cmd, ...data, 0xf7];
export const M = {
  version: (id) => message(id, 0x08),
  request: (id, flags, song = 0, pattern = 0) => message(id, 0x77, flags, song, pattern),
  storePattern: (id, song, pattern, d) => message(id, 0x78, F.STORE_PATTERN, song, pattern, ...pack(cleanPattern(d))),
  storeSong: (id, song, d) => message(id, 0x78, F.STORE_SONG, song, 0, ...pack(cleanSong(d))),
  /** The analog clock mode travels with 100 added. */
  settings: (id, d) => { const s = cleanSettings(d); s[G.clockMode] += 100; return message(id, 0x78, F.SETTINGS, 0, 0, ...pack(s)); },
  channels: (id, d) => message(id, 0x0e, 0, d[G.midiOut], d[G.midiIn], d[G.usbOut], d[G.usbIn]),
  thru: (id, d) => message(id, 0x28, d[G.toUsb], d[G.softThru], d[G.toMidi]),
  notes: (id, d) => message(id, 0x29, ...Array.from(d.slice(G.notes, G.notes + 11), (v) => v & 127)),
  chain: (id, d) => message(id, 0x2a, d[G.chain]),
  trigger: (id, d, n) => message(id, 0x2c, n, d[G.triggers + n]),
  prefs: (id, d) => message(id, 0x2d, ...d.slice(G.prefs, G.prefs + 15)), // the OS wants a fifteenth value, which it never uses
  clockMode: (id, d) => message(id, 0x1a, 100 + d[G.clockMode]),
  clockSource: (id, d) => message(id, 0x1b, d[G.clockSource]),
  unitId: (id, d) => message(id, 0x00, d[G.id]),
};

// ------------------------------------------------------------------ where things are
/** The settings. */
export const G = { song: 2, pattern: 3, id: 4, clockSource: 5, clockMode: 6, midiIn: 7, midiOut: 8, toUsb: 9, softThru: 10, usbIn: 11, usbOut: 12, toMidi: 13, notes: 14, chain: 25, triggers: 26, prefs: 28, mark: 0x2b };
/** A song. */
export const S = { parts: 2, repeats: 18, next: 34, END: 16 };
/** A pattern. */
export const P = { track: (t) => 2 + STEPS * t, last: 0x302, poly: 0x303, randomVoices: 0x310, randomSteps: 0x31c };
/** The values settings, songs and patterns have in common; masks: a bit for each voice, Bass Drum first. */
const shared = (at, o) => ({ tempo: at, swing: at + 1, probability: at + 2, flam: at + 3, hpf: at + 4, filter: at + 5, automation: at + 6, cutoff: at + 7, poly: at + 71, stepSize: at + 72, ...o });
export const SHARED = {
  settings: shared(0x2c, { advance: 0x75, scroll: 0x76, bus: 0x77, mute: 0x79, solo: 0x7b }),
  song: shared(0x23, { advance: 0x6c, bus: 0x6d, mute: 0x6f, solo: 0x71 }),
  pattern: shared(0x324, { scroll: 0x36d, bus: 0x36e, mute: 0x370, solo: 0x372 }),
};
export const DEFAULT_NOTES = [36, 40, 45, 47, 50, 37, 39, 56, 51, 46, 42];

// ------------------------------------------------------------------ values as the OS puts them right (FUN_08019320, FUN_0801c0c8)
function cleanShared(d, at) {
  const fix = (o, lo, hi, v) => { if (o !== undefined && (d[o] < lo || d[o] > hi)) d[o] = v; };
  fix(at.tempo, 20, 240, 140); fix(at.swing, 50, 75, 50); fix(at.probability, 0, 100, 100); fix(at.flam, 0, 24, 0); fix(at.stepSize, 0, 4, 2);
  for (const o of [at.hpf, at.filter, at.automation, at.poly, at.advance, at.scroll]) fix(o, 0, 1, 0);
}
export function cleanPattern(x) {
  const d = Uint8Array.from(x);
  d[1] = 8;
  if (!d[P.last] || d[P.last] > STEPS) d[P.last] = 16;
  for (let t = 0; t < 12; t++) d[P.poly + t] = Math.min(STEPS, d[P.poly + t]);
  cleanShared(d, SHARED.pattern);
  return d;
}
export function cleanSong(x) {
  const d = Uint8Array.from(x);
  d[0] = 0; d[1] = 8;
  if (d[S.next] > 15) d[S.next] = 0;
  for (let i = 0; i < 16; i++) d[S.parts + i] = Math.min(S.END, d[S.parts + i]);
  cleanShared(d, SHARED.song);
  if (d[S.parts] === S.END) d[SHARED.song.advance] = 0;
  return d;
}
/** Only what the unit's own menus can reach. */
export function cleanSettings(x) {
  const d = Uint8Array.from(x), top = (o, hi) => { if (d[o] > hi) d[o] = 0; };
  d[1] = 8; d[G.mark] = 0xa7;
  for (const [o, hi] of [[G.id, 15], [G.clockSource, 3], [G.clockMode, 4], [G.midiIn, 17], [G.midiOut, 16], [G.usbIn, 17], [G.usbOut, 16], [G.toUsb, 1], [G.softThru, 1], [G.toMidi, 1], [G.chain, 2]]) top(o, hi);
  for (const n of [0, 1]) if (!d[G.triggers + n] || d[G.triggers + n] > 11) d[G.triggers + n] = 1 + n;
  for (let i = 0; i < 11; i++) d[G.notes + i] &= 127;
  for (let i = 0; i < 15; i++) if (d[G.prefs + i] > 2) d[G.prefs + i] = 1;
  if (d[G.prefs + 9] > 1) d[G.prefs + 9] = 1;
  if (!d[G.prefs + 10]) d[G.prefs + 10] = 1;
  cleanShared(d, SHARED.settings);
  return d;
}

// ------------------------------------------------------------------ data to begin with
function startShared(d, at) {
  d[at.tempo] = 140; d[at.swing] = 50; d[at.probability] = 100; d[at.stepSize] = 2;
  d.fill(127, at.cutoff, at.cutoff + STEPS);
}
export function initPattern() {
  const d = new Uint8Array(PATTERN);
  d[1] = 8; d.fill(16, P.last, P.last + 13); startShared(d, SHARED.pattern);
  return d;
}
export function initSong() {
  const d = new Uint8Array(SONG);
  d[1] = 8; d.fill(S.END, S.parts, S.parts + 16); d.fill(1, S.repeats, S.repeats + 16); startShared(d, SHARED.song);
  return d;
}
export function initSettings() {
  const d = new Uint8Array(SETTINGS);
  d[1] = 8; d[G.mark] = 0xa7; d[G.clockMode] = 3; d[G.midiIn] = 16; d[G.usbIn] = 16; d[G.chain] = 2; d[G.triggers] = 6; d[G.triggers + 1] = 8;
  d.set(DEFAULT_NOTES, G.notes); d.fill(1, G.prefs, G.prefs + 14); d[G.prefs] = 2; d[G.prefs + 1] = 2; d[G.prefs + 8] = 2;
  startShared(d, SHARED.settings);
  return d;
}

// ------------------------------------------------------------------ messages in
const starts = (raw, head) => head.every((v, i) => raw[i] === v);
export function parse(raw) {
  if (!raw || raw.length < 10 || !starts(raw, HEAD) || raw[raw.length - 1] !== 0xf7) return null;
  return { id: raw[7], cmd: raw[8], data: raw.slice(9, -1) };
}
/** A dump: { kind: 'pattern' | 'song' | 'settings', song, pattern, data, inUse } or null. OS 1's form is read too (old). */
export function dumpOf(raw) {
  const m = parse(raw);
  if (m) {
    if (m.cmd !== 0x78 || m.data.length < 4) return null;
    const [flags, song, pattern] = m.data, what = kindOf(flags), size = SIZES[what];
    if (m.data.length !== 3 + packed(size) || song > 15 || pattern > 15) return null;
    const data = unpack(m.data.slice(3), size);
    if (what === F.SETTINGS) { data[G.clockMode] = (data[G.clockMode] + 156) & 255; return { kind: 'settings', data }; }
    return { kind: what ? 'pattern' : 'song', song, pattern: what ? pattern : 0, data, inUse: !(flags & 0x10) };
  }
  if (!isOld(raw) || raw[8] !== 0x30) return null;
  const old = OLD[raw[7]];
  if (!old || raw.length !== old.at + packed(old.size) + 1) return null;
  const song = old.song ? raw[old.song] : null, pattern = old.pattern ? raw[old.pattern] : 0;
  if (song > 15 || pattern > 15) return null;
  return { kind: old.kind, song, pattern, data: unpack(raw.slice(old.at, -1), old.size), inUse: song === null, old: true };
}
/** The dumps of OS 1, which OS 2 still takes: F0 00 20 32 30 .. 10 kind 30 ... (its FUN_0801caf4). */
const OLD = {
  2: { kind: 'pattern', at: 17, size: PATTERN, song: 15, pattern: 16 }, 6: { kind: 'pattern', at: 16, size: PATTERN, pattern: 15 },
  4: { kind: 'song', at: 16, size: SONG, song: 15 }, 8: { kind: 'song', at: 15, size: SONG },
};
const isOld = (raw) => raw.length > 100 && starts(raw, [0xf0, 0, 0x20, 0x32, 0x30]) && raw[6] === 0x10 && raw[raw.length - 1] === 0xf7;
export const isOwn = (raw) => !!parse(raw) || isOld(raw);
/** What the unit says to a message that sets something, over USB only: true taken, false refused, null: no such answer. */
export function answerOf(raw) { const m = parse(raw); return m?.cmd === 0x01 ? m.data[0] === 0 : null; }
/** The message that puts a dump back where it came from (one in use without a song's number: into the song in use). */
export function storeOf(x, id = 0) {
  if (x.kind === 'settings') return M.settings(id, x.data);
  if (x.song === null) return message(id, 0x78, x.kind === 'song' ? F.SONG : F.PATTERN, 0, x.pattern, ...pack(x.kind === 'song' ? cleanSong(x.data) : cleanPattern(x.data)));
  return x.kind === 'song' ? M.storeSong(id, x.song, x.data) : M.storePattern(id, x.song, x.pattern, x.data);
}
export const same = (a, b) => a?.length === b?.length && a.every((v, i) => v === b[i]);
