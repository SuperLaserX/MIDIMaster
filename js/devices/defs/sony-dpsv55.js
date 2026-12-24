// Sony DPS-V55 (multi effect processor, OS 1.02): the editor from its EPROM (docs/devices/sony-dpsv55.md). Every parameter, range and
// value text is what the unit's own OS shows (sony-dpsv55-fw.js, written by tools/sony/dpsv55/v55_fw.mjs); all of it is checked against
// that OS in an emulator (tools/sony/dpsv55/check_v55.mjs). Names of the effects and what the parameters do: Sony's parameter guide.
//   program   what the unit plays: one or two effects, how they are connected, the master level, the name. Changes are heard at once
//   system    channel, omni, OUT/THRU, BYPASS key, tap mode, the 128 program changes: sent whole

import { emptyReport } from '../../core/mainlib/common.js';
import { programChoices } from '../generic/program-list.js';
import { hashBytes, tidy as tidyReport } from './translate-helpers.js';
import * as FW from './sony-dpsv55-fw.js';
import { needsUnit } from './unit-presets.js';
import { signed, amount, parseText } from './sony-values.js';
import { range, list, cap, clampTo, nearestOf, knob, ON } from './sony-dps-kit.js';

export const { FIRMWARE, PARAMS } = FW;
export const SIZE = 48, BANK = 100, ROM = 200, USERS = 200;
const FAMILY = 'sony-dpsv55', NAME = 1, CHARS = 12, TYPE = [13, 14], LEVEL = 15, VALUES = [16, 32], FIRST = [1, 10], LAST = 45, SINGLE = 9;
/** Texts of every table: [first value, texts]. */
export const TEXTS = FW.TEXTS.map(([lo, t]) => [lo, t.flatMap((x) => {
  if (!Array.isArray(x)) return [x];
  const [before, first, step, n, dec, plus, after] = x;
  return range(0, n - 1).map((i) => { const v = first + i * step; return `${before}${v < 0 ? '-' : plus ? '+' : ''}${(Math.abs(v) / 10 ** dec).toFixed(dec)}${after}`; });
})]);
const TYPE_NAMES = ['', 'Plate Reverb 1', 'Hall Reverb 1', 'Room Reverb 1', '3 Dimension 1', 'Decca Chorus', 'Ensemble', 'Rotary Speaker', 'Vocoder', 'Doppler', 'Plate Reverb 2', 'Hall Reverb 2', 'Room Reverb 2', '3 Dimension 2', 'Early Reflection', 'Stereo Delay', 'Ping Pong Delay', 'Stereo Pitch Shifter', 'Reverse Shifter', 'Stereo Chorus', 'Stereo Flanger', 'Stereo Phaser', 'Stereo Panner', 'Haas Panner', 'Driver', '3 Band Equalizer', 'Amp Simulator', 'Limiter', 'Compressor', 'Exciter', 'Gate', 'Tremolo', 'Vibrato', 'Auto Wah', 'Pitch Roller', 'Vocal Canceler', 'Freeze', 'Reverb + Delay', 'Reverb + Chorus', 'Chorus + Delay', 'Chorus + Chorus', 'Chorus + Pitch', 'Pitch + Pitch', 'Pitch + Delay', 'Equalizer + Equalizer', 'Compressor + Compressor'];
/** The types by the unit's own number: {id, short, name, ids: parameter of each of the 8 places (0 none), init}. */
export const TYPES = new Map(FW.TYPES.map(([id, short, ids, init]) => [id, { id, short, name: TYPE_NAMES[id], ids, init }]));

// ------------------------------------------------------------------ messages
const CMD = { program: 0x10, askProgram: 0x11, system: 0x12, askSystem: 0x13, value: 0x20, ask: 0x21, load: 0x30 };
/** The places of kind 2, and the characters of the name behind them. */
const AT = { serial: 0, type: [1, 3], on: [2, 4], level: 5, name: 6 }, OTHERS = AT.name + CHARS, KINDS = ['Effect A', 'Effect B', 'program'];
const nib = (b) => Array.from(b).flatMap((v) => [v >> 4, v & 15]);
const nib16 = (v) => [(v >> 12) & 15, (v >> 8) & 15, (v >> 4) & 15, v & 15];
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
export const message = (ch, cmd, ...data) => [0xf0, 0x4c, ch & 15, 0x24, cmd, ...data, 0xf7];
/** Programs are counted from 0 here: 0-199 presets, 200-399 user memories. The unit's messages have banks of 100, numbers from 1. */
const place = (n) => [Math.floor(n / BANK), (n % BANK) + 1];
export const programRequest = (ch, n) => message(ch, CMD.askProgram, ...place(n));
export const programDump = (ch, n, d) => message(ch, CMD.program, ...place(n), ...nib(d.subarray(0, SIZE)));
export const recall = (ch, n) => message(ch, CMD.load, ...place(n));
export const valueMessage = (ch, kind, index, v) => message(ch, CMD.value, kind, index, ...nib16(v));
export const askValue = (ch, kind, index) => message(ch, CMD.ask, kind, index);
export const systemRequest = (ch) => message(ch, CMD.askSystem);
export const systemDump = (ch, d) => message(ch, CMD.system, ...d);
export const SYSTEM = 258; // switches, tap mode, 128 x bank and number

/** What a message of this unit says, or null. */
export function parse(raw) {
  const n = raw?.length;
  if (!(n > 5) || raw[0] !== 0xf0 || raw[1] !== 0x4c || raw[2] > 15 || raw[3] !== 0x24 || raw[n - 1] !== 0xf7) return null;
  const ch = raw[2], b = Array.from(raw).slice(5, -1), low = (from) => b.slice(from).every((v) => v < 16);
  if (b.some((v) => v > 127)) return null;
  const memory = (kind, more = {}) => (b[0] < 4 && b[1] >= 1 && b[1] <= BANK ? { kind, n: b[0] * BANK + b[1] - 1, ch, ...more } : null);
  const spot = (kind, more = {}) => (b[0] < 3 && b[1] < (b[0] === 2 ? OTHERS : 8) ? { kind, block: b[0], place: b[1], ch, ...more } : null);
  switch (raw[4]) {
    case CMD.value: return b.length === 6 && low(2) ? spot('value', { value: signed((b[2] << 12) | (b[3] << 8) | (b[4] << 4) | b[5], 16) }) : null;
    case CMD.ask: return b.length === 2 ? spot('request', { what: 'value' }) : null;
    case CMD.load: return b.length === 2 ? memory('load') : null;
    case CMD.askProgram: return b.length === 2 ? memory('request', { what: 'program' }) : null;
    case CMD.program: return b.length === 2 + 2 * SIZE && low(2) ? memory('program', { data: Uint8Array.from({ length: SIZE }, (_, i) => (b[2 + 2 * i] << 4) | b[3 + 2 * i]) }) : null;
    case CMD.askSystem: return b.length ? null : { kind: 'request', what: 'system', ch };
    case CMD.system: return b.length === SYSTEM ? { kind: 'system', data: Uint8Array.from(b), ch } : null;
    default: return null;
  }
}

// ------------------------------------------------------------------ the program
// The presets are in the unit: the editor has their names and reads one when it is opened.
const PRESET_NAMES = FW.PRESET_NAMES.split('|');
/** The demo unit's presets. of: the check against the unit's own OS puts the unit's here. */
export const demoRom = { of: null };
export const preset = (n) => Uint8Array.from((demoRom.of ?? demoPreset)(n));
/** A program of our own that stands for preset n: two effects as they start, or one that takes the whole unit. */
function demoPreset(n) {
  const d = start(n % 5 ? 10 + ((n * 7) % 36) : 1 + ((n / 5) % 9), 10 + ((n * 11 + 3) % 36));
  d[TYPE[0]] |= 64; d[TYPE[1]] |= 64; d[LEVEL] = ((n & 1) << 7) | (100 - (n % 4) * 5);
  return setName(d, PRESET_NAMES[n]);
}
/** The display's own signs at 5C, 7E and 7F. */
const SIGNS = new Map([[0x5c, '¥'], [0x7e, '→'], [0x7f, '←']]), CODES = new Map([...SIGNS].map(([c, t]) => [t, c]));
const LETTERS = [...new Set(FW.CHARS)].map((c) => SIGNS.get(c) ?? String.fromCharCode(c)).join('');
const charOf = (c) => SIGNS.get(c) ?? (c < 0x20 || c > 0x7f ? ' ' : String.fromCharCode(c));
export const nameText = (d) => Array.from(d.subarray(NAME, NAME + CHARS), charOf).join('').trimEnd();
export function setName(d, t) { const s = Array.from(String(t)); for (let i = 0; i < CHARS; i++) d[NAME + i] = CODES.get(s[i]) ?? (s[i] && LETTERS.includes(s[i]) ? s[i].charCodeAt(0) : 0x20); return d; }
/** The type of effect 0 (A) or 1 (B). */
export const typeOf = (d, b) => d[TYPE[b]] & 63;
const isOn = (d, b) => !!(d[TYPE[b]] & 64);
export const kindOf = (d, b) => TYPES.get(typeOf(d, b)) ?? TYPES.get(FIRST[b]);
const alive = (b, t) => t >= FIRST[b] && t <= LAST;
/** Effects 1-9 take the whole unit: effect B is there but does not play. */
export const single = (d) => typeOf(d, 0) <= SINGLE;
const genuine = (d) => alive(0, typeOf(d, 0)) && (alive(1, typeOf(d, 1)) || single(d));
const at = (b, k) => VALUES[b] + 2 * k;
export const valueOf = (d, b, k) => signed(d[at(b, k)] | (d[at(b, k) + 1] << 8), 16);
const setValue = (d, b, k, v) => { d[at(b, k)] = v & 255; d[at(b, k) + 1] = (v >> 8) & 255; };
/** Another type, as the OS does it: its starting values in all eight places; on or off stays. */
export function setType(d, b, type) { if (typeOf(d, b) === type) return; d[TYPE[b]] = (d[TYPE[b]] & 0xc0) | type; for (let i = 0; i < 8; i++) setValue(d, b, i, TYPES.get(type).init[i]); }
/** Two effects of these types as they start, one after the other, both off, full level. */
function start(a, b) { const d = new Uint8Array(SIZE); setType(d, 0, a); setType(d, 1, b); d[LEVEL] = 0x80 | 100; return setName(d, ''); }
const heard = (d) => (single(d) ? [0] : [0, 1]);
export const kindText = (d) => heard(d).map((b) => kindOf(d, b).name).join(d[LEVEL] & 0x80 ? ' > ' : ', ');
export const nameOf = (d) => nameText(d).trim() || kindText(d);
const placesOf = (d, b) => kindOf(d, b).ids.map((id, k) => [k, id]).filter(([, id]) => id);

// ------------------------------------------------------------------ values
const CACHE = new Map();
/** The texts of a parameter over its range. */
export function textsOf(id) {
  let t = CACHE.get(id);
  if (!t) { const [, lo, hi, table] = PARAMS[id]; CACHE.set(id, t = table === null ? range(lo, hi).map(String) : TEXTS[table][1].map((x) => x.replace(/^([+-]?[\d.]+)(ms|s|dB|k?Hz)$/, '$1 $2'))); }
  return t;
}
const LONG = { 'L~R': 'left to right', 'R~L': 'right to left', Tap: 'tap', Signal: 'signal', Dec: 'falling', Fix: 'even', Inc: 'rising', Cross: 'cross', Normal: 'normal', Fast: 'fast', Slow: 'slow', Soft: 'soft', Sin: 'sine', Tri: 'triangle', Square: 'square', Front: 'front', Slant: 'slanted', Upper: 'above', On: 'on', Lch: 'left', Rch: 'right', 'L+Rch': 'left and right', Narrow: 'narrow', Wide: 'wide', Low: 'low', Flat: 'flat', Link: 'linked', Dual: 'separate' };
const switchIds = new Set([232, 237]);
const PAN = (t) => /^L ?180$/.test(t[0]), PAIR = (t) => /^99:1$/.test(t[1] ?? '');
/** How the values of a parameter are shown and typed. */
function shape(id) {
  const [, lo, hi] = PARAMS[id], t = textsOf(id);
  if (switchIds.has(id)) return { options: ON, control: 'switch' };
  if (t.length > 12 && !/^1:/.test(t[0])) {
    const parse = PAN(t) ? (x) => { const m = /^\s*([lr])?\s*([+-]?\d+)/i.exec(x); return m ? clampTo(Number(m[2]) * (/l/i.test(m[1] ?? '') ? -1 : 1), lo, hi) : null; }
      : (x) => { const v = PAIR(t) && /^\s*\d+\s*%?\s*$/.test(x) ? parseInt(x, 10) : parseText(x, t, lo); return v === null ? null : clampTo(v, lo, hi); };
    return { min: lo, max: hi, ...knob, format: (v) => t[v - lo] ?? `(${v})`, parse };
  }
  const options = list(t.map((x) => LONG[x] ?? x), lo).filter(([, x], i, all) => all.findIndex(([, y]) => y === x) === i); // "Inc" is there twice
  return { options, control: options.length === 2 ? 'switch' : 'list' };
}
/** The parameter fields of place k of effect b, which holds parameter id. A value over the page's range (eight presets have one) is shown as the unit shows it: as the nearest one. */
function field(id, b, k) {
  const [, lo, hi] = PARAMS[id], s = shape(id), get = (d) => Math.max(lo, Math.min(hi, valueOf(d, b, k)));
  const base = { offset: at(b, k), size: 2, get, set: (d, v) => setValue(d, b, k, v), ...s };
  return s.options && s.options.length < hi - lo + 1 ? { ...base, dynamic: (d) => { const v = get(d); return s.options.some(([x]) => x === v) ? {} : { options: [...s.options, [v, `${LONG[textsOf(id)[v - lo]] ?? textsOf(id)[v - lo]} (${v})`]] }; } } : base;
}

// ------------------------------------------------------------------ names and help of the parameters
const WORDS = [[/^Rev Time/, 'Reverb time'], [/^Rev PreDly/, 'Reverb predelay'], [/^Rev BAL/, 'Reverb balance'], [/^Chr PreDly/, 'Chorus predelay'], [/^Chr BAL/, 'Chorus balance'], [/^Dly BAL/, 'Delay balance'], [/^(PtchBAL|Pitch BAL)/, 'Pitch balance'], [/^SpeakerBAL/, 'Speaker balance'], [/^EffectBAL/, 'Effect balance'], [/^PreDelay/, 'Predelay'], [/^(DlyTime|DelayTime)/, 'Delay time'], [/^Delay FB/, 'Delay feedback'], [/^Pitch FB/, 'Pitch feedback'], [/^Pitch ?Dly/, 'Pitch delay'], [/^Hi Damp/, 'High damping'], [/^LFO Form/, 'LFO waveform'], [/^LPF/, 'Low pass'], [/^N\.R\./, 'Noise reduction'], [/^Init\.Mode/, 'Runs at first'], [/^REC Ready/, 'Record ready'], [/^GateTime/, 'Gate time'], [/^MaskTime/, 'Mask time'], [/^Mic$/, 'Microphone'], [/^Amp Mode/, 'Amplifier'], [/^Inst Sens/, 'Instrument sensitivity'], [/^Voice Sens/, 'Voice sensitivity'], [/^Sens/, 'Sensitivity'], [/^(Low|Mid|Hi) ?Gain ?([LR]?)$/, (_x, a, c) => `${a === 'Hi' ? 'High' : a} gain ${c}`], [/^(Low|Mid|Hi) ?Freq ?([LR]?)$/, (_x, a, c) => `${a === 'Hi' ? 'High' : a} frequency ${c}`]];
/** Its name here, from the display's short one. */
const labelOf = (short) => { const t = WORDS.reduce((s, [re, to]) => s.replace(re, to), short).trim(); return cap(t.replace(/ (Level|Mode|Gain|Ratio|Mix)\b/g, (x) => x.toLowerCase())); };
const HELP = [
  [/^Reverb time/, 'How long it takes to die away'], [/Predelay|predelay/, 'Time before the effect starts'], [/^Size/, 'Size of the room; its character stays'], [/^High damping/, 'How long the highs last against the reverb time: lower is darker'], [/^Direct level/, 'Loudness of the direct sound'], [/^Effect level/, 'Loudness of the effect sound'], [/^Speaker balance/, 'Rotor : horn. Type the share of the horn'], [/balance/, 'Direct sound : effect sound. Type the share of the effect'], [/^Pan/, 'Where this input channel is heard, in degrees: 0 is in front'],
  [/^Rate/, 'Speed'], [/^LFO/, 'The way it moves'], [/^Delay time [LR]/, 'Type ms or s. Fully up: the time tapped on the ENTER key or the Tap button here'], [/^Delay time/, 'Type ms or s'], [/feedback|Feedback/, 'How much comes back; minus: turned over'], [/^Low pass/, 'Takes the highs out of the repeats and the effect; Thru: off'], [/^Pitch delay/, 'Delay of the shifted sound'], [/^Pitch/, 'How far the pitch moves, in cents: 100 are a semitone'], [/^Length/, 'Length of the pieces played backwards'],
  [/^Threshold/, 'Level where it starts to work'], [/^Ratio/, 'How strongly loud parts are turned down'], [/^Range/, 'Narrows what it listens to; flat: everything'], [/^(Bass|Treble)/, 'Boost or cut of what it listens to'], [/^Mask/, 'For this long no new trigger is taken'], [/^Gate time/, 'How long it stays open'], [/^Source/, 'The channel that opens the gate'], [/^Trigger/, 'Signal: the sound starts it. Tap: the ENTER key or the Tap button here'], [/^Runs at first/, 'Off: it starts with the ENTER key or the Tap button here'],
  [/ensitivity/, 'How strongly it follows the signal'], [/^Sibilance/, 'More or less of the voice\'s "s" and "sh"'], [/^Voice mix/, 'The voice itself mixed in'], [/^Vocoder mix/, 'Loudness of the vocoder'], [/^Speed ratio/, 'Slows down or speeds up both rotors'], [/^Speed/, 'How fast it moves'], [/^Ambience/, 'The room around it'], [/^Distance/, 'How far away it passes'], [/^Direction/, 'The way it passes'],
  [/^Color/, 'Character of the distortion, 1 mild to 6 heavy'], [/^Tone/, 'Brightness'], [/^Blend/, 'Direct sound mixed in'], [/^Noise reduction/, 'How strongly noise is taken away'], [/^Noise/, 'Noise mixed in'], [/^(Gain|Drive)/, 'How hard it is driven'], [/^Exciter/, 'How much of the new harmonics is added'], [/gain/, 'Boost or cut'], [/requency/, 'Its frequency'], [/^Q/, 'Width of the band: higher is narrower'], [/^Cross mix/, 'How much of each channel goes to the other'], [/^Manual/, 'Its middle place'], [/^Resonance/, 'How sharp it is; minus: turned over'],
  [/^Position/, 'Place of the voice to take out, between the channels'], [/^(Start|Stop)/, 'Place in the recording where playing starts or stops'], [/^Loop/, 'The part from here to Stop repeats; the same as Stop: no loop'], [/^Record ready/, 'On: the next trigger records'], [/^Level mode/, 'How the loudness of the reflections goes on'], [/^Diffusion/, 'How far apart the reflections are'], [/^Microphone/, 'Where the microphone stands'], [/^Amplifier/, 'The amplifier it sounds like'], [/^Level/, 'Loudness'], [/^Attack/, 'Time to its full effect'], [/^Release/, 'Time to go back'], [/^Depth/, 'How far it moves'], [/^Type/, 'Its character'], [/^Mode/, 'How it works'],
];
const HERE = { 6: { Mode: '1: a stereo source keeps its places, 2: it does not' }, 16: { Mode: 'Cross: each channel goes to the other' }, 14: { Type: 'How dense the reflections are: 1 more and more, 2 even, 3 less and less, 4 at random' }, 17: { Mode: 'Fast or soft response' }, 27: { Mode: 'Linked: both channels are turned down alike' }, 28: { Mode: 'Linked: both channels are turned down alike' }, 33: { Mode: 'Narrow: a light wah, wide: a deep one, low: for low notes', Sensitivity: 'How far it follows the signal; minus: closes in place of opening' }, 34: { Pitch: '100: an octave up; -100: down until it stops' } };
const LFO_SPREAD = 'How far the LFOs of the two channels are apart', ROOM_SPREAD = 'How wide the reverb spreads, as a rule the same as Size', VOICE_SPREAD = 'How wide around that place it works';
const helpOf = (type, id, label) => HERE[type]?.[label] ?? (label === 'Spread' ? (id === 9 ? LFO_SPREAD : id === 110 ? VOICE_SPREAD : ROOM_SPREAD) : HELP.find(([re]) => re.test(label))?.[1] ?? label);

// ------------------------------------------------------------------ parameters
export const keyOf = (b, type, k) => `${'ab'[b]}${type}_${k + 1}`;
const GROUPS = ['Effect A', 'Effect B'], EQ = 25;
const eqGroup = (b) => `${GROUPS[b]} bands`;
/** kind and index: its place in the unit's messages. */
const params = [
  { key: 'level', label: 'Master level', group: 'Program', offset: LEVEL, size: 1, get: (d) => Math.min(100, d[LEVEL] & 127), set: (d, v) => { d[LEVEL] = (d[LEVEL] & 0x80) | v; }, min: 0, max: 100, ...knob, kind: 2, index: AT.level, help: 'Loudness of the program. Control change 7 sets it too' },
  { key: 'serial', label: 'Structure', group: 'Program', offset: LEVEL, size: 1, get: (d) => d[LEVEL] >> 7, set: (d, v) => { d[LEVEL] = (d[LEVEL] & 0x7f) | (v << 7); }, options: [[0, 'Side by side (A / B)'], [1, 'A, then B (A → B)']], control: 'list', kind: 2, index: AT.serial, dynamic: (d) => (single(d) ? { hidden: true } : {}), help: 'Side by side: each effect has inputs of its own. A, then B: B works on what comes out of A' },
];
for (const b of [0, 1]) {
  const alone = b ? (d) => (single(d) ? { hidden: true } : {}) : undefined;
  params.push(
    { key: `type${b}`, label: 'Effect type', group: GROUPS[b], offset: TYPE[b], size: 1, get: (d) => kindOf(d, b).id, set: (d, v) => setType(d, b, v), relayout: true, options: range(FIRST[b], LAST).map((t) => [t, `${String(t).padStart(2, '0')} ${TYPE_NAMES[t]}`]), control: 'list', kind: 2, index: AT.type[b], ...(alone ? { dynamic: alone } : {}), help: b ? 'What it does. A new one starts with the unit\'s own values' : 'What it does. 01-09 take the whole unit: effect B does not play then. A new one starts with the unit\'s own values' },
    { key: `on${b}`, label: 'On', group: GROUPS[b], offset: TYPE[b], size: 1, get: (d) => (isOn(d, b) ? 1 : 0), set: (d, v) => { d[TYPE[b]] = (d[TYPE[b]] & ~64) | (v ? 64 : 0); }, options: ON, control: 'switch', kind: 2, index: AT.on[b], ...(alone ? { dynamic: alone } : {}), help: 'Off: the sound passes unchanged' },
  );
  for (const t of TYPES.values()) {
    if (t.id < FIRST[b]) continue;
    t.ids.forEach((id, k) => {
      if (!id) return;
      const label = labelOf(PARAMS[id][0]), f = field(id, b, k), more = f.dynamic;
      params.push({ key: keyOf(b, t.id, k), label, group: t.id === EQ && k < 7 ? eqGroup(b) : GROUPS[b], ...f, kind: b, index: k, id, type: t.id, block: b, help: helpOf(t.id, id, label), dynamic: (d) => (typeOf(d, b) === t.id && !(b && single(d)) ? more?.(d) ?? {} : { hidden: true }) });
    });
  }
}
const hz = (_v, _k, text) => amount(text), qv = (_v, _k, text) => parseFloat(text);
const groupInfo = { Program: { envelope: false } };
for (const b of [0, 1]) {
  const k = (i) => keyOf(b, EQ, i);
  groupInfo[GROUPS[b]] = { envelope: false };
  groupInfo[eqGroup(b)] = { envelope: false, eq: { range: 24, hz, qv, bands: [{ type: 'lowshelf', label: 'Low', gain: k(0), freq: k(1) }, { type: 'peak', label: 'Mid', gain: k(2), freq: k(3), q: k(4) }, { type: 'highshelf', label: 'High', gain: k(5), freq: k(6) }] } };
}

// ------------------------------------------------------------------ the unit
// sysRead: the settings shown are the unit's
const fresh = () => ({ sysRead: false });
const unit = fresh();
const NOT_READY = 'The unit does not answer. It takes MIDI only while it shows the PLAY page: press EXIT on it. Check the channel, that MIDI Out is set to Out (SYSTEM), and both cables';
const ask = async (api, msg, ok, timeout = 1200) => {
  try { const r = await api.g.client.request(Uint8Array.from(msg), { match: (_x, raw) => { const y = parse(raw); return !!y && ok(y); }, timeout }); return parse(r.raw ?? r); } catch (err) { if (err?.cancelled) throw err; throw new Error(NOT_READY, { cause: err }); }
};
const isUser = (n) => n >= ROM;
const numberText = (n) => String(n + 1).padStart(3, '0');
const readMemory = async (api, n) => (await ask(api, programRequest(chOf(api.ctx), n), (y) => y.kind === 'program' && y.n === n)).data;
const readValue = async (api, kind, index) => (await ask(api, askValue(chOf(api.ctx), kind, index), (y) => y.kind === 'value' && y.block === kind && y.place === index)).value;
/** One value of kind 2 into or out of a program. */
function setOther(d, index, v) {
  if (index === AT.serial) d[LEVEL] = (d[LEVEL] & 127) | (v ? 128 : 0); else if (index === AT.level) d[LEVEL] = (d[LEVEL] & 128) | (v & 127); else if (index >= AT.name) d[NAME + index - AT.name] = v & 255;
  else for (const b of [0, 1]) { if (index === AT.type[b]) d[TYPE[b]] = (d[TYPE[b]] & 0xc0) | (v & 63); if (index === AT.on[b]) d[TYPE[b]] = (d[TYPE[b]] & 0xbf) | (v ? 64 : 0); }
}
const otherOf = (d, index) => (index === AT.serial ? d[LEVEL] >> 7 : index === AT.level ? d[LEVEL] & 127 : index >= AT.name ? d[NAME + index - AT.name] : AT.type.includes(index) ? typeOf(d, AT.type.indexOf(index)) : isOn(d, AT.on.indexOf(index)) ? 1 : 0);
/** What plays, value by value (34 questions, under a second): that changes nothing in the unit. */
async function readPlaying(api, again = 0) {
  const d = new Uint8Array(SIZE), key = async () => { const o = []; for (const i of [...AT.type, ...range(AT.name, OTHERS - 1)]) o.push(await readValue(api, 2, i)); return o; };
  const first = await key(); [...AT.type, ...range(AT.name, OTHERS - 1)].forEach((i, x) => setOther(d, i, first[x]));
  for (const i of [AT.serial, ...AT.on, AT.level]) setOther(d, i, await readValue(api, 2, i));
  for (const b of [0, 1]) for (let k = 0; k < 8; k++) setValue(d, b, k, await readValue(api, b, k));
  if ((await readValue(api, 2, AT.type[0])) !== first[0] || (await readValue(api, 2, AT.type[1])) !== first[1]) { if (again < 2) return readPlaying(api, again + 1); throw new Error('The program changed while it was read. Try again'); }
  if (!genuine(d)) throw new Error('What the unit plays is not a program. Load one, then try again');
  return d;
}
/** A whole program as single messages: the types first, which load their starting values, then everything else. */
export function playMessages(ch, d) {
  const other = (i) => valueMessage(ch, 2, i, otherOf(d, i));
  return [...AT.type.filter((_i, b) => alive(b, typeOf(d, b))).map(other), ...[0, 1].flatMap((b) => (alive(b, typeOf(d, b)) ? range(0, 7).map((k) => valueMessage(ch, b, k, valueOf(d, b, k))) : [])), ...[AT.serial, ...AT.on, AT.level, ...range(AT.name, OTHERS - 1)].map(other)];
}
const numberOf = (bank, i) => bank * BANK + i;
const nameField = { length: CHARS, get: nameText, set: setName, send: (d, ctx) => range(0, CHARS - 1).map((i) => valueMessage(chOf(ctx), 2, AT.name + i, d[NAME + i])), chars: LETTERS, label: 'Name', help: `Up to ${CHARS} characters` };

const program = {
  key: 'program', page: 'Program', icon: '◆', label: 'Program', size: SIZE, cols: 6,
  init: () => start(19, 10),
  params,
  groupInfo,
  nameField,
  note: 'Changes are heard at once. Store keeps them: they are lost when another program is loaded.',
  fetch: (api) => readPlaying(api),
  sendParam: (p, _v, d, ctx) => [valueMessage(chOf(ctx), p.kind, p.index, p.kind === 2 ? otherOf(d, p.index) : valueOf(d, p.kind, p.index))],
  name: nameOf,
  category: () => 'none',
  patchKinds: ['effect'],
  actions: [{ label: 'Tap', title: 'As the ENTER (TAP) key: twice in time sets the tapped delay time; it also starts Freeze, Pitch Roller, Doppler and the effects that wait for a tap', run: (api) => { const c = 0xb0 | chOf(api.ctx); api.send([[c, 4, 127]]); } }],
  sendAll: { label: 'Send', title: 'Play this on the unit, without storing it', build: (d, ctx) => playMessages(chOf(ctx), d) },
  slots: {
    label: 'Memories', banks: [[0, 'Presets 001-100'], [1, 'Presets 101-200'], [2, 'User 201-300'], [3, 'User 301-400']],
    count: () => BANK,
    slotLabel: (bank, i) => numberText(numberOf(bank, i)),
    names: (bank) => (bank < 2 ? PRESET_NAMES.slice(bank * BANK, (bank + 1) * BANK) : null),
    note: (bank) => (bank > 1 ? 'Edit reads a program and plays it; Store writes the one edited here. Read names takes 5 seconds.' : 'Edit reads the preset from the unit, which has to be connected. It plays there too, so store your changes first.'),
    writable: (bank) => bank > 1,
    name: nameOf,
    fetch: open,
    play: open,
    scanBank: async (api, bank, onName, stop) => { for (let i = 0; i < BANK; i++) { if (stop?.()) return; onName(i, nameOf(await readMemory(api, numberOf(bank, i)))); } },
    store: (bank, i, ctx, d) => { const n = numberOf(bank, i), ch = chOf(ctx); return [programDump(ch, n, d), recall(ch, n)]; },
    storeQuestion: (bank, i, ctx, d) => { const now = ctx?.names?.program?.get?.(`${bank}:${i}`); return `Write "${nameOf(d)}" into memory ${numberText(numberOf(bank, i))} of the DPS-V55${now ? `, which holds "${now}"` : ', replacing what it holds'}?`; },
  },
  toSyx: (d, ctx) => programDump(chOf(ctx), ROM, d),
  fromSyx: (msgs) => { for (const raw of msgs) { const x = parse(raw); if (x?.kind === 'program' && genuine(x.data)) return x.data; } return null; },
  toCommon,
  fromCommon,
};
/** Loads a memory on the unit and gives its program. */
async function open(api, bank, i) {
  needsUnit(api, 'DPS-V55', bank < 2 ? 'a preset' : 'a program');
  const n = numberOf(bank, i), d = await readMemory(api, n);
  if (!genuine(d)) throw new Error(`Memory ${numberText(n)} holds no program`);
  api.send([recall(chOf(api.ctx), n)]);
  return d;
}

// ------------------------------------------------------------------ system settings: the unit's own message
const TAP = 1, TABLE = 2;
/** As the unit is after "All Initialize". */
export function initSystem() { const d = new Uint8Array(SYSTEM); d[TAP] = 3; for (let i = 0; i < 128; i++) d.set(place(i), TABLE + 2 * i); return d; }
const bits = (mask, shift) => ({ offset: 0, size: 1, get: (d) => (d[0] & mask) >> shift, set: (d, v) => { d[0] = (d[0] & ~mask) | (v << shift); } });
const ROM_NAMES = new Map(PRESET_NAMES.map((n, i) => [`${Math.floor(i / BANK)}:${i % BANK}`, n]));
const memNames = (ctx) => { const m = new Map(ROM_NAMES); ctx?.names?.program?.forEach?.((n, k) => { if (/^[23]:/.test(String(k)) && n) m.set(k, n); }); return m; };
const ENTRIES = { object: 'program', values: range(0, ROM + USERS - 1), label: numberText, slot: (n) => [Math.floor(n / BANK), n % BANK] };
const entryOf = (a) => ({ offset: a, size: 2, control: 'list', get: (d) => Math.min(3, d[a]) * BANK + Math.max(1, Math.min(BANK, d[a + 1])) - 1, set: (d, n) => { d.set(place(n), a); }, options: programChoices(null, { ...ENTRIES, names: ROM_NAMES }), dynamic: (_d, ctx) => ({ options: programChoices(ctx, { ...ENTRIES, names: memNames(ctx) }) }) });
const system = {
  key: 'system', mainlib: false, page: 'System', icon: '⚙', label: 'System settings', size: SYSTEM, cols: 4, autoLoad: true, namesFrom: ['program'],
  init: initSystem,
  params: [
    { key: 'channel', label: 'MIDI channel', group: 'MIDI', section: 'set', ...bits(15, 0), options: range(1, 16).map((c) => [c - 1, String(c)]), control: 'list', help: 'The unit\'s channel, for SysEx too. After a change set the same channel on the Connect page' },
    { key: 'omni', label: 'Omni', group: 'MIDI', section: 'set', ...bits(0x10, 4), options: [[1, 'off'], [0, 'on']], control: 'list', help: 'On: everything is taken on every channel, SysEx too' },
    { key: 'out', label: 'MIDI Out', group: 'MIDI', section: 'set', ...bits(0x20, 5), options: [[0, 'Out'], [1, 'Thru']], control: 'list', help: 'What the socket sends. Out is needed to read from the unit. Thru passes on what comes in, and can be turned back on the unit or by a change here' },
    { key: 'bypass', label: 'BYPASS key', group: 'Keys', section: 'set', ...bits(0x40, 6), options: [[0, 'Bypass'], [1, 'Muting']], control: 'list', help: 'Bypass: the direct sound only. Muting: silence' },
    { key: 'tap', label: 'Tap mode', group: 'Keys', section: 'set', offset: TAP, size: 1, options: list(['x 1/4', 'x 1/3', 'x 1/2', 'x 1', 'x 2', 'x 3']), control: 'list', help: 'The delay time against the time between two taps' },
    ...range(0, 127).map((p) => ({ key: `p${p}`, label: `Program change ${p + 1}`, group: `Program changes ${p - (p % 16) + 1}-${p - (p % 16) + 16}`, section: `p${p >> 5}`, ...entryOf(TABLE + 2 * p), help: `What program change ${p + 1} loads: a preset 001-200 or a user memory 201-400` })),
  ],
  sections: [{ key: 'set', label: 'Settings' }, ...range(0, 3).map((i) => ({ key: `p${i}`, label: `Program changes ${32 * i + 1}-${32 * i + 32}` }))],
  warning: () => (unit.sysRead ? null : 'These settings have not been read from the unit: changes stay here until Get from device or Send.'),
  note: 'A change is stored on the unit at once.',
  fetch: async (api) => { const x = await ask(api, systemRequest(chOf(api.ctx)), (y) => y.kind === 'system', 1500); unit.sysRead = true; return x.data; },
  receive: (raw) => { const x = parse(raw); if (x?.kind !== 'system') return null; unit.sysRead = true; return x.data; },
  sendParam: (_p, _v, d, ctx) => (unit.sysRead ? [systemDump(chOf(ctx), d)] : []),
  sendAll: {
    label: 'Send', title: 'Send the settings and the 128 program changes',
    question: () => (unit.sysRead ? 'Replace the system settings and program changes of the DPS-V55?' : 'The unit\'s settings have not been read. Replace them by the ones shown here? Cancel and use Get from device to keep them.'),
    build: (d, ctx) => { unit.sysRead = true; return [systemDump(chOf(ctx), d)]; },
  },
  toSyx: (d, ctx) => systemDump(chOf(ctx), d),
  fromSyx: (msgs) => { for (const raw of msgs) { const x = parse(raw); if (x?.kind === 'system') return x.data; } return null; },
};

// ------------------------------------------------------------------ translation
const clamp01 = (v) => Math.max(0, Math.min(1, v)), R = { reverb: [1, 2, 3, 10, 11, 12], two: { 37: ['reverb', 'delay'], 38: ['reverb', 'chorus'], 39: ['chorus', 'delay'], 40: ['chorus'], 41: ['chorus', 'pitch'], 43: ['pitch', 'delay'] } };
/** What the effect types are to other units, by the unit's own type number. */
const MOD = { 5: 'chorus', 6: 'ensemble', 7: 'rotary', 19: 'chorus', 20: 'flanger', 21: 'phaser', 22: 'auto pan', 23: 'auto pan', 31: 'tremolo', 32: 'vibrato', 33: 'wah' }, DYN = { 27: 'limiter', 28: 'compressor', 30: 'gate', 45: 'compressor' };
const named = (d, b, re) => placesOf(d, b).filter(([, id]) => re.test(labelOf(PARAMS[id][0])));
/** Text of the first parameter whose name fits; '' without one. */
function textAt(d, b, re) { const [k, id] = named(d, b, re)[0] ?? []; return k === undefined ? '' : textsOf(id)[Math.max(PARAMS[id][1], Math.min(PARAMS[id][2], valueOf(d, b, k))) - PARAMS[id][1]]; }
const numberAt = (d, b, re) => amount(textAt(d, b, re)), ratioOf = (t) => (/∞/.test(t) ? Infinity : parseFloat(t.split(':')[1]));
/** Set the parameters whose names fit to the step nearest a number. */
function put(d, b, re, want, log = false, read = amount) {
  if (!Number.isFinite(want)) return false;
  const all = named(d, b, re), f = (x) => (log ? Math.log(Math.max(0.01, x)) : x);
  for (const [k, id] of all) { const [, lo, hi] = PARAMS[id], t = textsOf(id); setValue(d, b, k, nearestOf(lo, hi, (v) => { const x = read(t[v - lo]); return Number.isFinite(x) ? f(x) : 1e9; }, f(want))); }
  return all.length > 0;
}
const share = (t) => (t === '' || t === 'Effect' ? 1 : t === 'Direct' ? 0 : amount(t) / 100);
/** The bands of the equalizer that plays in effect b. */
function bandsIn(d, b) {
  if (typeOf(d, b) !== EQ) return [];
  const n = (re) => numberAt(d, b, re), name = GROUPS[b];
  return [{ name: `${name} low`, kind: 'lowshelf', hz: n(/^Low freq/), gain: n(/^Low gain/) }, { name: `${name} mid`, kind: 'peak', hz: n(/^Mid freq/), gain: n(/^Mid gain/), q: n(/^Q/) }, { name: `${name} high`, kind: 'highshelf', hz: n(/^High freq/), gain: n(/^High gain/) }];
}
const solid = (o) => Object.fromEntries(Object.entries(o).filter(([, x]) => x === Infinity || (typeof x === 'number' ? Number.isFinite(x) : x !== undefined)));
function toCommon(d) {
  const effects = {}, add = (k, v) => { effects[k] ??= solid(v); };
  const bands = heard(d).filter((b) => isOn(d, b)).flatMap((b) => bandsIn(d, b)); if (bands.some((b) => b.gain)) effects.eq = { type: 'EQ', bands };
  for (const b of heard(d)) {
    if (!isOn(d, b)) continue;
    const t = typeOf(d, b), type = TYPE_NAMES[t], n = (re) => numberAt(d, b, re), two = R.two[t];
    const level = (what) => { const bal = textAt(d, b, new RegExp(`^${cap(what ?? 'Effect')} balance`)); if (bal || what) return share(bal); const x = n(/^Effect level/); return Number.isFinite(x) ? x / 100 : 1; };
    const reverb = (l) => { const seconds = n(/^Reverb time/) / 1000, ms = n(/redelay/); add('reverb', { type: two ? 'Reverb' : type, seconds, time: clamp01(seconds / 10), preDelayMs: ms, preDelay: clamp01(ms / 500), level: l }); };
    const delay = (l) => add('delay', { type: two ? 'Stereo Delay' : type, ms: n(/^Delay time/), feedback: Math.abs(n(two ? /^Delay feedback/ : /^Feedback/)) / 100, level: l });
    const modulation = (kind, l) => add('modulation', { type: cap(kind), rate: clamp01(n(/^Rate/) / 100), depth: clamp01(n(/^Depth/) / 100), level: l });
    const pitch = (l) => add('pitch', { type: two ? 'Pitch' : type, cents: n(/^Pitch( L)?$/), level: l });
    if (two) for (const what of two) ({ reverb, delay, chorus: (l) => modulation('chorus', l), pitch })[what](level(what));
    else if (R.reverb.includes(t)) reverb(level());
    else if (t === 14) add('reverb', { type, level: level() });
    else if (MOD[t]) modulation(MOD[t], level());
    else if (t === 15 || t === 16) delay(level());
    else if (t === 17 || t === 18 || t === 42) pitch(t === 42 ? level('pitch') : level());
    else if (DYN[t]) { const kind = DYN[t]; add('dynamics', { type: kind, level: 1, stages: [solid({ type: kind, ratio: ratioOf(textAt(d, b, /^Ratio/)) })] }); }
    else if (t === 24 || t === 26) add('distortion', { type, drive: t === 24 ? clamp01(n(/^Gain/) / 100) : NaN, level: 1 });
  }
  const data = Array.from(d.slice(0, SIZE));
  return { model: 1, kind: 'effect', name: nameOf(d), effects, extra: { family: FAMILY, model: 'DPS-V55', type: kindText(d), data, match: hashBytes(data) } };
}
/** Values inside the ranges of the unit's pages; no program at all becomes a new one. */
export function fit(d) {
  const o = Uint8Array.from(d.subarray(0, SIZE)); if (o.length < SIZE || !genuine(o)) return start(19, 10);
  if (!alive(1, typeOf(o, 1))) setType(o, 1, 28);
  o[0] = 0; o[LEVEL] = (o[LEVEL] & 0x80) | Math.min(100, o[LEVEL] & 127); for (let i = NAME; i < NAME + CHARS; i++) if (o[i] < 0x20 || o[i] > 0x7f) o[i] = 0x20;
  for (const b of [0, 1]) for (const [k, id] of placesOf(o, b)) setValue(o, b, k, Math.max(PARAMS[id][1], Math.min(PARAMS[id][2], valueOf(o, b, k))));
  return o;
}
/** A new program and the start of a translated one. */
const blank = () => start(19, 10);
function fromCommon(c) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) { r.mapped.push('Program (exact)'); const d = Uint8Array.from(x.data, (y) => y & 0xff); return { data: genuine(d) ? d : fit(d), report: tidyReport(r) }; }
  const fx = c?.effects || {}, on = (e) => (e && (e.level ?? 1) > 0 ? e : null), d = blank(), done = new Set(), taken = [false, false];
  if (c?.name) setName(d, String(c.name));
  const use = (b, type) => { setType(d, b, type); d[TYPE[b]] |= 64; taken[b] = true; }, room = (...order) => order.find((b) => !taken[b]) ?? -1;
  const level = (b, e, re = /^Effect level/) => { if (!Number.isFinite(e.level)) return; if (/level/.test(re.source) ? put(d, b, re, 100 * clamp01(e.level)) : put(d, b, re, Math.max(1, Math.min(99, 50 * clamp01(e.level))), false, (t) => 100 * share(t))) r.approximated.push('Effect level'); };
  const mod = on(fx.modulation) ?? (on(fx.chorus) ? { type: 'chorus', ...fx.chorus } : null), pitch = on(fx.pitch), delay = on(fx.delay), reverb = on(fx.reverb), dist = on(fx.distortion);
  const dyn = on(fx.dynamics) && (Array.isArray(fx.dynamics.stages) ? fx.dynamics.stages : [fx.dynamics]).find((s) => /comp|limit|gate|ess/i.test(s?.type ?? ''));
  const told = (k, what, b) => { done.add(k); r.mapped.push(`${what} as ${TYPE_NAMES[typeOf(d, b)]}`); };
  if (dist) { use(0, 24); if (Number.isFinite(dist.drive) && put(d, 0, /^Gain/, 100 * clamp01(dist.drive))) r.approximated.push('Drive'); told('distortion', 'Distortion', 0); }
  const echo = (b, two) => { const ms = delay.ms ?? (Number.isFinite(delay.time) && delay.time <= 1 ? delay.time * 1000 : NaN); if (put(d, b, /^Delay time/, ms)) r.approximated.push('Delay time'); put(d, b, two ? /^Delay feedback/ : /^Feedback/, 99 * clamp01(delay.feedback ?? 0)); level(b, delay, two ? /^Delay balance/ : undefined); told('delay', 'Delay', b); };
  if (reverb) {
    const t = String(reverb.type ?? ''), sec = reverb.seconds ?? (Number.isFinite(reverb.time) && reverb.time <= 1 ? 10 * reverb.time : NaN);
    const both = delay && (dist || mod || pitch || dyn); // three effects: delay and reverb in one, a channel each
    use(1, both ? 37 : /plate/i.test(t) ? 10 : /room|ambien|chamber/i.test(t) ? 12 : 11);
    if (put(d, 1, /^Reverb time/, sec * 1000, true)) r.approximated.push('Reverb time'); if (Number.isFinite(reverb.preDelayMs)) put(d, 1, /redelay/, reverb.preDelayMs); level(1, reverb, both ? /^Reverb balance/ : undefined); told('reverb', 'Reverb', 1);
    if (both) echo(1, true);
  }
  if (mod && room(0, 1) >= 0) {
    const b = room(0, 1), t = String(mod.type ?? ''), type = [[20, /flang/i], [21, /phas/i], [32, /vibr/i], [31, /trem/i], [22, /pan/i], [33, /wah/i]].find(([, re]) => re.test(t))?.[0] ?? 19;
    use(b, type); if (Number.isFinite(mod.rate) && put(d, b, /^Rate/, 100 * clamp01(mod.rate))) r.approximated.push('Speed'); if (Number.isFinite(mod.depth) && put(d, b, /^Depth/, 100 * clamp01(mod.depth))) r.approximated.push('Depth'); level(b, mod);
    told('modulation', 'Modulation', b); done.add('chorus');
  } else if (pitch && room(0, 1) >= 0) { const b = room(0, 1), cents = Number.isFinite(pitch.cents) ? pitch.cents : Number.isFinite(pitch.semitones) ? 100 * pitch.semitones : 0; use(b, 17); put(d, b, /^Pitch$/, clampTo(cents, -2400, 2400)); level(b, pitch); told('pitch', 'Pitch', b); }
  if (delay && !done.has('delay') && room(1, 0) >= 0) { const b = room(1, 0); use(b, 15); echo(b, false); }
  if (dyn && room(0, 1) >= 0) {
    const b = room(0, 1), gate = /gate/i.test(dyn.type), limit = !gate && (Number.isFinite(dyn.ratio) || dyn.ratio === Infinity || /limit/i.test(dyn.type)); use(b, gate ? 30 : limit ? 27 : 28);
    if (limit && put(d, b, /^Ratio/, Number.isFinite(dyn.ratio) ? dyn.ratio : 1000, true, (t) => { const v = ratioOf(t); return v === Infinity ? 1000 : v; })) r.approximated.push('Ratio');
    told('dynamics', 'Dynamics', b);
  }
  const bands = (Array.isArray(fx.eq?.bands) ? fx.eq.bands : []).filter((b) => Number.isFinite(b?.hz) && b.hz > 0 && Number.isFinite(b.gain) && b.gain);
  if (bands.length && room(0, 1) >= 0) {
    const b = room(0, 1), low = bands.find((y) => /low/.test(y.kind ?? '')), high = bands.find((y) => /high/.test(y.kind ?? '')), mid = bands.find((y) => y !== low && y !== high); use(b, EQ);
    for (const [y, n] of [[low, 'Low'], [mid, 'Mid'], [high, 'High']]) if (y) { put(d, b, new RegExp(`^${n} freq`), y.hz, true); put(d, b, new RegExp(`^${n} gain`), y.gain); if (y === mid && Number.isFinite(y.q)) put(d, b, /^Q/, y.q, true); }
    done.add('eq'); r.approximated.push('EQ as 3 Band Equalizer'); const left = bands.length - [low, mid, high].filter(Boolean).length; if (left > 0) r.dropped.push(`${left} EQ band${left > 1 ? 's' : ''}`);
  }
  for (const k of Object.keys(fx)) if (!done.has(k) && fx[k]) r.dropped.push(`Effect ${k}`);
  if (!done.size) r.dropped.push('Nothing the unit has: both effects are off');
  return { data: fit(d), report: tidyReport(r) };
}

// ------------------------------------------------------------------ demo mode: the unit as its OS acts
export function simulate() {
  const st = { users: range(0, USERS - 1).map(preset), edit: preset(0), system: initSystem(), current: 0 }; // as after "All Initialize": the user memories hold the presets
  const held = (n) => (n < ROM ? preset(n) : st.users[n - ROM]), load = (n) => { st.current = n; st.edit = Uint8Array.from(held(n)); };
  const mine = (ch) => !(st.system[0] & 0x10) || ch === (st.system[0] & 15), out = () => !(st.system[0] & 0x20);
  return {
    state: st,
    handle(raw) {
      if ((raw[0] & 0xf0) === 0xc0) { if (mine(raw[0] & 15)) { const a = TABLE + 2 * (raw[1] & 127); load(Math.min(3, st.system[a]) * BANK + Math.max(1, st.system[a + 1]) - 1); } return []; }
      if ((raw[0] & 0xf0) === 0xb0) { if (mine(raw[0] & 15) && raw[1] === 7) setOther(st.edit, AT.level, Math.trunc((raw[2] * 100) / 127)); return []; }
      const x = parse(raw); if (!x || !mine(x.ch)) return [];
      const d = st.edit, own = st.system[0] & 15;
      switch (x.kind) {
        case 'request':
          if (!out()) return [];
          return [x.what === 'program' ? programDump(own, x.n, held(x.n)) : x.what === 'system' ? systemDump(own, st.system) : valueMessage(own, x.block, x.place, x.block === 2 ? otherOf(d, x.place) : valueOf(d, x.block, x.place))];
        case 'value':
          if (x.block < 2) { setValue(d, x.block, x.place, x.value); return []; }
          if (AT.type.includes(x.place)) { const b = AT.type.indexOf(x.place); if (alive(b, x.value)) { d[TYPE[b]] = (d[TYPE[b]] & 0xc0); setType(d, b, x.value); } return []; }
          if (x.place >= AT.name || (x.value >= 0 && x.value <= (x.place === AT.level ? 100 : 1))) setOther(d, x.place, x.value);
          return [];
        case 'load': load(x.n); return [];
        case 'program': if (isUser(x.n)) st.users[x.n - ROM] = x.data; return [];
        case 'system': st.system = x.data; return [];
        default: return [];
      }
    },
  };
}
function describe(raw) {
  const x = parse(raw); if (!x) return null;
  const others = ['structure', 'type of effect A', 'effect A on', 'type of effect B', 'effect B on', 'master level'], spot = () => (x.block < 2 ? `${KINDS[x.block]}, parameter ${x.place + 1}` : x.place >= AT.name ? `character ${x.place - AT.name + 1} of the name` : others[x.place]);
  switch (x.kind) {
    case 'request': return `DPS-V55 request ${x.what === 'program' ? `program ${numberText(x.n)}` : x.what === 'system' ? 'system settings' : spot()}`;
    case 'value': return `DPS-V55 ${spot()} = ${x.block === 2 && AT.type.includes(x.place) ? TYPE_NAMES[x.value] || x.value : x.block === 2 && x.place >= AT.name ? charOf(x.value & 255) : x.value}`;
    case 'program': return `DPS-V55 program ${numberText(x.n)}: ${genuine(x.data) ? `${nameOf(x.data)} (${kindText(x.data)})` : 'no program'}`;
    case 'load': return `DPS-V55 load program ${numberText(x.n)}`;
    default: return 'DPS-V55 system settings';
  }
}
function libraryItems(msgs) {
  const items = [];
  for (const raw of msgs) {
    const x = parse(raw), add = (label, name, object, data) => items.push({ key: String(items.length), label, name, object, data, msgs: [Uint8Array.from(raw)] });
    if (x?.kind === 'program' && genuine(x.data)) add(`Program ${numberText(x.n)}`, nameOf(x.data), 'program', x.data); else if (x?.kind === 'system') add('System settings', '', 'system', x.data);
  }
  return items;
}
const WIRE = 0.32;
/** The pause after a message before the next: its time on the cable and what the OS then needs (check_v55.mjs measures it), doubled. */
export function gapAfter(b) {
  const wire = b.length * WIRE; if ((b[0] & 0xf0) === 0xc0) return wire + 260;
  const x = parse(b); if (!x) return wire + 5;
  return wire + (x.kind === 'load' || (x.kind === 'value' && x.block === 2 && AT.type.includes(x.place)) ? 260 : x.kind === 'value' ? 25 : 12);
}
const step = (n) => ({ label: `User program ${numberText(n)}`, group: 'user programs', entry: `User programs ${numberText(n - (n % BANK))}-${numberText(n - (n % BANK) + BANK - 1)}`, bytes: (ctx) => programRequest(chOf(ctx), n), expect: 1, timeout: 1200, seconds: 0.05, accept: (raw) => { const x = parse(raw); return x?.kind === 'program' && x.n === n; } });

export default {
  deviceId: false, // its messages carry the MIDI channel only
  identity: false, // it does not answer an identity request
  keyboard: false, // it takes no notes
  coverage: 'Edits what the DPS-V55 plays, heard at once: the 45 effect types with every parameter, name and value text its Edit pages show, the two structures, on and off, master level and name. Reads what plays, reads and writes the 200 user programs, reads the 200 presets. System page: channel, omni, MIDI Out or Thru, BYPASS key, tap mode, the 128 program changes. The unit has no message for its BYPASS key and does not tell which memory plays.',
  unitSetup: [
    { name: 'PLAY page', value: 'shown', where: 'press EXIT until the program name shows', need: 'everything: on its other pages the unit takes no MIDI.', required: true },
    { name: 'MIDI Out', value: 'Out', where: 'SYSTEM, MIDI Out', need: 'reading from the unit.', required: true },
    { name: 'MIDI channel', value: 'the channel here', where: 'SYSTEM, MIDI Ch', need: 'everything this editor reads and sends, unless Omni is on.', required: true },
  ],
  speedTest: { only: true, read: { probe: { label: 'request for user program 201', bytes: (ctx) => programRequest(chOf(ctx), ROM), match: (raw) => { const x = parse(raw); return x?.kind === 'program' && x.n === ROM; } } } },
  minGap: 1,
  gapAfter,
  requests: [
    { label: 'User program 201', bytes: (ctx) => programRequest(chOf(ctx), ROM), timeout: 1200 },
    { label: 'System settings', bytes: (ctx) => systemRequest(chOf(ctx)), timeout: 1500 },
    { label: 'Type of effect A', bytes: (ctx) => askValue(chOf(ctx), 2, AT.type[0]), timeout: 1000 },
  ],
  fullDump: [...range(ROM, ROM + USERS - 1).map(step), { label: 'System settings', group: 'system settings', entry: 'System settings', bytes: (ctx) => systemRequest(chOf(ctx)), expect: 1, timeout: 1500, seconds: 0.1, accept: (raw) => parse(raw)?.kind === 'system' }],
  // a preset read from the unit has no place in it to go back to
  skipOnSend: (bytes) => { const x = parse(bytes); return x?.kind === 'program' && !isUser(x.n) ? 'a preset: the unit takes programs for user memories only' : null; },
  isOwn: (raw) => !!parse(raw),
  recognise: (raw) => ['program', 'system'].includes(parse(raw)?.kind),
  describe,
  libraryItems,
  simulate,
  objects: [program, system],
  midiNotes: [
    'SysEx F0 4C 0n 24 command ... F7, n the unit\'s MIDI channel (any with Omni on), taken only while the unit shows its PLAY page. No checksum. Bytes of a program are sent as two halves, the upper one first; values as four.',
    '20 kind index value sets one value of what plays: kind 0 and 1 the eight parameters of effect A and B, kind 2 structure, type A, A on, type B, B on, master level, the 12 characters of the name. 21 kind index asks for one: 20 answers. The unit takes parameters without looking at their range.',
    '30 bank number loads a program, 10 bank number data writes one, 11 bank number asks for one. Banks 0 and 1 are the presets, 2 and 3 the user memories, numbers 1-100. 12 system settings, 13 asks for them.',
    'It answers only with MIDI Out set to Out; with Thru it passes on what comes in.',
    'Program changes load what the table on the System page says. Control 7 is the master level, control 4 (64 or more) the ENTER (TAP) key. Notes and everything else are not used.',
  ],
};

export const _test = { unit, fresh, program, system, params, genuine, placesOf, setOther, otherOf, AT, OTHERS, open, blank, labelOf, single, isOn, TYPE_NAMES, LETTERS, numberText, amount };
