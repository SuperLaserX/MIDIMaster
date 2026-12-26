// Yamaha RS7000 disk files: .R2A (everything), .R2S (a song), .R2P (a style with its phrases), each with a .R3A / .R3S / .R3P that holds
// the samples (yamaha-rs7000-samples.js). Layouts from the operating system 1.22: files it saved and loaded in the project's SH-3
// emulator (tests/yamaha-rs7000-emu.test.js). The tracks inside are the QY700's (yamaha-qy700-files.js). docs/devices/yamaha-rs7000.md.
//
// The file is a box: 128 bytes of head, a list of parts at 80h (4 letters, offset), then the parts. E... lists the records of a kind
// (name, number, size, offset, id), D... holds them: first the heads of all its records (id, count of links, place of the data, links: the
// records it uses), then the data of all of them.
//
// file   = { kind: 'all' | 'song' | 'style', settings?, common?, songs: [song], styles: [style], chains: [chain], samples: [sample] }
// song   = { no, tracks: [Uint8Array x 19], setup, scenes }   tracks 1-16, tempo, meter, scenes; scenes: its five scene memories, each bytes or null
// style  = { no, phrases: [Uint8Array x 256], setup, scenes }  a user phrase: 26 byte head and its track
// chain  = { no, name, tempo, tracks: [Uint8Array x 4] }   styles and sections, not used, tempo, scenes
// sample = { no, name, row, elements: null }               the sound comes with the second file, where it has the number `row`
// setup: the unit's setup, then its mixer (600h), then its table of sample voices (200h): the sample numbers of its own 128 voices, then those of
// the 128 common voices as far as it plays them.

import { BLOCK } from './yamaha-qy700-files.js';

export { BLOCK, PPQ, PHRASE_HEAD, eventLength, eventBytes, readTrack, writeTrack, readMeters, writeMeters, meterOf, meterByte, meterTicks } from './yamaha-qy700-files.js';
export { readPhrase, writePhrase, readChain, writeChain, NO_STYLE } from './yamaha-rm1x-files.js';

export const SONGS = 20, STYLES = 64, CHAINS = 20, SAMPLES = 256, COMMON = 128, SECTIONS = 16, USER_PHRASES = 256, TRACKS = 16;
export const TEMPO_TRACK = 16, METER_TRACK = 17, SCENE_TRACK = 18, SONG_TRACKS = 19;
export const MIXER = 0x600, VOICES = 0x200, SONG_SETUP = 0x700, STYLE_SETUP = 0xd00, SETTINGS = 0x18020;

const HEAD = { all: 'A0532 ALL', song: 'A0532 SONG', style: 'A0532 PATTERN' }, WAVES = 'A0532 SAMPLE';
const MAGIC = { SNG: 'RS7000  SONG  SQV1.00   ', PTN: 'RS7000  PATT  SQV1.00   ', PCH: 'RS7000  CHAIN SQV1.00   ', SMT: 'RS7000  SONG  VCV1.00   ', PMT: 'RS7000  PATT  VCV1.00   ' };
/** Where the block counts of a record lie (in the order of its blocks), and where its blocks start. */
const FORM = {
  SNG: { counts: [...Array.from({ length: 16 }, (_, i) => 0x5c + i * 2), 0x56, 0x58, 0x5a], head: 0x80 },
  PTN: { counts: Array.from({ length: USER_PHRASES }, (_, i) => 0x80 + i * 2), head: 0x280 },
  PCH: { counts: [0x30, 0x32, 0x34, 0x36], head: 0x80 },
};
/** Scene memories: their sizes in bytes stand in the head of a song or style, their bytes behind its setup, where five words say which there are. */
export const SCENES = 5, SCENE_SIZE = { song: 0x5c6, style: 0x9e6 };
const SCENE_COUNTS = 0x42, SCENE_PLACES = { SNG: 0x44, PTN: 0x23e }, NO_SCENE = 0xfefe;
const ascii = (b, o, n) => String.fromCharCode(...b.subarray(o, o + n));
const put = (b, o, s) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i); };
const w16 = (b, o) => (b[o] << 8) | b[o + 1], w32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const put16 = (b, o, v) => { b[o] = v >> 8; b[o + 1] = v & 255; }, put32 = (b, o, v) => { put16(b, o, v >>> 16); put16(b, o + 2, v & 0xffff); };
const pad = (n, to) => Math.ceil(n / to) * to;
const nameOf = (s) => s.replace(/[\0\xff]/g, ' ').trimEnd();
const joined = (...parts) => { const o = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { o.set(p, at); at += p.length; } return o; };

export const isBox = (b) => b.length > 0x200 && ascii(b, 0x30, 4) === 'YSFC' && ascii(b, 0, 6) === 'A0532 ';
const headText = (b) => ascii(b, 0, 16).replace(/[\0\xff]/g, ' ').trimEnd();
/** 'all' | 'song' | 'style' | 'waves' (its samples) | null */
export function fileKind(b) {
  if (!isBox(b)) return null;
  const t = headText(b);
  return t === WAVES ? 'waves' : Object.keys(HEAD).find((k) => HEAD[k] === t) ?? null;
}

// ---- The box ------------------------------------------------------------------------------------------------------
/** A box as Map(kind -> [{ name, no, id, uses, links, data }]). size: bytes of a name in its lists. */
export function readBox(b, size = 16) {
  const row = size + 16, at = {}, out = new Map(), bad = () => new Error('The file is damaged or cut short.');
  for (let p = 0x80; p + 8 <= 0x200 && b[p] && b[p] !== 255; p += 8) at[ascii(b, p, 4)] = w32(b, p + 4);
  for (const t of Object.keys(at).filter((x) => x[0] === 'E')) {
    const e = at[t], d = at[`D${t.slice(1)}`], list = [];
    if (d === undefined || e + 32 > b.length) throw bad();
    for (let o = e + 32, end = e + w32(b, e + 4); o < end; o += row) {
      const v = o + size, r = d + w32(b, v + 8), n = w32(b, r + 4), length = w32(b, v + 4), from = length ? d + w32(b, r + 8) : r;
      if (r + 32 > b.length || from + length > b.length) throw bad();
      list.push({ name: nameOf(ascii(b, o, size)), no: w32(b, v), id: w32(b, v + 12), links: Array.from({ length: n }, (_, k) => b.slice(r + 32 + row * k, r + 32 + row * (k + 1))), data: b.slice(from, from + length) });
    }
    out.set(t.slice(1), list);
  }
  return out;
}
const label = (n) => n.padEnd(16).slice(0, 16);
/** links: [{ kind, id, no, name }] or bytes as read. */
const link = (l) => { if (l instanceof Uint8Array) return l; const b = new Uint8Array(32).fill(255); put(b, 0, `E${l.kind}`); put32(b, 4, l.id); put32(b, 8, l.no); if (l.kind === 'WFM') { b.fill(0, 16); put(b, 16, l.name.padEnd(8).slice(0, 8)); } else put(b, 16, label(l.name)); return b; };
/** The first 80h bytes of every file. */
export function boxHead(text) { const o = new Uint8Array(0x80).fill(255); put(o, 0, text.padEnd(16)); put(o, 16, 'Ver 01.00       '); put(o, 0x30, 'YSFC'); return o; }
export function writeBox(text, kinds) {
  const parts = [joined(boxHead(text), new Uint8Array(0x180))], order = [...kinds.keys()];
  let n = 0x200;
  const add = (t, b) => { const k = (parts.length - 1) * 8; put(parts[0], 0x80 + k, t); put32(parts[0], 0x84 + k, n); parts.push(b); n += b.length; }, data = [];
  for (const t of order) {
    const list = kinds.get(t), e = new Uint8Array(32 + 32 * list.length).fill(255), recs = [];
    let o = 32, at = list.reduce((k, x) => k + 32 + 32 * (x.elements ?? x.links.length), 32); // heads, then data; of a sample the unit counts its elements
    put(e, 0, `E${t}`); put32(e, 4, e.length);
    list.forEach((x, i) => {
      const p = 32 + 32 * i, r = new Uint8Array(32 + 32 * x.links.length).fill(255);
      put(e, p, label(x.name)); put32(e, p + 16, x.no); put32(e, p + 20, x.data.length); put32(e, p + 24, o); put32(e, p + 28, x.id);
      put32(r, 0, x.id); put32(r, 4, x.links.length); put32(r, 8, at);
      x.links.forEach((l, k) => r.set(link(l), 32 + 32 * k));
      recs.push(r); o += r.length; at += pad(x.data.length, 32);
    });
    const head = new Uint8Array(32).fill(255); put(head, 0, `D${t}`); put32(head, 4, t === 'WFM' ? o : at);
    add(`E${t}`, e); data.push([`D${t}`, joined(head, ...recs, ...list.map((x) => { const b = new Uint8Array(pad(x.data.length, 32)).fill(255); b.set(x.data); return b; }))]);
  }
  for (const [t, b] of data) add(t, b);
  return joined(...parts);
}

// ---- Records ------------------------------------------------------------------------------------------------------
function readBlocks(kind, d) {
  const f = FORM[kind], tracks = [];
  let p = f.head;
  if (ascii(d, 0, 24) !== MAGIC[kind]) throw new Error('Unknown data in the file.');
  for (const at of f.counts) { const n = w16(d, at) * BLOCK; tracks.push(d.slice(p, p + n)); p += n; }
  if (p > d.length) throw new Error('The file is damaged or cut short.');
  return { head: d.slice(0, f.head), tracks, rest: d.slice(p) };
}
const blocks = (t) => { const o = new Uint8Array(pad(t.length, BLOCK)); o.set(t); return o; };
function writeBlocks(kind, head, name, tracks, rest) {
  const f = FORM[kind], o = Uint8Array.from(head), list = tracks.map(blocks);
  f.counts.forEach((at, i) => put16(o, at, (list[i]?.length ?? 0) / BLOCK));
  put(o, 0x20, label(name));
  const all = joined(o, ...list, rest);
  put32(all, 0x1c, all.length / BLOCK);
  return all;
}
/** The scene memories behind the setup of a song or style: [bytes | null] x 5. */
function readScenes(head, rest) {
  let p = 0;
  const list = Array.from({ length: SCENES }, (_, i) => { const n = w16(head, SCENE_COUNTS + i * 2), b = n ? rest.slice(p, p + n) : null; p += pad(n, BLOCK); return b; });
  if (p !== rest.length) throw new Error('The file is damaged or from another system version.');
  return list;
}
/** The setup of a song or style with its scene memories behind it; their sizes go into the head. */
function withScenes(t, head, setup, scenes = []) {
  const s = Uint8Array.from(setup);
  for (let i = 0; i < SCENES; i++) { const n = scenes[i]?.length ?? 0; put16(head, SCENE_COUNTS + i * 2, n); put16(s, SCENE_PLACES[t] + i * 2, n ? i : NO_SCENE); }
  return joined(s, ...scenes.filter(Boolean).map(blocks));
}
// ---- The scene track of a song or chain: what it calls up while it plays -------------------------------------------
/** Mute patterns that need no memory. */
export const MUTES = [[0x81, 'All tracks muted'], [0x82, 'Tracks 1-8 muted'], [0x83, 'Tracks 9-16 muted'], [0x84, 'No track muted']];
const SCENE_EVENT = 0xf9, SCENE_KINDS = ['scene', 'mute', 'tracks'];
/** { events: [{ tick, kind: 'scene' | 'mute' | 'tracks', value }], length }. value: a scene memory 0-4; a mute memory 0-4 or one of MUTES; the muted tracks as bits. */
export function readSceneTrack(b) {
  const events = [];
  if (!b?.length) return { events, length: 0 };
  let o = 2, tick = 0;
  for (; o < b.length && b[o] !== 0xf2; ) {
    const c = b[o];
    if (c >= 0x80 && c < 0xa0) { tick += c & 31; o++; } else if (c >= 0xa0 && c < 0xc0) { tick += ((c & 31) << 7) | b[o + 1]; o += 2; }
    else if (c === SCENE_EVENT && b[o + 1] < 3) { events.push({ tick, kind: SCENE_KINDS[b[o + 1]], value: ((b[o + 2] & 3) << 14) | (b[o + 3] << 7) | b[o + 4] }); o += 5; } else if (c === 0xf8) o++;
    else throw new Error(`Unknown data in a scene track at byte ${o}.`);
  }
  return { events, length: tick };
}
export function writeSceneTrack({ events, length = 0 }) {
  if (!events.length) return new Uint8Array(0);
  const out = [0xf0, 0];
  let tick = 0;
  const rest = (n) => { for (; n > 4095; n -= 4095) out.push(0xbf, 0x7f); if (n > 31) out.push(0xa0 | (n >> 7), n & 127); else if (n > 0) out.push(0x80 | n); };
  for (const e of [...events].sort((a, b) => a.tick - b.tick)) { rest(e.tick - tick); tick = e.tick; out.push(SCENE_EVENT, SCENE_KINDS.indexOf(e.kind), e.value >> 14, (e.value >> 7) & 127, e.value & 127); }
  rest(length - tick); out.push(0xf2);
  return Uint8Array.from(out);
}
/** The head of a new record. */
function newHead(kind) {
  const f = FORM[kind], o = new Uint8Array(f.head);
  put(o, 0, MAGIC[kind]); put(o, 0x20, label(''));
  if (kind === 'PCH') { o[0x1a] = o[0x1b] = 0xff; o[0x3a] = 1; o[0x3b] = 2; } else { o[0x1a] = o[0x1b] = 0x20; o.fill(0x2a, 0x30, 0x42); }
  return o;
}
const NAME_AT = 0x10; // in the setup
const IS_COMMON = 0x10000; // in the number of a link to a sample: a common voice, else one of the song or style; its low half is the voice

/** Read a .R2A, .R2S or .R2P file. */
export function readFile(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), kind = fileKind(b);
  if (kind === 'waves') throw new Error('This file holds only samples. Open the .R2A, .R2S or .R2P file of the same name first.');
  if (!kind) throw new Error('Not an RS7000 file (.R2A, .R2S or .R2P).');
  const box = readBox(b), get = (t) => box.get(t) ?? [], byNo = (t, no) => get(t).find((x) => x.no === no)?.data;
  const setupOf = (t, mix, table, x, size) => {
    const r = readBlocks(t, x.data), id = x.links.find((l) => ascii(l, 0, 4) === `E${mix}`), m = (id && get(mix).find((y) => y.id === w32(id, 4))?.data) ?? byNo(mix, x.no);
    if (r.rest.length < size || m?.length !== MIXER) throw new Error('The file is damaged or from another system version.');
    return { ...r, scenes: readScenes(r.head, r.rest.slice(size)), setup: joined(r.rest.slice(0, size), m, byNo(table, x.no) ?? new Uint8Array(VOICES).fill(255)) };
  };
  const out = { kind, songs: [], styles: [], chains: [], samples: [] };
  for (const x of get('SNG')) { const r = setupOf('SNG', 'SMT', 'PST', x, SONG_SETUP); out.songs.push({ no: x.no, head: r.head, tracks: r.tracks, setup: r.setup, scenes: r.scenes }); }
  for (const x of get('PTN')) { const r = setupOf('PTN', 'PMT', 'PPT', x, STYLE_SETUP); out.styles.push({ no: x.no, head: r.head, phrases: r.tracks, setup: r.setup, scenes: r.scenes }); }
  for (const x of get('PCH')) { const r = readBlocks('PCH', x.data); out.chains.push({ no: x.no, name: nameOf(ascii(x.data, 0x20, 16)), tempo: w16(x.data, 0x38) / 10, head: r.head, tracks: r.tracks, rest: r.rest }); }
  for (const x of get('WFM')) out.samples.push({ no: x.no, name: x.name.slice(0, 8).trimEnd(), row: w32(x.links[0], 0), elements: null });
  if (kind === 'all') { out.settings = get('SYS')[0]?.data; out.common = get('CPT')[0]?.data; if (out.settings?.length !== SETTINGS) throw new Error('The file is damaged or from another system version.'); }
  return out;
}

/** The sample numbers a table of sample voices uses, and the table of a song or style. */
export const voiceTable = (setup) => setup.subarray(setup.length - VOICES);
export const usedSamples = (table) => [...new Set(Array.from({ length: table.length / 2 }, (_, i) => w16(table, i * 2)).filter((v) => v < SAMPLES))].sort((a, b) => a - b);

/** Write a .R2A, .R2S or .R2P file; the samples go into the second file (yamaha-rs7000-samples.js). */
export function writeFile(f) {
  const all = f.kind === 'all', sorted = (l = []) => [...l].sort((a, b) => a.no - b.no);
  const songs = f.kind === 'style' ? [] : sorted(f.songs), styles = f.kind === 'song' ? [] : sorted(f.styles), chains = all ? sorted(f.chains) : [], samples = sorted(f.samples);
  let id = 0x10000; const next = () => (id += 0x101);
  const wfm = samples.map((s, row) => { const l = new Uint8Array(32).fill(255); put32(l, 0, row); return { name: s.name, no: s.no, id: next(), links: [l], data: new Uint8Array(0), elements: s.elements?.length ?? 1 }; });
  /** Links to the samples of a table of sample voices; `first`: what voice its first place is. */
  const waves = (table, first = 0) => Array.from({ length: table.length / 2 }, (_, i) => i).flatMap((i) => { const w = wfm.find((e) => e.no === w16(table, i * 2)), v = first + i; return w ? [{ kind: 'WFM', id: w.id, no: v < COMMON ? v : IS_COMMON | (v - COMMON), name: w.name }] : []; });
  const plain = (name, no, data, links = []) => ({ name, no, id: next(), links, data });
  const own = (b, no, name) => { put16(b, 0x18, no); put(b, 0x20, label(name)); return b; }; // its number and name in the head
  const make = (list, t, mix, table, size) => {
    const out = { main: [], mix: [], table: [] };
    for (const x of list) {
      const name = nameOf(ascii(x.setup, NAME_AT, 16)), m = plain('', x.no, x.setup.slice(size, size + MIXER)), v = voiceTable(x.setup);
      own(m.data, x.no, name);
      out.mix.push(m); out.table.push(plain('', x.no, v.slice()));
      const head = own(Uint8Array.from(x.head ?? newHead(t)), x.no, name), setup = withScenes(t, head, x.setup.subarray(0, size), x.scenes);
      out.main.push(plain(name, x.no, writeBlocks(t, head, name, x.tracks ?? x.phrases, setup), [{ kind: mix, ...m }, ...waves(v)]));
    }
    return out;
  };
  const sng = make(songs, 'SNG', 'SMT', 'PST', SONG_SETUP), ptn = make(styles, 'PTN', 'PMT', 'PPT', STYLE_SETUP);
  const pch = chains.map((c) => { const head = Uint8Array.from(c.head ?? newHead('PCH')); put16(head, 0x18, c.no); put16(head, 0x38, Math.round((c.tempo ?? 120) * 10)); return plain(c.name, c.no, writeBlocks('PCH', head, c.name, c.tracks, c.rest ?? new Uint8Array(0))); });
  const cpt = all ? [plain('common PC table', 0, f.common ?? new Uint8Array(COMMON * 2).fill(255))] : [], sys = all ? [plain('system', 0, f.settings)] : [];
  if (all) cpt[0].links = waves(cpt[0].data, COMMON);
  const refs = (kind, list) => list.map((x) => ({ kind, ...x }));
  const root = plain('root', 0, new Uint8Array(0), [...refs('CPT', cpt), ...refs('SNG', sng.main), ...refs('PST', sng.table), ...refs('PTN', ptn.main), ...refs('PPT', ptn.table), ...refs('PCH', pch), ...refs('SYS', sys)]);
  const kinds = all ? [['ROT', [root]], ['CPT', cpt], ['SNG', sng.main], ['SMT', sng.mix], ['PST', sng.table], ['PTN', ptn.main], ['PMT', ptn.mix], ['PPT', ptn.table], ['PCH', pch], ['WFM', wfm], ['SYS', sys]]
    : f.kind === 'song' ? [['ROT', [root]], ['SNG', sng.main], ['SMT', sng.mix], ['PST', sng.table], ['WFM', wfm]]
      : [['ROT', [root]], ['PTN', ptn.main], ['PMT', ptn.mix], ['PPT', ptn.table], ['WFM', wfm]];
  return writeBox(HEAD[f.kind], new Map(kinds));
}
