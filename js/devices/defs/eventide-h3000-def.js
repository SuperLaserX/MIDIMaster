// Eventide H3000 family (OS 2.17 of the upgrade set and High Tide, 2.16 of the H3000SE, the H3500 DFX): one definition for three models.
// Every setting, range and text is what the OS shows in the emulator (eventide-h3000-data.js, made by tools/eventide/h3000/make_data.mjs);
// the messages are in eventide-h3000-format.js; all of it is checked against the OS (tools/eventide/h3000/check_editor.mjs).
//
//   program   the current edit. A setting goes out at once as an NRPN of the loaded program; a new algorithm as a program change, which
//             loads the program the algorithm starts with. What no NRPN reaches (patches, names, ...) goes with the whole program (Send).
//   presets   the preset memory: the unit sends and takes it only whole
//   map       the program change map
//   levels    the unit's own levels and bypass
//
// The unit's SysEx writes any memory it names and calls any address, so nothing goes out but the three dumps the unit sends itself
// (`parse` in the format file refuses the rest, also from files: skipOnSend). NRPN 2018h-201Bh are never sent: they change patches.
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy as tidyReport } from './translate-helpers.js';
import { programList } from '../generic/program-list.js';
import { fxGenerator } from './fx-generator.js';
import { LISTS, ALGORITHMS, PRESET_NAMES, PRESET_NAMES_H3500, PRESETS_OF, START_H3500 } from './eventide-h3000-data.js';
import * as F from './eventide-h3000-format.js';
import { firmwarePresets, withFirmware } from './firmware-presets.js';
import { presetsIn, split } from './eventide-h3000-firmware.js';

export const SIZE = 352; // the longest program has 343 bytes; its real length is in the program
export const AREA = F.PRESETS_END - F.PRESETS_AT;
export const NAME = 15, NAME_AT = 10, SOFT_NAME = 8, NONE = 0xffff;
const FAMILY = 'eventide-h3000';
const range = (a, b) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dev = (ctx) => (ctx?.deviceId ?? 0) & 0x7f;
const chan = (ctx) => (ctx?.channel ?? 0) & 15;
const hex = (s) => Uint8Array.from(s.replace(/\((\d+)\)/g, (_, n) => '00'.repeat(Number(n))).match(/../g) ?? [], (x) => parseInt(x, 16));
/** The unit's program (100-123) whose algorithm d has: both samplers are algorithm 120, byte A2h makes it the stereo one. */
export const kindOf = (d) => (d[8] === 120 && d[0xa2] ? 121 : d[8]);
export const algOf = (d) => (ALGORITHMS[kindOf(d)] ? kindOf(d) : 107);
const w16 = (d, o) => (d[o] << 8) | d[o + 1], s16 = (d, o) => (w16(d, o) << 16) >> 16;
const put16 = (d, o, v) => { d[o] = (v >> 8) & 255; d[o + 1] = v & 255; };

export const MODELS = {
  h3000: { key: 'h3000', model: 'H3000', name: 'H3000 with OS 2.17', algs: Object.keys(ALGORITHMS).map(Number).filter((a) => a !== 113), spans: PRESETS_OF.h3000, roms: 'ROM 2 to ROM 5' },
  se: { key: 'se', model: 'H3000SE', name: 'H3000SE with OS 2.16', algs: range(100, 119), spans: PRESETS_OF.se, roms: 'ROM 2 to ROM 5' },
  h3500: { key: 'h3500', model: 'H3500', name: 'H3500', algs: Object.keys(ALGORITHMS).map(Number).filter((a) => a !== 113), spans: PRESETS_OF.h3500, names: PRESET_NAMES_H3500, start: START_H3500, roms: 'ROM 2 to ROM 4' },
};
/** The program algorithm `a` starts with (the unit's programs 100-123). */
function startOf(M, a) {
  const A = M.algs.includes(a) ? ALGORITHMS[a] : null; if (!A) return null;
  const d = hex(A.init); for (const [x, o, v] of M.start ?? []) if (x === a) d[o] = v;
  return d;
}
export const baseOf = (M) => (id) => (id & 255 ? null : startOf(M, id >> 8));
const wide = (d) => { const x = new Uint8Array(SIZE); x.set(d.subarray(0, SIZE)); return x; };
export const bodyOf = (d) => d.slice(0, F.lengthOf(d));

// ------------------------------------------------------------------ texts
const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const keyName = (v) => (v > 127 ? `Cx (${v})` : `${KEYS[v % 12]}${v < 12 ? 'x' : Math.floor(v / 12) - 1}`);
const HERTZ = [9, 10, 10, 11, 12, 12, 13, 14, 14, 15];
/** Lowest note l of the pitch detector with span h: semitones above D, an octave higher for each step of the span. */
export const lowName = (l, h) => { const n = 12 * h + l - 10; if (n < 0) return `${HERTZ[n + 10]} Hz`; const k = KEYS[n % 12]; return `${k[0]}${Math.floor(n / 12)}${k[1] ?? ''}`; };
const side = (v, mid) => (v === mid ? 'C' : v < mid ? `L ${mid - v}` : `R ${v - mid}`);
const dec = (v, n) => (v / 10 ** n).toFixed(n);
const CHARS = ' 0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz!#$%&@?+-*=^<>()[]{}.,:;\'"`_/|';
const text = (d, o, n) => String.fromCharCode(...d.subarray(o, o + n)).replace(/\0/g, ' ');
const putText = (d, o, n, t) => { for (let i = 0; i < n; i++) { const c = t[i] ?? ' '; d[o + i] = CHARS.includes(c) ? c.charCodeAt(0) : 32; } return d; };
export const nameOf = (d) => text(d, NAME_AT, NAME).trimEnd();

/** How a setting of format `f` is shown: the parts of a parameter. */
function shows(f, min, max, off) {
  const [k, a, suffix, odd, mul] = f, end = (s) => (s ? ` ${s}` : '');
  const list = (g) => ({ options: range(min, max).map((v) => [v, g(v)]), control: 'list' });
  switch (k) {
    case 'num': { const over = new Map(odd ?? []); return { format: (v) => over.get(v) ?? `${mul ? v * mul : dec(v, a)}${suffix?.startsWith('%') || suffix?.startsWith('/') || suffix?.startsWith(':') ? suffix : end(suffix)}` }; }
    case 'list': return { options: LISTS[a], ...(LISTS[a].length > 2 ? { control: 'list' } : {}) };
    case 'cents': return { format: (v) => `${v} cents, ${(2 ** (v / 1200)).toFixed(3)}:1`, parse: (t) => { const v = parseFloat(t); return Number.isFinite(v) ? v : null; } };
    case 'key': return list(keyName);
    case 'hi': return { options: range(0, 4).map((h) => [h, `up to C${4 + h}`]), relayout: true, help: 'The range of notes the pitch detector follows. A higher range starts higher too.' };
    case 'lo': return { options: range(min, max).map((v) => [v, lowName(v, 0)]), control: 'list', shown: (d) => ({ options: range(min, max).map((v) => [v, lowName(v, d[off + 1])]) }), help: 'The lowest note the pitch detector follows.' };
    case 'solo': return { format: (v) => (v <= min ? 'polyphonic' : v >= max ? 'solo' : String(v)), help: 'What the pitch detector listens for: from chords (polyphonic) to single notes (solo).' };
    case 'width': return { format: (v) => (v === 0 ? 'mono' : v < 0 ? `${-v} % reversed` : `${v} %`), help: 'The unit draws L and R. Below 0 the sides change places.' };
    case 'front': return { format: (v) => (v === 0 ? 'FRONT' : v === max ? 'BACK' : String(v)) };
    case 'pan': return { format: (v) => side(v, (min + max) / 2) };
    default: throw new Error(`format ${k}`);
  }
}

// ------------------------------------------------------------------ the settings of the algorithms
const LATER = 'The unit takes this only with the whole program: click Send.';
/** NRPNs that are not sent: they open a page of the unit without the address of its "return" key, which then runs program data or foreign code
 *  (a fault of the OS, found by tools/eventide/h3000/traps.mjs). These settings go with the whole program, which opens the first page again. */
export const TRAPS = {
  104: [36, 37, 38, 39], 105: [15, 16, 21, 22, 27, 28, 33, 34, 39, 40, 45, 46, 47, 48, 49, 50], 109: [47, 48, 49, 50], 110: [47, 48, 49, 50], 111: [12, 13, 14, 15, 16, 17, 18], 112: [9, 10, 11, 12],
};
/** What a change of p does over MIDI: [index, scale] or null. A stored value is `scale` times the number sent (-1: the other of two). */
const wireOf = (a, p) => (p[8] == null || TRAPS[a]?.includes(p[8]) ? null : [p[8], p[9] ?? 1]);
const sent = (v, s) => (s < 0 ? 1 - v : v / s);
const LIMIT = 8191;
const HELP = {
  113: { 'output frequency @ 100%': 'The base for the output frequency the unit shows.' },
};
function algorithmParams(M) {
  return M.algs.flatMap((a) => ALGORITHMS[a].params.map((p) => {
    const [group, label, offset, size, min, max, , fmt] = p, { shown, help, ...look } = shows(fmt, min, max, offset), wire = wireOf(a, p), s = p[9] ?? 1;
    const beats = a >= 122 && /^(delay [12]|lfo .*freq)$/.test(label);
    const notes = [HELP[a]?.[label] ?? help, beats ? 'The unit adds this to its beats setting and shows the sum. Below 0, click Send.' : '', wire ? (max / Math.abs(s) > LIMIT ? `Above ${dec(LIMIT * s, fmt[1] ?? 0)}, click Send.` : '') : LATER].filter(Boolean).join(' ');
    return {
      key: `a${a}_${offset}`, label, group, section: 'settings', offset, size, min, max, signed: min < 0, ...look, ...(notes ? { help: notes } : {}),
      ...(s > 1 ? { set: (d, v) => put16(d, offset, Math.abs(v / s) <= LIMIT && !(beats && v < 0) ? clamp(Math.round(v / s) * s, min, max) : v) } : {}),
      ...(a === 112 && max === 34 ? { get: (d) => Math.min(d[offset], max) } : {}), // the start program holds 35, which the unit shows as 34
      dynamic: (d) => ({ hidden: kindOf(d) !== a, ...(kindOf(d) === a && shown ? shown(d) : {}) }),
      send: (v, ctx) => (wire && Math.abs(sent(v, s)) <= LIMIT && !(beats && v < 0) ? F.nrpn(chan(ctx), wire[0], sent(v, s)) : null),
    };
  }));
}
/** Program for algorithm a: the one the unit starts it with. */
export function loadAlgorithm(M, d, a) { const x = startOf(M, a); if (x) { d.fill(0); d.set(x); } return d; }

// ------------------------------------------------------------------ patches
export const SOURCES = ['Patch is disabled', 'Modulation Wheel', 'Pitch Wheel only', 'Pitch Wheel Positive', 'First Note & PW', 'Last Note & PW', 'High Note & PW', 'Low Note and PW', 'Note Offset PW',
  'Quantity of Notes Down', 'First Note Velocity', 'Last Note Velocity', 'High Note Velocity', 'Low Note Velocity', 'Note Velocity', 'First Note Pressure', 'Last Note Pressure', 'High Note Pressure', 'Low Note Pressure',
  'Note Pressure', 'Global Pressure', 'Last Note Release', 'Note Release', 'Velocity and Release', 'Breath Controller', 'Foot Controller', 'Expression Controller', ...range(1, 8).map((n) => `GP Controller # ${n}`),
  'Damper Pedal', 'Notes Down Th', 'Last Velocity Th', 'Global Press. Th', 'Portamento Pedal', 'MIDI Clock Frequency', 'MIDI Clock Period', 'Undefined Small', 'Undefined Large', ...range(1, 4).map((n) => `Soft Function ${n}`), 'Function Generator'];
const keyList = range(0, 127).map((v) => [v, keyName(v)]), count = (n) => range(0, n).map((v) => [v, String(v)]);
/** The third byte of a patch, by its source. */
const EXTRA = (s) => (s >= 4 && s <= 8 ? { label: 'PW Sens', min: 0, max: 240, format: (v) => dec(v, 1), help: 'How far the pitch wheel bends the note.' }
  : s === 14 || s === 19 || s === 22 ? { label: 'Note', options: keyList, control: 'list', help: 'The note this source watches.' }
    : s >= 36 && s <= 38 ? { label: 'Threshold', min: 0, max: 127, help: 'The source counts above this value.' }
      : s === 42 ? { label: 'Controller', options: count(121), control: 'list', help: 'The controller number.' } : s === 43 ? { label: 'Controller', options: count(31), control: 'list', help: 'The controller number.' } : null);
const hasChannel = (s) => s > 0 && s !== 40 && s !== 41 && s < 44;
const NO_NRPN = () => null;
/** The settings of one patch: record at rec(d), range word at rng(d) (null: a trigger). here(d): is it a patch of this algorithm? */
function patchParams(key, group, section, rec, rng, places, here) {
  const src = (d) => d[rec(d)], base = { group, section, offset: 0, send: NO_NRPN }, byte = (i) => ({ get: (d) => d[rec(d) + i], set: (d, v) => { d[rec(d) + i] = v & 255; } });
  const only = (f) => (d) => { if (!here(d)) return { hidden: true }; return f(src(d)); };
  return [
    { ...base, key: `${key}s`, label: 'Source', ...byte(0), options: SOURCES.map((t, i) => [i, t]), control: 'list', help: `What moves this setting. ${LATER}`,
      set: (d, v) => { const o = rec(d); if (EXTRA(v)?.label !== EXTRA(d[o])?.label || !hasChannel(v)) d[o + 2] = 0; if (!hasChannel(v)) d[o + 1] = 0; d[o] = v; }, dynamic: only(() => ({})) },
    { ...base, key: `${key}c`, label: 'Channel', ...byte(1), min: 0, max: 15, options: range(0, 15).map((v) => [v, `Ch+${v}`]), control: 'list', help: 'Added to the base channel of the unit.', dynamic: only((s) => ({ hidden: !hasChannel(s) })) },
    { ...base, key: `${key}x`, label: 'Extra', ...byte(2), min: 0, max: 255, dynamic: only((s) => EXTRA(s) ?? { hidden: true }) },
    ...(rng ? [{ ...base, key: `${key}r`, label: 'Range', get: (d) => s16(d, rng(d)), set: (d, v) => put16(d, rng(d), v), min: -32768, max: 32767, format: (v) => dec(v, places), help: 'How far the full travel of the source moves the setting. Notes move it by a 128th of this for each note.', dynamic: only((s) => ({ hidden: !s })) }] : []),
  ];
}
const allPatches = (M) => M.algs.flatMap((a) => ALGORITHMS[a].patches.flatMap(([label, rec, rng, places], i) => patchParams(`p${a}_${i}`, `Patch: ${label}`, 'patches', () => rec, rng == null ? null : () => rng, places, (d) => kindOf(d) === a)));

// ------------------------------------------------------------------ the common part: function generator and soft functions
const GENERATOR = ['Turned Off', 'Cont. Ramp', 'Cont. Sine', 'Cont. Triangle', 'Cont. Peak', 'Cont. Square Wave', 'Sample & Hold', 'Random Waves', 'Linear Ramp', 'Decaying Ramp', 'Whole Sine Wave', 'Whole Triangle Wave', 'Whole Peak Wave',
  'Full Square Wave', 'Half Sine Wave', 'Half Triangle Wave', 'Half Peak Wave', 'Pulse Wave', 'Triggered S & H', 'Toggle Ramp'];
export const SENS = [20, 50, 100, 200, 500, 1000, 2000, 5000];
export const B = (d) => ALGORITHMS[algOf(d)].block;
const at8 = (o, signed) => ({ offset: 0, get: (d) => (signed ? (d[B(d) + o] << 24) >> 24 : d[B(d) + o]), set: (d, v) => { d[B(d) + o] = v & 255; } });
const at16 = (o) => ({ offset: 0, get: (d) => s16(d, B(d) + o), set: (d, v) => put16(d, B(d) + o, v) });
const yes = () => true;
const softTitle = (d, i) => text(d, B(d) + 8 + SOFT_NAME * i, SOFT_NAME).trim() || `Soft ${i + 1}`;
const commonParams = [
  { key: 'gen', label: 'Function', group: 'Function Generator', section: 'generator', ...at8(4), options: GENERATOR.map((t, i) => [i, t]), control: 'list', help: `A slow wave for the patches, as source "Function Generator". ${LATER}`, send: NO_NRPN },
  { key: 'genAmt', label: 'Amount', group: 'Function Generator', section: 'generator', ...at8(5), min: 0, max: 100, format: (v) => `${v}%`, help: LATER, send: NO_NRPN },
  { key: 'genRate', label: 'Frequency', group: 'Function Generator', section: 'generator', ...at16(6), min: 0, max: 2000, format: (v) => `${dec(v, 2)} Hz`, help: LATER, send: NO_NRPN },
  ...[['Func Amp', 0x2c, 0x28], ['FuncFreq', 0x30, 0x29], ['FuncTrig', 0x34, null]].flatMap(([t, rec, amt], i) => [
    ...patchParams(`g${i}`, `Patch: ${t}`, 'generator', (d) => B(d) + rec, null, 0, yes),
    ...(amt === null ? [] : [{ key: `g${i}a`, label: 'Amount of modulation', group: `Patch: ${t}`, section: 'generator', ...at8(amt, true), min: -100, max: 100, format: (v) => `${v}%`, help: LATER, dynamic: (d) => ({ hidden: !d[B(d) + rec] }), send: NO_NRPN }]),
  ]),
  ...range(0, 3).flatMap((i) => [
    { key: `s${i}v`, label: 'Value', group: `Soft Function ${i + 1}`, section: 'soft', offset: 0, get: (d) => w16(d, B(d) + 0x38 + 2 * i), set: (d, v) => put16(d, B(d) + 0x38 + 2 * i, clamp(2 * Math.round(v / 2), 0, 10000)), min: 0, max: 10000,
      format: (v) => dec(v, 2), help: 'It moves every setting that has this Soft Function as the source of its patch. The unit ignores it until such a patch is sent.', send: (v, ctx) => F.nrpn(chan(ctx), F.FUNCTIONS + F.FN.soft + i, v >> 1) },
    { key: `s${i}s`, label: 'Sens', group: `Soft Function ${i + 1}`, section: 'soft', offset: 0, get: (d) => d[B(d) + i] & 7, set: (d, v) => { d[B(d) + i] = (d[B(d) + i] & ~7) | (v & 7); }, options: SENS.map((t, v) => [v, String(t)]), control: 'list', help: `How fast the wheel of the unit moves it. ${LATER}`, send: NO_NRPN },
    { key: `s${i}p`, label: 'Polarity', group: `Soft Function ${i + 1}`, section: 'soft', offset: 0, get: (d) => (d[B(d) + i] >> 3) & 1, set: (d, v) => { d[B(d) + i] = (d[B(d) + i] & ~8) | (v ? 8 : 0); }, options: [[0, '+'], [1, '+-']], help: `+- also moves the settings down. ${LATER}`, send: NO_NRPN },
  ]),
];

function programParams(M) {
  return [
    { key: 'alg', label: 'Algorithm', group: 'Program', section: 'settings', offset: 8, get: kindOf, options: M.algs.map((a) => [a, `${a} ${ALGORITHMS[a].name}`]), control: 'list', relayout: true,
      help: 'It loads the program the unit starts this algorithm with. Every setting and the name change.', set: (d, a) => loadAlgorithm(M, d, a), send: (a, ctx) => [0xc0 | chan(ctx), a] },
    ...algorithmParams(M), ...allPatches(M), ...commonParams,
  ];
}

/** Takes the factory presets of the user's firmware into use (null: none). Some hold values the dial does not reach: `beyond` lets those pass. */
function useFactory(M, list) {
  M.factory = list; M.beyond = new Set();
  for (const d of list?.values() ?? []) {
    const a = kindOf(d);
    for (const [, , o, size, min, max] of ALGORITHMS[a].params) { const v = readAt(d, o, size, min); if (v < min || v > max) M.beyond.add(`${a}:${o}:${v}`); }
  }
}
const readAt = (x, o, size, min) => (size === 2 ? (min < 0 ? s16(x, o) : w16(x, o)) : min < 0 ? (x[o] << 24) >> 24 : x[o]);
/** Factory preset n as the unit holds it once it is loaded, or null: not known without the user's firmware. */
function factoryOf(M, n) {
  const r = M.factory?.get(n), whole = r && startOf(M, kindOf(r)); whole?.set(r.subarray(0, whole.length)); // some records end a few bytes early: the unit keeps what was there before
  const d = whole ? fit(M, whole) : null;
  if (d) put16(d, 0x1d, F.idOf(n)); // the unit notes the number it was loaded from
  return d ?? (M.algs.includes(n) ? wide(startOf(M, n)) : null);
}

/** A program with every value inside its range, the header and the bytes no page shows as they are; null when it is no program of this model. */
export function fit(M, d) {
  const a = d && kindOf(d); if (!M.algs.includes(a)) return null;
  const A = ALGORITHMS[a], x = wide(d), start = startOf(M, a), len = start.length;
  put16(x, 2, len); x.fill(0, len); x[4] = 0;
  for (const [, , o, size, min, max] of A.params) {
    if (x[o] === start[o] && (size === 1 || x[o + 1] === start[o + 1])) continue; // some start programs hold a value the dial does not reach
    const v = readAt(x, o, size, min), y = clamp(v, min, max);
    if (y !== v && !M.beyond?.has(`${a}:${o}:${v}`)) { if (size === 2) put16(x, o, y); else x[o] = y & 255; }
  }
  return x;
}

// ------------------------------------------------------------------ waiting for the unit
const CLASS = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x1c && raw[2] === 0x60;
/** What the unit shows on the way to its dumps. */
export const DUMPS = 'press FUNCTION. Press > until the display shows Dumps. Press the soft key Dumps';
/** Waits for one of the unit's dumps: nothing asks for them, the user starts them. */
function listen(api, kinds, key, { first = 120000, gap = 15000 } = {}) {
  const tr = api.g?.transport;
  if (!tr?.on) return Promise.reject(new Error('No MIDI input is open. Select one on the Connect page.'));
  api.toast?.(`On the unit, ${DUMPS}, then ${key}.`, 'info');
  return new Promise((resolve, reject) => {
    const got = []; let off = null, timer = null;
    const fail = () => { off?.(); reject(new Error(got.length ? 'The dump is not complete. Start it on the unit again.' : `Nothing arrived. On the unit, ${DUMPS}, then ${key}.`)); };
    timer = setTimeout(fail, first);
    off = tr.on('sysex', (raw) => {
      if (!CLASS(raw)) return;
      const x = F.parse(Array.from(raw)); clearTimeout(timer);
      if (!x) { off(); reject(new Error('The dump arrived damaged. Start it on the unit again.')); return; }
      got.push(x);
      if (kinds.includes(x.kind)) { off(); resolve(x); } else timer = setTimeout(fail, gap);
    });
  });
}

// ------------------------------------------------------------------ the preset memory
export const emptyArea = () => areaOf([F.FIRST, F.LAST]);
export function areaOf(records) { const x = new Uint8Array(AREA).fill(255); let o = 0; for (const r of records) { x.set(r, o); o += r.length; } return x; }
/** The records of the memory, without its first and last mark; null when it is damaged. */
export function recordsOf(area) {
  let o = 0; const out = [];
  while (o + 8 <= area.length) { const n = w16(area, o + 2); if (n < 8 || o + n > area.length) return null; const r = area.slice(o, o + n); out.push(r); o += n; if (w16(r, 0) === 0xffff) return F.validChain(out) ? out.slice(1, -1) : null; }
  return null;
}
const chainOf = (list) => [F.FIRST, ...list, F.LAST];
const sizeOf = (list) => list.reduce((n, r) => n + r.length, 16);
const numberOf = (r) => F.numberOf(w16(r, 0));
const readArea = (ctx) => (ctx?.loaded?.has?.('presets') ? ctx.data?.presets : null) ?? null;
/** The memory with program d under number n, or null when there is no room. */
export function withPreset(M, list, n, d) {
  const r = F.pack(bodyOf(fit(M, d)), F.idOf(n), baseOf(M)); if (!r) return null;
  const at = list.findIndex((x) => numberOf(x) === n), next = at < 0 ? [...list, r] : list.map((x, i) => (i === at ? r : x));
  return sizeOf(next) <= AREA ? next : null;
}
const programOf = (M, r) => { const d = F.unpack(r, baseOf(M)); return d ? fit(M, d) : null; };
const presetName = (M, r) => { const d = programOf(M, r); return d ? nameOf(d) : '(unknown algorithm)'; };

// ------------------------------------------------------------------ pacing
/** The pause after a message (def.gapAfter; the time on the cable is added). CPU cycles measured in the emulator, read as a 1 MHz clock: the slowest algorithm loads in 3.5 million, one NRPN is shown in up to 60 000. */
export function gapAfter(b) {
  const s = b[0] & 0xf0;
  if (s === 0xc0) return 4000;
  if (s === 0xb0) return b[1] === 38 ? 60 : 0;
  if (!CLASS(b)) return 0;
  const x = F.parse(Array.from(b));
  return x ? { current: 4000, presets: 300, relist: 4000, map: 1000 }[x.kind] : 0;
}

// ------------------------------------------------------------------ changes made on the unit
/** Reads NRPNs one controller at a time: [number, signed value] when one is complete. */
function nrpnIn(st, m) {
  if (![6, 38, 98, 99].includes(m[1])) return null;
  const s = (st[m[0]] ??= {}); s[m[1]] = m[2];
  if (m[1] !== 38 || s[99] === undefined || s[98] === undefined || s[6] === undefined) return null;
  const v = (s[6] << 7) | m[2]; return [(s[99] << 7) | s[98], v > 8191 ? v - 16384 : v];
}
/** A change the unit reports, put into the program or the levels: the object's key, or null. */
export function applyNrpn(data, n, v) {
  if (n >= F.FUNCTIONS) {
    const k = n - F.FUNCTIONS;
    if (k <= 4 && data.levels) { data.levels[k] = k === 4 ? (v ? 1 : 0) : clamp(v, -48, 0) & 255; return 'levels'; }
    if (k >= 16 && k < 20 && data.program) { put16(data.program, B(data.program) + 0x38 + 2 * (k - 16), clamp(2 * v, 0, 10000)); return 'program'; }
    return null;
  }
  const d = data.program, A = d && ALGORITHMS[kindOf(d)]; if (!A) return null;
  if (d[8] === 122 && n === 32) return null; // the unit reports the tempo under the number of the mix
  const p = A.params.find((x) => x[8] === n && Math.abs(x[9] ?? 1) >= 1); if (!p) return null;
  const [, , o, size, min, max] = p, y = clamp((min >= 0 && v < 0 ? v + 16384 : v) * Math.abs(p[9] ?? 1), min, max); // the unit's large values take the sign's place
  if (size === 2) put16(d, o, y); else d[o] = y & 255;
  return 'program';
}
const link = { g: null, off: null };
function follow(g) {
  if (link.g === g) return;
  link.off?.(); link.g = g; link.off = null;
  if (!g.transport?.on) return;
  const st = {}, due = new Set(); let timer = null;
  const off = g.transport.on('midi', (m) => {
    if ((m[0] & 0xf0) !== 0xb0) return;
    const x = nrpnIn(st, m), key = x && applyNrpn(g.objectData ?? {}, ...x); if (!key) return;
    due.add(key); timer ??= setTimeout(() => { timer = null; for (const k of due) g.emit?.('object', k); due.clear(); }, 80);
  });
  link.off = () => { off?.(); clearTimeout(timer); };
}

// ------------------------------------------------------------------ Head Library
const KIND = { reverb: [107, 114], delay: [108, 109, 110], pitch: [100, 101, 102, 103, 104, 116], comb: [105, 106], phaser: [119] };
const paramAt = (a, re) => ALGORITHMS[a].params.find((p) => re.test(p[1]));
const valueAt = (d, p) => (p[3] === 2 ? (p[4] < 0 ? s16(d, p[2]) : w16(d, p[2])) : p[4] < 0 ? (d[p[2]] << 24) >> 24 : d[p[2]]);
const setAt = (d, p, v) => { const y = clamp(Math.round(v), p[4], p[5]); if (p[3] === 2) put16(d, p[2], y); else d[p[2]] = y & 255; };
const unit01 = (v) => clamp(v, 0, 1);
const seconds = (t) => (/^\d/.test(t) ? parseFloat(t) : Infinity);
const PARTS = { mix: /^(mix|left mix|loop mix)$/, time: /^(reverb time|decay open)$/, pre: /^predelay$/, ms: /^(delay 1|loop delay|left delay)$/, fb: /^(feedback|loop feedback|left feedback|feedback amt)$/ };
function toCommon(M, d) {
  const a = algOf(d), name = ALGORITHMS[a].name, effects = {}, get = (k) => { const p = paramAt(a, PARTS[k]); return p ? valueAt(d, p) : NaN; };
  const mix = get('mix'), level = Number.isFinite(mix) ? mix / 100 : 1, on = (k) => KIND[k].includes(a);
  if (on('reverb')) {
    const p = paramAt(a, PARTS.time), s = seconds(LISTS[p[7][1]].find((x) => x[0] === valueAt(d, p))?.[1] ?? '');
    effects.reverb = { type: name, level, ...(Number.isFinite(s) ? { seconds: s, time: unit01(s / 20) } : { time: 1 }), preDelayMs: get('pre'), preDelay: unit01(get('pre') / 500) };
  } else if (on('delay')) {
    const t = a === 108 ? get('ms') / 10 : get('ms');
    effects.delay = { type: name, level, ms: t, time: unit01(t / 2000), feedback: unit01(Math.abs(get('fb')) / 100) };
  } else if (on('pitch')) effects.modulation = { type: 'PITCH SHIFT', level };
  else if (on('comb')) effects.modulation = { type: 'CHORUS', level };
  else if (on('phaser')) effects.modulation = { type: 'PHASER', level, feedback: unit01(Math.abs(get('fb')) / 100) };
  else effects.modulation = { type: name, level };
  const data = Array.from(bodyOf(d));
  return { model: 1, kind: 'effect', name: nameOf(d).trim(), effects, extra: { family: FAMILY, model: M.model, algorithm: name, data, match: hashBytes(Uint8Array.from(data.slice(8))) } };
}
function fromCommon(M, c, base) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === FAMILY && Array.isArray(x.data)) {
    const d = fit(M, wide(Uint8Array.from(x.data, (v) => v & 255)));
    if (d) { r.mapped.push(`Program (exact, ${ALGORITHMS[kindOf(d)].name})`); return { data: d, report: tidyReport(r) }; }
    r.dropped.push(`Algorithm ${x.algorithm ?? ''} (the ${M.model} does not have it)`);
  }
  const fx = c?.effects ?? {}, on = (k) => fx[k] && (fx[k].level ?? 1) > 0, mod = on('modulation') ? 'modulation' : on('chorus') ? 'chorus' : null;
  const kind = on('reverb') ? 'reverb' : on('delay') ? 'delay' : mod;
  if (!kind) { r.dropped.push('No reverb, delay or modulation in the source: the program stays as it is'); return { data: base ? wide(base) : wide(startOf(M, 107)), report: tidyReport(r) }; }
  const t = String(fx[kind].type ?? '');
  const a = kind === 'reverb' ? (/room|ambien/i.test(t) ? 114 : 107) : kind === 'delay' ? (/tap/i.test(t) ? 108 : /ping|dual|stereo|2/i.test(t) ? 110 : 109) : /pitch|shift|octav|harmon|detune/i.test(t) ? 101 : /phas/i.test(t) ? 119 : /flang/i.test(t) ? 110 : 105;
  const d = wide(startOf(M, a)), put = (k, v, what) => { const p = paramAt(a, PARTS[k]); if (p && Number.isFinite(v)) { setAt(d, p, v); r.approximated.push(what); } };
  r.mapped.push(`${kind[0].toUpperCase()}${kind.slice(1)} as ${ALGORITHMS[a].name}`);
  if (Number.isFinite(fx[kind].level)) { put('mix', fx[kind].level * 100, 'Mix'); const p = paramAt(a, /^right mix$/); if (p) setAt(d, p, fx[kind].level * 100); }
  if (kind === 'reverb') {
    const s = fx.reverb.seconds ?? (Number.isFinite(fx.reverb.time) ? fx.reverb.time * 20 : NaN);
    if (Number.isFinite(s)) { const list = LISTS[paramAt(a, PARTS.time)[7][1]]; const best = list.reduce((b, y) => (Math.abs(seconds(y[1]) - s) < Math.abs(seconds(b[1]) - s) ? y : b)); put('time', best[0], 'Reverb time'); const p = paramAt(a, /^decay close$/); if (p) setAt(d, p, best[0]); }
    put('pre', fx.reverb.preDelayMs ?? (Number.isFinite(fx.reverb.preDelay) ? fx.reverb.preDelay * 500 : NaN), 'Pre-delay');
  } else if (kind === 'delay') {
    const ms = fx.delay.ms ?? (Number.isFinite(fx.delay.time) ? fx.delay.time * 2000 : NaN);
    put('ms', a === 108 ? ms * 10 : ms, 'Delay time'); put('fb', (fx.delay.feedback ?? NaN) * 100, 'Feedback');
  } else put('fb', (fx[kind].feedback ?? NaN) * 100, 'Feedback');
  for (const k of Object.keys(fx)) if (k !== kind && !(k === 'chorus' && kind === 'modulation')) r.dropped.push(`Effect ${k} (a program has one algorithm)`);
  putText(d, NAME_AT, NAME, String(c?.name ?? (base ? nameOf(base) : '') ?? ''));
  if (!nameOf(d)) putText(d, NAME_AT, NAME, ALGORITHMS[a].name);
  return { data: d, report: tidyReport(r) };
}

// ------------------------------------------------------------------ demo mode: the unit as its OS acts
export function simulate(M) {
  const st = { dev: 0, current: startOf(M, 107), area: null, map: initMap(), levels: initLevels(), bank: 0 };
  const demo = [[107, 'LONG HALL'], [109, 'SLOW ECHO'], [101, 'WIDE VOICE']].map(([a, t], i) => F.pack(putText(startOf(M, a), NAME_AT, NAME, t), F.idOf(i), baseOf(M)));
  st.area = areaOf(chainOf(demo));
  const load = (n) => {
    const own = recordsOf(st.area)?.find((r) => numberOf(r) === n), rom = factoryOf(M, n);
    if (rom) st.current = bodyOf(rom); else if (own) st.current = F.unpack(own, baseOf(M));
  };
  const cc = {};
  return {
    state: st,
    /** What the unit sends from its Dump Data Functions. */
    panel(key) {
      if (key === 'DumpEdit') return [F.currentDump(st.dev, st.current)];
      if (key === 'Dump Pre') return F.presetsDump(st.dev, chainOf(recordsOf(st.area)));
      return key === 'Dump Map' ? [F.mapDump(st.dev, st.map)] : [];
    },
    handle(b) {
      if ((b[0] & 0xf0) === 0xc0) { load(b[1] >= 100 ? b[1] : 100 * st.bank + b[1]); return []; }
      if ((b[0] & 0xf0) === 0xb0) {
        const x = nrpnIn(cc, b); if (!x) return [];
        if (x[0] === F.FUNCTIONS + F.FN.bank) { st.bank = clamp(x[1], 0, 9); return []; }
        const p = x[0] < F.FUNCTIONS && ALGORITHMS[kindOf(st.current)].params.find((y) => y[8] === x[0]);
        applyNrpn({ program: st.current, levels: st.levels }, x[0], p?.[9] === -1 ? 1 - x[1] : x[1]);
        return [];
      }
      const x = F.parse(Array.from(b));
      if (!x || x.dev !== st.dev) return b[0] === 0xf0 ? [] : null;
      if (x.kind === 'current') st.current = Uint8Array.from(x.data);
      else if (x.kind === 'map') st.map = Uint8Array.from(x.data);
      else if (x.kind === 'presets') st.area = areaOf(x.records);
      return [];
    },
  };
}

// ------------------------------------------------------------------ the unit's levels
/** Four levels in dB and the bypass, as a unit starts fresh. */
export const initLevels = () => Uint8Array.of(248, 248, 248, 248, 1);
export function initMap() { const x = new Uint8Array(F.MAP_SIZE); for (let i = 0; i < 128; i++) put16(x, 2 * i, i < 24 ? (i === 13 ? NONE : 100 + i) : NONE); return x; }

// ------------------------------------------------------------------ the definition of a model
export function buildDef(key) {
  const M = MODELS[key];
  const rom = new Set(M.spans.flatMap(([a, b]) => range(a, b))), romName = (n) => M.names?.[n] ?? PRESET_NAMES[n] ?? '';
  const own = range(0, 999).filter((n) => !rom.has(n)); // the numbers a preset of the user can have: the unit plays its own preset under the others
  const hundreds = range(1, 9).map((h) => [h, [...rom].filter((n) => Math.floor(n / 100) === h).sort((x, y) => x - y)]).filter(([, l]) => l.length);
  const inBank = (bank) => (bank ? hundreds.find(([h]) => h === bank)[1] : own), at = (bank, i) => inBank(bank)[i];
  const placeOf = (n) => (rom.has(n) ? [Math.floor(n / 100), inBank(Math.floor(n / 100)).indexOf(n)] : [0, own.indexOf(n)]);
  const recall = (n, ctx) => (n >= 100 && n < 128 ? [[0xc0 | chan(ctx), n]] : [...F.nrpn(chan(ctx), F.FUNCTIONS + F.FN.bank, Math.floor(n / 100)), [0xc0 | chan(ctx), n % 100]]);
  const checked = (raw) => { const x = F.parse(Array.from(raw)); return x && (x.kind !== 'current' || M.algs.includes(x.data[8])) ? x : null; };
  const romNames = new Map([...rom].map((n) => [n, romName(n)]));
  const firmware = firmwarePresets({
    id: `eventide-${key === 'se' ? 'h3000se' : key}`, unit: M.model, what: 'factory presets',
    why: `The ${M.model} sends a factory preset only when you start a dump on the unit, one preset at a time.`,
    file: `all program ROMs of the ${M.name} (${M.roms}) together`,
    join: (files) => presetsIn(files, { names: romNames, algs: M.algs }),
    find: (t) => (split(t) ? t : null),
    complete: (t) => split(t)?.size === rom.size,
    changed: (t) => useFactory(M, t && split(t)),
  });
  const params = programParams(M), algNames = M.algs.map((a) => ALGORITHMS[a].name);

  const readProgram = async (api) => { const x = await listen(api, ['current'], 'DumpEdit'), d = fit(M, x.data); if (!d) throw new Error(`The ${M.model} editor does not know algorithm ${x.data[8]}.`); return d; };
  const readPresets = async (api) => { const x = await listen(api, ['presets'], 'Dump Pre', { first: 180000 }); return areaOf(x.records); };
  const keepArea = (api, area) => { if (api.g?.setObjectData) api.g.setObjectData('presets', area); };

  const program = {
    key: 'program', page: 'Program', icon: '◆', label: 'Program', size: SIZE, cols: 4,
    init: () => wide(startOf(M, 107)),
    fetchOnOpen: false, // the user starts each dump on the unit
    fetch: readProgram,
    receive: (raw) => { const x = checked(raw); return x?.kind === 'current' ? fit(M, x.data) : null; },
    params,
    sections: [{ key: 'settings', label: 'Settings' }, { key: 'patches', label: 'Patches' }, { key: 'soft', label: 'Soft Functions' }, { key: 'generator', label: 'Function Generator' }],
    nameField: [
      { length: NAME, chars: CHARS, get: nameOf, set: (d, t) => putText(d, NAME_AT, NAME, t), help: `Up to 15 characters. ${LATER}` },
      ...range(0, 3).map((i) => ({ label: `Soft ${i + 1}`, section: 'soft', card: 'Names', length: SOFT_NAME, chars: CHARS, get: (d) => text(d, B(d) + 8 + SOFT_NAME * i, SOFT_NAME).trimEnd(), set: (d, t) => putText(d, B(d) + 8 + SOFT_NAME * i, SOFT_NAME, t), help: `Up to 8 characters. ${LATER}` })),
    ],
    groupInfo: Object.fromEntries(range(0, 3).map((i) => [`Soft Function ${i + 1}`, { note: (d) => `On the unit: "${softTitle(d, i)}".` }])),
    note: `Most settings change the sound at once. Patches, names, the Function Generator and settings whose tip says so need Send. To read the program, click Get from device. Then on the unit, ${DUMPS}, then DumpEdit.`,
    name: nameOf,
    setName: (d, t) => putText(d, NAME_AT, NAME, t),
    category: () => 'none', patchKinds: ['effect'],
    sendAll: { label: 'Send', title: 'Send the whole program to the unit. The unit does not store it.', build: (d, ctx) => [F.currentDump(dev(ctx), bodyOf(fit(M, d)))] },
    generator: fxGenerator({
      params, alg: 'alg', algOf: kindOf, send: 'params', exclude: params.filter((p) => p.group.startsWith('Patch: ') || p.section === 'generator' || p.section === 'soft').map((p) => p.key),
      note: 'Results go to the unit setting by setting. Patches and names stay as they are.',
    }),
    slots: {
      label: 'Presets', banks: [[0, 'User presets'], ...hundreds.map(([h]) => [h, `Presets ${h}00-${h}99`])],
      count: (bank) => inBank(bank).length, slotLabel: (bank, i) => String(at(bank, i)),
      names: (bank) => (bank ? inBank(bank).map(romName) : null),
      name: nameOf,
      writable: (bank, ctx) => bank === 0 && !!readArea(ctx),
      note: (bank, ctx) => (bank ? (firmware.own ? 'Play and Edit load a preset. Edit takes its data from your firmware.' : 'Play loads a preset. Edit loads it and waits for DumpEdit from the unit. Load from firmware makes this wait unnecessary.')
        : readArea(ctx) ? 'Store sends all user presets to the unit again, with this one. The unit takes them only together.' : 'To store here, read the user presets first: click Read names. You can also store on the unit: press PROGRAM twice, then Save.'),
      scanNote: () => `Click Read names. Then on the unit, ${DUMPS}, then Dump Pre. The names stay empty for numbers without a preset.`,
      scanBank: async (api, _bank, onName) => {
        const area = await readPresets(api); keepArea(api, area);
        const list = new Map(recordsOf(area).map((r) => [numberOf(r), presetName(M, r)])); own.forEach((n, i) => onName(i, list.get(n) ?? ''));
      },
      recall: (bank, i, ctx) => recall(at(bank, i), ctx),
      fetch: async (api, bank, i) => {
        const n = at(bank, i), area = bank ? null : readArea(api.ctx);
        if (!bank && !area) throw new Error('Read the user presets first: click Read names.');
        const r = area && recordsOf(area)?.find((x) => numberOf(x) === n); if (!bank && !r) throw new Error(`Preset ${n} is empty.`);
        api.send(recall(n, api.ctx));
        if (!r) return factoryOf(M, n) ?? readProgram(api);
        const d = programOf(M, r); if (!d) throw new Error(`Preset ${n} uses an algorithm this editor does not know.`);
        return d;
      },
      storeQuestion: (bank, i, ctx, d) => {
        const list = recordsOf(readArea(ctx) ?? emptyArea()) ?? [], n = at(bank, i), was = list.find((r) => numberOf(r) === n);
        if (!withPreset(M, list, n, d)) return `The preset memory has no room for preset ${n}. Nothing will be sent. Delete a preset on the Preset memory page first.`;
        return `This replaces all user presets in the unit with the ones read here, and ${was ? `preset ${n} "${presetName(M, was)}"` : `empty preset ${n}`} with this program. A preset stored on the unit after the last Read names is lost.`;
      },
      store: (bank, i, ctx, d) => {
        const list = recordsOf(readArea(ctx) ?? emptyArea()), next = readArea(ctx) && list && withPreset(M, list, at(bank, i), d); if (!next) return [];
        ctx.data.presets = areaOf(chainOf(next)); return F.presetsDump(dev(ctx), chainOf(next));
      },
      stored: async (api, bank, i, d) => { const r = recordsOf(readArea(api.ctx) ?? emptyArea())?.find((x) => numberOf(x) === at(bank, i)); return !!r && nameOf(programOf(M, r)) === nameOf(d); }, // false: there was no room
    },
    toSyx: (d, ctx) => F.currentDump(dev(ctx), bodyOf(fit(M, d))),
    fromSyx: (msgs) => { for (const raw of msgs) { const x = checked(raw); if (x?.kind === 'current') return fit(M, x.data); if (x?.kind === 'presets') { const d = x.records.slice(1, -1).map((r) => programOf(M, r)).find(Boolean); if (d) return d; } } return null; },
    toCommon: (d) => toCommon(M, d), fromCommon: (c, base) => fromCommon(M, c, base),
  };

  const presetList = (d) => recordsOf(d) ?? [];
  const presets = {
    key: 'presets', mainlib: false, page: 'Preset memory', icon: '▤', label: 'Preset memory', size: AREA, notLive: true, cols: 2,
    init: emptyArea,
    fetchOnOpen: false, // the user starts each dump on the unit
    fetch: readPresets,
    receive: (raw) => { const x = checked(raw); return x?.kind === 'presets' ? areaOf(x.records) : null; },
    params: [
      { key: 'count', label: 'User presets', group: 'Memory', offset: 0, readOnly: true, min: 0, max: 999, get: (d) => presetList(d).length, help: 'How many presets the memory holds.' },
      { key: 'used', label: 'Used', group: 'Memory', offset: 0, readOnly: true, min: 0, max: AREA, get: (d) => sizeOf(presetList(d)), format: (v) => `${v} of ${AREA} bytes`, help: 'A preset takes 20 to 400 bytes. It depends on how many settings differ from the algorithm\'s start program.' },
    ],
    note: `All user presets of the unit in one piece. To read them, click Get from device. Then on the unit, ${DUMPS}, then Dump Pre.`,
    sendAll: {
      label: 'Send all', title: 'Replace all user presets in the unit',
      question: (ctx) => (readArea(ctx) ? 'This replaces all user presets in the unit with the ones on this page.' : 'The presets of the unit were not read. This replaces all of them with the ones on this page.'),
      build: (d, ctx) => { const l = recordsOf(d); if (!l) throw new Error('The preset memory on this page is damaged. Read it again.'); return F.presetsDump(dev(ctx), chainOf(l)); },
    },
    actions: [{
      label: 'Delete a preset', title: 'Take one preset out of this page. The unit changes with Send all.',
      disabled: (g) => (presetList(g.objectData?.presets ?? emptyArea()).length ? null : 'There is no preset on this page.'),
      run: async (api) => {
        const l = presetList(api.data), f = await api.form('Delete a preset', [{ key: 'n', label: 'Preset', value: numberOf(l[0]), type: 'select', options: l.map((r) => [numberOf(r), `${numberOf(r)} ${presetName(M, r)}`]) }]);
        if (f) api.setData(areaOf(chainOf(l.filter((r) => numberOf(r) !== Number(f.n)))));
      },
    }],
    toSyx: (d, ctx) => F.presetsDump(dev(ctx), chainOf(presetList(d))).flat(),
    fromSyx: (msgs) => { for (const raw of msgs) { const x = checked(raw); if (x?.kind === 'presets') return areaOf(x.records); } return null; },
  };

  const names = { get: (k) => { const [b, i] = k.split(':').map(Number); return b ? romName(at(b, i)) : undefined; } };
  const pick = { object: 'program', values: range(0, 999), label: String, slot: placeOf }, choices = (from) => [[NONE, 'Nothing'], ...programList({ ...pick, names: from }).options];
  const mapParams = range(0, 127).map((n) => ({
    key: `m${n}`, label: `Program change ${n}`, group: `${16 * Math.floor(n / 16)}-${16 * Math.floor(n / 16) + 15}`, offset: 2 * n, size: 2, control: 'list',
    get: (d) => w16(d, 2 * n), set: (d, v) => put16(d, 2 * n, v), options: choices(names), dynamic: (_d, ctx) => ({ options: choices({ get: (k) => names.get(k) ?? ctx?.names?.program?.get?.(k) }) }),
    help: `The preset that program change ${n} loads while Pgm is set to Map. Numbers without a preset show "Missing Program" on the unit.`,
  }));
  const map = {
    key: 'map', mainlib: false, page: 'MIDI map', icon: '⇄', label: 'Program change map', size: F.MAP_SIZE, cols: 4, notLive: true, namesFrom: ['program'],
    init: initMap,
    fetchOnOpen: false, // the user starts each dump on the unit
    fetch: async (api) => (await listen(api, ['map'], 'Dump Map')).data,
    receive: (raw) => { const x = checked(raw); return x?.kind === 'map' ? x.data : null; },
    params: mapParams,
    note: `The map counts while Pgm is set to Map on the unit. To read it, click Get from device. Then on the unit, ${DUMPS}, then Dump Map.`,
    sendAll: { label: 'Send', title: 'Replace the program change map in the unit', question: (ctx) => (ctx?.loaded?.has?.('map') ? 'This replaces the program change map in the unit.' : 'The map of the unit was not read. This replaces all 128 entries with the ones on this page.'), build: (d, ctx) => [F.mapDump(dev(ctx), d)] },
    toSyx: (d, ctx) => F.mapDump(dev(ctx), d),
    fromSyx: (msgs) => { for (const raw of msgs) { const x = checked(raw); if (x?.kind === 'map') return x.data; } return null; },
  };

  const fn = (n) => (v, ctx) => F.nrpn(chan(ctx), F.FUNCTIONS + n, v);
  const levels = {
    key: 'levels', mainlib: false, page: 'Levels', icon: '⚙', label: 'Unit levels', size: 5, cols: 4,
    init: initLevels,
    params: [
      ...['Left In', 'Right In', 'Left Out', 'Right Out'].map((label, i) => ({ key: `l${i}`, label, group: 'Levels', offset: i, signed: true, min: -48, max: 0, format: (v) => (v <= -48 ? 'Off' : `${v} dB`), send: fn(i), help: 'The same as on the LEVELS page of the unit.' })),
      { key: 'bypass', label: 'Bypass', group: 'Bypass', offset: 4, options: [[1, 'Off'], [0, 'On']], send: (v, ctx) => F.nrpn(chan(ctx), F.FUNCTIONS + F.FN.bypass, v ? 127 : 0), help: 'The same as the BYPASS button of the unit.' },
    ],
    note: 'The unit cannot be asked for these values. This page starts with those of a fresh unit and follows the changes the unit sends.',
    toSyx: undefined,
  };
  delete levels.toSyx;

  function describe(raw) {
    if (!CLASS(raw)) return null;
    const x = F.parse(Array.from(raw)), who = `Eventide ${M.model}`;
    if (!x) return `${who}: not one of the unit's dumps`;
    if (x.kind === 'current') return `${who} current edit: "${nameOf(x.data)}" (${ALGORITHMS[kindOf(x.data)]?.name ?? `algorithm ${x.data[8]}`})`;
    if (x.kind === 'presets') return `${who} user presets: ${x.records.length - 2}`;
    return x.kind === 'map' ? `${who} program change map` : `${who} end of the user presets`;
  }
  function libraryItems(msgs) {
    const items = [], push = (o) => items.push({ key: String(items.length), name: '', ...o });
    msgs.forEach((raw, k) => {
      const x = checked(raw);
      if (x?.kind === 'current') { const data = fit(M, x.data); push({ label: 'Current edit', name: nameOf(data).trim(), object: 'program', data, msgs: [raw] }); }
      else if (x?.kind === 'map') push({ label: 'Program change map', object: 'map', data: x.data, msgs: [raw] });
      else if (x?.kind === 'presets') {
        for (const r of x.records.slice(1, -1)) { const data = programOf(M, r); if (data) push({ label: `Preset ${numberOf(r)}`, name: nameOf(data).trim(), object: 'program', data, msgs: [Uint8Array.from(F.currentDump(x.dev, bodyOf(data)))] }); }
        push({ label: 'All user presets (replaces the preset memory)', object: 'presets', data: areaOf(x.records), msgs: [raw, checked(msgs[k + 1] ?? [])?.kind === 'relist' ? msgs[k + 1] : Uint8Array.from(F.presetsDump(x.dev, x.records)[1])] });
      }
    });
    return items;
  }

  const def = {
    coverage: `Edits the current program of the ${M.name}: all ${M.algs.length} algorithms with their settings, patches, Soft Functions and Function Generator. Also the user presets, the program change map, the levels and bypass. The unit sends its data only when you start a dump on it. The samples of the unit are not covered. Checked with the unit's own OS in an emulator, not on hardware.`,
    sysex: { manufacturer: [0x1c], model: 0x60, deviceIdDefault: 0 },
    identity: false,
    unitSetup: [
      { name: 'Seq', value: 'On', where: 'Press FUNCTION, then > to "MIDI Computer and Sequencer Functions"', need: 'live editing and loading presets from here.', required: true, more: 'The unit then takes settings by MIDI controllers. This setting is Off on a fresh unit.' },
      { name: 'SysX', value: 'On', where: 'Press FUNCTION, then > to "MIDI Functions", then Expert', need: 'Send, and storing from here.', more: 'It is On, and Dev 0, on a fresh unit. The device ID of this page must be the same as Dev.' },
      { name: 'Transmit Lvls', value: 'On', where: 'Press Enables on the page with Seq', need: 'this editor to follow changes made on the unit.' },
    ],
    minGap: 10,
    gapAfter,
    panelDump: { text: `${DUMPS}, then Dump Pre, Dump Map and DumpEdit, one after the other`, quiet: 20000, expect: 4 },
    isOwn: CLASS,
    isRequest: () => false,
    recognise: (raw) => !!checked(raw),
    skipOnSend: (raw) => (CLASS(raw) && !checked(raw) ? 'messages that are not one of the unit\'s own dumps (they could overwrite its memory)' : null),
    describe, libraryItems,
    status: (g) => { follow(g); return []; },
    simulate: () => simulate(M),
    objects: [program, presets, map, levels],
    midiNotes: [
      'NRPN (controllers 99, 98, 6, 38) set the settings of the loaded program and the levels while Seq is On. Large ranges are sent as a half or a quarter.',
      'Program change 100-127 loads that preset. Program changes 0-99 count from the bank: NRPN 8197 with the hundreds (0-9) sets it.',
      'No message asks the unit for a dump. Start dumps on the unit: FUNCTION, >, Dumps.',
      'SysEx F0 1C 60 writes any memory address of the unit without a check. This editor sends only the three dumps the unit sends itself. Do not send other SysEx of this kind.',
    ],
  };
  Object.defineProperty(def, '_test', { value: { M, key, program, presets, map, levels, params, algNames, simulate: () => simulate(M), own, rom, at, recall, checked, fit: (d) => fit(M, d), startOf: (a) => startOf(M, a), toCommon: (d) => toCommon(M, d), fromCommon: (c, b) => fromCommon(M, c, b), libraryItems, describe, listen, wide, nrpnIn, firmware, romNames, factoryOf: (n) => factoryOf(M, n) } });
  return withFirmware(def, firmware, ['program']);
}
