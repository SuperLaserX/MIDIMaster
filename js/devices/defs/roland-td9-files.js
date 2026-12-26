// Roland TD-9 (OS 2.00): its files on a USB memory, in Roland/TD9: backups of the whole memory (BACKUP1.TD9 to BACKUP10.TD9) and recordings of its Quick Rec
// (SEQD001.TD9 to SEQD100.TD9). A file is a head of 24 bytes with its name, the content and the sum of the content's bytes; checked with the unit's own program (tools/roland/td/td9.mjs).
import { openRoot } from './roland-usb-files.js';
import * as D from './roland-td9-data.js';
import * as N from './roland-td9-rec.js';

export { N };
export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const M = { id: 'roland-td9', name: 'TD-9', kits: 99, family: 0x2d };
const MAGIC = 'Roland TD-9 ', HEAD = 24, BODY = 0x1ba08, NAMED = 12, BACKUP = HEAD + BODY + 4;
/** The memory as the editor has it: the name of the backup (12 bytes, 8 in use), then the content. */
export const MEMORY = NAMED + BODY;
const KITS_AT = NAMED + 10596, PADS_AT = NAMED + 18120; // the common values of all kits, then the pads of all kits
export const COMMON = 76, PAD = 48, PADS = 20, KIT_SIZE = COMMON + PADS * PAD, SETUP_SIZE = KITS_AT;
/** The kit of the editor has one byte more, the pad its page shows; the setup three: the trigger input, the song, the percussion note. */
export const KIT = KIT_SIZE + 1, SETUP = SETUP_SIZE + 3;
export const PLACES = ['KICK', 'SNARE head', 'SNARE rim', 'TOM 1 head', 'TOM 1 rim', 'TOM 2 head', 'TOM 2 rim', 'TOM 3 head', 'TOM 3 rim', 'HI-HAT bow', 'HI-HAT edge', 'CRASH 1 bow', 'CRASH 1 edge', 'CRASH 2 bow', 'CRASH 2 edge', 'RIDE bow', 'RIDE edge', 'RIDE bell', 'AUX head', 'AUX rim'];
export const INPUTS = ['KICK', 'SNARE', 'TOM 1', 'TOM 2', 'TOM 3', 'HI-HAT', 'CRASH 1', 'CRASH 2', 'RIDE', 'AUX'];
export const padAt = (p) => COMMON + PAD * p;

// ---------------------------------------------------------------- values
export const get = (d, at, size = 1, signed = false) => { const v = size === 2 ? (d[at] << 8) | d[at + 1] : d[at]; return signed ? (v << (32 - 8 * size)) >> (32 - 8 * size) : v; };
export const put = (d, at, v, size = 1) => { if (size === 2) d[at++] = (v >> 8) & 255; d[at] = v & 255; };
const text = (d, at, n) => String.fromCharCode(...d.subarray(at, at + n)).replace(/[^\x20-\x7e]/g, ' ').trimEnd();
const putText = (d, at, n, t) => { for (let i = 0; i < n; i++) { const c = i < t.length ? t.charCodeAt(i) : 32; d[at + i] = c >= 32 && c < 127 ? c : 32; } return d; };
export const NAME = 8, SUB = 16;
export const kitName = (d) => text(d, 0, NAME), setKitName = (d, t) => putText(d, 0, NAME, t);
export const subName = (d) => text(d, NAME, SUB), setSubName = (d, t) => putText(d, NAME, SUB, t);
/** The name of a backup, of a setup (its backup's) or of a recording. */
export const nameOf = (d) => text(d.head ?? d, 0, NAME), setName = (d, t) => putText(d, 0, NAME, t);

// ---------------------------------------------------------------- instruments: the editor counts them in the order of the display, the unit stores a number of its own and two more bytes
export const NAMES = D.NAMES.split('|'), OFF = NAMES.length - 1;
const nums = (s) => s.split(' ').map(Number), IDS = nums(D.IDS), TYPES = nums(D.TYPES), SIZES = nums(D.SIZES), BY_ID = new Map(IDS.map((id, i) => [id, i]));
export const groupOf = (k) => Math.max(0, D.GROUPS.findIndex(([, a, n]) => k >= a && k < a + n));
export const idOf = (k) => IDS[k];
export const indexOf = (id) => BY_ID.get(id) ?? OFF, instOf = (d, p) => indexOf(get(d, padAt(p) + 2, 2));
/** What a sound of a group has: a drum its muffling, a cymbal its size, the hi-hat its pedal, the others a decay. */
export const MUFFLED = [0, 2, 4], HIHAT = 6, SIZED = [6, 7, 8, 9];
/** Another instrument, as the unit sets it: a cymbal gets its own size, and a sound of another group starts without tuning, muffling and decay of the one before. */
export function setInst(d, p, k) {
  const o = padAt(p), was = groupOf(instOf(d, p)), g = groupOf(k); if (get(d, o + 2, 2) === IDS[k]) return d;
  put(d, o + 2, IDS[k], 2); put(d, o + 4, TYPES[k], 2); if (SIZED.includes(g)) d[o + 8] = SIZES[k]; if (g === HIHAT) d[o + 12] = 0;
  if (g !== was) { put(d, o + 6, 0, 2); if (MUFFLED.includes(g)) d[o + 10] = 0; else d[o + 9] = 100; }
  return d;
}

// ---------------------------------------------------------------- files
const ascii = (b, at, n) => String.fromCharCode(...b.subarray(at, at + n));
const sumOf = (b) => { let s = 0; for (let i = HEAD; i < b.length - 4; i++) s += b[i]; return s >>> 0; }, view = (b) => new DataView(b.buffer, b.byteOffset, b.length);
/** An error with a few words for the lists of the page. */
const refuse = (message, brief) => Object.assign(new Error(message), brief ? { brief } : {});
/** { kind: 'backup' | 'pattern', name, data } of a file; throws when it is none, damaged, or not one of version 2. */
export function readFile(b) {
  if (ascii(b, 0, 12) !== MAGIC) throw new Error('This is not a backup or recording of a TD-9.');
  const kind = b.length === BACKUP ? 'backup' : b.length === N.FILE ? 'pattern' : null;
  if (!kind) throw refuse('This TD-9 file does not have the length that version 2.00 writes: it is from version 1.x, or it is cut off. The editor cannot check it and does not read it. Save the backup again on a TD-9 with version 2.00.', 'not a file of version 2');
  if (view(b).getUint32(b.length - 4) !== sumOf(b)) throw new Error('The checksum of the file is wrong: it is damaged, and the TD-9 refuses it too.');
  if (kind === 'pattern') { const data = N.parse(b); return { kind, name: nameOf(data.head), data }; }
  const data = new Uint8Array(MEMORY); data.set(b.subarray(12, HEAD)); data.set(b.subarray(HEAD, -4), NAMED); return { kind, name: nameOf(data), data };
}
export const ownFile = (b) => readFile(b);
export function writeFile(_m, kind, data) {
  const b = new Uint8Array(kind === 'pattern' ? N.FILE : BACKUP); [...MAGIC].forEach((c, i) => { b[i] = c.charCodeAt(0); });
  if (kind === 'pattern') N.fill(b, data); else { b.set(data.subarray(0, NAME), 12); b.set(data.subarray(NAMED), HEAD); }
  view(b).setUint32(b.length - 4, sumOf(b)); return b;
}
const wide = (data, size) => { const d = new Uint8Array(size); d.set(data); return d; };
export const kitOf = (data) => wide(data, KIT), bytesOf = (d) => d.slice(0, d.length === SETUP ? SETUP_SIZE : KIT_SIZE);
export function kitIn(memory, k) { const d = new Uint8Array(KIT); d.set(memory.subarray(KITS_AT + COMMON * k, KITS_AT + COMMON * (k + 1))); d.set(memory.subarray(PADS_AT + PADS * PAD * k, PADS_AT + PADS * PAD * (k + 1)), COMMON); return d; }
/** A new copy of the memory with a kit in it. */
export function withKit(memory, k, d) { const x = memory.slice(); x.set(d.subarray(0, COMMON), KITS_AT + COMMON * k); x.set(d.subarray(COMMON, KIT_SIZE), PADS_AT + PADS * PAD * k); return x; }
export const setupIn = (memory) => wide(memory.subarray(0, SETUP_SIZE), SETUP), withSetup = (memory, d) => { const x = memory.slice(); x.set(d.subarray(0, SETUP_SIZE)); return x; };

// ---------------------------------------------------------------- the folder on the USB memory (roland-td-drive.js); single kits are no files of the TD-9
export const DIRS = { backup: '', pattern: '' }, NUMBER = { backup: /^BACKUP(\d{1,2})\.TD9$/i, pattern: /^SEQD(\d{3})\.TD9$/i }, RECORDINGS = 100;
export const backupFile = (n) => `BACKUP${n + 1}.TD9`, patternFile = (n) => `SEQD${String(n + 1).padStart(3, '0')}.TD9`;
export const noText = (kind, n) => (kind === 'backup' ? String(n + 1) : String(n + 1).padStart(3, '0')), kitNo = (k) => String(k + 1).padStart(2, '0');
export const NO_FOLDER = 'No folder Roland/TD9 in there. Select the USB memory itself, or a copy of it. The TD-9 makes the folder when it saves a backup.';
export const openFiles = (picked) => openRoot(picked, 'TD9');
export const SAVE = 'SETUP, UTIL, USB, SAVE', LOAD = ['On the TD-9, load the file with SETUP, UTIL, USB, LOAD: backup data or Quick Rec data.', 'A backup replaces everything in the unit; the TD-9 can also take only its kits, one kit, or only its setup. Quick Rec data is one recording.'];
export const backName = (memory) => nameOf(memory);
export const PTN = { one: 'recording', many: 'recordings' };

// ---------------------------------------------------------------- a plain kit, setup and memory of the editor's own
export const NOTES = [36, 38, 40, 48, 50, 45, 47, 43, 58, 46, 26, 49, 55, 57, 52, 51, 59, 53, 27, 28];
const KIND = [0, 2, 2, 4, 4, 4, 4, 4, 4, 6, 6, 7, 7, 7, 7, 9, 9, 9, 11, 11];
export const firstOf = (g) => D.GROUPS[g][1];
export function makeKit(name = 'New kit') {
  const d = new Uint8Array(KIT); setKitName(d, name); setSubName(d, '');
  d.set([80, 80, 80, 60, 1, 3, 2, 1, 0, 50, 60, 0, 6, 0, 3, 0], 24); [42, 22, 44, 37].forEach((v, i) => put(d, 40 + 2 * i, v, 2));
  for (const p of upTo(PADS)) { const o = padAt(p); d[o + 8] = 14; setInst(d, p, OFF); setInst(d, p, firstOf(KIND[p])); d[o] = 80; d[o + 1] = 30; d[o + 9] = 100; d[o + 11] = [0, 0, 0, -5, -5, 0, 0, 5, 5, -6, -6, -8, -8, 8, 8, 6, 6, 6, 0, 0][p] & 255; put(d, o + 14, NOTES[p], 2); }
  return d;
}
/** Places in the setup, the 12 bytes of the name counted. */
export const AT = { trig: NAMED + 732, perc: NAMED + 1216, song: NAMED + 6960, kit: NAMED + 10560, currentSong: NAMED + 6884 }, SLOT = 44, SONG = 36, SONGS = 100;
/** A pad type and what the unit sets with it: everything but the crosstalk cancel. */
export function setTrigType(d, i, t) { const o = AT.trig + SLOT * i, [, code, values] = D.TRIG_TYPES[t]; d[o] = code; values.forEach((v, k) => { if (v !== null) d[o + 1 + k] = v; }); return d; }
/** The editor's own percussion set: an instrument of the unit for each note of General MIDI drums, found by its name; the others silent. */
const GM = { 37: 'stick|rim', 39: 'clap', 54: 'tambourine', 56: 'cowbell', 58: 'vibra', 60: 'bongo', 61: 'bongo', 62: 'conga', 63: 'conga', 64: 'conga', 65: 'timbale', 66: 'timbale', 67: 'agogo', 68: 'agogo', 69: 'cabasa', 70: 'maracas', 71: 'whistle', 72: 'whistle', 73: 'guiro', 74: 'guiro', 75: 'claves', 76: 'wood', 77: 'wood', 78: 'cuica', 79: 'cuica', 80: 'triangle', 81: 'triangle' };
const byName = (t) => NAMES.findIndex((n) => new RegExp(t, 'i').test(n));
export function makeSetup(name = 'New') {
  const d = new Uint8Array(SETUP); setName(d, name); const at = (o, ...v) => d.set(v.map((x) => x & 255), NAMED + o);
  at(128, 8, 100, 0, 0); putText(d, NAMED + 132, NAME, name); putText(d, NAMED + 140, NAME, ''); at(696, 1); at(1172, 9, 2, 16, 0, 1, 1, 1, 1, 0, 90); at(6920, 2, 80, 0, 0, 0, 1, 1); at(10560, 0);
  upTo(10).forEach((i) => { d.fill(255, AT.trig + SLOT * i + 11, AT.trig + SLOT * (i + 1)); setTrigType(d, i, D.TRIG_TYPES.findIndex(([n]) => n === ['KD85', 'PD125', 'PD85', 'PD85', 'PD85', 'VH11', 'CY12C', 'CY12C', 'CY15R', 'PD8'][i])); d[AT.trig + SLOT * i + 7] = 20; });
  for (const n of upTo(128)) { const o = AT.perc + SLOT * n, k = GM[n] ? byName(GM[n]) : -1; put(d, o, IDS[k < 0 ? OFF : k], 2); d.set([80, 0, 0, 0, 0, 100, 30, 0], o + 2); }
  for (const i of upTo(SONGS)) d[AT.song + SONG * i + 1] = 80;
  return d;
}
export function makeMemory({ kit = (k) => makeKit(`Kit ${k + 1}`), name = 'BACKUP' } = {}) {
  let x = withSetup(new Uint8Array(MEMORY), makeSetup(name)); for (const k of upTo(M.kits)) { const d = kit(k); x.set(d.subarray(0, COMMON), KITS_AT + COMMON * k); x.set(d.subarray(COMMON, KIT_SIZE), PADS_AT + PADS * PAD * k); } return x;
}
