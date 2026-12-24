// Lexicon LXP-15 (1991 multi-effects, five algorithms): MIDI implementation taken from the v2.00 EPROM
// ("Lexicon LXP-15  Version 2.00", 1994; 64 KB, Z80, two 32 KB banks). See docs/devices/lexicon-lxp15.md.
//
// The active setup is 129 parameters (RAM A180h): 0-66 are a register, 67-128 the unit's own settings.
//   0 algorithm (1 Dly/Rvb, 2 Pch/Dly, 3 Gate, 4 Plate, 5 ChorDly), 1-26 the algorithm's parameters (each
//   algorithm reads the same bytes its own way; 14-bit values as two bytes, low 7 bits first), 27-54 four
//   patches of 7 bytes (Src, Thresh, Dest, Scale lo / hi, Offset lo / hi), 55-66 the name (12 characters).
// Every value is 7 bits. Every change on the panel is sent at once as a parameter message.
//
// SysEx F0 06 06 <fn n> ... F7 (Lexicon, LXP-15; n = MIDI channel, any with Omni):
//   0n 7D <125> cs   active setup as the unit sends it (parameters 0-124). The v2.00 receiver takes it only with a
//                    count of 81h (129 parameters, 376A), which is a status byte, so no setup dump reaches it
//                    (v1.31 sent and took 0n 7D): the editor sets the active setup with parameter messages
//   1n rr 43 <67> cs register rr (0-127); 4n 43 00 <8576> cs all 128 registers; 7n 00 02 <256> cs program map
//   2n pp vv         parameter pp = vv; 5n pp lo hi: a 14-bit parameter (low 7 bits first)
//   3n 60 / 61 rr / 62 pp / 65 pp / 64 / 66   requests: active setup, register, parameter (2n or 5n form),
//                    all registers, program map
//   6n 70 rr         store the active setup into register rr; 6n 71 rr: load register rr
// cs = the sum of the data bytes AND 7Fh. Receiver 3687 (bank A), dispatcher 04A5, sender 2BC5.

import { FIRMWARE, ALGS, SYS, TABLES, PRESETS, MAPVALS, SETTINGS0, PARAM_NAMES } from './lexicon-lxp15-fw.js';
import { TABLES as PATCH_TABLES, DEST as PATCH_DEST } from './lexicon-lxp15-patch.js';
import { emptyReport } from '../../core/mainlib/common.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { LCD_A00, byteName, charRange, changedAt } from '../generic/namefield.js';
import { fxGenerator } from './fx-generator.js';
import { neutralIndex } from './neutral-values.js';
import { unitPresets, withUnitPresets } from './unit-presets.js';

export { FIRMWARE, ALGS, SYS, PRESETS, MAPVALS, PARAM_NAMES };
const SETUP_NAMES = PARAM_NAMES;

export const SIZE = 67;            // a register, and the register part of the active setup
export const SETUP_SIZE = 125;     // the active setup as the unit sends it (0n 7D)
export const SETUP_RX = 129;       // the active setup in RAM (A180h-A200h); the v2.00 receiver's 0n count
export const MAP_SIZE = 256;
export const ALL_SIZE = 128 * SIZE;
export const NAME_AT = 55;
export const NAME_LEN = 12;
export const P = { alg: 0, setupNum: 77, preNum: 76, regNum: 75, midiChannel: 79, memProt: 82 };
export const REQ = { setup: 0x60, register: 0x61, param: 0x62, param14: 0x65, all: 0x64, map: 0x66 };

const pad3 = (n) => String(n).padStart(3, ' ');

// ------------------------------------------------------------------ text tables
const RUN_CHARS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
function field(v, width, dec, plus, zp) {
  const a = Math.abs(v);
  const ip = Math.floor(a / 10 ** dec);
  let s = zp ? String(ip).padStart(zp, '0') : String(ip);
  if (dec) s += `.${String(a % 10 ** dec).padStart(dec, '0')}`;
  if (v < 0) s = `-${s}`;
  else if ((plus === 1 && v > 0) || (plus === 2 && v >= 0)) s = `+${s}`;
  return s.padStart(width, ' ');
}
function render(tm, fields, i) {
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
const expandSegs = (segs) => segs.flatMap(([n, tm, fl]) => Array.from({ length: n }, (_, i) => render(tm, fl, i)));
/** Texts of an encoded table: every text, or the distinct texts with one run-length character each. */
export function decodeTable(enc) {
  if (enc.t) return expandSegs(enc.t);
  const d = expandSegs(enc.d);
  const out = [];
  for (let i = 0; i < d.length; i++) for (let k = RUN_CHARS.indexOf(enc.r[i]); k > 0; k--) out.push(d[i]);
  return out;
}
const TABLE_CACHE = new Map();
export function table(i) {
  let t = TABLE_CACHE.get(i);
  if (!t) { t = decodeTable(TABLES[i]); TABLE_CACHE.set(i, t); }
  return t;
}
/** The text the unit shows for value v of item it (null when v is out of its range). */
export function itemText(it, v) {
  if (it.t == null) return null;
  const from = it.tmin ?? it.min;
  return table(it.t)[v - from] ?? null;
}

// ------------------------------------------------------------------ messages
export const isLxp = (raw) => raw?.[0] === 0xf0 && raw.length > 5 && raw[1] === 0x06 && raw[2] === 0x06;
const fn = (raw) => raw[3] >> 4;
const hdr = (f, ch = 0) => [0xf0, 0x06, 0x06, (f << 4) | (ch & 15)];
export const checksum = (data) => data.reduce((s, b) => s + (b & 0x7f), 0) & 0x7f;
const clean = (data, n) => Array.from({ length: n }, (_, i) => (data[i] ?? 0) & 0x7f);

/** Parameter message: 2n pp vv (7 bits) or 5n pp lo hi (14 bits). */
export function paramMessage(p, v, form = 1, ch = 0) {
  const u = v & 0x3fff;
  return form === 2 ? [...hdr(5, ch), p & 0x7f, u & 0x7f, (u >> 7) & 0x7f, 0xf7] : [...hdr(2, ch), p & 0x7f, u & 0x7f, 0xf7];
}
export const requestMessage = (kind, arg = null, ch = 0) => [...hdr(3, ch), kind, ...(arg == null ? [] : [arg & 0x7f]), 0xf7];
export const registerMessage = (n, data, ch = 0) => { const d = clean(data, SIZE); return [...hdr(1, ch), n & 0x7f, 0x43, ...d, checksum(d), 0xf7]; };
export const allRegistersMessage = (data, ch = 0) => { const d = clean(data, ALL_SIZE); return [...hdr(4, ch), 0x43, 0x00, ...d, checksum(d), 0xf7]; };
export const mapMessage = (data, ch = 0) => { const d = clean(data, MAP_SIZE); return [...hdr(7, ch), 0x00, 0x02, ...d, checksum(d), 0xf7]; };
/** The active setup as the unit sends it (0n 7D + parameters 0-124). */
export const setupDumpMessage = (data, ch = 0) => { const d = clean(data, SETUP_SIZE); return [...hdr(0, ch), 0x7d, ...d, checksum(d), 0xf7]; };
export const storeMessage = (n, ch = 0) => [...hdr(6, ch), 0x70, n & 0x7f, 0xf7];
/**
 * A register written by a register dump, the way it reaches register n on a v2.00 unit. The receiver keeps the register number
 * as a 16-bit word whose high byte is left from the last 14-bit parameter message (5n pp lo hi: hi), so a dump after one with
 * hi > 0 is copied to 8000h + 67 x (n + 256 hi): another register, the work RAM or nowhere (the emulator, tools/lexicon/emu).
 * Store (6n 70 n) clears that byte (as 5n with hi 0 does), and the dump that follows replaces what it stored.
 */
export const registerStoreMessages = (n, data, ch = 0) => [storeMessage(n, ch), registerMessage(n, data, ch)];
export const loadMessage = (n, ch = 0) => [...hdr(6, ch), 0x71, n & 0x7f, 0xf7];

/** {kind, ...} of a message from or for the unit, or null. kind: setup, register, all, map, param, request, store, load. */
export function parse(raw) {
  if (!isLxp(raw) || raw.at(-1) !== 0xf7) return null;
  const ch = raw[3] & 15;
  const body = (from, n) => {
    if (raw.length !== from + n + 2) return null;
    const data = Uint8Array.from(raw.subarray ? raw.subarray(from, from + n) : raw.slice(from, from + n));
    return { data, ok: checksum(data) === raw[from + n] };
  };
  switch (fn(raw)) {
    case 0: { const n = raw[4]; const b = body(5, n); return b && { kind: 'setup', ch, count: n, ...b }; }
    case 1: { const b = raw[5] === 0x43 ? body(6, SIZE) : null; return b && { kind: 'register', ch, n: raw[4], ...b }; }
    case 4: { const b = raw[4] === 0x43 && raw[5] === 0x00 ? body(6, ALL_SIZE) : null; return b && { kind: 'all', ch, ...b }; }
    case 7: { const b = raw[4] === 0x00 && raw[5] === 0x02 ? body(6, MAP_SIZE) : null; return b && { kind: 'map', ch, ...b }; }
    case 2: return raw.length === 7 ? { kind: 'param', ch, p: raw[4], v: raw[5], form: 1 } : null;
    case 5: return raw.length === 8 ? { kind: 'param', ch, p: raw[4], v: raw[5] | (raw[6] << 7), form: 2 } : null;
    case 3: return (raw[4] & 0x78) === 0x60 ? { kind: 'request', ch, req: raw[4] & 0x67, arg: raw.length > 6 ? raw[5] : null } : null;
    case 6: return raw[4] === 0x70 || raw[4] === 0x71 ? { kind: raw[4] === 0x70 ? 'store' : 'load', ch, n: raw[5] } : null;
    default: return null;
  }
}
export const isRequest = (raw) => parse(raw)?.kind === 'request';

// ------------------------------------------------------------------ registers and presets
export const algOf = (d) => d[P.alg];
export const algInfo = (d) => ALGS.find((a) => a.v === d[P.alg]) || null;
export const nameOf = (d) => String.fromCharCode(...Array.from(d.slice(NAME_AT, NAME_AT + NAME_LEN))).replace(/[^\x20-\x7e]/g, ' ').trimEnd();
/** Name as Name Edit allows it: 12 characters 20h-7Eh. */
export function setName(d, name) {
  const s = String(name).replace(/[^\x20-\x7e]/g, ' ').slice(0, NAME_LEN).padEnd(NAME_LEN, ' ');
  for (let i = 0; i < NAME_LEN; i++) d[NAME_AT + i] = s.charCodeAt(i);
}
export const PRESET_NAMES = PRESETS.map((p) => p[0]);

// ------------------------------------------------------------------ setup parameters
const ITEMS = new Map(); // key -> {alg, page, item}
function itemKey(a, it) { return `a${a}p${it.p}`; }
const get14 = (o, signed) => (d) => { const v = (d[o] & 0x7f) | ((d[o + 1] & 0x7f) << 7); return signed && v >= 8192 ? v - 16384 : v; };
const set14 = (o) => (d, v) => { const u = v & 0x3fff; d[o] = u & 0x7f; d[o + 1] = (u >> 7) & 0x7f; };
/** The values ADJUST reaches for item it, in order. */
export const valuesOf = (it) => it.vals || Array.from({ length: it.max - it.min + 1 }, (_, i) => it.min + i);
const PATCH_CACHE = new Map();
/** The text the unit shows for a patch Scale (kind 0, 0-511) or Offset (kind 1, -8192..8191) with Dest `dest` in algorithm a. */
export function patchText(a, dest, kind, v) {
  const ids = PATCH_DEST[a]?.[dest] ?? PATCH_DEST[a]?.[0x7f];
  if (!ids) return null;
  let t = PATCH_CACHE.get(ids[kind]);
  if (!t) { t = decodeTable(PATCH_TABLES[ids[kind]]); PATCH_CACHE.set(ids[kind], t); }
  return t[kind ? v + 8192 : v] ?? null;
}
function pageGroup(page) { return page >= 7 ? `Patch ${page - 6}` : `Page ${page}`; }
// The patches (27-54, 7 bytes each: Src, Thresh, Dest, Scale lo / hi, Offset lo / hi). While a patch has a Src and a Dest, the
// unit writes its output into the Offset: (source value - Thresh) x (Scale - 256) / 4 (arithmetic shift; 3174), each time that
// changes (the source moves, or Src / Thresh / Scale / Dest are set); Src Off sets the Offset to 0. The source value is the
// unit's (a MIDI controller, the LFO...), so after those edits the editor reads the Offset back (3n 65; receive takes the 5n).
export const PATCH = { first: 27, size: 7, count: 4, offset: 5 };
const patchOf = (p) => (p >= PATCH.first && p < PATCH.first + PATCH.size * PATCH.count ? Math.floor((p - PATCH.first) / PATCH.size) : -1);
const offsetOf = (k) => PATCH.first + PATCH.size * k + PATCH.offset;
function patchReadBack(p, form) {
  const k = patchOf(p);
  if (k < 0 || p - PATCH.first - PATCH.size * k >= PATCH.offset) return null; // not a patch, or the Offset itself
  return (v, ctx) => [paramMessage(p, v, form, chOf(ctx)), requestMessage(REQ.param14, offsetOf(k), chOf(ctx))];
}
function itemParam(a, page, it) {
  const key = itemKey(a, it);
  ITEMS.set(key, { a, page, it });
  const label = it.long || it.name;
  const send = patchReadBack(it.p, it.form);
  const base = {
    key, group: pageGroup(page), label, offset: it.p,
    lxp: { a, p: it.p, form: it.form },
    help: `${it.name} (PAGE ${page}, soft button ${it.soft + 1})`,
    dynamic: (d) => ({ hidden: algOf(d) !== a }),
    ...(send ? { send } : {}),
  };
  if (patchOf(it.p) >= 0 && it.p === offsetOf(patchOf(it.p))) base.help += '. While the patch has a Src and a Dest, the unit writes its output here: (source - Thresh) x (Scale - 256) / 4.';
  if (it.form === 2) Object.assign(base, { size: 2, get: get14(it.p, it.signed), set: set14(it.p) });
  // Scale and Offset are shown in the units of the patch's Dest (lexicon-lxp15-patch.js)
  const k = patchOf(it.p), rel = k >= 0 ? it.p - PATCH.first - PATCH.size * k : -1;
  if (rel === 3 || rel === PATCH.offset) {
    const destAt = PATCH.first + PATCH.size * k + 2, kind = rel === 3 ? 0 : 1;
    return { ...base, min: it.min, max: it.max, input: 'number', format: (v) => itemText(it, v) ?? String(v),
      dynamic: (d) => ({ hidden: algOf(d) !== a, format: (v) => patchText(a, d[destAt], kind, v) ?? itemText(it, v) ?? String(v) }) };
  }
  if (it.t == null) return { ...base, min: it.min, max: it.max, input: 'number' };
  const reach = valuesOf(it);
  if (reach.length <= 130) {
    const opts = reach.map((v) => [v, itemText(it, v)]);
    // a value outside the panel's range (some ROM presets hold one) is listed with the unit's text while it is there
    return { ...base, options: opts, dynamic: (d) => {
      const v = d[it.p], t = it.form === 2 || opts.some(([x]) => x === v) ? null : itemText(it, v);
      return { hidden: algOf(d) !== a, options: t == null ? opts : [...opts, [v, `${t} (not on the panel)`]] };
    } };
  }
  return { ...base, min: it.min, max: it.max, input: 'number', format: (v) => itemText(it, v) ?? String(v) };
}
const ALG_OPTIONS = ALGS.map((a) => [a.v, `${a.v} ${a.name}`]);
export const effectParams = [
  { key: 'alg', group: 'Algorithm', label: 'Algorithm', offset: P.alg, options: ALG_OPTIONS, relayout: true, lxp: { p: P.alg, form: 1 },
    help: 'PAGE 6, Algthm. Changing it keeps every other value: each algorithm reads them its own way.' },
  ...ALGS.flatMap((x) => {
    const seen = new Set(); // a parameter on two pages gets one control
    return x.pages.flatMap((pg) => pg.items.filter((it) => !it.none && !seen.has(it.p) && seen.add(it.p)).map((it) => itemParam(x.v, pg.page, it)));
  }),
  ...Array.from({ length: NAME_LEN }, (_, i) => ({ key: `name${i}`, group: 'Name', label: `Name ${i + 1}`, offset: NAME_AT + i, min: 0x20, max: 0x7e, kind: 'char', hidden: true, lxp: { p: NAME_AT + i, form: 1 } })),
];
const PARAM_BY_KEY = new Map(effectParams.map((p) => [p.key, p]));
export const paramOf = (a, p) => PARAM_BY_KEY.get(`a${a}p${p}`);
export const findItem = (a, name) => ALGS.find((x) => x.v === a)?.pages.flatMap((pg) => pg.items).find((it) => !it.none && (it.long === name || it.name === name));
/** The value of parameter p in setup d as the unit shows it. */
export function textOfParam(a, p, d) {
  const x = ITEMS.get(`a${a}p${p}`);
  if (!x) return null;
  return itemText(x.it, readParam(d, PARAM_BY_KEY.get(`a${a}p${p}`)));
}

/** Where a new setup differs from the neutral values: the filters open, the levels up. */
const START = { 'Pitch Intrvl': 24 / 36, 'High Cut Frq': 1, 'Low Cut Freq': 0, 'Input Level': 1, 'Output Level': 1 };
const STARTS = new Map();
/** A setup of our own to start from: algorithm a with neutral settings, no patches. */
export function startSetup(a, name = '') {
  let d = STARTS.get(a);
  if (!d) {
    d = new Uint8Array(SIZE);
    d[P.alg] = a;
    for (const pg of ALGS.find((x) => x.v === a).pages) for (const it of pg.items) {
      if (it.none || pg.page >= 7) continue;
      const v = valuesOf(it), at = START[it.long] ?? null;
      writeParam(d, paramOf(a, it.p), v[at === null ? neutralIndex(it.long, v.map((x) => itemText(it, x) ?? '')) : at * (v.length - 1)]);
    }
    for (let k = 0; k < PATCH.count; k++) d.set([0x7f, 0, 0x7f, 0, 2, 0, 0], PATCH.first + PATCH.size * k); // Src and Dest off, Scale 0 %
    STARTS.set(a, d);
  }
  d = d.slice();
  setName(d, name);
  return d;
}
/** What the simulated unit holds as ROM preset i: the unit's name for it, neutral settings. */
export const demoPreset = (i) => { const d = startSetup(PRESETS[i][1], PRESET_NAMES[i]); d[24] = 90 + (i % 30); return d; };
/** Where the simulator gets its ROM presets (the emulator checks and tests give it the EPROM's). */
export const demoRom = { of: demoPreset };
/** The active setup the simulator starts with: a setup of our own, and the unit's settings after its first power-up. */
export const SETUP0 = Uint8Array.from([...startSetup(1, 'DEMO'), ...SETTINGS0]);

/** The name as parameter messages (55-66, one character each). */
export const nameMessages = (d, ch = 0) => Array.from({ length: NAME_LEN }, (_, i) => paramMessage(NAME_AT + i, d[NAME_AT + i], 1, ch));

/** The parameter messages that set the register part of the active setup to d (algorithm first). */
export function editMessages(d, ch = 0) {
  const a = algOf(d);
  const out = [paramMessage(P.alg, d[P.alg], 1, ch)];
  const pairs = new Set();
  for (const pg of ALGS.find((x) => x.v === a)?.pages || []) for (const it of pg.items) if (!it.none && it.form === 2) pairs.add(it.p);
  for (let p = 1; p < SIZE; p++) {
    if (pairs.has(p)) { out.push(paramMessage(p, (d[p] & 0x7f) | ((d[p + 1] & 0x7f) << 7), 2, ch)); p++; } else out.push(paramMessage(p, d[p], 1, ch));
  }
  return out;
}

// ------------------------------------------------------------------ the unit's settings (setup 67-124)
// What the unit does itself when it takes a settings parameter (the v2.00 firmware run in an emulator, tools/lexicon/emu):
//   Preset (76) loads ROM preset n into the active setup, Setup # (77) = n, 78 = 1; Registr (75) loads register n, 77 = n,
//   78 = 0; Setup # (77) loads setup n of the kind in 78 and sets Reg # (91) = n; PreScan (74) / RegScan (73) set 71 = n and
//   72 = 1 / 0; the SysEx Transmit Param (86) / Registr (87) set 89 = n and 90 = 0 / 1 + (n >> 7); PgmChg (96) on map entry n
//   shows the entry in MapVal (94), and MapVal then writes the entry (with OFF / PRE / REG it is only stored).
//   The global patch keeps one source for each destination at 98 + Dest (28 of them; 125, for Setup -, is outside the dump):
//   Dest (84) shows that source in Source (85), and Source writes it.
const MAPVAL = 94, PGMCHG = 96, GDEST = 84, GSRC = 85, GTABLE = 98;
const sysItems = SYS.flatMap((pg) => pg.items.filter((it) => !it.none && it.p >= SIZE && it.p < SETUP_SIZE).map((it) => ({ ...it, page: pg.page })));
/** Text of a settings item for value v (from its table or the screens the panel stepped through). */
export function sysText(it, v) {
  if (it.p === MAPVAL) return MAPVALS[v] ?? null; // with PgmChg on a map entry; with OFF / PRE / REG the page shows ---
  if (it.t != null) return itemText(it, v);
  const x = it.texts?.find((t) => t[0] === v);
  return x ? x[1] : null;
}
/** The global patch Dest list of algorithm a (PAGE 13): Algthm, the algorithm's parameters 1-25 as its patch Dest shows them, Setup + / -. */
export function globalDests(a) {
  const it = findItem(a, 'Patch Dest 1') || findItem(1, 'Patch Dest 1');
  return [[0, 'Algthm'], ...Array.from({ length: 25 }, (_, i) => [i + 1, itemText(it, i + 1)]), [26, 'Setup +'], [27, 'Setup -']];
}
const w14 = (d, o) => (d[o] & 0x7f) | ((d[o + 1] & 0x7f) << 7);
const readBack = (p, v, form, ctx) => [paramMessage(p, v, form, chOf(ctx)), requestMessage(REQ.setup, null, chOf(ctx))];
// side effects the editor reproduces (after) or reads back from the unit (send: the parameter, then a setup request)
const SIDE = {
  76: { send: (v, ctx) => readBack(76, v, 1, ctx), after: (d, v) => { d[77] = v; d[78] = 1; return `The LXP-15 loads preset ${v + 1} into the active setup.`; } },
  75: { send: (v, ctx) => readBack(75, v, 1, ctx), after: (d, v) => { d[77] = v; d[78] = 0; return `The LXP-15 loads register ${v + 1} into the active setup.`; } },
  74: { after: (d, v) => { d[71] = v; d[72] = 1; } },
  73: { after: (d, v) => { d[71] = v; d[72] = 0; } },
  86: { after: (d, v) => { d[89] = v; d[90] = 0; } },
  87: { after: (d, v) => { d[89] = v & 0x7f; d[90] = 1 + (v >> 7); } },
  [PGMCHG]: { send: (v, ctx) => (v >= 3 ? readBack(PGMCHG, v, 2, ctx) : [paramMessage(PGMCHG, v, 2, chOf(ctx))]) },
  [MAPVAL]: { after: (d) => { const n = w14(d, PGMCHG) - 3; return n >= 0 ? `Map ${n + 1} changed on the LXP-15: Get the Program map page to see it.` : null; } },
  [GDEST]: { send: (v, ctx) => (GTABLE + v >= SETUP_SIZE ? readBack(GDEST, v, 1, ctx) : [paramMessage(GDEST, v, 1, chOf(ctx))]),
    after: (d, v) => { if (GTABLE + v < SETUP_SIZE) d[GSRC] = d[GTABLE + v]; } },
  [GSRC]: { after: (d, v) => { if (GTABLE + d[GDEST] < SETUP_SIZE) d[GTABLE + d[GDEST]] = v; } },
};
function sysParam(it) {
  const base = {
    key: `s${it.p}`, group: SYS_GROUPS[it.page] || `PAGE ${it.page}`, label: it.long || it.name, offset: it.p,
    lxp: { p: it.p, form: it.form },
    help: `${it.name} (PAGE ${it.page}, soft button ${it.soft + 1})`,
    ...SIDE[it.p],
  };
  if (it.form === 2) Object.assign(base, { size: 2, get: get14(it.p, false), set: set14(it.p) });
  if (it.p === GDEST) return { ...base, options: globalDests(1), dynamic: (d) => ({ options: globalDests(d[P.alg]) }), help: `${base.help}. The list follows the algorithm. Each destination keeps its own Source (below).` };
  const vals = it.p === MAPVAL ? MAPVALS.map((_, v) => v) : it.texts ? it.texts.map((t) => t[0]) : Array.from({ length: it.max - it.min + 1 }, (_, i) => it.min + i);
  if (vals.every((v) => sysText(it, v) != null) && vals.length <= 260) return { ...base, options: vals.map((v) => [v, sysText(it, v)]) };
  return { ...base, min: it.min, max: it.max, input: 'number' };
}
const SYS_GROUPS = { 0: 'Setup (PAGE 0)', 11: 'MIDI and display (PAGE 11)', 12: 'SysEx Transmit (PAGE 12)', 13: 'Program change and global patch (PAGE 13)', 15: 'Store (PAGE 15)' };
const SYS_NAMED = new Set(sysItems.map((it) => it.p).flatMap((p) => { const it = sysItems.find((x) => x.p === p); return it.form === 2 ? [p, p + 1] : [p]; }));
const SOURCE_OPTIONS = sysParam(sysItems.find((it) => it.p === GSRC)).options;
// the global patch source of each destination (98 + Dest; Dest 27 at 125 is outside the dump)
const globalSources = Array.from({ length: SETUP_SIZE - GTABLE }, (_, k) => ({
  key: `g${k}`, group: 'Global patch sources (PAGE 13)', label: `Source for ${globalDests(1)[k][1]}`, offset: GTABLE + k, options: SOURCE_OPTIONS,
  lxp: { p: GTABLE + k, form: 1 },
  dynamic: (d) => ({ label: `Source for ${globalDests(d[P.alg])[k][1]}` }),
  help: `The global patch Source while Dest is ${k} (PAGE 13: choose the Dest, then its Source). The unit keeps one for each destination.`,
}));
// the other bytes of the setup dump: working values with no page of their own (read only), named by what sets them
const OTHER = {
  71: ['Scan number (set by PreScan / RegScan)', null],
  72: ['Scan of', [[0, 'Registers (RegScan)'], [1, 'Presets (PreScan)']]],
  77: ['Setup # (the setup loaded last)', null],
  78: ['Setup # is a', [[0, 'Register'], [1, 'Preset']]],
  89: ['SysEx Transmit selection: number', null],
  90: ['SysEx Transmit selection: kind', [[0, 'Parameter'], [1, 'Register'], [2, 'All Registers (0) / Midi Map Table (1)']]],
};
export const systemParams = [
  ...sysItems.map(sysParam),
  ...globalSources,
  ...Array.from({ length: GTABLE - SIZE }, (_, i) => SIZE + i).filter((p) => !SYS_NAMED.has(p)).map((p) => {
    const [label, options] = OTHER[p] || [`Setup ${p}${SETUP_NAMES[p] ? ` (${SETUP_NAMES[p]})` : ''}`, null];
    return {
      key: `x${p}`, group: 'Other setup bytes', label, offset: p, readOnly: true, ...(options ? { options } : { min: 0, max: 127, input: 'number' }),
      help: `Sent by the unit with the active setup but on no page of its panel${SETUP_NAMES[p] ? `; the SysEx Transmit page calls it ${SETUP_NAMES[p]}` : ''}. Shown as stored.`,
    };
  }),
];

/**
 * The parameter messages that put the setup dump d (0-124) back into the unit (the v2.00 receiver takes no 0n dump), in the
 * order its own side effects need: the loads (Preset, Registr, then Setup # of the kind 78 says), the register part, then
 * the settings, each working value after the setting that changes it, Memory Protect and the MIDI channel last.
 */
export function setupMessages(d, ch = 0) {
  const one = (p) => paramMessage(p, d[p], 1, ch);
  const two = (p) => paramMessage(p, w14(d, p), 2, ch);
  return [
    one(76), one(75), one(78), one(77), // 78 (the kind Setup # loads) is stored as it comes
    ...editMessages(d, ch),
    one(91), one(73), one(74), one(71), one(72), one(86), two(87), one(89), one(90),
    two(PGMCHG), ...(w14(d, PGMCHG) < 3 ? [two(MAPVAL)] : []),
    ...Array.from({ length: SETUP_SIZE - GTABLE }, (_, k) => one(GTABLE + k)), one(GDEST), one(GSRC),
    one(67), one(68), one(69), one(70), one(80), one(81), one(83), one(92), one(93),
    one(P.memProt), one(P.midiChannel),
  ];
}

/**
 * A parameter message as the v2.00 firmware applies it to the active setup (st.setup, 129 bytes), the registers and the
 * map: the side effects above (emulator, tools/lexicon/emu). Returns true when it loaded a setup.
 */
export function unitParam(st, p, v, form = 1) {
  const s = st.setup;
  if (form === 2) { s[p] = v & 0x7f; s[p + 1] = (v >> 7) & 0x7f; } else s[p] = v & 0x7f;
  v = form === 2 ? v & 0x3fff : v & 0x7f;
  const load = (kind, n) => { s.set(kind ? demoRom.of(n) : st.registers[n], 0); s[77] = n; s[78] = kind; };
  switch (p) {
    case 76: load(1, v); return true;
    case 75: load(0, v); return true;
    case 77: load(s[78], v); s[91] = v; return true;
    case 74: s[71] = v; s[72] = 1; break;
    case 73: s[71] = v; s[72] = 0; break;
    case 86: s[89] = v; s[90] = 0; break;
    case 87: s[89] = v & 0x7f; s[90] = 1 + (v >> 7); break;
    case PGMCHG: if (v >= 3) { const e = mapEntry(st.map, v - 3); s[MAPVAL] = e & 0x7f; s[MAPVAL + 1] = e >> 7; } break;
    case MAPVAL: { const n = w14(s, PGMCHG) - 3; if (n >= 0) setMapEntry(st.map, n, v); break; }
    case GDEST: s[GSRC] = s[GTABLE + v] ?? 0x7f; break;
    case GSRC: s[GTABLE + s[GDEST]] = v; break;
    default:
  }
  // a patch with a Src and a Dest writes its output into its Offset when that changes (source values: st.sources, else 0)
  const k = patchOf(p);
  if (k >= 0 && p < offsetOf(k)) {
    const b0 = PATCH.first + PATCH.size * k, o = offsetOf(k);
    st.patchOut ??= [0, 0, 0, 0];
    const out = s[b0] === 0x7f ? 0 : s[b0 + 2] === 0x7f ? null : ((Math.max(0, st.sources?.[s[b0]] ?? 0) - s[b0 + 1]) * (w14(s, b0 + 3) - 256)) >> 2;
    if (out !== null && (s[b0] === 0x7f || out !== st.patchOut[k])) { s[o] = out & 0x7f; s[o + 1] = (out >> 7) & 0x7f; st.patchOut[k] = out; }
  }
  return false;
}

// ------------------------------------------------------------------ program map (7n: 128 entries of two bytes)
// Entry n (bytes 2n, 2n+1): the number 0-127, then 20h for a register, 10h for a preset, 0 for OFF (MapVal on
// PAGE 13 steps through Reg 1-128, Pre 1-128, OFF: values 0-256 here).
export const MAP_KIND = { register: 0x20, preset: 0x10, off: 0 };
export function mapEntry(m, n) {
  const k = m[2 * n + 1];
  if (k === MAP_KIND.register) return m[2 * n] & 0x7f;
  if (k === MAP_KIND.preset) return 128 + (m[2 * n] & 0x7f);
  return k === MAP_KIND.off && !m[2 * n] ? 256 : -1;
}
export function setMapEntry(m, n, v) {
  if (v >= 0 && v < 128) { m[2 * n] = v; m[2 * n + 1] = MAP_KIND.register; } else if (v >= 128 && v < 256) { m[2 * n] = v - 128; m[2 * n + 1] = MAP_KIND.preset; } else { m[2 * n] = 0; m[2 * n + 1] = 0; }
}
export const mapText = (v) => MAPVALS[v] ?? null;
export const mapParams = Array.from({ length: 128 }, (_, n) => ({
  key: `map${n}`, group: 'Program map', label: `Map ${n + 1}`, offset: 2 * n, size: 2,
  get: (m) => mapEntry(m, n), set: (m, v) => setMapEntry(m, n, v),
  options: MAPVALS.map((t, v) => [v, t]),
  help: `Program map entry ${n + 1}: PAGE 13, PgmChg on Map ${n + 1}, MapVal`,
}));

// ------------------------------------------------------------------ simulator
function simulate() {
  const st = {
    setup: Uint8Array.from(SETUP0), registers: PRESETS.map((_, i) => demoRom.of(i)), map: new Uint8Array(MAP_SIZE),
    display: '', stored: 0,
  };
  const channel = () => st.setup[P.midiChannel];
  const takes = (ch) => channel() >= 16 || ch === channel();
  const protectedMem = () => !!st.setup[P.memProt];
  // the global patch (PAGE 13, Mode 80: Off, Delayed, Immed): source n (a MIDI controller) sets each destination (a parameter
  // 0-25) whose source it is (98 + Dest); Immed sets them again when a setup loads (from the sources received so far)
  st.sources = new Array(128).fill(-1);
  const globalPatch = (only = -1) => {
    if (!st.setup[80]) return;
    for (let dest = 0; dest <= 25; dest++) { const src = st.setup[GTABLE + dest]; if (src !== 0x7f && (only < 0 || src === only) && st.sources[src] >= 0) st.setup[dest] = st.sources[src]; }
  };
  const loadRegister = (n) => { st.setup.set(st.registers[n], 0); st.setup[P.setupNum] = n; st.setup[78] = 0; if (st.setup[80] === 2) globalPatch(); };
  return {
    state: st,
    handle(d) {
      if ((d[0] & 0xf0) === 0xc0) return [];
      if ((d[0] & 0xf0) === 0xb0 && d.length >= 3 && takes(d[0] & 15)) { st.sources[d[1] & 0x7f] = d[2] & 0x7f; globalPatch(d[1] & 0x7f); return []; }
      if (d[0] !== 0xf0) return null;
      const m = parse(d);
      if (!m || !takes(m.ch)) return [];
      const ch = channel() & 15;
      switch (m.kind) {
        case 'param':
          unitParam(st, m.p, m.v, m.form);
          return [];
        case 'request':
          if (m.req === REQ.setup) return [Uint8Array.from(setupDumpMessage(st.setup, ch))];
          if (m.req === REQ.register) return [Uint8Array.from(registerMessage(m.arg, st.registers[m.arg & 0x7f], ch))];
          if (m.req === REQ.param) return [Uint8Array.from(paramMessage(m.arg, st.setup[m.arg], 1, ch))];
          if (m.req === REQ.param14) return [Uint8Array.from(paramMessage(m.arg, st.setup[m.arg] | (st.setup[m.arg + 1] << 7), 2, ch))];
          if (m.req === REQ.all) return [Uint8Array.from(allRegistersMessage(st.registers.flatMap((r) => Array.from(r)), ch))];
          if (m.req === REQ.map) return [Uint8Array.from(mapMessage(st.map, ch))];
          return [];
        case 'setup':
          // 376A wants a count of 81h, a status byte that ends the message: no setup dump is taken
          return [];
        case 'register':
          if (!m.ok) { st.display = 'MIDI Error'; return []; }
          if (protectedMem()) { st.display = 'Dump Failed: Memory Protected'; return []; }
          st.registers[m.n & 0x7f] = Uint8Array.from(m.data);
          st.display = 'Register Dump Received';
          return [];
        case 'all':
          if (!m.ok) return [];
          for (let i = 0; i < 128; i++) st.registers[i] = m.data.slice(i * SIZE, (i + 1) * SIZE);
          st.display = 'All Registers Dump Received';
          return [];
        case 'map':
          if (m.ok) st.map = Uint8Array.from(m.data);
          return [];
        case 'store':
          if (protectedMem()) { st.display = 'MIDI Store Failed: Memory Protected'; return []; }
          st.registers[m.n & 0x7f] = st.setup.slice(0, SIZE);
          st.stored++;
          st.display = 'Register Store Received';
          return [];
        case 'load':
          loadRegister(m.n & 0x7f);
          return [];
        default: return [];
      }
    },
  };
}

// ------------------------------------------------------------------ monitor, library
const algName = (d) => algInfo(d)?.name ?? `algorithm ${d[0]}`;
function describe(raw) {
  const m = parse(raw);
  if (!m) return isLxp(raw) ? 'LXP-15 message' : null;
  const bad = m.ok === false ? ' (checksum error)' : '';
  switch (m.kind) {
    case 'setup': return `LXP-15 active setup "${nameOf(m.data)}" (${algName(m.data)}, ${m.count} parameters)${bad}`;
    case 'register': return `LXP-15 register ${m.n + 1} "${nameOf(m.data)}" (${algName(m.data)})${bad}`;
    case 'all': return `LXP-15 all 128 registers${bad}`;
    case 'map': return `LXP-15 program map${bad}`;
    case 'param': return `LXP-15 parameter ${m.p}${PARAM_NAMES[m.p] ? ` (${PARAM_NAMES[m.p]})` : ''} = ${m.v}`;
    case 'request': return `LXP-15 request: ${{ 0x60: 'active setup', 0x61: `register ${(m.arg ?? 0) + 1}`, 0x62: `parameter ${m.arg}`, 0x65: `parameter ${m.arg} (14 bits)`, 0x64: 'all registers', 0x66: 'program map' }[m.req] || m.req.toString(16)}`;
    case 'store': return `LXP-15 store the active setup into register ${m.n + 1}`;
    case 'load': return `LXP-15 load register ${m.n + 1}`;
    default: return 'LXP-15 message';
  }
}
function libraryItems(msgs) {
  const items = [];
  for (const raw of msgs) {
    const m = parse(raw);
    if (m?.kind === 'register' && m.ok) items.push({ key: `r${m.n}`, label: `Register ${m.n + 1}`, name: nameOf(m.data), object: 'effect', data: m.data, msgs: [Uint8Array.from(raw)] });
    else if (m?.kind === 'setup' && m.ok) {
      items.push({ key: `e${items.length}`, label: 'Active setup', name: nameOf(m.data), object: 'effect', data: m.data.slice(0, SIZE), msgs: [Uint8Array.from(raw)] });
      if (m.count >= SETUP_SIZE) items.push({ key: `s${items.length}`, label: 'Settings (from the active setup)', name: '', object: 'system', data: m.data.slice(0, SETUP_SIZE), msgs: [Uint8Array.from(raw)] });
    } else if (m?.kind === 'all' && m.ok) {
      for (let i = 0; i < 128; i++) {
        const d = m.data.slice(i * SIZE, (i + 1) * SIZE);
        items.push({ key: `r${i}`, label: `Register ${i + 1}`, name: nameOf(d), object: 'effect', data: d, msgs: [Uint8Array.from(registerMessage(i, d, m.ch))] });
      }
    } else if (m?.kind === 'map' && m.ok) items.push({ key: 'map', label: 'Program map', name: '', object: 'global', data: m.data, msgs: [Uint8Array.from(raw)] });
    else if (m?.kind !== 'request') items.push({ key: `x${items.length}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: [raw] });
  }
  return items;
}

// ------------------------------------------------------------------ Head Library translator
// toCommon: the algorithm's reverb (Decay Time or Slope, Pre Delay, Room Size, Reverb Mix), delay (Delay 2,
// Left Delay; Glide / PreDly / Feedback) and modulation (Pch/Dly: pitch shift while Pitch Enable is On;
// ChorDly: chorus at Chorus Rate) become effects.*, each value as a fraction of its panel range. Exact bytes in
// extra (family 'lexicon-lxp15'). fromCommon: the same family loads the bytes; anything else picks the
// algorithm that has the effects, starts from neutral settings and sets what maps; the name of the
// register it replaces is kept.
const FAMILY = 'lexicon-lxp15';
function frac(a, name, d) {
  const it = findItem(a, name);
  if (!it) return undefined;
  const v = readParam(d, paramOf(a, it.p));
  return it.max > it.min ? Math.max(0, Math.min(1, (v - it.min) / (it.max - it.min))) : 0;
}
function setFrac(a, name, d, f, r, what) {
  const it = findItem(a, name);
  if (!it || f === undefined || Number.isNaN(f)) return;
  writeParam(d, paramOf(a, it.p), Math.round(it.min + Math.max(0, Math.min(1, f)) * (it.max - it.min)));
  r?.approximated.push(what || name);
}
const REVERB = { 1: 'Hall', 2: 'Hall', 3: 'Gate', 4: 'Plate' };
function toCommon(d) {
  const a = algOf(d);
  const effects = {};
  const mix = frac(a, 'Reverb Mix', d) ?? frac(a, 'Output Mix', d) ?? 1;
  if (REVERB[a]) {
    effects.reverb = { type: REVERB[a], time: frac(a, a === 3 ? 'Slope' : 'Decay Time', d) ?? 0.5, level: mix };
    const pre = frac(a, 'Pre Delay', d);
    if (pre !== undefined) effects.reverb.preDelay = pre;
    const size = frac(a, 'Room Size', d);
    if (size !== undefined) effects.reverb.size = size;
  }
  const dl = findItem(a, 'Delay 2') || findItem(a, 'Left Delay');
  if (dl) {
    effects.delay = { type: algName(d), time: frac(a, dl.long, d), level: 1 };
    const fb = frac(a, 'Feedback', d) ?? frac(a, 'Feedback 3', d) ?? frac(a, 'Glide Fdbk', d);
    if (fb !== undefined) effects.delay.feedback = fb;
  }
  if (a === 2 && textOfParam(2, findItem(2, 'Pitch Enable').p, d) === 'On') effects.modulation = { type: 'PITCH SHIFT', level: 1 };
  if (a === 5) {
    effects.modulation = { type: 'CHORUS', rate: frac(5, 'Chorus Rate', d) ?? 0.5, level: 1 };
    effects.chorus = { ...effects.modulation };
  }
  return { model: 1, kind: 'effect', effects, extra: { family: FAMILY, model: 'lexicon-lxp15', algorithm: algName(d), data: Array.from(d.slice(0, SIZE)), match: hashBytes(d.slice(0, SIZE)) } };
}
/** The algorithm for a set of effects (-1: none). */
export function pickAlgorithm(fx) {
  const on = (e) => e && (e.level ?? 1) > 0;
  const md = [fx.modulation, fx.chorus].find(on);
  const t = String(md?.type || '').toUpperCase();
  if (md && /PITCH|SHIFT|OCTAV|HARMON|DETUNE/.test(t)) return 2;
  if (md) return 5;
  if (on(fx.reverb)) {
    const r = String(fx.reverb.type || '').toUpperCase();
    return /PLATE/.test(r) ? 4 : /GATE/.test(r) ? 3 : 1;
  }
  if (on(fx.delay)) return 1;
  return -1;
}
function fromCommon(c, base) {
  const r = emptyReport();
  const x = c?.extra;
  if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) {
    const d = Uint8Array.from(x.data, (b) => b & 0x7f);
    r.mapped.push(`Register (exact, ${algName(d)})`);
    return { data: d, report: tidy(r) };
  }
  const fx = c?.effects || {};
  const a = pickAlgorithm(fx);
  if (a < 0) {
    r.dropped.push('No effect in the source sound: the register keeps its algorithm and settings');
    return { data: Uint8Array.from(base || startSetup(1)), report: tidy(r) };
  }
  const d = startSetup(a);
  r.approximated.push(`Algorithm ${ALGS.find((g) => g.v === a).name}, starting from neutral settings`);
  if (fx.reverb && REVERB[a]) {
    setFrac(a, a === 3 ? 'Slope' : 'Decay Time', d, fx.reverb.time, r, 'Reverb time');
    setFrac(a, 'Pre Delay', d, fx.reverb.preDelay, r, 'Pre-delay');
    setFrac(a, 'Room Size', d, fx.reverb.size, r, 'Room size');
    setFrac(a, 'Reverb Mix', d, fx.reverb.level, r, 'Reverb level');
  }
  if (fx.delay) {
    const dl = findItem(a, 'Delay 2') || findItem(a, 'Left Delay');
    if (dl) setFrac(a, dl.long, d, fx.delay.time, r, 'Delay time');
    setFrac(a, findItem(a, 'Feedback') ? 'Feedback' : 'Feedback 3', d, fx.delay.feedback, r, 'Delay feedback');
  }
  const m = [fx.modulation, fx.chorus].find((e) => e && (e.level ?? 1) > 0);
  if (m && a === 5) setFrac(5, 'Chorus Rate', d, m.rate, r, 'Chorus rate');
  if (m && a === 2) { setFrac(2, 'Pitch Enable', d, 1, r, 'Pitch shift on'); }
  for (const k of Object.keys(fx)) if (!['reverb', 'delay', 'modulation', 'chorus'].includes(k)) r.dropped.push(`Effect ${k}`);
  if (base) setName(d, nameOf(base));
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ definition
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
/** data with parameter message m applied (when m is one and fits in n bytes), else null. */
function withParam(m, data, n) {
  if (m?.kind !== 'param' || !data || m.p + (m.form === 2 ? 1 : 0) >= n) return null;
  const d = Uint8Array.from(data);
  if (m.form === 2) { d[m.p] = m.v & 0x7f; d[m.p + 1] = (m.v >> 7) & 0x7f; } else d[m.p] = m.v & 0x7f;
  return d;
}
/**
 * The pause the unit needs after a message (def.gapAfter; measured in the emulator, tools/lexicon/emu). Its receiver runs in the
 * timer interrupt and never loses a byte, and parameter messages wait in a 128-event queue, but:
 *   - Preset (76), Registr (75) and Setup # (77) load a setup 1024 interrupts (297 ms) after the change (6BF0), then set up the
 *     DSP (about 0.55 s): a change sent before the load is overwritten;
 *   - register, map and setup dumps share one receive buffer that the main loop empties: the next dump must not come before
 *     (about 12 ms after the last byte), and the main loop stops for up to 0.7 s while the DSP is set up again (an algorithm,
 *     Room Size, a register load).
 */
const LOADS = new Set([P.regNum, P.preNum, P.setupNum]);
const ROOM_SIZE = 15;
export function gapAfter(bytes) {
  const m = parse(bytes);
  if (!m) return 0;
  if (m.kind === 'param' && m.form === 1 && LOADS.has(m.p)) return 1000;
  if (m.kind === 'param' && m.p === P.alg) return 600;
  if (m.kind === 'param' && m.p === ROOM_SIZE) return 450;
  if (m.kind === 'load') return 650;
  if (m.kind === 'register' || m.kind === 'map' || m.kind === 'setup') return (bytes.length * 10) / 31.25 + 20;
  return 0;
}
const isSetup = (r) => parse(r)?.kind === 'setup';
async function fetchRegister(api, n) {
  return api.request(requestMessage(REQ.register, n, chOf(api.ctx)), (r) => { const m = parse(r); return m?.kind === 'register' && m.n === n; }, (r) => parse(r).data);
}
/**
 * A ROM preset is loaded by Preset (76). The unit loads only when the number changes, so another number goes first: within the
 * 297 ms the load waits, only the last one loads.
 */
const presetMessages = (i, ch = 0) => [paramMessage(P.preNum, i ^ 1, 1, ch), paramMessage(P.preNum, i, 1, ch)];
/** ROM preset i from the unit: it loads the preset, then sends its active setup. An Offset the LFO moves is the moment's: left out. */
export const kept = unitPresets({ id: FAMILY, unit: 'LXP-15', what: 'ROM presets', count: PRESETS.length, size: SIZE, read: async (api, i) => {
  api.send(presetMessages(i, chOf(api.ctx)));
  const d = await api.request(requestMessage(REQ.setup, null, chOf(api.ctx)), isSetup, (r) => parse(r).data.slice(0, SIZE));
  if (nameOf(d) !== PRESET_NAMES[i]) throw new Error(`The LXP-15 has "${nameOf(d)}" loaded, not preset ${i + 1}. Try again.`);
  for (let k = 0; k < PATCH.count; k++) { const at = PATCH.first + PATCH.size * k; if (d[at] === LFO && d[at + 2] !== 0x7f) d.fill(0, offsetOf(k), offsetOf(k) + 2); }
  return d;
} });
const LFO = 0x45; // the patch Src LFO Out
function sendParam(p, v, d, ctx) {
  if (!p.lxp) return null;
  return paramMessage(p.lxp.p, v, p.lxp.form || 1, chOf(ctx));
}
const def = {
  coverage: 'Edits the LXP-15\'s active setup (all five algorithms: every PAGE 1-10 soft button with its name, long name and value texts; four patches; the name), its 128 registers, its settings (MIDI channel, display, memory protect, program change and global patch, setup numbers) and its program map, and shows the 128 ROM presets. Sends each change as you make it, reads the setup, the registers and the map, stores and loads registers, and makes a complete dump. Not checked on hardware: checked against its own firmware running in an emulator.',
  sysex: { manufacturer: [0x06], model: 0x06 },
  minGap: 20,
  gapAfter,
  describe,
  recognise: (raw) => isLxp(raw),
  isOwn: isLxp,
  isRequest,
  simulate,
  libraryItems,
  // the complete dump: all registers (the unit sums the 8576 bytes for about a second before the data follows: about 4 s in
  // all), the program map, the active setup with the settings
  requests: [
    { label: 'All registers', bytes: (ctx) => requestMessage(REQ.all, null, chOf(ctx)), timeout: 8000 },
    { label: 'Program map', bytes: (ctx) => requestMessage(REQ.map, null, chOf(ctx)) },
    { label: 'Active setup and settings', bytes: (ctx) => requestMessage(REQ.setup, null, chOf(ctx)) },
  ],
  fullDump: [
    { request: 'All registers', timeout: 8000, quiet: 2000, expect: 1, seconds: 5 },
    { request: 'Program map', timeout: 3000, quiet: 1000, expect: 1, seconds: 1 },
    { request: 'Active setup and settings', timeout: 3000, quiet: 1000, expect: 1, seconds: 1 },
  ],
  // the v2.00 receiver takes no setup dump (0n): it goes back as the parameter messages that set it
  // and a register dump goes after Store into the same register (the receiver's register number bug: registerStoreMessages)
  rewriteOnSend: (raw, ctx) => {
    const m = parse(raw);
    if (m?.kind === 'setup' && m.ok && m.count >= SETUP_SIZE) return setupMessages(m.data, chOf(ctx));
    if (m?.kind === 'register' && m.ok) return [storeMessage(m.n, chOf(ctx)), Array.from(raw)];
    return null;
  },
  objects: [
    {
      key: 'effect', page: 'Setup', icon: '◆', label: 'Active setup', size: SIZE,
      init: () => startSetup(1, 'INIT'),
      request: (ctx) => requestMessage(REQ.setup, null, chOf(ctx)),
      match: isSetup,
      decode: (raw) => parse(raw).data.slice(0, SIZE),
      // a setup or register dump, or a parameter message (the unit sends every panel change, and the Offset read-backs)
      receive: (raw, data) => { const m = parse(raw); return withParam(m, data, SIZE) || (m?.ok && (m.kind === 'setup' || m.kind === 'register') ? m.data.slice(0, SIZE) : null); },
      params: effectParams,
      sendParam,
      name: nameOf,
      setName,
      // the name as one text box (generic/namefield.js): 12 characters 20h-7Eh (Name Edit, PAGE 14) as the HD44780
      // LCD shows them (5Ch the yen sign, 7Eh an arrow); each changed character sent as its parameter message, as
      // Name Edit sends them
      nameField: {
        ...byteName({ at: NAME_AT, length: NAME_LEN, map: LCD_A00 }), chars: charRange(32, 126, LCD_A00), group: 'Name',
        help: 'ASCII as the LCD shows it (¥ for \\, → for ~)',
        send: (d, ctx, before) => changedAt(d, before, NAME_AT, NAME_LEN).map((i) => paramMessage(NAME_AT + i, d[NAME_AT + i], 1, chOf(ctx))),
      },
      category: () => 'none',
      patchKinds: ['effect'],
      toCommon,
      fromCommon,
      cols: 5,
      note: 'The part of the active setup a register keeps. Each change is sent at once, as the panel sends it. Get reads the active setup. To keep it, store it into a register from the slot list, or use Store into register for what the unit plays. Memory Protect must be Off for both.',
      toSyx: (data, ctx) => editMessages(data, chOf(ctx)).flat(),
      fromSyx: (msgs) => { for (const r of msgs) { const m = parse(r); if (m?.ok && (m.kind === 'setup' || m.kind === 'register')) return m.data.slice(0, SIZE); } return null; },
      // the Generator page (queue row 62): the algorithm first and its own part, then the pages and patches (typed
      // numbers left alone); each change as its panel message, the algorithm first (the unit then sets up its DSP)
      generator: fxGenerator({ params: effectParams, alg: 'alg' }),
      actions: [
        { label: 'Send to the active setup', title: 'Send every value of the setup, the algorithm first', run: (api) => api.send(editMessages(api.data, chOf(api.ctx))) },
        { label: 'Store into register', title: 'Send this setup, then store the active setup of the unit into a register', run: async (api) => {
          const r = await api.form('Store into register', [{ key: 'n', label: 'Register (1-128)', value: 1, type: 'number', min: 1, max: 128 }]);
          if (!r) return;
          const n = Math.max(1, Math.min(128, Number(r.n) || 1)) - 1;
          api.send([...editMessages(api.data, chOf(api.ctx)), storeMessage(n, chOf(api.ctx))]);
        } },
      ],
      slots: {
        label: 'Registers and presets', banks: [[0, 'Registers 1-128'], [1, 'Presets 1-128 (ROM)']],
        count: () => 128,
        slotLabel: (bank, i) => `${bank ? 'P' : 'R'}${i + 1}`,
        note: (bank) => (bank ? 'Edit reads the preset from the unit, which has to be connected. The LXP-15 loads it for that, so store your changes first. Each is read once and kept in the Branch Library. Play loads it on the unit, as Preset on PAGE 0 does.'
          : 'Edit reads the register; Store writes it (Memory Protect Off); Play loads it.'),
        names: (bank) => (bank === 1 ? PRESET_NAMES : null),
        writable: (bank) => bank === 0,
        name: nameOf,
        // a ROM preset by Preset (76), not Setup # (77), which loads from the kind loaded last (78)
        recall: (bank, i, ctx) => (bank ? presetMessages(i, chOf(ctx)) : [loadMessage(i, chOf(ctx))]),
        fetch: async (api, bank, i) => (bank === 1 ? kept.fetch(api, i) : fetchRegister(api, i)),
        scanBank: async (api, bank, onName) => {
          if (bank === 1) { PRESET_NAMES.forEach((s, i) => onName(i, s)); return; }
          for (let i = 0; i < 128; i++) onName(i, nameOf(await fetchRegister(api, i)));
        },
        store: (_bank, i, ctx, data) => registerStoreMessages(i, data, chOf(ctx)),
      },
    },
    {
      key: 'system', page: 'Settings', icon: '⚙', label: 'Settings', size: SETUP_SIZE,
      init: () => Uint8Array.from(SETUP0.slice(0, SETUP_SIZE)),
      request: (ctx) => requestMessage(REQ.setup, null, chOf(ctx)),
      match: isSetup,
      decode: (raw) => { const d = new Uint8Array(SETUP_SIZE); d.set(parse(raw).data.slice(0, SETUP_SIZE)); return d; },
      receive: (raw, data) => { const m = parse(raw); return withParam(m, data, SETUP_SIZE) || (m?.ok && m.kind === 'setup' ? m.data.slice(0, SETUP_SIZE) : null); },
      params: systemParams,
      sendParam,
      cols: 3,
      note: "The unit's own settings, sent with the active setup. Each change is sent at once. The MIDI channel changes the channel the unit listens on: set the editor's channel to match.",
      toSyx: (data, ctx) => setupMessages(data, chOf(ctx)).flat(),
      fromSyx: (msgs) => { for (const r of msgs) { const m = parse(r); if (m?.ok && m.kind === 'setup') return m.data.slice(0, SETUP_SIZE); } return null; },
    },
    {
      // key 'global': the unit's program map is a setting, not a sound (no translator)
      key: 'global', page: 'Program map', icon: '▤', label: 'Program map', size: MAP_SIZE, notLive: true,
      init: () => new Uint8Array(MAP_SIZE),
      request: (ctx) => requestMessage(REQ.map, null, chOf(ctx)),
      match: (r) => parse(r)?.kind === 'map',
      decode: (raw) => parse(raw).data,
      receive: (raw) => { const m = parse(raw); return m?.ok && m.kind === 'map' ? m.data : null; },
      params: mapParams,
      cols: 4,
      note: 'The program map: what a program change does while PgmChg on PAGE 13 is on the map. Changes are sent when you press Send to the LXP-15.',
      actions: [{ label: 'Send to the LXP-15', title: 'Send the whole map', run: (api) => api.send([mapMessage(api.data, chOf(api.ctx))]) }],
      toSyx: (data, ctx) => mapMessage(data, chOf(ctx)),
      fromSyx: (msgs) => { for (const r of msgs) { const m = parse(r); if (m?.ok && m.kind === 'map') return m.data; } return null; },
    },
  ],
  midiNotes: [
    'SysEx F0 06 06 <function, channel> ... F7: the unit answers on its MIDI channel and takes messages on that channel (any with Omni).',
    'Requests (3n): 60 active setup, 61 rr register, 62 pp / 65 pp one parameter (7 or 14 bits), 64 all registers, 66 program map.',
    'Every change on the panel is sent at once as a parameter message (2n pp vv, or 5n pp lo hi for 14-bit values); the unit takes the same messages, without checking ranges.',
    'The active setup dump the unit sends (0n 7D, 125 parameters) cannot be sent back: the v2.00 receiver wants a count of 81h, a status byte. The editor sets the active setup with parameter messages.',
    'Register dumps (1n) and Store (6n 70) are refused while Memory Protect is On; the all-registers dump (4n) is stored even then.',
    'A register dump after a 14-bit parameter message can land in another register (the v2.00 receiver keeps the last high byte): the editor sends Store into the same register first, which clears it.',
    'Preset, Registr and Setup # load a setup about 0.3 s after the change, and only when the number changes; the editor waits 1 s after them.',
    'While a patch has a Src and a Dest, the unit writes the patch output into its Offset; with the global patch on, MIDI controllers set parameters themselves.',
  ],
};

export default withUnitPresets(def, kept);

export const _test = { simulate, toCommon, fromCommon, sendParam, describe, libraryItems };
