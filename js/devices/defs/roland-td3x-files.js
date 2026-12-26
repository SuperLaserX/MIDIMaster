// The files of the V-Drums modules built on the TD-30's program (TD-30, TD-25): the memory as it stands in a backup, instruments, effects and pad types as the units set them,
// reading and writing of kit and backup files. The units' own parts are in roland-td30-files.js and roland-td25-files.js.
//
// A file is a head of 48 bytes, the bytes of the memory and the MD5 sum of both. A backup: 80000h bytes with the setup, the kit chains, 4 trigger banks, 100 kits,
// 8 percussion sets and the settings of 100 user patterns; 40000h bytes with the notes of the patterns; 20000h bytes with what was selected. Numbers are big-endian.
import { md5 } from './roland-usb-files.js';

export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const HEAD = 48, SUM = 16, MEMORY = 0xe0000, NOTES_AT = 0x80000, NOTES_SIZE = 0x40000;
/** What a backup holds beside the setup: where the first one is, its size, how many. */
export const PARTS = { kit: { at: 0x1814, size: 0xf6c, count: 100 }, trig: { at: 0x564, size: 0x4ac, count: 4 }, perc: { at: 0x61e44, size: 0x82c, count: 8 }, chain: { at: 0x14, size: 0x30, count: 16 }, pattern: { at: 0x65fa4, size: 0x7c, count: 100 } };
export const KIT_FILE = PARTS.kit.size, SETUP_FILE = PARTS.trig.at;
/** The kit of the editor has one byte more, the pad its page shows; the trigger bank the input. */
export const KIT = KIT_FILE + 1, TRIG = PARTS.trig.size + 1, PERC = PARTS.perc.size, SETUP = SETUP_FILE;
export const SIDES = 30, PAD = 124, sideAt = (s) => 0xe4 + PAD * s, INPUT = 0x4c, inputAt = (p) => 0x38 + INPUT * p, noteAt = (n) => 0x2c + 16 * n, STEPS = 32;
export const FX_TYPE = 77, FX = 80, FX_COUNT = 20, EXT = 'TD0';
// ---------------------------------------------------------------- values
export const get = (d, at, size = 1, signed = false) => { const v = size === 2 ? (d[at] << 8) | d[at + 1] : d[at]; return signed ? (v << (32 - 8 * size)) >> (32 - 8 * size) : v; };
export const put = (d, at, v, size = 1) => { if (size === 2) d[at++] = (v >> 8) & 255; d[at] = v & 255; };
const text = (d, at, n) => String.fromCharCode(...d.subarray(at, at + n)).replace(/[^\x20-\x7e]/g, ' ').trimEnd();
const putText = (d, at, n, t) => { for (let i = 0; i < n; i++) { const c = i < t.length ? t.charCodeAt(i) : 32; d[at + i] = c >= 32 && c < 127 ? c : 32; } return d; };
export const NAME = 12, SYSTEM_NAME = 0x4cc;
/** Every object starts with its name; the unit centres some with spaces. */
export const nameOf = (d) => text(d, 0, NAME).trim(), setName = (d, t) => putText(d, 0, NAME, t), systemName = (d) => text(d, SYSTEM_NAME, NAME).trim(), setSystemName = (d, t) => putText(d, SYSTEM_NAME, NAME, t);
export const kitName = nameOf, setKitName = setName;

export const MAP = { kits: 0x340, sets: 0x3c0 };

/** What works with a unit's own lists: D = its data module, M = { id, name, kits, family }, PATTERNS = its user patterns (roland-td-pattern.js), when it has files of them. */
export function tdFiles(D, M, PATTERNS = null) {
  // ---------------------------------------------------------------- instruments
  const I = D.INSTRUMENTS, spread = (runs) => runs.flatMap(([v, n]) => new Array(n).fill(v)), pairs = (t) => new Map(t.split(' ').map((x) => { const [k, v] = x.split(':'); return [Number(k), v.split('.').map(Number)]; }));
  const RAW = I.names.split('|'), KINDS = spread(I.kinds), SHELLS = pairs(I.shells), INCHES = pairs(I.sizes);
  const INSTS = RAW.map((n) => n.replace(/\s+/g, ' ').trim()), GROUP_OF = spread(I.groups), GROUPS = I.groupNames.map((name, g) => ({ name, list: GROUP_OF.flatMap((x, i) => (x === g ? [i] : [])) }));
  const OFF = GROUPS.at(-1).list[0], isOff = (k) => GROUP_OF[k] === GROUPS.length - 1;
  /** The cymbal effects have the page and the first values of a cymbal: their group's number, else 0. */
  const EFFECT = I.groupNames.indexOf('CYMBAL EFFECTS'), isEffect = (k) => (GROUP_OF[k] === EFFECT ? EFFECT : 0);
  /** Which V-Edit page an instrument has: a key of VEDIT in the data. */
  const PAGE = { 1: 'kick', 2: 'snare', 19: 'snare', 3: 'tom', 4: 'hihat', 5: 'cymbal', 6: 'cymbal', 16: 'tdw', 17: 'tdw', 18: 'tdw' };
  const instOf = (d, s) => get(d, sideAt(s) + 12, 2), kindOf = (d, s) => get(d, sideAt(s) + 14, 2), pageOf = (d, s) => PAGE[kindOf(d, s)] ?? (isEffect(instOf(d, s)) ? 'cymbal' : 'elec'), inchesOf = (k) => INCHES.get(k)?.[0] ?? 0;
  const METAL = 2; // a snare whose shell has no material of its own takes the first metal one, or keeps a metal one
  /** An instrument as the unit sets it: name, place, kind and group; V-Edit starts afresh when the kind is another one, with the values the unit sets. */
  const RELATED = { 2: 19, 7: 16, 8: 17, 9: 18, 16: 7, 17: 8, 18: 9, 19: 2 };
  function setInst(d, s, k) {
    const o = sideAt(s), kind = KINDS[k], old = kindOf(d, s), was = `${old}.${isEffect(instOf(d, s))}`, now = `${kind}.${isEffect(k)}`, shell = SHELLS.get(k);
    putText(d, o, NAME, RAW[k]); put(d, o + 12, k, 2); put(d, o + 14, kind, 2); put(d, o + 16, k, 2); put(d, o + 18, GROUP_OF[k], 2);
    ((x) => x[now] ?? x[kind])(now === was || RELATED[kind] === old ? I.again : I.first).split(',').forEach((v, i) => { if (v !== '-') d[o + 108 + i] = Number(v); });
    if (shell) shell.forEach((v, i) => { d[o + 113 + i] = v >= 0 ? v : Math.max(METAL, d[o + 113 + i]); });
    return d;
  }
  /** The effect send of a side and its dry switch; the byte behind them is the dry level in use. */
  function setFxSend(d, s, { level = d[sideAt(s) + 43], dryOff = d[sideAt(s) + 44] } = {}) { const o = sideAt(s); d[o + 43] = level; d[o + 44] = dryOff; d[o + 45] = dryOff ? 127 : level; return d; }
  /** Another effect: its values start as the unit's own first ones. */
  function setFxType(d, type) { d[FX_TYPE] = type; const rows = D.EFFECTS[type][2]; for (let i = 0; i < FX_COUNT; i++) put(d, FX + 2 * i, rows[i]?.[3] ?? 0, 2); return d; }
  /** The trigger type of an input, a place in TRIG_TYPES (-1: none of them), with the values the unit sets for it. */
  const trigTypeOf = (d, p) => D.TRIG_TYPES.findIndex(([, , v]) => v === d[inputAt(p) + 1]);
  function setTrigType(d, p, t) { const o = inputAt(p), [, a, b, values] = D.TRIG_TYPES[t]; d[o] = a; d[o + 1] = b; d.set(values, o + 4); d.fill(0, o + 13, o + 20); d[o + 44] = d[o + 45] = 1; d.fill(0, o + 46, o + 52); return d; }

  // ---------------------------------------------------------------- files
  const ascii = (b, at, n) => String.fromCharCode(...b.subarray(at, at + n));
  const CODE = { kit: 'KT', backup: 'BK', ...(PATTERNS ? { pattern: 'PT' } : {}) }, WHAT = `This is not a kit${PATTERNS ? ', backup or pattern' : ' or backup'} file of a ${M.name}.`;
  /** { m, kind: 'kit' | 'backup' | 'pattern', name, data } of a file; throws when it is none, or damaged. */
  function readFile(b) {
    const kind = Object.keys(CODE).find((k) => CODE[k] === ascii(b, 6, 2)), size = b.length - HEAD - SUM;
    if (ascii(b, 0, 6) !== `${M.name} ` || !kind) throw new Error(WHAT);
    if (kind === 'pattern' ? size < PARTS.pattern.size || (size - PARTS.pattern.size) % PATTERNS.EVENT : size !== { kit: KIT_FILE, backup: MEMORY }[kind]) throw new Error('The file does not have the length the unit writes: it is damaged.');
    const sum = md5(b.subarray(0, HEAD + size)); if (sum.some((x, i) => x !== b[HEAD + size + i])) throw new Error('The checksum of the file is wrong: it is damaged, and the unit refuses it too.');
    return { m: M, kind, name: text(b, 8, NAME).trim(), data: b.slice(HEAD, HEAD + size) };
  }
  const ownFile = (b) => readFile(b);
  function writeFile(_m, kind, data, name = kind === 'backup' ? systemName(data) || `${M.name.replace('-', '')}Backup` : null) {
    const b = new Uint8Array(HEAD + data.length + SUM), set = (at, t) => [...t].forEach((c, i) => { b[at + i] = c.charCodeAt(0); });
    set(0, `${M.name} ${CODE[kind]}`); if (name === null) b.set(data.subarray(0, NAME), 8); else putText(b, 8, NAME, name);
    b.fill(255, 20, 36); b[39] = 4; b.set(data, HEAD); b.set(md5(b.subarray(0, HEAD + data.length)), HEAD + data.length); return b;
  }
  // ---------------------------------------------------------------- objects in a backup
  const view = (data, size) => { const d = new Uint8Array(size); d.set(data.subarray(0, size)); return d; };
  const VIEW = { kit: KIT, trig: TRIG };
  const kitOf = (data) => view(data, KIT);
  /** The bytes of an object without the editor's own byte at its end. */
  const bytesOf = (d) => d.slice(0, { [KIT]: KIT_FILE, [TRIG]: PARTS.trig.size }[d.length] ?? d.length);
  const partIn = (memory, key, i) => { const { at, size } = PARTS[key]; return view(memory.subarray(at + size * i, at + size * (i + 1)), VIEW[key] ?? size); };
  function withPart(memory, key, i, d) { const { at, size } = PARTS[key], x = memory.slice(); x.set(d.subarray(0, size), at + size * i); return x; }
  const kitIn = (memory, k) => partIn(memory, 'kit', k), withKit = (memory, k, d) => withPart(memory, 'kit', k, d);
  /** The setup without the kit chains, which have a page of their own: they are left alone when it is written. */
  const CHAINS = [PARTS.chain.at, PARTS.chain.at + PARTS.chain.size * PARTS.chain.count];
  const setupIn = (memory) => { const d = view(memory, SETUP); d.fill(0, ...CHAINS); return d; };
  const withSetup = (memory, d) => { const x = memory.slice(); x.set(d.subarray(0, CHAINS[0])); x.set(d.subarray(CHAINS[1], SETUP_FILE), CHAINS[1]); return x; };
  /** The program change that selects kit k with this setup, null when an earlier kit has the same number. */
  const programOf = (memory, k) => { const list = memory.subarray(MAP.kits, MAP.kits + M.kits), n = list[k]; return list.indexOf(n) === k ? n : null; };
  return { INSTS, GROUP_OF, GROUPS, OFF, isOff, instOf, kindOf, pageOf, inchesOf, setInst, setFxSend, setFxType, trigTypeOf, setTrigType, readFile, ownFile, writeFile, kitOf, bytesOf, partIn, withPart, kitIn, withKit, setupIn, withSetup, programOf };
}
