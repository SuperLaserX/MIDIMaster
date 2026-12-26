// Roland SPD-30 (OS 2.04): its files on a USB memory, in ROLAND/SPD30/DATA01 to DATA99: single kits (KIT/KIT01.BIN), phrases (PHRASE/PHRASE01.BIN) and backups of everything
// (BACKUP/BACKUP01.BIN). SPD30INI.BIN says which DATA folder the unit has in use.
//
// A kit file and a backup: a head ('SVD2', the size, a name), a table of its parts, the parts (each with the number and size of its records), and the MD5 sum of everything
// before it. A phrase file has no head and no sum. Checked with the unit's own program (tools/roland/td/spd30.mjs).
import { findFolder } from '../../core/sample/folder.js';
import { filesOf, md5 } from './roland-usb-files.js';
import * as D from './roland-spd30-data.js';
import * as N from './roland-spd30-phrase.js';

export const M = { id: 'roland-spd30', name: 'SPD-30', kits: 99, family: 0x4b };
export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const get = (d, at, size = 1, signed = false) => { let v = 0; for (let i = 0; i < size; i++) v = v * 256 + d[at + i]; return signed && v >= 2 ** (8 * size - 1) ? v - 2 ** (8 * size) : v; };
export const put = (d, at, v, size = 1) => { for (let i = size - 1, x = v; i >= 0; i--) { d[at + i] = x & 255; x = Math.floor(x / 256); } };
const two = (n) => String(n + 1).padStart(2, '0');
export const DIRS = { kit: 'KIT', backup: 'BACKUP', pattern: 'PHRASE' };
export const kitFile = (n) => `KIT/KIT${two(n)}.BIN`, backupFile = (n) => `BACKUP/BACKUP${two(n)}.BIN`, patternFile = (n) => `PHRASE/PHRASE${two(n)}.BIN`;
export const NUMBER = { kit: /^KIT(\d\d)\.BIN$/i, backup: /^BACKUP(\d\d)\.BIN$/i, pattern: /^PHRASE(\d\d)\.BIN$/i };
export const noText = (_kind, n) => two(n), kitNo = two, MAX_FILES = 99;
/** How the unit names its pages. */
export const LOAD = ['On the SPD-30, load the file with USB MEMORY, LOAD: KIT, PHRASE or BACKUP.', 'A kit file replaces one kit, a phrase file one phrase. A backup replaces everything in the unit.'], SAVE = 'USB MEMORY, SAVE, BACKUP';
export const OTHERS = { trig: ['Trigger banks', 'Trigger bank', 'Triggers'], chain: ['Kit chains', 'Kit chain', 'Kit chains'], pattern: ['Phrases', 'Phrase', 'Phrase settings'] };
/** The files of a USB memory: { list, read, write, folders: [names], folder: the one in use }; null when the SPD-30 has nothing on it. want: another DATA folder. */
export async function openFiles(picked, want) {
  let root = await findFolder(picked, ['ROLAND', 'SPD30']), only = null; // the memory, ROLAND, SPD30, or one of its DATA folders
  if (!root && /^DATA\d\d$/i.test(picked.name)) { only = picked.name.toUpperCase(); root = { async *entries() { yield [picked.name, picked]; } }; }
  if (!root) return null;
  const folders = []; for await (const [n, x] of root.entries()) if (x.kind === 'directory' && /^DATA\d\d$/i.test(n)) folders.push(n.toUpperCase()); folders.sort(); if (!folders.length) return null;
  const io = filesOf(root), ini = only ? null : await io.read('SPD30INI.BIN'), now = ini ? String.fromCharCode(...ini).match(/DATA\d\d/i)?.[0].toUpperCase() : null, folder = [want, now, folders[0]].find((n) => folders.includes(n)), at = (p) => `${folder}/${p}`;
  return { list: (p) => io.list(at(p)), read: (p) => io.read(at(p)), write: (p, b) => io.write(at(p), b), folders, folder };
}
export const NO_FOLDER = 'No files of an SPD-30 in there. Select the USB memory itself, or a copy of it. On a new one, save a kit or a backup with the SPD-30 first.';

// ---------------------------------------------------------------- a kit: 16 pads (8 of its own, 4 external ones with head and rim), one effect
export const NAME = 16, PADS = 12, OWN = 8, PADS_AT = 0x5e, PAD = 36, LAYER = 16, KIT_SIZE = 654, FX_TYPE = 0x20, FX = 0x21, FX_COUNT = 30;
/** The kit of the editor has a byte more: the pad its page shows. */
export const KIT = KIT_SIZE + 1;
export const PLACES = [...upTo(OWN).map((i) => `Pad ${i + 1}`), ...upTo(4).map((i) => `Ext pad ${i + 1}`)];
export const isExt = (p) => p >= OWN, sideName = (p, l) => (isExt(p) ? (l ? 'Rim' : 'Head') : l ? 'Layer B' : 'Layer A');
export const padAt = (p) => PADS_AT + PAD * p, layerAt = (p, l) => padAt(p) + 4 + LAYER * l;
const textAt = (d, at, n) => String.fromCharCode(...d.subarray(at, at + n)).replace(/[^\x20-\x7e]/g, ' ').trimEnd();
export const putText = (d, at, n, t) => { for (let i = 0; i < n; i++) { const c = i < t.length ? t.charCodeAt(i) : 32; d[at + i] = c >= 32 && c < 127 ? c : 32; } return d; };
export const nameOf = (d) => textAt(d, d.length === N.HEAD ? 4 : 0, NAME), setName = (d, t) => putText(d, 0, NAME, t);
export const phraseName = (d) => textAt(d, 4, NAME), setPhraseName = (d, t) => putText(d, 4, NAME, t);

export const GROUPS = D.INSTRUMENTS.map(([n]) => n), INSTS = D.INSTRUMENTS.map(([, l]) => l.split('|')), OFF = GROUPS.length - 1;
const NO_REVERSE = D.INSTRUMENTS.map(([, , l]) => new Set(l));
/** An instrument is a group and a number in it; the editor has them as group x 256 + number. */
export const instOf = (d, p, l) => { const o = layerAt(p, l); return (d[o] << 8) | d[o + 1]; }, instName = (k) => INSTS[k >> 8]?.[k & 255] ?? `Instrument ${k & 255}`;
export const canReverse = (k) => !NO_REVERSE[k >> 8]?.has(k & 255);
export function setInst(d, p, l, k) { const o = layerAt(p, l); d[o] = k >> 8; d[o + 1] = k & 255; return d; }
const PEDAL = 4, HAT = GROUPS.indexOf('HH'), sides = (fn) => { for (const p of upTo(PADS)) for (const l of [0, 1]) fn(layerAt(p, l), p, l); };
/** Another group, as on the unit: its first instrument. The unit then looks at the whole kit: a hi-hat without a HH control closes with the pedal, other sounds have none (the sound of the pedal stays that). */
export function setGroup(d, p, l, g) { setInst(d, p, l, g << 8); return hats(d); }
export function hats(d) { sides((o) => { if (d[o] === HAT) d[o + 12] ||= 1; else if (d[o + 12] !== PEDAL) d[o + 12] = 0; }); return d; }
/** What the hi-hat pedal does with a sound. Only one can be the sound of the pedal: the unit takes that from the others (a hi-hat then closes with it). */
export function setPedal(d, p, l, v) {
  d[layerAt(p, l) + 12] = v; if (v === PEDAL) sides((o, q) => { if (q !== p && d[o + 12] === PEDAL) d[o + 12] = d[o] === HAT ? 1 : 0; });
  return d;
}
export const fxAt = (i) => FX + 2 * i, BIAS = 0x8000, fxGet = (d, i) => get(d, fxAt(i), 2) - BIAS, fxPut = (d, i, v) => put(d, fxAt(i), v + BIAS, 2);
/** Another effect, with the first values of the unit. Places the effect has no value for stay as they are, as on the unit. */
export function setFxType(d, type) { d[FX_TYPE] = type; (D.EFFECTS[type]?.[2] ?? []).forEach((row, i) => fxPut(d, i, row[3])); return d; }

/** A plain kit of the editor's own. */
const START = [['TOM', 0], ['TOM', 1], ['TOM', 2], ['CYM', 1], ['KIK', 0], ['SNR', 0], ['HH', 0], ['RD', 0], ['KIK', 0], ['SNR', 0], ['HH', 0], ['RD', 0]], RIM = [['KIK', 1], ['SNR', 1], ['HH', 1], ['RD', 1]];
export const first = (group, n = 0) => (GROUPS.indexOf(group) << 8) | n;
export function makeKit(name = 'New kit') {
  const d = new Uint8Array(KIT); setName(d, name); d[0x10] = 90; put(d, 0x11, 39, 2); d.set([42, 22, 44, 3, 0, 16, 14, 15, 16], 0x13); for (const i of upTo(FX_COUNT)) fxPut(d, i, 0); setFxType(d, 1);
  for (const p of upTo(PADS)) {
    d.set([0, isExt(p) ? 127 : 1, 0, 1], padAt(p));
    for (const l of [0, 1]) {
      const o = layerAt(p, l); d.set([0, 0, 100, 15, 9, 0x60, 0, 0, 50, 100, 0, 60, 0, 16, 0, 0], o); setInst(d, p, l, isExt(p) && l ? first(...RIM[p - OWN]) : l ? first('OFF') : first(...START[p]));
      d[o + 14] = isExt(p) ? N.HITS[OWN + 2 * (p - OWN) + l][4] : 60 + p + 8 * l; if (p === 10) d[o + 12] = PEDAL;
    }
  }
  return hats(d);
}

// ---------------------------------------------------------------- trigger banks, kit chains, setup
export const INPUTS = 4, INPUT = 10, INPUT_AT = 18, inputAt = (i) => INPUT_AT + INPUT * i, STEPS = 20, STEP_AT = 16;
export const PARTS = { trig: { size: 58, count: 3 }, chain: { size: 56, count: 8 }, pattern: { size: N.HEAD, count: 50 } };
/** The trigger bank of the editor has a byte more: the input its page shows. */
export const TRIG = PARTS.trig.size + 1, CHAIN = PARTS.chain.size;
/** A pad type as stored; the unit sets everything but the crosstalk with it. */
export function setTrigType(d, i, type) { const t = D.TRIG_TYPES[type - 3], o = inputAt(i); d[o + 1] = type; if (t) d.set(t.slice(1, 9), o + 2); return d; }
const trigType = (name) => 3 + D.TRIG_TYPES.findIndex(([n]) => n === name);
export function makeTrig(name = 'New bank') { const d = new Uint8Array(TRIG); setName(d, name); d[16] = 10; ['KD-9', 'PDX-8', 'CY-8', 'CY-8'].forEach((t, i) => { d[inputAt(i)] = 40; setTrigType(d, i, trigType(t)); }); return d; }
export function makeChain(name = 'New chain') { const d = new Uint8Array(CHAIN); setName(d, name); d.set([1, 0], STEP_AT); return d; }
/** The setup: the parts of a backup it is made of, one after the other. */
const SETUP_PARTS = { stp: 10, sec: 2, sys: 32, pnl: 8, seq: 14, vlk: 28, ipg: 8, ipd: 32, fvk: 20, srv: 376 };
export const AT = {}; let end = 0; for (const [k, n] of Object.entries(SETUP_PARTS)) { AT[k] = end; end += n; }
export const SETUP = end, FAVORITES = 10;
export function makeSetup() {
  const d = new Uint8Array(SETUP), set = (key, ...v) => d.set(v, AT[key]);
  set('stp', 0, 1); set('sys', 9, 0, 1, 0, 0, 10, 11, 12, 0, 16, 0, 0, 1, 2, 0, 0, 0, 0, 0, 0, 1, 0, 1, 2, 3, 0, 0, 12, 12, 12, 1, 3); set('pnl', 5, 10, 1, 1, 0, 0, 0, 20); set('seq', 0, 120, 1, 0, 0, 0, 0, 0, 7, 15, 0, 4, 4, 0); set('vlk', 14, 17, 40, 37); set('ipg', 10);
  for (const i of upTo(OWN)) d.set([50, 12, 2, 0], AT.ipd + 4 * i); for (const i of upTo(FAVORITES)) d.set([1, i + 1], AT.fvk + 2 * i); return d;
}

// ---------------------------------------------------------------- phrases
export { N };
export const PTN = {
  count: 50, code: (i) => `P${two(i)}`, name: () => 'New phrase', number: (head) => head, fit: N.fit, one: 'phrase', many: 'phrases', own: 'phrase', accept: '.bin', file: 'PHRASE01.BIN',
};
export function makePattern(name = 'New phrase') {
  const d = new Uint8Array(N.HEAD); d.set([0x70, 0x68, 0x72, 0x73]); putText(d, 4, NAME, name); for (const p of upTo(8)) d[N.PART_AT + 16 * p + 1] = 100;
  for (const [o, v] of [[0xa0, 4], [0xa2, 4], [0xa4, 4], [0xa6, 12000]]) put(d, o, v, 2); d.fill(1, N.MUTE_AT + N.PARTS * N.SPOTS, N.MUTE_AT + 256); return d;
}
export const patternBytes = ({ head, file }) => { const b = new Uint8Array(N.HEAD + 4 + file.length); b.set(N.mark(head, file)); put(b, N.HEAD, file.length / N.EVENT, 4); b.set(file, N.HEAD + 4); return b; };
export function patternOf(b) {
  const n = get(b, N.HEAD, 4), end = N.HEAD + 4 + N.EVENT * n; if (textAt(b, 0, 4) !== 'phrs' || b.length < end || n < 2 || b[N.HEAD + 4 + 2] !== 0x8a) throw new Error('This is not a phrase of an SPD-30, or it is damaged.');
  return { head: b.slice(0, N.HEAD), file: b.slice(N.HEAD + 4, end) };
}

// ---------------------------------------------------------------- files
const u32 = (b, at) => get(b, at, 4), TAG = { KITa: 'kit', TBKa: 'trig', CBKa: 'chain', STPa: 'stp', SECa: 'sec', SYSa: 'sys', PNLa: 'pnl', SEQa: 'seq', VLKa: 'vlk', IPGa: 'ipg', IPDa: 'ipd', FVKa: 'fvk', SRVa: 'srv', PHRa: 'phrases' };
const RECORDS = { kit: 100, trig: 3, chain: 8, ipd: 8, fvk: 10 }, SUM = 16, HEADS = { kit: 0x30, backup: 0x100 }, PAGE = 512;
const sizeOf = (key) => (key === 'kit' ? KIT_SIZE : PARTS[key]?.size ?? SETUP_PARTS[key] / (RECORDS[key] ?? 1));
/** { kind: 'kit' | 'backup' | 'pattern', name, data }; data: the bytes of a kit, of a phrase, or of a backup { name, kit, trig, ..: the records of each part; phrases: [bytes | null] }. Throws when it is none, or damaged. */
export function readFile(b) {
  if (textAt(b, 0, 4) === 'phrs') { patternOf(b); return { m: M, kind: 'pattern', name: phraseName(b), data: b.slice() }; }
  if (textAt(b, 2, 4) !== 'SVD2' || b.length < 80) throw new Error('This is not a kit, phrase or backup file of an SPD-30.');
  if (u32(b, 8) + 12 !== b.length) throw new Error('The file does not have the length the unit writes: it is damaged.');
  const sum = md5(b.subarray(0, b.length - SUM)); if (sum.some((x, i) => x !== b[b.length - SUM + i])) throw new Error('The checksum of the file is wrong: it is damaged, and the unit refuses it too.');
  const data = { name: textAt(b, 16, NAME) }, head = get(b, 0, 2) + 2;
  for (let o = 32; o + 16 <= head && b[o]; o += 16) {
    const key = TAG[textAt(b, o, 4)], at = u32(b, o + 8), count = u32(b, at), size = u32(b, at + 4); if (textAt(b, o + 4, 4) !== 'SP30' || !key) throw new Error('This file is of another Roland unit.');
    if (at + 16 + count * size > b.length || (key !== 'phrases' && size !== sizeOf(key))) throw new Error('The file does not have the parts the unit writes: it is damaged.');
    data[key] = b.slice(at + 16, at + 16 + count * size);
  }
  if (!data.kit) throw new Error('There is no kit in this file.');
  if (data.kit.length === KIT_SIZE && !data.sys) return { m: M, kind: 'kit', name: nameOf(data.kit), data: data.kit };
  for (const key of Object.values(TAG)) if (!data[key]) throw new Error('The backup does not have all its parts: it is damaged.');
  const list = data.phrases; data.phrases = upTo(PTN.count).map(() => null);
  for (let o = 0; o + 12 <= list.length && u32(list, o);) { const i = u32(list, o + 4), n = u32(list, o + 8); if (i < PTN.count && n) data.phrases[i] = list.slice(o + 12, o + 12 + n); o += u32(list, o); }
  return { m: M, kind: 'backup', name: data.name, data };
}
export function writeFile(_m, kind, data) {
  if (kind === 'pattern') return data.slice();
  const parts = kind === 'kit' ? [['KITa', data, 1, KIT_SIZE]] : Object.entries(TAG).map(([tag, key]) => {
    if (key !== 'phrases') return [tag, data[key], RECORDS[key] ?? 1, sizeOf(key)];
    const room = data.phrases.map((x) => Math.ceil(((x?.length ?? 0) + 12) / PAGE) * PAGE), all = new Uint8Array(room.reduce((a, n) => a + n, 0)).fill(255); let o = 0;
    data.phrases.forEach((x, i) => { put(all, o, room[i], 4); put(all, o + 4, i, 4); put(all, o + 8, x?.length ?? 0, 4); if (x) all.set(x, o + 12); o += room[i]; }); return [tag, all, 1, all.length];
  });
  const head = HEADS[kind], total = parts.reduce((a, [, x]) => a + 16 + x.length, head), b = new Uint8Array(total + SUM), write = (at, t) => [...t].forEach((c, i) => { b[at + i] = c.charCodeAt(0); });
  put(b, 0, head - 2, 2); write(2, 'SVD2'); put(b, 8, total + 4, 4); write(12, '1.00'); write(16, (kind === 'kit' ? nameOf(data) : data.name).slice(0, NAME)); let at = head;
  parts.forEach(([tag, x, count, size], i) => { const o = 32 + 16 * i; write(o, tag); write(o + 4, 'SP30'); put(b, o + 8, at, 4); put(b, o + 12, 16 + x.length, 4); put(b, at, count, 4); put(b, at + 4, size, 4); put(b, at + 8, 16, 4); b.set(x, at + 16); at += 16 + x.length; });
  b.set(md5(b.subarray(0, total)), total); return b;
}
export const ownFile = (b) => readFile(b);
const view = (data, size) => { const d = new Uint8Array(size); d.set(data); return d; };
export const kitOf = (data) => view(data, KIT), bytesOf = (d) => d.slice(0, KIT_SIZE), kitName = nameOf;
const record = (x, key, size, i) => x[key].subarray(size * i, size * (i + 1)), withRecord = (x, key, size, i, d) => { const all = x[key].slice(); all.set(d.subarray(0, size), size * i); return { ...x, [key]: all }; };
export const kitIn = (x, k) => kitOf(record(x, 'kit', KIT_SIZE, k)), withKit = (x, k, d) => { const y = withRecord(x, 'kit', KIT_SIZE, k, d); return k === M.kits - 1 ? withRecord(y, 'kit', KIT_SIZE, k + 1, d) : y; }; // (the unit writes kit 99 twice)
export const setupIn = (x) => { const d = new Uint8Array(SETUP); for (const key of Object.keys(SETUP_PARTS)) d.set(x[key], AT[key]); return d; };
export const withSetup = (x, d) => ({ ...x, ...Object.fromEntries(Object.entries(SETUP_PARTS).map(([key, n]) => [key, d.slice(AT[key], AT[key] + n)])) });
export const patternIn = (x, i) => (x.phrases[i] ? patternOf(x.phrases[i]) : null);
export const partIn = (x, key, i) => (key === 'pattern' ? patternIn(x, i)?.head ?? makePattern('(empty)') : view(record(x, key, PARTS[key].size, i), key === 'trig' ? TRIG : CHAIN));
export const withPart = (x, key, i, d) => withRecord(x, key, PARTS[key].size, i, d);
export const withPatterns = (x, list) => { const phrases = [...x.phrases]; for (const [i, p] of list) phrases[i] = patternBytes(p.file.length ? p : { head: p.head, file: N.fit(p.head, p.file).file }); return { ...x, phrases }; };
/** A whole backup of the editor's own. */
export function makeMemory({ kit = (k) => makeKit(`Kit ${k + 1}`), trig = (i) => makeTrig(`Bank ${i + 1}`), chain = (i) => makeChain(`Chain ${i + 1}`), setup = makeSetup(), phrases = [] } = {}) {
  const all = (n, make, size) => { const b = new Uint8Array(n * size); for (const i of upTo(n)) b.set(make(i).subarray(0, size), size * i); return b; };
  return withSetup({ name: 'BACKUP', kit: all(100, (k) => kit(Math.min(k, M.kits - 1)), KIT_SIZE), trig: all(3, trig, 58), chain: all(8, chain, CHAIN), phrases: upTo(PTN.count).map((i) => (phrases[i] ? patternBytes(phrases[i]) : null)) }, setup);
}
