// The PLG150-DR (drums) and PLG150-PC (percussion) plug-in boards as pages of the units that can carry them, written from their common
// manual (docs/devices/yamaha-plg150dr.md). Send only: the manual gives the boards no answers. Its lists print each preset kit's
// instruments, alternate groups, key off, insertion switches and effect types, not its levels, pans and effect values.
//
// Object data, in the order of the board's blocks: 000 name (8), volume, reverb send, 2 reserved; 00C 4F, board (0 DR, 1 PC), original
// kit; 00F reverb (20); 023 insertion (29); 040 128 instruments of 16; 840 the part: note select (8), their settings (28), effect (12);
// 870 the part it plays (0-15, 7F off).

import { INSTRUMENTS, KITS, TABLES, TYPES } from './yamaha-plg-drums-data.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes } from './translate-helpers.js';
import { YAMAHA, PARTS, OFF, NOT_CHECKED, wire, dev, xg, partOptions, needPart, XG_HOST, withBoard } from './yamaha-plg-board.js';

export const MODEL = 0x67, PRESET = 79, USER = 47, NOTES = 128, INST = 16;
export const KIT = 0x0e, REV = 0x0f, INS = 0x23, KEYS = 0x40, PART = KEYS + NOTES * INST, SETTINGS = PART + 8, EFFECT = SETTINGS + 28, ASSIGN = EFFECT + 12, SIZE = ASSIGN + 1;
const FAMILY = 'yamaha-plg150dr', NAME = 8, ZERO_DB = 0x59, CENTRE = 0x2000, SILENT = 80;
const range = (n) => Array.from({ length: n }, (_, i) => i), two = (n) => String(n).padStart(2, '0');
const noteText = (n) => `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][n % 12]}${Math.floor(n / 12) - 2}`;
const listOf = (pc) => KITS[pc ? 'PC' : 'DR'];

// ------------------------------------------------------------------ messages
const sum = (b) => -b.reduce((s, x) => s + x, 0) & 127;
const change = (ctx, addr, bytes) => [0xf0, YAMAHA, 0x10 | dev(ctx), MODEL, ...addr, ...bytes, 0xf7];
const bulk = (ctx, addr, data) => { const body = [data.length >> 7, data.length & 127, ...addr, ...data]; return [0xf0, YAMAHA, dev(ctx), MODEL, ...body, sum(body), 0xf7]; };
/** The blocks of a kit in the data: [place, bytes, 0 common or 1 instrument, address mid, low]. */
const COMMON = [[0, 12, 0, 0, 0], [12, 3, 0, 0, 0x40], [REV, 20, 0, 1, 0], [INS, 29, 0, 3, 0]];
const KIT_BLOCKS = [...COMMON, ...range(NOTES).map((n) => [KEYS + n * INST, INST, 1, n, 0])];
const PART_BLOCKS = [[PART, 8, 0], [SETTINGS, 28, 1], [EFFECT, 12, 2]];
/** The address of a place of the data: in what plays now for a part (user null), or in user kit `user` of the board. */
export function addressOf(at, pc, part, user = null) {
  if (at >= PART) { const b = PART_BLOCKS.findLast((x) => at >= x[0]); return [0x50 + 8 * pc + b[2], part, at - b[0]]; }
  const b = at >= KEYS ? KIT_BLOCKS[COMMON.length + ((at - KEYS) >> 4)] : COMMON.findLast((x) => at >= x[0]);
  return [user === null ? 0x10 + 0x10 * b[2] + part : 0x30 + 0x10 * b[2] + 8 * pc + user, b[3], b[4] + at - b[0]];
}
/** A message of the board: { user (or null), pc (null: what plays now, of the board its block 1p 00 40 says), part, at, data }, or null. */
export function parse(raw) {
  if (!raw || raw.length < 9 || raw[0] !== 0xf0 || raw[1] !== YAMAHA || raw[3] !== MODEL || raw[raw.length - 1] !== 0xf7) return null;
  const kind = raw[2] & 0xf0, isBulk = kind === 0;
  if (!isBulk && kind !== 0x10) return null;
  const from = isBulk ? 6 : 4, [h, m, l] = raw.slice(from, from + 3), data = Array.from(raw.slice(from + 3, isBulk ? -2 : -1));
  if (!data.length || (isBulk && (raw[4] * 128 + raw[5] !== data.length || sum(Array.from(raw.slice(4, -2))) !== raw[raw.length - 2]))) return null;
  if (h >= 0x50 && h < 0x60) {
    const b = PART_BLOCKS[h & 7];
    return b && m < PARTS && l + data.length <= b[1] ? { user: null, pc: (h >> 3) & 1, part: m, at: b[0] + l, data } : null;
  }
  if (h < 0x10 || h >= 0x50) return null;
  const row = (h >> 4) - 1, low = h & 15, b = row & 1 ? KIT_BLOCKS[COMMON.length + m] : COMMON.findLast((x) => x[3] === m && l >= x[4]);
  if (!b || l - b[4] + data.length > b[1]) return null;
  return { ...(row < 2 ? { user: null, pc: null, part: low } : { user: low & 7, pc: low >> 3, part: null }), at: b[0] + l - b[4], data };
}
export const isBoard = (raw) => !!parse(raw);

// ------------------------------------------------------------------ preset kits
const unpacked = new Map();
/** Preset kit i of a board: Map note -> { name, group, off (key off), ins (insertion effect) }. */
export function presetKit(pc, i) {
  const id = i + 100 * pc;
  if (unpacked.has(id)) return unpacked.get(id);
  const out = new Map();
  let note = -1, no = -1;
  for (const cell of listOf(pc)[i]?.[3].split(' ') ?? []) {
    const [, at, name, , off, ins, group] = /^(?:@(\d+):)?([0-9a-z]*)\.?(\/(k)?(i)?(\d*))?$/.exec(cell);
    note = at === undefined ? note + 1 : Number(at); no = name === '' ? no + 1 : parseInt(name, 36);
    out.set(note, { name: INSTRUMENTS[no], group: Number(group || 0), off: !!off, ins: !!ins });
  }
  unpacked.set(id, out);
  return out;
}
const presetName = (pc, i) => listOf(pc)[i]?.[0] ?? '';

// ------------------------------------------------------------------ effects: the parameters of each type, as the manual's tables
const P = (label, min, max, table) => ({ label, min, max, table });
const DELAY = (label, max) => ({ label, min: 1, max, tenth: true }), SIGNED = (label) => ({ label, min: 1, max: 127, bias: 64 }), BALANCE = (label, a, b) => ({ label, min: 1, max: 127, balance: [a, b] });
const TIME = P('Reverb Time', 0, 69, 4), DIFF = P('Diffusion', 0, 10), INIT = P('Initial Delay', 0, 63, 5), HPF = P('HPF Cutoff', 0, 52, 3), LPF = P('LPF Cutoff', 34, 60, 3), DAMP = { label: 'High Damp', min: 1, max: 10, tenths: true };
const WET = BALANCE('Dry/Wet', 'D', 'W'), DENSITY = P('Density', 0, 3), FB = SIGNED('Feedback Level'), GAIN = (label) => ({ label, min: 52, max: 76, bias: 64, unit: 'dB' }), WIDTH = { label: 'EQ Mid Width', min: 10, max: 120, tenths: true };
const LOW = [P('EQ Low Frequency', 8, 40, 3), GAIN('EQ Low Gain')], HIGH = [P('EQ High Frequency', 28, 58, 3), GAIN('EQ High Gain')], MID = [P('EQ Mid Frequency', 28, 54, 3), GAIN('EQ Mid Gain'), WIDTH];
const LFO = P('LFO Frequency', 0, 127, 1), DEPTH = P('LFO Depth', 0, 127), PHASE = { label: 'LFO Phase Difference', min: 4, max: 124, phase: true }, INPUT = { label: 'Input Mode', min: 0, max: 1, names: ['mono', 'stereo'] }, LEVEL = P('Output Level', 0, 127), EDGE = P('Edge (Clip Curve)', 0, 127), DRIVE = P('Drive', 0, 127);
/** Places 1-16 from lists of [first place, parameters...]. */
const places = (...runs) => { const out = Array(16).fill(null); for (const [n, ...ps] of runs) ps.forEach((p, i) => { out[n - 1 + i] = p; }); return out; };
const HALL = [[1, TIME, DIFF, INIT, HPF, LPF], [11, P('Rev Delay', 0, 63, 5), DENSITY, BALANCE('Er/Rev Balance', 'E', 'R')], [15, FB]], EQ_END = [13, ...LOW, ...HIGH], EQ_6 = [6, ...LOW, ...HIGH], CLASSIC = [[1, LFO, DEPTH], EQ_6, [10, WET]];
const PARAMS_OF = [
  [/^(Hall|Room|Stage|Plate)/, places(...HALL, [10, WET])], [/^(White|Tunnel|Basement)/, places(...HALL, [6, P('Width', 0, 37, 8), P('Height', 0, 73, 8), P('Depth', 0, 104, 8), P('Wall Vary', 0, 30)])],
  [/^Karaoke/, places([1, P('Delay Time', 0, 127, 7), FB, HPF, LPF], [10, WET])],
  [/^Delay L,C/, places([1, DELAY('Lch Delay', 7150), DELAY('Rch Delay', 7150), DELAY('Cch Delay', 7150), DELAY('Feedback Delay', 7150), FB, P('Cch Level', 0, 127), DAMP], [10, WET], EQ_END)],
  [/^Delay L,R/, places([1, DELAY('Lch Delay', 7150), DELAY('Rch Delay', 7150), DELAY('Feedback Delay 1', 7150), DELAY('Feedback Delay 2', 7150), FB, DAMP], [10, WET], EQ_END)],
  [/^Echo/, places([1, DELAY('Lch Delay 1', 3550), SIGNED('Lch Feedback Level'), DELAY('Rch Delay 1', 3550), SIGNED('Rch Feedback Level'), DAMP, DELAY('Lch Delay 2', 3550), DELAY('Rch Delay 2', 3550), P('Delay 2 Level', 0, 127)], [10, WET], EQ_END)],
  [/^Cross/, places([1, DELAY('L->R Delay', 3550), DELAY('R->L Delay', 3550), FB, { label: 'Input Select', min: 0, max: 2, names: ['L', 'R', 'L&R'] }, DAMP], [10, WET], EQ_END)],
  [/^Early/, places([1, { label: 'Type', min: 0, max: 5, names: ['S-H', 'L-H', 'Rdm', 'Rvs', 'Plt', 'Spr'] }, P('Room Size', 0, 44, 6), DIFF, INIT, FB, HPF, LPF], [10, WET, P('Liveness', 0, 10), DENSITY, DAMP])],
  [/^(Gate|Reverse)/, places([1, { label: 'Type', min: 0, max: 1, names: ['Type A', 'Type B'] }, P('Room Size', 0, 44, 6), DIFF, INIT, FB, HPF, LPF], [10, WET, P('Liveness', 0, 10), DENSITY, DAMP])],
  [/^(Chorus|Celeste)/, places(...CLASSIC, [3, FB, P('Delay Offset', 0, 127, 2)], [15, INPUT])], [/^Flanger/, places(...CLASSIC, [3, FB, P('Delay Offset', 0, 63, 2)], [14, PHASE])],
  [/^Symphonic/, places(...CLASSIC, [3, P('Delay Offset', 0, 127, 2)])], [/^Rotary/, places(...CLASSIC)],
  [/^Tremolo/, places([1, LFO, P('AM Depth', 0, 127), P('PM Depth', 0, 127)], EQ_6, [14, PHASE, INPUT])],
  [/^Auto Pan/, places([1, LFO, P('L/R Depth', 0, 127), P('F/R Depth', 0, 127), { label: 'Pan Direction', min: 0, max: 5, names: ['L<->R', 'L->R', 'L<-R', 'Lturn', 'Rturn', 'L/R'] }], EQ_6)],
  [/^Phaser 1/, places(...CLASSIC, [3, P('Phase Shift Offset', 0, 127), FB], [11, P('Stage', 6, 10)])], [/^Phaser 2/, places(...CLASSIC, [3, P('Phase Shift Offset', 0, 127), FB], [11, P('Stage', 3, 5)], [13, PHASE])],
  [/^(Dist|Over)/, places([1, DRIVE, ...LOW, LPF, LEVEL], [7, ...MID, WET, EDGE])], [/^Amp/, places([1, DRIVE, { label: 'Amp Type', min: 0, max: 3, names: ['Off', 'Stack', 'Combo', 'Tube'] }, LPF, LEVEL], [10, WET, EDGE])],
  [/^3 Band/, places([1, LOW[1], ...MID, HIGH[1], LOW[0], HIGH[0]])], [/^2 Band/, places([1, ...LOW, ...HIGH])],
  [/^Auto Wah/, places(...CLASSIC, [3, P('Cutoff Frequency Offset', 0, 127), { label: 'Resonance', min: 10, max: 120, tenths: true }])], [/^(No Effect|Thru)/, places()],
];
const UNITS = ['', 'Hz', 'ms', 'Hz', 's', 'ms', '', 'ms', 'm'];
const tableText = (t, v) => { const x = TABLES[t - 1][v] ?? String(v); return x === 'Thru' || !UNITS[t] ? x : /k$/.test(x) ? `${x.slice(0, -1)} kHz` : `${x} ${UNITS[t]}`; };
const plus = (v) => (v > 0 ? `+${v}` : String(v));
/** What a parameter's value shows, by its kind. */
function look({ label, min, max, table, tenth, bias, unit, balance, names, tenths, phase }) {
  if (names) return { label, min, max, options: names.map((n, i) => [min + i, n]) };
  const format = table ? (v) => tableText(table, v) : tenth ? (v) => `${(v / 10).toFixed(1)} ms` : bias ? (v) => `${plus(v - bias)}${unit ? ` ${unit}` : ''}`
    : balance ? (v) => (v === 64 ? `${balance[0]}=${balance[1]}` : v < 64 ? `${balance[0]}${64 - v}>${balance[1]}` : `${balance[0]}<${balance[1]}${v - 64}`) : tenths ? (v) => (v / 10).toFixed(1) : phase ? (v) => `${3 * (v - 64)}°` : null;
  return { label, min, max, ...(format ? { format } : {}) };
}
const typeAt = (d, at) => TYPES.find((t) => t[1] === d[at] && t[2] === d[at + 1]) ?? null;
/** Parameter n (1-16) of an effect type; Dry/Wet works in the insertion effect only. */
export function effectParam(type, n, reverb) {
  const p = type && PARAMS_OF.find(([re]) => re.test(type[0]))[1][n - 1];
  return p && !(reverb && p === WET) ? p : null;
}
const wide = (at, i) => at === INS && i < 10, slot = (at, i) => (at === REV ? at + 2 + i : i < 10 ? at + 2 + 2 * i : at + 12 + i);
function setType(d, at, type, values = type[3]) {
  d[at] = type[1]; d[at + 1] = type[2];
  // (Plate: the manual prints 0 for Dry/Wet, below its lowest value; 40 as the other halls and rooms)
  values.map((v, i) => (at === INS && i === 9 && type[0] === 'Plate' ? 40 : v)).forEach((v, i) => { const o = slot(at, i); if (wide(at, i)) { d[o] = v >> 7; d[o + 1] = v & 127; } else d[o] = v; });
}

// ------------------------------------------------------------------ a kit as the manual prints it
/** What the manual gives of the preset kit LiveRm A, as the first content of the board's user kits (p. 67-68). */
const LIVE_ROOM = { reverb: [9, 10, 27, 5, 36, 0, 0, 0, 0, 0, 0, 3, 55, 0, 64, 0], insertion: [28, 64, 50, 66, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
/** The kit part of the data started from preset kit i: what the lists print, and the start values of the tables for the rest. */
export function startKit(d, pc, i) {
  const [name, reverb, insertion] = listOf(pc)[i], kit = presetKit(pc, i), known = !pc && i === 0 ? LIVE_ROOM : {};
  d.fill(0, 0, PART);
  setName(d, name); d[8] = 127; d[9] = 0x1a; d[12] = 0x4f; d[13] = pc; d[KIT] = i;
  setType(d, REV, TYPES[reverb], known.reverb); d[REV + 18] = 64; d[REV + 19] = 64; setType(d, INS, TYPES[insertion], known.insertion);
  for (let n = 0; n < NOTES; n++) {
    const x = kit.get(n);
    d.set([64, 64, ZERO_DB, x?.group ?? 0, 64, 64, 0, x?.ins ? 1 : 0, 0, !x || x.off ? 1 : 0, 1, 64, 64, 64, 64, 64], KEYS + n * INST);
  }
  return d;
}
export const nameOf = (d) => String.fromCharCode(...d.subarray(0, NAME)).trimEnd();
export function setName(d, text) { for (let i = 0; i < NAME; i++) { const c = String(text ?? '').charCodeAt(i); d[i] = c >= 0x20 && c < 0x7f ? c : 0x20; } return d; }
export const init = (pc) => {
  const d = startKit(new Uint8Array(SIZE), pc, 0);
  for (let i = 0; i < 4; i++) { d.set([1, 127], PART + 2 * i); d.set([64, 2, 64, 64, 0, 64, 0], SETTINGS + 7 * i); }
  d.set([41, 77, 59, 77, 64, 0, 64, 0, 64, 0, 64, 0], EFFECT);
  return d;
};
/** What the board has fixed. */
function settle(d, pc) { d[10] = d[11] = 0; d[12] = 0x4f; d[13] = pc; return d; }

// ------------------------------------------------------------------ parameters
const PM = { bias: 64, min: -64, max: 63, format: plus }, ON = { max: 1, options: [[0, 'off'], [1, 'on']], control: 'switch' };
const pan = (zero) => (v) => (v === 0 ? zero : v === 64 ? 'C' : v < 64 ? `L${64 - v}` : `R${v - 64}`);
const LEVELS = { 0: 'off', [ZERO_DB]: '0 dB', 127: '+6 dB' }, RATE = 'A rate: higher is faster.';
/** The settings of an instrument: key, label, more, help; in the order of its bytes. */
const COLUMNS = [
  ['coarse', 'Pitch', PM, 'In semitones.'], ['fine', 'Fine', PM, 'In cents.'], ['level', 'Level', { format: (v) => LEVELS[v] ?? String(v) }, '89 is 0 dB, 127 is +6 dB.'],
  ['group', 'Alternate group', { format: (v) => (v ? String(v) : 'off') }, 'Instruments of the same group cut each other off.'], ['pan', 'Pan', { format: pan('Random') }], ['reverb', 'Reverb send', {}, 'Works while the insertion effect is off for the instrument.'],
  [], ['ins', 'Insertion', ON, 'The instrument goes through the insertion effect.'], ['assign', 'Key assign', { max: 1, options: [[0, 'Single'], [1, 'Multi']] }, 'Single: a new hit of the same key ends the one before.'], ['off', 'Note off', ON, 'On: the instrument stops with the key.'],
  ['on', 'Note on', ON, 'Off: the key is silent.'], ['cutoff', 'Cutoff', PM], ['reso', 'Resonance', PM], ['attack', 'Attack', PM, RATE], ['decay1', 'Decay 1', PM, RATE], ['decay2', 'Decay 2', PM, RATE],
];
const q = (key, label, section, group, offset, more) => ({ key, label, section, group, offset, size: 1, min: 0, max: 127, ...more });
const word = (offset, base) => ({ size: 2, get: (d) => d[offset] * 128 + d[offset + 1] - base, set: (d, v) => { d[offset] = (v + base) >> 7; d[offset + 1] = (v + base) & 127; } });
const more14 = (offset) => ({ ...word(offset, CENTRE), min: -127, max: 127, format: plus });
const typeParam = (at, label, section, list) => q(`${section}Type`, `${label} Type`, section, 'Type', at, {
  ...word(at, 0), max: 0x3fff, control: 'list', relayout: true, options: list.map((t) => [t[1] * 128 + t[2], t[0]]), help: 'A new type starts with the values the manual gives for it.',
  after: (d, v) => { const t = TYPES.find((x) => x[1] * 128 + x[2] === v); if (t) setType(d, at, t); },
});
const effectParams = (at, section) => range(16).map((i) => q(`${section}${i + 1}`, `Parameter ${i + 1}`, section, 'Parameters', slot(at, i), {
  ...(wide(at, i) ? { ...word(slot(at, i), 0), max: 0x3fff } : {}), dynamic: (d) => { const p = effectParam(typeAt(d, at), i + 1, at === REV); return p ? look(p) : { hidden: true }; },
}));
const eqList = (lo, hi, text) => [...range(hi - lo + 1).map((i) => [lo + i, text(lo + i)]), [hi + 1, 'as the kit']];
const EQ_FREQ = (v) => tableText(3, v), EQ_GAIN = (v) => `${plus(v - 64)} dB`;
const REVERBS = TYPES.filter((t) => t[1] < 5 || (t[1] > 15 && t[1] < 20)), INSERTIONS = TYPES.filter((t) => ![16, 17, 19].includes(t[1]));
const kitChoices = (pc) => listOf(pc).map(([n], i) => [i, `${two(i + 1)} ${n}`]);
function paramsOf(pc) {
  const played = (d) => { const kit = presetKit(pc, d[KIT]); return { options: [[255, 'Off'], ...range(NOTES).map((n) => [n, `${n} ${noteText(n)}${kit.get(n) ? ` ${kit.get(n).name}` : ''}`])] }; };
  return [
    q('assign', 'Part Assign', 'board', 'Board', ASSIGN, { control: 'list', relayout: true, options: partOptions, help: 'The part the board plays. On the unit: UTIL, PLUGIN, the board, PartAssign.' }),
    q('kit', 'Original Kit', 'board', 'Kit', KIT, { max: SILENT, control: 'list', relayout: true, options: [...kitChoices(pc), [SILENT, 'none (silent)']], help: 'The preset kit whose instruments this kit plays. Start from a kit also sets what the manual prints of it.' }),
    q('volume', 'Volume', 'board', 'Kit', 8), q('send', 'Reverb Send', 'board', 'Kit', 9),
    ...range(NOTES).flatMap((n) => COLUMNS.flatMap(([key, label, more, help], i) => (key ? [q(`n${n}_${key}`, `${noteText(n)} ${label}`, 'kit', 'Instruments', KEYS + n * INST + i, { ...more, ...(help ? { help } : {}) })] : []))),
    typeParam(REV, 'Reverb', 'reverb', REVERBS), ...effectParams(REV, 'reverb'), q('revReturn', 'Reverb Return', 'reverb', 'Level', REV + 18), q('revPan', 'Reverb Pan', 'reverb', 'Level', REV + 19, { min: 1, format: pan('') }),
    typeParam(INS, 'Insertion', 'insertion', INSERTIONS), ...effectParams(INS, 'insertion'), q('insSend', 'Insertion to Reverb', 'insertion', 'Level', INS + 28),
    ...range(4).flatMap((i) => {
      const at = SETTINGS + 7 * i, w = (k, l, o, more) => q(`note${i + 1}${k}`, l, 'part', `Note ${i + 1}`, o, more);
      return [
        w('', 'Note', PART + 2 * i, { ...word(PART + 2 * i, 0), max: 255, control: 'list', relayout: true, dynamic: played }), w('tune', 'Tune', at, { ...PM, help: 'In cents.' }), w('ins', 'Insertion', at + 1, { max: 2, options: [[0, 'off'], [1, 'on'], [2, 'as the kit']] }),
        w('level', 'Level', at + 2, PM), w('pan', 'Pan', at + 3, more14(at + 3)), w('rev', 'Reverb Send', at + 5, more14(at + 5)),
      ];
    }),
    ...[['Low Frequency', 8, 40, EQ_FREQ], ['Low Gain', 52, 76, EQ_GAIN], ['High Frequency', 28, 58, EQ_FREQ], ['High Gain', 52, 76, EQ_GAIN]].map(([l, lo, hi, text], i) => q(`insEq${i}`, l, 'part', 'More or less insertion effect', EFFECT + i, { min: lo, max: hi + 1, control: 'list', options: eqList(lo, hi, text) })),
    ...['LFO Frequency', 'LFO Depth', 'Drive', 'Dry/Wet'].map((l, i) => q(`insMore${i}`, l, 'part', 'More or less insertion effect', EFFECT + 4 + 2 * i, more14(EFFECT + 4 + 2 * i))),
  ];
}

// ------------------------------------------------------------------ the page's messages
const blockDump = (ctx, d, [at, size], pc, part, user) => bulk(ctx, addressOf(at, pc, part, user), d.subarray(at, at + size));
/** A kit: to what plays now for the part, or into user kit `user`. */
export const kitMessages = (d, ctx, pc, part, user = null) => { const x = settle(Uint8Array.from(d), pc); return KIT_BLOCKS.map((b) => blockDump(ctx, x, b, pc, part, user)); };
const partMessages = (d, ctx, pc, part) => PART_BLOCKS.map((b) => blockDump(ctx, d, b, pc, part));
/** Messages into the page's data: the kit (what plays now or a user kit) and the settings of the part. */
export function apply(msgs, pc, base = init(pc)) {
  const d = Uint8Array.from(base);
  let count = 0;
  for (const x of msgs.map(parse)) { if (!x || (x.pc !== null && x.pc !== pc)) continue; d.set(x.data, x.at); count++; }
  return { data: settle(d, pc), count };
}

// ------------------------------------------------------------------ the shared sound model
const num = (v) => typeof v === 'number' && !Number.isNaN(v);
export function toCommon(d) {
  const notes = [];
  for (const [n, x] of [...presetKit(d[13] & 1, d[KIT])].sort((a, b) => a[0] - b[0])) {
    const g = (k) => d[KEYS + n * INST + k];
    if (g(10)) notes.push({ note: n, name: x.name, coarse: g(0) - 64, fine: g(1) - 64, level: g(2) / 127, muteGroup: g(3), pan: g(4) === 0 ? null : (g(4) - 64) / 63, sends: { reverb: g(5) / 127 }, noteOff: !!g(9) });
  }
  const own = d.slice(0, PART);
  return { model: COMMON_MODEL, kind: 'rhythm', name: nameOf(d), notes, amp: { level: d[8] / 127 }, extra: { family: FAMILY, model: FAMILY, kit: toBase64(own), match: hashBytes(own.subarray(NAME)) } };
}
export function fromCommon(c, base, pc) {
  const d = Uint8Array.from(base?.length === SIZE ? base : init(pc)), r = emptyReport(), mine = c?.extra?.family === FAMILY && c.extra.kit ? fromBase64(c.extra.kit) : null;
  if (mine?.length === PART && (mine[13] & 1) === pc) { d.set(mine); r.mapped.push('the whole kit'); return { data: settle(d, pc), report: r }; }
  if (c?.name) { setName(d, c.name); r.mapped.push('Name'); }
  if (num(c?.amp?.level)) { d[8] = clamp(Math.round(127 * c.amp.level), 0, 127); r.mapped.push('Volume'); }
  const kit = presetKit(pc, d[KIT]), all = (c?.notes ?? []).filter((x) => num(x?.note)), use = all.filter((x) => kit.has(x.note));
  for (const x of use) {
    const put = (k, v, lo = 0) => { if (num(v)) d[KEYS + x.note * INST + k] = clamp(Math.round(v), lo, 127); };
    put(0, 64 + x.coarse); put(1, 64 + x.fine); put(2, 127 * x.level); put(3, x.muteGroup); put(5, 127 * x.sends?.reverb);
    if (x.pan === null) put(4, 0); else put(4, 64 + 63 * x.pan, 1);
    if (typeof x.noteOff === 'boolean') put(9, x.noteOff ? 1 : 0);
  }
  if (use.length) r.mapped.push(`${use.length} instrument(s): pitch, level, pan, group, reverb send`);
  if (all.length) r.approximated.push(`The instruments are those of ${presetName(pc, d[KIT]) || 'the kit'}: choose an Original Kit`);
  if (use.length < all.length) r.dropped.push(`${all.length - use.length} note(s) without an instrument in this kit`);
  return { data: settle(d, pc), report: r };
}

// ------------------------------------------------------------------ the pages
const BOARDS = [{ key: 'plgdr', setting: 'plgDr', name: 'PLG150-DR', what: 'drums', kits: 'drum kits' }, { key: 'plgpc', setting: 'plgPc', name: 'PLG150-PC', what: 'percussion', kits: 'percussion kits' }];
export const PAGE_KEYS = BOARDS.map((b) => b.key), OPTION_KEYS = BOARDS.map((b) => b.setting);
export const assignMsg = (ctx, pc, part) => xg(ctx, [0x70, 5 + pc, 0], [part]);
/** The whole page to the board. A part that plays no kit of the board gets the preset first: what plays now is what the page's kit replaces. */
export function boardMessages(d, ctx, pc, host = XG_HOST('unit')) {
  const part = d[ASSIGN];
  needPart(part);
  const bank = host.bankOf(ctx, part), has = (host.fixed && bank === undefined) || ([PRESET, USER].includes(bank) && host.bankOf(ctx, part, 1) === pc);
  return [...(host.fixed ? [] : [assignMsg(ctx, pc, part)]), ...(has ? [] : host.choose(ctx, part, [PRESET, pc, d[KIT] < SILENT ? d[KIT] : 0])), ...kitMessages(d, ctx, pc, part), ...partMessages(d, ctx, pc, part)];
}
/** The user kits stored from this page: the board does not send its own. */
const copies = (ctx, pc) => (ctx.data[`${PAGE_KEYS[pc]}User`] ??= {});
/** A kit with the part and its settings of the page. */
const withPart = (kit, d) => { const out = Uint8Array.from(kit); if (d) out.set(d.subarray(PART), PART); return out; };
function pageObject(pc, host) {
  const { key, name: board, what } = BOARDS[pc], params = paramsOf(pc).map((p) => (p.key === 'assign' && host.fixed ? { ...p, options: host.parts, help: host.partHelp } : p)), byKey = new Map(params.map((p) => [p.key, p]));
  const start = (d, i) => startKit(Uint8Array.from(d ?? init(pc)), pc, i);
  const recall = (b, i, ctx) => { const part = ctx.data?.[key]?.[ASSIGN] ?? 0; needPart(part); return host.choose(ctx, part, [b, pc, i]); };
  const kitOf = (ctx, d, b, i) => (b === PRESET ? start(d, i) : copies(ctx, pc)[i] ? withPart(copies(ctx, pc)[i], d) : null);
  return {
    key, page: board, icon: '◍', label: `${board} kit`, size: SIZE, cols: 2, init: () => init(pc), params,
    sendParam: (p, _v, d, ctx) => {
      if (p.key === 'assign') return host.fixed ? null : assignMsg(ctx, pc, d[ASSIGN]);
      if (d[ASSIGN] >= PARTS) return null;
      const effect = { reverbType: COMMON[2], insertionType: COMMON[3] }[p.key]; // with the values the type starts with
      return effect ? blockDump(ctx, d, effect, pc, d[ASSIGN], null) : change(ctx, addressOf(p.offset, pc, d[ASSIGN]), d.subarray(p.offset, p.offset + p.size));
    },
    sections: [{ key: 'kit', label: 'Instruments' }, { key: 'board', label: 'Board and kit' }, { key: 'reverb', label: 'Reverb' }, { key: 'insertion', label: 'Insertion effect' }, { key: 'part', label: 'Part' }], sectionLabel: 'Page',
    layout: ['Instruments', 'Board', 'Kit', 'Type', 'Parameters', 'Level', 'Note 1', 'Note 2', 'Note 3', 'Note 4', 'More or less insertion effect'].map((group) => ({ group })),
    groupInfo: { 'Note 1': { note: 'Four instruments of each kit this part plays, changed by these amounts.' }, 'More or less insertion effect': { note: 'For each kit this part plays, where its effect type has the setting.' } },
    kit: {
      section: 'kit', label: 'Instruments', octave: -2, playTitle: 'Needs a kit of the board on its part',
      maps: (d) => [{ key: 'kit', label: 'Instruments', kit: { label: presetName(pc, d[KIT]) || 'silent', notes: [...presetKit(pc, d[KIT])].map(([note, x]) => ({ note, label: x.name })) } }],
      columns: COLUMNS.filter((c) => c.length).map(([k, label, , help]) => ({ key: k, label, ...(help ? { help } : {}), ...(k === 'on' ? { dims: true } : {}) })), param: (_m, col, note) => byKey.get(`n${note}_${col}`) ?? null,
      channel: (_m, g) => { const part = g.ctx.data?.[key]?.[ASSIGN] ?? OFF; if (part >= PARTS) return null; const c = host.fixed ? part || g.ctx.channel : g.ctx.data?.parts?.[part * 128 + 4] ?? part; return c < 16 ? c : null; },
    },
    name: nameOf, setName, category: () => what,
    nameField: { length: NAME, label: 'Kit name', section: 'board', get: nameOf, set: setName, help: '8 characters: letters, digits, signs and spaces.', send: (d, ctx, before) => (d[ASSIGN] < PARTS ? range(NAME).filter((i) => !before || before[i] !== d[i]).map((i) => change(ctx, addressOf(i, pc, d[ASSIGN]), [d[i]])) : []) },
    note: (ctx) => `${ctx?.data?.[key]?.[ASSIGN] >= PARTS ? host.noPart : ''}${host.setup ?? ''}${NOT_CHECKED} Send only: the board cannot be read over MIDI. The levels, pans and effect values of the preset kits are not in the manual: the page shows start values, and Send to the board replaces the kit's own.`,
    sendAll: { label: 'Send to the board', title: 'Send the part and the whole kit to what plays now; no memory is changed', memory: false, build: (d, ctx) => boardMessages(d, ctx, pc, host) },
    toSyx: (d, ctx) => { const part = d[ASSIGN] < PARTS ? d[ASSIGN] : 0; return [...kitMessages(d, ctx, pc, part), ...partMessages(d, ctx, pc, part)].flat(); },
    fromSyx: (msgs) => { const r = apply(msgs, pc); return r.count ? r.data : null; },
    actions: [{
      label: 'Start from a kit...', title: 'Set the page to a preset kit as the manual prints it: instruments, groups, key off, insertion, effect types (nothing is sent)',
      run: async (api) => { const r = await api.form('Start from a kit', [{ key: 'i', label: 'Kit', type: 'select', value: String(Math.min(SILENT - 1, api.data[KIT])), options: kitChoices(pc).map(([i, n]) => [String(i), n]) }]); if (r) api.setData(start(api.data, Number(r.i))); },
    }],
    slots: {
      label: 'Kit', banks: [[PRESET, 'Preset kits'], [USER, 'User kits']], count: (b) => (b === USER ? 8 : SILENT), slotLabel: (_b, i) => two(i + 1), name: nameOf,
      names: (b, ctx) => (b === PRESET ? listOf(pc).map(([n]) => n) : range(8).map((i) => { const d = ctx?.data?.[`${key}User`]?.[i]; return d ? nameOf(d) : ''; })),
      scannable: () => false, writable: (b) => b === USER, recall,
      // the page follows the kit that plays now, as far as it knows it
      play: async (api, b, i) => { for (const m of recall(b, i, api.ctx)) api.send(m); const d = kitOf(api.ctx, api.data, b, i); if (d) api.setData(d); },
      fetch: async (api, b, i) => { const d = kitOf(api.ctx, api.data, b, i); if (!d) throw new Error('The board\'s user kits cannot be read: only kits stored from this page can be opened.'); return d; },
      store: (_b, i, ctx, d) => { copies(ctx, pc)[i] = Uint8Array.from(d); return kitMessages(d, ctx, pc, 0, i); },
      note: (b) => (b === USER ? 'The board loses its user kits at power off: keep them in the Head Library.' : 'Edit opens a kit as the manual prints it, without its levels, pans and effect values.'),
    },
    toCommon, fromCommon: (c, base) => fromCommon(c, base, pc),
  };
}

// ------------------------------------------------------------------ the unit with the boards
/** The boards' messages sorted: each user kit, and for each part the kit that plays now with the part's settings. */
export function items(msgs) {
  const groups = new Map(), read = msgs.map((m) => [m, parse(m)]).filter(([, x]) => x), boardOf = new Map();
  for (const [, x] of read) if (x.pc === null && x.user === null && x.at <= 13 && x.at + x.data.length > 13) boardOf.set(x.part, x.data[13 - x.at] & 1);
  for (const [, x] of read) if (x.pc !== null && x.user === null && !boardOf.has(x.part)) boardOf.set(x.part, x.pc);
  for (const [m, x] of read) {
    const pc = x.pc ?? boardOf.get(x.part) ?? 0, id = x.user === null ? `now-${pc}-${x.part}` : `user-${pc}-${x.user}`;
    if (!groups.has(id)) groups.set(id, { pc, user: x.user, part: x.part, msgs: [], named: false });
    const g = groups.get(id);
    g.msgs.push(m); g.named ||= x.at === 0 && x.data.length >= NAME;
  }
  const several = [...groups.values()].filter((g) => g.user === null).length > 1;
  return [...groups].map(([id, g]) => ({
    key: `plgdrums-${id}`, label: `${BOARDS[g.pc].name} ${g.user === null ? `kit${several ? ` of part ${g.part + 1}` : ''}` : `User kit ${g.user + 1}`}`, name: g.named ? nameOf(apply(g.msgs, g.pc).data) : '', object: PAGE_KEYS[g.pc], msgs: g.msgs,
    ...(g.user === null ? {} : { bank: USER, slot: g.user }),
  }));
}
/** The definition of a unit with the pages of both boards. The first takes the messages of both: which board plays a kit is one byte of the kit. */
export const withPlgDrums = (def, name, host = XG_HOST(name)) => BOARDS.reduce((of, { setting, name: board, kits }, pc) => withBoard(of, {
  setting, label: `A ${board} board is fitted`, help: `Adds the page ${board}. The ${name} does not tell over MIDI which boards it has.`,
  coverage: `Also edits a ${board} plug-in board, from its manual: ${kits} with their instruments, effects and part.`,
  isBoard: pc ? () => false : isBoard, items: pc ? () => [] : items, objects: [pageObject(pc, host)],
  gap: (b, ctx) => {
    if (b[0] !== 0xf0 || b[1] !== YAMAHA) return 0;
    if (b[3] === MODEL) return wire(b) + 10;
    return host.chooses(b, ctx?.data?.[PAGE_KEYS[pc]]?.[ASSIGN]) ? wire(b) + 100 : 0; // it loads a kit
  },
}), def);
