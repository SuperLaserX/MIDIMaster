// Roland TD-15 and TD-11 (OS 1.14, 1.15): their files on a USB memory, in Roland/TD-15 or Roland/TD-11: single kits (Kit/KIT-001.TD0) and backups of the whole
// memory (Backup/BKUP-001.TD0). A file is a head of 48 bytes, the bytes of the memory and the MD5 sum of both; checked with the unit's own program (tools/roland/td/td15.mjs).
import { md5 } from './roland-usb-files.js';
import * as D from './roland-td15-data.js';

export const MODELS = { 'roland-td15': { id: 'roland-td15', name: 'TD-15', inst: D.INSTRUMENTS.td15, kits: 100, family: 0x66 }, 'roland-td11': { id: 'roland-td11', name: 'TD-11', inst: D.INSTRUMENTS.td11, kits: 50, family: 0x65 } };
export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const HEAD = 48, SUM = 16, PADS = 20, COMMON = 0x80, PAD = 0x14, KIT_FILE = 0x210, MEMORY = 0xdfe0, SETUP_FILE = 0x11a0, STORED = 100; // a backup of either unit has 100 kits
const KITS_AT = 0x11a0, PADS_AT = 0x43a0;
/** The kit of the editor has one byte more, the pad its page shows; the setup two: the trigger input and the song. */
export const KIT = KIT_FILE + 1, SETUP = SETUP_FILE + 2;
export const PLACES = ['KICK', 'SNARE head', 'SNARE rim', 'TOM 1 head', 'TOM 1 rim', 'TOM 2 head', 'TOM 2 rim', 'TOM 3 head', 'TOM 3 rim', 'HI-HAT bow', 'HI-HAT edge', 'CRASH 1 bow', 'CRASH 1 edge', 'CRASH 2 bow', 'CRASH 2 edge', 'RIDE bow', 'RIDE edge', 'RIDE bell', 'AUX head', 'AUX rim'];
export const INPUTS = ['KICK', 'SNARE', 'TOM 1', 'TOM 2', 'TOM 3', 'HI-HAT', 'CRASH 1', 'CRASH 2', 'RIDE', 'AUX'];
export const padAt = (p) => COMMON + PAD * p;
export const FX_TYPE = 0x31, FX = 0x34, FX_COUNT = 20;
export const EXT = 'TD0'; // of its files
export const kitFile = (n) => `Kit/KIT-${String(n + 1).padStart(3, '0')}.TD0`, backupFile = (n) => `Backup/BKUP-${String(n + 1).padStart(3, '0')}.TD0`;

// ---------------------------------------------------------------- values
export const get = (d, at, size = 1, signed = false) => { const v = size === 2 ? (d[at] << 8) | d[at + 1] : d[at]; return signed ? (v << (32 - 8 * size)) >> (32 - 8 * size) : v; };
export const put = (d, at, v, size = 1) => { if (size === 2) d[at++] = (v >> 8) & 255; d[at] = v & 255; };
const text = (d, at, n) => String.fromCharCode(...d.subarray(at, at + n)).replace(/[^\x20-\x7e]/g, ' ').trimEnd();
const putText = (d, at, n, t) => { for (let i = 0; i < n; i++) { const c = i < t.length ? t.charCodeAt(i) : 32; d[at + i] = c >= 32 && c < 127 ? c : 32; } return d; };
export const NAME = 12, SUB = 14; // sixteen are stored, the display shows fourteen
export const kitName = (d) => text(d, 0, NAME), setKitName = (d, t) => putText(d, 0, NAME, t);
export const subName = (d) => text(d, NAME, 16), setSubName = (d, t) => putText(d, NAME, 16, t);
export const fxRow = (type, i) => D.EFFECTS[type]?.[1][i] ?? null;
/** Another effect: its values start as the unit's own first ones. */
export function setFxType(d, type) { d[FX_TYPE] = type; for (let i = 0; i < FX_COUNT; i++) put(d, FX + 2 * i, fxRow(type, i)?.[3] ?? 0, 2); return d; }
/** An instrument is stored twice: its place in the list and its number. */
export const instOf = (d, p) => get(d, padAt(p) + 2, 2);
export function setInst(d, p, m, k) { put(d, padAt(p) + 2, k, 2); put(d, padAt(p) + 4, m.inst.ids[k], 2); return d; }
export const instNames = (m) => (m.names ??= m.inst.names.split('|'));
export const OFF = (m) => m.inst.ids.length - 1;

// ---------------------------------------------------------------- files
const ascii = (b, at, n) => String.fromCharCode(...b.subarray(at, at + n)).replace(/\0.*$/s, '');
/** { m, kind: 'kit' | 'backup', name, data } of a file; throws when it is none, or damaged. */
export function readFile(b) {
  const m = Object.values(MODELS).find((x) => ascii(b, 0, 6) === x.name), kind = { KT: 'kit', BK: 'backup' }[ascii(b, 6, 2)], size = { kit: KIT_FILE, backup: MEMORY }[kind];
  if (!m || !kind) throw new Error('This is not a kit or backup file of a TD-15 or TD-11.');
  if (b.length !== HEAD + size + SUM) throw new Error('The file does not have the length the unit writes: it is damaged.');
  const sum = md5(b.subarray(0, HEAD + size)); if (sum.some((x, i) => x !== b[HEAD + size + i])) throw new Error('The checksum of the file is wrong: it is damaged, and the unit refuses it too.');
  return { m, kind, name: kind === 'kit' ? text(b, 8, NAME) : '', data: b.slice(HEAD, HEAD + size) };
}
export function writeFile(m, kind, data) {
  const b = new Uint8Array(HEAD + data.length + SUM), put = (at, t) => [...t].forEach((c, i) => { b[at + i] = c.charCodeAt(0); });
  put(0, m.name); put(6, kind === 'kit' ? 'KT' : 'BK'); if (kind === 'kit') putText(b, 8, NAME, kitName(data)); else b.fill(255, 8, 8 + NAME);
  put(20, '1.14'); put(24, '0109'); put(28, '********'); b[39] = 3; b.set(data, HEAD); b.set(md5(b.subarray(0, HEAD + data.length)), HEAD + data.length); return b;
}
/** The other unit knows other instruments: a kit file goes only to its own. */
export function ownFile(b, m) { const f = readFile(b); if (f.m !== m) throw new Error(`This file is from a ${f.m.name}: open it in the ${f.m.name} editor. Kits go across through the Head Library.`); return f; }
const view = (data, size) => { const d = new Uint8Array(size); d.set(data); return d; };
export const kitOf = (data) => view(data, KIT), bytesOf = (d) => d.slice(0, d.length === SETUP ? SETUP_FILE : KIT_FILE);
export function kitIn(memory, k) { const d = new Uint8Array(KIT); d.set(memory.subarray(KITS_AT + COMMON * k, KITS_AT + COMMON * (k + 1))); d.set(memory.subarray(PADS_AT + PADS * PAD * k, PADS_AT + PADS * PAD * (k + 1)), COMMON); return d; }
/** A new copy of the memory with a kit in it. */
export function withKit(memory, k, d) { const x = memory.slice(); x.set(d.subarray(0, COMMON), KITS_AT + COMMON * k); x.set(d.subarray(COMMON, KIT_FILE), PADS_AT + PADS * PAD * k); return x; }
export const setupIn = (memory) => view(memory.subarray(0, SETUP_FILE), SETUP), withSetup = (memory, d) => { const x = memory.slice(); x.set(d.subarray(0, SETUP_FILE)); return x; };

// ---------------------------------------------------------------- a plain kit and a plain setup of the editor's own
export const NOTES = [36, 38, 40, 48, 50, 45, 47, 43, 58, 46, 26, 49, 55, 57, 52, 51, 59, 53, 27, 28];
const FIRST = [['KICK A'], ['SNARE A'], ['TOM A'], ['HIHAT A'], ['CRASH A'], ['RIDE A', 'RIDE'], ['PERC']], KIND = [0, 1, 1, 2, 2, 2, 2, 2, 2, 3, 3, 4, 4, 4, 4, 5, 5, 5, 6, 6]; // the unit's groups; the TD-11 has one of rides
export function makeKit(m, name = 'New kit') {
  const d = new Uint8Array(KIT), first = FIRST.map((l) => m.inst.groups.find(([n]) => l.includes(n))[1]);
  setKitName(d, name); setSubName(d, ''); d[0x1c] = 80; d[0x1d] = 60; d[0x1e] = 80; d[0x20] = 1; [2, 2, 2].forEach((v, i) => { d[0x21 + i] = v; }); d[0x24] = 50; d[0x25] = 60;
  [4, 0, 12, 1, 0, 18, 1, 0, 8, 0].forEach((v, i) => { d[0x27 + i] = v; }); setFxType(d, 1);
  [42, 22, 44, 37].forEach((v, i) => put(d, 0x5c + 2 * i, v, 2));
  upTo(PADS).forEach((p) => { const o = padAt(p); setInst(d, p, m, first[KIND[p]] + (p === 2 ? 1 : 0)); d[o] = 80; d[o + 1] = 30; d[o + 8] = 100; d[o + 13] = 5; d[o + 10] = [0, 0, 0, -5, -5, 0, 0, 5, 5, -6, -6, -8, -8, 8, 8, 6, 6, 6, 0, 0][p] & 255; put(d, o + 16, NOTES[p], 2); });
  return d;
}
export function makeSetup() {
  const d = new Uint8Array(SETUP); d[3] = 3; [[0x80, [5, 8, 1, 1, 2, 0, 80, 100]], [0xa8, [4, 1, 0, 5, 0, 0, 255, 34, 33, 0, 0, 120]], [0x11c, [1]], [0x320, [0, 9, 1, 1, 1, 1, 3, 1, 0, 15]], [0x338, [2, 0, 1, 0, 0, 1, 1, 1, 0, 0, 0, 200]]].forEach(([at, v]) => d.set(v, at));
  for (let i = 0; i < STORED; i++) d[0x36d + 36 * i] = 80;
  INPUTS.forEach((_, i) => { d.set([[3, 5, 7, 7, 7, 20, 16, 16, 17, 7][i], 7, 4, 0, 20, 8, 1, 20, 0, 20, 24, 9, 5], 0x140 + 0x30 * i); }); return d;
}
