// Yamaha SY99, SY77 and TG77: voices, drum sets, multis, pan tables, micro tunings and the system settings as editor data, and the messages
// for them (docs/devices/yamaha-sy99.md). The data are the unit's own edit memories without their unused parts:
//   voice (1801 bytes): common 0-100, a mix of 13 bytes per element at 101, four AFM elements of 313 bytes at 153, four AWM elements of 99
//   bytes at 1405. drum set (861): common, 76 keys of 10 bytes at 101 (C1-C6, then E0-B0, C#6-G6). multi (242): name, effects at 20, 16 parts
//   of 10 bytes at 82. Two-byte effect settings are kept as in a dump: 7 bits and 7 bits.
// Element n uses its AFM or its AWM part, as the voice's mode says; the other part is kept by the editor only.
import * as D from './yamaha-sy99-data.js';
import { programChoices } from '../generic/program-list.js';

export const YAMAHA = 0x43, MODEL = 0x34, NAME_LEN = 10;
export const MODE = 0, EFFECT = 0x0b, MIX = 101, MIX_SIZE = 13, AFM = 153, AFM_SIZE = 313, OP_SIZE = 39, AWM = AFM + 4 * AFM_SIZE, AWM_SIZE = 99;
export const VOICE_SIZE = AWM + 4 * AWM_SIZE;
export const KEYS = 76, FIRST_KEY = 36, KEY_AT = 101, KEY_SIZE = 10, DRUM_SIZE = KEY_AT + KEYS * KEY_SIZE;
export const DRUM_MODE = 10;
/** What the elements of a voice mode are: F = AFM, W = AWM. */
export const MODES = ['F', 'FF', 'FFFF', 'F', 'FF', 'W', 'WW', 'WWWW', 'FW', 'FFWW'];
export const kinds = (d) => MODES[d[MODE]] ?? '';
/**
 * Sounds with four elements and drum sets fit only the internal voices D01-D16 (48-63). Sent to another, the unit says "MIDI checksum error",
 * and has already written over that memory and the start of the next.
 */
export const LARGE_FROM = 48;
export const fits = (d, no) => no >= LARGE_FROM || !(d[MODE] === DRUM_MODE || kinds(d).length === 4);
export const mixAt = (e) => MIX + MIX_SIZE * e;
export const afmAt = (e) => AFM + AFM_SIZE * e;
/** An operator of an element, 1-6: the unit keeps the sixth first. */
export const opAt = (e, op) => afmAt(e) + OP_SIZE * (6 - op);
export const COMMON5 = 6 * OP_SIZE, FILTER = COMMON5 + 26; // in an AFM element: its common part, its filters
export const awmAt = (e) => AWM + AWM_SIZE * e;
export const AWM_FILTER = 26;

// ------------------------------------------------------------------ dumps: which byte of the data comes when, `wide` ones as two bytes
export const run = (from, n, wide = []) => Array.from({ length: n }, (_, i) => [from + i, wide.includes(i)]);
const FILTERS_WIDE = [0x15, 0x16, 0x17, 0x18].flatMap((i) => [i, i + 25]);
export const afmRun = (e) => [...Array.from({ length: 6 }, (_, i) => run(afmAt(e) + OP_SIZE * i, OP_SIZE, [0x13, 0x19, 0x20, 0x21, 0x22, 0x23])).flat(), ...run(afmAt(e) + COMMON5, 26), ...run(afmAt(e) + FILTER, 53, FILTERS_WIDE)];
export const awmRun = (e) => run(awmAt(e), AWM_SIZE, [1, ...FILTERS_WIDE.map((i) => i + AWM_FILTER), 0x5c, 0x5d, 0x5e, 0x5f]);
const keyAt = (k) => KEY_AT + KEY_SIZE * k;
const NONE = [-1, false];
const LAYOUTS = new Map();
/** The two parts of a voice's dump: [the "8101VC" one, the "0040VC" one], as [offset, wide] in their order. */
function layout(mode) {
  if (LAYOUTS.has(mode)) return LAYOUTS.get(mode);
  const drum = mode === DRUM_MODE, k = [...(MODES[mode] ?? '')], all = Array.from({ length: KEYS }, (_, i) => i);
  const old = [...run(0, 11), ...Array(29).fill(NONE), ...run(0x49, 24), NONE, NONE,
    ...(drum ? all.slice(0, 61).flatMap((i) => run(keyAt(i), 7, [2])) : [...k.flatMap((_x, e) => run(mixAt(e), 9)), ...k.flatMap((x, e) => (x === 'F' ? afmRun(e) : awmRun(e)))])];
  const words = (at) => Array.from({ length: 20 }, (_, i) => [at + i, false]);
  const add = [[MODE, false], ...run(EFFECT, 2), ...words(0x0d), ...run(0x21, 3), ...words(0x24), ...run(0x38, 17), ...run(0x61, 4),
    ...(drum ? [...all.slice(0, 61).flatMap((i) => [...run(keyAt(i) + 1, 2, [1]), ...run(keyAt(i) + 7, 3)]), ...all.slice(61).flatMap((i) => run(keyAt(i), 10, [2]))]
      : [...k.flatMap((_x, e) => run(mixAt(e) + 9, 4)), ...k.flatMap((x, e) => (x === 'F' ? [NONE, NONE, NONE] : run(awmAt(e), 2, [1])))])];
  const l = [old, add];
  LAYOUTS.set(mode, l);
  return l;
}
export const take = (l, b, d) => { let j = 0; for (const [at, wide] of l) { const v = wide ? (b[j] << 7) | b[j + 1] : b[j]; j += wide ? 2 : 1; if (at >= 0) d[at] = v; } return j === b.length; };
export const give = (l, d) => l.flatMap(([at, wide]) => { const v = at < 0 ? 0 : d[at]; return wide ? [v >> 7, v & 127] : [v & 127]; });
/** The older units' part names their own waves: the same one where they have it, else their first (the unit itself finds one like it). */
const wavesAt = (d) => (d[MODE] === DRUM_MODE ? Array.from({ length: 61 }, (_, i) => keyAt(i) + 1) : [0, 1, 2, 3].map(awmAt));
const OLD_WAVE = (d) => { const o = Uint8Array.from(d); for (const a of wavesAt(d)) if (o[a] === 0 || o[a] === 4) { o[a + 1] = Math.max(0, D.SY77_WAVES.indexOf(o[a + 1] + (o[a] ? 256 : 0))); o[a] = 0; } return o; };
/** The two dumps of a voice put together; null when they don't belong together. Without the second, the waves are the older units' ones. */
export function joinVoice(old, add) {
  const mode = old[0], l = mode <= DRUM_MODE ? layout(mode) : null;
  if (!l || (add && add[0] !== mode)) return null;
  const drum = mode === DRUM_MODE, d = drum ? drumInit() : voiceInit();
  if (!take(l[0], old, d) || (add && !take(l[1], add, d))) return null;
  if (!add) for (const a of wavesAt(d)) if (d[a] === 0) { const w = D.SY77_WAVES[d[a + 1]] ?? 0; d[a] = w > 255 ? 4 : 0; d[a + 1] = w & 255; }
  return { kind: drum ? 'drum' : 'voice', data: d };
}
export const splitVoice = (d) => { const [old, add] = layout(d[MODE]); return [give(old, OLD_WAVE(d)), give(add, d)]; };

export const FX_SIZE = 62, MULTI_FX = 20, PART_AT = MULTI_FX + FX_SIZE, PART_SIZE = 10, MULTI_SIZE = PART_AT + 16 * PART_SIZE, MULTI_NAME = 20, SYSTEM_SIZE = 64, PAN_SIZE = 27, TUNING_SIZE = 266;
function joinMulti(old, add) {
  if (old.length !== 170 || (add && add.length !== 110)) return null;
  const d = multiInit();
  d.set(old.subarray(0, MULTI_NAME));
  for (let n = 0; n < 16; n++) d.set(old.subarray(58 + 7 * n, 65 + 7 * n), PART_AT + PART_SIZE * n);
  for (let n = 0; add && n < 16; n++) d.set(add.subarray(FX_SIZE + 3 * n, FX_SIZE + 3 * n + 3), PART_AT + PART_SIZE * n + 7);
  if (add) d.set(add.subarray(0, FX_SIZE), MULTI_FX);
  return { kind: 'multi', data: d };
}
const parts = (d, from, n) => Array.from({ length: 16 }, (_, i) => [...d.subarray(PART_AT + PART_SIZE * i + from, PART_AT + PART_SIZE * i + from + n)]).flat();
const splitMulti = (d) => [[...d.subarray(0, MULTI_NAME), ...Array(38).fill(0), ...parts(d, 0, 7)], [...d.subarray(MULTI_FX, PART_AT), ...parts(d, 7, 3)]];

// ------------------------------------------------------------------ messages
const dev = (ctx) => (ctx?.deviceId ?? 0) & 15;
export const INTERNAL = 0, PRESET1 = 2, PRESET2 = 3, EDIT = 0x7f;
export const change = (ctx, group, sub, param, v) => [0xf0, YAMAHA, 0x10 | dev(ctx), MODEL, group, sub, param >> 7, param & 127, (v >> 7) & 127, v & 127, 0xf7];
export const tuneMsg = (ctx, v) => [0xf0, YAMAHA, 0x10 | dev(ctx), 4, 0x40, v & 127, 0xf7];
/** A panel key by message: pressed and released. */
export const KEY = { voice: 0, multi: 1, quit: 0x16, internal: 0x2e, preset1: 0x30, preset2: 0x31, bank: 0x32, number: 0x36 };
export const key = (ctx, code) => [change(ctx, 0x0d, 0, code, 0), change(ctx, 0x0d, 0, code, 0x40)];
/**
 * To the voice or multi mode from any page. An edited sound makes the unit ask first (AUTO-STORE: Return, Quit, Store): Quit answers it,
 * and does nothing lasting elsewhere. The key beside it (17h) stores: never sent.
 */
export const go = (ctx, kind) => [kind === 'multi' ? KEY.multi : KEY.voice, KEY.quit, kind === 'multi' ? KEY.multi : KEY.voice].flatMap((k) => key(ctx, k));
const ascii = (t) => Array.from(t, (c) => c.charCodeAt(0));
const ID = { voice: 'VC', drum: 'VC', multi: 'MU', pan: 'PN', tuning: 'MT', system: 'SY' };
const TWO = new Set(['voice', 'drum', 'multi']);
const idOf = (kind) => `LM  ${TWO.has(kind) ? '0040' : '8101'}${ID[kind]}`;
export const askDump = (ctx, kind, from = INTERNAL, no = 0) => [0xf0, YAMAHA, 0x20 | dev(ctx), 0x7a, ...ascii(idOf(kind)), ...Array(14).fill(0), from, no, 0xf7];
export function dump(ctx, id, from, no, data) {
  const body = [...ascii(id), ...Array(14).fill(0), from, no, ...data], sum = body.reduce((a, b) => a + b, 0);
  return [0xf0, YAMAHA, dev(ctx), 0x7a, body.length >> 7, body.length & 127, ...body, -sum & 127, 0xf7];
}
/** The dumps of a thing: a voice, a drum set and a multi are two, the older units' part first. */
export function dumpMsgs(ctx, kind, from, no, d) {
  if (!TWO.has(kind)) return [dump(ctx, `LM  8101${ID[kind]}`, from, no, [...d].map((x) => x & 127))];
  const [old, add] = kind === 'multi' ? splitMulti(d) : splitVoice(d);
  return [dump(ctx, `LM  8101${ID[kind]}`, from, no, old), dump(ctx, `LM  0040${ID[kind]}`, from, no, add)];
}
/** A dump message taken apart: { id: 'VC', add (the SY99's own part), from, no, body }; null: another message. */
export function parseMsg(raw) {
  if (raw?.[0] !== 0xf0 || raw[1] !== YAMAHA || raw[2] & 0xf0 || raw[3] !== 0x7a || raw.at(-1) !== 0xf7) return null;
  const n = raw[4] * 128 + raw[5], m = /^LM  (8101|0040)(VC|MU|PN|MT|SY|MS|SS|WV|SA)$/.exec(String.fromCharCode(...raw.slice(6, 16)));
  if (!m || (raw.length !== n + 8 && !(m[2] === 'VC' && m[1] === '0040' && raw.length === n + 4))) return null; // the unit counts four too many in a drum set's own part
  let sum = 0;
  for (let i = 6; i < raw.length - 1; i++) { if (raw[i] > 127) return null; sum += raw[i]; }
  return sum & 127 ? null : { id: m[2], add: m[1] === '0040', from: raw[30], no: raw[31], body: Uint8Array.from(raw.slice(32, -2)) };
}
const SIZES = { PN: ['pan', PAN_SIZE], MT: ['tuning', TUNING_SIZE], SY: ['system', SYSTEM_SIZE] };
/** The things in a row of dump messages: [{ kind, from, no, data, msgs }]; kind null: a message this editor has no page for. */
export function things(msgs) {
  const out = [];
  for (let i = 0; i < msgs.length; i++) {
    const m = parseMsg(msgs[i]);
    if (!m) { out.push({ kind: null, msgs: [msgs[i]] }); continue; }
    if (!m.add && (m.id === 'VC' || m.id === 'MU')) {
      const n = parseMsg(msgs[i + 1]), two = n?.add && n.id === m.id && n.from === m.from && n.no === m.no ? n : null, join = m.id === 'VC' ? joinVoice : joinMulti, x = join(m.body, two?.body) ?? join(m.body, null);
      out.push({ ...(x ?? { kind: null }), from: m.from, no: m.no, older: !two, msgs: two ? [msgs[i], msgs[i + 1]] : [msgs[i]] });
      if (two) i++;
      continue;
    }
    const [kind, size] = SIZES[m.id] ?? [null, 0];
    out.push({ kind: kind && !m.add && m.body.length === size ? kind : null, from: m.from, no: m.no, data: m.body, id: m.id, msgs: [msgs[i]] });
  }
  return out;
}
/** A setting's message taken apart: { group, sub, param, value }; { tune } for the fine tuning. */
export function parseChange(raw) {
  if (raw?.[0] !== 0xf0 || raw[1] !== YAMAHA || (raw[2] & 0xf0) !== 0x10 || raw.at(-1) !== 0xf7) return null;
  if (raw.length === 7 && raw[3] === 4 && raw[4] === 0x40) return { tune: raw[5] };
  if (raw.length !== 11 || raw[3] !== MODEL) return null;
  return { group: raw[4], sub: raw[5], param: (raw[6] << 7) | raw[7], value: (raw[8] << 7) | raw[9] };
}

// ------------------------------------------------------------------ where a byte is in the unit's messages: [group, sub, param]; `words` hold two bytes
const isWord = (o) => (o >= 2 && o < 0x16) || (o >= 0x19 && o < 0x2d);
/** The first byte of the effect setting that byte o belongs to. */
const wordStart = (o) => (isWord(o) ? o - ((o - (o < 0x16 ? 2 : 0x19)) & 1) : o);
const fxAddress = (o) => [8, 0, 0x20 + wordStart(o)];
const keyNote = (k) => (k < 61 ? FIRST_KEY + k : k < 69 ? 28 + k - 61 : 97 + k - 69);
const noteKey = (n) => (n < 28 || n > 103 ? -1 : n < FIRST_KEY ? n - 28 + 61 : n > 96 ? n - 97 + 69 : n - FIRST_KEY);
export { keyNote, noteKey };
const commonAddress = (at) => (at < EFFECT ? [2, 0, at] : at < 0x49 ? fxAddress(at - EFFECT) : [2, 0, at - 0x21]);
export function voiceAddress(at) {
  if (at < MIX) return commonAddress(at);
  if (at < AFM) return [3, Math.floor((at - MIX) / MIX_SIZE) << 5, (at - MIX) % MIX_SIZE];
  if (at < AWM) {
    const e = Math.floor((at - AFM) / AFM_SIZE), o = (at - AFM) % AFM_SIZE;
    if (o < COMMON5) return [(Math.floor(o / OP_SIZE) << 4) | 6, e << 5, o % OP_SIZE];
    return o < FILTER ? [5, e << 5, o - COMMON5] : filterAddress(e, o - FILTER);
  }
  const e = Math.floor((at - AWM) / AWM_SIZE), o = (at - AWM) % AWM_SIZE;
  return o < AWM_FILTER || o >= 0x4f ? [7, e << 5, o] : filterAddress(e, o - AWM_FILTER, 3);
}
const filterAddress = (e, o, part = 0) => (o < 25 ? [9, (e << 5) | part, o] : o < 50 ? [9, (e << 5) | (part + 1), o - 25] : [9, (e << 5) | part, o]);
export const drumAddress = (at) => (at < KEY_AT ? commonAddress(at) : [4, keyNote(Math.floor((at - KEY_AT) / KEY_SIZE)), (at - KEY_AT) % KEY_SIZE]);
export const multiAddress = (at) => (at < MULTI_FX ? [0, 0, at] : at < PART_AT ? fxAddress(at - MULTI_FX) : [1, Math.floor((at - PART_AT) / PART_SIZE), (at - PART_AT) % PART_SIZE]);
const id3 = ([g, s, p]) => `${g} ${s} ${p}`;
const reverse = (address, size) => { let m = null; return ({ group, sub, param }) => { if (!m) { m = new Map(); for (let i = size - 1; i >= 0; i--) m.set(id3(address(i)), i); } return m.get(id3([group, sub, param])) ?? -1; }; };
/** ... and back: the byte a message of the unit is about, -1 for another. */
const voiceAt = reverse(voiceAddress, VOICE_SIZE), drumAt = reverse(drumAddress, DRUM_SIZE), multiAt = reverse(multiAddress, MULTI_SIZE);
const fxBase = (kind) => (kind === 'multi' ? MULTI_FX : EFFECT);
const wordIn = (kind, at) => { const o = at - fxBase(kind); return o >= 0 && o < FX_SIZE && isWord(o); };
export const ADDRESS = { voice: voiceAddress, drum: drumAddress, multi: multiAddress }, AT = { voice: voiceAt, drum: drumAt, multi: multiAt };
/** The message for byte `at` of what plays, with its value now. */
export function byteMsg(ctx, kind, d, at) { const a = ADDRESS[kind](at), b = wordIn(kind, at) ? fxBase(kind) + wordStart(at - fxBase(kind)) : at; return change(ctx, ...a, wordIn(kind, at) ? (d[b] << 7) | d[b + 1] : d[at]); }
export function putByte(kind, d, at, value) { if (wordIn(kind, at)) { d[at] = value >> 7; d[at + 1] = value & 127; } else d[at] = value; }

// ------------------------------------------------------------------ algorithms
/** An algorithm's bytes as the operators it connects: { mods: [[from, to]], carriers, ops, fb }. */
function algorithm(bytes) {
  let sum = [];
  const mods = [], tap = {};
  bytes.forEach(([inputs, place], i) => {
    const op = 6 - i;
    for (const s of [inputs & 15, inputs >> 4]) { if (s === 1) mods.push([op + 1, op]); if (s >= 3 && s <= 5) mods.push([tap[s - 2], op]); if (s === 9) sum.forEach((x) => mods.push([x, op])); }
    if (place & 3) tap[place & 3] = op;
    if ((place & 0x14) === 4) sum = [op]; else if ((place & 0x14) === 0x14) sum = [...sum, op];
  });
  return { mods, carriers: [...sum].sort((a, b) => a - b), ops: 6, fb: null };
}
export const ALGORITHMS = D.ALGORITHM_BYTES.map(algorithm);
/** The inputs an algorithm gives an operator (one in each half; 0: free). */
export const algorithmInput = (n, op) => D.ALGORITHM_BYTES[n][6 - op][0], algorithmPlace = (n, op) => D.ALGORITHM_BYTES[n][6 - op][1];
/** The unit sets the connections with the algorithm; the levels stay. */
export function setAlgorithm(d, e, v) { d[afmAt(e) + COMMON5] = v; for (let i = 0; i < 6; i++) { const at = afmAt(e) + OP_SIZE * i; [d[at + 0x13], d[at + 0x14], d[at + 0x16]] = D.ALGORITHM_BYTES[v][i]; } }
/** The operator feedback path k (1-3) starts from; 0: none. */
export const feedbackFrom = (d, e, k) => [1, 2, 3, 4, 5, 6].find((op) => (d[opAt(e, op) + 0x14] & 3) === k) ?? 0;
/** In these algorithms the path belongs to the algorithm: the unit doesn't let it move. */
const fixedFeedback = (n, k) => !D.ALGORITHM_BYTES[n].some(([, place]) => (place & 3) === k) || D.ALGORITHM_BYTES[n].some(([i]) => (i & 15) === 5 + k || i >> 4 === 5 + k);
function setFeedback(d, e, k, op) {
  const from = feedbackFrom(d, e, k), to = opAt(e, op) + 0x14;
  if (d[to] & 3 || fixedFeedback(d[afmAt(e) + COMMON5], k)) return;
  if (from) d[opAt(e, from) + 0x14] &= 0xfc;
  d[to] |= k;
}
const inputOf = (b, n) => (n ? b >> 4 : b & 15);
const inputText = (d, e, op, v) => (v === 0 ? 'off' : v === 1 ? `OP${op + 1}` : v === 2 ? 'AWM' : v <= 5 ? `OP${feedbackFrom(d, e, v - 2)}` : v <= 8 ? `FB${v - 5} (OP${feedbackFrom(d, e, v - 5)})` : v === 9 ? 'sum of the operators above' : 'Noise');

// ------------------------------------------------------------------ parameters
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (v) => `${NOTES[v % 12]}${Math.floor(v / 12) - 2}`;
const plus = (v) => (v > 0 ? `+${v}` : String(v));
export const list = (names, from = 0) => names.map((n, i) => [from + i, n]);
export const range = (a, b, f = String) => Array.from({ length: b - a + 1 }, (_, i) => [a + i, f(a + i)]);
export const p = (k, label, group, offset, more = {}) => ({ key: k, label, group, offset, size: 1, ...more });
export const upTo = (max, more = {}) => ({ min: 0, max, ...more });
export const SIGNED = { bias: 64, min: -64, max: 63, format: plus };
export const NOTE = { options: range(0, 127, noteName), control: 'list' };
export const SWITCH = { options: list(['off', 'on']), control: 'switch' };
/** Sign and size in one byte: the bit `sign` is the minus. */
const sized = (at, max, sign) => ({ min: -max, max, format: plus, get: (d) => (d[at] & sign ? -(d[at] & (sign - 1)) : d[at] & (sign - 1)), set: (d, v) => { d[at] = v < 0 ? sign | -v : v; } });
const seven = (at) => sized(at, 7, 8);
export const bits = (at, from, n) => ({ get: (d) => (d[at] >> from) & ((1 << n) - 1), set: (d, v) => { d[at] = (d[at] & ~(((1 << n) - 1) << from)) | (v << from); } });
export const panText = (v) => (v === 0 ? 'C' : v < 0 ? `L${-v}` : `R${v}`);
const offset8 = (at) => ({ min: -127, max: 127, format: plus, get: (d) => d[at] - 128, set: (d, v) => { d[at] = v + 128; } });
const HOLD = (at) => ({ min: 0, max: 63, get: (d) => 63 - d[at], set: (d, v) => { d[at] = 63 - v; } });
const RATE = upTo(63), LFO_WAVES = ['triangle', 'saw down', 'saw up', 'square', 'sine', 'sample & hold'];
const OTHERS = { 121: 'After Touch', 122: 'Velocity', 123: 'Key Scale', 124: 'LFO' };
const controller = (top) => ({ options: range(0, top, (v) => (v === 0 ? 'off' : v > 120 ? OTHERS[v] : D.CONTROLLERS[v] ? `CC ${v} ${D.CONTROLLERS[v]}` : `CC ${v}`)), control: 'list' });
const CONTROLLER = controller(121);
const PEG_RANGE = [[3, '1/2 octave'], [2, '1 octave'], [1, '2 octaves']];

const SOURCES = [[0, 'Preset 1'], [4, 'Preset 2'], [3, 'Internal'], [1, 'Card']], WAVES_IN = { 0: D.WAVES, 4: D.WAVES2 };
const waveTop = (source) => (WAVES_IN[source] ? WAVES_IN[source].length : source === 2 ? 1 : 64) - 1;
export const waveText = (source, v) => (WAVES_IN[source]?.[v] ? `${v + 1} ${WAVES_IN[source][v]}` : source === 2 ? 'AFM' : `${source === 1 ? 'Card' : 'Internal'} ${v + 1}`);
const WAVE_LISTS = new Map([0, 1, 2, 3, 4].map((s) => [s, range(0, waveTop(s), (v) => waveText(s, v))]));
const waveSource = (at, more = []) => ({ options: [...SOURCES, ...more], relayout: true, set: (d, v) => { d[at] = v; d[at + 1] = Math.min(waveTop(v), d[at + 1]); }, help: 'Internal: the samples in the unit\'s memory.' });
const WAVE = (sourceAt) => ({ options: WAVE_LISTS.get(0), control: 'list', dynamic: (d) => ({ options: WAVE_LISTS.get(d[sourceAt]) ?? WAVE_LISTS.get(0), min: 0, max: waveTop(d[sourceAt]) }) });

// ---- effects: `base` is where the block is (EFFECT, MULTI_FX)
const word = (at) => ({ get: (d) => (d[at] << 7) | d[at + 1], set: (d, v) => { d[at] = v >> 7; d[at + 1] = v & 127; } });
const kindText = ([unit, first, step, digits], v) => { const x = first + v * step, t = x.toFixed(digits); return `${unit === '%' && x > 0 && first < 0 ? '+' : ''}${t}${unit ? ` ${unit}` : ''}`; };
const isList = (kind) => typeof kind[0] === 'string' && typeof kind[1] !== 'number';
export const kindTop = (kind) => (isList(kind) ? kind.length - 1 : kind[4]);
const FX_AT = [1, 0x18], fxOn = (d, base) => d[base] > 0;
/** Our own start values of an effect's type; the unit loads its own when a type is chosen, so the editor sends these after it. */
export function effectStart(d, base, n) {
  const at = base + FX_AT[n], START = { sec: 0.1, ms: 0.05, '%': 0.5 };
  for (let i = 0; i < 10; i++) {
    const s = D.EFFECTS[d[at]]?.[1][i], kind = s ? D.KINDS[s[1]] : null;
    let v = 0;
    if (kind) {
      const top = kindTop(kind), label = s[0];
      v = isList(kind) ? (/L\.P\.F/.test(label) ? top : /H\.P\.F/.test(label) ? 0 : top >> 1) : kind[1] < 0 ? Math.round(-kind[1] / kind[2]) : /Mix Level|Level$/.test(label) ? Math.round(top * 0.6) : /Reverb Time/.test(label) ? 17 : /Freq/.test(label) ? 12 : Math.round(top * (START[kind[0]] ?? 0.4));
    }
    word(at + 1 + 2 * i).set(d, v);
  }
}
const MODE_TEXT = ['off', 'serial', 'parallel'];
export function effectParams(base, section) {
  const q = (k, label, group, o, more = {}) => ({ ...p(k, label, group, base + o, more), section, dynamic: (d, ctx) => (k !== 'fxmode' && !fxOn(d, base) ? { hidden: true } : more.dynamic?.(d, ctx) ?? {}) });
  const one = (n) => {
    const g = `Effect ${n + 1}`, at = FX_AT[n], T = `fx${n + 1}`;
    return [
      q(`${T}type`, 'Type', g, at, { options: list(D.EFFECTS.map((e, i) => `${i + 1} ${e[0].replace(/ {2}/, ' ')}`)), control: 'list', relayout: true, set: (d, v) => { if (d[base + at] !== v) { d[base + at] = v; effectStart(d, base, n); } } }),
      ...Array.from({ length: 10 }, (_, i) => {
        const o = at + 1 + 2 * i;
        return q(`${T}p${i + 1}`, `Setting ${i + 1}`, g, o, { ...upTo(16383), ...word(base + o), dynamic: (d) => {
          const s = D.EFFECTS[d[base + at]]?.[1][i];
          if (!s) return { hidden: true };
          const kind = D.KINDS[s[1]], label = s[0], max = kindTop(kind);
          return isList(kind) ? { label, options: kind.map((t, v) => [v, t]), min: 0, max } : { label, min: 0, max, format: (v) => kindText(kind, v) };
        } });
      }),
      q(`${T}l1`, 'Output Level 1', g, at + 21, upTo(100)), q(`${T}l2`, 'Output Level 2', g, at + 22, upTo(100)),
    ];
  };
  const control = (n, o) => [
    q(`fxc${n}`, `Controller ${n}`, 'Effect control', o + 1, { ...controller(124), relayout: true }), q(`fxc${n}t`, `Controller ${n} moves`, 'Effect control', o, { options: list(D.EFFECT_TARGETS), control: 'list', dynamic: (d) => ({ options: D.EFFECT_TARGETS.map((t, v) => [v, targetText(d, base, t)]) }) }),
    q(`fxc${n}a`, `Controller ${n} Minimum`, 'Effect control', o + 2, upTo(99)), q(`fxc${n}b`, `Controller ${n} Maximum`, 'Effect control', o + 3, upTo(99)),
  ];
  return [
    q('fxmode', 'Mode', 'Effect mode', 0, { options: list(MODE_TEXT), relayout: true, help: 'serial: effect 1 goes into effect 2. parallel: side by side.' }), q('fxmix', 'Effect 2 Mix', 'Effect mode', 0x2f, upTo(100, { help: 'serial: how much of effect 1 goes through effect 2.' })),
    q('fxw1', 'Output 1 Wet/Dry', 'Effect mode', 0x30, upTo(100)), q('fxw2', 'Output 2 Wet/Dry', 'Effect mode', 0x31, upTo(100)),
    ...one(0), ...one(1), ...control(1, 0x32), ...control(2, 0x36),
    q('fxlw', 'LFO Wave', 'Effect control', 0x3a, { options: list(LFO_WAVES) }), q('fxls', 'LFO Speed', 'Effect control', 0x3b, upTo(99)), q('fxld', 'LFO Delay', 'Effect control', 0x3c, upTo(99)), q('fxlp', 'LFO Phase', 'Effect control', 0x3d, upTo(100, { format: (v) => (v === 100 ? 'free' : String(v)) })),
  ];
}
/** "Effect 1 setting 3" with the name the setting has now. */
function targetText(d, base, t) {
  const m = /^Effect ([12]) setting (\d+)$/.exec(t), s = m && D.EFFECTS[d[base + FX_AT[m[1] - 1]]]?.[1][m[2] - 1];
  return m ? `Effect ${m[1]} ${s ? s[0] : `setting ${m[2]} (not used)`}` : t;
}

// ---- outputs and effect sends: flags at `at` (bits `one` and `two`), sends at `at + 1`... as the parts have them
export const OUTPUTS = ['off', 'group 1', 'group 2', '1 + 2'];
const sends = (k, group, at, levelAt) => [
  ...[1, 2, 3, 4].map((n) => p(`${k}s${n}`, `Send ${n}`, group, at, { ...SWITCH, ...bits(at, n - 1, 1), help: 'Sends 1 and 3 take output group 1, sends 2 and 4 group 2. In serial mode only 1 and 2 work.' })), p(`${k}sl`, 'Send Level', group, levelAt, upTo(127)),
];

/** A chain of break points: each stays between its neighbours, as on the unit. */
const breakPoint = (at, i) => (d) => { const min = i ? d[at + i - 1] + 1 : 0, max = i < 3 ? d[at + i + 1] - 1 : 127; return { options: range(Math.min(min, d[at + i]), Math.max(max, d[at + i]), noteName) }; };
const scaling = (k, group, bp, ofs) => [0, 1, 2, 3].flatMap((i) => [
  p(`${k}bp${i + 1}`, `Break Point ${i + 1}`, group, bp + i, { ...NOTE, relayout: true, dynamic: breakPoint(bp, i) }), p(`${k}of${i + 1}`, `Offset ${i + 1}`, group, ofs + i, offset8(ofs + i)),
]);
const HPF_TOP = 114; // from here on a high pass stays at 11.66 kHz
const cutText = (table) => (v) => table[v] ?? String(v);
function filters(k, at) {
  const one = (n, f) => {
    const g = `Filter ${n}`, eg = `Filter ${n} EG`, on = (d) => d[f] > 0, moved = (d) => on(d) && d[f + 2] !== 1, q = (x, label, o, more) => p(`${k}f${n}${x}`, label, eg, f + o, { ...more, dynamic: (d) => (moved(d) ? {} : { hidden: true }) });
    return [
      p(`${k}f${n}type`, 'Type', g, f, { options: list(n === 1 ? ['through', 'low pass', 'high pass'] : ['through', 'low pass']), relayout: true, set: (d, v) => { d[f] = v; if (v === 2) d[f + 1] = Math.min(HPF_TOP, d[f + 1]); } }),
      p(`${k}f${n}cut`, 'Cutoff', g, f + 1, upTo(127, { dynamic: (d) => (!on(d) ? { hidden: true } : d[f] === 2 ? { max: HPF_TOP, format: cutText(D.HIGH_PASS) } : { max: 127, format: cutText(D.LOW_PASS) }) })),
      p(`${k}f${n}mode`, 'Control', g, f + 2, { options: list(['EG', 'LFO', 'EG-VA']), relayout: true, help: 'What moves the cutoff: the filter\'s own envelope (EG, EG-VA) or the element\'s LFO.', dynamic: (d) => (on(d) ? {} : { hidden: true }) }),
      ...['1', '2', '3', '4'].map((x, i) => q(`r${x}`, `Rate ${x}`, 3 + i, RATE)), q('rr1', 'Release Rate 1', 7, RATE), q('rr2', 'Release Rate 2', 8, RATE),
      ...['0', '1', '2', '3', '4'].map((x, i) => q(`l${x}`, `Level ${x}`, 9 + i, SIGNED)), q('rl1', 'Release Level 1', 0x0e, SIGNED), q('rl2', 'Release Level 2', 0x0f, SIGNED), q('rs', 'Rate Scaling', 0x10, seven(f + 0x10)),
      ...scaling(`${k}f${n}`, `Filter ${n} level scaling`, f + 0x11, f + 0x15).map((x) => ({ ...x, dynamic: (d, ctx) => (on(d) ? x.dynamic?.(d, ctx) ?? {} : { hidden: true }) })),
    ];
  };
  return [...one(1, at), ...one(2, at + 25), p(`${k}res`, 'Resonance', 'Both filters', at + 50, upTo(99)), p(`${k}fvel`, 'Velocity Sens', 'Both filters', at + 51, seven(at + 51)), p(`${k}fmod`, 'LFO Sens', 'Both filters', at + 52, seven(at + 52))];
}
const only = (when, section, params) => params.map((x) => ({ ...x, section, dynamic: (d, ctx) => (when(d) ? x.dynamic?.(d, ctx) ?? {} : { hidden: true }) }));
const pitchEg = (k, at, L, R, more) => [...['0', '1', '2', '3'].map((x, i) => p(`${k}pl${x}`, `Level ${x}`, 'Pitch EG', at + L + i, SIGNED)), ...['1', '2', '3'].map((x, i) => p(`${k}pr${x}`, `Rate ${x}`, 'Pitch EG', at + R + i, RATE)), p(`${k}prr`, 'Release Rate', 'Pitch EG', at + R + 3, RATE), p(`${k}prl`, 'Release Level', 'Pitch EG', at + L + 4, SIGNED), ...more];

export const tableNames = (ctx, kind) => (i) => ctx?.names?.[kind]?.get?.(`0:${i}`);
const panChoices = (ctx) => [...range(0, 31, (v) => { const n = tableNames(ctx, 'pan')(v); return `I${String(v + 1).padStart(2, '0')}${n ? ` ${n}` : ''}`; }), ...D.PANS.map((n, i) => [32 + i, `P${String(i + 1).padStart(2, '0')} ${n}`])];
const PAN_LIST = panChoices(null);
const tuningChoices = (ctx) => [...[0, 1].map((v) => { const n = tableNames(ctx, 'tuning')(v); return [v, `User ${v + 1}${n ? ` ${n}` : ''}`]; }), ...D.TUNINGS.map((n, i) => [2 + i, `${i + 1} ${n}`])];

function mix(e) {
  const at = mixAt(e), k = `e${e + 1}_`;
  return only((d) => e < kinds(d).length, `el${e + 1}`, [
    p(`${k}vol`, 'Level', 'Mix', at, upTo(127)), p(`${k}det`, 'Detune', 'Mix', at + 1, seven(at + 1)), p(`${k}shift`, 'Note Shift', 'Mix', at + 2, SIGNED), p(`${k}pan`, 'Dynamic Pan', 'Mix', at + 7, { options: PAN_LIST, control: 'list', dynamic: (_d, ctx) => ({ options: panChoices(ctx) }), help: 'A pan table: the Pan tables page has the internal ones.' }),
    p(`${k}mt`, 'Micro Tuning', 'Mix', at + 8, { ...SWITCH, ...bits(at + 8, 0, 1), help: 'On: the element follows the voice\'s micro tuning.' }), p(`${k}out`, 'Output', 'Mix', at + 8, { options: list(OUTPUTS), ...bits(at + 8, 1, 2) }),
    ...sends(k, 'Effect sends', at + 9, at + 10), p(`${k}svel`, 'Velocity Sens', 'Effect sends', at + 11, seven(at + 11)), p(`${k}sscl`, 'Key Scaling', 'Effect sends', at + 12, seven(at + 12)),
    p(`${k}nlo`, 'Note Limit Low', 'Limits', at + 3, NOTE), p(`${k}nhi`, 'Note Limit High', 'Limits', at + 4, NOTE), p(`${k}vlo`, 'Velocity Limit Low', 'Limits', at + 5, { min: 1, max: 127 }), p(`${k}vhi`, 'Velocity Limit High', 'Limits', at + 6, { min: 1, max: 127 }),
  ]);
}
/** An operator's frequency as the unit shows it: a ratio, or Hz with the fixed frequency on. */
export function operatorTune(d, at) {
  const c = d[at + 0x25], f = d[at + 0x26];
  if (!(d[at + 0x18] & 1)) return `x ${((c || 0.5) * (1 + f / 100)).toFixed(c ? 2 : 3)}`;
  const hz = c ? 10 ** (Math.min(c, 4) - 1 + f * 0.0099955) : D.SLOW[f];
  return `${Number(hz.toPrecision(4))} Hz`;
}
function afm(e) {
  const at = afmAt(e), c = at + COMMON5, k = `a${e + 1}_`, on = (d) => kinds(d)[e] === 'F';
  const operator = (op) => {
    const o = opAt(e, op), q = (x, label, group, i, more) => p(`${k}${op}${x}`, label, group, o + i, more), fixed = (d) => d[o + 0x18] & 1;
    return only(on, `op${e + 1}_${op}`, [
      q('lev', 'Output Level', 'Output', 0x1b, upTo(127)), q('wave', 'Waveform', 'Oscillator', 0x17, { bias: -1, min: 1, max: 16, control: 'list' }),
      q('fix', 'Frequency Mode', 'Oscillator', 0x18, { options: list(['ratio', 'fixed']), ...bits(o + 0x18, 0, 1), relayout: true }),
      q('crs', 'Coarse', 'Oscillator', 0x25, { ...upTo(31), relayout: true, dynamic: (d) => (fixed(d) ? { max: 4, format: (v) => (v ? `${10 ** (Math.min(v, 4) - 1)} Hz` : '0 - 1 Hz') } : { max: 31, format: (v) => (v ? `x ${v}` : 'x 0.5') }) }), q('fine', 'Fine', 'Oscillator', 0x26, { ...upTo(99), dynamic: (d) => ({ format: (v) => { const t = Uint8Array.from(d.subarray(o, o + OP_SIZE)); t[0x26] = v; return `${v} (${operatorTune(t, 0)})`; } }) }),
      q('det', 'Detune', 'Oscillator', 0x1a, sized(o + 0x1a, 15, 16)), q('sync', 'Phase Sync', 'Oscillator', 0x19, { ...SWITCH, ...bits(o + 0x19, 7, 1), relayout: true, help: 'On: the wave starts at the Phase with every note.' }), q('ph', 'Phase', 'Oscillator', 0x19, { ...upTo(127), ...bits(o + 0x19, 0, 7) }),
      ...[0, 1].flatMap((n) => [
        q(`in${n + 1}`, `Input ${n + 1}`, 'Modulation inputs', 0x13, { ...bits(o + 0x13, 4 * n, 4), options: list(['off']), control: 'list', relayout: true, dynamic: (d) => {
          const own = inputOf(D.ALGORITHM_BYTES[d[c]]?.[6 - op][0] ?? 0, n), now = inputOf(d[o + 0x13], n);
          const values = own ? [now] : [...new Set([0, 2, 6, 7, 8, 10, now])];
          return { options: values.map((v) => [v, inputText(d, e, op, v)]), help: own ? 'Set by the algorithm.' : 'Free in this algorithm.', readOnly: !!own };
        } }),
        q(`il${n + 1}`, `Input ${n + 1} Level`, 'Modulation inputs', 0x15, { ...upTo(7), ...bits(o + 0x15, 3 * n, 3), dynamic: (d) => (inputOf(d[o + 0x13], n) ? {} : { hidden: true }) }),
      ]),
      ...['1', '2', '3', '4'].map((x, i) => q(`r${x}`, `Rate ${x}`, 'Amplitude EG', i, RATE)), q('rr1', 'Release Rate 1', 'Amplitude EG', 4, RATE), q('rr2', 'Release Rate 2', 'Amplitude EG', 5, RATE),
      q('l0', 'Level 0', 'Amplitude EG', 14, RATE), ...['1', '2', '3', '4'].map((x, i) => q(`l${x}`, `Level ${x}`, 'Amplitude EG', 6 + i, RATE)), q('rl1', 'Release Level 1', 'Amplitude EG', 10, RATE), q('rl2', 'Release Level 2', 'Amplitude EG', 11, RATE),
      q('ht', 'Hold Time', 'Amplitude EG', 13, { ...HOLD(o + 13), help: 'Before the first stage.' }), q('slp', 'Loop Point', 'Amplitude EG', 12, { options: list(['stage 1', 'stage 2', 'stage 3', 'stage 4']), help: 'Held notes go back to this stage; stage 4: no loop.' }), q('rs', 'Rate Scaling', 'Amplitude EG', 15, seven(o + 15)),
      ...scaling(`${k}${op}`, 'Level scaling', o + 0x1c, o + 0x20),
      q('vel', 'Velocity', 'Sensitivity', 17, seven(o + 17)), q('vr', 'Velocity to Rate', 'Sensitivity', 0x24, SWITCH), q('ams', 'Amplitude Mod', 'Sensitivity', 16, upTo(7)), q('pms', 'Pitch Mod', 'Sensitivity', 0x18, { ...upTo(7), ...bits(o + 0x18, 4, 3) }), q('peg', 'Pitch EG', 'Sensitivity', 0x18, { ...SWITCH, ...bits(o + 0x18, 1, 1) }),
    ]);
  };
  const q = (x, label, group, i, more) => p(`${k}${x}`, label, group, c + i, more);
  return [
    ...only(on, `el${e + 1}`, [
      q('alg', 'Algorithm', `Element ${e + 1} algorithm`, 0, { options: range(0, 44, (v) => String(v + 1)), control: 'list', relayout: true, set: (d, v) => setAlgorithm(d, e, v) }),
      ...[1, 2, 3].map((n) => p(`${k}fb${n}`, `Feedback ${n} from`, `Element ${e + 1} algorithm`, at + 0x14, { options: range(1, 6, (v) => `OP${v}`), control: 'list', relayout: true, get: (d) => feedbackFrom(d, e, n), set: (d, v) => setFeedback(d, e, n, v), help: 'Select where it goes at the operators\' inputs.',
        dynamic: (d) => (fixedFeedback(d[c], n) ? { options: [[feedbackFrom(d, e, n), feedbackFrom(d, e, n) ? `OP${feedbackFrom(d, e, n)}` : 'none']], readOnly: true, help: 'Fixed in this algorithm.' } : { options: [...(feedbackFrom(d, e, n) ? [] : [[0, 'none']]), ...[1, 2, 3, 4, 5, 6].filter((op) => { const x = d[opAt(e, op) + 0x14] & 3; return !x || x === n; }).map((op) => [op, `OP${op}`])] }) })),
      ...pitchEg(k, c, 5, 1, [q('prng', 'Range', 'Pitch EG', 10, { options: [...PEG_RANGE, [0, '8 octaves']] }), q('prs', 'Rate Scaling', 'Pitch EG', 11, seven(c + 11)), q('pvel', 'Velocity', 'Pitch EG', 12, { ...SWITCH, help: 'Which operators follow it: Pitch EG on each operator.' })]),
      q('lwave', 'Wave', 'LFO', 18, { options: list(LFO_WAVES) }), q('lspd', 'Speed', 'LFO', 13, upTo(99)), q('ldly', 'Delay', 'LFO', 14, upTo(99)), q('lph', 'Phase', 'LFO', 19, upTo(99)), q('lpm', 'Pitch Mod Depth', 'LFO', 15, upTo(127)), q('lam', 'Amplitude Mod Depth', 'LFO', 16, upTo(127)), q('lfm', 'Filter Mod Depth', 'LFO', 17, upTo(127, { help: 'For a filter whose Control is LFO.' })),
      q('swave', 'Wave', 'Sub LFO', 21, { options: list(['triangle', 'saw down', 'square', 'sample & hold']) }), q('sspd', 'Speed', 'Sub LFO', 22, upTo(127)), q('smode', 'Mode', 'Sub LFO', 23, { options: list(['delay', 'decay']), help: 'delay: comes in after the Time. decay: fades out over it.' }), q('stime', 'Time', 'Sub LFO', 24, upTo(99)), q('spm', 'Pitch Mod Depth', 'Sub LFO', 25, upTo(127)),
    ]),
    ...[1, 2, 3, 4, 5, 6].flatMap(operator), ...only(on, `fl${e + 1}`, filters(k, at + FILTER)),
  ];
}
function awm(e) {
  const at = awmAt(e), k = `w${e + 1}_`, on = (d) => kinds(d)[e] === 'W', q = (x, label, group, o, more) => p(`${k}${x}`, label, group, at + o, more);
  return [
    ...only(on, `el${e + 1}`, [
      q('bank', 'Wave Source', 'Wave', 0, waveSource(at, [[2, 'AFM']])), q('wave', 'Wave', 'Wave', 1, WAVE(at)), q('fix', 'Frequency Mode', 'Wave', 2, { options: list(['normal', 'fixed']), relayout: true, help: 'fixed: every key plays the note selected here.' }),
      q('note', 'Fixed Note', 'Wave', 3, { ...NOTE, dynamic: (d) => (d[at + 2] ? {} : { hidden: true }) }), q('tune', 'Fine Tune', 'Wave', 4, SIGNED),
      q('amode', 'Mode', 'Amplitude EG', 0x4f, { options: list(['attack', 'hold']), relayout: true, help: 'hold: starts at full level for the Hold Time, without an attack.' }),
      q('ar1', 'Rate 1', 'Amplitude EG', 0x50, { ...RATE, get: (d) => (d[at + 0x4f] ? 63 - d[at + 0x50] : d[at + 0x50]), set: (d, v) => { d[at + 0x50] = d[at + 0x4f] ? 63 - v : v; }, dynamic: (d) => ({ label: d[at + 0x4f] ? 'Hold Time' : 'Rate 1' }) }),
      q('ar2', 'Rate 2', 'Amplitude EG', 0x51, RATE), q('al2', 'Level 2', 'Amplitude EG', 0x55, RATE), q('ar3', 'Rate 3', 'Amplitude EG', 0x52, RATE), q('al3', 'Level 3', 'Amplitude EG', 0x56, RATE), q('ar4', 'Rate 4', 'Amplitude EG', 0x53, RATE), q('arr', 'Release Rate', 'Amplitude EG', 0x54, RATE), q('ars', 'Rate Scaling', 'Amplitude EG', 0x57, seven(at + 0x57)),
      ...scaling(k, 'Level scaling', at + 0x58, at + 0x5c),
      q('avel', 'Velocity', 'Sensitivity', 0x60, seven(at + 0x60)), q('avr', 'Velocity to Rate', 'Sensitivity', 0x61, SWITCH), q('ams', 'Amplitude Mod', 'Sensitivity', 0x62, seven(at + 0x62)), q('pms', 'Pitch Mod', 'Sensitivity', 5, upTo(7)),
      q('lwave', 'Wave', 'LFO', 0x17, { options: list(LFO_WAVES) }), q('lspd', 'Speed', 'LFO', 0x12, upTo(99)), q('ldly', 'Delay', 'LFO', 0x13, upTo(99)), q('lph', 'Phase', 'LFO', 0x18, upTo(99)), q('lpm', 'Pitch Mod Depth', 'LFO', 0x14, upTo(127)), q('lam', 'Amplitude Mod Depth', 'LFO', 0x15, upTo(127)), q('lfm', 'Filter Mod Depth', 'LFO', 0x16, upTo(127, { help: 'For a filter whose Control is LFO.' })),
      ...pitchEg(k, at, 0x0a, 6, [q('prng', 'Range', 'Pitch EG', 0x0f, { options: PEG_RANGE }), q('prs', 'Rate Scaling', 'Pitch EG', 0x10, seven(at + 0x10)), q('pvel', 'Velocity', 'Pitch EG', 0x11, SWITCH)]),
    ]),
    ...only(on, `fl${e + 1}`, filters(k, at + AWM_FILTER)),
  ];
}
const inSection = (section, params) => params.map((x) => ({ ...x, section }));
export const CONTROL_ROWS = [['Pitch Mod', 0x4b], ['Amplitude Mod', 0x4d], ['Filter Mod', 0x4f], ['Pan LFO', 0x51], ['Cutoff', 0x53], ['Pan Bias', 0x55], ['EG Bias', 0x57], ['Volume', 0x59]];
const MODE_NAMES = ['1 AFM, mono', '2 AFM, mono', '4 AFM, mono', '1 AFM', '2 AFM', '1 AWM', '2 AWM', '4 AWM', '1 AFM + 1 AWM', '2 AFM + 2 AWM'];
const controlRows = (rows) => rows.flatMap(([name, at]) => [p(`c${at}`, `${name} Controller`, 'Controllers', at, CONTROLLER), p(`c${at}r`, name === 'Volume' ? 'Volume Minimum' : `${name} Depth`, 'Controllers', at + 1, upTo(127))]);
const VOLUME = p('volume', 'Total Volume', 'Voice', 0x60, upTo(127));
export const VOICE_PARAMS = [
  ...inSection('voice', [
    p('mode', 'Elements', 'Voice', MODE, { options: list(MODE_NAMES), relayout: true, help: 'AFM: frequency modulation with six operators. AWM: sampled waves.' }), VOLUME, p('tuning', 'Micro Tuning', 'Voice', 0x5b, { options: tuningChoices(null), control: 'list', dynamic: (_d, ctx) => ({ options: tuningChoices(ctx) }), help: 'For the elements with Micro Tuning on.' }), p('random', 'Random Pitch', 'Voice', 0x5c, upTo(7)),
    p('pmode', 'Portamento', 'Voice', 0x5d, { options: list(['fingered', 'full time']), dynamic: (d) => (d[MODE] < 3 ? {} : { hidden: true }) }), p('ptime', 'Portamento Time', 'Voice', 0x5e, upTo(127, { help: 'For AFM elements only.', dynamic: (d) => (kinds(d).includes('F') ? {} : { hidden: true }) })),
    p('bend', 'Pitch Bend Range', 'Voice', 0x49, upTo(12)), p('atb', 'Aftertouch Pitch Bend', 'Voice', 0x4a, sized(0x4a, 12, 16)),
    p('zone', 'Aftertouch Zone', 'Voice', 0x63, { options: list(['all', 'top note', 'bottom note', 'split, high', 'split, low']), relayout: true }), p('split', 'Split Point', 'Voice', 0x64, { ...NOTE, dynamic: (d) => (d[0x63] > 2 ? {} : { hidden: true }) }), ...controlRows(CONTROL_ROWS),
  ]),
  ...effectParams(EFFECT, 'fx'), ...[0, 1, 2, 3].flatMap((e) => [...mix(e), ...afm(e), ...awm(e)]),
];
export const VOICE_SECTIONS = [['voice', 'Voice'], ['fx', 'Effects'], ...[1, 2, 3, 4].flatMap((n) => [[`el${n}`, `Element ${n}`], ...[1, 2, 3, 4, 5, 6].map((o) => [`op${n}_${o}`, `Element ${n} OP${o}`]), [`fl${n}`, `Element ${n} filters`]])].map(([k, label]) => ({ key: k, label }));

// ---- drum sets
const PAN_KEY = { bias: 31, min: -31, max: 31, format: panText };
const KEY_NOTES = Array.from({ length: KEYS }, (_, i) => i).sort((a, b) => keyNote(a) - keyNote(b));
export const DRUM_PARAMS = [
  ...inSection('set', [{ ...VOLUME, group: 'Drum set' }, ...controlRows(CONTROL_ROWS.slice(-1))]), ...effectParams(EFFECT, 'fx'),
  ...inSection('keys', KEY_NOTES.flatMap((i) => {
    const at = KEY_AT + KEY_SIZE * i, n = keyNote(i), g = noteName(n);
    return [
      p(`out${n}`, 'Output', g, at, { options: list(OUTPUTS), ...bits(at, 0, 2) }), p(`bank${n}`, 'Wave Source', g, at + 1, waveSource(at + 1)), p(`wave${n}`, 'Wave', g, at + 2, { ...WAVE(at + 1), relayout: true }),
      p(`vol${n}`, 'Level', g, at + 3, upTo(127)), p(`tune${n}`, 'Fine Tune', g, at + 4, SIGNED), p(`shift${n}`, 'Note Shift', g, at + 5, { ...SIGNED, min: -48, max: 36 }), p(`pan${n}`, 'Pan', g, at + 6, PAN_KEY),
      ...sends(`k${n}`, g, at + 7, at + 8), p(`svel${n}`, 'Send Velocity Sens', g, at + 9, seven(at + 9)), p(`alt${n}`, 'Alternate', g, at, { ...SWITCH, ...bits(at, 6, 1), help: 'Keys with it on cut each other off (closed and open hi-hat).' }),
    ];
  })),
];
export const DRUM_SECTIONS = [{ key: 'keys', label: 'Keys' }, { key: 'set', label: 'Set' }, { key: 'fx', label: 'Effects' }];
/** The keys of a drum set as the page's table. */
export const drumKit = () => {
  const by = new Map(DRUM_PARAMS.map((x) => [x.key, x])), sendKey = (c, n) => `k${n}${c}`;
  return {
    section: 'keys', label: 'Keys E0 - G6', octave: -2,
    maps: (d) => [{ key: 'set', label: nameOf(d), kit: { label: nameOf(d), notes: KEY_NOTES.filter((i) => d[KEY_AT + KEY_SIZE * i] & 3).map((i) => ({ note: keyNote(i), label: waveText(d[KEY_AT + KEY_SIZE * i + 1], d[KEY_AT + KEY_SIZE * i + 2]).replace(/^\d+ /, '') })) } }],
    columns: [['out', 'Output'], ['bank', 'Source'], ['wave', 'Wave'], ['vol', 'Level'], ['tune', 'Tune'], ['shift', 'Shift'], ['pan', 'Pan'], ['s1', 'Send 1'], ['s2', 'Send 2'], ['s3', 'Send 3'], ['s4', 'Send 4'], ['sl', 'Send Level'], ['svel', 'Send Velocity'], ['alt', 'Alternate']].map(([k, label]) => ({ key: k, label, ...(k === 'out' ? { dims: true } : {}) })),
    param: (_m, c, note) => by.get(/^s[1-4l]$/.test(c) ? sendKey(c, note) : `${c}${note}`),
    channel: (_m, g) => g.ctx.channel,
  };
};

// ---- multis
export const BANKS = [[0, 'Internal'], [1, 'Preset 1'], [2, 'Preset 2']];
export const voiceNumber = (bank, i) => `${['I', 'P1-', 'P2-'][bank]}${'ABCD'[i >> 4]}${String((i & 15) + 1).padStart(2, '0')}`;
const voiceChoices = (bank, ctx) => programChoices(ctx, { count: 64, label: (v) => voiceNumber(bank, v), names: { get: (k) => { const v = Number(k.split(':')[1]); return bank ? D.PRESET_VOICES[bank - 1]?.[v] : ctx?.names?.voice?.get?.(`0:${v}`) ?? ctx?.names?.drum?.get?.(`0:${v - 48}`); } } });
export const PART_ON = 0x40;
export const MULTI_PARAMS = [
  ...effectParams(MULTI_FX, 'fx'),
  ...Array.from({ length: 16 }, (_, n) => {
    const at = PART_AT + PART_SIZE * n, g = `Channel ${n + 1}`, on = (d) => !!(d[at] & PART_ON);
    return [
      p('on', 'On', g, at, { ...SWITCH, ...bits(at, 6, 1), relayout: true }), p('bank', 'Bank', g, at + 1, { options: BANKS, relayout: true }), p('voice', 'Voice', g, at + 2, { options: voiceChoices(0, null), control: 'list', dynamic: (d, ctx) => ({ options: voiceChoices(d[at + 1], ctx) }) }),
      p('vol', 'Volume', g, at + 3, upTo(127)), p('tune', 'Tune', g, at + 4, SIGNED), p('shift', 'Note Shift', g, at + 5, SIGNED), p('pan', 'Pan', g, at + 6, { bias: 32, min: -32, max: 31, format: (v) => (v === -32 ? 'voice' : panText(v)), help: 'voice: as each voice has it.' }),
      p('out', 'Output', g, at, { options: list(OUTPUTS), ...bits(at, 0, 2) }), p('src', 'Sends from', g, at + 7, { options: list(['voice', 'multi']), relayout: true, help: 'voice: the voice\'s own effect sends. multi: the ones here.' }),
      ...sends('', g, at + 8, at + 9).map((x) => ({ ...x, dynamic: (d) => (d[at + 7] ? {} : { hidden: true }) })),
    ].map((x) => ({ ...x, key: `p${n + 1}_${x.key}`, section: `p${n + 1}`, dynamic: x.key === 'on' ? undefined : (d, ctx) => (on(d) ? x.dynamic?.(d, ctx) ?? {} : { hidden: true }) }));
  }).flat(),
];
export const MULTI_SECTIONS = [{ key: 'fx', label: 'Effects' }, ...Array.from({ length: 16 }, (_, n) => ({ key: `p${n + 1}`, label: `Channel ${n + 1}` }))];

// ---- pan tables, micro tunings, system
const PAN_LEVEL = { bias: 32, min: -32, max: 31, format: panText };
export const PAN_PARAMS = [
  p('source', 'Moved by', 'Pan', 0, { options: list(['velocity', 'note number', 'LFO']) }), p('depth', 'Depth', 'Pan', 1, upTo(127)),
  p('ht', 'Hold Time', 'Pan EG', 2, { ...HOLD(2), help: 'Before the first stage.' }), ...['1', '2', '3', '4'].map((x, i) => p(`r${x}`, `Rate ${x}`, 'Pan EG', 3 + i, RATE)), p('rr1', 'Release Rate 1', 'Pan EG', 7, RATE), p('rr2', 'Release Rate 2', 'Pan EG', 8, RATE),
  ...['0', '1', '2', '3', '4'].map((x, i) => p(`l${x}`, `Level ${x}`, 'Pan EG', 9 + i, PAN_LEVEL)), p('rl1', 'Release Level 1', 'Pan EG', 14, PAN_LEVEL), p('rl2', 'Release Level 2', 'Pan EG', 15, PAN_LEVEL), p('slp', 'Loop Point', 'Pan EG', 16, { options: list(['stage 1', 'stage 2', 'stage 3', 'stage 4']), help: 'Held notes go back to this stage; stage 4: no loop.' }),
];
export const PAN_NAME = 17, TUNING_NAME = 256;
const TUNING_TOP = 10794, tuneBase = (n) => Math.round(((n - 1) * 1024) / 12);
export const tuneNote = (v) => Math.min(127, Math.round((v * 12) / 1024) + 1);
export const TUNING_PARAMS = Array.from({ length: 128 }, (_, i) => {
  const w = word(2 * i), section = `o${Math.floor(i / 12)}`, clip = (v) => Math.max(0, Math.min(TUNING_TOP, v));
  return [
    p(`n${i}`, `${noteName(i)} plays`, `Octave ${Math.floor(i / 12) - 2}`, 2 * i, { options: range(1, 127, noteName), control: 'list', relayout: true, get: (d) => tuneNote(w.get(d)), set: (d, v) => { const now = w.get(d); w.set(d, clip(tuneBase(v) + now - tuneBase(tuneNote(now)))); } }),
    p(`f${i}`, `${noteName(i)} fine`, `Octave ${Math.floor(i / 12) - 2}`, 2 * i, { min: -43, max: 43, format: (v) => `${plus(v)} (${plus(Math.round(v * 11.72) / 10)} cents)`, get: (d) => w.get(d) - tuneBase(tuneNote(w.get(d))), set: (d, v) => { w.set(d, clip(tuneBase(tuneNote(w.get(d))) + v)); } }),
  ].map((x) => ({ ...x, section }));
}).flat();
export const TUNING_SECTIONS = Array.from({ length: 11 }, (_, i) => ({ key: `o${i}`, label: `Octave ${i - 2}` }));

const CHANNELS = range(0, 15, (v) => String(v + 1));
export const DEVICE_AT = 0x32, PROTECT_AT = 0x34, PROGRAM_AT = 0x35;
export const systemParams = (tg) => [
  p('tune', 'Fine Tuning', 'Unit', 0x29, SIGNED), p('trans', 'Note Shift', 'Unit', 0x28, SIGNED), p('fixv', 'Fixed Velocity', 'Unit', 0x2a, upTo(127, { format: (v) => (v ? String(v) : 'off') })), p('curve', 'Velocity Curve', 'Unit', 0x2b, { options: list(['normal', 'soft 1', 'soft 2', 'easy', 'wide', 'hard', 'cross 1', 'cross 2']) }),
  ...(tg ? [] : [p('wheel', 'Assignable Wheel', 'Unit', 0x2c, controller(120))]), p('foot', 'Assignable Foot Switch', 'Unit', 0x2d, controller(120)), p('hold', 'Controller Hold', 'Unit', 0x38, SWITCH), p('confirm', 'Edit Confirm', 'Unit', 0x2e, { ...SWITCH, help: 'On: the unit asks before an edited voice is left.' }),
  p('rx', 'Voice Receive Channel', 'MIDI', 0x30, { options: [...CHANNELS, [16, 'omni']], help: 'A multi listens to all 16 channels.' }), p('notes', 'Receive Notes', 'MIDI', 0x33, { options: list(['all', 'odd', 'even']), help: 'odd and even: two units share the notes.' }),
  ...(tg ? [] : [p('tx', 'Keyboard Channel', 'MIDI', 0x2f, { options: CHANNELS }), p('local', 'Local', 'MIDI', 0x31, SWITCH)]),
  p('prog', 'Program Change', 'MIDI', PROGRAM_AT, SWITCH), p('protect', 'Bulk Protect', 'MIDI', PROTECT_AT, { ...SWITCH, help: 'On: dumps are not taken into memory. Store switches it off.' }),
  ...(tg ? [] : [p('pattern', 'Pattern Protect', 'MIDI', 0x37, SWITCH)]),
  p('dev', 'Device Number', 'MIDI', DEVICE_AT, { options: [[0, 'off'], ...range(1, 16), [17, 'all']], readOnly: true, help: 'Set on the unit: with another number it stops answering this editor.' }),
];

// ------------------------------------------------------------------ what a changed setting sends
const at1 = (kind) => (d, ctx, at) => byteMsg(ctx, kind, d, at);
const fxMsgs = (d, ctx, kind, n) => { const b = fxBase(kind) + FX_AT[n], one = at1(kind); return [one(d, ctx, b), ...Array.from({ length: 10 }, (_, i) => one(d, ctx, b + 1 + 2 * i))]; };
const fxType = (key) => /^fx([12])type$/.exec(key)?.[1];
export function sendVoiceParam(x, _v, d, ctx) {
  const one = at1('voice'), n = fxType(x.key);
  if (n) return fxMsgs(d, ctx, 'voice', n - 1);
  if (/^a\d_fb\d$/.test(x.key)) { // the unit takes a pair: the operator it leaves, then the one it goes to; which one it left isn't known here
    const e = Number(x.key[1]) - 1, to = feedbackFrom(d, e, Number(x.key[5])), at = (op) => opAt(e, op) + 0x14;
    return to ? [1, 2, 3, 4, 5, 6].filter((op) => !(d[at(op)] & 3)).flatMap((op) => [one(d, ctx, at(op)), one(d, ctx, at(to))]) : null;
  }
  return /^w\d_bank$/.test(x.key) ? [0, 1].map((i) => one(d, ctx, x.offset + i)) : one(d, ctx, x.offset);
}
export function sendDrumParam(x, _v, d, ctx) {
  const one = at1('drum'), n = fxType(x.key);
  return n ? fxMsgs(d, ctx, 'drum', n - 1) : /^bank/.test(x.key) ? [0, 1].map((i) => one(d, ctx, x.offset + i)) : one(d, ctx, x.offset);
}
/** A part that is off takes no settings: they stay on the page and all go when it is switched on. */
export function sendMultiParam(x, _v, d, ctx) {
  const one = at1('multi'), n = fxType(x.key);
  if (n) return fxMsgs(d, ctx, 'multi', n - 1);
  if (x.offset < PART_AT) return one(d, ctx, x.offset);
  const from = x.offset - ((x.offset - PART_AT) % PART_SIZE), on = /_on$/.test(x.key);
  return !(d[from] & PART_ON) ? (on ? one(d, ctx, from) : null) : on ? Array.from({ length: PART_SIZE }, (_, i) => one(d, ctx, from + i)) : one(d, ctx, x.offset);
}
export const sendSystemParam = (x, _v, d, ctx) => change(ctx, 0x0f, 0, x.offset, d[x.offset]);
export const panMsg = (ctx, no, d, at) => change(ctx, 0x0a, no, at, d[at]);
export const tuningMsg = (ctx, no, d, at) => change(ctx, 0x0b, no, at, at < TUNING_NAME ? word(at & ~1).get(d) : d[at]);
export const protectOff = (ctx) => change(ctx, 0x0f, 0, PROTECT_AT, 0);
/** The system settings as they may be sent: with the unit's own device number, the protection off. */
export function systemToSend(d, ctx) {
  const own = ctx?.data?.system, out = Uint8Array.from(d);
  out[DEVICE_AT] = own?.length === SYSTEM_SIZE ? own[DEVICE_AT] : dev(ctx) + 1;
  out[PROTECT_AT] = 0;
  return out;
}

// ------------------------------------------------------------------ names, start contents
const clean = (c) => (c >= 32 && c < 127 ? c : 32);
/** at: 1 in a voice and a drum set, 0 in a multi. */
export const nameOf = (d, at = 1, n = NAME_LEN) => String.fromCharCode(...Array.from(d.subarray(at, at + n), clean)).trimEnd();
export const setName = (d, s, at = 1, n = NAME_LEN) => { for (let i = 0; i < n; i++) d[at + i] = clean(String(s ?? '').charCodeAt(i)); return d; };
export const changedAt = (d, before, at, n) => Array.from({ length: n }, (_, i) => at + i).filter((i) => d[i] !== before?.[i]);

const FX_START = (d, base) => { d[base] = 2; d[base + 1] = 0; d[base + 0x18] = 32; effectStart(d, base, 0); effectStart(d, base, 1); d.set([80, 80], base + 0x16); d.set([80, 80], base + 0x2d); d.set([100, 35, 35, 0, 0, 0, 99, 0, 0, 0, 99, 0, 30, 0, 100], base + 0x2f); };
function filterStart(d, at) { for (const f of [at, at + 25]) { d.set([0, 127, 0, 63, 63, 63, 63, 63, 63], f); d.fill(64, f + 9, f + 0x10); d.set([0, 24, 48, 72, 96, 128, 128, 128, 128], f + 0x10); } d.set([0, 0, 0], at + 50); }
export function elementInit(d, e) {
  d.set([e ? 100 : 127, 0, 64, 0, 127, 1, 127, 32, 6, 3, 100, 0, 0], mixAt(e));
  const a = afmAt(e), w = awmAt(e);
  for (let op = 1; op <= 6; op++) {
    const o = opAt(e, op);
    d.set([63, 40, 30, 20, 45, 45, 63, 58, 50, op === 1 ? 40 : 0, 0, 0, 3, 63, 0, 0, 0, 2, 0], o);
    d.set([0, 0, 0x3f, 0, 0, 0x32, 0, 0, op === 1 ? 110 : 0, 24, 48, 72, 96, 128, 128, 128, 128, 0, 1, 0], o + 0x13);
  }
  setAlgorithm(d, e, 0);
  d.set([63, 63, 63, 63, 64, 64, 64, 64, 64, 2, 0, 0, 60, 0, 0, 0, 0, 0, 0, 0, 0, 60, 0, 0, 0], a + COMMON5 + 1);
  filterStart(d, a + FILTER);
  d.set([0, 0, 0, 60, 64, 3, 63, 63, 63, 63, 64, 64, 64, 64, 64, 2, 0, 0, 60, 0, 0, 0, 0, 0, 0, 0], w);
  filterStart(d, w + AWM_FILTER);
  d.set([0, 63, 40, 30, 0, 45, 63, 63, 0, 24, 48, 72, 96, 128, 128, 128, 128, 3, 0, 0], w + 0x4f);
}
const start = (size) => { const d = new Uint8Array(size); setName(d, 'Init'); FX_START(d, EFFECT); d.set([2, 0, 1, 20, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 7, 0, 2, 0, 0, 0, 0, 127, 0, 0, 0, 60], 0x49); return d; };
export function voiceInit() { const d = start(VOICE_SIZE); d[MODE] = 3; for (let e = 0; e < 4; e++) elementInit(d, e); return d; }
export function drumInit() {
  const d = start(DRUM_SIZE), at = {};
  d[MODE] = DRUM_MODE;
  d.fill(0, 0x49, 0x59);
  // plain waves of our choice where General MIDI has them: [wave, note shift]
  for (const [name, list] of DRUM_START) for (const [n, shift] of list) at[n] = [D.WAVES.indexOf(name), shift];
  for (let i = 0; i < KEYS; i++) { const n = keyNote(i), w = at[n]; d.set([w ? 3 | ([42, 44, 46].includes(n) ? 0x40 : 0) : 0, 0, w?.[0] ?? 0, 100, 64, 64 + (w?.[1] ?? 0), 31, 3, 40, 0], KEY_AT + KEY_SIZE * i); }
  return d;
}
const one = (name, ...notes) => [name, notes.map((n) => [n, 0])];
const DRUM_START = [one('BD 1', 36), one('BD 2', 35), one('SD side', 37), one('SD 1', 38), one('SD 2', 40), one('Claps 1', 39), one('HH light', 42), one('HH foot', 44), one('HH open', 46), one('Crash', 49, 57), one('Ride', 51, 59), one('Tambrn', 54), one('Cowbell1', 56), ['Tom 1', [[41, -8], [43, -6], [45, -4], [47, -2], [48, 0], [50, 2]]], one('Cga Hi', 63), one('Cga Lo', 64), one('Cabasa', 69), one('Maracas', 70), one('Guiro 1', 73), one('Clave', 75)];
export function multiInit() {
  const d = new Uint8Array(MULTI_SIZE);
  setName(d, 'Init', 0, MULTI_NAME); FX_START(d, MULTI_FX);
  for (let n = 0; n < 16; n++) d.set([n ? 3 : 0x43, 0, 0, 127, 64, 64, 0, 0, 3, 100], PART_AT + PART_SIZE * n);
  return d;
}
export function panInit() { const d = new Uint8Array(PAN_SIZE); d.set([0, 0, 63, 63, 63, 63, 63, 63, 63, 32, 32, 32, 32, 32, 32, 32, 3]); return setName(d, 'Init', PAN_NAME); }
export function tuningInit() { const d = new Uint8Array(TUNING_SIZE); for (let i = 0; i < 128; i++) word(2 * i).set(d, Math.max(0, tuneBase(i))); return setName(d, 'Init', TUNING_NAME); }
export function systemInit() { const d = new Uint8Array(SYSTEM_SIZE); d.fill(32, 0, 40); d.set([64, 64, 0, 0, 1, 64, 0, 0, 16, 1, 1, 0, 0, 1, 0, 1, 0], 0x28); return d; }

/** ms from the start of a message until the unit is ready for the next (measured with its OS). */
export function gapAfter(b) {
  if ((b[0] & 0xf0) === 0xc0) return 60;
  if (b[0] !== 0xf0 || b[1] !== YAMAHA) return 0;
  const wire = Math.ceil(b.length * 0.32), kind = b[2] & 0xf0;
  if (kind === 0x20) return 30;
  if (kind === 0x10) return b[4] === 0x0d ? 60 : b[4] === 8 ? (b[7] === 0x20 ? 130 : 40) : wire + 6;
  return wire + (b[30] !== EDIT ? 120 : b[10] === 0x38 ? 250 : 550);
}
