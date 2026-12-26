// Sony DPS-V77 (multi effect processor, OS 1.10): the editor from its ROM (docs/devices/sony-dpsv77.md). Every parameter, range and
// value text is what the unit's own OS gives (sony-dpsv77-fw.js, written by tools/sony/dpsv77/v77_fw.mjs); all of it is checked
// against that OS in an emulator (tools/sony/dpsv77/check_v77.mjs).
//   program   what the unit plays: two effects, each with an equalizer, the way they are connected, levels. Changes are heard at once.
//             Name, picture, six controllers and the six parameters of the PLAY page reach the unit with Store only
//   system    program changes, what is received, noise gate, pedals, display, morphing: sent whole; the unit sends them from its own page

import { emptyReport } from '../../core/mainlib/common.js';
import { programChoices } from '../generic/program-list.js';
import { firmwarePresets, findRecords, withFirmware } from './firmware-presets.js';
import { needsUnit } from './unit-presets.js';
import { hashBytes, tidy as tidyReport } from './translate-helpers.js';
import * as FW from './sony-dpsv77-fw.js';
import { signed, bytes64, UNITS as COMMON_UNITS, NUMBER, amount, parseText, svgOf } from './sony-values.js';
import { range, list, cap, shown, clampTo, nearestOf, knob, ON } from './sony-dps-kit.js';

export const { FIRMWARE, PARAMS, ICONS } = FW;
export const SIZE = 248, BANK = 99, USERS = 2 * BANK;
const FAMILY = 'sony-dpsv77';
/** Texts of every table: [first value, texts]. */
export const TEXTS = FW.TEXTS.map(([lo, t]) => [lo, t.split('|')]);
/** The types by the unit's own number: {id, short, name, ids: parameter of each place, init, active, moved}. */
export const TYPES = new Map(FW.TYPES.map(([id, short, name, ids, init, active, moved]) => [id, { id, short, name, ids, init: init.match(/.{4}/g).map((x) => signed(parseInt(x, 16), 16)), active: active.match(/.{4}/g).map((x) => parseInt(x, 16)), moved: moved.match(/.{16}/g).map((x) => x.match(/../g).map((y) => parseInt(y, 16))) }]));
/** The five blocks of a program, numbered as in its controllers and messages: place of the values, how many, bytes of each, types. */
export const BLOCKS = [null, { at: 0x20, n: 18, w: 1, types: [16, 18], section: 'eqa', name: 'EQ A' }, { at: 0x32, n: 30, w: 2, types: [32, 92], section: 'fxa', name: 'Effect A' }, { at: 0x6e, n: 18, w: 1, types: [16, 18], section: 'eqb', name: 'EQ B' }, { at: 0x80, n: 30, w: 2, types: [32, 92], section: 'fxb', name: 'Effect B' }, { at: 0x14, n: 12, w: 1, types: [0, 4], section: 'main', name: 'Mixer' }];
const NAME = 2, CHARS = 14, DATE = 0x10, CONTROL = 0xbc, ACTIVE = 0xec, OFF = [0, 0, 0, 0x7f, 0, 0, 0, 0];
const at = (b, k) => BLOCKS[b].at + BLOCKS[b].w * k;
export const valueOf = (d, b, k) => (BLOCKS[b].w === 2 ? signed((d[at(b, k)] << 8) | d[at(b, k) + 1], 16) : signed(d[at(b, k)]));
const setValue = (d, b, k, v) => { const a = at(b, k); if (BLOCKS[b].w === 2) { d[a] = (v >> 8) & 0xff; d[a + 1] = v & 0xff; } else d[a] = v & 0xff; };

// ------------------------------------------------------------------ messages
const CMD = { value: 0x00, ask: 0x01, key: 0x10, bypass: 0x12, askBypass: 0x13, load: 0x40, result: 0x52, swap: 0x64, protect: 0x68, program: 0x70, askProgram: 0x71, system: 0x72, clock: 0x74, askClock: 0x75, out: 0x76, askOut: 0x77 };
const nib = (b) => Array.from(b).flatMap((v) => [v >> 4, v & 15]);
const unnib = (b) => Uint8Array.from({ length: b.length >> 1 }, (_, i) => (b[2 * i] << 4) | b[2 * i + 1]);
const nib16 = (v) => [(v >> 12) & 15, (v >> 8) & 15, (v >> 4) & 15, v & 15];
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
export const message = (ch, cmd, ...data) => [0xf0, 0x4c, ch & 15, 0x15, 1, cmd, ...data, 0xf7];
/** Memories are counted here from 0: 0-98 P1, 99-197 P2, 198-296 U1, 297-395 U2; the unit counts banks from 0, numbers from 1. */
const place = (n) => [Math.floor(n / BANK), (n % BANK) + 1];
export const programRequest = (ch, n) => message(ch, CMD.askProgram, ...place(n));
export const programDump = (ch, n, d) => message(ch, CMD.program, ...place(n), ...nib(d.subarray(0, SIZE)));
const recall = (ch, n) => message(ch, CMD.load, ...place(n));
export const valueMessage = (ch, b, k, v) => message(ch, CMD.value, b, k, ...nib16(v));
const askValue = (ch, b, k) => message(ch, CMD.ask, b, k);
export const SYSTEM = 312;
/** Two user memories change places; a user memory is protected or not. Not in the manual, found in the OS, which answers 52 (0 done). */
export const swapMessage = (ch, a, b) => message(ch, CMD.swap, ...place(a), ...place(b));
export const protectMessage = (ch, n, on) => message(ch, CMD.protect, ...place(n), on ? 1 : 0);
export const systemDump = (ch, d) => message(ch, CMD.system, ...d.subarray(0, SYSTEM));
export const clockMessage = (ch, now = new Date()) => message(ch, CMD.clock, now.getFullYear() % 100, now.getMonth() + 1, now.getDate(), now.getHours(), now.getMinutes());
/** Goes before what is sent. The OS counts the bytes of a message on from what came before it: after a cut-off message (a pulled cable), a
 *  note off or a key pressure the next SysEx is lost. A tune request sets the count to 0 and does nothing else. */
const clean = () => [0xf6];
/** Two questions the editor does not need mark where it waits (gapAfter): `loaded` after a program or a type was loaded, `typed` after
 *  each type of a whole program: of types that come together the unit fills in the starting values of the last one only, and plays the
 *  others with what the types before left there. */
const loaded = (ch) => message(ch, CMD.askBypass), typed = (ch) => message(ch, CMD.askOut);
const WAITS = { bypass: 2300, out: 1860 };

/** What a message of this unit says, or null. */
export function parse(raw) {
  const n = raw?.length;
  if (!(n > 6) || raw[0] !== 0xf0 || raw[1] !== 0x4c || raw[2] > 15 || raw[3] !== 0x15 || raw[4] !== 1 || raw[n - 1] !== 0xf7) return null;
  const ch = raw[2], b = Array.from(raw).slice(6, -1), low = (from) => b.slice(from).every((v) => v < 16);
  if (b.some((v) => v > 127)) return null;
  const memory = (kind, more = {}) => (b[0] < 4 && b[1] >= 1 && b[1] <= BANK ? { kind, n: b[0] * BANK + b[1] - 1, ch, ...more } : null);
  switch (raw[5]) {
    case CMD.value: return b.length === 6 && low(2) ? { kind: 'value', block: b[0], place: b[1], value: signed((b[2] << 12) | (b[3] << 8) | (b[4] << 4) | b[5], 16), ch } : null;
    case CMD.ask: return b.length === 2 ? { kind: 'request', what: 'value', block: b[0], place: b[1], ch } : null;
    case CMD.askBypass: return b.length ? null : { kind: 'request', what: 'bypass', ch };
    case CMD.bypass: return b.length === 1 ? { kind: 'bypass', on: b[0], ch } : null;
    case CMD.load: return b.length === 2 ? memory('load') : null;
    case CMD.askProgram: return b.length === 2 ? memory('request', { what: 'program' }) : null;
    case CMD.program: return b.length === 2 + 2 * SIZE && low(2) ? memory('program', { data: unnib(b.slice(2)) }) : null;
    case CMD.system: return b.length === SYSTEM ? { kind: 'system', data: Uint8Array.from(b), ch } : null;
    case CMD.clock: return b.length === 5 ? { kind: 'clock', data: b, ch } : null;
    case CMD.askClock: return b.length ? null : { kind: 'request', what: 'clock', ch };
    case CMD.askOut: return b.length ? null : { kind: 'request', what: 'out', ch };
    case CMD.out: return b.length === 1 ? { kind: 'out', on: b[0], ch } : null;
    case CMD.key: return b.length === 2 ? { kind: 'key', code: b[0], turn: b[0] ? 0 : signed(b[1] << 1) >> 1, ch } : null;
    case CMD.swap: return b.length === 4 && b[2] < 4 && b[3] >= 1 && b[3] <= BANK ? memory('swap', { to: b[2] * BANK + b[3] - 1 }) : null;
    case CMD.protect: return b.length === 3 ? memory('protect', { on: b[2] ? 1 : 0 }) : null;
    case CMD.result: return b.length === 1 ? { kind: 'result', ok: !b[0], ch } : null;
    default: return null;
  }
}

// ------------------------------------------------------------------ the program
const used = (d) => !!(d[0] & 0x80);
// The presets and the programs a new unit has in its user memories are in the unit: the editor has their names, and marks (sums)
// that tell which of them plays; it reads them from the unit.
const PRESET_NAMES = FW.PRESET_NAMES.split('|'), PRESET_MARKS = FW.PRESET_MARKS.split(' ');
/** [place counted from U1-01, name, mark of its sound, mark of the whole program]. */
const { FACTORY } = FW;
export const ROM = PRESET_NAMES.length, FACTORIES = FACTORY.length;
/** The demo unit's presets, then its factory programs. of: the check against the unit's own OS puts that unit's programs here. */
export const demoRom = { of: null };
export const preset = (n) => Uint8Array.from((demoRom.of ?? demoPreset)(n));
export const factory = (i) => preset(ROM + i);
/** A program of our own that stands for preset n. */
function demoPreset(n) {
  const all = [...TYPES.keys()].filter((t) => t >= BLOCKS[2].types[0]), d = started([16, all[(n * 7) % all.length], 16, all[(n * 11 + 3) % all.length], n % 5]);
  d[0] = 0x80; d[1] = n % ICON_NAMES.length;
  return setName(fit(d), PRESET_NAMES[n] ?? FACTORY[n - ROM][1]);
}
const charOf = (c) => (c === 0x60 ? '°' : c < 0x20 || c > 0x7e ? ' ' : String.fromCharCode(c));
export const nameText = (d) => Array.from(d.subarray(NAME, NAME + CHARS), charOf).join('').trimEnd();
export function setName(d, t) {
  const s = Array.from(String(t)).map((c) => (c === '°' ? 0x60 : c.length === 1 && c >= ' ' && c <= '~' && c !== '`' ? c.charCodeAt(0) : 0x20));
  for (let i = 0; i < CHARS; i++) d[NAME + i] = s[i] ?? 0x20;
  return d;
}
/** The type of block b (1-5). */
export const typeOf = (d, b) => valueOf(d, b, 0);
export const kindOf = (d, b) => TYPES.get(typeOf(d, b)) ?? TYPES.get(BLOCKS[b].types[0]);
const alive = (b, t) => t >= BLOCKS[b].types[0] && t <= BLOCKS[b].types[1] && TYPES.has(t);
const genuine = (d) => [1, 2, 3, 4, 5].every((b) => alive(b, typeOf(d, b)));
const NICE_TYPES = { 58: 'Sub Harmonic Generator', 69: 'Triggered Flanger', 74: 'Triggered Panning', 75: 'Stereo Pitch Shifter', 76: 'Multi Pitch Shifter', 77: 'Intelligent Pitch Shifter', 81: 'Vocoder', 84: 'Rotary Speaker' };
const typeName = (t) => NICE_TYPES[t] ?? TYPES.get(t).name;
export const kindText = (d) => (typeOf(d, 5) === 4 ? [2] : [2, 4]).map((b) => typeName(typeOf(d, b))).join(', ');
export const nameOf = (d) => nameText(d).trim() || kindText(d);
const works = (d, b) => valueOf(d, b, 1) === 0;
// the Intelligent Pitch Shifter: its note intervals follow from the scale and the pitch of the channel whenever one of them changes and
// whenever the unit loads the type or a program; one set by hand lasts until then
const PITCHER = 77, SCALE_AT = 3, TONIC_AT = [6, 8], NOTES_AT = [18, 24], STEPS = [[0, 2, 4, 5, 7, 9, 11], [0, 2, 3, 5, 7, 8, 10], [0, 2, 3, 5, 7, 9, 10], [0, 2, 4, 6, 7, 9, 11], [0, 2, 4, 5, 7, 9, 10], [0, 1, 3, 5, 7, 8, 10], [0, 1, 3, 5, 6, 8, 10]];
/** Semitones from the 2nd to 7th note of a scale to the note `pitch` steps over it. */
export const intervals = (pitch, scale) => { const s = STEPS[scale] ?? STEPS[0], note = (i) => s[((i % 7) + 7) % 7] + 12 * Math.floor(i / 7); return [1, 2, 3, 4, 5, 6].map((i) => note(i + pitch) - note(i)); };
function setIntervals(d, b, channels = [0, 1]) { for (const c of channels) intervals(valueOf(d, b, TONIC_AT[c]), valueOf(d, b, SCALE_AT)).forEach((v, i) => setValue(d, b, NOTES_AT[c] + i, v)); }
/** A stored program as it plays once loaded. */
export function asLoaded(d) { const o = Uint8Array.from(d); for (const b of [2, 4]) if (typeOf(o, b) === PITCHER) setIntervals(o, b); return o; }
/** The starting value of place i of a type: the OS keeps it inside the page's range, a few of its table are not. */
function startOf(t, i) { const v = t.init[i] ?? 0, id = t.ids[i]; if (!id) return v; const [, , , lo, hi] = PARAMS[id]; return Math.max(lo, Math.min(hi, v)); }
/** Another type in a block (5: another structure) as the OS does it (routines 76C4-7912): starting values, and what the PLAY page and
 *  the controllers held of this block is replaced, one after the other, by what the new type names for them. */
export function setType(d, b, type) {
  if (typeOf(d, b) === type) return;
  const t = TYPES.get(type); let k = 0;
  if (b === 5) setValue(d, 5, 0, type); else for (let i = 0; i < BLOCKS[b].n; i++) setValue(d, b, i, i ? startOf(t, i) : type);
  if (type === PITCHER && b < 5) setIntervals(d, b);
  for (let i = 0; i < 6; i++) { const a = ACTIVE + 2 * i; if (d[a] >> 5 !== b) continue; const v = t.active[k++] ?? 0; d[a] = (v >> 8) & 0xe0 ? (b << 5) | ((v >> 8) & 31) : v >> 8; d[a + 1] = v & 0xff; }
  k = 0;
  for (let i = 0; i < 6; i++) {
    const a = CONTROL + 8 * i; if (d[a + 1] >> 5 !== b) continue;
    const m = t.moved[k]; if (!(m?.[1] & 0xe0)) { d.set(OFF, a); continue; }
    k++; d[a + 1] = (b << 5) | (m[1] & 31); d.set(m.slice(4), a + 4);
  }
}
const recordOf = (d, i) => d.subarray(CONTROL + 8 * i, CONTROL + 8 * i + 8);

// ------------------------------------------------------------------ values
const UNITS = { ...COMMON_UNITS, bpm: 'BPM', '°': '°', 'dB/Oct': 'dB/oct', 'cycle/note': 'cycles a note' };
const CACHE = new Map();
/** The texts of a parameter over its range, with its unit. */
export function textsOf(id) {
  let t = CACHE.get(id);
  if (!t) {
    const [, , unit, lo, hi, table] = PARAMS[id];
    t = table === null ? range(lo, hi).map(String) : TEXTS[table][1].slice(lo - TEXTS[table][0], hi - TEXTS[table][0] + 1);
    CACHE.set(id, t = t.map((x) => (UNITS[unit] && NUMBER.test(x) ? `${x}${unit === '°' ? '' : ' '}${UNITS[unit]}` : x)));
  }
  return t;
}
const LONG = { 'DL>RV': 'Delay, reverb', 'RV>DL': 'Reverb, delay', 'CH>DL': 'Chorus, delay', 'DL>CH': 'Delay, chorus', 'CH>RV': 'Chorus, reverb', 'RV>CH': 'Reverb, chorus', 'PT>DL': 'Pitch, delay', 'DL>PT': 'Delay, pitch', 'PT>CH': 'Pitch, chorus', 'CH>PT': 'Chorus, pitch', DORIA: 'Dorian', LYDIA: 'Lydian', MXLYN: 'Mixolydian', PHRYG: 'Phrygian', LOCRI: 'Locrian', MAJOR: 'Major', MINOR: 'Minor', NORML: 'normal', INVRS: 'inverse', Cross: 'cross', STREO: 'stereo', SIGNL: 'signal', MANUL: 'manual', NAROW: 'narrow', WIDE: 'wide', LOW: 'low', SIN: 'sine', TRI: 'triangle', EXP: 'exponential', LOG: 'logarithmic', SQR: 'square', Fall: 'falling', Rise: 'rising', PRE: 'pre', POST: 'post', Post: 'post', FB: 'feedback', CENTR: 'center', 'L INC': 'linear, rising', 'E INC': 'exponential, rising', 'L DEC': 'linear, falling', 'E DEC': 'exponential, falling', FIX: 'fixed', CH: 'channel', IN: 'input', OSC: 'oscillator', NOISE: 'noise', '8 dot': '1/8 dotted', '16dot': '1/16 dotted', Trip4: '1/4 triplet', Trip8: '1/8 triplet' };
const nice = (t) => LONG[t] ?? t;
const beyond = (id, v) => { const [, , , , , table] = PARAMS[id]; return (table === null ? String(v) : TEXTS[table][1][v - TEXTS[table][0]]) ?? `(${v})`; };
/** How the values of a parameter are shown and typed. */
function shape(id) {
  const [, , , lo, hi] = PARAMS[id], t = textsOf(id);
  const scale = t.length > 12 && t.filter((x) => !Number.isFinite(amount(x))).length < 3;
  if (scale) return { min: lo, max: hi, ...knob, format: (v) => t[v - lo] ?? beyond(id, v), parse: (x) => { const v = parseText(x, t, lo); return v === null ? null : clampTo(v, lo, hi); } };
  const note = PARAMS[id][0] === 'Note', options = list(t.map((x) => (note && NUMBER.test(x) ? `1/${x}` : nice(x))), lo);
  return { options, control: t.length === 2 ? 'switch' : 'list' };
}
const button = (id) => PARAMS[id][3] === 0 && PARAMS[id][4] === 1 && ['Off', ''].includes(textsOf(id)[0]); // 0 off, 1 on (the Freeze keys: a picture on the display); starting values hold others, which are off
const onOff = (id) => PARAMS[id][3] === -1 && PARAMS[id][4] === 0; // -1 off, 0 on
/** The parameter fields of place k of block b, which holds parameter id. */
function field(id, b, k) {
  const base = { offset: at(b, k), size: BLOCKS[b].w, get: (d) => valueOf(d, b, k), set: (d, v) => setValue(d, b, k, v) };
  if (onOff(id)) return { ...base, get: (d) => (valueOf(d, b, k) ? 0 : 1), set: (d, v) => setValue(d, b, k, v ? 0 : -1), options: ON, control: 'switch' };
  if (button(id)) return { ...base, get: (d) => (valueOf(d, b, k) === 1 ? 1 : 0), options: ON, control: 'switch' };
  const s = shape(id), [, , , lo, hi] = PARAMS[id];
  // a program may hold a value its page does not reach
  return s.options ? { ...base, ...s, dynamic: (d) => { const v = valueOf(d, b, k); return v < lo || v > hi ? { options: [...s.options, [v, `(${v})`]], control: 'list' } : {}; } } : { ...base, ...s };
}

// ------------------------------------------------------------------ names, cards and help of the parameters
const WORDS = [[/^FeedBack/, 'Feedback'], [/\bCross PDLY\b/, 'Cross predelay'], [/\bCenter PDLY\b/, 'Center predelay'], [/\bPDLY\b/, 'predelay'], [/\bCross ER\b/, 'Cross early reflection'], [/\bER\b/, 'Early reflection'], [/\bDLY\b/, 'delay'], [/\bFB\b/, 'feedback'], [/\bCHORS\b/, 'Chorus'], [/\bPCH\b/, 'Pitch'], [/\bTM\b/, 'time'], [/\bLvl\b/, 'level'], [/\bFREQ\b/, 'frequency'], [/\bfc\b/, 'frequency'], [/\bEG\b/, 'Envelope'], [/\bPAN\b/, 'Panning'], [/\bOSC\b/, 'Oscillator'], [/\bMIC\b/, 'Microphone'], [/\bREC\b/, 'Record'], [/^(Band|Delay|LFO)(\d)/, '$1 $2'], [/\bOn\/Off/, 'on'], [/\bSens$/, 'Sensitivity'], [/^Pitch\(Tonic\)/, 'Pitch (tonic)'], [/\bHi\b/, 'High'], [/\bCH Phase\b/, 'channel phase'], [/Sibiliance/, 'Sibilance'], [/Inst\(ch1\) ?/, 'Instrument '], [/Smoothing/, 'Smoothing'], [/Mix\/Inv/, 'mix'], [/^Calibration:A/, 'Calibration of A'], [/ch(\d)/, 'ch$1']];
function wordsOf(long) {
  const t = WORDS.reduce((s, [re, to]) => s.replace(re, to), long);
  return cap(t.split(' ').map((w, i) => (/^[A-Z][a-z]+\d?$/.test(w) && i ? w.toLowerCase() : w)).join(' ').replace(/\s+/g, ' ').trim());
}
const has = (t, re) => t.ids.some((id) => id && re.test(PARAMS[id][1]));
const REVERBS = [32, 33, 34, 35, 36, 88, 90];
/** The card of a parameter in a type and its name there. */
function placeOf(t, long, b) {
  const main = BLOCKS[b].name, kind = t.id; let m;
  const strip = (re) => wordsOf(long.replace(re, '').trim());
  if (/^Effect On/.test(long)) return [main, 'On'];
  if (/^Effect Balance/.test(long)) return [main, wordsOf(long)];
  if (kind < 5) return ['Levels', long.replace(/^Fx (A|B) Output Level ch(\d)$/, 'Effect $1, ch$2').replace(/^Dry (A|B) Output Level$/, (_x, c) => `Direct, ch${c === 'A' ? 1 : 2}`)];
  if (kind < 19) { // the equalizers
    const set = { 16: 'shelves', 17: 'cuts', 18: 'bands' }[kind];
    if ((m = /^(.*?) ?ch(\d)$/.exec(long))) return [`${main} ${set}, channel ${m[2]}`, wordsOf(m[1].replace('LCF', 'Low cut').replace('HCF', 'High cut').replace('EQ Total', 'Total'))];
    return [main, long === 'EQ Mode' ? 'Position' : wordsOf(long)];
  }
  if (kind === 53 && (m = /^(.*?) ?ch(\d)$/.exec(long))) return [`Equalizer ${b === 2 ? 'A' : 'B'}, channel ${m[2]}`, wordsOf(m[1].replace('EQ Total', 'Total').replace('LPF', 'Low pass'))];
  if (kind === 56) return (m = /^(LPF|PEQ) (.*)$/.exec(long)) ? [m[1] === 'LPF' ? 'Low pass filter' : 'Parametric EQ', wordsOf(m[2])] : [/^EQ/.test(long) ? 'Parametric EQ' : 'Control', strip(/^EQ /)];
  if (has(t, /^Ducking Target/) && /^(Ducking Target|Threshold|Attack|Release Time|Control|Offset|Manual)/.test(long)) return ['Ducking', wordsOf(long)];
  if (has(t, /^Trigger Select/) && /^(Trigger|Threshold|LFO Mode|LFO Start)/.test(long)) return ['Trigger', wordsOf(long)];
  if (kind === 83 && /^(Attack|Release)/.test(long)) return ['Trigger', wordsOf(long)];
  if ((m = /^SHG(\d) (.*)$/.exec(long))) return [`Sub harmonic ${m[1]}`, wordsOf(m[2])];
  if ((m = /^Note Interval\((.*)\) ch(\d)$/.exec(long))) return [`Note intervals, channel ${m[2]}`, m[1]];
  if ((m = /^(Low|Mid|Hi) (.*)$/.exec(long)) && [63, 67].includes(kind)) return [`${m[1] === 'Hi' ? 'High' : m[1]} band`, wordsOf(m[2].replace(/^(Flanger|Chorus) /, kind === 63 ? '' : ''))];
  if (/^Crossover/.test(long)) return [main, wordsOf(long)];
  if ([39, 47, 48].includes(kind) && (m = /^(?:Input Select |(?:Delay|Feedback ?|LPF))(\d)/.exec(long))) return [`Delay ${m[1]}`, wordsOf(long.replace(/^Input Select \d/, 'Input Select').replace(/^(\w+?) ?\d/, '$1').replace(/^Delay (?!Time)/, ''))];
  if (kind === 64 && (m = /^(Predelay|Mix)(\d) (.*)$/.exec(long))) return [m[1] === 'Mix' ? 'Mix levels' : 'Predelay times', wordsOf(`Chorus ${m[2]} ${m[3].replace(/^(Time|Level) /, '')}`)];
  if (kind === 76 && (m = /^(Pitch|Delay|Feedback)(\d) (.*)$/.exec(long))) return [`Pitch ${m[2]}`, wordsOf(`${m[1]} ${m[3]}`)];
  if ((m = /^Tap(\d) (.*)$/.exec(long))) return [`Tap ${m[1]}`, wordsOf(m[2])];
  if (kind === 80 && /^(EG|Threshold)/.test(long)) return ['Envelope', wordsOf(long.replace(/^EG /, ''))];
  if (kind === 77 && /^(Base|Scale|Control|Calib|Pitch|$)/.test(long)) return [/^Pitch/.test(long) ? 'Pitch shift' : main, long ? wordsOf(long) : 'Note played'];
  if (kind === 81) return /^Inst/.test(long) ? ['Instrument (channel 1)', cap(strip(/^Inst\(ch1\) ?/))] : /^Sib/.test(long) ? ['Sibilance', strip(/^Sibiliance /)] : /^(Voc|Voice|Vocoder)/.test(long) && !/Color|Mode|Output/.test(long) ? ['Voice (channel 2)', cap(strip(/^Voice\(ch2\) ?/))] : [main, wordsOf(long)];
  if (kind === 86) return /^(Play|Stop|Start|Loop)/.test(long) || /Point/.test(long) ? ['Playback', wordsOf(long)] : ['Recording', wordsOf(long)];
  // the types of two effects
  if (kind >= 88) {
    if (/Combination/.test(long)) return [main, 'Order'];
    if (/^(Reverb|Predelay|Size|Spread|Presence|Rotate)/.test(long)) return ['Reverb', wordsOf(long)];
    if (/^(Chorus|CHORS|LFO)/.test(long)) return ['Chorus', wordsOf(long)];
    if (/^(Pitch|PCH)/.test(long)) return ['Pitch shift', wordsOf(long)];
    return ['Delay', wordsOf(long)];
  }
  if (REVERBS.includes(kind)) {
    if (/Early|^ER|Cross ER|Cluster/.test(long)) return ['Early reflections', wordsOf(long)];
    if (/PDLY|Predelay/.test(long)) return ['Predelay', wordsOf(long)];
    if (/^(Gate|Envelope|Release|Center Output)/.test(long)) return ['Gate', wordsOf(long)];
    return ['Reverb', wordsOf(long)];
  }
  if ([49, 50].includes(kind)) return /^(HPF|LPF|PEQ)/.test(long) ? ['Filter', wordsOf(long)] : [main, wordsOf(long)];
  if (kind === 41 && /^(Tempo|Note|Time Fine)/.test(long)) return ['Delay', wordsOf(long)];
  if (/^(LFO|LFO2|Depth|Step|Tempo|Note|Panning Cycle|Vibrato|Tremolo)/.test(long) && ![37, 54, 59, 84].includes(kind)) return ['Modulation', wordsOf(long)];
  if (/^(Stage|Resonance|Manual ch|Cross Phaser|Crossout)/.test(long) && kind !== 59) return ['Phaser', wordsOf(long)];
  if (kind === 80 && /^LPF/.test(long)) return [main, wordsOf(long)];
  if (/^(Delay|Dry Delay|Predelay|FeedBack|Feedback|Saturation|LPF|HPF|Time Fine|Last Tap|Release Level|CHORS)/.test(long)) return ['Delay', wordsOf(long)];
  if (kind === 40 && /^(Tap|Diffusion|Output Width|Input)/.test(long)) return ['Taps', wordsOf(long)];
  if (kind === 46) return ['Delay', wordsOf(long)];
  return [main, wordsOf(long)];
}
const HELP = [
  [/On\/Off/, 'Off: the sound passes unchanged'], [/Balance/, 'Direct sound : effect sound. Type the share of the effect'], [/Combination/, 'Which of the two comes first'], [/EQ Mode/, 'Pre: before the effect, post: after it'],
  [/Phase Offset|LFO (CH|Tremolo) Phase|LFO CH|LFO Phase/, 'How far the LFOs of the two channels are apart, in degrees'], [/Signal Phase/, 'Inverse: turned over'], [/Start Point/, 'Where the LFO starts when it is triggered, in degrees'], [/LFO Mode/, 'Trig: the LFO starts again with each trigger'], [/LFO\d? Freq/, 'Speed'], [/Waveform/, 'The way it moves'], [/^Step/, 'Speed at which it moves in steps'], [/Depth/, 'How far it moves'],
  [/Input Select|Source$/, 'What it works from'], [/^Cross (PDLY|ER)|Center PDLY/, 'From the other channel or both'], [/Predelay|PDLY/, 'Time or level before the reverb or effect starts'], [/^Reverb Time/, 'How long it takes to die away'], [/^Size/, 'Size of the room'], [/^Spread/, 'How wide and dense the sound spreads'], [/^Presence/, 'How long the highest frequencies last'], [/^Rotate High/, 'How long the highs last against the reverb time'], [/^Rotate Low F/, 'Up to this frequency the lows are changed'], [/^Rotate Low G/, 'The lows in the reverb'], [/^(Cross )?ER|Cluster/, 'The first echoes of the room; minus: turned over'], [/^Center Output/, 'What the center reverb adds to this channel'],
  [/Gate Time/, 'How long it stays open'], [/Envelope Direction/, 'Inverse: rises in place of falling'], [/Envelope Form|Release Form/, 'The way it runs'], [/Mask/, 'For this long no new trigger is taken'], [/^Trigger Select/, 'Key: the trigger key or a controller; signal: the sound itself'], [/^Trigger Key/, 'On: starts it'],
  [/Threshold/, 'Level where it starts to work'], [/Ducking Target/, 'What is turned down while there is a signal'], [/Sensitivity/, 'How strongly it follows the signal'], [/Attack/, 'Time to its full effect'], [/Release Level/, 'How loud the repeats go on after the effect is turned off'], [/Release Time/, 'Time to go back'], [/Polarity/, 'Inverse: works the other way round'], [/Offset/, 'How much is left when it is turned down'], [/^Manual/, 'Its place when the source is manual'],
  [/^Dry Delay/, 'Delay of the direct sound'], [/^Time Fine|Pitch Fine/, 'Fine adjustment'], [/F(eed)?B(ack)?\d? ?.*Mode|Output Mode/i, 'Cross: each channel goes to the other'], [/F(eed)?[Bb](ack)? Time|FeedBack Time/, 'Time after which the sound comes back'], [/Feedback|\bFB\b/, 'How much comes back; minus: turned over'], [/Saturation/, 'Tape saturation in the feedback'], [/Slope/, 'How steep the filter is'], [/^(Tempo|Note)/, 'The time as a note value of a tempo'], [/Panning Cycle/, 'How often it goes round in a note'],
  [/^Ratio/, 'How strongly loud parts are turned down'], [/Detect Mode/, 'Link: both channels are turned down alike'], [/Curve/, 'The way the level is turned down'], [/^Drive|^Gain ch|Inst.*Drive/, 'How hard it is driven'], [/Noise Red/, 'How strongly hiss is taken away'], [/Direct Blend/, 'Direct sound mixed in'], [/Tone/, 'Brightness'], [/Color/, 'Character of the sound'], [/Exciter/, 'How much of the new harmonics is added; minus: turned over'],
  [/^Pitch|PTCH/, 'How far the pitch moves; 100 cents are a semitone'], [/Note Interval/, 'Semitones this note of the scale is moved by. Worked out again when the scale or pitch changes, and when the unit loads the program: not kept in a memory'], [/^Base Key/, 'The key of the piece'], [/^Scale/, 'The scale of the piece'], [/^Calibration/, 'The frequency of A'], [/Shift Frequency/, 'Moves every frequency by this much'], [/Speed Select/, 'Slow or fast rotors'], [/Speed Ratio/, 'Speeds up or slows down both rotors'], [/Speaker Balance/, 'Horn : rotor'], [/Ambience/, 'The room around it'], [/Vocal/, 'Place of the voice to take out, between the channels'], [/Crossover/, 'Splits the sound into the bands'], [/Resonance/, 'How sharp it is'], [/Stage/, 'More stages: more notches'],
  [/Over Dubbing/, 'On: adds to what is recorded'], [/Ready|REC|Play|Stop/, 'On: does it'], [/Point/, 'Place in the recording'], [/Wall|Distance|Depth/, 'Place in the room'], [/Panning/, 'Place between the channels'], [/ Q( |$)/, 'Width of the band: higher is narrower'], [/(Freq|frequency|FREQ|fc)/, 'Its frequency'], [/Gain/, 'Boost or cut'], [/Mode/, 'How it works'], [/Time|Length/, 'Time. Type ms or s'], [/Level|Mix/, 'Loudness; minus: turned over'],
];
const helpOf = (long) => HELP.find(([re]) => re.test(long))?.[1] ?? wordsOf(long || 'The note the unit hears');
/** Name of a parameter: the OS calls the second channel's mode of the Dynamic Filter "ch1" too. */
const longOf = (id) => (/2$/.test(PARAMS[id][0]) && /^PEQ Mode ch1$/.test(PARAMS[id][1]) ? 'PEQ Mode ch2' : PARAMS[id][1]);
/** The places of block b with its type now that hold a parameter: [place, parameter]. */
const placesOf = (d, b) => kindOf(d, b).ids.map((id, k) => [k, id]).filter(([k, id]) => id && k);

// ------------------------------------------------------------------ parameters
const params = [];
const STRUCTURES = ['Effect A, then effect B', 'Effect B, then effect A', 'Side by side, one input', 'Two separate effects', 'From one program to the next'];
const ICON_NAMES = ['Guitarist', 'Electric guitar', 'Acoustic guitar', 'Bass guitar', 'Clapping hands', 'Congas', 'Drum kit', 'Bass drum', 'Snare drum', 'Tom toms', 'Cymbal', 'Hi-hat', 'Choir', 'Female singer', 'Male singer', 'Flute', 'Saxophone', 'Trumpet', 'Violin', 'Electric piano', 'Grand piano', 'Organ', 'Synthesizer', 'Bass synthesizer', 'Solo', 'Backing', 'Rhythm', 'Sampler', 'Mixing desk', 'Tape recorder', 'Cassette', 'Tape', 'PA speaker', 'Studio microphone', 'Microphone', ...'1234567890!?ABCDEFGHIJKLMNOP'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], two = (v) => String(v).padStart(2, '0');
/** "2026-12-23 14:05" as the unit keeps it: 7 bits year, 4 month, 5 day, then hour and minute. */
const dateOf = (d) => { const y = d[DATE] >> 1, m = ((d[DATE] & 1) << 3) | (d[DATE + 1] >> 5), day = d[DATE + 1] & 31; return MONTHS[m - 1] && day ? `${y < 80 ? 2000 + y : 1900 + y}-${two(m)}-${two(day)} ${two(d[DATE + 2])}:${two(d[DATE + 3])}` : '--'; };
const dateNumber = (d) => d.subarray(DATE, DATE + 4).reduce((p, x) => p * 256 + x, 0);
params.push(
  { key: 'structure', label: 'Structure', group: 'Program', section: 'main', offset: at(5, 0), relayout: true, set: (d, v) => setType(d, 5, v), options: STRUCTURES.map((t, i) => [i, `${typeName(i)}: ${t}`]), control: 'list', block: 5, place: 0, help: 'How the two effects are connected' },
  { key: 'icon', label: 'Picture', group: 'Program', section: 'main', offset: 1, options: list(ICON_NAMES), control: 'list', stored: true, help: 'The picture the display shows with the program. Goes to the unit with Store' },
  { key: 'protect', label: 'Protect', group: 'Program', section: 'main', offset: 0, size: 1, get: (d) => (d[0] >> 6) & 1, set: (d, v) => { d[0] = (d[0] & 0xbf) | (v << 6); }, options: ON, control: 'switch', stored: true, help: 'On: the unit\'s own SAVE does not overwrite the program. Store here does all the same. Goes to the unit with Store' },
  { key: 'date', label: 'Saved', group: 'Program', section: 'main', offset: DATE, size: 1, ...shown(dateNumber, () => ''), dynamic: (d) => ({ options: [[dateNumber(d), dateOf(d)]] }), help: 'When the program was stored' },
  ...TYPES.get(0).ids.flatMap((id, k) => (id && k ? [{ key: `level${k}`, label: placeOf(TYPES.get(0), longOf(id), 5)[1], group: 'Levels', section: 'main', ...field(id, 5, k), block: 5, place: k, id, help: k > 9 ? 'Loudness of the direct sound' : 'Loudness after this effect' }] : [])),
);
export const keyOf = (b, type, k) => `b${b}_${type}_${k}`;
for (const b of [1, 2, 3, 4]) {
  const { section, name: main, types: [first, last] } = BLOCKS[b], numbers = range(first, last).filter((t) => TYPES.has(t));
  params.push({ key: `type${b}`, label: 'Type', group: main, section, offset: at(b, 0), size: BLOCKS[b].w, get: (d) => typeOf(d, b), options: numbers.map((t) => [t, typeName(t)]), control: 'list', relayout: true, set: (d, v) => setType(d, b, v), block: b, place: 0, help: 'What it does. A new one starts with the unit\'s own values' });
  for (const type of numbers) {
    const t = TYPES.get(type);
    t.ids.forEach((id, k) => {
      if (!id || !k) return;
      const long = longOf(id), [group, label] = placeOf(t, long, b), f = field(id, b, k), more = f.dynamic, meter = !long;
      params.push({ key: keyOf(b, type, k), label, group, section, ...f, ...(meter ? { readOnly: true } : {}), ...(type === PITCHER && [SCALE_AT, ...TONIC_AT].includes(k) ? { relayout: true, set: (d, v) => { if (valueOf(d, b, k) === v) return; setValue(d, b, k, v); setIntervals(d, b, k === SCALE_AT ? [0, 1] : [TONIC_AT.indexOf(k)]); } } : {}), block: b, type, place: k, id, help: meter ? 'The note the unit hears, when it was read' : helpOf(long), dynamic: (d) => (typeOf(d, b) === type ? more?.(d) ?? {} : { hidden: true }) });
    });
  }
}

// ------------------------------------------------------------------ controllers and the PLAY page: they reach the unit with Store
const SOURCES = [...range(0, 31).map((c) => [c, `Control ${c}`]), ...range(32, 88).map((v) => [v, `Control ${v + 32}`]), [89, 'Note number'], [90, 'Note velocity'], [91, 'Pitch bend'], [92, 'Channel pressure'], [93, 'MIDI clock'], [94, 'Pedal 1'], [95, 'Pedal 2']].filter(([v]) => v !== 88); // control 120 is a channel mode message
const TARGETS = [[0, 'off'], [2, 'Effect A'], [1, 'EQ A'], [4, 'Effect B'], [3, 'EQ B'], [5, 'Levels']];
const cardAt = (d, b, id) => placeOf(b === 5 ? TYPES.get(0) : kindOf(d, b), longOf(id), b);
/** Its name in a list of all parameters of its block: with the card's where two have the same. */
function nameAt(d, b, k, id) {
  const [group, label] = cardAt(d, b, id), twice = placesOf(d, b).filter(([, o]) => cardAt(d, b, o)[1] === label).length > 1;
  const ch = /, channel (\d)$/.exec(group), short = ch ? `${label} ch${ch[1]}` : label;
  return (twice || ([56, 81].includes(typeOf(d, b)) && group !== BLOCKS[b].name)) && !(ch && !/^Note/.test(group)) ? `${group.replace(/,? \(?channel \d\)?$/, '')}: ${short}` : /^Note/.test(group) ? `Note interval: ${short}` : short;
}
/** What a controller can move (all: what the PLAY page can show) in block b: [place, name]. */
const TARGET_LISTS = new Map(); // by block, type and all: the same for every program
export function targetsOf(d, b, all = false) {
  if (b < 1 || b > 5) return [[0, '--']];
  const key = `${b},${typeOf(d, b)},${all}`; let t = TARGET_LISTS.get(key);
  if (!t) TARGET_LISTS.set(key, t = placesOf(d, b).filter(([, id]) => all || PARAMS[id][6]).map(([k, id]) => [k, nameAt(d, b, k, id)]));
  return t;
}
const withNow = (options, v) => (options.some(([x]) => x === v) ? options : [...options, [v, `(${v})`]]);
const fullRange = (d, i) => { const r = recordOf(d, i), id = kindOf(d, r[1] >> 5).ids[r[1] & 31], [, , , lo, hi] = PARAMS[id] ?? []; r.set([(lo >> 8) & 255, lo & 255, (hi >> 8) & 255, hi & 255], 4); };
for (let i = 0; i < 6; i++) {
  const a = CONTROL + 8 * i, base = { group: `Controller ${i + 1}`, section: 'control', size: 1, stored: true }, off = (d) => !(d[a + 1] >> 5), live = (d) => (off(d) ? { hidden: true } : {}), key = `rtc${i + 1}`;
  const limit = (o, name, label, help) => ({
    ...base, key: `${key}_${name}`, label, offset: a + o, size: 2, min: -32768, max: 32767, get: (d) => signed((d[a + o] << 8) | d[a + o + 1], 16), set: (d, v) => { d[a + o] = (v >> 8) & 255; d[a + o + 1] = v & 255; }, help,
    dynamic: (d) => { if (off(d)) return { hidden: true }; const id = kindOf(d, d[a + 1] >> 5).ids[d[a + 1] & 31]; if (!id) return { hidden: true }; const s = onOff(id) ? { options: [[-1, 'off'], [0, 'on']], control: 'list' } : shape(id), v = signed((d[a + o] << 8) | d[a + o + 1], 16); return s.options ? { ...s, options: withNow(s.options, v) } : s; },
  });
  params.push(
    { ...base, key: `${key}_source`, label: 'Source', offset: a, options: SOURCES, control: 'list', dynamic: live, help: 'What moves it: a control change, note, bend, pressure, the MIDI clock or a pedal' },
    { ...base, key: `${key}_block`, label: 'Moves', offset: a + 1, get: (d) => d[a + 1] >> 5, set: (d, v) => { if (d[a + 1] >> 5 === v) return; if (!v) { d.set([1, 0, 0x7f, 0xff, 0xff, 0, 0], a + 1); return; } d[a + 1] = (v << 5) | (targetsOf(d, v)[0]?.[0] ?? 1); fullRange(d, i); }, options: TARGETS, control: 'list', help: 'The part of the program it moves' },
    { ...base, key: `${key}_param`, label: 'Parameter', offset: a + 1, get: (d) => d[a + 1] & 31, set: (d, v) => { d[a + 1] = (d[a + 1] & 0xe0) | v; if (!off(d)) fullRange(d, i); }, options: [[0, '--']], control: 'list', dynamic: (d) => (off(d) ? { hidden: true } : { options: withNow(targetsOf(d, d[a + 1] >> 5), d[a + 1] & 31) }), help: 'What it moves there' },
    { ...base, key: `${key}_from`, label: 'From', offset: a + 2, min: 0, max: 127, ...knob, dynamic: live, help: 'The place of the controller where it starts to move the parameter' },
    { ...base, key: `${key}_to`, label: 'To', offset: a + 3, min: 0, max: 127, ...knob, dynamic: live, help: 'The place of the controller where the parameter has its last value' },
    limit(4, 'min', 'First value', 'The value at the start of the controller\'s way'),
    limit(6, 'max', 'Last value', 'The value at the end of the controller\'s way'),
  );
}
for (let i = 0; i < 6; i++) {
  const a = ACTIVE + 2 * i, off = (d) => !(d[a] >> 5), base = { group: `Key F${i + 1}`, section: 'play', size: 1, offset: a, stored: true };
  params.push(
    { ...base, key: `play${i + 1}_block`, label: 'Shows', get: (d) => d[a] >> 5, set: (d, v) => { if (d[a] >> 5 !== v) { d[a] = v ? (v << 5) | (targetsOf(d, v, true)[0]?.[0] ?? 1) : 1; d[a + 1] = 0; } }, options: TARGETS, control: 'list', help: 'The part of the program this key of the PLAY page is for' },
    { ...base, key: `play${i + 1}_param`, label: 'Parameter', get: (d) => d[a] & 31, set: (d, v) => { d[a] = (d[a] & 0xe0) | v; }, options: [[0, '--']], control: 'list', dynamic: (d) => (off(d) ? { hidden: true } : { options: withNow(targetsOf(d, d[a] >> 5, true), d[a] & 31) }), help: 'What the key and the dial set there' },
  );
}

// ------------------------------------------------------------------ pictures: structures, program pictures, EQ curves
/** A structure as the unit's mixer page draws it: inputs at the left, the two effects by name, the direct sound below. */
export function drawStructure(value, d) {
  const [svg, el] = svgOf(208, 100), line = (...p) => el('path', { d: `M${p.map((x) => x.join(' ')).join(' L')}`, fill: 'none', stroke: 'currentColor' });
  const box = (x, y, b) => { const t = d ? typeName(typeOf(d, b)) : ''; el('rect', { x, y, width: 72, height: 28, rx: 3, fill: 'none', stroke: 'currentColor' }); el('text', { x: x + 36, y: y + 12, 'text-anchor': 'middle', 'font-size': 10, fill: 'currentColor' }, BLOCKS[b].name); if (t) el('text', { x: x + 36, y: y + 23, 'text-anchor': 'middle', 'font-size': 8, fill: 'currentColor', ...(t.length > 15 ? { textLength: 66, lengthAdjust: 'spacingAndGlyphs' } : {}) }, t); };
  const direct = (y, x = 200) => { line([8, y], [8, 88], [84, 88]); el('text', { x: 104, y: 91.5, 'text-anchor': 'middle', 'font-size': 10, fill: 'currentColor' }, 'Direct'); line([124, 88], [x, 88], [x, y]); };
  if (value < 2) { box(24, 24, value ? 4 : 2); box(112, 24, value ? 2 : 4); line([2, 38], [24, 38]); line([96, 38], [112, 38]); line([184, 38], [206, 38]); direct(38, 194); return svg; }
  if (value === 4) { box(68, 24, 2); line([2, 38], [68, 38]); line([140, 38], [206, 38]); direct(38, 194); return svg; }
  box(68, 6, 2); box(68, 42, 4);
  if (value === 2) { line([2, 38], [40, 38], [40, 20], [68, 20]); line([40, 38], [40, 56], [68, 56]); } else { line([2, 20], [68, 20]); line([2, 56], [68, 56]); el('text', { x: 20, y: 16, 'font-size': 8, fill: 'currentColor' }, 'ch1'); el('text', { x: 20, y: 52, 'font-size': 8, fill: 'currentColor' }, 'ch2'); }
  line([140, 20], [168, 20], [168, 56], [140, 56]); line([168, 38], [206, 38]); direct(value === 2 ? 38 : 56, 194);
  if (value === 3) line([194, 56], [194, 38]);
  return svg;
}
const PICTURE = { w: 32, h: 16 };
/** A program picture, dot by dot as on the display. */
export function drawIcon(value) {
  const [svg, el] = svgOf(PICTURE.w * 3, PICTURE.h * 3), dots = bytes64(ICONS); let path = '';
  for (let y = 0; y < PICTURE.h; y++) for (let x = 0; x < PICTURE.w; x++) if (((dots[64 * value + 4 * y + (x >> 3)] ?? 0) >> (7 - (x & 7))) & 1) path += `M${3 * x} ${3 * y}h3v3h-3z`;
  el('path', { d: path, fill: 'currentColor' });
  return svg;
}
const hz = (_v, _k, text) => amount(text), qv = (_v, _k, text) => parseFloat(text);
const groupInfo = {};
const keyNamed = (b, type, group, label) => params.find((p) => p.block === b && p.type === type && p.group === group && p.label === label)?.key;
const bandRows = (b, type, group, n) => { groupInfo[group] = { eq: { range: 24, hz, qv, bands: range(1, n).map((i) => ({ type: 'peak', label: `Band ${i}`, on: keyOf(b, type, 1), freq: keyNamed(b, type, group, `Band ${i} frequency`), gain: keyNamed(b, type, group, `Band ${i} gain`), q: keyNamed(b, type, group, `Band ${i} Q`) })) } }; };
for (const b of [1, 3]) for (const ch of [1, 2]) {
  const name = (t) => `${BLOCKS[b].name} ${t}, channel ${ch}`, k = (type, t, label) => keyNamed(b, type, name(t), label);
  groupInfo[name('shelves')] = { eq: { range: 24, hz, bands: ['Low', 'High'].map((x) => ({ type: x === 'Low' ? 'lowshelf' : 'highshelf', label: x, on: keyOf(b, 16, 1), freq: k(16, 'shelves', `${x} frequency`), gain: k(16, 'shelves', `${x} gain`) })) } };
  groupInfo[name('cuts')] = { eq: { range: 24, hz, bands: ['Low', 'High'].map((x) => ({ type: x === 'Low' ? 'lowcut' : 'highcut', label: `${x} cut`, on: keyOf(b, 17, 1), freq: k(17, 'cuts', `${x} cut frequency`) })) } };
  bandRows(b, 18, name('bands'), 2);
}
for (const b of [2, 4]) for (const ch of [1, 2]) bandRows(b, 53, `Equalizer ${b === 2 ? 'A' : 'B'}, channel ${ch}`, 4);
for (const p of params) groupInfo[p.group] ??= { envelope: false }; // attack and release here are times of a detector
const bandLabel = (l) => (/^Band \d/.exec(l)?.[0] ?? (/Total/.test(l) ? 'Total' : 'Filter'));
const layout = [...new Set(params.map((p) => p.group))].map((group) => {
  if (!/(bands|Equalizer [AB]), channel/.test(group)) return { group };
  const of = params.filter((p) => p.group === group);
  return { group, rows: [...new Set(of.map((p) => bandLabel(p.label)))].map((label) => ({ label, keys: of.filter((p) => bandLabel(p.label) === label).map((p) => p.key) })) };
});
groupInfo.Program = { draw: ({ data }) => { const box = document.createElement('div'); box.className = 'row'; box.append(drawStructure(typeOf(data, 5), data), drawIcon(data[1])); return box; } };

// ------------------------------------------------------------------ the unit
// used: [user memory] -> does it hold a program (as last seen). known: programs read this session, whose name, picture and controllers can
// be told from the values that play. morph: the morphing time in tenths of a second (as new, until the settings are read). last: the program loaded or stored from here last. unsure: those of the program shown are a guess
const fresh = () => ({ sysRead: false, used: [], known: new Map(), last: null, unsure: false, morph: 25 });
const unit = fresh();
const NOT_READY = 'The unit does not answer. Check the MIDI channel and that EXCLV is on (SYSTEM, MIDI, Rx-Sw), and that both cables are connected';
const ask = async (api, msg, ok, timeout = 1500) => { const r = await api.g.client.request(Uint8Array.from(msg), { match: (_x, raw) => { const y = parse(raw); return !!y && ok(y); }, timeout }); return parse(r.raw ?? r); };
const failed = (err) => { if (err?.cancelled) throw err; throw new Error(NOT_READY, { cause: err }); };
const FIRST = [2, 3].map((b) => b * BANK); // the user banks
const isUser = (n) => n >= FIRST[0];
async function readMemory(api, n) {
  let x; try { api.send([clean()]); x = await ask(api, programRequest(chOf(api.ctx), n), (y) => y.kind === 'program' && y.n === n); } catch (err) { failed(err); }
  const good = used(x.data) && genuine(x.data);
  if (isUser(n)) { unit.used[n] = good; if (good) unit.known.set(n, x.data); else unit.known.delete(n); }
  return good ? x.data : null;
}
/** The same types and values, whatever name, picture, controllers and PLAY page. */
const sameSound = (a, b) => [1, 2, 3, 4, 5].every((x) => typeOf(a, x) === typeOf(b, x) && placesOf(a, x).every(([k]) => valueOf(a, x, k) === valueOf(b, x, k)));
const sameTypes = (a, b) => [1, 2, 3, 4, 5].every((x) => typeOf(a, x) === typeOf(b, x));
/** A program of these five types with the unit's own starting values: both effects at 0 dB, no controllers, three parameters of each effect on the PLAY page. */
export function started(types) {
  const d = new Uint8Array(SIZE); d[0] = 0x80;
  for (let i = 0; i < 6; i++) { d.set(OFF, CONTROL + 8 * i); d.set([(i < 3 ? 2 : 4) << 5, 0], ACTIVE + 2 * i); }
  types.forEach((t, i) => { setValue(d, i + 1, 0, BLOCKS[i + 1].types[0] === t ? t + 1 : BLOCKS[i + 1].types[0]); setType(d, i + 1, t); });
  for (const [k, id] of placesOf(d, 5)) if (k) setValue(d, 5, k, /^Dry/.test(longOf(id)) ? PARAMS[id][3] : 0);
  return setName(d, '');
}
/** Marks of what a program plays (types and values), and of all of it but its date and protection. */
export const soundMark = (d) => { const x = asLoaded(d); return hashBytes([1, 2, 3, 4, 5].flatMap((b) => [typeOf(x, b), ...placesOf(x, b).flatMap(([k]) => { const v = valueOf(x, b, k); return [(v >> 8) & 255, v & 255]; })])); };
export const wholeMark = (d) => { const x = asLoaded(d); return hashBytes([...x.subarray(1, DATE), ...x.subarray(DATE + 4)]); };
/** The presets and factory programs that play like d, out of the user's firmware or the unit. */
async function* likely(api, d) {
  if (api.g.demo) { for (let n = 0; n < ROM + FACTORIES; n++) yield preset(n); return; }
  const mark = soundMark(d);
  for (let n = 0; n < ROM; n++) if (PRESET_MARKS[n] === mark) yield readMemory(api, n);
  for (let i = 0; i < FACTORIES; i++) if (FACTORY[i][2] === mark) yield fromFirmware(i) ?? readMemory(api, FIRST[0] + FACTORY[i][0]);
}
const readValue = async (api, b, k) => (await ask(api, askValue(chOf(api.ctx), b, k), (y) => y.kind === 'value' && y.block === b && y.place === k, 12500)).value; // it answers when a type is loaded, or one program has turned into the next
async function readTypes(api) { const out = []; api.send([clean()]); for (let b = 1; b <= 5; b++) out.push(await readValue(api, b, 0)); return out; }
/** What plays: its values one by one, which changes nothing in the unit. The unit does not tell the name, picture, controllers and PLAY page. */
async function readPlaying(api, again = 0) {
  let types, d;
  try {
    types = await readTypes(api);
    if (!types.every((t, i) => alive(i + 1, t))) throw new Error('The unit plays an empty memory. Load a program, then try again', { cause: 'empty' });
    d = started(types);
    for (let b = 1; b <= 5; b++) for (const [k] of placesOf(d, b)) setValue(d, b, k, await readValue(api, b, k));
    if ((await readTypes(api)).join() !== types.join()) { if (again < 2) return readPlaying(api, again + 1); throw new Error('The program changed while it was read. Try again', { cause: 'empty' }); }
  } catch (err) { if (err?.cause === 'empty') throw err; failed(err); }
  const shownNow = api.g.objectData?.program, all = [unit.last, shownNow, ...unit.known.values()].filter(Boolean), as = (x) => [x, asLoaded(x)].find((y) => sameSound(d, y));
  let exact = all.map(as).find(Boolean);
  if (!exact) for await (const x of likely(api, d)) if (x && (exact = as(x))) break;
  const near = exact ?? [unit.last, shownNow].filter(Boolean).find((x) => sameTypes(d, x));
  if (exact) { unit.unsure = false; return Uint8Array.from(exact); }
  if (near) { d.set(near.subarray(0, at(5, 0))); d.set(near.subarray(CONTROL), CONTROL); }
  unit.unsure = true;
  return d;
}
/** EQ Mode and Combination Mode: the unit loads the type again for them, as long as for a new type, keeping its values. */
const reloads = (id) => /^(EQ|Combination) Mode$/.test(longOf(id));
/** A whole program as single messages: the types, each with its pause, the values the unit loads for in the same way, then the others. now: the types the unit has, left out where they
 *  are the same. */
export function playMessages(ch, d, now = null) {
  const news = [5, 1, 2, 3, 4].filter((b) => now?.[b - 1] !== typeOf(d, b)), out = [clean(), ...news.flatMap((b) => [valueMessage(ch, b, 0, typeOf(d, b)), typed(ch)])], late = [];
  for (const b of [1, 2, 3, 4]) for (const [k, id] of placesOf(d, b)) if (reloads(id) && !(news.includes(b) && valueOf(d, b, k) === startOf(kindOf(d, b), k))) late.push([b, k]);
  out.push(...late.flatMap(([b, k]) => [valueMessage(ch, b, k, valueOf(d, b, k)), typed(ch)]));
  for (const b of [5, 1, 2, 3, 4]) for (const [k, id] of placesOf(d, b)) if (longOf(id) && !reloads(id)) out.push(valueMessage(ch, b, k, valueOf(d, b, k)));
  return out;
}
/** From one Morphing program to the next the unit loads for a second and the morphing time; it takes nothing else meanwhile. */
const loadMessages = (ctx, n, d) => [clean(), recall(chOf(ctx), n), ...range(1, typeOf(d, 5) === 4 ? Math.ceil((1200 + 100 * unit.morph) / WAITS.bypass) : 1).map(() => loaded(chOf(ctx)))];
/** A program for a user memory: marked as used, with this computer's time. */
function stamped(d, now = new Date()) {
  const o = Uint8Array.from(d), y = now.getFullYear() % 100, m = now.getMonth() + 1;
  o[0] |= 0x80; o.set([(y << 1) | (m >> 3), ((m & 7) << 5) | now.getDate(), now.getHours(), now.getMinutes()], DATE);
  return o;
}
const BANKS = ['P1', 'P2', 'U1', 'U2'];
const placeText = (n) => (n >= 4 * BANK ? 'BYPASS' : `${BANKS[Math.floor(n / BANK)]}-${two((n % BANK) + 1)}`);
const numberOf = (bank, i) => bank * BANK + i;
const took = (d) => { unit.last = Uint8Array.from(d); unit.unsure = false; return d; };
// The unit sends a program it had when new only while its user memory still holds it; a copy of the user's ROM has them all.
export const firmware = firmwarePresets({
  id: FAMILY, unit: 'DPS-V77', what: 'factory user programs', why: 'The DPS-V77 sends a factory user program only while its memory still holds it.', file: "the DPS-V77's program ROM (512 KB)", size: FACTORIES * SIZE,
  find: (image) => {
    const names = range(0, FACTORY.at(-1)[0]).map(() => null); for (const [n, t] of FACTORY) names[n] = setName(new Uint8Array(SIZE), t).slice(NAME, NAME + CHARS);
    const from = findRecords(image, names, SIZE, NAME); if (from < 0) return null;
    const out = new Uint8Array(FACTORIES * SIZE); FACTORY.forEach(([n], i) => out.set(image.subarray(from + n * SIZE, from + (n + 1) * SIZE), i * SIZE));
    return range(0, FACTORIES - 1).every((i) => genuine(out.subarray(i * SIZE, (i + 1) * SIZE))) ? out : null;
  },
});
/** Factory program i of the user's firmware, or null. */
const fromFirmware = (i) => firmware.whole()?.slice(i * SIZE, (i + 1) * SIZE) ?? null;
/** Factory program i: played from its memory while that still holds it, else the one of the firmware sent as single values. */
async function openFactory(api, i) {
  const [n, name, , mark] = FACTORY[i], here = await readMemory(api, FIRST[0] + n);
  if (here && (api.g.demo ? nameOf(here) === name : wholeMark(here) === mark)) { api.send(loadMessages(api.ctx, FIRST[0] + n, here)); return took(asLoaded(here)); }
  const d = fromFirmware(i); if (!d) throw new Error(`${placeText(FIRST[0] + n)} no longer holds "${name}". Load from firmware brings it back here`);
  let now; try { now = await readTypes(api); } catch (err) { failed(err); }
  api.send(playMessages(chOf(api.ctx), d, now)); return took(d);
}
/** Loads a memory on the unit and gives its program. An empty one is not loaded: the unit takes it for a program with no effects. */
async function open(api, bank, i) {
  needsUnit(api, 'DPS-V77', isUser(numberOf(bank, 0)) ? 'its memories' : 'its presets');
  if (bank === 4) return openFactory(api, i);
  const n = numberOf(bank, i), d = await readMemory(api, n);
  if (!d) throw new Error(`${placeText(n)} is empty`);
  api.send(loadMessages(api.ctx, n, d));
  return took(asLoaded(d));
}

// ------------------------------------------------------------------ user memories: swap, protect
const FOUND = 'Not in the manual: found in the OS.';
/** The user memories as a list, with the names read so far. */
const memoryList = (ctx) => range(FIRST[0], 4 * BANK - 1).map((n) => { const t = ctx?.names?.program?.get?.(`${Math.floor(n / BANK)}:${n % BANK}`); return { value: String(n), label: `${placeText(n)}${t ? ` ${t}` : ''}` }; });
const nameOrEmpty = (d) => (d ? `"${nameOf(d)}"` : 'empty');
const showName = (api, n, d) => api.g.setSlotName?.('program', Math.floor(n / BANK), n % BANK, d ? nameOf(d) : '');
const alike = (a, b) => (a && b ? a.length === b.length && a.every((v, i) => v === b[i]) : !a && !b);
/** Sends one of the two and waits for its answer. Without an answer the memories are read all the same: they tell what happened. */
const order = async (api, msg) => { try { api.send([clean()]); return (await ask(api, msg, (y) => y.kind === 'result', 3000)).ok; } catch (err) { if (err?.cancelled) throw err; return null; } };
const SWAP = {
  label: 'Swap two memories...', title: 'Two user memories of the unit change places. With an empty one, the program moves', needs: 'sysex',
  async run(api) {
    needsUnit(api, 'DPS-V77', 'its memories');
    const options = memoryList(api.ctx), f = await api.form('Swap two memories', [{ key: 'a', label: 'Memory', type: 'select', value: options[0].value, options }, { key: 'b', label: 'With', type: 'select', value: options[1].value, options }], 'Next', `Protected programs move too. ${FOUND}`);
    if (!f) return;
    const a = Number(f.a), b = Number(f.b); if (a === b) throw new Error('Choose two different memories');
    const [x, y] = [await readMemory(api, a), await readMemory(api, b)]; if (!x && !y) throw new Error('Both memories are empty');
    if (!(await api.confirm('Swap two memories?', `${placeText(a)}: ${nameOrEmpty(x)}. ${placeText(b)}: ${nameOrEmpty(y)}. They change places in the memory of the DPS-V77. The same swap brings them back.`, 'Swap'))) return;
    const ok = await order(api, swapMessage(chOf(api.ctx), a, b)), now = [await readMemory(api, a), await readMemory(api, b)];
    showName(api, a, now[0]); showName(api, b, now[1]);
    if (alike(now[0], y) && alike(now[1], x)) { api.toast(`${placeText(a)} and ${placeText(b)} changed places`); return; }
    throw new Error(ok === null || !ok ? 'The unit did not swap the memories' : 'The memories are not as expected after the swap. Look at both on the unit');
  },
};
const PROTECT = {
  label: 'Protect a memory...', title: 'Protects a user memory of the unit, or takes the protection off. The program is not sent', needs: 'sysex',
  async run(api) {
    needsUnit(api, 'DPS-V77', 'its memories');
    const options = memoryList(api.ctx), f = await api.form('Protect a memory', [{ key: 'n', label: 'Memory', type: 'select', value: options[0].value, options }, { key: 'on', label: 'Protection', type: 'select', value: '1', options: [{ value: '1', label: 'On' }, { value: '0', label: 'Off' }] }], 'Set', `Protection stops Save on the unit. Store and Swap from here still write. ${FOUND}`);
    if (!f) return;
    const n = Number(f.n), on = Number(f.on), d = await readMemory(api, n); if (!d) throw new Error(`${placeText(n)} is empty`);
    await order(api, protectMessage(chOf(api.ctx), n, on));
    const now = await readMemory(api, n); showName(api, n, now);
    if (((now?.[0] ?? 0) >> 6 & 1) !== on) throw new Error('The unit did not change the protection');
    api.toast(`${placeText(n)} ${nameOrEmpty(now)}: protection ${on ? 'on' : 'off'}`);
  },
};

const program = {
  key: 'program', page: 'Program', icon: '◆', label: 'Program', size: SIZE, cols: 6,
  init: () => started([16, 62, 16, 32, 0]),
  params,
  sections: [{ key: 'main', label: 'Program' }, { key: 'eqa', label: 'EQ A' }, { key: 'fxa', label: 'Effect A' }, { key: 'eqb', label: 'EQ B' }, { key: 'fxb', label: 'Effect B' }, { key: 'control', label: 'Controllers' }, { key: 'play', label: 'PLAY page' }],
  layout,
  groupInfo,
  galleries: [
    { key: 'structures', page: 'Structures', icon: '▦', param: 'structure', after: 'main', note: 'How the two effects are connected.', label: (v) => `${typeName(v)}: ${STRUCTURES[v]}`, draw: ({ value, data }) => drawStructure(value, data) },
    { key: 'pictures', page: 'Pictures', icon: '▣', param: 'icon', after: 'main', note: 'The picture on the unit\'s display.', label: (v) => ICON_NAMES[v], draw: ({ value }) => drawIcon(value) },
  ],
  nameField: { length: CHARS, get: nameText, set: setName, chars: `${range(0x20, 0x7e).filter((c) => c !== 0x60).map((c) => String.fromCharCode(c)).join('')}°`, label: 'Name', help: 'Up to 14 characters. Goes to the unit with Store' },
  note: 'Changes are heard at once; a new type, structure or order takes the unit two seconds. Name, picture, protection, controllers and the PLAY page reach the unit with Store only. After a type change from here, the unit shows its edit page. It then takes no program changes until you press PLAY on it or play a memory from here.',
  warning: () => (unit.unsure ? 'The unit does not send the name, picture, controllers and PLAY page of what plays: those shown may not be its own. Play or Edit a memory to have them right.' : null),
  fetch: readPlaying,
  actions: [SWAP, PROTECT],
  sendParam: (p, _v, d, ctx) => {
    const ch = chOf(ctx); if (p.stored || !p.block) return [];
    return [clean(), valueMessage(ch, p.block, p.place, valueOf(d, p.block, p.place)), ...(p.place && !reloads(p.id) ? [] : [loaded(ch)])];
  },
  name: nameOf,
  category: () => 'none',
  patchKinds: ['effect'],
  sendAll: { label: 'Send', title: 'Play this on the unit, without storing it. Takes 12 seconds or a little more', build: (d, ctx) => { took(d); return playMessages(chOf(ctx), d); } },
  slots: {
    label: 'Memories', banks: [[0, 'Presets P1'], [1, 'Presets P2'], [2, 'User U1'], [3, 'User U2'], [4, 'Factory user programs']],
    count: (bank) => (bank === 4 ? FACTORIES : BANK),
    slotLabel: (bank, i) => (bank === 4 ? placeText(FIRST[0] + FACTORY[i][0]) : placeText(numberOf(bank, i))),
    names: (bank) => (bank < 2 ? PRESET_NAMES.slice(bank * BANK, (bank + 1) * BANK) : bank === 4 ? FACTORY.map(([, t]) => t) : null),
    note: (bank) => (bank === 4 ? 'The programs a new unit has in its user memories: Edit reads one while its memory still holds it. Load from firmware brings the others back; playing one of those takes up to 12 seconds.' : bank > 1 ? 'Edit reads a program and plays it; Store writes the one edited here. Read names takes 17 seconds.' : 'Edit reads the preset from the unit, which has to be connected, and plays it.'),
    writable: (bank) => bank === 2 || bank === 3,
    name: nameOf,
    fetch: open,
    play: open,
    scanBank: async (api, bank, onName, stop) => { for (let i = 0; i < BANK; i++) { if (stop?.()) return; const d = await readMemory(api, numberOf(bank, i)); onName(i, d ? nameOf(d) : ''); } },
    store: (bank, i, ctx, d) => { const n = numberOf(bank, i), o = stamped(d); unit.used[n] = true; unit.known.set(n, o); took(o); return [clean(), programDump(chOf(ctx), n, o), ...loadMessages(ctx, n, o)]; },
    storeQuestion: (bank, i, ctx, d) => { const now = ctx?.names?.program?.get?.(`${bank}:${i}`); return `Write "${nameOf(d)}" into ${placeText(numberOf(bank, i))} of the DPS-V77${now ? `, which holds "${now}"` : ', replacing what it holds'}? A protected program is replaced too.${unit.unsure ? ' Its name, picture, controllers and PLAY page are those shown here.' : ''}`; },
  },
  toSyx: (d, ctx) => programDump(chOf(ctx), FIRST[0], stamped(d)),
  fromSyx: (msgs) => { for (const raw of msgs) { const x = parse(raw); if (x?.kind === 'program' && genuine(x.data)) return x.data; } return null; },
  toCommon,
  fromCommon,
};

// ------------------------------------------------------------------ system settings
const TABLE = 7, GATE = 263, PEDALS = [272, 282], PEDAL_TABLE = 292;
export function initSystem() {
  const d = new Uint8Array(SYSTEM); d.set([0, 1, 1, 1, 1, 1, 1]);
  for (let i = 0; i < 128; i++) d.set([0, (i % BANK) + 1], TABLE + 2 * i);
  d.set([97, 1, 1, 0, 7, 1, 0, 25, 0], GATE);
  for (const a of PEDALS) d.set([0, 0, 0, 0, 0, 3, 15, 15, 0, 0], a);
  for (let i = 0; i < 10; i++) d.set([0, i + 1], PEDAL_TABLE + 2 * i);
  return d;
}
const SLOT_OF = (n) => (n >= 4 * BANK ? null : [Math.floor(n / BANK), n % BANK]);
const ROM_NAMES = new Map(PRESET_NAMES.map((n, i) => [`${Math.floor(i / BANK)}:${i % BANK}`, n]));
const memNames = (ctx) => { const m = new Map(ROM_NAMES); ctx?.names?.program?.forEach?.((n, k) => { if (/^[23]:/.test(String(k)) && n) m.set(k, n); }); return m; };
const entryList = (none) => { const e = { object: 'program', values: range(0, 4 * BANK), label: (n) => (n === 4 * BANK ? none : placeText(n)), slot: SLOT_OF }; return { control: 'list', size: 2, options: programChoices(null, { ...e, names: ROM_NAMES }), dynamic: (_d, ctx) => ({ options: programChoices(ctx, { ...e, names: memNames(ctx) }) }) }; };
const entry = (a) => ({ offset: a, get: (d) => (d[a] > 3 ? 4 * BANK : numberOf(d[a], Math.max(1, Math.min(BANK, d[a + 1])) - 1)), set: (d, n) => { d.set(n >= 4 * BANK ? [4, 1] : place(n), a); } });
const BYPASSES = entryList('BYPASS'), SKIPS = entryList('Skip');
const sys = (offset, key, label, group, texts, help, more = {}) => ({ key, label, group, section: group.startsWith('Pedal') ? 'pedals' : 'set', offset, options: list(texts), control: texts.length === 2 && /^off$/i.test(texts[0]) ? 'switch' : 'list', help, ...more });
const OFFON = ['off', 'on'];
const wide = (a) => ({ offset: a, size: 4, get: (d) => (d[a] << 12) | (d[a + 1] << 8) | (d[a + 2] << 4) | d[a + 3], set: (d, v) => { d.set(nib16(v), a); } });
const PEDAL_USES = ['Next memory', 'Memory before', 'Next bank', 'Bank before', 'Next of the pedal table', 'Pedal table, back', 'BYPASS', 'Controller'], CURVES = ['exponential', 'linear', 'logarithmic 1', 'logarithmic 2'];
const system = {
  key: 'system', mainlib: false, page: 'System', icon: '⚙', label: 'System settings', size: SYSTEM, cols: 4, namesFrom: ['program'],
  init: initSystem,
  params: [
    sys(0, 'channel', 'MIDI channel', 'MIDI', range(1, 16).map(String), 'The unit\'s channel, for SysEx too. After a change set the same channel on the Connect page'),
    sys(1, 'omni', 'Omni', 'MIDI', OFFON, 'On: program changes and controls are taken on every channel. SysEx always needs the unit\'s own'),
    sys(2, 'out', 'MIDI OUT/THRU', 'MIDI', ['THRU', 'OUT'], 'What the socket sends. OUT is needed to read from the unit'),
    sys(3, 'rxProgram', 'Program changes', 'Receive', OFFON, 'On: a program change loads a memory, as the table on the next tabs says'),
    sys(4, 'rxControl', 'Control changes', 'Receive', OFFON, 'On: control changes work as controllers of the program'),
    sys(5, 'rxPressure', 'Channel pressure', 'Receive', OFFON, 'On: channel pressure works as a controller'),
    sys(6, 'rxBend', 'Pitch bend', 'Receive', OFFON, 'On: pitch bend works as a controller'),
    { key: 'gate', label: 'Threshold', group: 'Noise gate', section: 'set', offset: GATE, min: 0, max: 97, ...knob, format: (v) => (v > 96 ? 'off' : `${(-36 - v / 2).toFixed(1)} dB`), parse: (t) => (/^\s*(off|-?inf)/i.test(t) ? 97 : clampTo((-36 - amount(t)) * 2, 0, 96)), help: 'Below this level the input is closed. Fully up: off (-INF)' },
    sys(GATE + 1, 'gateAttack', 'Attack', 'Noise gate', ['Slow', 'Medium', 'Fast'], 'How quickly the gate opens'),
    sys(GATE + 2, 'gateRelease', 'Release', 'Noise gate', ['Slow', 'Medium', 'Fast'], 'How quickly the gate closes'),
    sys(GATE + 3, 'display', 'PLAY display', 'Display', ['Name', 'Value'], 'Name: the program\'s name and picture. Value: the parameters of the PLAY page'),
    sys(GATE + 4, 'contrast', 'Contrast', 'Display', range(1, 16).map(String), 'Contrast of the display'),
    sys(GATE + 5, 'bypass', 'BYPASS key', 'Sound', ['Mute', 'Bypass'], 'Mute: silence. Bypass: the direct sound only'),
    sys(GATE + 6, 'dry', 'Direct sound', 'Sound', ['as in the program', 'off'], 'Off: the effect sound only, for the send of a mixing desk'),
    { key: 'morph', label: 'Morphing time', group: 'Sound', section: 'set', offset: GATE + 7, min: 0, max: 100, ...knob, format: (v) => `${(v / 10).toFixed(1)} s`, parse: (t) => clampTo(parseFloat(String(t).replace(',', '.')) * 10, 0, 100), help: 'How long one program turns into the next (structure Morphing)' },
    sys(GATE + 8, 'morphCurve', 'Morphing curve', 'Sound', ['Crossfade', 'New one at once'], 'Crossfade: one falls while the other rises. New one at once: it is there from the start while the old one fades'),
    ...PEDALS.flatMap((a, i) => { const g = `Pedal ${i + 1}`, k = `pedal${i + 1}`; return [
      sys(a + 8, `${k}Type`, 'Used as', g, PEDAL_USES, 'What the pedal does. Controller: it moves what the program\'s controllers say'),
      sys(a + 9, `${k}Curve`, 'Curve', g, CURVES, 'How the pedal\'s way is turned into values'),
      { key: `${k}Min`, label: 'Lowest position', group: g, section: 'pedals', ...wide(a), min: 0, max: 512, ...knob, help: 'What the unit measures with the pedal up. Easier to set on the unit: SYSTEM, PEDAL' },
      { key: `${k}Max`, label: 'Highest position', group: g, section: 'pedals', ...wide(a + 4), min: 512, max: 1023, ...knob, help: 'What the unit measures with the pedal down. Easier to set on the unit: SYSTEM, PEDAL' }]; }),
    ...range(0, 9).map((i) => ({ key: `step${i + 1}`, label: `Step ${i + 1}`, group: 'Pedal table', section: 'pedals', ...entry(PEDAL_TABLE + 2 * i), ...SKIPS, help: 'What the pedal loads at this step. Skip: goes on to the next' })),
    ...range(0, 127).map((p) => ({ key: `p${p}`, label: `Program change ${p + 1}`, group: `Program changes ${p - (p % 16) + 1}-${p - (p % 16) + 16}`, section: `p${p >> 5}`, ...entry(TABLE + 2 * p), ...BYPASSES, help: `What program change ${p + 1} loads: a preset P, a user memory U or BYPASS` })),
  ],
  sections: [{ key: 'set', label: 'Settings' }, { key: 'pedals', label: 'Pedals' }, ...range(0, 3).map((i) => ({ key: `p${i}`, label: `Program changes ${32 * i + 1}-${32 * i + 32}` }))],
  warning: () => (unit.sysRead ? null : 'These settings have not been read from the unit: changes stay here until Get from device or Send.'),
  note: 'The unit sends its settings from its own page only: press Get from device, then on the unit SYSTEM, MIDI, Bulk-Tx: Type SYSTM, EXEC. After that a change is stored on the unit at once. EXCLV, Panel transmit and the digital input are set on the unit only.',
  actions: [{ label: 'Set the clock', title: 'Set the unit\'s clock to this computer\'s time', run: (api) => { api.send([clean(), clockMessage(chOf(api.ctx))]); api.toast?.('Clock sent'); } }],
  fetch: async (api) => {
    const { g } = api; if (g.demo) { unit.sysRead = true; return initSystem(); } // the demo unit has no panel
    api.toast?.('On the unit: SYSTEM, MIDI, Bulk-Tx: Type SYSTM, EXEC', 'info', 12000);
    g.setBusy?.(1, 'Waiting for the system settings of the DPS-V77');
    try { return await arriving(g); } finally { g.setBusy?.(0); }
  },
  fetchOnOpen: false,
  readNeedsButton: 'SYSTEM, MIDI, Bulk-Tx: Type SYSTM, EXEC',
  receive: (raw) => { const x = parse(raw); if (x?.kind !== 'system') return null; settingsAre(x.data); return x.data; },
  sendParam: (_p, _v, d, ctx) => { if (!unit.sysRead) return []; settingsAre(d); return [clean(), systemDump(chOf(ctx), d)]; },
  sendAll: {
    label: 'Send', title: 'Send the settings, pedals and the 128 program changes',
    question: () => (unit.sysRead ? 'Replace the system settings and program changes of the DPS-V77?' : 'The unit\'s settings have not been read. Replace them, with the pedals\' ranges, by the ones shown here? Cancel and use Get from device to keep them.'),
    build: (d, ctx) => { settingsAre(d); return [clean(), systemDump(chOf(ctx), d)]; },
  },
  toSyx: (d, ctx) => systemDump(chOf(ctx), d),
  fromSyx: (msgs) => { for (const raw of msgs) { const x = parse(raw); if (x?.kind === 'system') return x.data; } return null; },
};
/** The unit has these settings. */
function settingsAre(d) { unit.sysRead = true; unit.morph = d[GATE + 7]; }
/** The system settings, when somebody sends them at the unit. */
function arriving(g, timeout = 120000) {
  return new Promise((resolve, reject) => {
    let off = null; const end = () => { clearTimeout(t); off?.(); }, t = setTimeout(() => { end(); reject(new Error('No system settings arrived from the DPS-V77 within 2 minutes')); }, timeout);
    off = g.client.on('unsolicited', (_m, raw) => { const x = raw && parse(raw); if (x?.kind === 'system') { end(); settingsAre(x.data); resolve(x.data); } });
  });
}

// ------------------------------------------------------------------ translation
const clamp01 = (v) => Math.max(0, Math.min(1, v));
/** What the effect types are to other units, by the unit's own type number. */
const COMMON = {
  mod: { 55: 'wah', 59: 'chorus', 62: 'chorus', 63: 'chorus', 64: 'chorus', 65: 'ensemble', 66: 'flanger', 67: 'flanger', 68: 'flanger', 69: 'flanger', 70: 'phaser', 71: 'phaser', 72: 'auto pan', 73: 'auto pan', 74: 'auto pan', 80: 'ring modulator', 84: 'rotary', 87: 'vibrato' },
  delay: [38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48], pitch: [75, 76, 77, 78, 82, 83], reverb: [32, 33, 34, 35, 36], dynamics: { 49: 'limiter', 50: 'compressor', 51: 'limiter', 60: 'gate' }, distortion: [52, 57],
  two: { 88: ['delay', 'reverb'], 89: ['chorus', 'delay'], 90: ['chorus', 'reverb'], 91: ['pitch', 'delay'], 92: ['pitch', 'chorus'] },
};
delete COMMON.mod[59]; // Bottom Ambiencer: nothing other units have
const named = (d, b, re) => placesOf(d, b).filter(([, id]) => re.test(longOf(id)));
/** Text of the first parameter whose name fits; '' without one. */
function textAt(d, b, re) { const [k, id] = named(d, b, re)[0] ?? []; return k ? textsOf(id)[valueOf(d, b, k) - PARAMS[id][3]] ?? '' : ''; }
const numberAt = (d, b, re) => amount(textAt(d, b, re));
const ratioOf = (t) => (/INF/.test(t) ? Infinity : parseFloat(t.split(':')[1]));
/** Set the parameters whose names fit to the step nearest a number. */
function put(d, b, re, want, log = false, read = amount) {
  if (!Number.isFinite(want)) return false;
  const all = named(d, b, re), f = (x) => (log ? Math.log(Math.max(0.01, x)) : x);
  for (const [k, id] of all) { const [, , , lo, hi] = PARAMS[id], t = textsOf(id); setValue(d, b, k, nearestOf(lo, hi, (v) => { const x = read(t[v - lo]); return Number.isFinite(x) ? f(x) : 1e9; }, f(want))); }
  return all.length > 0;
}
const setOn = (d, b, on) => setValue(d, b, 1, on ? 0 : -1);
const share = (t) => (!t || /^EFF/i.test(t) ? 1 : /^DRY/i.test(t) ? 0 : Number.isFinite(amount(t)) ? amount(t) / 100 : 1);
/** The bands of an equalizer block that works, channel 1. */
function bandsIn(d, b) {
  if (!works(d, b)) return [];
  const t = typeOf(d, b), n = (re) => numberAt(d, b, re), name = BLOCKS[b].name;
  if (t === 16) return [['Low', 'lowshelf'], ['High', 'highshelf']].map(([x, kind]) => ({ name: `${name} ${x.toLowerCase()}`, kind, hz: n(new RegExp(`^${x} Freq.*ch1`)), gain: n(new RegExp(`^${x} Gain ch1`)) }));
  if (t === 18 || t === 53) return range(1, t === 18 ? 2 : 4).map((i) => ({ name: `${name} band ${i}`, kind: 'peak', hz: n(new RegExp(`^Band${i} Freq.*ch1`)), gain: n(new RegExp(`^Band${i} Gain ch1`)), q: n(new RegExp(`^Band${i} Q ch1`)) })).filter((x) => Number.isFinite(x.hz));
  return [];
}
/** The blocks whose sound comes out: of the structure Morphing only effect A. */
const heard = (d) => (typeOf(d, 5) === 4 ? [1, 2] : [1, 2, 3, 4]);
export const eqBandsOf = (d) => heard(d).flatMap((b) => (b & 1 || typeOf(d, b) === 53 ? bandsIn(d, b) : []));
const solid = (o) => Object.fromEntries(Object.entries(o).filter(([, x]) => x === Infinity || (typeof x === 'number' ? Number.isFinite(x) : x !== undefined)));
const reverbOf = (d, b) => { const seconds = numberAt(d, b, /^(Reverb|Gate) Time/) / 1000, ms = numberAt(d, b, /^Predelay Time/); return { seconds, time: clamp01(seconds / 10), preDelayMs: ms, preDelay: clamp01(ms / 500) }; };
/** The time of a tempo and a note value ("8 dot", "Trip4") in ms. */
function tempoMs(d, b) { const t = textAt(d, b, /^Note$/), m = /\d+/.exec(t), quarter = 60000 / numberAt(d, b, /^Tempo/); return m ? quarter * (4 / Number(m[0])) * (/dot/.test(t) ? 1.5 : /Trip/.test(t) ? 2 / 3 : 1) : NaN; }
function toCommon(d) {
  const effects = {}, bands = eqBandsOf(d), add = (k, v) => { effects[k] ??= solid(v); };
  if (bands.some((b) => b.gain)) effects.eq = { type: 'EQ', bands };
  for (const b of [2, 4]) {
    if (!heard(d).includes(b) || !works(d, b)) continue;
    const t = typeOf(d, b), type = typeName(t), level = share(textAt(d, b, /^Effect Balance/)), n = (re) => numberAt(d, b, re);
    const modulation = (kind, l) => { const hz = COMMON.mod[t] === 'auto pan' ? 1000 / tempoMs(d, b) : n(/^LFO Freq/), depth = n(/^(LFO )?Depth|^Vibrato Depth/) / 100; add('modulation', { type: cap(kind), hz, rate: clamp01(hz / 20), depth: clamp01(Math.abs(depth)), level: l }); };
    const delay = (l) => add('delay', { type: t >= 88 ? 'Stereo Delay' : type, ms: t === 41 ? tempoMs(d, b) : n(/^(Delay1? Time|Last Tap Time)/), feedback: Math.abs(n(/^Feed[Bb]ack1? Level/)) / 100, level: l });
    const pitch = (l) => add('pitch', { type: t >= 88 ? 'Pitch' : type, cents: t === 77 ? NaN : t === 82 ? NaN : n(/^Pitch( ch1|1 ch1|$)/), level: l });
    if (COMMON.two[t]) for (const [i, what] of COMMON.two[t].entries()) { const l = level * share(textAt(d, b, i ? /^(Delay|Reverb|Chorus) Effect Balance/ : new RegExp(`^${cap(what)} Effect Balance`))); if (what === 'reverb') add('reverb', { type: 'Reverb', ...reverbOf(d, b), level: l }); else if (what === 'delay') delay(l); else if (what === 'pitch') pitch(l); else modulation('chorus', l); }
    else if (COMMON.mod[t]) modulation(COMMON.mod[t], level);
    else if (COMMON.delay.includes(t)) delay(level);
    else if (COMMON.pitch.includes(t)) pitch(level);
    else if (COMMON.reverb.includes(t)) add('reverb', { type, ...reverbOf(d, b), level });
    else if (COMMON.dynamics[t]) { const kind = COMMON.dynamics[t]; add('dynamics', { type: kind, level: 1, stages: [solid({ type: kind, threshold: t === 50 ? NaN : n(/^Threshold/), ratio: ratioOf(textAt(d, b, /^Ratio/)), attack: n(/^Attack/), release: n(/^Release/) })] }); }
    else if (COMMON.distortion.includes(t)) add('distortion', { type, drive: t === 52 ? clamp01(n(/^Gain ch1/) / 100) : NaN, level: 1 });
  }
  const data = Array.from(d.slice(0, SIZE));
  return { model: 1, kind: 'effect', name: nameOf(d), effects, extra: { family: FAMILY, model: 'DPS-V77', type: kindText(d), data, match: hashBytes(data) } };
}
/** Values inside the ranges of the unit's pages; no program at all becomes a new one. */
export function fit(d) {
  const o = Uint8Array.from(d.subarray(0, SIZE));
  if (o.length < SIZE || !genuine(o)) return started([16, 62, 16, 32, 0]);
  o[0] |= 0x80; o[1] = Math.min(ICON_NAMES.length - 1, o[1]);
  for (let b = 1; b <= 5; b++) for (const [k, id] of placesOf(o, b)) { const [, , , lo, hi] = PARAMS[id], v = valueOf(o, b, k); if (!onOff(id) && !button(id)) setValue(o, b, k, Math.max(lo, Math.min(hi, v))); }
  for (let i = 0; i < 6; i++) {
    const r = recordOf(o, i), a = ACTIVE + 2 * i;
    if (r[0] > 95) r[0] = 0;
    if (r[1] >> 5 && !targetsOf(o, r[1] >> 5).some(([k]) => k === (r[1] & 31))) r.set(OFF);
    if (o[a] >> 5 && !targetsOf(o, o[a] >> 5, true).some(([k]) => k === (o[a] & 31))) { o[a] = 1; o[a + 1] = 0; }
  }
  for (let i = NAME; i < NAME + CHARS; i++) if (o[i] < 0x20 || o[i] > 0x7e) o[i] = 0x20;
  return o;
}
/** Everything off, one after the other, full levels: the start of a translated program. */
function blank() {
  const d = started([16, 62, 16, 32, 0]); d[0] = 0x80;
  for (const b of [1, 2, 3, 4]) { setOn(d, b, false); if (b & 1) put(d, b, /Gain|Total/, 0); }
  for (const [k] of placesOf(d, 5)) setValue(d, 5, k, PARAMS[kindOf(d, 5).ids[k]][4]);
  for (const [k, id] of placesOf(d, 5)) if (/^Dry/.test(longOf(id))) setValue(d, 5, k, 0);
  for (let i = 0; i < 6; i++) d.set(OFF, CONTROL + 8 * i);
  return d;
}
function fromCommon(c) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) {
    r.mapped.push('Program (exact)');
    const d = Uint8Array.from(x.data, (y) => y & 0xff);
    return { data: genuine(d) ? d : fit(d), report: tidyReport(r) };
  }
  const fx = c?.effects || {}, on = (e) => (e && (e.level ?? 1) > 0 ? e : null), d = blank(), done = new Set(), taken = { 2: false, 4: false };
  if (c?.name) setName(d, String(c.name));
  const use = (b, type) => { setType(d, b, type); setOn(d, b, true); taken[b] = true; }, room = (...order) => order.find((b) => !taken[b]) ?? 0;
  const level = (b, e, half, re = /^Effect Balance/) => { if (Number.isFinite(e.level) && put(d, b, re, Math.max(1, Math.min(99, 100 * clamp01(e.level) * (half ? 0.5 : 1))), false, (t) => 100 * share(t))) r.approximated.push('Level as a balance of direct and effect sound'); };
  const mod = on(fx.modulation) ?? (on(fx.chorus) ? { type: 'chorus', ...fx.chorus } : null), pitch = on(fx.pitch), delay = on(fx.delay), reverb = on(fx.reverb), dist = on(fx.distortion);
  const dyn = on(fx.dynamics) && (Array.isArray(fx.dynamics.stages) ? fx.dynamics.stages : [fx.dynamics]).find((s) => /comp|limit|gate|ess/i.test(s?.type ?? ''));
  const put_ = (k, what, b) => { done.add(k); r.mapped.push(`${what} as ${typeName(typeOf(d, b))}`); };
  // both effects have every type: what comes first in a chain goes to A, reverb and delay to B
  if (dist) { use(2, 52); if (Number.isFinite(dist.drive)) put(d, 2, /^Gain ch/, 100 * clamp01(dist.drive)); put_('distortion', 'Distortion', 2); }
  const echo = (b, re) => { const ms = delay.ms ?? (Number.isFinite(delay.time) && delay.time <= 1 ? delay.time * 1000 : NaN); if (put(d, b, /^Delay Time/, ms)) r.approximated.push('Delay time'); put(d, b, /^Feedback Level/, 100 * clamp01(delay.feedback ?? 0)); level(b, delay, true, re); put_('delay', 'Delay', b); };
  if (reverb) {
    const t = String(reverb.type ?? ''), sec = reverb.seconds ?? (Number.isFinite(reverb.time) && reverb.time <= 1 ? 10 * reverb.time : NaN);
    const both = delay && (dist || mod || pitch || dyn); // three effects: delay and reverb in one
    use(4, both ? 88 : /plate/i.test(t) ? 34 : /gate/i.test(t) ? 35 : /room|ambien|chamber/i.test(t) ? 33 : 32);
    if (put(d, 4, /^(Reverb|Gate) Time/, sec * 1000, true)) r.approximated.push('Reverb time'); if (Number.isFinite(reverb.preDelayMs)) put(d, 4, /^Predelay Time/, reverb.preDelayMs); level(4, reverb, true, both ? /^Reverb Effect Balance/ : undefined); put_('reverb', 'Reverb', 4);
    if (both) { put(d, 4, /^Effect Balance/, 100, false, (y) => 100 * share(y)); echo(4, /^Delay Effect Balance/); }
  }
  if (mod && room(2, 4)) {
    const b = room(2, 4), t = String(mod.type ?? ''), type = [[66, /flang/i], [70, /phas/i], [84, /rotar|lesl/i], [87, /trem|vibr/i], [72, /pan/i], [80, /ring/i], [55, /wah|filter/i], [65, /ensem/i]].find(([, re]) => re.test(t))?.[0] ?? 62, f = mod.hz ?? (Number.isFinite(mod.rate) ? clamp01(mod.rate) * 20 : NaN);
    use(b, type); if (put(d, b, /^LFO Freq/, f, true)) r.approximated.push('Speed');
    if (Number.isFinite(mod.depth)) { if (type === 87) { put(d, b, /^(Vibrato|Tremolo) Depth/, 0); put(d, b, /trem/i.test(t) ? /^Tremolo Depth/ : /^Vibrato Depth/, 100 * clamp01(mod.depth)); r.approximated.push('Depth'); } else if (put(d, b, /^(LFO )?Depth/, 100 * clamp01(mod.depth))) r.approximated.push('Depth'); }
    if ([62, 65, 66, 70].includes(type)) level(b, mod);
    put_('modulation', 'Modulation', b); done.add('chorus');
  } else if (pitch && room(2, 4)) { const b = room(2, 4), cents = Number.isFinite(pitch.cents) ? pitch.cents : Number.isFinite(pitch.semitones) ? 100 * pitch.semitones : 0; use(b, 76); put(d, b, /^Pitch\d ch/, clampTo(cents, -2400, 2400)); level(b, pitch); put_('pitch', 'Pitch', b); }
  if (delay && !done.has('delay') && room(4, 2)) { const b = room(4, 2); use(b, 38); echo(b); }
  if (dyn && room(2, 4)) {
    const b = room(2, 4), gate = /gate/i.test(dyn.type); use(b, gate ? 60 : 49);
    if (put(d, b, /^Threshold/, dyn.threshold)) r.approximated.push('Threshold');
    const ratio = Number.isFinite(dyn.ratio) ? dyn.ratio : dyn.ratio === Infinity || /limit/i.test(dyn.type) ? 1000 : NaN;
    if (!gate && put(d, b, /^Ratio/, ratio, true, (t) => { const v = ratioOf(t); return v === Infinity ? 1000 : v; })) r.approximated.push('Ratio');
    if (put(d, b, /^Attack/, dyn.attack)) r.approximated.push('Attack'); if (put(d, b, /^Release/, dyn.release)) r.approximated.push('Release');
    put_('dynamics', 'Dynamics', b);
  }
  const bands = (Array.isArray(fx.eq?.bands) ? fx.eq.bands : []).filter((b) => Number.isFinite(b?.hz) && b.hz > 0 && Number.isFinite(b.gain) && b.gain);
  if (bands.length) {
    const low = bands.find((b) => /low/.test(b.kind ?? '')), high = bands.find((b) => /high/.test(b.kind ?? '')), rest = bands.filter((b) => b !== low && b !== high), as = [];
    if (low || high) { setOn(d, 1, true); as.push('EQ A'); for (const [y, n] of [[low, 'Low'], [high, 'High']]) if (y) { put(d, 1, new RegExp(`^${n} Freq`), y.hz, true); put(d, 1, new RegExp(`^${n} Gain`), y.gain); } }
    // the others go to a free effect (4 bands), else to the parametric equalizers
    const big = rest.length > 2 ? room(2, 4) : 0, b = big || (low || high ? 3 : 1), fit_ = Math.min(rest.length, big ? 4 : 2);
    if (rest.length) { use(b, big ? 53 : 18); put(d, b, /^EQ Total/, 0); put(d, b, /^Band\d Gain/, 0); as.push(big ? 'Multiple PEQ' : BLOCKS[b].name); rest.slice(0, fit_).forEach((y, i) => { put(d, b, new RegExp(`^Band${i + 1} Freq`), y.hz, true); put(d, b, new RegExp(`^Band${i + 1} Gain`), y.gain); put(d, b, new RegExp(`^Band${i + 1} Q`), Number.isFinite(y.q) ? y.q : 1, true); }); }
    done.add('eq'); r.approximated.push(`EQ as ${as.join(' and ')}`); const left = rest.length - fit_; if (left > 0) r.dropped.push(`${left} EQ band${left > 1 ? 's' : ''}`);
  }
  for (const k of Object.keys(fx)) if (!done.has(k) && fx[k]) r.dropped.push(`Effect ${k}`);
  if (!done.size) r.dropped.push('Nothing the unit has: both effects are off');
  return { data: fit(d), report: tidyReport(r) };
}

// ------------------------------------------------------------------ demo mode: the unit as its OS acts
export function simulate() {
  const st = { users: range(1, USERS).map(() => new Uint8Array(SIZE)), edit: preset(0), system: initSystem(), clock: [26, 1, 1, 0, 0] };
  FACTORY.forEach(([n], i) => { st.users[n] = factory(i); });
  const held = (n) => (n < ROM ? preset(n) : st.users[n - ROM]);
  return {
    state: st,
    handle(raw) {
      const x = parse(raw); if (!x || x.ch !== (st.system[0] & 15)) return [];
      const { edit: d } = st, inside = x.block >= 1 && x.block <= 5 && x.place < BLOCKS[x.block].n, answer = (c, ...data) => [message(x.ch, c, ...data)];
      switch (x.kind) {
        case 'request':
          if (x.what === 'program') return [programDump(x.ch, x.n, held(x.n))];
          if (x.what === 'value') return inside ? [valueMessage(x.ch, x.block, x.place, valueOf(d, x.block, x.place))] : [];
          return x.what === 'clock' ? answer(CMD.clock, ...st.clock) : x.what === 'out' ? answer(CMD.out, st.system[2]) : answer(CMD.bypass, 0);
        case 'value':
          if (!inside) return [];
          if (!x.place) { if (alive(x.block, x.value)) setType(d, x.block, x.value); return []; }
          { const id = kindOf(d, x.block).ids[x.place]; if (id) setValue(d, x.block, x.place, Math.max(PARAMS[id][3], Math.min(PARAMS[id][4], x.value))); }
          return [];
        case 'load': if (used(held(x.n))) st.edit = Uint8Array.from(held(x.n)); return [];
        case 'program': if (isUser(x.n)) st.users[x.n - ROM] = x.data; return [];
        case 'system': st.system = x.data; return [];
        case 'swap': { if (!isUser(x.n) || !isUser(x.to)) return answer(CMD.result, 1); const [a, b] = [x.n - ROM, x.to - ROM]; [st.users[a], st.users[b]] = [st.users[b], st.users[a]]; return answer(CMD.result, 0); }
        case 'protect': { if (!isUser(x.n)) return answer(CMD.result, 1); const a = st.users[x.n - ROM] = Uint8Array.from(st.users[x.n - ROM]); if (used(a)) a[0] = (a[0] & 0xbf) | (x.on << 6); return answer(CMD.result, 0); }
        case 'clock': st.clock = x.data; return [];
        default: return [];
      }
    },
  };
}
function describe(raw) {
  const x = parse(raw); if (!x) return null;
  const spot = () => { const b = BLOCKS[x.block]; return b ? `${b.name}, ${x.place ? `parameter ${x.place}` : 'type'}` : `block ${x.block}`; };
  switch (x.kind) {
    case 'request': return `DPS-V77 request ${x.what === 'program' ? `program ${placeText(x.n)}` : x.what === 'value' ? spot() : x.what}`;
    case 'value': return `DPS-V77 ${spot()} = ${x.place ? x.value : TYPES.has(x.value) ? typeName(x.value) : x.value}`;
    case 'program': return `DPS-V77 program ${placeText(x.n)}: ${used(x.data) ? `${nameOf(x.data)}${genuine(x.data) ? ` (${kindText(x.data)})` : ''}` : 'empty'}`;
    case 'load': return `DPS-V77 load program ${placeText(x.n)}`;
    case 'system': return 'DPS-V77 system settings';
    case 'clock': return 'DPS-V77 clock';
    case 'swap': return `DPS-V77 swap ${placeText(x.n)} and ${placeText(x.to)}`;
    case 'protect': return `DPS-V77 protection of ${placeText(x.n)} ${x.on ? 'on' : 'off'}`;
    case 'bypass': return `DPS-V77 bypass ${x.on ? 'on' : 'off'}`;
    case 'out': return `DPS-V77 MIDI OUT/THRU: ${x.on ? 'OUT' : 'THRU'}`;
    case 'key': return `DPS-V77 ${x.code ? `key ${x.code}` : `dial ${x.turn > 0 ? '+' : ''}${x.turn}`}`;
    default: return `DPS-V77 answer: ${x.ok ? 'done' : 'refused'}`;
  }
}
function libraryItems(msgs) {
  const items = [];
  for (const raw of msgs) {
    const x = parse(raw), add = (label, name, object, data) => items.push({ key: String(items.length), label, name, object, data, msgs: [Uint8Array.from(raw)] });
    if (x?.kind === 'program' && used(x.data) && genuine(x.data)) add(`Program ${placeText(x.n)}`, nameOf(x.data), 'program', x.data);
    else if (x?.kind === 'system') add('System settings', '', 'system', x.data);
  }
  return items;
}
const WIRE = 0.32;
const step = (n) => { const bank = BANKS[Math.floor(n / BANK)]; return { label: `User program ${placeText(n)}`, group: 'user programs', entry: `User programs ${bank}-01 to ${bank}-99`, bytes: (ctx) => [clean(), programRequest(chOf(ctx), n)], expect: 1, timeout: 1500, seconds: 0.18, accept: (raw) => { const x = parse(raw); return x?.kind === 'program' && x.n === n; } }; };

export default withFirmware({
  deviceId: false, // its messages carry the MIDI channel only
  identity: false, // it does not answer an identity request
  coverage: 'Edits what the DPS-V77 plays, live: both effects (61 types), both equalizers, structures and levels. Reads and writes the 198 user programs. Also the System page. Name, picture, protection, controllers and the PLAY page go with Store. Set on the unit only: EXCLV, Panel transmit, the digital input. Checked with its own OS in an emulator, not on hardware.',
  unitSetup: [
    { name: 'MIDI Receive Switch, EXCLV', value: 'on', where: 'SYSTEM, MIDI, Rx-Sw', need: 'everything this editor reads and sends.', required: true },
    { name: 'MIDI channel', value: 'the channel here', where: 'SYSTEM, MIDI, Basic', need: 'everything this editor reads and sends, also with omni on.', required: true },
  ],
  speedTest: { only: true, read: { probe: { label: 'request for user program U1-01', bytes: (ctx) => programRequest(chOf(ctx), FIRST[0]), match: (raw) => { const x = parse(raw); return x?.kind === 'program' && x.n === FIRST[0]; } } } },
  minGap: 1,
  gapAfter: (b) => { const x = parse(b); return x?.kind === 'request' && WAITS[x.what] ? WAITS[x.what] : b.length * WIRE + (!x || x.kind === 'request' ? 1 : x.kind === 'value' ? 17 : x.kind === 'program' ? 60 : 40); },
  requests: [
    { label: 'User program U1-01', bytes: (ctx) => programRequest(chOf(ctx), FIRST[0]), timeout: 1500 },
    { label: 'Structure', bytes: (ctx) => askValue(chOf(ctx), 5, 0), timeout: 3000 },
    { label: 'Clock', bytes: (ctx) => message(chOf(ctx), CMD.askClock), timeout: 1000 },
  ],
  fullDump: range(FIRST[0], 4 * BANK - 1).map(step),
  isOwn: (raw) => !!parse(raw),
  recognise: (raw) => ['program', 'system'].includes(parse(raw)?.kind),
  describe,
  libraryItems,
  simulate,
  objects: [program, system],
  midiNotes: [
    'SysEx F0 4C 0n 15 01 command ... F7, n the unit\'s MIDI channel (omni does not count), taken only with EXCLV on under MIDI Receive Switch (SYSTEM, MIDI, Rx-Sw). No checksum. Bytes of a program are sent as two halves, the upper one first; values as four.',
    '00 block place value sets one value of what plays (blocks: 1 EQ A, 2 effect A, 3 EQ B, 4 effect B, 5 mixer; place 0 is the type, which loads its starting values and takes 1.7 seconds). 01 block place asks for one: 00 answers.',
    '40 bank number loads a memory, 70 bank number data writes one, 71 bank number asks for one. Banks 0-3 are P1, P2, U1, U2, numbers 1-99. 72 system settings: the unit sends them from its own page only (SYSTEM, MIDI, Bulk-Tx: Type SYSTM, EXEC).',
    '10 key or dial (the unit sends these with Panel on under Tx-Sw, never the values that were changed), 12 bypass (13 asks), 74 clock (75 asks): year, month, day, hour, minute, 76 OUT/THRU (77 asks). 64 bank number bank number swaps two user memories, 68 bank number 1 or 0 protects one or not (both not in the manual): 52 answers, 0 done, 1 refused.',
    'There is no message for the name, picture, controllers and PLAY page of what plays: they come and go with a stored program.',
    'Control changes, bend, pressure, notes and the MIDI clock move what the program\'s controllers say. Program changes load what the table on the System page says.',
    'After a note off (8n), a key pressure (An) or a message that was cut off, the OS loses the next SysEx message: it does not count its bytes from 0. The editor sends a tune request (F6), which the unit does not use, before its messages: that sets the count to 0.',
  ],
}, firmware, ['program']);

export const _test = { SWAP, PROTECT, FACTORY, unit, fresh, program, system, params, valueMessage, playMessages, setType, genuine, typeOf, kindOf, placesOf, stamped, started, sameSound, took, readTypes, askValue, open, shape, blank, longOf, dateOf, clean, loaded, typed, FIRST, STRUCTURES, ICON_NAMES, SOURCES, typeName };
