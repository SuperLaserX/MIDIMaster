// Alesis Quadraverb 2 (1993, eight-block multi-effect with routing): MIDI implementation taken from the
// v2.01e EPROM (128 KB, 8031, two 64 KB banks). See docs/devices/alesis-quadraverb2.md.
//
// A program is 256 bytes (pack routine 7488; ROM presets keep the first 192):
//   00-0D name (14 characters)      0E-15 blocks 1-8: function << 5 | type (0 = OFF)
//   16-35 MOD 1-8: source, TO block (1-8, 9 OUT L, 10 OUT R, 11 MIX), TO parameter, amplitude (signed)
//   36-47 levels: DIRECT, then per block MIX TO L/R and INMIX TO L/R, MASTER EFFECTS (0-100 %)
//   48-5B GEN 1 / 2 (local generators), 10 bytes each
//   5C-   the data of each block in use, in block order (one byte per edit page, two for 16-bit pages),
//         then the routes: pairs [matrix cell low byte, level 0-58 | bit 7 = cell in page 04h], FF FF
//   FF    the block bypass bits (00CF) as STORE found them
// Routes: matrix 0300h + 34 x destination (blocks 1-8, OUT L, OUT R) + source (INPUT L / R, then per
// block INMIX and its outputs MIX / LEFT / RIGHT).
//
// SysEx F0 00 00 0E 0F (Alesis, Quadraverb 2; no channel byte), taken while SYSTEM EXCLUSIVE RECEIVE is ON:
//   01 f b g p v1 v2 v3   one page value (f 0 EDIT, 1 MIX, 2 GLOBAL, 3 CONFIG; block, group and page from 1;
//                         the value as 16 bits low byte first in three 7-bit groups)
//   02 n <293 bytes>      program n (0-99 User 0, 64h edit buffer): 256 bytes as a stream of 7-bit groups
//   0C n <293 bytes>      program n of User 1
//   03 n / 0D n           requests (03 64h edit buffer, 03 65h-7Fh everything: 200 programs, globals, table)
//   07 <16 bytes>         GLOBAL pages (14 bytes); 08 requests them
//   11 <256 bytes>        MIDI program table (128 entries, two bytes each); 12 requests it
//   0F b1 b2              block bypass bits; 10 requests them; 09 a b  bypass / test
//   0A n                  sent by the unit: it could not run a program or a change (n: 1 EFFECT MEMORY IS FULL,
//                         2 OUT OF LFOs, 4 DSP IS FULL, 8 BLOCK COMBINATION NOT ALLOWED)
//   05 / 06               DSP microcode and register writes (factory use; not offered)

import {
  FIRMWARE, TYPES, MOD_SOURCES, MOD_BLOCKS, MOD_AMOUNT, MIX_TARGETS, GENS, ROUTE_LEVELS, MIX_PAGES, GLOBAL_PAGES,
  MIDI_PAGES, PRESET_NAMES, CHECKS,
} from './alesis-quadraverb2-fw.js';
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { blockChain } from './fx-blocks.js';
import { fxGenerator } from './fx-generator.js';
import { unitPresets, withUnitPresets } from './unit-presets.js';
import { varied } from './neutral-values.js';
import { LCD_A00, byteName, charRange } from '../generic/namefield.js';

export { FIRMWARE, TYPES, MOD_SOURCES, MOD_BLOCKS, MOD_AMOUNT, MIX_TARGETS, GENS, ROUTE_LEVELS, MIX_PAGES, GLOBAL_PAGES, MIDI_PAGES, PRESET_NAMES, CHECKS };

export const SIZE = 256;
export const P = { name: 0, cfg: 14, mods: 22, levels: 54, gens: 72, blocks: 92, bypass: 255 };
export const NAME_LEN = 14;
export const N_BLOCKS = 8;
export const N_PRESETS = 100;
export const OP = { edit: 0x01, program: 0x02, request: 0x03, globals: 0x07, globalsReq: 0x08, bypassSet: 0x09, refused: 0x0a, program1: 0x0c, request1: 0x0d, bypass: 0x0f, bypassReq: 0x10, table: 0x11, tableReq: 0x12 };
export const EDIT_BUFFER = 200; // the editor's number for the edit buffer (64h in the messages)
const WIRE_EDIT = 0x64;
export const HEAD = [0xf0, 0x00, 0x00, 0x0e, 0x0f];
export const FUNCS = ['OFF', 'EQUALIZATION', 'PITCH', 'DELAY', 'REVERBERATION']; // BLOCK x FUNCTION (hi E268)
export const ABBR = ['', 'EQ', 'PCH', 'DLY', 'RVB'];
const MAX_SLOTS = Math.max(...TYPES.map((t) => t.pages.length));
const MAX_ROUTES = 60;

const hex = (s) => Uint8Array.from((s.match(/../g) || []).map((x) => parseInt(x, 16)));
const pad2 = (n) => String(n).padStart(2, '0');
const s16 = (v) => (v & 0x8000 ? v - 0x10000 : v);
const s8 = (v) => (v & 0x80 ? v - 0x100 : v);

// ------------------------------------------------------------------ 7-bit streams (Alesis: bytes high bit first)
export function pack7(bytes) {
  const out = [];
  let acc = 0;
  let n = 0;
  for (const b of bytes) {
    acc = (acc << 8) | (b & 0xff);
    n += 8;
    while (n >= 7) { n -= 7; out.push((acc >> n) & 0x7f); }
    acc &= (1 << n) - 1;
  }
  if (n) out.push((acc << (7 - n)) & 0x7f);
  return out;
}
export function unpack7(b7, count) {
  const out = new Uint8Array(count);
  let acc = 0;
  let n = 0;
  let k = 0;
  for (const b of b7) {
    acc = (acc << 7) | (b & 0x7f);
    n += 7;
    if (n >= 8) { n -= 8; if (k < count) out[k++] = (acc >> n) & 0xff; acc &= (1 << n) - 1; }
  }
  return out;
}

// ------------------------------------------------------------------ messages
export const isQv2 = (raw) => raw?.[0] === 0xf0 && raw.length >= 7 && raw[1] === 0 && raw[2] === 0 && raw[3] === 0x0e && raw[4] === 0x0f;
const op = (raw) => raw[5];
/** A program dump: n 0-99 User 0 (op 02), 100-199 User 1 (op 0C), EDIT_BUFFER (02 64h). */
export function programMessage(n, data) {
  const user1 = n >= 100 && n < 200;
  return [...HEAD, user1 ? OP.program1 : OP.program, n === EDIT_BUFFER ? WIRE_EDIT : user1 ? n - 100 : n, ...pack7(data.slice(0, SIZE)), 0xf7];
}
export const requestMessage = (n) => (n === EDIT_BUFFER ? [...HEAD, OP.request, WIRE_EDIT, 0xf7] : n >= 100 ? [...HEAD, OP.request1, n - 100, 0xf7] : [...HEAD, OP.request, n, 0xf7]);
export const REQUEST_ALL = [...HEAD, OP.request, 0x65, 0xf7];
/** {n, data} of a program dump (n as programMessage takes it), or null. */
export function parseProgram(raw) {
  if (!isQv2(raw) || (op(raw) !== OP.program && op(raw) !== OP.program1) || raw.length < 7 + 293) return null;
  const n = raw[6] === WIRE_EDIT ? EDIT_BUFFER : op(raw) === OP.program1 ? 100 + raw[6] : raw[6];
  return { n, data: unpack7(raw.slice(7, raw.length - 1), SIZE) };
}
/** One page value (SysEx 01): f 0 EDIT, 1 MIX, 2 GLOBAL, 3 CONFIG; block, group, page counted from 1. */
export const editMessage = (f, block, group, page, v) => [...HEAD, OP.edit, f, block, group, page, ...pack7([v & 0xff, (v >> 8) & 0xff]), 0xf7];

// ------------------------------------------------------------------ value texts
function field(v, width, dec, plus, zp) {
  const a = Math.abs(v);
  const ip = Math.floor(a / 10 ** dec);
  let s = zp ? String(ip).padStart(zp, '0') : String(ip);
  if (dec) s += `.${String(a % 10 ** dec).padStart(dec, '0')}`;
  if (v < 0) s = `-${s}`;
  else if ((plus === 1 && v > 0) || (plus === 2 && v >= 0)) s = `+${s}`;
  return s.padStart(width, ' ');
}
function renderTemplate(tm, fields, i) {
  const vals = fields.map(([start, step, width, dec, plus, zp]) => field(start + step * i, width, dec, plus, zp));
  let out = '';
  for (let k = 0; k < tm.length; k++) {
    const c = tm[k];
    if ((c === '{' || c === '}') && tm[k + 1] === c) { out += c; k++; } else if (c === '{') {
      const e = tm.indexOf('}', k);
      out += vals[Number(tm.slice(k + 1, e))];
      k = e;
    } else out += c;
  }
  return out;
}
export const expandTexts = (t) => (t || []).flatMap(([n, tm, fields]) => Array.from({ length: n }, (_, i) => renderTemplate(tm, fields, i)));
const TEXTS = new Map();
/** The raw values a page steps through and the text the LCD shows for each. */
export function pageValues(pg) {
  let r = TEXTS.get(pg);
  if (!r) {
    const texts = expandTexts(pg.t);
    const raws = [];
    for (let v = pg.min; v <= pg.max; v += pg.step || 1) raws.push(v);
    r = { raws, texts, index: new Map(raws.map((v, i) => [v, i])) };
    TEXTS.set(pg, r);
  }
  return r;
}
export const valueText = (pg, v) => { const r = pageValues(pg); const i = r.index.get(v); return i === undefined ? String(v) : (r.texts[i] ?? String(v)); };
const BIG = 1500; // pages with more values than this are typed in (raw units)

// ------------------------------------------------------------------ program layout
const TYPE_OF = new Map(TYPES.map((t) => [t.cfg, t]));
export const typeOf = (cfg) => TYPE_OF.get(cfg) || null;
export const nameOf = (d) => String.fromCharCode(...Array.from(d.slice(P.name, P.name + NAME_LEN), (c) => (c >= 0x20 && c < 0x7f ? c : 0x20))).trim();
export function setName(d, s) {
  const t = String(s || '').padEnd(NAME_LEN, ' ').slice(0, NAME_LEN);
  for (let i = 0; i < NAME_LEN; i++) { const c = t.charCodeAt(i); d[P.name + i] = c >= 0x20 && c < 0x7f ? c : 0x20; }
}
/** The blocks in use: [{k, type, off}] and where the routes start. */
export function layout(d) {
  const blocks = [];
  let o = P.blocks;
  for (let k = 0; k < N_BLOCKS; k++) {
    const type = typeOf(d[P.cfg + k]);
    if (!type) continue;
    blocks.push({ k, type, off: o });
    o += type.size;
  }
  return { blocks, routes: Math.min(o, 255) };
}
export const blockOf = (d, k) => layout(d).blocks.find((b) => b.k === k) || null;
/** The routes as stored: [{cell 0-339, level 0-58}]. */
export function readRoutes(d) {
  const out = [];
  for (let o = layout(d).routes; o + 1 < 255; o += 2) {
    if (d[o] === 0xff && d[o + 1] === 0xff) break;
    const addr = ((d[o + 1] & 0x80) ? 0x400 : 0x300) + d[o];
    const cell = addr - 0x300;
    if (cell < 0 || cell >= 340) break;
    out.push({ cell, level: d[o + 1] & 0x7f });
  }
  return out;
}
/** Write the routes in matrix order (as the pack routine scans 0300-0453), FF FF after them, zeros to 254. */
export function writeRoutes(d, routes) {
  const at = layout(d).routes;
  const list = [...new Map(routes.filter((r) => r.cell >= 0 && r.cell < 340).map((r) => [r.cell, r])).values()].sort((a, b) => a.cell - b.cell);
  let o = at;
  for (const r of list) {
    if (o + 1 >= 255) break;
    const addr = 0x300 + r.cell;
    d[o++] = addr & 0xff;
    d[o++] = (r.level & 0x7f) | (addr & 0x400 ? 0x80 : 0);
  }
  if (o < 0xfd) { d[o++] = 0xff; d[o++] = 0xff; }
  while (o < 255) d[o++] = 0;
}
export const cellOf = (dest, src) => dest * 34 + src;
const srcBlock = (c) => (c < 2 ? -1 : (c - 2) >> 2);
/** The name a route source column has with the program's blocks (ADD ROUTE FROM texts). */
export function sourceName(d, c) {
  if (c === 0) return 'INPUT LEFT';
  if (c === 1) return 'INPUT RIGHT';
  const k = srcBlock(c);
  const type = typeOf(d[P.cfg + k]);
  if (!type) return `BLOCK ${k + 1} (OFF)`;
  return `${ABBR[type.f].padEnd(3)} ${k + 1} ${type.outs[(c - 2) & 3]}`;
}
export function destName(d, r) {
  if (r === 8) return 'OUT L';
  if (r === 9) return 'OUT R';
  const type = typeOf(d[P.cfg + r]);
  return type ? `${ABBR[type.f].padEnd(3)} ${r + 1}` : `BLOCK ${r + 1} (OFF)`;
}
/** Whether a source column exists with the program's blocks (mono outputs have MIX only). */
export function sourceValid(d, c) {
  if (c < 2) return true;
  const type = typeOf(d[P.cfg + srcBlock(c)]);
  if (!type) return false;
  const j = (c - 2) & 3;
  return j <= 1 || type.outs[j] !== 'MIX';
}
const destValid = (d, r) => r >= 8 || !!typeOf(d[P.cfg + r]);

/** The data a type starts with: what the firmware gives it coming from another function (EQ, PITCH, DELAY: as
 * the generator recorded it) or the page records' defaults (REVERB: the recorded data carries Concert Hall's). */
export function typeDefaults(t) {
  if (t.f !== 4) return hex(t.def);
  const b = new Uint8Array(t.size);
  for (const pg of t.pages) writePage(b, 0, pg, pg.def);
  return b;
}
// The CONFIG page's carry-over between two types of a function, measured in the emulated v2.01e firmware for every
// pair (tools/alesis/emu/qv2_carry.mjs, three value sets; check_quadraverb2.mjs compares setBlockTypes with the panel):
// per "from>to" type byte, for each page of the new type the old page whose value it takes as it is (-1: the new
// type's default, -2: a trigger byte). Pairs not listed start from the defaults.
const CARRY = {
  '27>28': [0, 1, -1, -1, -1, 2, 3], '27>29': [0, 1, -1, -1, -1, -1, -1, -1, 2, 3], '28>27': [0, 1, 5, 6],
  '28>29': [0, 1, -1, -1, -1, 2, 3, 4, 5, 6], '29>27': [0, 1, 8, 9], '29>28': [0, 1, 5, 6, 7, 8, 9],
  '2c>2d': [0, 1, 2], '2d>2c': [0, 1, 2], '40>41': [0, 1, 2, 3, -1, 4], '40>42': [0, 1, 2, 3, -1, -1, -1],
  '40>43': [0, 1, 2, -1], '40>44': [0, 1, 2, -1], '40>45': [0, 1], '41>40': [0, 1, 2, 3, -1],
  '41>42': [0, 1, 2, 3, 4, -1, -1], '41>43': [0, 1, 2, -1], '41>44': [0, 1, 2, -1], '41>45': [0, 1],
  '42>40': [0, 1, 2, 3, 5], '42>41': [0, 1, 2, 3, 4, -1], '42>43': [0, 1, 2, -1], '42>44': [0, 1, 2, -1],
  '42>45': [0, 1], '43>40': [0, 1, -1, -1, -1], '43>41': [0, 1, -1, -1, -1, -1], '43>42': [0, 1, -1, -1, -1, -1, -1],
  '43>44': [0, 1, 2, -1], '43>45': [0, 1], '44>40': [0, 1, -1, -1, -1], '44>41': [0, 1, -1, -1, -1, -1],
  '44>42': [0, 1, -1, -1, -1, -1, -1], '44>43': [0, 1, 2, -1], '44>45': [0, 1], '45>40': [0, 1, -1, -1, -1],
  '45>41': [0, 1, -1, -1, -1, -1], '45>42': [0, 1, -1, -1, -1, -1, -1], '45>43': [0, 1, -1, -1],
  '45>44': [0, 1, -1, -1], '46>47': [0, 1, 2, -1], '47>46': [0, 1, 2], '4b>4c': [-2, -2, 2, 3, 4, 5, -1, -1],
  '4c>4b': [-2, -2, 2, 3, 4, 5, -1, -1], '60>64': [0, 1, 2], '62>65': [0, 1, 2], '64>60': [0, 1, 2],
  '65>62': [0, 1, 2], '80>81': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '80>82': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1], '80>83': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '80>84': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1], '80>85': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '80>86': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '80>87': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '80>88': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '80>89': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '80>8a': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1], '80>8b': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '80>8c': [0, 3, 4, 5, 6, 7], '80>8d': [0, 3, 4, 5, 6, 7], '81>80': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '81>82': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1], '81>83': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '81>84': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1], '81>85': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '81>86': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '81>87': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '81>88': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '81>89': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '81>8a': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1], '81>8b': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '81>8c': [0, 3, 4, 5, 6, 7], '81>8d': [0, 3, 4, 5, 6, 7], '82>80': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '82>81': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1], '82>83': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '82>84': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1], '82>85': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '82>86': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '82>87': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '82>88': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '82>89': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '82>8a': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1], '82>8b': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '82>8c': [0, 3, 4, 5, 6, 7], '82>8d': [0, 3, 4, 5, 6, 7], '83>80': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '83>81': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1], '83>82': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '83>84': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1], '83>85': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '83>86': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '83>87': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '83>88': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '83>89': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '83>8a': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1], '83>8b': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '83>8c': [0, 3, 4, 5, 6, 7], '83>8d': [0, 3, 4, 5, 6, 7], '84>80': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '84>81': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1], '84>82': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '84>83': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1], '84>85': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '84>86': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '84>87': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '84>88': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '84>89': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '84>8a': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1], '84>8b': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '84>8c': [0, 3, 4, 5, 6, 7], '84>8d': [0, 3, 4, 5, 6, 7], '85>80': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '85>81': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1], '85>82': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '85>83': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1], '85>84': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '85>86': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '85>87': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '85>88': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '85>89': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '85>8a': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1], '85>8b': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '85>8c': [0, 3, 4, 5, 6, 7], '85>8d': [0, 3, 4, 5, 6, 7], '86>80': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '86>81': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1], '86>82': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '86>83': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1], '86>84': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '86>85': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '86>87': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '86>88': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '86>89': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '86>8a': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1], '86>8b': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '86>8c': [0, 3, 4, 5, 6, 7], '86>8d': [0, 3, 4, 5, 6, 7], '87>80': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '87>81': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1], '87>82': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '87>83': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1], '87>84': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '87>85': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '87>86': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '87>88': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '87>89': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '87>8a': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1], '87>8b': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '87>8c': [0, 3, 4, 5, 6, 7], '87>8d': [0, 3, 4, 5, 6, 7], '88>80': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '88>81': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1], '88>82': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '88>83': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1], '88>84': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '88>85': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '88>86': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '88>87': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '88>89': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '88>8a': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1], '88>8b': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '88>8c': [0, 3, 4, 5, 6, 7], '88>8d': [0, 3, 4, 5, 6, 7], '89>80': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '89>81': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1], '89>82': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '89>83': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1], '89>84': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '89>85': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '89>86': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '89>87': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '89>88': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '89>8a': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1], '89>8b': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '89>8c': [0, 3, 4, 5, 6, 7], '89>8d': [0, 3, 4, 5, 6, 7], '8a>80': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '8a>81': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1], '8a>82': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '8a>83': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1], '8a>84': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '8a>85': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '8a>86': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '8a>87': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '8a>88': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '8a>89': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1], '8a>8b': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '8a>8c': [0, 3, 4, 5, 6, 7], '8a>8d': [0, 3, 4, 5, 6, 7], '8b>80': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '8b>81': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1], '8b>82': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '8b>83': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1], '8b>84': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1],
  '8b>85': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '8b>86': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '8b>87': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '8b>88': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '8b>89': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1],
  '8b>8a': [0, 1, 2, 3, 4, 5, 6, 7, -1, -1, -1, -1, -1, -1, -1], '8b>8c': [0, 3, 4, 5, 6, 7],
  '8b>8d': [0, 3, 4, 5, 6, 7], '8c>80': [0, -1, -1, 1, 2, 3, 4, 5, -1, -1, -1, -1],
  '8c>81': [0, -1, -1, 1, 2, 3, 4, 5, -1, -1, -1, -1], '8c>82': [0, -1, -1, 1, 2, 3, 4, 5, -1, -1, -1, -1],
  '8c>83': [0, -1, -1, 1, 2, 3, 4, 5, -1, -1, -1, -1], '8c>84': [0, -1, -1, 1, 2, 3, 4, 5, -1, -1, -1, -1],
  '8c>85': [0, -1, -1, 1, 2, 3, 4, 5, -1, -1, -1, -1, -1, -1, -1],
  '8c>86': [0, -1, -1, 1, 2, 3, 4, 5, -1, -1, -1, -1, -1, -1, -1],
  '8c>87': [0, -1, -1, 1, 2, 3, 4, 5, -1, -1, -1, -1, -1, -1, -1],
  '8c>88': [0, -1, -1, 1, 2, 3, 4, 5, -1, -1, -1, -1, -1, -1, -1],
  '8c>89': [0, -1, -1, 1, 2, 3, 4, 5, -1, -1, -1, -1, -1, -1, -1],
  '8c>8a': [0, -1, -1, 1, 2, 3, 4, 5, -1, -1, -1, -1, -1, -1, -1],
  '8c>8b': [0, -1, -1, 1, 2, 3, 4, 5, -1, -1, -1, -1], '8c>8d': [0, 1, 2, 3, 4, 5],
  '8d>80': [0, -1, -1, 1, 2, 3, 4, 5, -1, -1, -1, -1], '8d>81': [0, -1, -1, 1, 2, 3, 4, 5, -1, -1, -1, -1],
  '8d>82': [0, -1, -1, 1, 2, 3, 4, 5, -1, -1, -1, -1], '8d>83': [0, -1, -1, 1, 2, 3, 4, 5, -1, -1, -1, -1],
  '8d>84': [0, -1, -1, 1, 2, 3, 4, 5, -1, -1, -1, -1],
  '8d>85': [0, -1, -1, 1, 2, 3, 4, 5, -1, -1, -1, -1, -1, -1, -1],
  '8d>86': [0, -1, -1, 1, 2, 3, 4, 5, -1, -1, -1, -1, -1, -1, -1],
  '8d>87': [0, -1, -1, 1, 2, 3, 4, 5, -1, -1, -1, -1, -1, -1, -1],
  '8d>88': [0, -1, -1, 1, 2, 3, 4, 5, -1, -1, -1, -1, -1, -1, -1],
  '8d>89': [0, -1, -1, 1, 2, 3, 4, 5, -1, -1, -1, -1, -1, -1, -1],
  '8d>8a': [0, -1, -1, 1, 2, 3, 4, 5, -1, -1, -1, -1, -1, -1, -1],
  '8d>8b': [0, -1, -1, 1, 2, 3, 4, 5, -1, -1, -1, -1], '8d>8c': [0, 1, 2, 3, 4, 5],
};
/** A block's data after a type change on the CONFIG page: the new type's defaults, with the values the unit carries
 * over from the old type of the same function (CARRY). */
export function convertBlock(oldType, oldData, newType) {
  const out = typeDefaults(newType);
  if (!oldType || oldType.f !== newType.f) return out;
  const map = CARRY[`${oldType.cfg.toString(16)}>${newType.cfg.toString(16)}`];
  if (!map) return out;
  newType.pages.forEach((pg, i) => {
    const o = map[i] >= 0 ? oldType.pages[map[i]] : null;
    if (!o) return;
    if (pg.w === o.w) out.set(oldData.slice(o.off, o.off + (o.w ? 2 : 1)), pg.off);
    else if (pg.w) { out[pg.off] = 0; out[pg.off + 1] = oldData[o.off]; } else out[pg.off] = oldData[o.off + 1];
  });
  return out;
}

/** A program with new block types: the data of unchanged blocks kept, changed ones converted (convertBlock). */
export function setBlockTypes(d, cfgs) {
  const before = layout(d);
  const routes = readRoutes(d);
  const data = new Map(before.blocks.map((b) => [b.k, d.slice(b.off, b.off + b.type.size)]));
  const out = Uint8Array.from(d);
  for (let k = 0; k < N_BLOCKS; k++) {
    const old = d[P.cfg + k];
    const cfg = cfgs[k] ?? old;
    out[P.cfg + k] = typeOf(cfg) ? cfg : 0;
    if (out[P.cfg + k] !== old) {
      data.set(k, typeOf(cfg) ? convertBlock(typeOf(old), data.get(k), typeOf(cfg)) : null);
      if ((old >> 5) !== (out[P.cfg + k] >> 5)) { out[P.levels + 1 + 2 * k] = 100; out[P.levels + 2 + 2 * k] = 100; } // a new function (or OFF): LEVEL TO L/R and INMIX TO L/R 100 % (65DC)
      out[P.bypass] &= ~(1 << k); // a block changed on the CONFIG pages is no longer bypassed
    }
  }
  let o = P.blocks;
  for (let k = 0; k < N_BLOCKS; k++) {
    const type = typeOf(out[P.cfg + k]);
    if (!type) continue;
    const b = data.get(k) || typeDefaults(type);
    out.set(b.slice(0, type.size), o);
    o += type.size;
  }
  // routes from outputs a type no longer has go to its MIX output; a block changed to a stereo type from a mono one or
  // from another function sends its MIX routes to OUT L / OUT R from LEFT / RIGHT; routes of blocks turned off go
  const stereo = (t) => !!t && t.outs[2] !== 'MIX';
  const fixed = [];
  for (const r of routes) {
    const dest = Math.floor(r.cell / 34);
    let src = r.cell % 34;
    const k = srcBlock(src);
    if (k >= 0 && dest >= 8 && (src - 2) % 4 === 1 && out[P.cfg + k] !== d[P.cfg + k] && stereo(typeOf(out[P.cfg + k])) && (!stereo(typeOf(d[P.cfg + k])) || (out[P.cfg + k] >> 5) !== (d[P.cfg + k] >> 5))) src += dest - 7;
    if (!destValid(out, dest)) continue;
    if (src >= 2 && !sourceValid(out, src)) {
      if (!typeOf(out[P.cfg + srcBlock(src)])) continue;
      src = 2 + 4 * srcBlock(src) + 1;
    }
    fixed.push({ cell: cellOf(dest, src), level: r.level });
  }
  writeRoutes(out, fixed);
  return out;
}

// ------------------------------------------------------------------ what the unit does with a program it takes
// Checked in an emulator of the v2.01e firmware (tools/alesis/emu/check_quadraverb2.mjs; doc "Emulator check").
/** A program loaded into the edit buffer (76E9; a store into a user memory keeps the bytes as sent): the MOD check
 * (797D: a SOURCE above 129, a TO block 0 or above 11, a TO parameter beyond the block's 32, the 34 route columns or
 * the 18 MIX levels is reset and its AMPLITUDE set to 0). The trigger bytes of the trigger types (TRIGGER 1 / 2, no
 * page) are the triggers' running state, set and cleared by the unit as it plays: not modelled. Returns how many bytes
 * changed. */
export function unitLoad(d) {
  let n = 0;
  const put = (o, v) => { if (d[o] !== v) { d[o] = v; n++; } };
  for (let m = 0; m < 8; m++) {
    const o = P.mods + 4 * m;
    if (d[o] >= 130) { put(o, 0); put(o + 3, 0); }
    if (d[o + 1] === 0 || d[o + 1] >= 12) { put(o + 1, 1); put(o + 3, 0); }
    const p = d[o + 2];
    if (p & 0x80 ? (p & 0x7f) >= 18 : p & 0x40 ? (p & 0x3f) >= 34 : p >= 32) { put(o + 2, 0); put(o + 3, 0); }
  }
  return n;
}

// The DSP resources the unit's DSP compiler (81A7) counts for a program; it refuses a program (or a CONFIG or EDIT
// page change) that needs more, shows the reason and sends 0A n. Delay memory: 100h words plus each block's (below),
// under 40000h (n = 1); LFOs under 5 (n = 2); trigger units under 31 (Phasor, Stereo Lezlie, Ring Modulator and the
// trigger types 25, Sampling 14: A34C / AA86) and fewer than 4 MULTI TAP DELAYs (n = 8). The DSP program itself
// (512 bytes from 0600h, n = 4 DSP IS FULL) depends on how the compiler merges the routes: not predicted here.
const H48 = [0, 5, 10, 14, 19, 24, 30, 34, 38, 43];
/** The delay memory words a time of t tenths of a ms takes (48 kHz; checked for every t 1-50000). */
export const delayWords = (t) => 48 * Math.floor(t / 10) + H48[t % 10];
// per type byte: [memory words besides the delay times, LFOs, trigger units] (measured in the emulated firmware)
const DSP_USE = {
  0x20: [79, 0, 0], 0x21: [79, 0, 0], 0x22: [79, 0, 0], 0x23: [79, 0, 0], 0x24: [79, 0, 0], 0x25: [79, 0, 0], 0x26: [79, 0, 0], 0x27: [79, 0, 0],
  0x28: [79, 0, 0], 0x29: [79, 0, 0], 0x2a: [79, 0, 0], 0x2b: [1024, 0, 0], 0x2c: [15, 1, 0], 0x2d: [15, 1, 0], 0x2e: [31, 0, 0], 0x2f: [6, 0, 0],
  0x30: [6, 0, 0], 0x31: [512, 0, 25], 0x32: [1, 0, 0],
  0x40: [5312, 1, 0], 0x41: [10624, 1, 0], 0x42: [21248, 1, 0], 0x43: [512, 1, 0], 0x44: [1024, 1, 0], 0x45: [9, 0, 25], 0x46: [1029, 2, 0],
  0x47: [1029, 0, 25], 0x48: [8208, 1, 0], 0x49: [1000, 1, 0], 0x4a: [16, 0, 25], 0x4b: [512, 0, 25], 0x4c: [1024, 0, 25],
  0x60: [1, 0, 0], 0x61: [1, 0, 0], 0x62: [1, 0, 0], 0x63: [2, 0, 0], 0x64: [1, 0, 0], 0x65: [1, 0, 0], 0x66: [1, 0, 14],
  0x80: [66816, 0, 0], 0x81: [33280, 0, 0], 0x82: [33280, 0, 0], 0x83: [66816, 0, 0], 0x84: [33280, 0, 0], 0x85: [94208, 1, 0], 0x86: [106496, 1, 0],
  0x87: [78048, 1, 0], 0x88: [76687, 1, 0], 0x89: [114688, 1, 0], 0x8a: [225584, 1, 0], 0x8b: [33280, 0, 0], 0x8c: [66816, 0, 0], 0x8d: [66816, 0, 0],
};
const wd = (d, o) => (d[o] << 8) | d[o + 1];
function delayUse(cfg, d, o) {
  switch (cfg) {
    case 0x60: case 0x64: return delayWords(wd(d, o)); // MONO / TAP TEMPO MONO DELAY
    case 0x61: return delayWords(wd(d, o)) + delayWords(wd(d, o + 4)); // STEREO DELAY: L + R
    case 0x62: case 0x65: return 2 * delayWords(wd(d, o)); // PING PONG: twice its time
    case 0x63: return delayWords(wd(d, o) + wd(d, o + 5) + wd(d, o + 10) + wd(d, o + 15) + wd(d, o + 20)); // MULTI TAP: the five taps together
    case 0x66: return delayWords(wd(d, o + 4)); // SAMPLING: MAXIMUM SAMPLE LENGTH
    default: return 0;
  }
}
/** {memory, lfos, triggers, multiTaps} the program needs. */
export function dspUse(d) {
  const u = { memory: 0x100, lfos: 0, triggers: 0, multiTaps: 0 };
  for (const b of layout(d).blocks) {
    const [mem, lfo, trig] = DSP_USE[b.type.cfg];
    u.memory += mem + delayUse(b.type.cfg, d, b.off);
    u.lfos += lfo;
    u.triggers += trig;
    if (b.type.cfg === 0x63) u.multiTaps++;
  }
  return u;
}
export const REFUSALS = { 1: 'EFFECT MEMORY IS FULL', 2: 'OUT OF LFOs', 4: 'DSP IS FULL', 8: 'BLOCK COMBINATION NOT ALLOWED' };
/** 0 when the unit can run the program, else the reason it refuses it (as in 0A n; DSP IS FULL not predicted). */
export function dspRefusal(d) {
  const u = dspUse(d);
  if (u.memory >= 0x40000) return 1;
  if (u.lfos >= 5) return 2;
  if (u.triggers >= 31 || u.multiTaps >= 4) return 8;
  return 0;
}
// A change the unit would refuse is not sent and taken back, as the unit's own pages refuse it: each set remembers the
// program before it (set -> send -> after, editor.js change()).
const BEFORE = new WeakMap();
const REFUSED = new WeakMap(); // ctx.data (ctx itself is a new object at every use) -> the reason the unit last refused a program (0A n), until the program is read again
const remember = (d) => BEFORE.set(d, Uint8Array.from(d));
function takeBack(d) {
  const r = dspRefusal(d);
  if (!r) return null;
  const prev = BEFORE.get(d);
  if (prev) d.set(prev);
  return `${REFUSALS[r]}: the Quadraverb 2 cannot run that, so it was not sent (the unit's own pages refuse it too).`;
}

// ------------------------------------------------------------------ programs
/** The init program of a user memory (18B5): blank name, levels 100 %, both generators, INPUT -> OUT. */
export function initProgram() {
  const d = new Uint8Array(SIZE);
  d.fill(0x20, 0, NAME_LEN);
  d.fill(100, P.levels, P.levels + 18);
  d.set([0x00, 0x02, 0xee, 0xe8, 0x19, 0x1e, 0x4b], P.gens);
  d.set([0x01, 0x02, 0xee, 0xe8, 0x19, 0x1e, 0x4b], P.gens + 10);
  d.set([0x10, 0xba, 0x33, 0xba, 0xff, 0xff], P.blocks);
  return d;
}
/** A program of our own with block types `cfgs`: the unit's defaults of each type, the blocks side by side between the
 * inputs and the outputs, beside the direct sound. */
export function startProgram(cfgs, name = 'Init') {
  const d = setBlockTypes(initProgram(), cfgs);
  setName(d, name);
  const at = (text) => ROUTE_LEVELS.indexOf(text);
  const routes = readRoutes(d);
  for (const b of layout(d).blocks) {
    const out = 2 + 4 * b.k + 2; // LEFT / RIGHT, both the MIX of a mono type
    routes.push({ cell: cellOf(b.k, 0), level: at('-12.0dB') }, { cell: cellOf(b.k, 1), level: at('-12.0dB') });
    const st = b.type.outs[2] !== 'MIX';
    routes.push({ cell: cellOf(8, st ? out : out - 1), level: at('-6.0dB') }, { cell: cellOf(9, st ? out + 1 : out - 1), level: at('-6.0dB') });
  }
  writeRoutes(d, routes);
  return d;
}
// the demo unit's presets: blocks by the words of the preset's name, settings of our own
const BY_WORD = [[/CHO?RU?S/i, 0x41], [/DE?LA?Y|DL$|STACCATO|AGAINST/i, 0x61], [/PNGPONG/i, 0x62], [/SUBDIV|TAPS/i, 0x63], [/FLA?NG/i, 0x44], [/PHASOR/i, 0x45], [/LEZL/i, 0x46], [/DETUNE|DOUBL|DUBL/i, 0x49],
  [/5TH|FOURTH|SHARP|CAPPELLA/i, 0x48], [/TREMOLO/i, 0x2d], [/EQ$|MIXER|ENCDR/i, 0x28], [/RACK|STACK/i, 0x2f], [/SAMPL/i, 0x66], [/HALL/i, 0x82], [/PLATE|PLAT$/i, 0x83], [/ROOM|SPACE|SILO/i, 0x81], [/GATED?|NONLIN|SNARE/i, 0x8c], [/REVERSE|BACKWARDS/i, 0x8d]];
export function demoProgram(n) {
  const name = PRESET_NAMES[n];
  const want = BY_WORD.filter(([re]) => re.test(name)).map(([, cfg]) => cfg).slice(0, 3);
  if (!want.length && !/Bypass/.test(name)) want.push(TYPES[(n * 7) % TYPES.length].cfg);
  const d = startProgram(want, name);
  for (const b of layout(d).blocks) for (const pg of b.type.pages) {
    if (pg.stub || pg.w || !/DECAY|SPEED|DEPTH|DAMP/.test(pg.label || '')) continue;
    const { raws } = pageValues(pg), i = Math.max(0, raws.indexOf(readPage(d, b.off, pg)));
    writePage(d, b.off, pg, raws[varied(i, raws.length - 1, n)]);
  }
  return d;
}
export const PROGRAM_NAMES = Array.from({ length: 300 }, (_, i) => (i < 100 ? `Preset${pad2(i)}` : `User${i < 200 ? 0 : 1}-${pad2(i % 100)}`));
/** Program n as the user slot list names it: 0-99 User 0, 100-199 User 1. */
const userLabel = (n) => `${n < 100 ? 0 : 1}-${pad2(n % 100)}`;

// ------------------------------------------------------------------ parameters: program
const opt = (texts) => texts.map((s, v) => [v, s]);
const optionsOf = (pg) => { const r = pageValues(pg); return r.raws.map((v, i) => [v, r.texts[i] ?? String(v)]); };
const blockTitle = (d, k) => { const t = typeOf(d[P.cfg + k]); return t ? `${ABBR[t.f]} ${k + 1}: ${t.name}` : `Block ${k + 1}: OFF`; };
const norm = (t) => String(t || '').replace(/\s+/g, ' ').trim();
/** The page's LCD label, with its MOD target name when that says more ("LO (LOW DAMPING)"). */
const pageLabel = (pg) => {
  if (pg.stub) return `${norm(pg.mod)} (no page)`;
  const l = norm(pg.label) || `Page ${pg.g + 1}.${pg.p + 1}`;
  return pg.mod && norm(pg.mod) !== l ? `${l} (${norm(pg.mod)})` : l;
};
function readPage(d, base, pg) {
  if (pg.w) { const v = (d[base + pg.off] << 8) | d[base + pg.off + 1]; return pg.min < 0 ? s16(v) : v; }
  const v = d[base + pg.off];
  return pg.min < 0 ? s8(v) : v;
}
function writePage(d, base, pg, v) {
  v = Math.max(pg.min, Math.min(pg.max, Math.round(v)));
  if (pg.w) { d[base + pg.off] = (v >> 8) & 0xff; d[base + pg.off + 1] = v & 0xff; } else d[base + pg.off] = v & 0xff;
}
const sendProgram = (_v, ctx, data) => programMessage(EDIT_BUFFER, data);
/** A change sent with the whole program: the editor's copy follows what the unit makes of it (unitLoad). */
const afterProgram = (d) => { unitLoad(d); return null; };
const SAMPLING = 0x66;
/** What a SAMPLING page edit does besides its value: MAXIMUM SAMPLE LENGTH sets START 0 and END to the length (7366
 * area), and every SAMPLING block of the program takes the edited block's data (7393). */
function samplingAfter(d, k, pg) {
  const b = blockOf(d, k);
  if (!b || b.type.cfg !== SAMPLING) return;
  if (pg.label === 'MAXIMUM SAMPLE LENGTH') { d[b.off + 6] = 0; d[b.off + 7] = 0; d[b.off + 8] = d[b.off + 4]; d[b.off + 9] = d[b.off + 5]; }
  for (const o of layout(d).blocks) if (o.k !== k && o.type.cfg === SAMPLING) d.set(d.slice(b.off, b.off + b.type.size), o.off);
}

function blockParams(k) {
  const g = `Block ${k + 1}`;
  const cfgOptions = [[0, 'OFF'], ...TYPES.map((t) => [t.cfg, `${FUNCS[t.f]}: ${t.name}`])];
  const params = [{
    key: `b${k}cfg`, group: g, label: `BLOCK ${k + 1} FUNCTION / TYPE`, offset: P.cfg + k, options: cfgOptions, relayout: true, sendKey: 'program',
    help: `CONFIG pages BLOCK ${k + 1} FUNCTION and its TYPE. A new type starts from its default values, as on the unit; routes from outputs the new type does not have go to its MIX output. A combination the unit cannot run (effect memory, LFOs, block combination) is refused, as on the unit`,
    dynamic: (d) => ({ label: blockTitle(d, k) }),
    set: (d, v) => { remember(d); d.set(setBlockTypes(d, { [k]: v })); },
    send: (v, ctx, data) => (dspRefusal(data) ? null : programMessage(EDIT_BUFFER, data)),
    after: (d) => takeBack(d) ?? afterProgram(d),
  }];
  for (let i = 0; i < MAX_SLOTS; i++) {
    params.push({
      key: `b${k}p${i}`, group: g, label: `Page ${i + 1}`, offset: 0, size: SIZE, min: -32768, max: 65535, send: (v, ctx, data) => sendBlockPage(k, i, v, data), sendKey: `b${k}`,
      dynamic: (d) => {
        const b = blockOf(d, k);
        const pg = b?.type.pages[i];
        if (!pg) return { hidden: true };
        const r = pageValues(pg);
        if (pg.stub) return { label: pageLabel(pg), readOnly: true, input: 'number', min: pg.min, max: pg.max, help: `${pg.mod}: a modulation target only (no page): the trigger's state, set by the unit as it plays` };
        if (b.type.cfg === SAMPLING && (pg.label === 'START' || pg.label === 'END')) {
          return { label: `${pageLabel(pg)} (raw)`, readOnly: true, input: 'number', min: pg.min, max: pg.max, format: (v) => valueText(pg, v),
            help: `"${pg.screen.trimEnd()}": where the recorded sample starts / ends. The unit keeps them inside what it has recorded (with nothing recorded: START 0.0mS, END 50.0mS) and sets them when MAXIMUM SAMPLE LENGTH changes, so they are set on the unit` };
        }
        const help = `${pg.screen ? `"${pg.screen.trimEnd()}"` : 'no edit page on the unit'}${pg.mod ? `; MOD target ${pg.mod}` : ''}; ${r.texts[0] ?? pg.min} to ${r.texts.at(-1) ?? pg.max}`;
        return r.raws.length > BIG || !r.texts.length
          ? { label: `${pageLabel(pg)} (raw)`, input: 'number', min: pg.min, max: pg.max, format: (v) => valueText(pg, v), help }
          : { label: pageLabel(pg), options: optionsOf(pg), help };
      },
      get: (d) => { const b = blockOf(d, k); const pg = b?.type.pages[i]; return pg ? readPage(d, b.off, pg) : 0; },
      set: (d, v) => { const b = blockOf(d, k); const pg = b?.type.pages[i]; if (pg) { remember(d); writePage(d, b.off, pg, v); } },
      after: (d) => {
        const msg = takeBack(d);
        if (msg) return msg;
        const pg = blockOf(d, k)?.type.pages[i];
        if (pg) samplingAfter(d, k, pg);
        return null;
      },
    });
  }
  params.push({ key: `b${k}bypass`, group: g, label: 'BYPASS', offset: P.bypass, bits: 1, shift: k, options: [[0, 'Off'], [1, 'On']], sendKey: 'bypass',
    send: (_v, ctx, d) => bypassMessage(d[P.bypass]),
    help: 'The block\'s bypass (BYPASS, then the block number on the unit). Sent at once; a program keeps the states it was stored with' });
  return params;
}
/** EDIT pages go live (SysEx 01 00 block group page value); a change the unit would refuse is not sent. */
function sendBlockPage(k, i, v, data) {
  const b = blockOf(data, k);
  const pg = b?.type.pages[i];
  if (dspRefusal(data)) return null;
  if (!pg || pg.stub) return programMessage(EDIT_BUFFER, data);
  return editMessage(0, k + 1, pg.g + 1, pg.p + 1, v & 0xffff);
}
/** The block bypass bits (0F b1 b2: bits 7-1, then bit 0 as bit 6). */
export const bypassMessage = (bits) => [...HEAD, OP.bypass, (bits >> 1) & 0x7f, (bits & 1) << 6, 0xf7];

const LEVEL_TEXTS = Array.from({ length: 101 }, (_, i) => `${i}%`);
function levelParams() {
  const name = (i) => (i === 0 ? 'DIRECT LEVEL FROM INPUT' : i === 17 ? 'MASTER EFFECTS LEVEL' : `Block ${((i - 1) >> 1) + 1} ${(i - 1) & 1 ? 'INMIX TO L/R' : 'LEVEL TO L/R (MIX)'}`);
  return Array.from({ length: 18 }, (_, i) => ({
    key: `lv${i}`, group: 'MIX', label: name(i), offset: P.levels + i, options: opt(LEVEL_TEXTS), sendKey: 'mix',
    help: `MOD target MIX ${128 + i}: ${MIX_TARGETS[i].replace(/^(DLY|EQ |RVB|PCH)\d /, 'block ')}${i >= 1 && i <= 16 && (i - 1) & 1 ? ' (no MIX page: sent with the program)' : ''}`,
    dynamic: i >= 1 && i <= 16 ? (d) => { const k = (i - 1) >> 1; const t = typeOf(d[P.cfg + k]); return t ? { label: `${ABBR[t.f]} ${k + 1} ${(i - 1) & 1 ? 'INMIX TO L/R' : 'LEVEL TO L/R'}` } : { hidden: true }; } : undefined,
    after: i >= 1 && i <= 16 && (i - 1) & 1 ? afterProgram : undefined,
    send: (v, ctx, data) => {
      if (i === 0) return editMessage(1, 1, 2, 1, v);
      if (i === 17) return editMessage(1, 1, 3, 1, v);
      if ((i - 1) & 1) return programMessage(EDIT_BUFFER, data);
      return editMessage(1, ((i - 1) >> 1) + 1, 1, 1, v);
    },
  }));
}

/** MOD TO parameters of target block b (1-8 a block, 9 OUT L, 10 OUT R, 11 MIX) with the program's blocks. */
export function modTargets(d, b) {
  if (b === 11) return MIX_TARGETS.map((s, i) => [128 + i, s.replace(/^(DLY|EQ |RVB|PCH)(\d)/, (m, a, n) => { const t = typeOf(d[P.cfg + Number(n) - 1]); return t ? `${ABBR[t.f].padEnd(3)}${n}` : `${a}${n}`; })]);
  const out = [];
  if (b >= 1 && b <= 8) {
    const t = typeOf(d[P.cfg + b - 1]);
    if (t) t.pages.forEach((pg, i) => out.push([i, pg.mod || pageLabel(pg)]));
  }
  if (b >= 1 && b <= 10) {
    const dest = b <= 8 ? b - 1 : b - 1;
    for (const r of readRoutes(d)) if (Math.floor(r.cell / 34) === dest) out.push([64 + (r.cell % 34), `${sourceName(d, r.cell % 34)} LEVEL`]);
  }
  return out;
}
function modParams(m) {
  const o = P.mods + 4 * m;
  const g = `MOD ${m + 1}`;
  return [
    { key: `m${m}s`, group: g, label: `MOD ${m + 1} SOURCE`, offset: o, options: opt(MOD_SOURCES), send: sendProgram, after: afterProgram, sendKey: 'program', help: 'What drives the modulation: PITCH BEND, AFTERTOUCH, NOTE NUMBER, NOTE VELOCITY, CONTROLLER 000-125, LOCAL GENERATOR 1 / 2' },
    { key: `m${m}b`, group: g, label: `MOD ${m + 1} TO (block)`, offset: o + 1, min: 0, max: 11, relayout: true, send: sendProgram, after: afterProgram, sendKey: 'program',
      help: 'Where the modulation goes: a block, OUT L, OUT R or MIX (MOD x TO, the field before the dash). 0 is only stored in a blank memory: the unit takes it as BLOCK 1 with AMPLITUDE 0',
      dynamic: (d) => ({ options: [[0, '0 (taken as BLOCK 1, no amplitude)'], ...MOD_BLOCKS.map((s, i) => [i + 1, i < 8 ? destName(d, i) : s])] }) },
    { key: `m${m}p`, group: g, label: `MOD ${m + 1} TO (parameter)`, offset: o + 2, min: 0, max: 255, send: sendProgram, after: afterProgram, sendKey: 'program',
      help: 'What the modulation changes: one of the block\'s own parameters, the level of a route into the block or output, or a MIX level',
      dynamic: (d) => { const list = modTargets(d, d[o + 1]); const v = d[o + 2]; return { options: list.some(([x]) => x === v) ? list : [...list, [v, `${v} (not a target here)`]] }; } },
    { key: `m${m}a`, group: g, label: `MOD ${m + 1} AMPLITUDE`, offset: o + 3, signed: true, options: (() => { const t = expandTexts(MOD_AMOUNT.t); return t.map((s, i) => [MOD_AMOUNT.min + i, s]); })(), send: sendProgram, after: afterProgram, sendKey: 'program', help: 'How far and which way the modulation moves the target: -99 to +99' },
  ];
}
function genParams(k) {
  const o = P.gens + 10 * k;
  const g = `GEN ${k + 1}`;
  const maxPages = Math.max(...GENS.map((x) => x.pages.length));
  const params = [{ key: `g${k}t`, group: g, label: `GEN ${k + 1} TYPE`, offset: o, options: GENS.map((x, i) => [i, x.name]), relayout: true, send: sendProgram, after: afterProgram, sendKey: 'program',
    help: 'The generator type. The types share the same memory, so a new type starts from what the previous one left there' }];
  for (let i = 1; i < maxPages; i++) {
    params.push({ key: `g${k}p${i}`, group: g, label: `Page ${i}`, offset: 0, size: SIZE, min: -128, max: 255, send: sendProgram, after: afterProgram, sendKey: 'program',
      dynamic: (d) => { const pg = GENS[d[o]]?.pages[i]; return pg ? { label: `${pg.label}`, options: optionsOf(pg), help: `"${pg.screen.trimEnd()}"` } : { hidden: true }; },
      get: (d) => { const pg = GENS[d[o]]?.pages[i]; return pg ? readPage(d, o, pg) : 0; },
      set: (d, v) => { const pg = GENS[d[o]]?.pages[i]; if (pg) writePage(d, o, pg, v); } });
  }
  return params;
}
const NONE = 0xffff;
function routeParams() {
  const params = [];
  for (let i = 0; i < MAX_ROUTES; i++) {
    params.push({ key: `r${i}c`, group: 'ROUTES', label: `Route ${i + 1}`, offset: 0, size: SIZE, min: 0, max: NONE, relayout: true, send: sendProgram, after: afterProgram, sendKey: 'program',
      dynamic: (d) => {
        const rs = readRoutes(d);
        if (i > rs.length) return { hidden: true };
        const cells = [];
        for (let r = 0; r < 10; r++) for (let c = 0; c < 34; c++) if (destValid(d, r) && sourceValid(d, c)) cells.push([cellOf(r, c), `${sourceName(d, c)} → ${destName(d, r)}`]);
        return { options: [[NONE, i === rs.length ? '(add a route)' : '(delete)'], ...cells], help: 'ADD ROUTE / DELETE ROUTE: the source and where it goes (a block\'s input or an output); stored in matrix order' };
      },
      get: (d) => readRoutes(d)[i]?.cell ?? NONE,
      set: (d, v) => {
        const rs = readRoutes(d);
        if (v === NONE) rs.splice(i, 1);
        else if (i < rs.length) rs[i] = { cell: v, level: rs[i].level };
        else rs.push({ cell: v, level: 58 });
        writeRoutes(d, rs);
      } });
    params.push({ key: `r${i}l`, group: 'ROUTES', label: `Route ${i + 1} LEVEL`, offset: 0, size: SIZE, min: 0, max: 58, options: opt(ROUTE_LEVELS), send: sendProgram, after: afterProgram, sendKey: 'program',
      dynamic: (d) => (i < readRoutes(d).length ? { help: `LEVEL FROM: ${sourceName(d, readRoutes(d)[i].cell % 34)} (0 OFF, 1-58 -48.0 dB to +0.0 dB)` } : { hidden: true }),
      get: (d) => readRoutes(d)[i]?.level ?? 0,
      set: (d, v) => { const rs = readRoutes(d); if (rs[i]) { rs[i].level = v; writeRoutes(d, rs); } } });
  }
  return params;
}
export const programParams = [
  ...Array.from({ length: N_BLOCKS }, (_, k) => blockParams(k)).flat(),
  ...levelParams(),
  ...Array.from({ length: 8 }, (_, m) => modParams(m)).flat(),
  ...genParams(0), ...genParams(1),
  ...routeParams(),
  { key: 'preset', group: 'Name', label: 'Preset', offset: 0, size: SIZE, options: [], hidden: true, relayout: true, send: sendProgram, after: afterProgram, sendKey: 'program',
    help: 'Loads a preset read from the unit into the editor (the gallery uses it); the value shows the preset the program equals',
    dynamic: () => ({ options: PRESET_NAMES.map((n, i) => [i, `Preset${pad2(i)} ${n}`]).filter(([i]) => presets.get(i)) }),
    get: (d) => PRESET_NAMES.findIndex((_, n) => presets.get(n)?.every((b, k) => b === d[k])),
    set: (d, v) => { const p = presets.get(v); if (p) d.set(p); } },
  ...Array.from({ length: NAME_LEN }, (_, i) => ({ key: `name${i}`, group: 'Name', label: `Name ${i + 1}`, offset: P.name + i, min: 0x20, max: 0x7f, kind: 'char', hidden: true, send: sendProgram, after: afterProgram, sendKey: 'program' })),
];

// ------------------------------------------------------------------ globals and the program table
// System object: the 14 bytes of the global dump (07) then the MIDI program table, two bytes per entry
// (program 0-299 high byte first).
export const SYS_SIZE = 14 + 256;
export const TABLE_AT = 14;
const GLOBAL_ORDER = [0xf0, 0xf2, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8, 0xf9, 0xfa, 0xfb, 0xfc, 0xfd, 0xfe]; // byte 13: F3 bit 0 << 1 | F1 bit 0
export const globalsMessage = (s) => [...HEAD, OP.globals, ...pack7(s.slice(0, 14)), 0xf7];
export function tableMessage(s) {
  const body = [];
  for (let i = 0; i < 128; i++) {
    const v = ((s[TABLE_AT + 2 * i] << 8) | s[TABLE_AT + 2 * i + 1]) & 0x1ff;
    body.push(v & 0x7f, ((v >> 7) & 1) | (((v >> 8) & 1) << 1));
  }
  return [...HEAD, OP.table, ...body, 0xf7];
}
export function initialSystem() {
  const s = new Uint8Array(SYS_SIZE);
  s.set([6, 0, 0x2b, 0, 0, 0, 1, 2, 1, 2, 0, 0, 0, 2]); // the first power-up (1958): contrast 6, footswitch Preset00 TO User1-99 (0x12B: bit 8 in byte 13)
  return s;
}
function applySystem(s, raw) {
  if (!isQv2(raw)) return false;
  if (op(raw) === OP.globals) { s.set(unpack7(raw.slice(6, raw.length - 1), 14)); return true; }
  if (op(raw) === OP.table && raw.length >= 6 + 256 + 1) {
    for (let i = 0; i < 128; i++) {
      const a = raw[6 + 2 * i];
      const b = raw[7 + 2 * i];
      const v = (a & 0x7f) | ((b & 1) << 7) | (((b >> 1) & 1) << 8);
      s[TABLE_AT + 2 * i] = v >> 8;
      s[TABLE_AT + 2 * i + 1] = v & 0xff;
    }
    return true;
  }
  return false;
}
const gpage = (g, p = 0) => GLOBAL_PAGES.find((x) => x.g === g && x.p === p);
/** What the unit makes of the GLOBAL pages it takes (07 runs every GLOBAL page's own routine, B601): the OPTICAL
 * DATA input sets the clock to OPTICAL, which needs that input (else INTERNAL); DIGITAL OUTPUT MODE THRU needs the
 * optical input (else NORMAL); OUT L never equals OUT R (it moves to R + 1, below R at 8). Returns the bytes changed. */
export function fitGlobals(s) {
  let n = 0;
  const put = (i, v) => { if (s[i] !== v) { s[i] = v; n++; } };
  const optical = s[4] === 1;
  if (optical) put(5, 1); else if (s[5] === 1) put(5, 0);
  if (!optical && s[10]) put(10, 0);
  if (s[8] === s[9]) put(8, s[9] < 8 ? s[9] + 1 : s[9] - 1);
  return n;
}
const globalAt = (addr) => (addr === 0xf1 || addr === 0xf3 ? -1 : GLOBAL_ORDER.indexOf(addr));
function globalParam(pg, key) {
  const gi = globalAt(pg.off);
  const base = { key, section: 'settings', group: 'GLOBAL', label: pg.label || 'GLOBAL', sendKey: 'globals', send: (_v, ctx, s) => globalsMessage(s),
    after: (s) => (fitGlobals(s) ? 'The unit keeps the GLOBAL pages consistent: the clock follows the input, THRU needs the optical input, OUT L differs from OUT R.' : null),
    help: `"${(pg.screen || '').trimEnd()}"` };
  if (pg.w) {
    // FOOTSWITCH range ends: high bit in byte 13 (F1 -> bit 0, F3 -> bit 1), low byte F2 / F4
    const lo = GLOBAL_ORDER.indexOf(pg.off + 1);
    const bit = pg.off === 0xf1 ? 0 : 1;
    return { ...base, offset: 0, size: 14, min: 0, max: 299, options: PROGRAM_NAMES.map((n, i) => [i, n]),
      get: (s) => (((s[13] >> bit) & 1) << 8) | s[lo], set: (s, v) => { s[lo] = v & 0xff; s[13] = (s[13] & ~(1 << bit)) | (((v >> 8) & 1) << bit); } };
  }
  return { ...base, offset: gi, options: optionsOf(pg) };
}
export const systemParams = [
  ...GLOBAL_PAGES.map((pg, i) => globalParam(pg, `gl${i}`)),
  ...Array.from({ length: 128 }, (_, i) => ({
    key: `t${i}`, section: 'settings', group: 'PROGRAM TABLE', label: `${String(i).padStart(3, '0')} =`, offset: TABLE_AT + 2 * i, size: 2, min: 0, max: 299,
    options: PROGRAM_NAMES.map((n, k) => [k, n]), sendKey: 'table', send: (_v, ctx, s) => tableMessage(s),
    help: 'MIDI PROGRAM TABLE (MIDI page; used with MIDI PROGRAM CHANGE: TABLE)',
  })),
];

// ------------------------------------------------------------------ simulator
function simulate() {
  const st = {
    edit: demoProgram(0), users: Array.from({ length: 200 }, () => initProgram()), system: initialSystem(), bypass: 0,
    sysexOn: true, edits: [], display: '',
  };
  const dump = (n) => programMessage(n, n === EDIT_BUFFER ? st.edit : st.users[n]);
  return {
    state: st,
    handle(d) {
      if ((d[0] & 0xf0) === 0xc0) { const at = TABLE_AT + 2 * d[1], n = (st.system[at] << 8) | st.system[at + 1]; st.edit = n < 100 ? demoProgram(n) : Uint8Array.from(st.users[n - 100]); return []; } // MIDI PROGRAM CHANGE: TABLE
      if (!isQv2(d) || !st.sysexOn) return d[0] === 0xf0 ? [] : null;
      const o = op(d);
      if (o === OP.request || o === OP.request1) {
        const k = d[6];
        if (k === WIRE_EDIT) return [Uint8Array.from(dump(EDIT_BUFFER))];
        if (o === OP.request && k > WIRE_EDIT) return [...st.users.map((_, i) => Uint8Array.from(dump(i))), Uint8Array.from(globalsMessage(st.system)), Uint8Array.from(tableMessage(st.system))];
        return k < 100 ? [Uint8Array.from(dump(k + (o === OP.request1 ? 100 : 0)))] : [];
      }
      if (o === OP.program || o === OP.program1) {
        const p = parseProgram(d);
        if (!p) return [];
        if (p.n === EDIT_BUFFER) {
          const r = dspRefusal(p.data);
          if (r) return [Uint8Array.from([...HEAD, OP.refused, r, 0xf7])];
          st.edit = p.data;
          unitLoad(st.edit);
          st.bypass = st.edit[P.bypass];
        }
        else st.users[p.n] = p.data;
        return [];
      }
      if (o === OP.edit) {
        const [f, block, g, p] = Array.from(d.slice(6, 10));
        const raw = unpack7(d.slice(10, 13), 2);
        const v = raw[0] | (raw[1] << 8);
        st.edits.push({ f, block, g, p, v });
        if (f === 0) {
          const b = blockOf(st.edit, block - 1);
          const pg = b?.type.pages.find((x) => x.g === g - 1 && x.p === p - 1 && !x.stub);
          if (pg) writePage(st.edit, b.off, pg, pg.min < 0 ? s16(v) : v);
        } else if (f === 1) {
          const i = g === 1 ? 1 + 2 * (block - 1) : g === 2 ? 0 : 17;
          st.edit[P.levels + i] = Math.max(0, Math.min(100, v));
        }
        return [];
      }
      if (o === OP.globalsReq) return [Uint8Array.from(globalsMessage(st.system))];
      if (o === OP.tableReq) return [Uint8Array.from(tableMessage(st.system))];
      if (o === OP.globals || o === OP.table) { applySystem(st.system, d); fitGlobals(st.system); return []; }
      if (o === OP.bypassReq) return [Uint8Array.from(bypassMessage(st.bypass))];
      if (o === OP.bypass) { st.bypass = ((d[6] << 1) | (d[7] >> 6)) & 0xff; st.edit[P.bypass] = st.bypass; return []; }
      return [];
    },
  };
}

/** The time the unit needs after a message before the next (ms from its start, besides minGap; measured in the emulated
 * firmware: an EDIT page up to 108 ms, MIX LEVEL TO 67, DIRECT / MASTER 168, GLOBAL 163, a program into the edit
 * buffer up to 315 after its 96 ms on the cable): its 1 KB receive ring would fill otherwise ("MIDI INPUT BUFFER
 * OVERFLOW"). A store into a memory only needs its own time on the cable. */
export function gapAfter(bytes) {
  if (!isQv2(bytes)) return 0;
  const o = bytes[5];
  if (o === OP.edit) return bytes[6] === 1 && bytes[8] === 1 ? 20 : bytes[6] === 1 ? 120 : 60;
  if ((o === OP.program && bytes[6] === WIRE_EDIT)) return 380;
  if (o === OP.program || o === OP.program1) return 40;
  if (o === OP.globals) return 120;
  if (o === OP.table) return 30;
  return 0;
}

// ------------------------------------------------------------------ monitor, library
function describe(raw) {
  if (!isQv2(raw)) return null;
  const o = op(raw);
  const p = parseProgram(raw);
  if (p) return `Quadraverb 2 program ${p.n === EDIT_BUFFER ? 'edit buffer' : `User ${userLabel(p.n)}`} "${nameOf(p.data)}"`;
  if (o === OP.request) return raw[6] === WIRE_EDIT ? 'Quadraverb 2 edit buffer request' : raw[6] > WIRE_EDIT ? 'Quadraverb 2 request: everything' : `Quadraverb 2 request: User 0-${pad2(raw[6])}`;
  if (o === OP.request1) return `Quadraverb 2 request: User 1-${pad2(raw[6])}`;
  if (o === OP.edit) return `Quadraverb 2 page value (${['EDIT', 'MIX', 'GLOBAL', 'CONFIG'][raw[6]] ?? raw[6]} block ${raw[7]} page ${raw[8]}.${raw[9]})`;
  if (o === OP.globals) return 'Quadraverb 2 global data';
  if (o === OP.globalsReq) return 'Quadraverb 2 global data request';
  if (o === OP.table) return 'Quadraverb 2 MIDI program table';
  if (o === OP.tableReq) return 'Quadraverb 2 program table request';
  if (o === OP.bypass) return 'Quadraverb 2 block bypass';
  if (o === OP.bypassReq) return 'Quadraverb 2 block bypass request';
  if (o === OP.refused) return `Quadraverb 2 could not run a program or change: ${REFUSALS[raw[6]] ?? raw[6]}`;
  return `Quadraverb 2 message ${o.toString(16)}h`;
}
function libraryItems(msgs) {
  const items = [];
  const sys = initialSystem();
  let sysMsgs = [];
  for (const m of msgs) {
    const p = parseProgram(m);
    if (p) items.push({ key: `p${items.length}`, label: p.n === EDIT_BUFFER ? 'Edit buffer' : `User ${userLabel(p.n)}`, name: nameOf(p.data), object: 'effect', data: p.data, msgs: [m] });
    else if (applySystem(sys, m)) sysMsgs.push(m);
    else items.push({ key: `x${items.length}`, label: describe(m) || 'Other message', name: '', object: null, msgs: [m] });
  }
  if (sysMsgs.length) items.push({ key: 'system', label: 'Globals and program table', name: '', object: 'system', data: sys, msgs: sysMsgs });
  return items;
}

// ------------------------------------------------------------------ Head Library translator
// toCommon: the first reverb block (DECAY over its range, PREDELAY, its LEVEL TO L/R), the first delay
// (its first delay time over 1500 ms, FEEDBACK), the first chorus / flange / phasor / lezlie (SPEED, DEPTH)
// become effects.*; values on 0..1 of their page's range. The program goes in extra (family
// 'alesis-quadraverb2'), so Quadraverb 2 -> Quadraverb 2 is exact. fromCommon: the same family loads the
// bytes; anything else starts from a program with one block for each effect of the sound and sets what maps.
const FAMILY = 'alesis-quadraverb2';
const frac = (pg, v) => { const r = pageValues(pg); const i = r.index.get(v); return r.raws.length > 1 && i !== undefined ? i / (r.raws.length - 1) : Math.max(0, Math.min(1, (v - pg.min) / ((pg.max - pg.min) || 1))); };
const findPg = (type, re) => type.pages.find((pg) => !pg.stub && re.test(`${pg.label || ''} ${pg.mod || ''}`));
function toCommon(d) {
  const effects = {};
  const lay = layout(d);
  const lvl = (k) => d[P.levels + 1 + 2 * k] / 100;
  for (const b of lay.blocks) {
    const t = b.type;
    const get = (pg) => (pg ? readPage(d, b.off, pg) : 0);
    if (t.f === 4 && !effects.reverb) {
      const dec = findPg(t, /^DECAY|REVERSE TIME|GATE TIME/);
      const pre = findPg(t, /PREDELAY/);
      effects.reverb = { type: t.name, time: dec ? frac(dec, get(dec)) : 0.5, level: lvl(b.k) };
      if (pre) effects.reverb.preDelay = frac(pre, get(pre));
    } else if (t.f === 3 && !effects.delay && t.t !== 6) {
      const tm = findPg(t, /DELAY TIME|^DELAY|L DLY|TAP 1 DELAY/);
      const fb = findPg(t, /FEEDBACK/);
      effects.delay = { type: t.name, time: tm ? Math.min(1, get(tm) / (tm.max > 3000 ? 15000 : 1500)) : 0.3, level: lvl(b.k) };
      if (fb) effects.delay.feedback = frac(fb, get(fb));
    } else if (t.f === 2 && !effects.modulation && /CHORUS|FLANG|PHASOR|LEZLIE/.test(t.name)) {
      const sp = findPg(t, /SPEED/);
      const dp = findPg(t, /DEPTH/);
      const m = { type: t.name, rate: sp ? frac(sp, get(sp)) : 0.5, depth: dp ? frac(dp, get(dp)) : 0.5, level: lvl(b.k) };
      effects.modulation = m;
      if (/CHORUS/.test(t.name)) effects.chorus = { ...m };
    }
  }
  return { model: 1, kind: 'effect', effects, extra: { family: FAMILY, model: 'alesis-quadraverb2', blocks: lay.blocks.map((b) => `${ABBR[b.type.f]} ${b.k + 1} ${b.type.name}`), data: Array.from(d), match: hashBytes(d) } };
}
function fromCommon(c, base) {
  const r = emptyReport();
  const x = c?.extra;
  if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) {
    r.mapped.push('Program (exact)');
    return { data: Uint8Array.from(x.data), report: tidy(r) };
  }
  const fx = c?.effects || {};
  const on = (e) => e && (e.level ?? 1) > 0;
  const want = { 4: on(fx.reverb), 3: on(fx.delay), 2: on(fx.modulation) || on(fx.chorus) };
  if (!want[4] && !want[3] && !want[2]) {
    r.dropped.push('No effect in the source sound: the program keeps its blocks and settings');
    return { data: Uint8Array.from(base || initProgram()), report: tidy(r) };
  }
  const kind = [fx.reverb, fx.modulation || fx.chorus].map((e) => String(e?.type || ''));
  const cfgs = [];
  if (want[2]) cfgs.push(/FLANG/i.test(kind[1]) ? 0x44 : /PHAS/i.test(kind[1]) ? 0x45 : /LE[SZ]L|ROTA/i.test(kind[1]) ? 0x46 : 0x41);
  if (want[3]) cfgs.push(0x61);
  if (want[4]) cfgs.push(/PLATE/i.test(kind[0]) ? 0x83 : /ROOM/i.test(kind[0]) ? 0x81 : 0x82);
  const d = startProgram(cfgs, nameOf(base || initProgram()));
  r.approximated.push(`Starting from ${layout(d).blocks.map((b) => b.type.name.replace(/ +/g, ' ')).join(', ')} with the unit's own defaults`);
  for (const b of layout(d).blocks) {
    const t = b.type;
    const set = (pg, v, what) => { if (!pg || v === undefined || v === null || Number.isNaN(v)) return; const rr = pageValues(pg); const i = Math.round(Math.max(0, Math.min(1, v)) * (rr.raws.length - 1)); writePage(d, b.off, pg, rr.raws[i]); r.approximated.push(what); };
    if (t.f === 4 && fx.reverb) { set(findPg(t, /^DECAY/), fx.reverb.time, 'Reverb time → DECAY'); set(findPg(t, /PREDELAY/), fx.reverb.preDelay, 'Reverb pre-delay → PREDELAY'); }
    if (t.f === 3 && fx.delay) { set(findPg(t, /FEEDBACK/), fx.delay.feedback, 'Delay feedback → FEEDBACK'); }
    const m = fx.modulation || fx.chorus;
    if (t.f === 2 && m) { set(findPg(t, /SPEED/), m.rate, 'Modulation rate → SPEED'); set(findPg(t, /DEPTH/), m.depth, 'Modulation depth → DEPTH'); }
  }
  for (const k of Object.keys(fx)) if (!['reverb', 'delay', 'modulation', 'chorus'].includes(k)) r.dropped.push(`Effect ${k}`);
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ block diagram gallery
/** A preset's blocks in block order, two to a row (fx-blocks.js: readable in a gallery tile). */
function drawProgram({ value }) {
  return blockChain(layout(presets.get(value) || initProgram()).blocks.map((b) => ({ label: `${ABBR[b.type.f]} ${b.k + 1}`, sub: b.type.name.replace(/\s+/g, ' ') })));
}

// ------------------------------------------------------------------ definition
const isOp = (o) => (raw) => isQv2(raw) && op(raw) === o;
const readProgram = (api, n) => api.request(requestMessage(n), (r) => parseProgram(r)?.n === n, (r) => parseProgram(r).data);
async function readSystem(api) {
  const s = initialSystem();
  await api.request([...HEAD, OP.globalsReq, 0xf7], isOp(OP.globals), (r) => applySystem(s, r));
  await api.request([...HEAD, OP.tableReq, 0xf7], isOp(OP.table), (r) => applySystem(s, r));
  return s;
}
/** Preset n: the unit recalls it on a program change, through the MIDI program table (whose entry n points to the preset for
 * the moment), and its edit buffer is read. A program with a name of our own goes out first, to tell whether it did. */
async function readPreset(api, n) {
  const before = await readProgram(api, EDIT_BUFFER), s = await readSystem(api), turned = Uint8Array.from(s), mark = initProgram();
  const at = TABLE_AT + 2 * n;
  turned[at] = 0; turned[at + 1] = n; setName(mark, '...');
  const swap = s[at] !== 0 || s[at + 1] !== n;
  if (swap) await api.send(tableMessage(turned));
  let d;
  try {
    await api.send(programMessage(EDIT_BUFFER, mark));
    await api.send([0xc0 | ((api.ctx?.channel ?? 0) & 15), n]);
    d = await readProgram(api, EDIT_BUFFER);
  } finally { if (swap) await api.send(tableMessage(s)); }
  if (nameOf(d) !== PRESET_NAMES[n]) {
    await api.send(programMessage(EDIT_BUFFER, before));
    throw new Error('The Quadraverb 2 did not select the preset. Set MIDI PROGRAM CHANGE to TABLE on its MIDI page, and its MIDI channel to the one of the editor.');
  }
  return d;
}
export const presets = unitPresets({ id: FAMILY, unit: 'Quadraverb 2', what: 'presets', count: N_PRESETS, size: SIZE, read: readPreset });
const blockLayout = Array.from({ length: N_BLOCKS }, (_, k) => ({ group: `Block ${k + 1}` }));
const def = {
  unitSetup: [
    { name: 'SYSTEM EXCLUSIVE RECEIVE', value: 'ON', where: 'MIDI page', need: 'everything this editor reads and sends.', required: true },
    { name: 'MIDI PROGRAM CHANGE', value: 'TABLE', where: 'MIDI page', need: 'reading the built-in presets.', required: true },
  ],
  coverage: 'Edits the Quadraverb 2\'s programs: the eight blocks (function, type and every EDIT page of all 53 types, each value shown as the display shows it), the MIX levels, MOD 1-8, GEN 1 / 2, the routes, the name and the bypass states; reads the 100 presets from the unit; and edits the GLOBAL pages and the MIDI program table. EDIT and MIX page changes and bypass are sent at once; other changes send the whole program. Changes the unit cannot run (too much effect memory, LFOs or a block combination it refuses) are refused as on the unit. Checked against the unit\'s own firmware in an emulator, not on hardware.',
  sysex: { manufacturer: [0x00, 0x00, 0x0e], model: 0x0f },
  minGap: 60,
  gapAfter,
  describe,
  recognise: isQv2,
  isOwn: isQv2,
  isRequest: (raw) => isQv2(raw) && [OP.request, OP.request1, OP.globalsReq, OP.tableReq, OP.bypassReq].includes(op(raw)),
  simulate,
  libraryItems,
  objects: [
    {
      key: 'effect', page: 'Program', icon: '◆', label: 'Program', size: SIZE,
      init: () => startProgram([0x82]),
      request: () => requestMessage(EDIT_BUFFER),
      match: (raw) => parseProgram(raw)?.n === EDIT_BUFFER,
      decode: (raw, ctx) => { if (ctx?.data) REFUSED.delete(ctx.data); return parseProgram(raw).data; },
      // the unit sends 0F when its BYPASS key changes a block, 0A when it could not run a program sent to it (it then
      // plays the program it had recalled again)
      receive: (raw, data, ctx) => {
        if (isOp(OP.bypass)(raw) && raw.length >= 9) { const d = Uint8Array.from(data); d[P.bypass] = ((raw[6] << 1) | (raw[7] >> 6)) & 0xff; return d; }
        if (isOp(OP.refused)(raw) && ctx?.data) { REFUSED.set(ctx.data, raw[6]); return Uint8Array.from(data); }
        return null;
      },
      warning: (ctx) => (ctx?.data && REFUSED.has(ctx.data) ? `The Quadraverb 2 could not run the program sent to it (${REFUSALS[REFUSED.get(ctx.data)] ?? REFUSED.get(ctx.data)}) and went back to the program it had recalled. Read the program from the unit before editing on.` : null),
      params: programParams,
      name: nameOf,
      setName,
      // the name as one text box (generic/namefield.js): 14 characters 20h-7Fh (EDIT NAME), as the LCD (HD44780 with
      // custom characters) shows them; sent with the whole program, as the name characters are
      nameField: {
        ...byteName({ at: P.name, length: NAME_LEN, map: LCD_A00 }), chars: charRange(32, 127, LCD_A00),
        keys: Array.from({ length: NAME_LEN }, (_, i) => `name${i}`),
        help: 'ASCII as the LCD shows it (¥ for \\, → and ← for ~ and DEL); sent with the whole program',
        send: (d) => programMessage(EDIT_BUFFER, d),
      },
      category: () => 'none',
      patchKinds: ['effect'],
      toCommon,
      fromCommon,
      cols: 3,
      layout: [...blockLayout, { group: 'MIX' }, ...Array.from({ length: 8 }, (_, m) => ({ group: `MOD ${m + 1}` })), { group: 'GEN 1' }, { group: 'GEN 2' }, { group: 'ROUTES', wide: true }],
      note: 'The program the unit is playing. EDIT and MIX page changes and bypass are sent at once, as if made on the unit; other changes (blocks, MODs, generators, routes, name) send the whole program, which takes the unit about half a second. SYSTEM EXCLUSIVE RECEIVE must be ON (MIDI page). Press STORE on the unit to keep it, or use the slot list.',
      sendAll: { label: 'Send to edit buffer', title: 'Send the whole program to the unit to play; nothing is stored', build: (data) => programMessage(EDIT_BUFFER, data) },
      // the Generator page (queue row 62): parts as the cards (each block with its type, MIX, MODs, GENs, ROUTES, the
      // name); the block types made first, then their pages; "Same block types only": a block's pages only from a
      // sound whose block has the same type, MODs and routes only from one with the same eight types; the whole
      // program to the edit buffer, then EDIT / MIX page changes when quicker (a whole program takes the unit 0.5 s)
      generator: fxGenerator({
        params: programParams, layout: [...blockLayout, { group: 'MIX' }, ...Array.from({ length: 8 }, (_, m) => ({ group: `MOD ${m + 1}` })), { group: 'GEN 1' }, { group: 'GEN 2' }, { group: 'ROUTES' }],
        alg: Array.from({ length: 8 }, (_, k) => `b${k}cfg`), label: 'Block types', algPart: false,
        algOf: (d, p) => { const k = /^b(\d)p\d+$/.exec(p?.key || '')?.[1]; return k != null ? String(d[P.cfg + Number(k)]) : Array.from(d.subarray(P.cfg, P.cfg + 8)).join(','); },
        shorter: 'time',
      }),
      toSyx: (data) => programMessage(EDIT_BUFFER, data),
      fromSyx: (msgs) => { const p = msgs.map(parseProgram).find(Boolean); return p ? p.data : null; },
      actions: [
        { label: 'Init program', title: 'The program a user memory holds after the unit is initialised: no blocks, INPUT -> OUT', run: (api) => api.setData(initProgram()) },
        { label: 'Read all presets', title: 'Reads the 100 built-in presets from the unit, about three minutes. Each is read once and kept in the Branch Library; the Presets page then shows their blocks.', run: async (api) => {
          const g = api.g;
          try { await presets.all(api, (n, total) => g?.setBusy?.(1, `Reading preset ${n} of ${total}`)); } finally { g?.setBusy?.(0); }
          g?.emit?.('object', 'effect');
        } },
      ],
      galleries: [{
        key: 'presets', page: 'Presets', icon: '▦',
        note: 'The built-in presets read from the unit so far, and their blocks. Read all presets on the Program page reads the rest.',
        param: 'preset',
        label: (v) => `Preset${pad2(v)} ${PRESET_NAMES[v]}`,
        draw: drawProgram,
      }],
      slots: {
        label: 'Programs', banks: [[0, 'User 0'], [1, 'User 1'], [2, 'Preset (ROM)']],
        count: () => 100,
        slotLabel: (bank, i) => (bank === 2 ? `Preset${pad2(i)}` : `${bank}-${pad2(i)}`),
        note: (bank) => (bank === 2 ? 'Edit reads the preset from the unit, which has to be connected. The Quadraverb 2 selects it for that, so store your changes first. MIDI PROGRAM CHANGE must be TABLE on its MIDI page. Each preset is read once and kept in the Branch Library.' : 'Edit reads the program from the unit; Play sends it to the unit to play; Store sends it into this memory (the program the unit plays does not change).'),
        names: (bank) => (bank === 2 ? PRESET_NAMES : null),
        writable: (bank) => bank !== 2,
        name: nameOf,
        // Play sends the program to the edit buffer: a program change only recalls within the bank the unit is in
        // (MIDI PROGRAM CHANGE ON) or through the table (TABLE), and does nothing while it is OFF (the reset state)
        play: async (api, bank, i) => { const d = bank === 2 ? await presets.fetch(api, i) : await readProgram(api, bank * 100 + i); unitLoad(d); await api.send(programMessage(EDIT_BUFFER, d)); },
        fetch: async (api, bank, i) => (bank === 2 ? presets.fetch(api, i) : readProgram(api, bank * 100 + i)),
        store: (bank, i, ctx, data) => [programMessage(bank * 100 + i, data)],
      },
    },
    {
      key: 'system', page: 'Globals', icon: '⚙', label: 'Globals', size: SYS_SIZE,
      init: initialSystem,
      fetch: readSystem,
      receive: (raw, data) => { const s = Uint8Array.from(data || initialSystem()); return applySystem(s, raw) ? s : null; },
      params: systemParams,
      cols: 3,
      layout: [{ group: 'GLOBAL' }, { group: 'PROGRAM TABLE', wide: true }],
      note: 'The GLOBAL pages and the MIDI program table. MIDI CHANNEL, MIDI PROGRAM CHANGE, MIDI THRU and SYSTEM EXCLUSIVE RECEIVE cannot be set over MIDI: set them on the unit.',
      actions: [
        { label: 'Send to the Quadraverb 2', title: 'Send the GLOBAL pages and the program table', run: async (api) => {
          await api.send([globalsMessage(api.data), tableMessage(api.data)]);
          const s = Uint8Array.from(api.data);
          if (fitGlobals(s)) api.setData(s);
        } },
        { label: 'First power-up contents', run: (api) => api.setData(initialSystem()) },
      ],
      toSyx: (data) => [...globalsMessage(data), ...tableMessage(data)],
      fromSyx: (msgs) => { const s = initialSystem(); let ok = false; for (const m of msgs) ok = applySystem(s, m) || ok; return ok ? s : null; },
    },
  ],
  requests: [
    { label: 'Edit buffer', bytes: () => requestMessage(EDIT_BUFFER) },
    { label: 'User 0-00', bytes: () => requestMessage(0) },
    { label: 'Everything (200 programs, globals, table)', bytes: () => REQUEST_ALL, timeout: 30000 },
    { label: 'Globals', bytes: () => [...HEAD, OP.globalsReq, 0xf7] },
    { label: 'Program table', bytes: () => [...HEAD, OP.tableReq, 0xf7] },
  ],
  fullDump: [{ request: 'Everything (200 programs, globals, table)', timeout: 30000, quiet: 3000 }, { request: 'Edit buffer' }],
  midiNotes: [
    'SysEx F0 00 00 0E 0F has no channel or device byte: every Quadraverb 2 on the cable takes it, with SYSTEM EXCLUSIVE RECEIVE ON (MIDI page).',
    'Programs: 02 n (User 0) / 0C n (User 1), n 64h = edit buffer; 256 bytes as 293 groups of 7 bits. Requests 03 n / 0D n; 03 65h asks for everything (200 programs, globals, program table).',
    'SysEx 01 sets one page of the edit buffer as the panel does: EDIT (block parameters), MIX, GLOBAL and CONFIG pages, by block, group and page; the value is clamped to the page range.',
    'Program change: with MIDI PROGRAM CHANGE ON program n recalls program n of the bank the unit is in (Preset, User 0 or User 1; 100-127 as 0-27); TABLE maps 0-127 to any of the 300 programs; OFF (the reset state) ignores them.',
    'The unit sends 0A n when it cannot run a program or a change (1 EFFECT MEMORY IS FULL, 2 OUT OF LFOs, 4 DSP IS FULL, 8 BLOCK COMBINATION NOT ALLOWED) and 0F when its BYPASS key changes a block.',
    'Messages 05 (DSP microcode) and 06 (a DSP register) are factory functions and not offered.',
  ],
};

export default withUnitPresets(def, presets);

export const _test = { simulate, toCommon, fromCommon, describe, libraryItems, sendBlockPage, GLOBAL_ORDER, gpage };
