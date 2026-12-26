// Roland TD-30 (OS 1.13): its files on a USB memory, in Roland/TD-30: single kits (Kit/TD30_Kit0001.TD0), backups of the whole memory (Backup/TD30_Backup001.TD0) and
// user patterns (Pattern/TD30_Pattern0001.TD0). A file is a head of 48 bytes, the bytes of the memory and the MD5 sum of both; checked with the unit's own program (tools/roland/td/td30.mjs).
//
// A backup: 80000h bytes with the setup, the kit chains, 4 trigger banks, 100 kits, 8 percussion sets and the settings of 100 user patterns; 40000h bytes with the
// notes of the patterns (roland-td-pattern.js); 20000h bytes with what was selected. Numbers are big-endian.
import { tdPattern } from './roland-td-pattern.js';
import * as D from './roland-td30-data.js';
import * as X from './roland-td3x-files.js';

export * from './roland-td3x-files.js';
export const M = { id: 'roland-td30', name: 'TD-30', kits: 100, family: 0x61 };
const { upTo, get, put, setName, nameOf } = X, { NAME, PARTS, KIT, PERC, TRIG, SETUP, MEMORY, NOTES_AT, NOTES_SIZE, SIDES, STEPS, MAP, sideAt, inputAt, noteAt, setSystemName } = X;
export const PADS = ['KICK', 'SNARE', 'TOM 1', 'TOM 2', 'TOM 3', 'TOM 4', 'HI-HAT', 'CRASH 1', 'CRASH 2', 'RIDE', 'EDGE', 'AUX 1', 'AUX 2', 'AUX 3', 'AUX 4'];
export const SOUNDS = PADS.flatMap((p) => [`${p} head`, `${p} rim`]);
export const NOTES = [36, 35, 38, 40, 48, 50, 45, 47, 43, 58, 41, 39, 46, 26, 49, 55, 57, 52, 51, 53, 25, 59, 27, 28, 29, 30, 31, 32, 33, 34];
const four = (n) => String(n + 1).padStart(4, '0');
export const kitFile = (n) => `Kit/TD30_Kit${four(n)}.TD0`, backupFile = (n) => `Backup/TD30_Backup${String(n + 1).padStart(3, '0')}.TD0`, patternFile = (n) => `Pattern/TD30_Pattern${four(n)}.TD0`;
export const NUMBER = { kit: /^TD30_Kit(\d{4})\.TD0$/i, backup: /^TD30_Backup(\d{3})\.TD0$/i, pattern: /^TD30_Pattern(\d{4})\.TD0$/i };
/** The unit's own names of its pages. */
export const LOAD = ['On the TD-30, load a kit file on the page USB LOAD (1 KIT), a backup on USB LOAD, a pattern file on PATTERN LOAD.', 'A kit file replaces one kit, a pattern file one user pattern. A backup replaces everything in the unit.'], SAVE = 'USB SAVE';
export const noText = (kind, n) => (kind === 'backup' ? String(n + 1).padStart(3, '0') : four(n));
/** The parts of a backup beside kits and setup: [list, one of them, its page]. */
export const OTHERS = { perc: ['Percussion sets', 'Percussion set', 'Percussion'], trig: ['Trigger banks', 'Trigger bank', 'Triggers'], chain: ['Kit chains', 'Kit chain', 'Kit chains'], pattern: ['User patterns', 'User pattern', 'Pattern'] };

// ---------------------------------------------------------------- patterns: the settings (7Ch bytes) and the notes
export const P = tdPattern({ put16: (d, o, v) => put(d, o, v, 2), u16: (d, o) => get(d, o, 2), PARTS: ['MELODY', 'BASS', 'BACK 1', 'BACK 2', 'PERC', 'DRUM'], HEADER_SIZE: PARTS.pattern.size, SOUNDS, NOTES, nameOf, upTo },
  { SIZE: NOTES_SIZE, BASE: 0xd6b8000, BLOCKS: 957, LINKS: 0x3bd00, FILES: 0x3e9dc, OPEN: 0x3f3dc, OPENS: 158, big: true });
/** The user patterns for roland-td-ptns.js; the settings hold the number. */
export const PTN = {
  count: 100, code: (i) => `U${i + 101}`, name: (i) => `User Ptn ${i + 101}`, number: (head, i) => { put(head, 0x2c, i + 101, 2); return head; }, fit: (head, file) => P.fit(head, file),
  one: 'pattern', many: 'patterns', own: 'user pattern', accept: '.td0', file: 'TD30_Pattern0001.TD0',
};
export const PART_AT = (n) => 0x40 + 12 * n;
const notesIn = (memory) => memory.subarray(NOTES_AT, NOTES_AT + NOTES_SIZE);
/** { head, file } of user pattern i (0-99): its settings and its events. */
export const patternIn = (memory, i) => ({ head: partIn(memory, 'pattern', i), file: P.readFile(notesIn(memory), i + 1) });
const T = X.tdFiles(D, M, P);
export const { INSTS, GROUP_OF, GROUPS, OFF, isOff, instOf, kindOf, pageOf, inchesOf, setInst, setFxSend, setFxType, trigTypeOf, setTrigType, readFile, ownFile, writeFile, kitOf, bytesOf, partIn, withPart, kitIn, withKit, setupIn, withSetup, programOf } = T;
/** A new copy of the memory with other patterns: [[i, { head, file }]]. */
export function withPatterns(memory, list) {
  let x = memory.slice(); const files = {};
  for (const [i, { head, file }] of list) { const h = Uint8Array.from(head); put(h, 0x2c, i + 101, 2); x = withPart(x, 'pattern', i, h); const was = P.readFile(notesIn(memory), i + 1); if (was.length !== file.length || was.some((v, k) => v !== file[k])) files[i] = file; }
  if (Object.keys(files).length) x.set(P.writeFiles(notesIn(memory), files), NOTES_AT);
  return x;
}

export const patternBytes = ({ head, file }) => { const b = new Uint8Array(head.length + file.length); b.set(head); b.set(file, head.length); return b; };
export const patternOf = (data) => ({ head: data.slice(0, PARTS.pattern.size), file: data.slice(PARTS.pattern.size) });

// ---------------------------------------------------------------- plain objects of the editor's own
const FIRST = ['KICK A', 'SNARE A', 'TOM A', 'TOM A', 'TOM A', 'TOM A', 'HI-HAT', 'CRASH A', 'CRASH A', 'RIDE A', 'RIDE A', 'PERCUSSION', 'PERCUSSION', 'PERCUSSION', 'PERCUSSION'];
const PANS = [0, 0, -5, -2, 3, 6, -6, -8, 8, 6, 6, 0, 0, 0, 0];
export function makeKit(name = 'New kit') {
  const d = new Uint8Array(KIT), set = (at, ...v) => d.set(v, at);
  setName(d, name); put(d, 12, 120, 2); set(16, 0, 0); set(19, 23, 37, 1); set(32, 44, 42, 22, 1, 1, 1); set(40, 80, 80, 100);
  set(48, 1, 4, 3, 80); set(56, 1, 3, 2, 2, 4, 40, 40, 0); set(64, 0, 10, 80, 60, 5, 20, 0, 50); d[76] = 100; setFxType(d, 16);
  set(121, 0, 2, 10, 10, 0, 256 - 12, 0); set(129, 0, 8, 1, 0, 0, 11, 1, 0, 20, 1, 0, 7, 1, 0); set(180, 1, 1, 0, 0, 0);
  for (const s of upTo(SIDES)) {
    const o = sideAt(s), p = s >> 1, list = GROUPS.find((g) => g.name === FIRST[p]).list;
    setInst(d, s, list[Math.min(p > 1 && p < 6 ? 4 * (p - 2) : p > 10 ? 2 * (p - 11) : p === 8 ? 2 : 0, list.length - 1)]);
    set(o + 32, 100, PANS[p] & 255, 96); set(o + 40, 50, 60, 30); setFxSend(d, s, { level: 0, dryOff: 0 }); set(o + 48, NOTES[s], 0, 16, 1); d[o + 61] = 1;
    set(o + 69, 0, 1, [0, 3, 6, 6, 6, 6, 9, 9, 9, 9, 9, 11, 11, 11, 11][p], 0, 2, 4, 25, 0, 50, 0, 40, 12, 18); set(o + 85, 7, 0, 16, 0, 1, 5, 0);
  }
  return d;
}
export function makePerc(name = 'New set') {
  const d = new Uint8Array(PERC), first = GROUPS.find((g) => g.name === 'PERCUSSION').list; setName(d, name);
  for (const n of upTo(128)) { const o = noteAt(n), k = n - 36; put(d, o, k >= 0 && k < first.length && n < 84 ? first[k] : OFF, 2); d.set([90, 0, 0, 0, 10], o + 4); }
  return d;
}
export function makeTrig(name = 'New bank') {
  const d = new Uint8Array(TRIG); setName(d, name); d[13] = 90;
  const type = (t) => D.TRIG_TYPES.findIndex(([n]) => n === t);
  ['KD140', 'PD128', 'PD108', 'PD108', 'PD128', 'PD128', 'VH13', 'CY14C', 'CY14C', 'CY15R', 'PAD1', 'PAD1', 'PAD1', 'PAD1', 'PAD1'].forEach((t, p) => { setTrigType(d, p, type(t)); d.fill(20, inputAt(p) + 24, inputAt(p) + 39); });
  return d;
}
export const END = 100;
export const makeChain = (name = 'New chain') => { const d = new Uint8Array(PARTS.chain.size); setName(d, name); d.fill(END, NAME, NAME + STEPS); return d; };
export function makePattern(name = 'New pattern') {
  const d = new Uint8Array(PARTS.pattern.size); setName(d, name); put(d, 12, 1, 2); put(d, 14, 120, 2); d.set([4, 2, 0, 0, 0, 0], 16); put(d, 24, 50, 2); d.set([2, 1, 30, 20, 1, 1], 26); put(d, 0x2c, 101, 2);
  for (const n of upTo(5)) d.set([[0, 33, 0, 48, 0][n], 0, 0, 2, 15, 100, n === 4 ? 0 : 30, 30], PART_AT(n)); return d;
}
export function makeSetup() {
  const d = new Uint8Array(SETUP), set = (at, ...v) => d.set(v, at);
  put(d, 8, 120, 2); put(d, 10, 247, 2); set(13, 7); set(16, 10); set(0x314, 1, 1, 1, 1, 1, 1, 0, 1, 2, 3, 10, 9); set(0x320, 1, 1, 16, 17, 18, 4); set(0x327, 90, 0, 1, 0, 16, 0, 15, 0); set(0x333, 0);
  for (const i of upTo(128)) d[MAP.kits + i] = i; for (const i of upTo(16)) d[MAP.sets + i] = i;
  d.fill(3, 0x3d0, 0x3d0 + SIDES); set(0x470, 0, 1, 2, 100, 0, 0, 1, 4, 2, 2, 0); set(0x484, 0, 30); set(0x489, 1, 100, 1); set(0x490, 0, 1, 0); set(0x494, 0, 0, 0, 1, 2);
  set(0x49d, 3, 5, 0, 9, 0, 246, 1); set(0x4ad, 0, 8, 1, 0, 0, 11, 1, 0, 20, 1, 0, 7, 1, 0); setSystemName(d, 'TD30Backup'); put(d, 0x4e4, 240, 2); return d;
}
/** A whole memory: makeMemory({ kit: (k) => ..., ... }), the rest is plain. */
export function makeMemory({ kit = () => makeKit(), perc = (i) => makePerc(`Set ${i + 1}`), trig = (i) => makeTrig(`Bank ${i + 1}`), chain = (i) => makeChain(`CHAIN-${String(i + 1).padStart(2, '0')}`), pattern = (i) => makePattern(`User Ptn ${i + 101}`), setup = makeSetup() } = {}) {
  const x = new Uint8Array(MEMORY); x.set(setup); x.set(P.emptyMemory(), NOTES_AT);
  for (const [key, make] of Object.entries({ kit, perc, trig, chain, pattern })) { const { at, size, count } = PARTS[key]; for (const i of upTo(count)) { const d = make(i); if (key === 'pattern') put(d, 0x2c, i + 101, 2); x.set(d.subarray(0, size), at + size * i); } }
  return x;
}
