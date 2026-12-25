// Yamaha RM1x disk files: .R1A (everything), .R1S (a song), .R1P (a style with its phrases). The form is the QY700's with other
// sizes, and the tracks inside are the same (yamaha-qy700-files.js). Layouts from the operating system 1.13: its own save and load
// routines, run in the project's SH-2 interpreter (tests/yamaha-rm1x-emu.test.js). docs/devices/yamaha-rm1x.md.
//
// file  = { kind: 'all' | 'song' | 'style', settings?, songs: [song], styles: [style], chains: [chain] }
// song  = { no, tracks: [Uint8Array x 18], setup }           tracks 1-16, tempo, meter
// style = { no, phrases: [Uint8Array x 256], setup }         a user phrase: 26 byte head and its track
// chain = { no, name, tracks: [Uint8Array x 2] }             which style and section play when, and the meters

import { BLOCK, readSteps, writeSteps, readPhrase as readOne, writePhrase as writeOne } from './yamaha-qy700-files.js';

export { BLOCK, PPQ, PHRASE_HEAD, eventLength, eventBytes, readTrack, writeTrack, readMeters, writeMeters, meterOf, meterByte, meterTicks } from './yamaha-qy700-files.js';

export const SONGS = 20, STYLES = 50, CHAINS = 20, SECTIONS = 16, USER_PHRASES = 256, TRACKS = 16, PRESET_STYLES = 60;
export const SONG_SETUP = 0x790, STYLE_SETUP = 0xca0, SETTINGS = 112;
export const TEMPO_TRACK = 16, METER_TRACK = 17;

const MAGIC = { all: 'YQ5ALL     V1.00', song: 'YQ5SNG     V1.00', style: 'YQ5PAT     V1.00', chain: 'YQ5CHN     V1.00', end: 'YQ5END     V1.00' };
const KINDS = { [MAGIC.all]: 'all', [MAGIC.song]: 'song', [MAGIC.style]: 'style' };
/** Every record: where its block counts lie, how many, where its blocks start, and the bytes behind them. */
const FORM = { song: { at: 32, n: 18, head: 128, setup: SONG_SETUP }, style: { at: 128, n: USER_PHRASES, head: 640, setup: STYLE_SETUP }, chain: { at: 40, n: 2, head: 128, setup: 0 } };
const ascii = (b, o, n) => String.fromCharCode(...b.subarray(o, o + n));
const text = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const pad = (n, to) => Math.ceil(n / to) * to;

export const fileKind = (b) => (b.length >= 16 ? KINDS[ascii(b, 0, 16)] ?? null : null);

function readRecord(b, at, kind) {
  const f = FORM[kind], tracks = [];
  let p = at + f.head;
  for (let i = 0; i < f.n; i++) { const o = at + f.at + i * 2, n = ((b[o] << 8) | b[o + 1]) * BLOCK; tracks.push(b.slice(p, p + n)); p += n; }
  if (p + f.setup > b.length) throw new Error(`The file ends in the middle of a ${kind}.`);
  const no = b[at + 16], setup = b.slice(p, p + f.setup), end = p + f.setup;
  if (kind === 'song') return { item: { no, tracks, setup }, end };
  if (kind === 'style') return { item: { no, phrases: tracks, setup }, end };
  return { item: { no, name: ascii(b, at + 32, 8).trimEnd(), tracks }, end };
}

/** Read a .R1A, .R1S or .R1P file. */
export function readFile(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), kind = fileKind(b);
  const out = { kind, songs: [], styles: [], chains: [] };
  if (!kind) throw new Error('Not an RM1x file (.R1A, .R1S or .R1P).');
  if (kind !== 'all') { out[`${kind}s`].push(readRecord(b, 0, kind).item); return out; }
  out.settings = b.slice(16, 16 + SETTINGS);
  let at = 16 + SETTINGS;
  for (;;) {
    if (at + 16 > b.length) throw new Error('The file has no end mark: it is cut short.');
    const m = ascii(b, at, 16);
    if (m === MAGIC.end) return out;
    const k = Object.keys(FORM).find((x) => MAGIC[x] === m);
    if (!k) throw new Error('Unknown data in the file.');
    const r = readRecord(b, at, k);
    out[`${k}s`].push(r.item);
    at = pad(r.end, BLOCK);
  }
}

const blocks = (t) => { const o = new Uint8Array(pad(t.length, BLOCK)); o.set(t); return o; };
function record(kind, x) {
  const f = FORM[kind], head = new Uint8Array(f.head), tracks = (x.tracks ?? x.phrases).map(blocks);
  head.set(text(MAGIC[kind])); head[16] = x.no;
  if (kind === 'chain') head.set(text(x.name.padEnd(8).slice(0, 8)), 32);
  tracks.forEach((t, i) => { const n = t.length / BLOCK; head[f.at + i * 2] = n >> 8; head[f.at + i * 2 + 1] = n & 255; });
  return [head, ...tracks, ...(f.setup ? [x.setup] : [])];
}
function join(parts, to) {
  const n = parts.reduce((a, x) => a + x.length, 0), o = new Uint8Array(pad(n, to)).fill(0xf8, n);
  let p = 0;
  for (const x of parts) { o.set(x, p); p += x.length; }
  return o;
}
/** Write a file. `cluster`: what the unit fills the last part to, 512 bytes on a 1.44 MB disk, 1024 on a 720 KB one. */
export function writeFile(f, { cluster = 512 } = {}) {
  if (f.kind !== 'all') return join(record(f.kind, f[`${f.kind}s`][0]), cluster);
  const recs = ['song', 'style', 'chain'].flatMap((k) => [...(f[`${k}s`] ?? [])].sort((a, b) => a.no - b.no).map((x) => record(k, x)));
  return join([text(MAGIC.all), f.settings, ...recs.map((r) => join(r, BLOCK)), text(MAGIC.end)], cluster);
}

// ---- User phrases -------------------------------------------------------------------------------------------------
/** As the QY700's, with a name of 8 characters (four zeros behind it). */
export function readPhrase(b) { const p = readOne(b); return { ...p, name: p.name.slice(0, 8).replace(/\0/g, ' ').trimEnd() }; }
export function writePhrase(p) { const b = writeOne({ ...p, name: p.name.padEnd(8).slice(0, 8) }); b.fill(0, 8, 12); return b; }

// ---- The chain ----------------------------------------------------------------------------------------------------
export const NO_STYLE = 'off';
/** Which style and section play from which measure: { items: [{ measure, style, section }], measures }. style: { preset } or { user } or 'off'. */
export function readChain(b) {
  const r = readSteps(b, { 0xf3: 2, 0xf4: 2, 0xf5: 2 }), items = [];
  for (const { at, code: [c, v] } of r.items) {
    let it = items.at(-1);
    if (it?.measure !== at) items.push(it = { measure: at });
    if (c === 0xf3) it.section = v; else it.style = c === 0xf5 ? { preset: v } : v === 0x7e ? NO_STYLE : { user: v };
  }
  return { items, measures: r.total };
}
const styleCode = (s) => (s === NO_STYLE ? [0xf4, 0x7e] : s.preset !== undefined ? [0xf5, s.preset] : [0xf4, s.user]);
export const writeChain = ({ items, measures }) => writeSteps(items.flatMap((e) => [
  ...(e.style !== undefined ? [{ at: e.measure, code: styleCode(e.style) }] : []),
  ...(e.section !== undefined ? [{ at: e.measure, code: [0xf3, e.section] }] : [])]), measures);
