// Yamaha Motif ES line, card files. motifFiles(unit) gives what depends on the unit (yamaha-motif-card.js); the rest is the same on all.
// Motif ES: .W7A (everything), .W7V (voices), .W7S (songs), .W7P (patterns), .W7G (user arpeggios), .W7W (waveforms), each
// with a .W8? of the same name that holds the sound of its waveforms (yamaha-motif-samples.js). Layouts from its operating system 1.08: files
// it saved and loaded in the project's SH-3 emulator (tests/yamaha-motif-es-files.test.js). docs/devices/yamaha-motif-es.md.
//
// The file is the box of the RS7000's files (yamaha-rs7000-files.js: heads, lists of records, links between records), data filled to 16 bytes.
// Songs and patterns are nearly the RS7000's, their tracks the QY700's.
//
// record = { name (as shown), label: its 16 bytes, no, links: [{ kind, no, label, to: record }] or bytes, data }
// file   = { kind: 'all' | 'voices' | 'songs' | 'patterns' | 'arpeggios' | 'waves', voices, drums, plugins, performances, masters: [record],
//            arpeggios, songChain, system: record | null, songs: [song], styles: [style], samples: [sample] }
// song   = { no, tracks: [Uint8Array x 19], setup, scenes: [{ seq, mix } | null x 5], table, own: [record] (mixing voices) }
// style  = { no, phrases: [Uint8Array x 256], setup, scenes, table, own, chain: { tempo, tracks: [Uint8Array x 4] } | null }   a pattern
// setup: the unit's setup, then its mixer (700h). sample = { no, name, category, row, elements: null }: a waveform

import * as Q from './yamaha-qy700-files.js';
import { readBox, boxHead } from './yamaha-rs7000-files.js';

export { BLOCK, PPQ, readMeters, writeMeters, meterOf, meterByte, meterTicks, readChain, writeChain, readSceneTrack, writeSceneTrack } from './yamaha-rs7000-files.js';
const { BLOCK, PHRASE_HEAD } = Q;

export const SONGS = 64, STYLES = 64, CHAINS = 0, SECTIONS = 16, USER_PHRASES = 256, TRACKS = 16, PRESET_STYLES = 0;
export const TEMPO_TRACK = 16, METER_TRACK = 17, SCENE_TRACK = 18, SONG_TRACKS = 19, SCENES = 5;
export const MIXER = 0x700, SONG_SETUP = 0x700, STYLE_SETUP = 0xd00, TABLE = 0x200, ARPEGGIOS = 0x12c00, SONG_CHAIN = 100, PLAY_CHAIN = 6757, WAVEFORMS = 1024;
/** Sizes of the records of the banks. */
const SIZES = { NVC: 948, DVC: 5065, PVC: 349, PFM: 811, MST: 83, MLT: 1507 };
const HEADS = { all: 'ALL', voices: 'VOICE', songs: 'SONG', patterns: 'PATTERN', arpeggios: 'ARPEGGIO', waves: 'WAVEFORM', chain: 'SEQCHAIN' }, WAVES = 'SAMPLE';
const EDITOR = 'VCE EDITOR'; // "Voice Editor": the voices again
export const EXTENSIONS = { all: 'A', voices: 'V', songs: 'S', patterns: 'P', arpeggios: 'G', waves: 'W', chain: 'C' };
/** What a file holds, in the order of the unit. */
export const PARTS = {
  all: ['NVC', 'DVC', 'PVC', 'PFM', 'MST', 'ARP', 'SCH', 'SNG', 'SMT', 'PST', 'PTN', 'PMT', 'PCH', 'PPT', 'MXV', 'WFM', 'SYS'],
  voices: ['NVC', 'DVC', 'PVC', 'WFM'], songs: ['SNG', 'SMT', 'PST', 'MXV', 'SCH', 'WFM'], patterns: ['PTN', 'PMT', 'PCH', 'PPT', 'MXV', 'WFM'], arpeggios: ['ARP', 'WFM'], waves: ['WFM'],
};
const MAGIC = { SNG: 'MOTIF678SONG  SQV1.00   ', PTN: 'MOTIF678PATT  SQV1.00   ', PCH: 'MOTIF678CHAIN SQV1.00   ', SMT: 'MOTIF678SONG  VCV1.00   ', PMT: 'MOTIF678PATT  VCV1.00   ' };
/** Where the heads hold the sizes of the tracks. more: bytes that a sixth scene adds before them. */
const formOf = (more) => ({
  SNG: { counts: [...Array.from({ length: 16 }, (_, i) => 0x5c + i * 2), 0x56, 0x58, 0x5a].map((at) => at + more), head: 0x80 },
  PTN: { counts: Array.from({ length: USER_PHRASES }, (_, i) => 0x80 + i * 2), head: 0x280 },
  PCH: { counts: [0x30, 0x32, 0x34, 0x36], head: 0x80 },
});
export const SCENE_SIZE = { song: 0x5c6, style: 0x9e6 };
const NAME_AT = 0x10; // in the setup
const COUNTS = 0x42, PLACES = { SNG: 0x44, PTN: 0x23e }, FIVE = 5, NO_SCENE = 0xfefe;

const ascii = (b, o, n) => String.fromCharCode(...b.subarray(o, o + n));
const put = (b, o, s) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i); };
const w16 = (b, o) => (b[o] << 8) | b[o + 1], w32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const put16 = (b, o, v) => { b[o] = v >> 8; b[o + 1] = v & 255; }, put32 = (b, o, v) => { put16(b, o, v >>> 16); put16(b, o + 2, v & 0xffff); };
const pad = (n, to) => Math.ceil(n / to) * to;
export const joined = (...parts) => { const o = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { o.set(p, at); at += p.length; } return o; };
/** A name of 16 letters. */
const name16 = (text) => { const b = new Uint8Array(16).fill(32); put(b, 0, text.slice(0, 16)); return b; };
/** `text` in so many bytes, zeros behind it. */
const zeros = (text, size) => { const b = new Uint8Array(size); put(b, 0, text); return b; };
const text = (b) => ascii(b, 0, b.length).replace(/[\0\xff]/g, ' ').trimEnd();
export const damaged = () => new Error('The file is damaged or from another system version.');

// ---- The box ------------------------------------------------------------------------------------------------------
/** Map(kind -> [record]). size: bytes of a name in the lists. */
function readRecords(b, size) {
  const box = readBox(b, size), out = new Map(), byId = new Map(), places = new Map();
  for (let p = 0x80; p + 8 <= 0x200 && b[p] && b[p] !== 255; p += 8) places.set(ascii(b, p, 4), w32(b, p + 4));
  for (const [kind, list] of box) out.set(kind, list.map((x, i) => {
    const at = places.get(`E${kind}`) + 32 + (size + 16) * i, r = { kind, name: x.name, label: b.slice(at, at + size), no: x.no, links: x.links, data: x.data };
    if (kind !== 'ROT') byId.set(x.id, r);
    return r;
  }));
  for (const list of out.values()) for (const r of list) r.links = r.links.map((l) => (r.kind === 'WFM' ? l : { kind: ascii(l, 1, 3), no: w32(l, 8), label: l.slice(16), to: byId.get(w32(l, 4)) ?? null }));
  return out;
}
// ---- Tracks: the QY700's, but a long note has one byte more for its gate -------------------------------------------
const LONG = 0xe0, isLong = (c) => c >= LONG && c < 0xf0;
/** The track at `at` of b with its long notes changed from one form to the other. */
function relength(b, at, longBytes, change) {
  if (!b.length || b[at] !== 0xf0) return b;
  const out = [...b.subarray(0, at + 2)];
  for (let o = at + 2; o < b.length;) {
    const n = isLong(b[o]) ? longBytes : Q.eventLength(b, o), e = b.subarray(o, o + n);
    if (!n) return b;
    out.push(...(isLong(b[o]) ? change(e) : e));
    if (b[o] === 0xf2) break;
    o += n;
  }
  return Uint8Array.from(out);
}
const MOST_GATE = 0x3ffff;
const toQy = (b, at = 0) => relength(b, at, 6, ([c, x, y, z, note, vel]) => { const g = Math.min(MOST_GATE, ((c & 15) << 21) | (x << 14) | (y << 7) | z); return [LONG | (g >> 14), (g >> 7) & 127, g & 127, note, vel]; });
const fromQy = (b, at = 0) => relength(b, at, 5, ([c, y, z, note, vel]) => [LONG, c & 15, y, z, note, vel]);
export const readTrack = (b) => Q.readTrack(toQy(b));
export const writeTrack = (t) => fromQy(Q.writeTrack(t));
export const readPhrase = (b) => Q.readPhrase(toQy(b, PHRASE_HEAD));
export const writePhrase = (p) => fromQy(Q.writePhrase(p), PHRASE_HEAD);

// ---- Songs, patterns, chains ---------------------------------------------------------------------------------------
const find = (list, no) => list?.find((x) => x.no === no);
const linked = (r, kind) => r.links.filter((l) => l.kind === kind && l.to).map((l) => l.to);

const blocks = (t) => { const o = new Uint8Array(pad(t.length, BLOCK)); o.set(t); return o; };
/** unit: scenes: how many, sceneLevels: how many of them keep levels, mixer: the bytes of a mixer (yamaha-motif-card.js). */
function itemForms({ scenes: SCENES, sceneLevels, mixer: MIXER }) {
  const MORE = (SCENES - FIVE) * 2, FORM = formOf(MORE);
  function readBlocks(kind, d) {
    const f = FORM[kind], tracks = [];
    let p = f.head;
    if (ascii(d, 0, 24) !== MAGIC[kind]) throw new Error('Unknown data in the file.');
    for (const at of f.counts) { const n = w16(d, at) * BLOCK; tracks.push(d.slice(p, p + n)); p += n; }
    if (p > d.length) throw damaged();
    return { head: d.slice(0, f.head), tracks, rest: d.slice(p) };
  }
  function writeBlocks(kind, head, no, name, tracks, rest) {
    const f = FORM[kind], o = Uint8Array.from(head), list = tracks.map(blocks);
    f.counts.forEach((at, i) => put16(o, at, (list[i]?.length ?? 0) / BLOCK));
    put16(o, 0x18, no); o.set(name16(name), 0x20);
    const all = joined(o, ...list, rest);
    put32(all, 0x1c, all.length / BLOCK);
    return all;
  }
  function newHead(kind) {
    const f = FORM[kind], o = new Uint8Array(f.head);
    put(o, 0, MAGIC[kind]); o.set(name16(''), 0x20);
    o[0x1a] = o[0x1b] = 0x20; if (kind !== 'PCH') o.fill(0x2a, 0x30, 0x42); if (kind === 'PTN') o.fill(0x20, 0x4e, 0x4e + MORE);
    return o;
  }
  /** A sixth scene lies between the others and what follows: its two bytes go to the end, so all else has one place on every unit; and back. */
  function setupIn(t, b) { const at = PLACES[t] + FIVE * 2; return MORE ? joined(b.slice(0, at), b.slice(at + MORE), b.slice(at, at + MORE)) : b; }
  function setupOut(t, b) { const at = PLACES[t] + FIVE * 2; return MORE ? joined(b.slice(0, at), b.slice(-MORE), b.slice(at, -MORE)) : b; }
  /** The number at the place of a scene, in a setup as setupIn gives it. */
  const placeAt = (t, setup, i) => (i < FIVE ? PLACES[t] + i * 2 : setup.length - MORE + (i - FIVE) * 2);
  /** The scene memories behind a setup or mixer: their sizes stand in its head. unit: bytes, or blocks for the mixer. */
  function takeScenes(head, rest, unit, count) {
    let p = 0;
    const list = Array.from({ length: count }, (_, i) => { const n = w16(head, COUNTS + i * 2) * unit, from = p; p += pad(n, BLOCK); return n ? rest.slice(from, p) : null; });
    if (p !== rest.length) throw damaged();
    return list;
  }
  function readItem(t, mix, table, r, box, size) {
    const b = readBlocks(t, r.data), m = linked(r, mix)[0] ?? find(box.get(mix), r.no), v = find(box.get(table), r.no);
    if (b.rest.length < size || !m || m.data.length < MIXER || ascii(m.data, 0, 24) !== MAGIC[mix]) throw damaged();
    const seq = takeScenes(b.head, b.rest.slice(size), 1, SCENES), levels = takeScenes(m.data, m.data.slice(MIXER), BLOCK, sceneLevels);
    return { no: r.no, head: b.head, tracks: b.tracks, setup: joined(setupIn(t, b.rest.slice(0, size)), m.data.slice(0, MIXER)), scenes: seq.map((s, i) => (s || levels[i] ? { seq: s, mix: levels[i] ?? null } : null)), table: v?.data ?? new Uint8Array(TABLE).fill(255), own: linked(r, 'MXV') };
  }
  const readChainOf = (r) => { if (!r?.data.length) return null; const b = readBlocks('PCH', r.data); return { head: b.head, tempo: w16(r.data, 0x38) / 10, tracks: b.tracks, rest: b.rest }; };
  /** The chain of a pattern; its first entry names the pattern itself. */
  function chainRecord(x, stars, rec) {
    const c = x.chain;
    if (!c) return rec('PCH', '', x.no, new Uint8Array(0), [], stars);
    const head = Uint8Array.from(c.head ?? newHead('PCH'));
    put16(head, 0x38, Math.round(c.tempo * 10));
    return rec('PCH', '', x.no, writeBlocks('PCH', head, x.no, '', c.tracks, c.rest ?? new Uint8Array(0)));
  }
  return { readItem, readChainOf, chainRecord, writeBlocks, newHead, setupOut, placeAt };
}

const word = (t, i) => w16(t, i * 2);
export const tableWord = word;
/** The waveforms a table of sample voices uses. */
export const usedSamples = (table) => [...new Set(Array.from({ length: table.length / 2 }, (_, i) => word(table, i)).filter((v) => v < WAVEFORMS))].sort((a, b) => a - b);

/** The number of a mixing voice: with that of its song or pattern. */
const ownNo = (t, no, i) => (t === 'PTN' ? 0x1000000 : 0) + no * 256 + (i & 15);

// ---- What depends on the unit -----------------------------------------------------------------------------------------
/**
 * unit: { names: the bytes of a name in the lists (16), voiceName: the letters of a sound's name (10), categoryAt: the byte of a sound with its category (12), endings: the digits of its files' endings (7, 8: a second file with the sound),
 *   scenes, sceneLevels, mixer: as itemForms takes them, arpeggios: the bytes of that record, name, product: 5 characters at the start of a file, letter: of its endings (W: .W7A, .W8A), all: { product, letter } where the file with
 *   everything has others, parts: { kind of file: its lists }, sizes: records with other sizes, system: size of the system record, templates: mixing templates in it, arpMemory: where
 *   the arpeggios lie in the unit's memory, chainFill: what an empty song chain holds, firstCategory(data): the category of the first user arpeggio, where the record is another, plainRoot: the root has the numbers of the records without banks and categories, box: another box of the files (yamaha-ysfc.js) }
 */
export function motifFiles({ names = 16, voiceName = 10, categoryAt = 12, endings = [7, 8], scenes = SCENES, sceneLevels = scenes, mixer: mixerSize = MIXER, arpeggios = ARPEGGIOS, name, product, letter, all = { product, letter }, parts = PARTS, sizes: other = {}, system, templates = 0, arpMemory = 0, chainFill = 0x7e, firstCategory = null, plainRoot = false, box = null }) {
  const { readItem, readChainOf, chainRecord, writeBlocks, newHead, setupOut, placeAt } = itemForms({ scenes, sceneLevels, mixer: mixerSize }), row = names + 16;
  /** A name as the lists of a file hold it. */
  const label = (t) => { const b = new Uint8Array(names).fill(32); put(b, 0, t.slice(0, names)); return b; }, soundLabel = (t) => zeros(t.slice(0, voiceName).padEnd(voiceName), names);
  const sizes = { ...SIZES, ...other }, KINDS = Object.keys(parts), PRODUCTS = [product, all.product], headOf = (kind) => (kind === 'all' ? all : { product, letter });
  /** The two endings of a kind of file. */
  const extensions = (kind) => endings.map((n) => `${headOf(kind).letter}${n}${EXTENSIONS[kind]}`);
  const FILE_NAMES = KINDS.map((k) => `.${extensions(k)[0]}`).join(', ').replace(/, ([^,]*)$/, ' or $1');

  const isBox = box ? box.isBox : (b) => b.length > 0x200 && ascii(b, 0x30, 4) === 'YSFC' && PRODUCTS.includes(ascii(b, 0, 5));
  /** 'all' | 'voices' | 'songs' | 'patterns' | 'arpeggios' | 'waves' | 'sound' (a second file) | null */
  function fileKind(b) {
    if (!isBox(b)) return null;
    if (box) return box.kindOf(b);
    const t = text(b.subarray(6, 16));
    return t === WAVES ? 'sound' : t === EDITOR ? 'voices' : KINDS.find((k) => HEADS[k] === t) ?? null;
  }
  const soundHead = () => boxHead(`${product} ${WAVES}`);

  /** kinds: Map(kind -> [record]) in the order of the file; ids are given anew: `order` lists the records as the unit counts them. */
  function writeRecords(kind, kinds, order) {
    const ids = new Map(order.map((r, i) => [r, i + 1])), out = [joined(boxHead(`${headOf(kind).product} ${HEADS[kind]}`), new Uint8Array(0x180))], late = [];
    let n = 0x200, slot = 0;
    const add = (t, b) => { put(out[0], 0x80 + slot * 8, t); put32(out[0], 0x84 + slot * 8, n); slot++; out.push(b); n += b.length; };
    for (const [t, list] of kinds) {
      const e = new Uint8Array(32 + row * list.length).fill(255), heads = [], bodies = [];
      let o = 32, at = list.reduce((k, x) => k + 32 + row * (x.count ?? x.links.length), 32); // of a waveform the unit counts its elements
      put(e, 0, `E${t}`); put32(e, 4, e.length);
      list.forEach((x, i) => {
        const p = 32 + row * i, v = p + names, r = new Uint8Array(32 + row * x.links.length).fill(255), id = ids.get(x) ?? 0;
        e.set(x.label, p); put32(e, v, x.no); put32(e, v + 4, x.data.length); put32(e, v + 8, o); put32(e, v + 12, id);
        put32(r, 0, id); put32(r, 4, x.links.length); put32(r, 8, at);
        x.links.forEach((l, k) => {
          if (l instanceof Uint8Array) { r.set(l, 32 + row * k); return; }
          const q = 32 + row * k; put(r, q, `E${l.kind}`); put32(r, q + 4, ids.get(l.to) ?? 0); put32(r, q + 8, l.no); r.set(l.label, q + 16);
        });
        heads.push(r); o += r.length;
        const body = new Uint8Array(pad(x.data.length, 16)).fill(255); body.set(x.data); bodies.push(body); at += body.length;
      });
      const head = new Uint8Array(32).fill(255); put(head, 0, `D${t}`); put32(head, 4, t === 'WFM' ? o : at);
      add(`E${t}`, e); late.push([`D${t}`, joined(head, ...heads, ...bodies)]);
    }
    for (const [t, b] of late) add(t, b);
    return joined(...out);
  }

  /** Read such a file. */
  function readFile(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), kind = fileKind(b);
    if (kind === 'sound') throw new Error(`This file holds only the sound of waveforms. Open the .${letter}7 file of the same name first.`);
    if (!kind) throw new Error(`Not a ${name} file (${FILE_NAMES}).`);
    const lists = box ? box.read(b) : readRecords(b, names), get = (t) => lists.get(t) ?? [], bank = (t) => { const l = get(t); if (l.some((r) => r.data.length !== sizes[t])) throw damaged(); return l; };
    const out = { kind, voices: bank('NVC'), drums: bank('DVC'), plugins: bank('PVC'), performances: bank('PFM'), masters: bank('MST'), multis: bank('MLT'), remotes: bank('RMT'), arpeggios: get('ARP')[0] ?? null, songChain: get('SCH')[0] ?? null, playChain: get('SQC')[0] ?? null, system: get('SYS')[0] ?? null };
    if ((out.arpeggios && out.arpeggios.data.length !== arpeggios) || (out.system && out.system.data.length !== system) || (out.playChain && out.playChain.data.length !== PLAY_CHAIN) || (out.songChain && out.songChain.data.length !== SONG_CHAIN)) throw damaged();
    out.songs = get('SNG').map((r) => readItem('SNG', 'SMT', 'PST', r, lists, SONG_SETUP));
    out.styles = get('PTN').map((r) => { const { tracks, ...x } = readItem('PTN', 'PMT', 'PPT', r, lists, STYLE_SETUP); return { ...x, phrases: tracks, chain: readChainOf(linked(r, 'PCH')[0] ?? find(get('PCH'), r.no)) }; });
    if (box) { out.flash = [...get('WFM'), ...get('WIM')]; out.samples = []; return out; } // waveforms of a flash module: kept as they are
    out.samples = get('WFM').map((r) => ({ no: r.no, name: text(r.label.subarray(4, 14)), category: Number(ascii(r.label, 0, 3)) || 0, row: w32(r.links[0], 0), elements: null }));
    return out;
  }

  /** The number of a record in the list of the root: with its bank, a sound's category in the high byte. */
  const ROOT_BANK = { DVC: 0x280000, PFM: 0x400000, MLT: 0x410000 };
  /** The category of the first user arpeggio, FE: it is empty. Its head lies where the fifth address says (yamaha-motif-arps.js). */
  const firstArp = (d) => { const at = w32(d, 16); return at ? d[at - arpMemory] ?? 0xfe : 0xfe; };
  const rootNo = (t, r) => (plainRoot ? r.no : t === 'ARP' ? (firstCategory ?? firstArp)(r.data) * 0x1000000 : (r.no | (ROOT_BANK[t] ?? 0)) + (t === 'NVC' || t === 'DVC' || t === 'PFM' ? r.data[categoryAt] * 0x1000000 : 0)) >>> 0;

  /**
   * Write such a file. f: as readFile gives it. usesOf(record) -> the numbers of the user waveforms a voice plays.
   * The sound of the samples goes into the second file (yamaha-motif-samples.js).
   */
  function writeFile(f, usesOf = () => []) {
    const { kind } = f, has = new Set(parts[kind]), sorted = (l = []) => [...l].sort((a, b) => a.no - b.no), kinds = new Map(parts[kind].map((t) => [t, []])), order = [];
    const add = (t, r) => { kinds.get(t).push(r); order.push(r); return r; }, rec = (t, name, no, data, links = [], lab = label(name)) => ({ kind: t, name, label: lab, no, data, links });
    const wfm = has.has('WFM') ? sorted(f.samples).map((s, row) => { const l = new Uint8Array(32).fill(255); put32(l, 0, row); return Object.assign(rec('WFM', s.name, s.no, new Uint8Array(0), [l], (() => { const b = new Uint8Array(16); put(b, 0, `${String(s.category ?? 0).padStart(3, '0')} ${s.name.slice(0, 10).padEnd(10)}`); return b; })()), { count: s.elements?.length ?? 1 }); }) : [];
    const toWave = (no) => { const w = find(wfm, no); return w ? [{ kind: 'WFM', no, label: soundLabel(w.name), to: w }] : []; };
    for (const [t, key] of [['NVC', 'voices'], ['DVC', 'drums'], ['PVC', 'plugins'], ['PFM', 'performances'], ['MST', 'masters']]) if (has.has(t)) for (const r of f[key] ?? []) add(t, { ...r, links: t === 'NVC' || t === 'DVC' ? usesOf(r).flatMap(toWave) : r.links });
    if (has.has('ARP')) add('ARP', f.arpeggios ?? rec('ARP', 'UserARP', 0, new Uint8Array(arpeggios), [], zeros('UserARP ', names)));
    const chainOfSongs = () => add('SCH', f.songChain ?? rec('SCH', '', 0, new Uint8Array(SONG_CHAIN).fill(chainFill), [], new Uint8Array(names)));
    if (kind === 'all' && has.has('SCH')) chainOfSongs();
    if (has.has('SQC')) add('SQC', f.playChain);
    if (has.has('MLT')) for (const r of f.multis) add('MLT', r);
    const items = (list, t, mix, table, size) => {
      for (const x of sorted(list)) {
        const name = text(x.setup.subarray(NAME_AT, NAME_AT + 16)), head = Uint8Array.from(x.head ?? newHead(t)), setup = x.setup.slice(0, size), mixer = x.setup.slice(size, size + mixerSize);
        const seq = [], levels = [];
        for (let i = 0; i < scenes; i++) {
          const s = x.scenes?.[i], n = s?.seq ? SCENE_SIZE[t === 'SNG' ? 'song' : 'style'] : 0;
          put16(head, COUNTS + i * 2, n); const at = placeAt(t, setup, i); if (!n || w16(setup, at) === NO_SCENE) put16(setup, at, n ? i : NO_SCENE); if (i < sceneLevels) put16(mixer, COUNTS + i * 2, (s?.mix?.length ?? 0) / BLOCK);
          if (n) seq.push(blocks(s.seq)); if (s?.mix && i < sceneLevels) levels.push(s.mix);
        }
        put16(mixer, 0x18, x.no); mixer.set(name16(name), 0x20); put32(mixer, 0x1c, (mixerSize + levels.reduce((n, b) => n + b.length, 0)) / BLOCK);
        const main = add(t, rec(t, name, x.no, null)), m = add(mix, rec(mix, '', x.no, joined(mixer, ...levels)));
        main.links.push({ kind: mix, no: x.no, label: label(''), to: m });
        let phrases = x.tracks ?? x.phrases;
        if (t === 'PTN') { const c = add('PCH', chainRecord(x, new Uint8Array(names).fill(0x2a), rec)); main.links.push({ kind: 'PCH', no: x.no, label: label(''), to: c }); }
        main.data = writeBlocks(t, head, x.no, name, phrases, joined(setupOut(t, setup), ...seq));
        if (has.has(table)) add(table, rec(table, '', x.no, x.table ?? new Uint8Array(TABLE).fill(255)));
        for (const v of x.own ?? []) { const c = { ...v, no: ownNo(t, x.no, v.no), links: usesOf(v).flatMap(toWave) }; kinds.get('MXV').push(c); main.links.push({ kind: 'MXV', no: c.no, label: new Uint8Array(names), to: c }); }
        const table16 = x.table ?? new Uint8Array(0); // the sample voices of the song or pattern: one link each
        for (let i = 0; i < 128 && i * 2 < table16.length; i++) for (const l of toWave(word(table16, i))) main.links.push({ ...l, no: i });
      }
    };
    if (has.has('SNG')) items(f.songs, 'SNG', 'SMT', 'PST', SONG_SETUP);
    if (has.has('PTN')) items(f.styles, 'PTN', 'PMT', 'PPT', STYLE_SETUP);
    order.push(...(kinds.get('MXV') ?? []));
    if (kind === 'songs') chainOfSongs();
    if (has.has('WFM')) for (const w of wfm) add('WFM', w);
    if (has.has('SYS')) { if (!f.system) throw new Error('System settings are missing.'); add('SYS', f.system); }
    if (has.has('RMT')) for (const r of f.remotes) add('RMT', r);
    if (box) return box.write(new Map([...kinds, ...(kind === 'all' ? ['WFM', 'WIM'].map((t) => [t, (f.flash ?? []).filter((r) => r.kind === t)]) : [])]));
    const inside = new Set(['SMT', 'PMT', 'PCH', 'MXV']); // reached through their song or pattern
    const played = new Set([...kinds.values()].flat().flatMap((r) => r.links.map((l) => l.to))); // a waveform some voice plays is reached through it
    const root = rec('ROT', 'root', 0, new Uint8Array(0), parts[kind].filter((t) => !inside.has(t)).flatMap((t) => kinds.get(t).filter((r) => t !== 'WFM' || !played.has(r)).map((r) => ({ kind: t, no: rootNo(t, r), label: t === 'WFM' ? joined(r.label.slice(4), label('').slice(0, 4)) : r.label, to: r }))));
    return writeRecords(kind, new Map([['ROT', [root]], ...kinds]), order);
  }
  return { SCENES: scenes, SCENE_LEVELS: sceneLevels, MIXER: mixerSize, ARPEGGIOS: arpeggios, VOICE_NAME: voiceName, zeros, soundLabel, NAMES: names, KINDS, extensions, FILE_NAMES, letter, templates, arpMemory, chainFill, isBox, fileKind, soundHead, readFile, writeFile };
}
