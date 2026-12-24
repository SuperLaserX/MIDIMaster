// Akai S3000XL family (1995 on): S3000XL, S3200XL, CD3000XL and S2000 with OS 1.06 to 2.00. The S3000's protocol and records
// (akai-s3000-common.js) with effects of their own kind and a multi of 16 parts. Read from their own code and checked by running it
// (tools/akai/s3000xl_machine.mjs, check_s1000.mjs); docs/devices/akai-s3000xl.md.
//
//   F0 47 cc op 48 [item: 7 + 7 bits] ss [offset: 7 + 7] [count: 7 + 7] {each byte: low, high nibble} F7     op odd asks, op + 1 answers and sets
//     2D / 2E  ss 0 inputs, output, mutes (64 bytes)    1 four tables of 128: what each program number has on FX1, FX2, RV3, RV4
//              ss 2 effect `item` (96 bytes, its reverb's 32 after it)    any of these has the unit load its effects anew
//     41 / 42  ss 0 the multi's own bytes (name at 3)   1 part `item` (192 bytes, laid out as a program's own)     OS 1.50 and later:
//              42 stops an OS 1.06 for good, so nothing of the multi is sent before the version is known
//     20 a key: it looks at its keys now and then only, so one let go early is missed: held 0.35 s, on an S2000 0.45 s
//   A part names its program. The unit looks the name up when it goes from SINGLE to MULTI, only then.
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp } from './translate-helpers.js';
import { ask, sleep } from './akai-sampler-common.js';
import { family, SETUP, CHARS, S8, s16, w16, put16, nameAt, putName, plus, OFFON, keys, channels, panText, tuneOf, tuneWord, ask1, isUnit } from './akai-s1000-common.js';
import { UNITS, config, askPart, partMsg, partOf, answers as partAnswers } from './akai-s3000-common.js';
import { keyMsg, dialMsg, demoScreen, screenPageOf, isScreen, drawInto, CELLS } from './akai-s1100-screen.js';
import { EFFECT_NAMES, REVERB_NAMES } from './akai-s3000xl-effects.js';

const COUNT = 50, FX = 96, RV = 32, PAIR = FX + RV, NUMBERS = 128, HEAD = 64, REC = 192, PARTS = 16, MULTI = 512, ALL = MULTI + PARTS * REC;
/** ms a key is held for the unit to see it. */
const hold = () => 500;
/** Plain records of our own, for the lists before a read, Init and the demo; the unit's own are read from it. */
const FX_PLAIN = { 13: 1, 18: 99, 22: 20, 24: 26, 26: 50, 27: 40, 29: 50, 30: 50, 32: 10, 34: 10, 40: 2, 41: 10, 42: 30, 44: 10, 45: 60, 47: 20, 48: 30, 49: 1, 52: 10, 55: 10, 56: 50, 58: 8, 76: 20, 77: 66, 82: 20, 83: 66, 86: 20, 87: 66, 88: 99, 90: 99, 92: 30 }, RV_PLAIN = { 18: 10, 20: 50, 22: 66, 23: 40, 24: 80, 25: 50, 26: 50 };
const plainOf = (o, size) => (name, more = {}) => { const d = new Uint8Array(size); for (const [i, v] of Object.entries({ ...o, ...more })) d[i] = v; return putName(d, name, 0); };
const plainEffect = (name, reverb = 0) => { const d = plainOf(FX_PLAIN, FX)(name, { 95: reverb }); put16(d, 14, 1000); for (const [i, v] of [[72, 300], [80, 200], [84, 300]]) put16(d, i, v); return d; }, plainReverb = (name) => plainOf(RV_PLAIN, RV)(name);
const plain = () => { const o = new Uint8Array(PAIR * COUNT); for (let i = 0; i < COUNT; i++) { o.set(plainEffect(EFFECT_NAMES[i], i), PAIR * i); o.set(plainReverb(REVERB_NAMES[i]), PAIR * i + FX); } return o; };
export const effectAt = (n) => plain().slice(PAIR * n, PAIR * n + FX), reverbAt = (n) => plain().slice(PAIR * n + FX, PAIR * (n + 1));
const startTable = () => Uint8Array.from({ length: 4 * NUMBERS }, (_, i) => i >> 7);
const startHead = () => { const d = new Uint8Array(HEAD); d[0] = 2; putName(d, 'EFFECTS FILE'); d[17] = 255; return d; };
const list = (l) => l.map((t, i) => [i, t]), level = { min: 0, max: 99 };

// ------------------------------------------------------------------ an effect: 96 bytes
const HZ = [10, 11, 13, 14, 16, 18, 20, 22, 25, 28, 32, 36, 40, 45, 50, 56, 63, 70, 80, 90, 100, 110, 130, 140, 160, 180, 200, 220, 250, 280, 320, 360, 400, 450, 500, 560, 630, 700, 800, 900, 1000, 1100, 1300, 1400, 1600, 1800, 2000, 2200, 2500, 2800, 3200, 3600, 4000, 4500, 5000, 5600, 6300, 7000, 8000, 9000, 10000, 11000, 13000, 14000, 16000, 18000, 20000];
const hz = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => { const v = HZ[from + i]; return [from + i, v < 1000 ? `${v} Hz` : `${v / 1000} kHz`]; });
const FUNCTIONS = list(['Phaser, flanger, chorus', 'Rotary speakers', 'Frequency mod., autopan', 'Pitch shift', 'Pitch shift with feedback', 'Bypass']), ECHOES = list(['Mono, left', 'Mono, left + right', 'Cross-over, left + right', 'Stereo', 'Bypass']);
const RANGES = { 16: 99, 17: 99, 18: 99, 26: 99, 29: 99, 33: 99, 35: 99, 36: 99, 42: 99, 48: 99, 49: 127, 50: 15, 53: 99, 54: 99, 56: 99, 62: 99, 68: 99, 76: 99, 82: 99, 86: 99, 88: 99, 90: 99, 92: 99, 95: 49, 32: 99, 34: 99, 38: 5, 40: 3, 57: 3, 70: 4 };
const SIGNED = [37, 43, 78, 89, 91, 93], TIMES = [[60, 275], [66, 275], [72, 670], [80, 335], [84, 335]], TUNES = [58, 64], LEVELS = [23, 25, 28, 31], PITCHES = [[22, 4, 35], [24, 12, 56], [27, 12, 56], [30, 34, 64], [77, 20, 66], [83, 20, 66], [87, 20, 66]];
/** Values its display can live with: larger times stop it with an error. */
export function fixEffect(d) {
  const o = Uint8Array.from(d); for (const [i, m] of Object.entries(RANGES)) o[i] = Math.min(o[i], m); for (const i of SIGNED) o[i] = clamp(S8(o[i]), -50, 50) & 255; for (const [i, m] of TIMES) put16(o, i, Math.min(w16(o, i), m));
  for (const i of TUNES) put16(o, i, clamp(s16(o, i), -12800, 12800)); put16(o, 14, clamp(w16(o, 14), 1, 5000)); for (const i of LEVELS) o[i] = clamp(S8(o[i]), -37, 12) & 255; for (const [i, a, b] of PITCHES) o[i] = clamp(o[i], a, b); return o;
}
const on = (d, at) => (S8(d[at]) > 0 ? 1 : 0), tenths = (unit) => (v) => `${(v / 10).toFixed(1)} ${unit}`;
function effectParams(reverbs) {
  const P = (when, group, key, label, at, o) => ({ group, key, label, offset: at, size: 1, sendKey: 'all', get: (d) => (o.min < 0 ? S8(d[at]) : d[at]), set: (d, v) => { d[at] = v & 255; }, ...o, dynamic: (d) => ({ hidden: !!when && !when(d), ...(o.of ? { options: o.of() } : {}) }) });
  const fn = (...l) => (d) => l.includes(Math.min(d[38], 5)), echo = (...l) => (d) => l.includes(Math.min(d[70], 4)), flag = (g, k, t, at, help) => P(null, g, k, t, at, { options: OFFON, help, get: (d) => on(d, at) });
  const amount = (w, g, k, t, at, help) => P(w, g, k, t, at, { ...level, help }), both = (w, g, k, t, at, o) => P(w, g, k, t, at, { min: -50, max: 50, format: plus, ...o }), pan = (g, k, t, at) => both(null, g, k, t, at, { format: panText });
  const speed = (w, g, k, t, at, unit = 'Hz') => P(w, g, k, t, at, { ...level, format: tenths(unit) }), pick = (w, g, k, t, at, options, last = options.at(-1)[0]) => P(w, g, k, t, at, { options, control: 'list', get: (d) => clamp(d[at], options[0][0], last) });
  const ms = (w, g, k, t, at) => P(w, g, k, t, at, { min: 0, max: TIMES.find((x) => x[0] === at)[1], control: 'number', bytes: 2, format: (v) => `${v} ms`, get: (d) => w16(d, at), set: (d, v) => put16(d, at, v) });
  const tune = (g, k, at) => [0, 1].map((n) => P(fn(3, 4), g, k + ['Trans', 'Fine'][n], ['Pitch', 'Fine'][n], at, { min: -50, max: 50 - n, bytes: 2, format: (v) => `${plus(v)} ${n ? 'ct' : 'st'}`, get: (d) => tuneOf(s16(d, at))[n], set: (d, v) => { const t = tuneOf(s16(d, at)); t[n] = v; put16(d, at, tuneWord(...t)); } }));
  const db = (g, k, t, at) => P(null, g, k, t, at, { min: -37, max: 12, format: (v) => (v < -36 ? 'Off' : `${plus(v)} dB`) }), M = 'Modulation', Q = 'Equaliser', E = 'Echo', D = 'Ring modulator and distortion', O = 'Path and output';
  return [
    flag(D, 'distOff', 'Bypass', 12), P(null, D, 'ringFreq', 'Ring frequency', 14, { min: 1, max: 5000, control: 'number', bytes: 2, format: (v) => `${v} Hz`, get: (d) => w16(d, 14), set: (d, v) => put16(d, 14, v) }), P(null, D, 'ringDepth', 'Ring depth', 16, { ...level, format: (v) => `${v}%` }), amount(null, D, 'distDepth', 'Distortion', 17), amount(null, D, 'distOut', 'Distortion output', 18),
    flag(Q, 'eqOff', 'Bypass', 20), pick(null, Q, 'lowFreq', 'Low frequency', 22, hz(4, 34)), db(Q, 'lowGain', 'Low level', 23), speed(null, Q, 'lowRate', 'Low sweep speed', 32), amount(null, Q, 'lowDepth', 'Low sweep depth', 33),
    ...[1, 2].flatMap((n, i) => [pick(null, Q, `mid${n}Freq`, `Mid ${n} frequency`, 24 + 3 * i, hz(12, 56)), db(Q, `mid${n}Gain`, `Mid ${n} level`, 25 + 3 * i), amount(null, Q, `mid${n}Width`, `Mid ${n} width`, 26 + 3 * i)]),
    pick(null, Q, 'highFreq', 'High frequency', 30, hz(34, 64)), db(Q, 'highGain', 'High level', 31), speed(null, Q, 'highRate', 'High sweep speed', 34), amount(null, Q, 'highDepth', 'High sweep depth', 35),
    P(null, M, 'fn', 'Function', 38, { options: FUNCTIONS, get: (d) => Math.min(d[38], 5), generator: false }), pick(fn(0), M, 'mode', 'Mode', 40, list(['Phaser', 'Flanger', 'Chorus'])), speed(fn(0), M, 'speed', 'Speed', 41), amount(fn(0), M, 'depth', 'Depth', 42), both(fn(0), M, 'feedback', 'Feedback', 43),
    speed(fn(1), M, 'slow', 'Speed 1', 44), speed(fn(1), M, 'fast', 'Speed 2', 45), pick(fn(1), M, 'start', 'Starts at', 46, list(['Speed 1', 'Speed 2'])), P(fn(1), M, 'accel', 'Acceleration', 47, { min: 0, max: 255, format: tenths('s') }), amount(fn(1), M, 'rotDepth', 'Depth', 48),
    P(fn(1), M, 'ctrl', 'Speed controller', 49, { options: Array.from({ length: 128 }, (_, i) => [i, `CC ${i}`]), control: 'list', help: 'The MIDI controller that changes between the speeds' }), pick(fn(1), M, 'ctrlCh', 'Its channel', 50, channels), pick(fn(1), M, 'ctrlMode', 'It works as', 51, list(['Level', 'Toggle'])),
    speed(fn(2), M, 'fmRate', 'Speed', 52), amount(fn(2), M, 'fmDepth', 'Depth', 53), amount(fn(2), M, 'fmBack', 'Feedback', 54), speed(fn(2), M, 'panRate', 'Autopan speed', 55), amount(fn(2), M, 'panDepth', 'Autopan depth', 56), pick(fn(2), M, 'panMode', 'Autopan mode', 57, list(['Pan', 'Left to right', 'Right to left', 'Tremolo'])),
    ...[['Pitch shift, left', 'left', 58], ['Pitch shift, right', 'right', 64]].flatMap(([g, k, at]) => [...tune(g, k, at), ms(fn(4), g, `${k}Delay`, 'Delay', at + 2), amount(fn(4), g, `${k}Back`, 'Feedback', at + 4)]),
    P(null, E, 'echoMode', 'Mode', 70, { options: ECHOES, control: 'list', get: (d) => Math.min(d[70], 4), generator: false }), pick(echo(0, 1, 2, 3), E, 'echoOut', 'Output', 71, list(['Before the delay', 'After the delay'])),
    ms(echo(0, 1, 2), E, 'time', 'Delay', 72), amount(echo(0, 1, 2), E, 'back', 'Feedback', 76), pick(echo(0, 1, 2), E, 'damp', 'High damping', 77, hz(20, 66)), both(echo(0, 1, 2), E, 'offset', 'Left/right offset', 78, { format: (v) => `${plus(v)}%` }),
    ...[['Left', 'echoL', 80], ['Right', 'echoR', 84]].flatMap(([t, k, at]) => [ms(echo(3), E, `${k}Time`, `${t} delay`, at), amount(echo(3), E, `${k}Back`, `${t} feedback`, at + 2), pick(echo(3), E, `${k}Damp`, `${t} high damping`, at + 3, hz(20, 66))]),
    P(null, O, 'direct', 'Direct signal', 13, { options: OFFON, get: (d) => on(d, 13) }), amount(null, O, 'distLevel', 'Distortion/EQ level', 36), pan(O, 'distPan', 'Distortion/EQ pan', 37), amount(null, O, 'modLevel', 'Modulation/echo level', 88), pan(O, 'modPan', 'Modulation/echo pan', 89), amount(null, O, 'modWidth', 'Modulation/echo width', 90),
    P(null, O, 'reverb', 'Reverb', 95, { options: [[0, '1']], control: 'list', of: reverbs, get: (d) => Math.min(d[95], COUNT - 1), generator: false }), amount(null, O, 'rvLevel', 'Reverb level', 92), pan(O, 'rvPan', 'Reverb pan', 93),
    both(null, O, 'path', 'Path', 91, { format: (v) => (v ? `${plus(v)} ${v > 0 ? 'mod/echo > reverb' : 'reverb > mod/echo'}` : 'Side by side'), help: 'Above 0: modulation and echo feed the reverb; below 0: the reverb feeds them' }),
  ];
}
const ROOMS = ['Large hall', 'Small hall', 'Large room', 'Small room', 'Gated 1', 'Gated 2', 'Reverse'];
export function fixReverb(d) { const o = Uint8Array.from(d); o[16] = Math.min(o[16], 6); put16(o, 18, Math.min(w16(o, 18), 90)); o[20] = Math.min(o[20], 99); o[21] = Math.min(o[21], 40); o[22] = clamp(o[22], 40, 66); o[23] = Math.min(o[23], 99); o[24] = Math.min(o[24], 99); return o; }
function reverbParams() {
  const P = (key, label, at, o, real) => ({ group: 'Reverb', key, label, offset: at, size: 1, sendKey: 'all', get: (d) => (o.options ? clamp(d[at], o.options[0][0], o.options.at(-1)[0]) : d[at]), set: (d, v) => { d[at] = v & 255; }, ...o, dynamic: (d) => ({ hidden: !!real && d[16] > 3 }) });
  return [P('room', 'Type', 16, { options: list(ROOMS) }), P('before', 'Delay', 18, { min: 0, max: 90, control: 'number', bytes: 2, format: (v) => `${v} ms`, help: 'Before the reverb begins', get: (d) => w16(d, 18), set: (d, v) => put16(d, 18, v) }), P('time', 'Time', 23, level), P('diffuse', 'Diffusion', 24, level),
    P('near', 'Early reflections', 20, level, true), P('lowDamp', 'Low damping', 21, { options: hz(0, 40), control: 'list' }, true), P('highDamp', 'High damping', 22, { options: hz(40, 66), control: 'list' }, true)];
}

// ------------------------------------------------------------------ the multi: its own 512 bytes, then 16 parts of 192
const partAt = (i) => MULTI + REC * i, NAMED = [...putName(new Uint8Array(12), '', 0)], START = { 0: 1, 17: 31, 18: 1, 19: 24, 20: 127, 22: 255, 23: 99, 25: 80, 26: 20, 29: 1, 30: 99, 33: 50, 36: 30, 39: 2, 42: 1, 43: 1, 62: 10, 63: 10, 64: 10, 70: 50, 73: 2, 76: 8, 77: 6, 78: 12, 79: 6, 80: 3, 81: 6, 82: 6, 83: 6, 84: 5, 85: 8, 86: 10, 87: 10, 88: 5, 99: 5, 100: 8, 101: 14, 103: 8, 104: 8, 114: 25 };
function newMulti() {
  const d = new Uint8Array(ALL); putName(d, 'MULTI FILE'); d[377] = 2; d[439] = d[441] = d[443] = d[463] = 1;
  for (let i = 0; i < PARTS; i++) { const b = partAt(i); for (const [k, v] of Object.entries(START)) d[b + Number(k)] = v; d.set(NAMED, b + 3); d[b + 16] = i; } return d;
}
const BUS = ['Off', 'Effects 1', 'Effects 2', 'Reverb 3', 'Reverb 4'], OUTS = [[255, 'Off'], ...Array.from({ length: 8 }, (_, i) => [i, String(i + 1)])];
/** What of a part is written: all but where the unit keeps its program. */
const PART = [3, 113];
export function fixMulti(d) {
  const o = Uint8Array.from(d); for (let i = 0; i < PARTS; i++) { const b = partAt(i); o[b + 16] = o[b + 16] > 15 ? 0 : o[b + 16]; o[b + 18] = Math.min(o[b + 18], 3); if (o[b + 22] < 127) o[b + 22] = Math.min(o[b + 22], 7); for (const k of [23, 70, 114]) o[b + k] = Math.min(o[b + k], 99); for (const k of [24, 75, 115]) o[b + k] = clamp(S8(o[b + k]), -50, 50) & 255; o[b + 113] = Math.min(o[b + 113], 4); } return o;
}
const usedParts = (d) => Array.from({ length: PARTS }, (_, i) => nameAt(d, partAt(i) + 3)).map((n, i) => [n, i]).filter(([n]) => n);
function multiParams(cur) {
  return Array.from({ length: PARTS }, (_, i) => {
    const b = partAt(i), part = { section: `part${i + 1}`, at: i }, P = (group, key, label, at, o) => ({ ...part, group, key: `${key}_${i + 1}`, label, offset: b + at, size: 1, sendKey: 'all', get: (d) => (o.min < 0 ? S8(d[b + at]) : o.options ? clamp(d[b + at], o.options[0][0] === 255 ? 0 : o.options[0][0], 255) : d[b + at]), set: (d, v) => { d[b + at] = v & 255; }, ...o });
    const names = () => cur.cat?.programs ?? [], of = (d) => { const n = nameAt(d, b + 3), k = names().indexOf(n); return !n ? 0 : k < 0 ? 999 : k + 1; };
    return [
      { ...part, group: 'Program', key: `prog_${i + 1}`, label: 'Program', offset: b + 3, size: 1, bytes: 12, sendKey: 'all', control: 'list', generator: false, options: [[0, 'None'], ...Array.from({ length: 254 }, (_, k) => [k + 1, String(k + 1)]), [999, 'Not in the unit']], get: of, set: (d, v) => { if (v !== 999) d.set(v && names()[v - 1] ? putName(new Uint8Array(12), names()[v - 1], 0) : NAMED, b + 3); },
        dynamic: (d) => ({ options: [[0, 'None'], ...names().map((n, k) => [k + 1, `${k + 1} ${n}`]), ...(of(d) === 999 ? [[999, `${nameAt(d, b + 3)} (not in the unit)`]] : [])] }) },
      P('Program', 'channel', 'MIDI channel', 16, { options: channels, control: 'list', get: (d) => (d[b + 16] > 15 ? 0 : d[b + 16]) }), P('Program', 'low', 'Low key', 19, { options: keys(), control: 'list' }), P('Program', 'high', 'High key', 20, { options: keys(), control: 'list' }), P('Program', 'priority', 'Priority', 18, { options: list(['Low', 'Normal', 'High', 'Hold']), get: (d) => Math.min(d[b + 18], 3), help: 'Which parts give up voices first' }),
      P('Tuning', 'shift', 'Transpose', 75, { min: -50, max: 50, format: (v) => `${plus(v)} st` }), P('Tuning', 'cents', 'Fine', 115, { min: -50, max: 50, format: (v) => `${plus(v)} ct` }),
      P('Mix', 'level', 'Level', 23, level), P('Mix', 'pan', 'Pan', 24, { min: -50, max: 50, format: panText }), P('Mix', 'fxBus', 'Effects', 113, { options: list(BUS), control: 'list', get: (d) => Math.min(d[b + 113], 4) }), P('Mix', 'fxSend', 'Effects level', 114, level),
      P('Mix', 'out', 'Individual output', 22, { options: OUTS, control: 'list', get: (d) => (d[b + 22] > 126 ? 255 : Math.min(d[b + 22], 7)) }), P('Mix', 'outLevel', 'Individual level', 70, level),
    ];
  }).flat();
}

// ------------------------------------------------------------------ pages, reading, sending
const FXNAME = { length: 12, upper: true, chars: CHARS, help: '12 characters: capitals, digits, # + - and a full stop' };
const is = (b, op, sel, at, n, items = 1) => { const p = partOf(b, op); return p && p.sel === sel && p.at === at && p.data.length === n && p.item < items ? p : null; };
const isEffect = (b) => is(b, 0x2e, 2, 0, FX, COUNT), isReverb = (b) => is(b, 0x2e, 2, FX, RV, COUNT) || is(b, 0x2e, 3, 0, RV, COUNT), isPair = (b) => is(b, 0x2e, 2, 0, PAIR, COUNT), isTable = (b) => is(b, 0x2e, 1, 0, 4 * NUMBERS), isHead = (b) => is(b, 0x2e, 0, 0, HEAD);
const isMulti = (b) => is(b, 0x42, 0, 0, MULTI), isPart = (b) => is(b, 0x42, 1, 0, REC, PARTS);
const oldOs = (info) => !!info && info.version < '1.50', NOMULTI = 'The multi needs OS 1.50 or later over MIDI.';
const multiMsgs = (d, ch) => { const o = fixMulti(d); return [partMsg(0x42, 0, 0, 3, o.subarray(3, 15), ch), ...Array.from({ length: PARTS }, (_, i) => partMsg(0x42, i, 1, PART[0], o.subarray(partAt(i) + PART[0], partAt(i) + PART[0] + PART[1]), ch))]; };
/** The multi in a list of messages, the parts after its own bytes. */
function multisOf(msgs) {
  const out = []; let m = null; for (const b of msgs) { const h = isMulti(b), p = h ? null : isPart(b); if (h) { m = { data: new Uint8Array(ALL), msgs: [b], n: 0 }; m.data.set(h.data); out.push(m); } else if (p && m) { m.data.set(p.data, partAt(p.item)); m.msgs.push(b); m.n++; } } return out.filter((x) => x.n === PARTS).map((x) => ({ ...x, data: fixMulti(x.data) }));
}

const more = (u) => ({ model, cur, T, chan, busy, stateOf }) => {
  const key = { single: u.small ? 5 : 0, multi: u.small ? 17 : 4 }; Object.assign(cur, { fx: 0, rv: 0, pairs: null });
  const names = (at) => Array.from({ length: COUNT }, (_, i) => nameAt(cur.pairs ?? plain(), PAIR * i + at)), listOf = (at) => names(at).map((n, i) => [i, `${i + 1} ${n}`]);
  const part = async (api, op, item, sel, at, n) => { const r = await ask(api, askPart(op, item, sel, at, n, chan(api.g)), (b) => { const p = partOf(b, op + 1); return !!p && p.sel === sel && p.item === item && p.at === at; }, 4000); if (!r) throw new Error(`The ${model} does not send its ${op === 0x41 ? 'multi' : 'effects'}.`); return partOf(r, op + 1).data; };
  const readAll = async (api) => { await T.ready(api); const d = new Uint8Array(PAIR * COUNT); for (let i = 0; i < COUNT; i += 5) { api.g.setBusy?.(1, `Reading the effects: ${2 * i}%`); d.set(await part(api, 0x2d, i, 2, 0, 5 * PAIR), PAIR * i); } cur.pairs = d; };
  const bank = (o) => {
    const { key: k, n, at, size, one, many, params, fix, start } = o, keep = (d) => { if (cur.pairs) cur.pairs.set(d, PAIR * cur[n] + at); }, out = (d, ctx) => partMsg(0x2e, cur[n], 2, at, fix(d), chan(ctx)), low = one.toLowerCase();
    return {
      key: k, page: many, icon: o.icon, label: one, size, mainlib: false, init: start, params, cols: 4, name: (d) => nameAt(d, 0),
      target: { label: one, title: `The ${low} of the ${model} edited here`, options: () => listOf(at), value: () => cur[n], set: (v) => { cur[n] = Number(v); } },
      nameField: { ...FXNAME, get: (d) => nameAt(d, 0), set: (d, t) => putName(Uint8Array.from(d), t, 0), send: (d, ctx) => { keep(d); return partMsg(0x2e, cur[n], 2, at, d.subarray(0, 12), chan(ctx)); } },
      fetch: (api) => busy(api, async () => { await readAll(api); return cur.pairs.slice(PAIR * cur[n] + at, PAIR * cur[n] + at + size); }), note: `${o.note} The ${model} forgets changes when it is switched off.${u.effects ? '' : ' Needs the effects board EB16, an option.'}`,
      sendParam: (p, v, d, ctx) => { keep(d); return partMsg(0x2e, cur[n], 2, at + p.offset, d.subarray(p.offset, p.offset + (p.bytes || 1)), chan(ctx)); },
      sendAll: { label: 'Send', title: `Send this ${low} to the ${model}, over the one chosen`, question: () => `Replaces ${low} ${cur[n] + 1}, "${names(at)[cur[n]]}", in the ${model}.`, build: (d, ctx) => { keep(fix(d)); return out(d, ctx); } },
      toSyx: (d) => partMsg(0x2e, cur[n], 2, at, fix(d)), fromSyx: (l) => { const p = l.map((b) => (at ? isReverb(b) : isEffect(b))).find(Boolean), q = l.map(isPair).find(Boolean); return p ? fix(p.data) : q ? fix(q.data.slice(at, at + size)) : null; },
    };
  };
  const effect = bank({ key: 'effect', n: 'fx', at: 0, size: FX, one: 'Effect', many: 'Effects', icon: '≋', params: effectParams(() => listOf(FX)), fix: fixEffect, start: () => plainEffect('NEW EFFECT'), note: 'Heard on Effects 1 or 2 when the program number playing has it there (Effect choice).' });
  const reverb = bank({ key: 'reverb', n: 'rv', at: FX, size: RV, one: 'Reverb', many: 'Reverbs', icon: '⌂', params: reverbParams(), fix: fixReverb, start: () => plainReverb('NEW REVERB'), note: 'Used by the effects that name it, and on Reverb 3 and 4.' });
  const FOUR = ['Effects 1', 'Effects 2', 'Reverb 3', 'Reverb 4'], tableOut = (d, ch) => partMsg(0x2e, 0, 1, 0, d.map((v) => Math.min(v, COUNT - 1)), ch), headOut = (d, ch) => partMsg(0x2e, 0, 0, 17, d.subarray(17, 23), ch);
  const choice = {
    key: 'fxmap', page: 'Effect choice', icon: '⇄', label: 'Effects of each program number', size: 4 * NUMBERS, mainlib: false, generator: false, init: startTable, cols: 4, name: () => '',
    params: Array.from({ length: 4 * NUMBERS }, (_, k) => { const i = k >> 2, c = k & 3, at = NUMBERS * c + i; return { group: `Program number ${i + 1}`, key: `${['fxA', 'fxB', 'rvC', 'rvD'][c]}${i}`, label: FOUR[c], offset: at, size: 1, sendKey: 'all', control: 'list', options: [[0, '1']], get: (d) => Math.min(d[at], COUNT - 1), set: (d, v) => { d[at] = v; }, dynamic: () => ({ options: listOf(c > 1 ? FX : 0) }) }; }),
    fetch: (api) => busy(api, async () => { if (!cur.pairs) await readAll(api); return part(api, 0x2d, 0, 1, 0, 4 * NUMBERS); }), note: 'Those of the program number selected play.',
    sendParam: (p, v, d, ctx) => partMsg(0x2e, 0, 1, p.offset, [v], chan(ctx)), sendAll: { label: 'Send', title: 'Send the choices of all 128 numbers', build: (d, ctx) => tableOut(d, chan(ctx)) }, toSyx: (d) => tableOut(d, 0), fromSyx: (l) => l.map(isTable).find(Boolean)?.data ?? null,
  };
  const H = (group, key_, label, at, o) => ({ group, key: key_, label, offset: at, size: 1, sendKey: 'all', get: (d) => (o.options ? Math.min(d[at], o.options.at(-1)[0]) : d[at]), set: (d, v) => { d[at] = v; }, ...o });
  const io = {
    key: 'fxio', page: 'Effect inputs', icon: '⇥', label: 'Effect inputs and output', size: HEAD, mainlib: false, generator: false, init: startHead, cols: 4, name: () => '',
    params: [
      ...FOUR.map((t, i) => H('Sound', `on${i + 1}`, t, 17, { options: [[0, 'Muted'], [1, 'On']], get: (d) => (d[17] >> i) & 1, set: (d, v) => { d[17] = v ? d[17] | (1 << i) : d[17] & ~(1 << i); } })), H('Sound', 'fxOut', 'Output', 22, { options: list(['L + R', '1 / 2', '3 / 4', '5 / 6', '7 / 8']) }),
      ...['Left', 'Right'].flatMap((t, i) => [H('External input', `in${i + 1}`, `${t} input to`, 18 + i, { options: list(['Off', ...FOUR]) }), H('External input', `thru${i + 1}`, `${t} direct level`, 20 + i, level)]),
    ],
    fetch: (api) => busy(api, async () => { await T.ready(api); return part(api, 0x2d, 0, 0, 0, HEAD); }), sendParam: (p, v, d, ctx) => partMsg(0x2e, 0, 0, p.offset, d.subarray(p.offset, p.offset + 1), chan(ctx)),
    sendAll: { label: 'Send', title: 'Send these settings', build: (d, ctx) => headOut(d, chan(ctx)) }, toSyx: (d) => partMsg(0x2e, 0, 0, 0, d), fromSyx: (l) => l.map(isHead).find(Boolean)?.data ?? null,
  };

  // ---------------------------------------------------------------- the multi
  const info = () => cur.g && stateOf(cur.g).info, press = async (api, k, wait) => { const ch = chan(api.g); await api.g.client.send(keyMsg(ch, k, false)); await sleep(hold(u)); await api.g.client.send(keyMsg(ch, k, true)); await sleep(wait); };
  const newer = async (api) => { await T.ready(api); if (!stateOf(api.g).info) await T.status(api); if (oldOs(stateOf(api.g).info)) throw new Error(NOMULTI); };
  /** Its display now; none on an S2000. */
  const look = async (api) => { if (u.small) return null; const b = await ask(api, ask1(chan(api.g), 0x22), (m) => isScreen(m) && m[3] === 0x24, 2500), p = new Uint8Array(CELLS); return b && drawInto(p, b) ? p : null; };
  const play = async (api) => {
    await newer(api); const c = await T.catalog(api), gone = usedParts(api.data).filter(([n]) => !c.programs.includes(n)).map(([n, i]) => `${n} (part ${i + 1})`);
    for (let t = 0; t < 3; t++) {
      await press(api, key.single, 2000 + 1500 * t); const a = await look(api); await press(api, key.multi, 2500 + 1500 * t); const b = await look(api);
      if (!a || !b || a.reduce((n, v, i) => n + (v !== b[i] ? 1 : 0), 0) > 200) { api.toast(gone.length ? `The multi plays, without ${gone.join(', ')}: the ${model} has no such program.` : 'The multi plays.', gone.length ? 'warn' : 'good', 5000); return; }
    }
    throw new Error(`The ${model} did not go to its multi. Press MULTI on it.`);
  };
  const guard = (l) => (oldOs(info()) ? [] : l);
  const multi = {
    key: 'multi', page: 'Multi', icon: '⇶', label: 'Multi', size: ALL, mainlib: false, generator: false, init: newMulti, cols: 4, name: (d) => nameAt(d),
    sections: [{ key: 'all', label: 'MIDI channels' }, ...Array.from({ length: PARTS }, (_, i) => ({ key: `part${i + 1}`, label: `Part ${i + 1}` }))], params: multiParams(cur),
    multi: { tab: 'all', label: 'Parts', count: () => PARTS, section: (i) => `part${i + 1}`, partLabel: (i) => String(i + 1), columns: [{ label: 'Program', params: ['Program'], role: 'patch' }, { label: 'MIDI channel', params: ['MIDI channel'], role: 'channel' }, { label: 'Keys', params: ['Low key', 'High key'] }, { label: 'Level', params: ['Level'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Effects', params: ['Effects', 'Effects level'] }, { label: 'Output', params: ['Individual output'] }], channels, note: 'A program chosen here plays after Play multi; all else counts at once.' },
    nameField: { ...FXNAME, get: (d) => nameAt(d), set: (d, t) => putName(Uint8Array.from(d), t), send: (d, ctx) => guard(partMsg(0x42, 0, 0, 3, d.subarray(3, 15), chan(ctx))) },
    note: `A part holds the name of its program. Play multi has the ${model} look them up and play by its multi. It keeps the multi until it is switched off.`,
    fetch: (api) => busy(api, async () => { cur.g = api.g; await newer(api); await T.catalog(api); const d = new Uint8Array(ALL); d.set(await part(api, 0x41, 0, 0, 0, MULTI)); for (let i = 0; i < PARTS; i += 4) { api.g.setBusy?.(1, `Reading the multi: ${6 * i}%`); d.set(await part(api, 0x41, i, 1, 0, 4 * REC), partAt(i)); } return d; }),
    sendParam: (p, v, d, ctx) => guard(partMsg(0x42, p.at, 1, p.offset - partAt(p.at), d.subarray(p.offset, p.offset + (p.bytes || 1)), chan(ctx))),
    sendAll: { label: 'Send', title: `Send the name and all 16 parts, over the multi in the ${model}`, question: () => `Replaces the multi in the ${model}.`, build: (d, ctx) => guard(multiMsgs(d, chan(ctx))) },
    toSyx: (d) => { const o = fixMulti(d); return [partMsg(0x42, 0, 0, 0, o.subarray(0, MULTI)), ...Array.from({ length: PARTS }, (_, i) => partMsg(0x42, i, 1, 0, o.subarray(partAt(i), partAt(i + 1))))]; }, fromSyx: (l) => multisOf(l)[0]?.data ?? null,
    actions: [
      { label: 'Play multi', title: `Presses SINGLE, then MULTI on the ${model}: it looks up the programs of the parts and plays by them`, run: (api) => busy(api, () => play(api)) },
      { label: 'Play single programs', title: `Presses SINGLE on the ${model}: the programs of the number selected play again`, run: (api) => busy(api, async () => { await T.ready(api); await press(api, key.single, 600); api.toast('Single programs play.', 'good', 3000); }) },
    ],
  };
  const step = (o) => ({ expect: 1, timeout: 3000, ...o, group: o.entry }), fxStep = (label, sel, n, accept, item = 0) => step({ label, entry: 'Effects', index: item + 3 * (sel === 2), bytes: (ctx) => askPart(0x2d, item, sel, 0, n, chan(ctx)), accept, seconds: n / 1500 });
  const mStep = (label, item, sel, n, accept) => { const skip = () => oldOs(info()) || cur.known === false; return { label, entry: 'Multi', group: 'Multi', index: item, bytes: (ctx) => (skip() ? [] : askPart(0x41, item, sel, 0, n, chan(ctx))), accept, get expect() { return skip() ? 0 : 1; }, get timeout() { return skip() ? 1 : 3000; }, seconds: n / 1500, silentOk: true }; };
  return {
    objects: [multi, effect, reverb, choice, io], readers: [isEffect, isReverb, isPair, isTable, isHead, isMulti, isPart],
    dump: () => [
      fxStep('Effect inputs and output', 0, HEAD, (b) => !!isHead(b)), fxStep('Effects of each program number', 1, 4 * NUMBERS, (b) => !!isTable(b)), ...names(0).map((n, i) => fxStep(`Effect ${i + 1} ${n} and reverb ${i + 1}`, 2, PAIR, (b) => isPair(b)?.item === i, i)),
      { label: 'Its version', bytes: (ctx) => { cur.known = false; return ask1(chan(ctx), 0); }, accept: () => false, end: (b) => { const v = isUnit(b) && b[3] === 1 ? b[6] : 0; if (v) cur.known = v > 16 || b[5] >= 50; return !!v; }, timeout: 1000, seconds: 0.1, silentOk: true },
      mStep('Multi', 0, 0, MULTI, (b) => !!isMulti(b)), ...Array.from({ length: PARTS }, (_, i) => mStep(`Multi, part ${i + 1}`, i, 1, REC, (b) => isPart(b)?.item === i)),
    ],
    items: (msgs) => [
      ...multisOf(msgs).map((m, i) => ({ key: `mu${i}`, label: 'Multi', name: nameAt(m.data), object: 'multi', data: m.data, msgs: m.msgs })),
      ...msgs.flatMap((m, i) => {
        const q = isPair(m), e = isEffect(m), r = isReverb(m), t = isTable(m), h = isHead(m), it = (k, n, d, o) => ({ key: `${k}${i}`, label: n, name: nameAt(d, 0), object: o, data: d, msgs: [m] });
        return q ? [it('fxe', `Effect ${q.item + 1}`, fixEffect(q.data.slice(0, FX)), 'effect'), it('rve', `Reverb ${q.item + 1}`, fixReverb(q.data.slice(FX)), 'reverb')] : e ? [it('fxe', `Effect ${e.item + 1}`, fixEffect(e.data), 'effect')] : r ? [it('rve', `Reverb ${r.item + 1}`, fixReverb(r.data), 'reverb')] : t ? [{ ...it('fxc', choice.label, t.data, 'fxmap'), name: '' }] : h ? [{ ...it('fxi', io.label, h.data, 'fxio'), name: '' }] : [];
      }),
    ],
    rewrite: (b, ch) => {
      const q = isPair(b), e = isEffect(b), r = isReverb(b), t = isTable(b), h = isHead(b), m = isMulti(b), p = isPart(b); if (q || e || r) cur.pairs = null;
      if (q) return [partMsg(0x2e, q.item, 2, 0, fixEffect(q.data.slice(0, FX)), ch), partMsg(0x2e, q.item, 2, FX, fixReverb(q.data.slice(FX)), ch)]; if (e) return [partMsg(0x2e, e.item, 2, 0, fixEffect(e.data), ch)]; if (r) return [partMsg(0x2e, r.item, 2, FX, fixReverb(r.data), ch)];
      if (t) return [tableOut(t.data, ch)]; if (h) return [headOut(h.data, ch)]; if (m) return [partMsg(0x42, 0, 0, 3, m.data.subarray(3, 15), ch)];
      if (p) { const d = new Uint8Array(ALL); for (let i = 0; i < PARTS; i++) d.set(p.data, partAt(i)); return [multiMsgs(d, ch)[1 + p.item]]; } return null;
    },
    describe: (b) => {
      const e = isPair(b) || isEffect(b), r = isReverb(b), p = isPart(b); if (e) return `${model}: effect ${e.item + 1} "${nameAt(e.data, 0)}"`; if (r) return `${model}: reverb ${r.item + 1} "${nameAt(r.data, 0)}"`; if (p) return `${model}: multi, part ${p.item + 1} "${nameAt(p.data)}"`;
      const k = { 0x27: 'ask for part of a program', 0x28: 'part of a program', 0x29: 'ask for part of a keygroup', 0x2a: 'part of a keygroup', 0x2d: 'ask for effects', 0x2e: 'effects', 0x41: 'ask for the multi', 0x42: 'the multi' }[b[3]]; return k ? `${model}: ${k}` : null;
    },
  };
};

// ------------------------------------------------------------------ demo mode
function answers(st, b, ch, h) {
  const op = b[3], ok = (yes) => [ask1(ch, 0x16, yes ? 0 : 1)]; if (op !== 0x2d && op !== 0x2e && op !== 0x41 && op !== 0x42) return partAnswers(st, b, ch, h);
  const u = (o) => b[o] | (b[o + 1] << 7), n = u(5), sel = b[7], at = u(8), len = u(10), all = op < 0x2f ? [st.fxHead, st.fxMap, st.pairs.subarray(PAIR * n), st.pairs.subarray(PAIR * n + FX)][sel] : sel ? (n < PARTS ? st.multi.subarray(partAt(n)) : null) : st.multi.subarray(0, MULTI);
  if (!all || at + len > all.length) return ok(false); if (op & 1) return [partMsg(op + 1, n, sel, at, all.subarray(at, at + len), ch)]; const p = partOf(b, op); if (p) all.set(p.data, at); return ok(!!p);
}
const startMulti = () => { const d = newMulti(); [['BASS', 0], ['KIT', 9]].forEach(([n, ch], i) => { putName(d, n, partAt(i) + 3); d[partAt(i) + 16] = ch; }); return d; };

// ------------------------------------------------------------------ the family
const Tuning = (u) => ({ T, chan, busy, model }) => ({
  note: `The ${model} plays by a new tuning${u.small ? '' : ' or level'} only after Apply tuning.`,
  actions: [{ label: 'Apply tuning', title: `Opens the TUNE page on the ${model} and has it take the tuning${u.small ? '' : ' and level'} sent`, run: (api) => busy(api, async () => {
    await T.ready(api); const ch = chan(api.g), y = await T.misc(api), up = y[6] < 100, key = async (k, ms = 900) => { await api.g.client.send(keyMsg(ch, k, false)); await sleep(hold(u)); await api.g.client.send(keyMsg(ch, k, true)); await sleep(ms); };
    if (u.small) { // its page keeps values of its own and plays by those: turned there until they are the ones sent
      const turn = async (data, n) => { for (let k = n; k; k -= Math.sign(k) * Math.min(50, Math.abs(k))) { await api.g.client.send(dialMsg(ch, data, Math.sign(k) * Math.min(50, Math.abs(k)))); await sleep(300); } }; await key(13);
      for (let i = 0; i < 2; i++) { await turn(true, 1); const a = await T.misc(api); await turn(true, -1); const b = await T.misc(api), at = [6, 7].find((k) => a[k] !== b[k]); if (!at) break; const off = (d) => ((y[at] - d[at] + 128) & 255) - 128; for (let n = off(b), k = 0; n && k < 4; k++) { await turn(true, n); n = off(await T.misc(api)); } /* it stops at 0 on the way */ await turn(false, at === 7 ? 1 : -1); }
      const is = await T.misc(api); if (is[6] !== y[6] || is[7] !== y[7]) throw new Error('The S2000 did not take the tuning. Set it on its page GLOBAL, TUNE.'); api.setData?.(is); api.toast('The S2000 plays by it now.', 'good', 3000); return;
    }
    for (const k of [20, 1]) await key(k); for (const n of up ? [1, -1] : [-1, 1]) { await api.g.client.send(dialMsg(ch, true, n)); await sleep(200); } api.toast(`The ${model} plays by it now.`, 'good', 3000);
  }) }],
});
const PAGES = [['Single', 0], ['Multi', 4], ['Sample', 8], ['Effects', 12], ['Edit', 16], ['Global', 20], ['Save', 24], ['Load', 28]];
const xl = (u) => { const base = config(u); return {
  ...base, head0: ((d) => { d[114] = 25; return d; })(Uint8Array.from(base.head0)), keygroup0: ((d) => { d[162] = 25; d[168] = u.small ? 1 : 0; return d; })(Uint8Array.from(base.keygroup0)),
  misc0: [0, 0, 1, 0, 0, 0, 50, 9, 12, 255], miscTable: () => base.miscTable().filter((p) => !['fxOn', 'omni'].includes(p.key) && !(u.small && p.key === 'mLevel')).map((p) => (u.small && p.key === 'mTrans' ? { ...p, min: -50, max: 50, get: (d) => clamp((((d[7] - 9) & 255) ^ 128) - 128, -50, 50), set: (d, v) => { d[7] = (v + 9) & 255; } } : p)), /* the S2000: a wider transpose, no level by message */ version: (major, minor) => ({ major, version: `${major - 15}.${minor}` }), leavesHole: () => false, handshake: true, other: (s) => (s.major > 15 ? null : s.major > 9 ? 'S3000' : s.major > 4 ? 'S1100' : 'S1000'),
  unit: () => ({ ...base.unit(), blocks: 1006, version: [0, 17], screen: demoScreen(1, [0, 4]), pairs: plain(), fxMap: startTable(), fxHead: startHead(), multi: startMulti() }), part: (p, d, n, ch) => base.part(p, d, n, ch, null),
  afterMisc: (p, ch) => (!p || p.key === 'selected' ? partMsg(0x2e, 0, 1, 0, [], ch) : null), answers, more: more(u), midi: Tuning(u),
  coverage: (model) => `Edits every value the ${model} sends over MIDI: programs with their keygroups, the multi with its 16 parts (OS 1.50 and later), sample settings with 4 loops, the 50 effects and 50 reverbs with their choice and inputs, ${u.small ? '' : 'drum input and '}MIDI settings, tuning; reads, sends and deletes programs and samples, WAV files too. The rest (receive filters, disk${u.small ? '' : ', song play, hard disk recording'}) is worked ${u.small ? 'on the unit itself: its small display is not sent' : 'through its own screen, shown on the Screen page'}. Checked against its own OS running in an emulator, not yet on a real ${model}.`,
}; };
const pages = (o) => screenPageOf(o, { pages: PAGES, hold: 500, stained: true, text: 'The field the cursor is on is not marked here. Use it for what no other message carries: receive filters, templates, time stretch, disk, song play.' });
const made = {}, SETUPS = (u) => [{ ...SETUP[0], where: u.small ? 'GLOBAL, page MIDI VIA SCSI' : 'GLOBAL, F2 (MIDI), F7 (SCSI)' }];
export const familyOf = (k) => (made[k] ??= family(xl(UNITS[k])));
export function makeDef({ id, model }) {
  const u = UNITS[id.slice(5)], def = familyOf(id.slice(5)).makeDef({ id, model, kind: id.slice(5), ...(u.small ? {} : { pages }) }), { skipOnSend, awaitOnSend } = def, cur = def._test.cur, isRequest = def.isRequest, known = () => cur.g && cur.known !== undefined ? cur.known : cur.g && def._test.stateOf(cur.g).info ? !oldOs(def._test.stateOf(cur.g).info) : null;
  def.awaitOnSend = (b) => awaitOnSend(b) ?? (partOf(b, 0x2e) || partOf(b, 0x42) ? { answer: (r) => isUnit(r) && r[3] === 0x16, ok: (r) => isUnit(r) && r[3] === 0x16 && r[5] === 0, timeout: 1500 } : null);
  const gap = def.gapAfter; def.gapAfter = (b, ctx) => ((b[0] & 0xf0) === 0xc0 ? 350 : gap(b, ctx)); // it loads the effect then
  def.unitSetup = SETUPS(u); def.isRequest = (b) => isRequest(b) || (isUnit(b) && b[3] === 0x41);
  def.skipOnSend = (b) => (isMulti(b) || isPart(b) ? (known() === null ? 'part(s) of a multi: open the Multi page first, so that the version of the unit is known' : known() ? null : 'part(s) of a multi: this needs OS 1.50 or later') : skipOnSend(b));
  if (u.small) { // it has no drum inputs
    def.objects = def.objects.filter((x) => x.key !== 'drums'); const dump = Object.getOwnPropertyDescriptor(def, 'fullDump').get; Object.defineProperty(def, 'fullDump', { get: () => dump.call(def).filter((s) => s.label !== 'Drum input settings'), enumerable: true, configurable: true });
  }
  return def;
}
