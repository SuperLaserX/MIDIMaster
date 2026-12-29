// Yamaha SEQTRAK (2.00.2): its SysEx messages, blocks and whole sounds, as its own OS takes them and sends them.
// docs/devices/yamaha-seqtrak.md. The messages have the form of the reface units (yamaha-reface-common.js), model 0C.

import * as R from './yamaha-reface-common.js';
import { BLOCKS, SOUNDS } from './yamaha-seqtrak-data.js';

export const MODEL = 0x0c;
export const HEAD = 0x11, FOOT = 0x12, VERSION_AT = [0, 0x7f, 0];
export const VERSION = [1, 1, 0, 0]; // what the unit sends in a whole object between its start and its first block
export const TRACKS = ['Kick', 'Snare', 'Clap', 'Hi-hat 1', 'Hi-hat 2', 'Perc 1', 'Perc 2', 'Synth 1', 'Synth 2', 'DX', 'Sampler'];
export const DX = 9, SAMPLER = 10, PADS = 7, ELEMENTS = 8, USER = 2048, PROJECTS = 8, FIRST_USER = 4096;
/** Synth 1, Synth 2 and DX have the arpeggiator and chords. */
export const hasArp = (track) => track >= 7 && track <= DX;
/** Numbers of the user memory of waves: 392 samples of the factory, then those of the user. Their names, as read last. */
export const FACTORY_SAMPLES = 392, FIRST_SAMPLE = 8192, waveNames = new Map();
export const { parse } = R;
export const change = (at, values, ctx) => R.change(MODEL, at, values, ctx);
export const request = (at, ctx) => { const m = R.change(MODEL, at, [], ctx); m[2] = 0x30 | (m[2] & 15); return m; };
export const bulk = (at, data, ctx) => R.bulk(MODEL, at, data, ctx);
export const blockRequest = (at, ctx) => R.bulkRequest(MODEL, at, ctx);
export const groupRequest = (place, ctx) => R.bulkRequest(MODEL, [HEAD, ...place], ctx);

const S30 = { 0x40: 128, 0x41: 71, 0x42: 72, 0x43: 72, 0x44: 72, 0x45: 72, 0x46: 72, 0x47: 21, 0x49: 68, 0x4a: 68, 0x4b: 24, 0x4c: 24, 0x4d: 128 };
const S31 = [106, 80, 68, 68, 39, 32];
/** The bytes of a block. */
export const sizeAt = (hi, mid) => {
  if (hi === 0x30) return S30[mid] ?? (mid >> 4 === 5 ? 42 : 128);
  if (hi === 0x31) return S31[mid >> 4];
  return { 0x41: 109, 0x42: 71, 0x48: 24, 0x49: 32, 0x50: 112 }[hi];
};
const range = (n) => Array.from({ length: n }, (_, i) => i);
/** Blocks with their places in the data: [{hi, mid, size, at}]. */
const place = (list) => { let at = 0; return list.map(([hi, mid]) => { const size = sizeAt(hi, mid), b = { hi, mid, size, at }; at += size; return b; }); };
const row = (hi, n, step = 16) => range(n).map((i) => [hi, i * step]);
// a sound with track 0 in its addresses
const SOUND = [...row(0x31, 5)], WAVES = [...row(0x41, ELEMENTS), ...row(0x42, ELEMENTS)];
export const LAYOUT = {
  awm: place([...SOUND, [0x31, 0x50], ...WAVES]),
  dx: place([...SOUND, [0x31, 0x50], [0x48, 0], ...row(0x49, 4)]),
  sampler: place([...SOUND, ...WAVES, ...row(0x50, PADS)]),
};
const everyTrack = (hi, n, tracks) => range(n).flatMap((i) => tracks.map((t) => [hi, i * 16 + t]));
const ALL = range(11), AWM = ALL.filter((t) => t !== DX);
/** The project edit buffer in the order in which the unit sends it. */
LAYOUT.project = place([
  ...[0x40, 0x41, 0x42, 0x43, 0x44, 0x45, 0x46, 0x47, 0x49, 0x4a, 0x4b, 0x4c, 0x4d].map((m) => [0x30, m]), ...ALL.map((t) => [0x30, 0x50 + t]),
  ...[0x67, 0x68, 0x69, 0x77, 0x78, 0x79].map((m) => [0x30, m]), ...everyTrack(0x31, 5, ALL), ...[7, 8, 9].map((t) => [0x31, 0x50 + t]),
  ...everyTrack(0x41, ELEMENTS, AWM), ...everyTrack(0x42, ELEMENTS, AWM), [0x48, DX], ...range(4).map((o) => [0x49, o * 16 + DX]), ...range(PADS).map((e) => [0x50, e * 16 + SAMPLER]),
]);
export const sizeOf = (kind) => { const b = LAYOUT[kind].at(-1); return b.at + b.size; };
const INDEX = Object.fromEntries(Object.entries(LAYOUT).map(([k, l]) => [k, new Map(l.map((b) => [b.hi * 128 + b.mid, b]))]));
/** The place of a block in the data of a kind. */
export const at = (kind, hi, mid) => INDEX[kind].get(hi * 128 + mid).at;
/** The block that holds byte o. */
export function blockOf(kind, o) { return LAYOUT[kind].find((b) => o >= b.at && o < b.at + b.size) ?? null; }

// ------------------------------------------------------------------ addresses that this editor never writes
const NOT = [[1, 0x37], [1, 0x48]]; // pattern delete, sample delete
const NOT_AT = [[0, 0x16], [1, 0x31], [1, 0x34], [1, 0x40], [1, 0x41], [1, 0x42], [1, 0x43]]; // tests, clean-up and format of the recordings, factory reset, deletes
export function blocked(raw) {
  const m = Array.from(raw ?? []);
  if (m[0] === 0xf0 && m[1] === R.YAMAHA && m[2] === 0x73) return true;
  const p = parse(raw);
  if (!p || p.model !== MODEL || p.kind === 'request' || p.kind === 'bulkRequest') return false;
  return p.at[0] >= 0x60 || NOT_AT.some(([hi, mid]) => p.at[0] === hi && p.at[1] === mid) || (p.at[0] === 1 && (p.at[1] === 0x30 || NOT.some(([, lo]) => (p.at[1] & 0x70) === 0x10 && p.at[2] === lo)));
}

// ------------------------------------------------------------------ whole objects
/** The messages of a whole object: its start, the blocks, its end. nibble(hi) -> the track number in the addresses. */
function group(where, blocks, ctx) {
  return [bulk([HEAD, ...where], [], ctx), bulk(VERSION_AT, VERSION, ctx), ...blocks.map(([a, d]) => bulk(a, d, ctx)), bulk([FOOT, ...where], [], ctx)];
}
export const isHead = (m) => m?.kind === 'bulk' && m.at[0] === HEAD;
export const isFoot = (m) => m?.kind === 'bulk' && m.at[0] === FOOT;
/** The place of a user sound (0-2047). */
export const userPlace = (n) => [3 + (n >> 7), n & 127];
export const userOf = (m) => (m.at[1] >= 3 && m.at[1] <= 0x12 ? (m.at[1] - 3) * 128 + m.at[2] : null);
/** A sound for a track's edit buffer (track) or for user memory n. In memory its blocks say track 0, those of a DX sound 9 (48, 49). */
export function soundMessages(kind, d, ctx, { track = null, user = null } = {}) {
  const blocks = LAYOUT[kind].filter((b) => !(b.hi === 0x31 && b.mid === 0x50) || kind === 'dx' || (track !== null ? hasArp(track) : isSynth(d)));
  const nibble = (hi) => (track !== null ? track : hi === 0x48 || hi === 0x49 ? DX : 0);
  return group(track !== null ? [2, track] : userPlace(user), blocks.map((b) => [[b.hi, b.mid | nibble(b.hi), 0], Array.from(d.slice(b.at, b.at + b.size))]), ctx);
}
/** A synth sound carries an arpeggiator, a drum sound none: the category says which. */
export const isSynth = (d) => d[102] > 0;
export const projectMessages = (d, ctx, n = null) => group(n === null ? [0, 0] : [1, n], LAYOUT.project.map((b) => [[b.hi, b.mid, 0], Array.from(d.slice(b.at, b.at + b.size))]), ctx);

/** The place of a message's first byte in the data of a kind; track null: whatever track the addresses say. */
export function takes(kind, m, track = null) {
  if (m.model !== MODEL) return null;
  const [hi, mid, lo] = m.at;
  if (kind !== 'project' && track !== null && (mid & 15) !== track) return null;
  const b = INDEX[kind].get(hi * 128 + (kind === 'project' ? mid : mid & 0x70));
  return b && lo < b.size ? b.at + lo : null;
}
export const apply = (kind, msgs, d, track = null) => R.apply(msgs, d, (m) => takes(kind, m, track));

/** What sort of sound the messages hold: 'awm' | 'dx' | 'sampler' | 'project' | null. */
export function kindOf(msgs) {
  const has = (hi, mid) => msgs.some((raw) => { const m = parse(raw); return m?.kind === 'bulk' && m.model === MODEL && m.at[0] === hi && (mid === undefined || m.at[1] === mid); });
  return has(0x30, 0x40) ? 'project' : has(0x48) || has(0x49) ? 'dx' : has(0x50) ? 'sampler' : has(0x41) ? 'awm' : null;
}

/** The blocks of a whole object, from its start to its end. */
export async function readGroup(api, place, seconds = 4) {
  const got = [];
  let done = false;
  await api.g.client.request(Uint8Array.from(groupRequest(place, api.ctx)), {
    timeout: seconds * 1000,
    collect: (_m, raw) => {
      const m = parse(raw);
      if (!m?.ok || m.model !== MODEL || m.kind !== 'bulk' || (!got.length && !(isHead(m) && m.at[1] === place[0] && m.at[2] === place[1]))) return false;
      got.push(Array.from(raw));
      done = isFoot(m);
      return true;
    },
    complete: () => done,
  });
  if (!done) throw new Error('The SEQTRAK did not send all of it.');
  return got;
}

// ------------------------------------------------------------------ names: seven characters after a byte that holds their high bits
const utf8 = new TextDecoder();
/** A name (UTF-8: the maker's app puts an invisible mark after some names, which is not shown). */
export const nameOf = (d, o, length) => {
  const b = [];
  for (let i = 0; i < length; i++) { const g = o + Math.floor(i / 7) * 8, c = d[g + 1 + (i % 7)] | (((d[g] >> (6 - (i % 7))) & 1) << 7); if (!c) break; b.push(c); }
  return utf8.decode(Uint8Array.from(b)).replace(/[\u0000-\u001f\u200b-\u200f\ufeff\ufffd]/g, '').trim();
};
export function setName(d, o, length, name) {
  for (let i = 0; i < length; i++) { if (i % 7 === 0) d[o + Math.floor(i / 7) * 8] = 0; const c = String(name ?? '').charCodeAt(i); d[o + 1 + i + Math.floor(i / 7)] = c >= 32 && c < 127 ? c : 0; }
  return d;
}
/** Bytes and characters of the two name fields. */
export const SOUND_NAME = { at: 0, bytes: 100, length: 40 }, PROJECT_NAME = { at: 0, bytes: 88, length: 40 };

// ------------------------------------------------------------------ preset sounds
export const CATEGORIES = [
  ['Drum', ['Kick', 'Snare', 'Rim', 'Clap', 'Snap', 'Closed hi-hat', 'Open hi-hat', 'Shaker / tambourine', 'Ride', 'Crash', 'Tom', 'Bell', 'Conga / bongo', 'World', 'Effects']],
  ['Synth', ['Bass', 'Synth lead', 'Piano', 'Keyboard', 'Organ', 'Pad', 'Strings', 'Brass', 'Woodwind', 'Guitar', 'World', 'Mallet', 'Bell', 'Rhythmic', 'Effects']],
];
CATEGORIES.push(['DX', CATEGORIES[1][1]]);
/** The preset banks: one for each category, with the number of its first sound. */
export const PRESETS = [];
{ let n = 0; for (const [c, list] of SOUNDS) { const names = list.split('|'); PRESETS.push({ main: c >> 4, sub: c & 15, first: n, names }); n += names.length; } }
/** Bank select and program change for sound n on a track: presets from 0, user sounds from 4096. */
export const selectSound = (track, n) => [[0xb0 | track, 0, 63], [0xb0 | track, 32, n >> 7], [0xc0 | track, n & 127]];

/** The start values of a block. */
export function start(d, name, o) {
  for (const [lo, n, , , def] of BLOCKS[name]) { const bits = name === 'system' || (name === 'common' && lo === 23) ? 4 : 7; let v = def; for (let i = n - 1; i >= 0; i--) { d[o + lo + i] = v & ((1 << bits) - 1); v >>= bits; } }
  return d;
}
