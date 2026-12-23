// Korg KARMA (OS 2.0): its own files, as its loader and saver lay them out (OS 0x0C01E000-0x0C029300, the converters
// 0x0C19D1C0 .. 0x0C1A2A28; docs/devices/korg-karma.md). "KORG" 5D, a byte for the kind (0 PCG, 1 SNG, 5 KGE).
// A file of OS 1 holds the records of OS 1; OS 2 keeps to them and puts the bytes it added into chunks of their own:
//   program      804 (MOSS 868) = the 812 without bytes 178 and 179 of the KARMA part and 98-103 of its module; PV2P holds 8 more
//   combination  996 = the 1024 likewise for four modules, without its two spare bytes; CV2P holds 26 more
//   song         4540, its Tone Adjusts and further bytes (412) behind the songs
// A file without those chunks is OS 1's: the bytes get their defaults, and a GE's Gate Type moves (OS 2 has one more).
// PCG  "PCG1": DIV1, PRG1 (PBK1, MBK1), PV2P (PV2B), CMB1 (CBK1), CV2P (CV2B), DKT1 (DBK1), GLB1
// KGE  "KGE1": DIV1, GEB1 (a GE_1 for each bank), TMP1 (the templates)

import { COMMON, MODULE, KARMA_PART, WIRE, GE, fromWire, toWire, geChecksum } from './korg-karma-codec.js';
import { presetGeParams } from './korg-karma-ge.js';

const be32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const put32 = (b, o, v) => { b[o] = (v >>> 24) & 255; b[o + 1] = (v >>> 16) & 255; b[o + 2] = (v >>> 8) & 255; b[o + 3] = v & 255; };
const ascii = (b, o, n = 4) => String.fromCharCode(...b.subarray(o, o + n));
const putText = (b, o, s) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i); };
const join = (list) => { const out = new Uint8Array(list.reduce((a, x) => a + x.length, 0)); let at = 0; for (const x of list) { out.set(x, at); at += x.length; } return out; };
const nameOf = (d) => ascii(d, 0, 16).replace(/[^\x20-\x7e]/g, ' ').trimEnd();
const bytesOf = (b) => (b instanceof Uint8Array ? b : new Uint8Array(b || []));

// ------------------------------------------------------------------ OS 1's records and what OS 2 added
const KEPT_COMMON = 178;
const KEPT_MODULE = 98;
const modulesOf = (object) => (KARMA_PART[object] - COMMON) / MODULE;
/** The bytes OS 2 added, one block behind the other: 2 for the KARMA part, 6 a module. */
export const addedSize = (object) => 2 + 6 * modulesOf(object);
/** [offset on the wire, length] of what an OS 1 record keeps. The song's Tone Adjusts are not among them. */
function keptRuns(object) {
  const n = modulesOf(object);
  const end = 192 + KARMA_PART[object];
  const rest = object === 'combination' || object === 'multi'
    ? [[end, 10], [end + 12, (object === 'multi' ? 4568 : WIRE[object]) - end - 12]] : [[end, WIRE[object] - end]];
  return [[0, 192], [192, KEPT_COMMON], ...Array.from({ length: n }, (_, m) => [192 + COMMON + MODULE * m, KEPT_MODULE]), ...rest];
}
export const oldSize = (object) => keptRuns(object).reduce((a, [, n]) => a + n, 0);
/** A record on the wire -> { old: OS 1's record, added: OS 2's further bytes }. */
export function splitRecord(object, w) {
  const old = join(keptRuns(object).map(([at, n]) => w.subarray(at, at + n)));
  const added = new Uint8Array(addedSize(object));
  added[0] = w[192 + 178];
  for (let m = 0; m < modulesOf(object); m++) {
    const at = 192 + COMMON + MODULE * m;
    added.set(w.subarray(at + 100, at + 104), 2 + 6 * m);
    added[6 + 6 * m] = w[at + 98];
  }
  return { old, added };
}
/** And back; without `added` (an OS 1 file) as OS 2 loads it. */
export function joinRecord(object, old, added = null) {
  const w = new Uint8Array(WIRE[object]);
  let o = 0;
  for (const [at, n] of keptRuns(object)) { w.set(old.subarray(o, o + n), at); o += n; }
  if (added) w[192 + 178] = added[0];
  for (let m = 0; m < modulesOf(object); m++) {
    const at = 192 + COMMON + MODULE * m;
    if (added) { w.set(added.subarray(2 + 6 * m, 6 + 6 * m), at + 100); w[at + 98] = added[6 + 6 * m]; continue; }
    w[at + 98] = 128; // Retrigger
    w[at + 15] |= 0x20; // Tx notes
    const params = presetGeParams((w[at] << 8) | w[at + 1]) || [];
    params.forEach((p, i) => {
      if (p?.name !== 'GE: Gate Type') return;
      const v = (w[at + 28 + 4 * i] << 8) | w[at + 29 + 4 * i];
      if (v > 0 && v < 0x8000) { w[at + 28 + 4 * i] = (v + 1) >> 8; w[at + 29 + 4 * i] = (v + 1) & 255; }
    });
  }
  return w;
}

// ------------------------------------------------------------------ PCG
const PRODUCT = 0x5d;
const RAM_ONLY = [0, 0, 0xd1, 0x1f, 0, 0x14]; // the global bytes no dump has, as Korg's preload file holds them
const MOSS_BANK = 0x8000;
const KITS = 16;
const GLOBAL = 858;
const SUBS = { PBK1: 'program', MBK1: 'mossprogram', CBK1: 'combination', DBK1: 'drumkit' };
const isFile = (b, kind, id) => b.length > 0x18 && ascii(b, 0) === 'KORG' && b[4] === PRODUCT && b[5] === kind && (!id || ascii(b, 0x10) === id);
export const isKarmaPcg = (bytes) => isFile(bytesOf(bytes), 0, 'PCG1');

/** A KARMA PCG: { items: [{ object, bank, index, data, name }] (the records in the editor's layout), dropped, old: an OS 1
 *  file }, or null. */
export function readKarmaPcg(bytes) {
  const b = bytesOf(bytes);
  if (!isKarmaPcg(b)) return null;
  const end = 0x18 + be32(b, 0x14);
  if (end > b.length) return null;
  const items = [];
  const dropped = [];
  const added = new Map();
  const banks = [];
  for (let p = 0x18; p + 8 <= end;) {
    const id = ascii(b, p);
    const stop = p + 8 + be32(b, p + 4);
    if (stop > end) return null;
    if (['PRG1', 'CMB1', 'DKT1', 'PV2P', 'CV2P'].includes(id)) {
      for (let q = p + 8; q + 0x14 <= stop;) {
        const sub = ascii(b, q);
        const [size, count, isize, bank] = [4, 8, 12, 16].map((o) => be32(b, q + o));
        if (q + 8 + size > stop || 12 + count * isize > size) return null;
        const list = Array.from({ length: count }, (_, i) => b.subarray(q + 0x14 + i * isize, q + 0x14 + (i + 1) * isize));
        if (id === 'PV2P' || id === 'CV2P') added.set(`${id[0]}${bank}`, list); else banks.push([sub, bank, isize, list]);
        q += 8 + size;
      }
    } else if (id === 'GLB1' && stop - p - 8 === GLOBAL + 6) {
      const g = b.subarray(p + 8, stop);
      items.push({ object: 'global', bank: 0, index: 0, data: join([g.subarray(0, 0x348), g.subarray(0x34e)]), name: '' });
    } else if (id !== 'DIV1') dropped.push(id);
    p = stop;
  }
  const old = !added.size;
  const sounds = [];
  for (const [sub, bank, isize, list] of banks) {
    const object = SUBS[sub];
    const place = object === 'mossprogram' ? (bank === MOSS_BANK ? 5 : null) : bank < { program: 5, combination: 6, drumkit: 4 }[object] ? bank : null;
    if (!object || place == null || isize !== (object === 'drumkit' ? 4112 : oldSize(object))) { dropped.push(`${sub} bank ${bank.toString(16)}`); continue; }
    if (object === 'drumkit') { list.forEach((d, i) => { if (i < KITS) sounds.push({ object, bank: 0, index: KITS * place + i, data: d.slice(), name: nameOf(d) }); }); continue; }
    const more = added.get(`${object === 'combination' ? 'C' : 'P'}${bank}`);
    list.forEach((d, i) => { if (i < 128) sounds.push({ object, bank: place, index: i, data: fromWire(object, joinRecord(object, d, more?.[i])), name: nameOf(d) }); });
  }
  const all = [...sounds, ...items];
  return all.length ? { from: 'KARMA', items: all, dropped, old } : null;
}

const chunk = (id, body) => { const out = new Uint8Array(8 + body.length); putText(out, 0, id); put32(out, 4, body.length); out.set(body, 8); return out; };
function bankChunk(id, bank, list) {
  const head = new Uint8Array(12);
  put32(head, 0, list.length); put32(head, 4, list[0].length); put32(head, 8, bank);
  return chunk(id, join([head, ...list]));
}
/** The PCG the KARMA itself would save of `items`: every bank that holds one, whole (a missing item: `blank(object)`). */
export function writeKarmaPcg(items, blank) {
  const at = new Map(items.map((it) => [`${it.object}:${it.bank ?? 0}:${it.index ?? 0}`, it.data]));
  const div = new Uint8Array(36);
  const chunks = [];
  const bankOf = (object, bank, first, count) => {
    const list = Array.from({ length: count }, (_, i) => at.get(`${object}:${bank}:${first + i}`));
    return list.some(Boolean) ? list.map((d) => d || blank(object)) : null;
  };
  /** kind k of DIV1: which banks, and how many the OS counts. */
  const note = (k, mask, count) => { div[4 + 8 * k] = mask >> 8; div[5 + 8 * k] = mask & 255; div[7 + 8 * k] = count; };
  const sounds = (id, v2, v2b, k, count, banks) => {
    let mask = 0;
    const main = [];
    const more = [];
    for (const [sub, bankId, object, bank] of banks) {
      const list = bankOf(object, bank, 0, 128);
      if (!list) continue;
      mask |= 1 << bank;
      const both = list.map((d) => splitRecord(object, toWire(object, d)));
      main.push(bankChunk(sub, bankId, both.map((x) => x.old)));
      more.push(bankChunk(v2b, bankId, both.map((x) => x.added)));
    }
    note(k, mask, count);
    if (main.length) chunks.push(chunk(id, join(main)), chunk(v2, join(more)));
  };
  sounds('PRG1', 'PV2P', 'PV2B', 0, 9, [...[0, 1, 2, 3, 4].map((b) => ['PBK1', b, 'program', b]), ['MBK1', MOSS_BANK, 'mossprogram', 5]]);
  sounds('CMB1', 'CV2P', 'CV2B', 1, 6, [0, 1, 2, 3, 4, 5].map((b) => ['CBK1', b, 'combination', b]));
  const kits = [0, 1, 2, 3].map((k) => [k, bankOf('drumkit', 0, KITS * k, KITS)]).filter(([, l]) => l);
  note(2, kits.reduce((m, [k]) => m | (1 << k), 0), 5);
  if (kits.length) chunks.push(chunk('DKT1', join(kits.map(([k, l]) => bankChunk('DBK1', k, l)))));
  const g = at.get('global:0:0');
  if (g) { div[31] = 1; chunks.push(chunk('GLB1', join([g.subarray(0, 0x348), Uint8Array.from(RAM_ONLY), g.subarray(0x348)]))); }
  const body = join([chunk('DIV1', div), ...chunks]);
  const head = new Uint8Array(0x18);
  putText(head, 0, 'KORG'); head[4] = PRODUCT;
  putText(head, 0x10, 'PCG1');
  put32(head, 0x14, body.length);
  return join([head, body]);
}

// ------------------------------------------------------------------ SNG
// 00 00 FF FF at 10h, at 14h where the songs' further bytes start (0: an OS 1 file); the list (1012 bytes) at 20h; five words
// (the cue lists, their size, the songs, 428h, 16 x the count); the names; the cue lists; each song's 4540 bytes with its events;
// then for each song 412 bytes: its Tone Adjusts, OS 2's further bytes, its place in the list
const MGR = 1012;
const CUES = 4400;
const SONG = WIRE.multi;
const OLD_SONG = 4540;
const LESS = SONG - OLD_SONG;
const ADJUSTS = [4568, 384];
const DIR = 0x428;
export const isKarmaSng = (bytes) => { const b = bytesOf(bytes); return b.length >= DIR && isFile(b, 1); };

/** A KARMA .SNG as the image of its sequencer memory (a 74's data), or null. moved: the words of a song that are addresses. */
export function readKarmaSng(bytes, { moved, eventMax, emptyCues }) {
  const b = bytesOf(bytes);
  if (!isKarmaSng(b)) return null;
  const mgr = b.slice(0x20, 0x20 + MGR);
  const [cueAt, cueSize, songsAt, dirAt, dirSize] = [0, 1, 2, 3, 4].map((k) => be32(b, 0x20 + MGR + 4 * k));
  const count = mgr[811];
  const list = mgr.subarray(812, 812 + count);
  const start = be32(mgr, 0);
  const addr = (k) => (k < count ? be32(mgr, 8 + 4 * list[k]) : be32(mgr, 4));
  const size = be32(mgr, 4) - start;
  if (count > 200 || (cueSize !== 0 && cueSize !== CUES) || dirAt !== DIR || dirSize !== 16 * count || size < 0 || size + count * LESS > eventMax) return null;
  if (cueAt + cueSize > b.length || songsAt + size > b.length) return null;
  const moreAt = be32(b, 0x14);
  if (moreAt && moreAt + count * LESS > b.length) return null;
  const parts = [];
  for (let k = 0; k < count; k++) {
    const a = songsAt + addr(k) - start;
    const n = addr(k + 1) - addr(k);
    if (addr(k) < start || n < OLD_SONG || a + n > b.length) return null;
    const more = moreAt ? b.subarray(moreAt + k * LESS, moreAt + (k + 1) * LESS) : null;
    const w = joinRecord('multi', b.subarray(a, a + OLD_SONG), more?.subarray(ADJUSTS[1], ADJUSTS[1] + 26));
    if (more) w.set(more.subarray(0, ADJUSTS[1]), ADJUSTS[0]);
    for (const o of moved) { const v = be32(w, o); if (v) put32(w, o, v + (k + 1) * LESS); }
    parts.push(w, b.subarray(a + OLD_SONG, a + n));
  }
  for (let k = 0; k < count; k++) put32(mgr, 8 + 4 * list[k], be32(mgr, 8 + 4 * list[k]) + k * LESS);
  put32(mgr, 4, be32(mgr, 4) + count * LESS);
  return join([mgr, cueSize ? b.subarray(cueAt, cueAt + cueSize) : emptyCues, ...parts]);
}

/** The sequencer memory's image as the KARMA saves it. */
export function writeKarmaSng(image, { moved }) {
  const mgr = image.slice(0, MGR);
  const count = mgr[811];
  const list = mgr.slice(812, 812 + count);
  const start = be32(mgr, 0);
  const addr = (k) => (k < count ? be32(image, 8 + 4 * list[k]) : be32(image, 4));
  const names = [];
  const songs = [];
  const more = [];
  for (let k = 0; k < count; k++) {
    const a = MGR + CUES + addr(k) - start;
    const n = addr(k + 1) - addr(k);
    if (a < MGR + CUES || n < SONG || a + n > image.length) throw new Error(`Song ${list[k]} lies outside the sequencer memory.`);
    const w = image.slice(a, a + SONG);
    for (const o of moved) { const v = be32(w, o); if (v) put32(w, o, v - (k + 1) * LESS); }
    const { old, added } = splitRecord('multi', w);
    names.push(w.subarray(0, 16));
    songs.push(old, image.subarray(a + SONG, a + n));
    more.push(w.subarray(ADJUSTS[0], ADJUSTS[0] + ADJUSTS[1]), added, Uint8Array.of(0, k));
  }
  for (let k = 0; k < count; k++) put32(mgr, 8 + 4 * list[k], addr(k) - k * LESS);
  put32(mgr, 4, addr(count) - count * LESS);
  const cueAt = DIR + 16 * count;
  const words = new Uint8Array(20);
  [cueAt, CUES, cueAt + CUES, DIR, 16 * count].forEach((v, i) => put32(words, 4 * i, v));
  const head = new Uint8Array(0x20);
  putText(head, 0, 'KORG'); head[4] = PRODUCT; head[5] = 1;
  head[0x12] = 0xff; head[0x13] = 0xff;
  const body = join([head, mgr, words, ...names, image.subarray(MGR, MGR + CUES), ...songs]);
  if (count) put32(body, 0x14, body.length);
  return join([body, ...more]);
}

// ------------------------------------------------------------------ KGE (user GEs)
const GE_BANK = GE.size * GE.bank;
export const isKarmaKge = (bytes) => isFile(bytesOf(bytes), 5, 'KGE1');
const geBankName = (b) => `${GE.first + GE.bank * b}-${GE.first + GE.bank * b + GE.bank - 1}(U-${'ABCDEFGHIJ'[b]})`;
/** A .KGE: { banks: [{ bank, data: 32 GEs }], templates }, or null when it is not one or a checksum is wrong. */
export function readKge(bytes) {
  const b = bytesOf(bytes);
  if (!isKarmaKge(b) || 0x18 + be32(b, 0x14) > b.length) return null;
  const banks = [];
  let templates = null;
  for (let p = 0x18; p + 8 <= b.length;) {
    const id = ascii(b, p);
    const stop = p + 8 + be32(b, p + 4);
    if (stop > b.length) return null;
    if (id === 'GEB1') { p += 8; continue; }
    if (id === 'GE_1') {
      if (stop - p !== 0x24 + GE_BANK + 4 || be32(b, p + 0x0c) !== GE.size || be32(b, p + 0x10) >= GE.banks) return null;
      const data = b.slice(p + 0x24, p + 0x24 + GE_BANK);
      if (geChecksum(data) !== be32(b, p + 0x24 + GE_BANK)) return null;
      banks.push({ bank: be32(b, p + 0x10), data });
    } else if (id === 'TMP1') {
      templates = b.slice(p + 0x20, p + 0x20 + GE.templates);
      if (stop - p !== 0x20 + GE.templates + 4 || geChecksum(templates, true) !== be32(b, p + 0x20 + GE.templates)) return null;
    }
    p = stop;
  }
  return { banks, templates };
}
/** The .KGE the KARMA saves of banks ([{ bank, data }]) and templates (or null). */
export function writeKge({ banks = [], templates = null }) {
  const word = (v) => { const d = new Uint8Array(4); put32(d, 0, v); return d; };
  const title = (s) => { const d = new Uint8Array(16); putText(d, 0, s); return d; };
  const parts = [chunk('DIV1', new Uint8Array(8))];
  if (banks.length) parts.push(chunk('GEB1', join(banks.map(({ bank, data }) => chunk('GE_1', join([word(GE.bank), word(GE.size), word(bank), title(geBankName(bank)), data, word(geChecksum(data))]))))));
  if (templates) parts.push(chunk('TMP1', join([word(GE.templates), word(0), title('User Template   '), templates, word(geChecksum(templates, true))])));
  const body = join(parts);
  const head = new Uint8Array(0x18);
  putText(head, 0, 'KORG'); head[4] = PRODUCT; head[5] = 5;
  putText(head, 0x10, 'KGE1');
  put32(head, 0x14, body.length);
  return join([head, body]);
}
