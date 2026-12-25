// Roland HPD-20 (OS 1.04): its files on a USB memory, in Roland/HPD-20: single kits (Kit/KIT-001.HS0) and backups of the whole memory (Backup/BKUP-001.HS0). A file
// is a head of 60 bytes, the bytes of the memory and the MD5 sum of both; a backup made "With User Inst" has the user instruments (their sound) between them.
// Checked with the unit's own program (tools/roland/td/hpd20.mjs).
import { md5 } from './roland-usb-files.js';
import { get, put } from './roland-td15-files.js';
import * as D from './roland-hpd20-data.js';

export { get, put };
export const M = { id: 'roland-hpd20', name: 'HPD-20', kits: 200, family: 0x78 };
export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const EXT = 'HS0', HEAD = 60, SUM = 16, PADS = 17, COMMON = 0xe0, PAD = 0x44, KIT_FILE = COMMON + PADS * PAD, MEMORY = 0x45070, SETUP_FILE = 0x1a50;
const KITS_AT = 0x1a50, PADS_AT = 0xc950;
/** The kit of the editor has two bytes more: the pad and the effect its page shows; the setup three: the trigger input, the chain and the song. */
export const KIT = KIT_FILE + 2, SETUP = SETUP_FILE + 3;
export const PLACES = ['Main 1', 'Main 2', 'Main 3', 'Main 4', 'Main 5', 'Sub 1', 'Sub 2', 'Sub 3', 'Sub 4', 'Sub 5', 'Sub 6', 'Sub 7', 'Sub 8', 'D-BEAM', 'Ext Head', 'Ext Rim', 'HH Pedal'], DBEAM = 13;
/** The trigger inputs that are in use (the unit keeps a sixteenth, of the D-BEAM, all zero): [name, place]. */
export const INPUTS = [...PLACES.slice(0, 13).map((t, i) => [t, i]), ['Ext trigger', 14], ['HH Pedal', 15]], EXT_INPUT = 13, PEDAL_INPUT = 14, INPUTS_AT = 0x140, INPUT = 0x30;
export const padAt = (p) => COMMON + PAD * p;
export const FX_TYPE = 0xb4, FX_COUNT = 20, EFFECTS = 3, RTM = 0xc0;
export const CHAINS = 15, CHAIN_AT = 0x460, CHAIN = 0x80, CHAIN_NAME = 10, STEPS = 50, CHAIN_END = 200, SONGS = 100;
const three = (n) => String(n + 1).padStart(3, '0');
export const kitFile = (n) => `Kit/KIT-${three(n)}.HS0`, backupFile = (n) => `Backup/BKUP-${three(n)}.HS0`;

// ---------------------------------------------------------------- values
export const textAt = (d, at, n) => String.fromCharCode(...d.subarray(at, at + n)).replace(/[^\x20-\x7e]/g, ' ').trimEnd();
export const putText = (d, at, n, t) => { for (let i = 0; i < n; i++) { const c = i < t.length ? t.charCodeAt(i) : 32; d[at + i] = c >= 32 && c < 127 ? c : 32; } return d; };
export const NAME = 12, SUB = 16;
export const kitName = (d) => textAt(d, 0x80, NAME), setKitName = (d, t) => putText(d, 0x80, NAME, t);
export const subName = (d) => textAt(d, 0x8c, SUB), setSubName = (d, t) => putText(d, 0x8c, SUB, t);
export const chainAt = (c) => CHAIN_AT + CHAIN * c;
export const fxRow = (type, i) => D.EFFECTS[type]?.[3][i] ?? null, fxAt = (e) => 2 * FX_COUNT * e;
/** Another effect: its values start as the unit's own first ones, the knob's value too. */
export function setFxType(d, e, type) {
  d[FX_TYPE + e] = type; for (let i = 0; i < FX_COUNT; i++) put(d, fxAt(e) + 2 * i, fxRow(type, i)?.[3] ?? 0, 2);
  put(d, RTM + 2 * e, fxRow(type, D.EFFECTS[type][2])?.[3] ?? 0, 2); return d;
}
export const INST = { names: D.INSTRUMENTS.names.split('|'), ids: D.INSTRUMENTS.ids, groups: D.INSTRUMENTS.groups }, OFF = INST.ids.length - 1, USERS = 500, USER = OFF + 1;
/** The instrument of a layer (0 = A, 1 = B): its place in the list, 849 = off, from 850 the user instruments. The unit stores the place, its number (none for a user instrument), which kind it is, and the number of the user instrument. */
export const instOf = (d, p, layer = 0) => get(d, padAt(p) + 4 + 2 * layer, 2);
export function setInst(d, p, layer, k) {
  const o = padAt(p), user = k >= USER; put(d, o + 4 + 2 * layer, k, 2); put(d, o + 8 + 2 * layer, user ? 0 : INST.ids[k], 2); d[o + 0x32 + layer] = user ? 2 : 1; put(d, o + 0x34 + 2 * layer, user ? k - USER : 0, 2); return d;
}

// ---------------------------------------------------------------- user instruments: 64 MB in 512 blocks; a table of who owns each block and 500 entries
export const BLOCK = 0x20000, BLOCKS = 512, WAVE_NAME = 14, RATE = 44100;
const TABLE = 0x7160, ENTRIES = 2 * BLOCKS, ENTRY = 56, HALF = BLOCKS / 2, FREE = 0xffff, NONE = 0xffffffff, CHIPS = [0x1c000000, 0x1e000000], CHIP = HALF * BLOCK;
const u32 = (b, at) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0, put32 = (b, at, v) => { b[at] = v >>> 24; b[at + 1] = (v >>> 16) & 255; b[at + 2] = (v >>> 8) & 255; b[at + 3] = v & 255; };
const emptyEntry = (n) => { const e = new Uint8Array(ENTRY); e.fill(255, 0, 16); return putText(e, 0x18, 16, `User wave (${String(n).padStart(3, '0')})`); };
/** The user instruments of a backup: { table, blocks: Map(number -> its 128 KB) }. Changes make a new one. */
export function emptyWaves() { const table = new Uint8Array(TABLE).fill(255, 0, ENTRIES); for (const n of upTo(USERS)) table.set(emptyEntry(n), ENTRIES + ENTRY * n); return { table, blocks: new Map() }; }
const owner = (w, b) => get(w.table, 2 * b, 2), place = (a) => (a >= CHIPS[1] ? CHIP + (a - CHIPS[1]) * 2 : (a - CHIPS[0]) * 2), address = (byte) => (byte >= CHIP ? CHIPS[1] + (byte - CHIP) / 2 : CHIPS[0] + byte / 2); // two chips of 32 MB, counted in words
/** { n, name, stereo, loop, frames }; null when the number is free. */
export function waveOf(w, n) {
  const o = ENTRIES + ENTRY * n, t = w?.table; if (!t || u32(t, o) === NONE) return null;
  return { n, name: textAt(t, o + 0x18, 16), stereo: t[o + 0x14] === 1, loop: t[o + 0x15] === 1, frames: u32(t, o + 4) - u32(t, o) + 1 };
}
export const wavesIn = (w) => (w ? upTo(USERS).map((n) => waveOf(w, n)).filter(Boolean) : []);
export const freeBlocks = (w) => BLOCKS - w.blocks.size;
/** The sound: one Int16Array for each channel. */
export function soundOf(w, n) {
  const x = waveOf(w, n), o = ENTRIES + ENTRY * n; if (!x) throw new Error(`User instrument ${three(n)} is empty.`);
  return (x.stereo ? [0, 8] : [0]).map((side) => {
    const from = place(u32(w.table, o + side)), out = new Int16Array(x.frames);
    for (let i = 0; i < x.frames; i++) { const at = from + 2 * i, b = w.blocks.get(at >> 17); if (!b) throw new Error('A part of this sound is missing in the backup.'); const k = at & (BLOCK - 1); out[i] = b[k] | (b[k + 1] << 8); }
    return out;
  });
}
const setName = (b, at, name) => { putText(b, at, WAVE_NAME, name); b.fill(0, at + WAVE_NAME, at + 16); }; // as the unit's import does
const copyOf = (w) => ({ table: w.table.slice(), blocks: new Map(w.blocks) });
/** A run of free blocks as the unit's own import takes it: in one chip, each channel its own. */
function run(w, count) { for (const chip of [0, HALF]) { let n = 0; for (let b = chip; b < chip + HALF; b++) { n = owner(w, b) === FREE ? n + 1 : 0; if (n === count) return b - count + 1; } } return -1; }
export const blocksFor = (frames) => Math.ceil((2 * frames + 8) / BLOCK);
/** A new user instrument from Int16Arrays (44.1 kHz): the unit keeps two empty words before and after each channel. */
export function addWave(w, n, { name, channels, loop = false }) {
  if (waveOf(w, n)) throw new Error(`User instrument ${three(n)} is in use.`);
  const x = copyOf(w), frames = channels[0].length, count = blocksFor(frames), o = ENTRIES + ENTRY * n; if (!frames) throw new Error('This file has no sound in it.');
  const e = emptyEntry(n);
  channels.slice(0, 2).forEach((s, side) => {
    const first = run(x, count); if (first < 0) throw new Error('No room: the user instruments of the HPD-20 have 64 MB.');
    const bytes = new Uint8Array(count * BLOCK).fill(255); bytes.fill(0, 0, 4); for (let i = 0; i < frames; i++) { bytes[4 + 2 * i] = s[i] & 255; bytes[5 + 2 * i] = (s[i] >> 8) & 255; } bytes.fill(0, 4 + 2 * frames, 8 + 2 * frames);
    for (const i of upTo(count)) { put(x.table, 2 * (first + i), n, 2); x.blocks.set(first + i, bytes.subarray(i * BLOCK, (i + 1) * BLOCK)); }
    const start = address(first * BLOCK + 4); put32(e, 8 * side, start); put32(e, 8 * side + 4, start + frames - 1);
  });
  e[0x14] = channels.length > 1 ? 1 : 0; e[0x15] = loop ? 1 : 0; setName(e, 0x18, name); x.table.set(e, o); return x;
}
export function removeWave(w, n) { const x = copyOf(w); for (const b of upTo(BLOCKS)) if (owner(x, b) === n) { put(x.table, 2 * b, FREE, 2); x.blocks.delete(b); } x.table.set(emptyEntry(n), ENTRIES + ENTRY * n); return x; }
export function changeWave(w, n, { name, loop }) { const x = copyOf(w), o = ENTRIES + ENTRY * n; setName(x.table, o + 0x18, name); x.table[o + 0x15] = loop ? 1 : 0; return x; }

// ---------------------------------------------------------------- files
const ascii = (b, at, n) => String.fromCharCode(...b.subarray(at, at + n)).replace(/\0.*$/s, '');
/** { kind: 'kit' | 'backup', name, data } of a file; data: the bytes of a kit, or { memory, waves, name } of a backup. Throws when it is none, or damaged. */
export function readFile(b) {
  const kind = { KT: 'kit', BK: 'backup' }[ascii(b, 8, 2)]; if (ascii(b, 0, 8) !== M.name || !kind) throw new Error('This is not a kit or backup file of an HPD-20.');
  const count = kind === 'backup' && b.length > HEAD ? u32(b, 0x30) : 0, size = kind === 'kit' ? KIT_FILE : MEMORY, end = HEAD + size + (count ? TABLE + count * (BLOCK + 4) : 0);
  if (count > BLOCKS || b.length !== end + SUM) throw new Error('The file does not have the length the unit writes: it is damaged.');
  const sum = md5(b.subarray(0, end)); if (sum.some((x, i) => x !== b[end + i])) throw new Error('The checksum of the file is wrong: it is damaged, and the unit refuses it too.');
  const data = b.slice(HEAD, HEAD + size), name = ascii(b, 10, NAME).trimEnd(); if (kind === 'kit') return { m: M, kind, name: kitName(data), data };
  const at = HEAD + size + TABLE, waves = count ? { table: b.slice(HEAD + size, at), blocks: new Map(upTo(count).map((i) => { const o = at + i * (BLOCK + 4); return [u32(b, o), b.subarray(o + 4, o + 4 + BLOCK)]; })) } : null;
  return { m: M, kind, name, data: { memory: data, waves, name } };
}
export function writeFile(m, kind, data) {
  const backup = kind === 'backup', bytes = backup ? data.memory : data, blocks = backup && data.waves ? [...data.waves.blocks].sort(([a], [b]) => a - b) : [];
  const end = HEAD + bytes.length + (blocks.length ? TABLE + blocks.length * (BLOCK + 4) : 0), b = new Uint8Array(end + SUM), write = (at, t) => [...t].forEach((c, i) => { b[at + i] = c.charCodeAt(0); });
  write(0, M.name); write(8, backup ? 'BK' : 'KT'); if (!backup) putText(b, 10, NAME, kitName(data)); else if (data.name) putText(b, 10, NAME, data.name);
  write(22, '1.04'); write(26, '0070'); write(30, '********'); b[0x2b] = 1; if (backup) put32(b, 0x2c, MEMORY + HEAD + SUM); put32(b, 0x30, blocks.length); b.set(bytes, HEAD);
  if (blocks.length) { let at = HEAD + bytes.length; b.set(data.waves.table, at); at += TABLE; for (const [n, x] of blocks) { put32(b, at, n); b.set(x, at + 4); at += BLOCK + 4; } }
  b.set(md5(b.subarray(0, end)), end); return b;
}
export const ownFile = (b) => readFile(b);
const view = (data, size) => { const d = new Uint8Array(size); d.set(data); return d; };
export const kitOf = (data) => view(data, KIT), bytesOf = (d) => d.slice(0, d.length === SETUP ? SETUP_FILE : KIT_FILE);
export function kitIn({ memory }, k) { const d = new Uint8Array(KIT); d.set(memory.subarray(KITS_AT + COMMON * k, KITS_AT + COMMON * (k + 1))); d.set(memory.subarray(PADS_AT + PADS * PAD * k, PADS_AT + PADS * PAD * (k + 1)), COMMON); return d; }
/** A new copy of the backup with a kit in it. */
export function withKit(x, k, d) { const memory = x.memory.slice(); memory.set(d.subarray(0, COMMON), KITS_AT + COMMON * k); memory.set(d.subarray(COMMON, KIT_FILE), PADS_AT + PADS * PAD * k); return { ...x, memory }; }
export const setupIn = ({ memory }) => view(memory.subarray(0, SETUP_FILE), SETUP), withSetup = (x, d) => { const memory = x.memory.slice(); memory.set(d.subarray(0, SETUP_FILE)); return { ...x, memory }; };

// ---------------------------------------------------------------- a plain kit and a plain setup of the editor's own
export const NOTES = [60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 38, 40, 44];
const FIRST = ['LATIN 1', 'LATIN 1', 'LATIN 1', 'LATIN 1', 'LATIN 1', 'LATIN 2', 'LATIN 2', 'LATIN 2', 'LATIN 2', 'AFRICAN 1', 'AFRICAN 1', 'AFRICAN 1', 'AFRICAN 1', 'SOUND FX', 'SNARE 1', 'SNARE 1', 'HI-HAT 1'];
export const firstOf = (group) => INST.groups.find(([n]) => n === group)[1];
export function makeKit(name = 'New kit') {
  const d = new Uint8Array(KIT); setKitName(d, name); setSubName(d, '');
  [42, 22, 44, 37].forEach((v, i) => put(d, 0x78 + 2 * i, v, 2)); [80, 80, 80].forEach((v, i) => { d[0x9c + i] = v; }); [2, 2, 2, 2, 50, 50].forEach((v, i) => { d[0xa0 + i] = v; });
  [1, 7, 0, 16, 1, 0, 20, 1, 0, 6, 0].forEach((v, i) => { d[0xa9 + i] = v; }); d[0xb7] = 3; upTo(EFFECTS).forEach((e) => setFxType(d, e, 0));
  upTo(PADS).forEach((p) => {
    const o = padAt(p); d[o] = d[o + 1] = 80; d[o + 2] = d[o + 3] = 20; setInst(d, p, 0, firstOf(FIRST[p]) + (FIRST.slice(0, p).filter((x) => x === FIRST[p]).length)); setInst(d, p, 1, OFF); d[o + 0x16] = 1; put(d, o + 0x20, NOTES[p], 2); d[o + 0x22] = 1; d[o + 0x24] = 1; d[o + 0x28] = d[o + 0x29] = 1; d[o + 0x2c] = 100; put(d, o + 0x2e, 128, 2); d[o + 0x31] = 1;
  });
  return d;
}
export function makeSetup() {
  const d = new Uint8Array(SETUP); d[3] = 1; [[0x80, [5, 8, 1, 2, 0, 80, 1]], [0xa8, [4, 1, 0, 5, 0, 0, 255, 34, 33, 0, 0, 120]], [0x440, [9, 1, 1, 1, 3, 1, 0, 0, 13, 14, 15, 0, 74, 1, 1, 1, 1, 1]], [0xbe0, [1, 2, 0, 0, 0, 100, 1, 200]]].forEach(([at, v]) => d.set(v, at));
  for (const [i, [, k]] of INPUTS.entries()) { const o = INPUTS_AT + INPUT * k; d[o + 12] = 0; d[o + 13] = 4; if (i < EXT_INPUT) d.set([0, 3, 2], o); if (i === EXT_INPUT) d.set([6, 8, 1, 0, 8, 4, 1, 0, 0, 20, 20], o); }
  for (const c of upTo(CHAINS)) { const o = chainAt(c); putText(d, o, CHAIN_NAME, ''); for (const s of upTo(STEPS)) put(d, o + CHAIN_NAME + 2 * s, CHAIN_END, 2); }
  for (const i of upTo(SONGS)) d[0xc1d + 36 * i] = 80; return d;
}
