// Lexicon LXP-5 (1989 half-rack multi-effects, pitch / delay / reverb): MIDI implementation from the v1.12 EPROM
// ("LXP5 Version 1.12 Copyright 1989 Lexicon, Inc."; 32 KB, Z80). See docs/devices/lexicon-lxp5.md.
//
// The LXP-5 shows only a program number: its parameters are shown on the Lexicon MRC (MIDI Remote Controller).
// The names and every value text here are the MRC's screens (v4.00 EPROMs: its LXP-5 module, display routines run
// for every value, the delay coarse / FINE pairs for every pair of values); the bytes and messages are the
// LXP-5's own (receiver 2A29, event dispatcher 005A, parameter setter 0AEB).
//
// The active setup is 94 bytes (A971h): 0 algorithm (1 DLY/RVB, 2 PTCH/DLY, 3 the BYPASS preset), 1-23 parameters
// 0-22, 24-31 the delays in the unit's own panel steps (parameters 17h-1Eh, worked out by the unit), 32-44 the name
// (11 characters, 0) and 2Bh the parameter the unit's value knob sets, 45-64 four patches of five bytes (Src, Thrsh,
// Dest, Scale, the patch output the unit works out), 65-93 the settings (40h program, 41h ROM preset, 42h algorithm,
// 43h footswitch, 44h memory protect, 45h MIDI sources, 46h-5Ch a MIDI source for each of parameters 0-22). A
// register (and a ROM preset) is 57 bytes: algorithm, parameters 0-22, name block, patches. Parameter p is setup
// byte p + 1.
//
// SysEx F0 06 05 <fn n> ... F7 (Lexicon, LXP-5; n = MIDI channel). Data bytes are 7-bit; cs = their sum AND 7Fh.
//   0n 5E <94> cs        active setup               1n rr 39 <57> cs   register rr (0-127)
//   4n 39 00 <7296> cs   all 128 registers          2n pp vv           parameter pp = vv
//   3n 60 / 61 rr / 62 pp / 64   requests           6n 70 rr / 71 rr   store into / load register rr
//
// What the unit does itself (found by running the v1.12 firmware, tools/lexicon/emu; docs "What the unit does itself"):
// a value equal to the one held is ignored (so a load of the program already loaded does nothing); every load and
// algorithm set-up works out the panel delay steps from the delays with the patch outputs added; a load over a setup
// of the same algorithm with another SIZE sets the algorithm up twice and the second time rebuilds the delays from
// those steps (the patch outputs stay in the delay times, each FINE keeps only 0 or 64); the patch outputs follow
// their sources; the value knob sets the parameter in 2Bh; with MIDI sources on (45h) a source sets its parameter.

import { FIRMWARE, ALGS, TABLES, PAIRS, PATCH, PRESETS } from './lexicon-lxp5-fw.js';
import { emptyReport } from '../../core/mainlib/common.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { charRange, changedAt } from '../generic/namefield.js';
import { fxGenerator } from './fx-generator.js';
import { neutralIndex } from './neutral-values.js';
import { unitPresets, withUnitPresets } from './unit-presets.js';

export { FIRMWARE, ALGS, TABLES, PAIRS, PATCH, PRESETS };

export const SIZE = 57;            // register, ROM preset, the editor's setup object
export const SETUP_SIZE = 94;      // the active setup (0n dump)
export const ALL_SIZE = 128 * SIZE;
export const SET_AT = 65;          // settings: setup bytes 65-93 (parameters 40h-5Ch)
export const WORK_AT = 24;         // setup bytes 24-31 (parameters 17h-1Eh): the panel delay steps
export const SYS_SIZE = 8 + (SETUP_SIZE - SET_AT); // the Settings object: the panel delay steps, then 40h-5Ch
export const NAME_AT = 24;         // register offsets
export const NAME_LEN = 11;
export const MRC_NAME_LEN = 8;
export const KNOB_AT = 36;         // register offset of 2Bh (the parameter the value knob sets)
export const PATCH_AT = 37;
export const PP = { name: 0x1f, knob: 0x2b, patch: 0x2c, program: 0x40, preset: 0x41, alg: 0x42, foot: 0x43, protect: 0x44, sources: 0x45, source: 0x46 };
export const REQ = { setup: 0x60, register: 0x61, param: 0x62, all: 0x64 };
const NONE = 0x7f;
const EDIT = 0xc1;                 // program C1h: the setup kept for editing on the panel (058A / 03AE)

// ------------------------------------------------------------------ messages
export const isLxp = (raw) => raw?.[0] === 0xf0 && raw.length > 5 && raw[1] === 0x06 && raw[2] === 0x05;
const hdr = (f, ch = 0) => [0xf0, 0x06, 0x05, (f << 4) | (ch & 15)];
export const checksum = (d) => d.reduce((s, b) => s + (b & 0x7f), 0) & 0x7f;
const clean = (d, n) => Array.from({ length: n }, (_, i) => (d[i] ?? 0) & 0x7f);
export const setupMessage = (d, ch = 0) => { const x = clean(d, SETUP_SIZE); return [...hdr(0, ch), 0x5e, ...x, checksum(x), 0xf7]; };
export const registerMessage = (n, d, ch = 0) => { const x = clean(d, SIZE); return [...hdr(1, ch), n & 0x7f, 0x39, ...x, checksum(x), 0xf7]; };
export const allMessage = (d, ch = 0) => { const x = clean(d, ALL_SIZE); return [...hdr(4, ch), 0x39, 0x00, ...x, checksum(x), 0xf7]; };
export const paramMessage = (pp, v, ch = 0) => [...hdr(2, ch), pp & 0x7f, v & 0x7f, 0xf7];
export const requestMessage = (kind, arg = null, ch = 0) => [...hdr(3, ch), kind, ...(arg == null ? [] : [arg & 0x7f]), 0xf7];
export const storeMessage = (n, ch = 0) => [...hdr(6, ch), 0x70, n & 0x7f, 0xf7];
export const loadMessage = (n, ch = 0) => [...hdr(6, ch), 0x71, n & 0x7f, 0xf7];

export function parse(raw) {
  if (!isLxp(raw) || raw.at(-1) !== 0xf7) return null;
  const a = Array.from(raw);
  const ch = a[3] & 15;
  const body = (from, n) => {
    if (a.length !== from + n + 2) return null;
    const data = Uint8Array.from(a.slice(from, from + n));
    return { data, ok: checksum(data) === a[from + n] };
  };
  switch (a[3] >> 4) {
    case 0: { const b = a[4] === 0x5e ? body(5, SETUP_SIZE) : null; return b && { kind: 'setup', ch, ...b }; }
    case 1: { const b = a[5] === 0x39 ? body(6, SIZE) : null; return b && { kind: 'register', ch, n: a[4], ...b }; }
    case 4: { const b = a[4] === 0x39 && a[5] === 0 ? body(6, ALL_SIZE) : null; return b && { kind: 'all', ch, ...b }; }
    case 2: return a.length === 7 ? { kind: 'param', ch, p: a[4], v: a[5] } : null;
    case 3: return (a[4] & 0x78) === 0x60 ? { kind: 'request', ch, req: a[4] & 0x67, arg: a.length > 6 ? a[5] : null } : null;
    case 6: return a[4] === 0x70 || a[4] === 0x71 ? { kind: a[4] === 0x70 ? 'store' : 'load', ch, n: a[5] } : null;
    default: return null;
  }
}
export const isRequest = (raw) => parse(raw)?.kind === 'request';

// ------------------------------------------------------------------ setups, registers, presets
/** Setup (94) -> register form (57). */
export const registerOf = (s) => Uint8Array.from([...s.slice(0, 24), ...s.slice(32, 45), ...s.slice(45, 65)]);
/** Setup (94) -> the Settings object (the panel delay steps 24-31, then 65-93). */
export const settingsOf = (s) => Uint8Array.from([...s.slice(WORK_AT, WORK_AT + 8), ...s.slice(SET_AT, SETUP_SIZE)]);
/** Register offset of parameter p (null for the work and settings parameters). */
export function offsetOf(p) {
  if (p < 0x17) return 1 + p;
  if (p >= 0x1f && p < 0x40) return p - 7;
  return null;
}
/** Settings object offset of parameter p (17h-1Eh, 40h-5Ch), or null. */
export function sysOffsetOf(p) {
  if (p >= 0x17 && p < 0x1f) return p - 0x17;
  if (p >= 0x40 && p < 0x5d) return 8 + p - 0x40;
  return null;
}
export const algOf = (d) => d[0];
export const algInfo = (d) => ALGS.find((a) => a.v === d[0]) || null;
export const nameOf = (d) => String.fromCharCode(...Array.from(d.slice(NAME_AT, NAME_AT + NAME_LEN)).filter((c) => c)).replace(/[^\x20-\x7e]/g, ' ').trimEnd();
export function setName(d, name, len = MRC_NAME_LEN) {
  const s = String(name).replace(/[^\x20-\x7e]/g, ' ').slice(0, len).padEnd(len, ' ');
  for (let i = 0; i < len; i++) d[NAME_AT + i] = s.charCodeAt(i);
}
export const PRESET_NAMES = PRESETS.map((p) => p[0]);
/** A ROM preset of another algorithm than a (loaded first, so a load over it sets the algorithm up from scratch). */
export const otherPreset = (a) => (a === 2 ? 56 : 0);

// ------------------------------------------------------------------ what the unit works out
// The number of values of each parameter (the 7-byte parameter records of the algorithm tables 30CEh / 35CDh and the
// system table 7DB4h: handler A, handler B, count, ...). Patch outputs are scaled to it (2709, 0CAE); a parameter
// without a record counts 128.
export const PARAM_COUNT = {
  1: [78, 128, 128, 70, 128, 127, 128, 128, 2, 13, 101, 16, 16, 32, 64, 101, 16, 32, 128, 128, 128, 128, 128, 16, 16, 128, 16, 16],
  2: [128, 128, 128, 127, 128, 127, 127, 128, 4, 37, 128, 15, 16, 32, 26, 101, 16, 32, 128, 128, 128, 127, 128, 16, 16, 128, 16, 16, 128, 16, 16],
};
const SYS_COUNT = [0xc2, 66, 3, 4, 2, 3]; // 40h-45h
/** The algorithm table a setup of algorithm a uses (0474: PTCH/DLY, anything else DLY/RVB). */
export const tableOf = (a) => (a === 2 ? 2 : 1);
export function countOf(t, p) {
  if (p >= 0x40) return SYS_COUNT[p - 0x40] ?? 0x80;
  const c = PARAM_COUNT[t];
  return p < c.length ? c[p] : 0x80;
}
/** The panel delay steps of each algorithm: [the work parameter of the high step, the delay's coarse parameter]. */
export const WORK = { 1: [[0x17, 0], [0x1a, 3]], 2: [[0x17, 0], [0x1a, 3], [0x1d, 6]] };
const sext7 = (v) => ((v & 0x7f) ^ 0x40) - 0x40;
const sext8 = (v) => ((v & 0xff) ^ 0x80) - 0x80;
const tdiv = (a, b) => Math.trunc(a / b);
/** What the four patches add to parameter p of setup s (94 bytes; 2709): their outputs (7-bit signed) scaled to its count. */
export function patchOffset(s, p, t = tableOf(s[0])) {
  let sum = 0;
  for (let k = 0; k < 4; k++) { const b = 45 + 5 * k; if (s[b + 2] === p && s[b] !== NONE) sum += sext7(s[b + 4]); }
  if (!sum || p === 9) return sum;
  return tdiv(tdiv(sum * 127, 63) * countOf(t, p), 128);
}
/** Parameter p as the unit uses it (0B75): the byte plus the patch outputs, 8 bits. */
export const effective = (s, p, t) => (s[p + 1] + patchOffset(s, p, t)) & 0xff;
/** The panel delay steps worked out from the delays (742C / 7441, every set-up pass): high = coarse / 8, low = (coarse AND 7) x 2 + FINE / 64. */
export function workSteps(s, t = tableOf(s[0])) {
  for (const [w, c] of WORK[t]) {
    const ec = effective(s, c, t), ef = effective(s, c + 1, t);
    s[w + 1] = (ec >> 3) & 15;
    s[w + 2] = ((ef >> 6) & 3) + ((ec & 7) << 1);
  }
  return s;
}
/** A delay rebuilt from its panel steps (73DE / 73CC / 7413): coarse = high x 8 + low / 2, FINE = (low AND 1) x 64. */
export function rebuildDelay(s, w, t = tableOf(s[0])) {
  const c = w - 0x17;
  s[c + 1] = ((effective(s, w, t) << 3) + ((effective(s, w + 1, t) >> 1) & 7)) & 0xff;
  s[c + 2] = (effective(s, w + 1, t) & 1) << 6;
  return s;
}

// ------------------------------------------------------------------ MRC texts
const PAIR_CACHE = new Map();
/** Texts of a coarse / FINE pair table: index coarse x 128 + fine. */
export function pairTexts(i) {
  let t = PAIR_CACHE.get(i);
  if (!t) { t = PAIRS[i].rle.flatMap(([s, n]) => Array(n).fill(s)); PAIR_CACHE.set(i, t); }
  return t;
}
/** The MRC text of item it for the bytes of register d (null when a value is outside the MRC's range). */
export function itemText(it, d) {
  if (it.pair != null) {
    const c = d[offsetOf(it.coarseSlot < 8 ? it.coarseSlot : it.coarseSlot + 1)];
    const f = d[offsetOf(it.fineSlot < 8 ? it.fineSlot : it.fineSlot + 1)];
    return c < PAIRS[it.pair].coarse && f < 128 ? pairTexts(it.pair)[c * 128 + f] : null;
  }
  const v = itemValue(it, d);
  return TABLES[it.t][v] ?? null;
}
/** The MRC fader value of an item: the byte, or for PITCH 0 (OFF) / interval + 1. */
export function itemValue(it, d) {
  if (it.send === 'pitch') return d[offsetOf(it.p - 1)] ? d[offsetOf(it.p)] + 1 : 0;
  return d[offsetOf(it.p)];
}

// ------------------------------------------------------------------ setup parameters
const ITEMS = [];
for (const a of ALGS) a.pages.forEach((pg, pi) => pg.items.forEach((it) => ITEMS.push({ a: a.v, page: pi + 1, label: pg.label, it })));
const pageGroup = (page) => `Page ${page}`;
function options(n, text) { return Array.from({ length: n }, (_, v) => [v, text(v) ?? String(v)]); }
function withValue(opts, v, text) { return opts.some(([x]) => x === v) ? opts : [...opts, [v, `${text ?? v} (outside the MRC range)`]].sort((x, y) => x[0] - y[0]); }
const DELAY_NOTE = ' On the unit, a load over a setup of the same algorithm with another SIZE keeps only 0 or 64 of each FINE and adds the patch outputs to the delay times: Play and Send load over the other algorithm first.';
function itemParam({ a, page, it }) {
  const alg = ALGS.find((x) => x.v === a);
  const key = `a${a}p${page}s${it.slot}`;
  const base = {
    key, group: pageGroup(page), label: it.name, lxp: { pp: it.p },
    help: `${it.name} (${alg.name}, MRC page ${page}): parameter ${it.p}, ${it.steps} steps`,
  };
  if (it.send === 'pitch') {
    const o8 = offsetOf(it.p - 1);
    const o9 = offsetOf(it.p);
    return {
      ...base, offset: o8, size: 2, min: 0, max: 127,
      get: (d) => (d[o8] ? d[o9] + 1 : 0),
      set: (d, v) => { if (v === 0) d[o8] = 0; else { d[o8] = 1; d[o9] = v - 1; } },
      options: options(it.steps, (v) => TABLES[it.t][v]),
      send: (v, ctx) => (v === 0 ? paramMessage(it.p - 1, 0, chOf(ctx)) : [paramMessage(it.p - 1, 1, chOf(ctx)), paramMessage(it.p, v - 1, chOf(ctx))]),
      help: `${it.name} (${alg.name}, MRC page ${page}): parameter ${it.p - 1} switches it on or OFF, parameter ${it.p} holds the interval (as the MRC sends them)`,
      dynamic: (d) => ({ hidden: algOf(d) !== a }),
    };
  }
  const off = offsetOf(it.p);
  if (it.pair != null) {
    const P = PAIRS[it.pair];
    const isCoarse = it.slot === it.coarseSlot;
    const oc = offsetOf(it.coarseSlot < 8 ? it.coarseSlot : it.coarseSlot + 1);
    const of = offsetOf(it.fineSlot < 8 ? it.fineSlot : it.fineSlot + 1);
    const n = isCoarse ? P.coarse : 128;
    const text = (d, v) => { const c = isCoarse ? v : d[oc]; const f = isCoarse ? d[of] : v; return c < P.coarse && f < 128 ? pairTexts(it.pair)[c * 128 + f] : null; };
    return {
      ...base, offset: off, min: 0, max: 127, options: options(n, (v) => text(new Uint8Array(SIZE), v)),
      help: `${base.help}; read with ${isCoarse ? 'its FINE value' : 'the coarse value'} as one time.${DELAY_NOTE}`,
      dynamic: (d) => ({ hidden: algOf(d) !== a, options: withValue(options(n, (v) => text(d, v)), d[off], text(d, d[off])) }),
    };
  }
  return {
    ...base, offset: off, min: 0, max: 127, options: options(it.steps, (v) => TABLES[it.t][v]),
    dynamic: (d) => ({ hidden: algOf(d) !== a, options: withValue(options(it.steps, (v) => TABLES[it.t][v]), d[off], null) }),
  };
}
const ALG_OPTIONS = [...ALGS].sort((x, y) => x.mrc - y.mrc).map((a) => [a.v, a.name]).concat([[3, 'BYPASS (ROM preset 65, not on the MRC)']]);
const SRC_OPTIONS = PATCH.src.map(([v, t]) => [v, v === 0x47 ? `${t} (top of the MRC fader)` : t]);
const destValue = (i) => PATCH.destRemap[String(i)] ?? i;
function destOptions(a) {
  const names = PATCH.dest[ALGS.find((x) => x.v === a)?.mrc ?? 0];
  return names.map(([i, t]) => [i === NONE ? NONE : destValue(i), t]);
}
/** The MRC's name of parameter p (0-22) in algorithm a: the patch Dest list. */
export const paramName = (a, p) => PATCH.dest[ALGS.find((x) => x.v === tableOf(a))?.mrc ?? 0].find(([i]) => i === p)?.[1] ?? null;
/** 2Bh: the parameters the value knob can set (0-22 by the MRC Dest names), 2Ah (the byte after the name: many ROM presets) and NONE. */
function knobOptions(a) {
  const o = Array.from({ length: 0x17 }, (_, p) => [p, paramName(a, p) && !/^-+$/.test(paramName(a, p)) ? paramName(a, p) : `parameter ${p}`]);
  return [...o, [0x2a, 'none (2Ah: the end of the name)'], [NONE, 'NONE']];
}
const patchParams = [0, 1, 2, 3].flatMap((k) => {
  const at = PATCH_AT + 5 * k;
  const pp = PP.patch + 5 * k;
  const h = (_f, what) => `Patch ${k + 1} ${what}`;
  return [
    { key: `src${k}`, group: `Patch ${k + 1}`, label: `SRC${k + 1}`, offset: at, options: SRC_OPTIONS, lxp: { pp }, help: h(0, 'source, or NONE') },
    { key: `thr${k}`, group: `Patch ${k + 1}`, label: `THRSH${k + 1}`, offset: at + 1, options: PATCH.thresh.map((t, v) => [v, t]), lxp: { pp: pp + 1 }, help: h(1, 'threshold') },
    ...ALGS.map((a) => ({
      key: `a${a.v}dest${k}`, group: `Patch ${k + 1}`, label: `DEST${k + 1}`, offset: at + 2, options: destOptions(a.v), lxp: { pp: pp + 2 },
      help: `${h(2, 'destination')}: the parameter the patch moves (the MRC sends its Dest 23-26 as the Scale of patches 1-4); names from the MRC for ${a.name}`,
      dynamic: (d) => ({ hidden: algOf(d) !== a.v, options: withValue(destOptions(a.v), d[at + 2], null) }),
    })),
    { key: `scale${k}`, group: `Patch ${k + 1}`, label: `SCAL${k + 1}`, offset: at + 3, options: PATCH.scale.map((t, v) => [v, t]), lxp: { pp: pp + 3 }, help: h(3, 'scale') },
    { key: `pw${k}`, group: `Patch ${k + 1}`, label: `OUT${k + 1}`, offset: at + 4, min: 0, max: 127, input: 'number', readOnly: true, lxp: { pp: pp + 4 },
      format: (v) => `${sext7(v)}`,
      help: `Patch ${k + 1} output: what the unit works out from the source, threshold and scale (-64 to 63; 63 moves the destination over its whole range). The unit writes it; Get reads it.` },
  ];
});
const byteParams = [
  ...Array.from({ length: 0x17 }, (_, p) => ({
    key: `b${p}`, group: 'Bytes (exact)', label: `Parameter ${p}`, offset: 1 + p, min: 0, max: 127, input: 'number', lxp: { pp: p },
    help: `Parameter ${p} as a typed number`,
    dynamic: (d) => {
      const it = ALGS.find((x) => x.v === algOf(d))?.pages.flatMap((pg) => pg.items).find((x) => x.p === p || (x.send === 'pitch' && x.p - 1 === p));
      const nm = paramName(algOf(d), p);
      // DLY/RVB parameters 5-10: their records have no-op handlers (0332) in that algorithm table: nothing uses them
      const unused = tableOf(algOf(d)) === 1 && p >= 5 && p <= 10;
      return {
        label: `Parameter ${p}${it ? ` (${it.send === 'pitch' && it.p - 1 === p ? `${it.name} on` : it.name})` : nm && !/^-+$/.test(nm) ? ` (${nm})` : unused ? ' (unused in DLY/RVB)' : ' (on no MRC page)'}`,
        ...(unused ? { help: `Parameter ${p}: kept and sent as typed, but nothing in DLY/RVB uses it (its record has no handler); PTCH/DLY uses it` } : {}),
      };
    },
  })),
];
export const effectParams = [
  { key: 'alg', group: 'Algorithm', label: 'Algorithm', offset: 0, options: ALG_OPTIONS, relayout: true, lxp: { pp: PP.alg },
    help: 'The MRC algorithm page, sent as the MRC sends it (parameter 42h). The unit sets up the new algorithm and keeps every other value (BYPASS: RLVL takes the value the patches give it).',
    // 0E7B: BYPASS mutes RLVL and puts back the value as the unit uses it (with the patch outputs, within its range)
    after: (d, v) => { if (v === 3) d[1 + 18] = Math.max(0, Math.min(127, d[1 + 18] + patchOffset(setupFrom(d), 18))); } },
  ...ITEMS.map(itemParam),
  ...ALGS.map((a) => ({
    key: `a${a.v}knob`, group: 'Value knob', label: 'KNOB DEST', offset: KNOB_AT, options: knobOptions(a.v), lxp: { pp: PP.knob },
    help: 'The parameter the value knob on the unit sets directly while a program plays (byte 2Bh, after the name; the KNOB patch source is the same knob). The unit sends each change it makes as a parameter message. 2Ah, in many ROM presets, is the end of the name: the knob then changes nothing you hear. Not on the MRC.',
    dynamic: (d) => ({ hidden: algOf(d) !== a.v, options: withValue(knobOptions(a.v), d[KNOB_AT], null) }),
  })),
  ...patchParams,
  ...byteParams,
  ...Array.from({ length: NAME_LEN + 1 }, (_, i) => ({ key: `name${i}`, group: 'Name', label: `Name ${i + 1}`, offset: NAME_AT + i, min: 0, max: 0x7f, kind: 'char', hidden: true, lxp: { pp: PP.name + i } })),
];
const PARAM_BY_KEY = new Map(effectParams.map((p) => [p.key, p]));
export const paramOf = (key) => PARAM_BY_KEY.get(key);
export const findItem = (a, name, page) => ITEMS.find((x) => x.a === a && x.it.name === name && (page == null || x.page === page))?.it || null;

/** A setup of our own to start from: algorithm a with neutral settings, no patches, the value knob on nothing. */
export function startSetup(a, name = '') {
  const d = new Uint8Array(SIZE), t = a === 2 ? 2 : 1;
  d[0] = t;
  for (const p of effectParams) {
    if (!/^a[12]p/.test(p.key) || p.dynamic(d).hidden) continue;
    const o = p.options;
    if (/^FINE/.test(p.label) && !/^-/.test(o[0][1])) continue; // the fine part of a delay time: 0
    writeParam(d, p, o[neutralIndex(p.label === 'PREDLY' ? 'PDLY' : p.label, o.map(([, x]) => String(x)))][0]);
  }
  d[0] = a; d[KNOB_AT] = NONE;
  for (let k = 0; k < 4; k++) { d[PATCH_AT + 5 * k] = NONE; d[PATCH_AT + 5 * k + 2] = NONE; }
  if (name) setName(d, name, NAME_LEN);
  return d;
}

/** Parameter messages that set the active setup to register d (algorithm first, as the MRC sends a setup; the patch outputs are the unit's). */
export function editMessages(d, ch = 0) {
  const out = [paramMessage(PP.alg, d[0], ch)];
  for (let p = 0; p < 0x17; p++) out.push(paramMessage(p, d[1 + p], ch));
  for (let p = PP.name; p < 0x40; p++) if (p < PP.patch || (p - PP.patch) % 5 !== 4) out.push(paramMessage(p, d[offsetOf(p)], ch));
  return out;
}
/** Register form (57) -> a setup (94) with the panel steps and settings 0 (for patchOffset / effective on register data). */
export function setupFrom(d) {
  const s = new Uint8Array(SETUP_SIZE);
  s.set(d.slice(0, 24), 0); s.set(d.slice(24, 37), 32); s.set(d.slice(37, 57), 45);
  return s;
}

// ------------------------------------------------------------------ settings (setup bytes 24-31 and 65-93)
function bothNames(p) {
  const n = [...new Set(ALGS.map((a) => paramNameFor(a.v, p)).filter(Boolean))];
  return n.length ? ` (${n.join(' / ')})` : '';
}
const paramNameFor = (a, p) => ALGS.find((x) => x.v === a)?.pages.flatMap((pg) => pg.items).find((x) => x.p === p || (x.send === 'pitch' && x.p - 1 === p))?.name;
const PRESET_OPTIONS = [...PRESET_NAMES.map((n, i) => [i, `Preset ${i + 1} ${n}`]), [65, 'Edit (program C1h)'], [NONE, 'None (a register is loaded)']];
function programText(d) {
  const p = d[8] & 0x7f, r = d[9]; // the dump carries 7 bits
  if (r === 65 && p === 0x41) return 'Edit (C1h: the setup kept for the panel)';
  if (r !== NONE && r < 65 && p === r) return `Preset ${r + 1} ${PRESET_NAMES[r]} (program ${0x80 + r})`;
  return `Register ${p + 1}`;
}
const WORK_NAMES = { 1: { 0x17: 'DELAY', 0x1a: 'PREDLY' }, 2: { 0x17: 'MDELAY', 0x1a: 'DELAY2', 0x1d: 'DELAY3' } };
export const settingsParams = [
  ...Array.from({ length: 8 }, (_, i) => {
    const p = 0x17 + i;
    return {
      key: `w${p.toString(16)}`, group: 'Panel delay steps', label: `Parameter ${p.toString(16)}h`, offset: i, min: 0, max: 127, input: 'number', readOnly: true, lxp: { pp: p },
      help: 'A delay in the 16 x 16 steps of the unit\'s own panel: the unit works it out from the delay and its FINE (with the patch outputs added) whenever it sets up the algorithm; writing it would set the delay with FINE 0 or 64. Shown as the unit keeps it.',
      dynamic: (d) => {
        const a = tableOf(d[10]);
        const hi = WORK_NAMES[a][p], lo = WORK_NAMES[a][p - 1];
        return { label: hi ? `${hi} high step (${p.toString(16)}h)` : lo ? `${lo} low step (${p.toString(16)}h)` : `Parameter ${p.toString(16)}h (unused)`,
          ...(hi || lo ? {} : { help: 'No handler reads or writes it in this algorithm: the unit clears it on every load. Shown as the unit keeps it.' }) };
      },
    };
  }),
  { key: 'program', group: 'Program', label: 'Program loaded', offset: 8, min: 0, max: 127, readOnly: true, lxp: { pp: PP.program },
    options: Array.from({ length: 128 }, (_, v) => [v, `Register ${v + 1}`]),
    dynamic: (d) => ({ options: [[d[8], programText(d)]] }),
    help: 'Parameter 40h: registers 0-127, ROM presets 128-192, C1h the setup kept for editing on the unit\'s panel (the dump carries 7 bits; with the ROM preset below it tells them apart). Writing it loads that program, so the editor only shows it: use Play.' },
  { key: 'preset', group: 'Program', label: 'ROM preset loaded', offset: 9, options: PRESET_OPTIONS, readOnly: true, lxp: { pp: PP.preset },
    help: 'Parameter 41h: the ROM preset the unit loaded (65: the edit program C1h), NONE after a register load. Writing it loads that preset (the editor\'s Play does).' },
  { key: 'algcopy', group: 'Program', label: 'Algorithm', offset: 10, options: ALG_OPTIONS, readOnly: true, lxp: { pp: PP.alg },
    help: 'Parameter 42h: the algorithm the unit has set up (the Algorithm of the Setup page writes it).' },
  { key: 'foot', group: 'Unit', label: 'Footswitch', offset: 11, options: [[0, 'INPUT off'], [1, 'OUTPUT off'], [2, 'BYPASS'], [3, 'Next program']], lxp: { pp: PP.foot },
    help: 'Parameter 43h: what the footswitch input does while it is closed: INPUT or OUTPUT to 0, the effect bypassed (as the BYPASS preset), or each press loads the next program. When the footswitch opens, the unit puts back the value as it uses it (with the patch outputs added). The first time Next program is chosen after the unit is switched on, it steps 128 programs at once (a firmware quirk): Get the Setup page after.' },
  { key: 'protect', group: 'Unit', label: 'Memory protect', offset: 12, options: [[0, 'Off'], [1, 'On']], lxp: { pp: PP.protect },
    help: 'Parameter 44h: On, the unit refuses a store into a register and a register dump (it shows an error).' },
  { key: 'sources', group: 'Unit', label: 'MIDI sources', offset: 13, options: [[0, 'Off'], [1, 'On'], [2, 'On, also when a program loads']], lxp: { pp: PP.sources },
    help: 'Parameter 45h: whether the MIDI sources below set their parameters: Off, On (when the source moves), or On and also each time a program loads (with the last value of the source).' },
  ...Array.from({ length: 0x17 }, (_, i) => ({
    key: `ms${i}`, group: 'MIDI sources', label: `Parameter ${i}${bothNames(i)}`, offset: 14 + i, options: SRC_OPTIONS, lxp: { pp: PP.source + i },
    help: `The MIDI source that sets parameter ${i} directly (with MIDI sources on), or NONE; source names from the MRC patch Src list`,
  })),
];

// ------------------------------------------------------------------ simulator
/** What the simulated unit holds as ROM preset i: the unit's name for it, neutral settings. */
export const demoPreset = (i) => { const d = startSetup(PRESETS[i][1], PRESET_NAMES[i]); d[1 + 11] = 40 + (i % 40); return d; };
/** Where the simulator gets its ROM presets (the emulator checks and tests give it the EPROM's). */
export const demoRom = { of: demoPreset };
/**
 * The unit's own handling of loads, parameter messages and sources, as the v1.12 firmware does it (checked against it in
 * tools/lexicon/emu/check_editor.mjs): the same value is ignored; a load copies the register, clears the panel steps and
 * sets the algorithm up twice (0EF3 and 05D8 -> 08D6 -> 0736): the first pass from scratch when the algorithm table
 * changes, else each parameter's B handler, where a SIZE that differs from the last one sets the algorithm up again and
 * leaves the rest of the pass rebuilding the delays from their panel steps (73DE); the patch outputs follow controllers,
 * notes and the value knob (24E5); the value knob sets the parameter in 2Bh (2683) and sends it. The LFO and the tempo
 * (MIDI clock) are not modelled: their patch outputs keep moving on the unit.
 */
export function simulate() {
  const st = {
    setup: new Uint8Array(SETUP_SIZE), registers: Array.from({ length: 128 }, () => new Uint8Array(SIZE)), kept: new Uint8Array(65),
    table: 1, size: 0, channel: 0, button: false, stored: 0, refused: 0,
    src: new Int16Array(0x49), last: [0, 0, 0, 0], direct: new Int16Array(0x17), knobPos: 0, knobLast: 0, footCount: 0, sent: [],
  };
  const s = st.setup;
  st.src[0x44] = 0x47; // the tempo at power-up (the value knob reads 0 until it moves)
  s[0] = 1; s[66] = NONE; s[67] = 1;
  const eff = (p) => effective(s, p, st.table);
  let fresh = false; // a461: the set-up pass is running (the panel steps follow the delays)
  const pass = (scratch) => {
    fresh = true;
    sourcesAtLoad();
    const n = PARAM_COUNT[st.table].length;
    const work = new Map(WORK[st.table].flatMap(([w]) => [[w, 'hi'], [w + 1, 'lo']]));
    if (scratch) { st.size = eff(14); workSteps(s, st.table); fresh = false; return; }
    for (let p = 0; p < n; p++) {
      if (p === 14) { const e = eff(14); if (e !== 0x7f && e !== st.size) { st.size = e; workSteps(s, st.table); fresh = false; } }
      const kind = work.get(p);
      if (!kind) continue;
      if (fresh) { // 742C / 7441
        const c = kind === 'hi' ? p - 0x17 : p - 0x18, w = kind === 'hi' ? p : p - 1;
        const ec = eff(c), ef = eff(c + 1);
        if (kind === 'hi') s[w + 1] = (ec >> 3) & 15; else s[w + 2] = ((ef >> 6) & 3) + ((ec & 7) << 1);
      } else if (kind === 'hi') s[p - 0x17 + 1] = ((eff(p) << 3) + ((eff(p + 1) >> 1) & 7)) & 0xff; // 73DE
      else rebuildDelay(s, p - 1, st.table); // 73CC: 73DE again, then FINE (7413)
    }
    fresh = false;
  };
  const setUp = () => { const t = tableOf(s[0]); const scratch = t !== st.table; st.table = t; pass(scratch); };
  // 2FE2: with MIDI sources 2, each source sets its parameter at every set-up pass
  function sourcesAtLoad() {
    if (s[70] !== 2) return;
    for (let i = 0; i < 0x17; i++) { const x = s[71 + i]; if (x !== NONE) setP(i, st.src[x] & 0xff, false, true); }
  }
  // 2449: the sources moved: MIDI sources (45h), the patch outputs (24E5), the value knob (2683)
  // (patches that move their own Src, Thrsh or Scale, directly or through others, change on every pass on the unit: a few passes here)
  function moved(depth = 0) {
    if (s[70]) {
      for (let i = 0; i < 0x17; i++) {
        const x = s[71 + i];
        if (x === NONE || x >= 0x49) continue;
        const v = st.src[x];
        if (st.direct[i] !== v) { st.direct[i] = v; setP(i, v & 0xff); }
      }
    }
    let again = false;
    for (let k = 0; k < 4; k++) again = output(k) || again;
    if (again) { if (depth < 8) moved(depth + 1); return; }
    const d = eff(0x2b);
    if (!([0, 3, 6].includes(d) && [0, 1, 2, 3].some((k) => s[45 + 5 * k] === 0x44 && s[47 + 5 * k] === d))) knob(d);
  }
  const raw = (k) => {
    const b = 45 + 5 * k;
    const v = sext8(st.src[eff(PP.patch + 5 * k) & 0xff] ?? 0);
    const sc = sext7(s[b + 3]) + patchOffset(s, PP.patch + 5 * k + 3, st.table);
    return Math.floor(((v - 2 * eff(PP.patch + 5 * k + 1)) * sc) / 64);
  };
  function output(k) {
    const b = 45 + 5 * k, dest = s[b + 2];
    if (s[b] === NONE || dest === NONE) { if (s[b + 4]) { s[b + 4] = 0; handler(dest); } return false; }
    if (s[b] === 0x44 && [0, 3, 6].includes(dest)) return false; // a tempo delay (2128): not modelled
    const out = Math.max(-64, Math.min(63, raw(k)));
    if (out === st.last[k]) return false;
    st.last[k] = out; s[b + 4] = out & 0xff;
    if (dest < 0x2c || (dest >= 0x40 && dest < 0x46)) { handler(dest); return false; }
    return true; // a patch byte or a source: the sources are gone through again
  }
  function knob(d) {
    const v = st.src[0x45] >> 1;
    if (v === st.knobLast) return;
    st.knobLast = v;
    const x = d === 9 ? st.src[0x45] >> 3 : tdiv(tdiv(v * 127, 63) * countOf(st.table, d), 128);
    setP(d, x, true);
  }
  // a source is in use (2894 / 3033): a patch Src, the value knob with a KNOB DEST, a MIDI source of a parameter
  const active = (x) => [0, 1, 2, 3].some((k) => s[45 + 5 * k] === x) || (x === 0x45 && s[44] !== NONE) || s.slice(71, 94).includes(x);
  // a parameter's B handler (098A), the ones that change the setup
  function handler(p) {
    if (p === 14) { const e = eff(14); if (e !== 0x7f && e !== st.size) { st.size = e; pass(true); } return; }
    for (const [w] of WORK[st.table]) {
      if (p === w) { if (!fresh) { const c = w - 0x17; s[c + 1] = ((eff(w) << 3) + ((eff(w + 1) >> 1) & 7)) & 0xff; } return; }
      if (p === w + 1) { if (!fresh) rebuildDelay(s, w, st.table); return; }
    }
    if (p === PP.program) load(eff(PP.program));
    else if (p === PP.preset) setP(PP.program, 0x80 + Math.min(eff(PP.preset), 65));
    else if (p === PP.alg) { s[0] = eff(PP.alg); if (s[0] !== 3) setUp(); else bypass(); }
    else if (p === PP.foot) footTick();
  }
  // 621E (every fourth main loop pass while 43h is 3): the presses counted (A066h, never set up: 0 after power-up, so the first
  // time the unit steps 128 programs, until the counter rests at 80h); one load of the program it ends on
  function footTick() {
    if (s[68] !== 3) return;
    let p = s[65], k = 0;
    for (;;) {
      st.footCount = (st.footCount - 1) & 0xff;
      if (!(st.footCount & 0x80)) { st.footCount = (st.footCount + 1) & 0xff; break; }
      p = p + 1 >= 0xc2 ? 0 : p + 1; k++;
    }
    if (k) setP(PP.program, p);
  }
  // 0E7B: the BYPASS algorithm (and the footswitch set to BYPASS) mutes RLVL and puts it back as the unit uses it (0BDC: with the patch outputs)
  function bypass() { s[19] = Math.max(0, Math.min(countOf(st.table, 18) - 1, s[19] + patchOffset(s, 18, st.table))); }
  // 0AEB: write a parameter (a value already held is ignored), run its handler; patch bytes and sources: the outputs follow
  function setP(p, v, send = false, quiet = false) {
    if (p > 0x5d) return;
    if (p === PP.program && s[65] === EDIT && v !== EDIT) st.kept = s.slice(0, 65);
    if (s[p + 1] === (v & 0xff)) return;
    const dest = p >= PP.patch && p < 0x40 ? s[47 + 5 * Math.floor((p - PP.patch) / 5)] : null; // 0E25: the patch's Dest is set up again
    s[p + 1] = v & 0xff;
    if (dest != null && dest !== p) handler(dest);
    if (send) st.sent.push(paramMessage(p, v, st.channel));
    if (quiet) return;
    handler(p);
    if ((p >= PP.patch && p < 0x40) || p >= PP.source) moved(); // 288E: the outputs follow
  }
  // 05D8: load a program (register, ROM preset 80h-C0h, C1h the kept setup)
  function load(n) {
    if (n < 0x80) s[66] = NONE;
    if (n === EDIT) s.set(st.kept, 0);
    else {
      const r = n < 0x80 ? st.registers[n] : demoRom.of(Math.min(n - 0x80, PRESETS.length - 1));
      s.set(r.slice(0, 24), 0); s.fill(0, 24, 32); s.set(r.slice(24, 37), 32); s.set(r.slice(37, 57), 45);
    }
    for (let k = 0; k < 4; k++) { st.last[k] = raw(k); if (s[45 + 5 * k] === 0x44) s[49 + 5 * k] = st.last[k] & 0xff; } // 22E5
    if (s[0] === 3) { bypass(); moved(); return; } // BYPASS: no set-up
    setUp(); pass(false);
    s[0] = st.table; s[67] = s[0];
    moved();
  }
  const store = (n) => {
    if (s[69]) { st.refused++; return; }
    st.registers[n] = registerOf(s); s[65] = n; st.stored++;
  };
  return {
    state: st,
    handle(d) {
      st.sent = [];
      const ch = d[0] & 15;
      if ((d[0] & 0xf0) === 0xc0 && (ch === st.channel || st.button)) { if (st.button) { st.channel = ch; store(d[1] & 0x7f); } else setP(PP.program, d[1] & 0x7f); return st.sent; }
      if ((d[0] & 0xf0) === 0xb0 && (ch === st.channel || st.button)) {
        const c = d[1];
        if (c < 32 || (c >= 64 && c < 96)) { const x = c < 32 ? c : c - 32; st.src[x] = d[2] & 0x7f; if (active(x)) moved(); }
        return st.sent;
      }
      if (d[0] !== 0xf0) return null;
      const m = parse(d);
      if (!m) return [];
      if (m.ch !== st.channel) { if (!st.button) return []; st.channel = m.ch; }
      switch (m.kind) {
        case 'param': setP(m.p, m.v); return st.sent;
        case 'setup': if (m.ok) { s.set(m.data); if (s[0] !== 3) { setUp(); pass(false); } else bypass(); } return [];
        case 'register': if (m.ok) { if (s[69]) st.refused++; else st.registers[m.n & 0x7f] = Uint8Array.from(m.data); } return [];
        case 'all': if (m.ok) for (let i = 0; i < 128; i++) st.registers[i] = m.data.slice(i * SIZE, (i + 1) * SIZE); return [];
        case 'store': store(m.n & 0x7f); return [];
        case 'load': setP(PP.program, m.n & 0x7f); return st.sent;
        case 'request':
          if (m.req === REQ.setup) return [Uint8Array.from(setupMessage(s, st.channel))];
          if (m.req === REQ.register) return [Uint8Array.from(registerMessage(m.arg, st.registers[m.arg & 0x7f], st.channel))];
          if (m.req === REQ.param) return [Uint8Array.from(paramMessage(m.arg, m.arg > 0x5d ? 0 : Math.min(0x7f, eff(m.arg)), st.channel))];
          if (m.req === REQ.all) { const a = new Uint8Array(ALL_SIZE); st.registers.forEach((r, i) => a.set(r, i * SIZE)); return [Uint8Array.from(allMessage(a, st.channel))]; }
          return [];
        default: return [];
      }
    },
    /** The footswitch closed (down) or opened: 43h 0 / 1 INPUT / OUTPUT to 0 and back as the unit uses it, 2 BYPASS, 3 the next program. */
    foot(down) {
      st.sent = [];
      const mode = s[68];
      if (!down) return [];
      if (mode === 0 || mode === 1) { const p = mode ? 0x14 : 0x15; s[p + 1] = eff(p); }
      else if (mode === 2) bypass();
      else if (mode === 3) { st.footCount = (st.footCount + 1) & 0xff; footTick(); }
      return st.sent;
    },
    /** The value knob on the unit at position 0-15 (in program mode it is the KNOB source: position x 17 / 2). */
    knob(pos) { st.sent = []; if ((pos & 15) === st.knobPos) return []; st.knobPos = pos & 15; st.src[0x45] = tdiv(st.knobPos * 17, 2); if (active(0x45)) moved(); return st.sent; },
  };
}

// ------------------------------------------------------------------ monitor, library
const algName = (d) => algInfo(d)?.name ?? (d[0] === 3 ? 'BYPASS' : `algorithm ${d[0]}`);
function describe(raw) {
  const m = parse(raw);
  if (!m) return isLxp(raw) ? 'LXP-5 message' : null;
  const bad = m.ok === false ? ' (checksum error)' : '';
  switch (m.kind) {
    case 'setup': return `LXP-5 active setup "${nameOf(registerOf(m.data))}" (${algName(m.data)})${bad}`;
    case 'register': return `LXP-5 register ${m.n + 1} "${nameOf(m.data)}" (${algName(m.data)})${bad}`;
    case 'all': return `LXP-5 all 128 registers${bad}`;
    case 'param': return `LXP-5 parameter ${m.p.toString(16)}h = ${m.v}`;
    case 'request': return `LXP-5 request: ${{ 0x60: 'active setup', 0x61: `register ${(m.arg ?? 0) + 1}`, 0x62: `parameter ${m.arg}`, 0x64: 'all registers' }[m.req] || m.req.toString(16)}`;
    case 'store': return `LXP-5 store the active setup into register ${m.n + 1}`;
    case 'load': return `LXP-5 load register ${m.n + 1}`;
    default: return 'LXP-5 message';
  }
}
function libraryItems(msgs) {
  const items = [];
  for (const raw of msgs) {
    const m = parse(raw);
    if (m?.kind === 'register' && m.ok) items.push({ key: `r${m.n}`, label: `Register ${m.n + 1}`, name: nameOf(m.data), object: 'effect', data: m.data, msgs: [Uint8Array.from(raw)] });
    else if (m?.kind === 'setup' && m.ok) {
      const r = registerOf(m.data);
      items.push({ key: `e${items.length}`, label: 'Active setup', name: nameOf(r), object: 'effect', data: r, msgs: [Uint8Array.from(raw)] });
      items.push({ key: `s${items.length}`, label: 'Settings (from the active setup)', name: '', object: 'system', data: settingsOf(m.data), msgs: [Uint8Array.from(raw)] });
    } else if (m?.kind === 'all' && m.ok) {
      for (let i = 0; i < 128; i++) {
        const d = m.data.slice(i * SIZE, (i + 1) * SIZE);
        items.push({ key: `r${i}`, label: `Register ${i + 1}`, name: nameOf(d), object: 'effect', data: d, msgs: [Uint8Array.from(registerMessage(i, d, m.ch))] });
      }
    } else if (m?.kind !== 'request') items.push({ key: `x${items.length}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: [raw] });
  }
  return items;
}

// ------------------------------------------------------------------ Head Library translator
// toCommon: DLY/RVB becomes effects.delay (DELAY, FDBK) and effects.reverb (RTIME, SIZE, PREDLY, RLVL); PTCH/DLY
// effects.pitch (PITCH on: the interval), effects.delay (MDELAY, MFDBK) and effects.reverb; each value as a
// fraction of the MRC's steps. Exact bytes in extra (family 'lexicon-lxp5'). fromCommon: the same family loads
// the bytes; anything else picks the algorithm (pitch -> PTCH/DLY), starts from neutral settings, sets what
// maps and keeps the name of the register it replaces.
const FAMILY = 'lexicon-lxp5';
function frac(d, name) {
  const it = findItem(algOf(d), name);
  if (!it) return undefined;
  const v = it.send === 'pitch' ? itemValue(it, d) : d[offsetOf(it.p)];
  const n = it.pair != null && it.slot === it.coarseSlot ? PAIRS[it.pair].coarse : it.steps;
  return Math.max(0, Math.min(1, v / Math.max(1, n - 1)));
}
function setFrac(d, name, f, r, what) {
  const it = findItem(algOf(d), name);
  if (!it || f === undefined || f === null || Number.isNaN(f)) return;
  const n = it.pair != null && it.slot === it.coarseSlot ? PAIRS[it.pair].coarse : it.steps;
  d[offsetOf(it.p)] = Math.round(Math.max(0, Math.min(1, f)) * (n - 1));
  r?.approximated.push(what || name);
}
function toCommon(d) {
  const a = algOf(d);
  const effects = {};
  if (a === 1 || a === 2) {
    effects.reverb = { type: 'Room', time: frac(d, 'RTIME') ?? 0.5, level: frac(d, 'RLVL') ?? 1, size: frac(d, 'SIZE') };
    if (a === 1) effects.reverb.preDelay = frac(d, 'PREDLY');
    effects.delay = { type: algName(d), time: frac(d, a === 1 ? 'DELAY' : 'MDELAY') ?? 0.5, feedback: frac(d, a === 1 ? 'FDBK' : 'MFDBK'), level: 1 };
    if (a === 2) {
      const it = findItem(2, 'PITCH');
      const v = itemValue(it, d);
      if (v) effects.pitch = { type: TABLES[it.t][v], level: 1 };
    }
  }
  return { model: 1, kind: 'effect', effects, extra: { family: FAMILY, model: 'lexicon-lxp5', algorithm: algName(d), data: Array.from(d.slice(0, SIZE)), match: hashBytes(d.slice(0, SIZE)) } };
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
  const on = (e) => e && (e.level ?? 1) > 0;
  const a = on(fx.pitch) || /PITCH|SHIFT|OCTAV|HARMON/i.test(String(fx.modulation?.type || '')) ? 2 : on(fx.reverb) || on(fx.delay) ? 1 : -1;
  if (a < 0) {
    r.dropped.push('No effect in the source sound: the register keeps its algorithm and settings');
    return { data: Uint8Array.from(base || startSetup(1)), report: tidy(r) };
  }
  const d = startSetup(a);
  r.approximated.push(`Algorithm ${ALGS.find((g) => g.v === a).name}, starting from neutral settings`);
  if (fx.reverb) { setFrac(d, 'RTIME', fx.reverb.time, r, 'Reverb time'); setFrac(d, 'SIZE', fx.reverb.size, r, 'Room size'); setFrac(d, 'RLVL', fx.reverb.level, r, 'Reverb level'); if (a === 1) setFrac(d, 'PREDLY', fx.reverb.preDelay, r, 'Pre-delay'); }
  if (fx.delay) { setFrac(d, a === 1 ? 'DELAY' : 'MDELAY', fx.delay.time, r, 'Delay time'); setFrac(d, a === 1 ? 'FDBK' : 'MFDBK', fx.delay.feedback, r, 'Delay feedback'); }
  for (const k of Object.keys(fx)) if (!['reverb', 'delay', 'pitch', 'modulation'].includes(k)) r.dropped.push(`Effect ${k}`);
  if (base) for (let i = 0; i < NAME_LEN; i++) d[NAME_AT + i] = base[NAME_AT + i];
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ definition
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const isSetup = (r) => parse(r)?.kind === 'setup';
async function fetchRegister(api, n) {
  return api.request(requestMessage(REQ.register, n, chOf(api.ctx)), (r) => { const m = parse(r); return m?.kind === 'register' && m.n === n; }, (r) => parse(r).data);
}
function sendParam(p, v, d, ctx) {
  if (!p.lxp) return null;
  const ch = chOf(ctx);
  const pp = p.lxp.pp;
  if (pp === PP.foot) return [paramMessage(pp, v, ch), requestMessage(REQ.setup, null, ch)];
  // a patch byte: the unit works out the outputs again (read back)
  // (3n 62 answers at most 7Fh, so a negative output is read with the setup dump)
  if (pp >= PP.patch && pp < 0x40) return [paramMessage(pp, v, ch), requestMessage(REQ.setup, null, ch)];
  return paramMessage(pp, v, ch);
}
/**
 * Messages that load ROM preset i as the unit loads it from its own panel (41h), over a preset of the other algorithm first:
 * a value already held is ignored, and a load over a setup of the same algorithm with another SIZE rebuilds the delays.
 * `back`: the setup read back after (the patch outputs are the unit's).
 */
export function presetMessages(i, ch = 0, back = true) {
  const j = otherPreset(PRESETS[i][1]);
  return [paramMessage(PP.preset, j, ch), paramMessage(PP.alg, PRESETS[j][1], ch), paramMessage(PP.preset, i, ch), ...(back ? [requestMessage(REQ.setup, null, ch)] : [])];
}
const readSetup = (api) => api.request(requestMessage(REQ.setup, null, chOf(api.ctx)), isSetup, (r) => registerOf(parse(r).data));
/** ROM preset i from the unit: it loads the preset, then sends its active setup. The patch outputs are the moment's: left out. */
export const kept = unitPresets({ id: FAMILY, unit: 'LXP-5', what: 'ROM presets', count: PRESETS.length, size: SIZE, read: async (api, i) => {
  api.send(presetMessages(i, chOf(api.ctx), false));
  const d = await readSetup(api);
  if (nameOf(d) !== PRESET_NAMES[i]) throw new Error(`The LXP-5 has "${nameOf(d)}" loaded, not preset ${i + 1}. Try again.`);
  for (let k = 0; k < 4; k++) d[PATCH_AT + 5 * k + 4] = 0;
  return d;
} });
/** Messages that load register n whose algorithm is a: over a ROM preset of the other algorithm first (presetMessages), then 6n 71. */
export function registerLoadMessages(n, a, ch = 0, back = true) {
  const j = otherPreset(a);
  return [paramMessage(PP.preset, j, ch), paramMessage(PP.alg, PRESETS[j][1], ch), loadMessage(n, ch), ...(back ? [requestMessage(REQ.setup, null, ch)] : [])];
}
/** The setup d sent as a dump over the other algorithm first (42h), so the unit sets it up from scratch and keeps the delays. */
export function setupLoadMessages(d, ch = 0) {
  return [paramMessage(PP.alg, tableOf(d[0]) === 2 ? 1 : 2, ch), setupMessage(d, ch)];
}
/** d (register form) with a parameter message from the unit applied (its value knob, a read-back), or null. */
function withParam(m, d) {
  if (m?.kind !== 'param' || !d) return null;
  const x = Uint8Array.from(d);
  if (m.p === PP.alg) x[0] = m.v;
  else if (offsetOf(m.p) != null) x[offsetOf(m.p)] = m.v;
  else return null;
  return x;
}
function withSysParam(m, d) {
  if (m?.kind !== 'param' || !d || sysOffsetOf(m.p) == null) return null;
  const x = Uint8Array.from(d);
  x[sysOffsetOf(m.p)] = m.v;
  return x;
}
/** Ask for the active setup on channel ch: resolves when the unit answers, rejects when it does not (about 0.4 s). */
async function askSetup(api, ch) {
  const bytes = requestMessage(REQ.setup, null, ch);
  if (api.g?.client) {
    const r = await api.g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => isSetup(raw), timeout: 400 });
    if (!isSetup(r?.raw ?? r)) throw new Error('no answer');
    return parse(r.raw ?? r).data;
  }
  return api.request(bytes, isSetup, (r) => parse(r).data);
}
const setChannel = (api, ch) => { if (api.g) api.g.channel = ch; else if (api.ctx) api.ctx.channel = ch; };
/**
 * The pause the unit needs after a message (def.gapAfter; measured in the emulator, tools/lexicon/emu). Its receiver runs in the
 * timer interrupt and parameter messages wait in a 125-event queue, but dumps share one receive buffer and a load stops the
 * main loop while the unit mutes, sets the algorithm up twice and ramps the levels back.
 */
export function gapAfter(bytes) {
  const m = parse(bytes);
  if ((bytes[0] & 0xf0) === 0xc0) return 900; // a load: up to 0.82 s (two set-up passes, a third with another SIZE)
  if (!m) return 0;
  if (m.kind === 'setup') return 900; // up to 0.67 s
  if (m.kind === 'load') return 900;
  if (m.kind === 'param' && (m.p === PP.program || m.p === PP.preset)) return 900;
  if (m.kind === 'param' && m.p === PP.alg) return 450; // up to 0.4 s
  if (m.kind === 'param' && m.p === 14) return 400; // SIZE sets the algorithm up again: 0.32 s
  // a patch byte: its old Dest is set up again (SIZE: up to 0.32 s) before the unit works the outputs out, and the setup dump that
  // reads them back is sent from the RAM as it goes out (a new output on SIZE sets it up again after it is written)
  if (m.kind === 'param' && m.p >= PP.patch && m.p < 0x40) return 350;
  if (m.kind === 'register' || m.kind === 'all') return (bytes.length * 10) / 31.25 + 20;
  return 0;
}
const groupInfo = {
  'Bytes (exact)': { table: true, note: 'Parameters 0-22 as typed numbers (the MRC pages above set them in its steps).' },
  'Value knob': { note: 'What the value knob on the unit sets while a program plays.' },
};
const def = {
  coverage: 'Edits the LXP-5\'s active setup (both algorithms with every page of the Lexicon MRC remote and its value texts, the delay coarse / FINE pairs read as one time, the four patches and their outputs, what the value knob sets, the name), its settings (footswitch, memory protect, MIDI sources) and its 128 registers, and shows the 65 ROM presets. Sends each change as you make it, reads the setup and the registers, stores and loads registers, finds and teaches the MIDI channel, and makes a complete dump. Not checked on hardware: checked against its own firmware running in an emulator.',
  sysex: { manufacturer: [0x06], model: 0x05 },
  minGap: 20,
  gapAfter,
  describe,
  recognise: (raw) => isLxp(raw),
  isOwn: isLxp,
  isRequest,
  simulate,
  libraryItems,
  // the complete dump: all registers (7304 bytes, about 2.3 s on the wire), then the active setup
  requests: [
    { label: 'All registers', bytes: (ctx) => requestMessage(REQ.all, null, chOf(ctx)), timeout: 6000 },
    { label: 'Active setup', bytes: (ctx) => requestMessage(REQ.setup, null, chOf(ctx)) },
  ],
  fullDump: [
    { request: 'All registers', timeout: 6000, quiet: 1000, expect: 1, seconds: 3 },
    { request: 'Active setup', timeout: 3000, quiet: 1000, expect: 1, seconds: 1 },
  ],
  // a setup dump goes back over the other algorithm first, so the unit keeps the delays as sent (setupLoadMessages)
  rewriteOnSend: (raw, ctx) => {
    const m = parse(raw);
    return m?.kind === 'setup' && m.ok ? setupLoadMessages(m.data, chOf(ctx)) : null;
  },
  objects: [
    {
      key: 'effect', page: 'Setup', icon: '◆', label: 'Active setup', size: SIZE,
      init: () => startSetup(1, 'INIT'),
      request: (ctx) => requestMessage(REQ.setup, null, chOf(ctx)),
      match: isSetup,
      decode: (raw) => registerOf(parse(raw).data),
      // a parameter message (the unit's value knob and panel), a register dump, or a setup dump read back after a patch change,
      // Send or Store: from that the patch outputs only (they are the unit's; the other values are as sent, and a reply that comes
      // after newer edits must not undo them). Get, Play, Find and Teach take the whole setup.
      receive: (raw, data) => {
        const m = parse(raw);
        const x = withParam(m, data);
        if (x) return x;
        if (!m?.ok) return null;
        if (m.kind === 'register') return m.data;
        if (m.kind !== 'setup') return null;
        const r = registerOf(m.data);
        if (!data) return r;
        const y = Uint8Array.from(data);
        for (let k = 0; k < 4; k++) y[PATCH_AT + 5 * k + 4] = r[PATCH_AT + 5 * k + 4];
        return y;
      },
      params: effectParams,
      groupInfo,
      sendParam,
      name: nameOf,
      setName,
      // the name as one text box (generic/namefield.js): 11 characters, printable ASCII (the unit keeps 11, the MRC's
      // name pages write and show 8); each changed character sent as its parameter message, as the MRC sends them
      nameField: {
        length: NAME_LEN, get: nameOf, set: (d, t) => { setName(d, t, NAME_LEN); return d; },
        chars: charRange(32, 126), group: 'Name',
        help: 'Printable ASCII; the MRC shows the first 8',
        send: (d, ctx, before) => changedAt(d, before, NAME_AT, NAME_LEN).map((i) => paramMessage(PP.name + i, d[NAME_AT + i], chOf(ctx))),
      },
      category: () => 'none',
      patchKinds: ['effect'],
      toCommon,
      fromCommon,
      cols: 4,
      note: 'The LXP-5 shows only a program number: the names and value texts are those of the Lexicon MRC remote. Each change is sent at once, as the MRC sends it. Get reads the active setup; Send sets it value by value.',
      toSyx: (data, ctx) => editMessages(data, chOf(ctx)).flat(),
      fromSyx: (msgs) => { for (const r of msgs) { const m = parse(r); if (m?.ok && m.kind === 'setup') return registerOf(m.data); if (m?.ok && m.kind === 'register') return m.data; } return null; },
      sendAll: { label: 'Send to the active setup', title: 'Sends every value, then reads the setup back (the patch outputs are the unit\'s)', build: (data, ctx) => [...editMessages(data, chOf(ctx)), requestMessage(REQ.setup, null, chOf(ctx))] },
      // the Generator page (queue row 62): the algorithm first and its own part, then the MRC pages, the value knob and
      // the patches (the bytes as typed numbers left alone); the whole setup value by value, then the changes
      generator: fxGenerator({ params: effectParams, alg: 'alg', shorter: 'time' }),
      actions: [
        { label: 'Store into register', title: 'Send this setup value by value, then store the active setup into a register', run: async (api) => {
          const r = await api.form('Store into register', [{ key: 'n', label: 'Register (1-128)', value: 1, type: 'number', min: 1, max: 128 }]);
          if (!r) return;
          const n = Math.max(1, Math.min(128, Number(r.n) || 1)) - 1;
          const ch = chOf(api.ctx);
          api.send([...editMessages(api.data, ch), storeMessage(n, ch), requestMessage(REQ.setup, null, ch)]);
        } },
        { label: 'Find the MIDI channel', title: 'Ask the LXP-5 on each channel and use the one it answers on', run: async (api) => {
          for (let ch = 0; ch < 16; ch++) {
            let d = null;
            try { d = await askSetup(api, ch); } catch { d = null; }
            if (!d) continue;
            setChannel(api, ch);
            api.setData(registerOf(d));
            api.toast?.(`The LXP-5 answers on MIDI channel ${ch + 1}.`, 'good');
            return;
          }
          api.toast?.('The LXP-5 answered on no channel.', 'warn');
        } },
        { label: 'Teach the MIDI channel', title: 'The unit takes the channel of a message that comes while its button is held', run: async (api) => {
          const r = await api.form('Teach the MIDI channel', [{ key: 'ch', label: 'New MIDI channel (1-16)', value: chOf(api.ctx) + 1, type: 'number', min: 1, max: 16 }],
            'OK', 'Hold the button on the LXP-5, press OK, and keep holding it until the editor says the channel is set.');
          if (!r) return;
          const ch = Math.max(1, Math.min(16, Number(r.ch) || 1)) - 1;
          let d = null;
          try { d = await askSetup(api, ch); } catch { d = null; }
          if (!d) { api.toast?.('The LXP-5 did not answer: was its button held?', 'warn'); return; }
          setChannel(api, ch);
          api.setData(registerOf(d));
          api.toast?.(`The LXP-5 listens on MIDI channel ${ch + 1}. Release its button.`, 'good');
        } },
      ],
      slots: {
        label: 'Registers and presets', banks: [[0, 'Registers 1-128'], [1, 'Presets 1-65 (ROM)']],
        count: (bank) => (bank ? PRESETS.length : 128),
        slotLabel: (bank, i) => `${bank ? 'P' : 'R'}${i + 1}`,
        note: (bank) => (bank ? 'Edit reads the preset from the unit, which has to be connected. The LXP-5 loads it for that, so store your changes first. Each is read once and kept in the Branch Library. Play loads it on the unit, as its panel does.'
          : 'Edit reads the register; Store writes it; Play loads it.'),
        names: (bank) => (bank === 1 ? PRESET_NAMES : null),
        writable: (bank) => bank === 0,
        name: nameOf,
        recall: (bank, i, ctx) => (bank ? presetMessages(i, chOf(ctx)) : [loadMessage(i, chOf(ctx)), requestMessage(REQ.setup, null, chOf(ctx))]),
        // Play: the unit ignores a load of the program it has loaded, and a load over the same algorithm with another SIZE
        // rebuilds the delays: load over a ROM preset of the other algorithm first, then read the setup back
        play: async (api, bank, i) => {
          const ch = chOf(api.ctx);
          if (bank === 1) api.send(presetMessages(i, ch, false));
          else api.send(registerLoadMessages(i, (await fetchRegister(api, i))[0], ch, false));
          api.setData(await readSetup(api));
        },
        fetch: async (api, bank, i) => (bank === 1 ? kept.fetch(api, i) : fetchRegister(api, i)),
        scanBank: async (api, bank, onName) => {
          if (bank === 1) { PRESET_NAMES.forEach((s, i) => onName(i, s)); return; }
          for (let i = 0; i < 128; i++) onName(i, nameOf(await fetchRegister(api, i)));
        },
        store: (_bank, i, ctx, data) => [registerMessage(i, data, chOf(ctx))],
      },
    },
    {
      key: 'system', page: 'Settings', icon: '⚙', label: 'Settings', size: SYS_SIZE,
      init: () => { const d = new Uint8Array(SYS_SIZE); d[9] = NONE; d[10] = 1; return d; },
      request: (ctx) => requestMessage(REQ.setup, null, chOf(ctx)),
      match: isSetup,
      decode: (raw) => settingsOf(parse(raw).data),
      receive: (raw, data) => { const m = parse(raw); return withSysParam(m, data) || (m?.ok && m.kind === 'setup' ? settingsOf(m.data) : null); },
      params: settingsParams,
      sendParam,
      cols: 3,
      note: 'The rest of the active setup: the program and algorithm loaded, the footswitch, memory protect, a MIDI source for each of parameters 0-22, and the delays in the unit\'s own panel steps. Each change is sent at once.',
      toSyx: (data, ctx) => settingsParams.filter((p) => p.lxp && !p.readOnly).map((p) => paramMessage(p.lxp.pp, readParam(data, p), chOf(ctx))).flat(),
      fromSyx: (msgs) => { for (const r of msgs) { const m = parse(r); if (m?.ok && m.kind === 'setup') return settingsOf(m.data); } return null; },
    },
  ],
  midiNotes: [
    'SysEx F0 06 05 <function, channel> ... F7 on the unit MIDI channel. Data bytes are 7-bit; the checksum is their sum AND 7Fh. While its button is held, the unit takes a message on any channel and keeps that channel (Teach the MIDI channel); a program change then stores the active setup into that register.',
    'Requests (3n): 60 active setup (0n 5E, 94 bytes), 61 rr register (1n rr 39, 57 bytes), 62 pp parameter (2n pp vv), 64 all registers (4n 39 00).',
    'Parameters (2n pp vv): 0-22 the algorithm parameters, 17h-1Eh the delays in panel steps, 1Fh-2Bh the name block and what the value knob sets, 2Ch-3Fh the patches, 40h program (loads it), 41h ROM preset (loads it), 42h algorithm, 43h footswitch, 44h memory protect, 45h MIDI sources, 46h-5Ch a MIDI source per parameter. A value equal to the one held is ignored.',
    'The ROM presets (programs 128-192) are loaded with 41h; the value knob and the panel send their changes as 2n messages.',
  ],
};

export default withUnitPresets(def, kept);

export const _test = { simulate, toCommon, fromCommon, sendParam, describe, libraryItems, registerOf, withParam, withSysParam };
