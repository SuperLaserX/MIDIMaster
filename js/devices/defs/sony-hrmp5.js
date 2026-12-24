// Sony HR-MP5 (multi effect processor, OS 1.10E): the editor from its EPROM (docs/devices/sony-hrmp5.md). Every parameter, range
// and value text is what the unit's own EDIT pages give (sony-hrmp5-fw.js, written by tools/sony/hrmp5/mp5_fw.mjs); the messages are
// those its OS takes while it shows "MIDI Bulk Receive"; all of it is checked against the OS in an emulator
// (tools/sony/hrmp5/check_mp5.mjs).
//   program   what the unit plays: two effects, each with an equalizer, the way they are connected, levels, six controllers, name and
//             picture. Changes are heard at once; Store writes a user program
//   system    program changes, what is received, display, tuner, clock

import { emptyReport } from '../../core/mainlib/common.js';
import { toBase64 } from '../../core/mainlib/format.js';
import { confirmDialog, downloadBlob } from '../../core/ui/dom.js';
import { programChoices } from '../generic/program-list.js';
import { firmwarePresets, findRecords, withFirmware } from './firmware-presets.js';
import { unitPresets, withUnitPresets } from './unit-presets.js';
import { hashBytes, tidy as tidyReport } from './translate-helpers.js';
import * as FW from './sony-hrmp5-fw.js';
import { signed, bytes64, UNITS, NUMBER, amount, parseText, svgOf } from './sony-values.js';
import { range, list, cap, shown, clampTo, nearestOf, knob, ON } from './sony-dps-kit.js';

const { FIRMWARE, KINDS, LEVEL, ICON, ICONS, SCALES } = FW;
export { FIRMWARE, KINDS, amount };
export const SIZE = 176, USERS = 100;
const FAMILY = 'sony-hrmp5';
/** Texts of every table: [first value, texts]. */
export const TEXTS = FW.TEXTS.map(([lo, t]) => [lo, t.split('|')]);
/** The four blocks of a program: place of its bytes, its types. Numbers as the unit's controllers count them. */
export const BLOCKS = [null, { at: 0x38, g: 'EQ', section: 'eq1', name: 'EQ 1' }, { at: 0x4a, g: 'E1', section: 'fx1', name: 'Effect 1' }, { at: 0x74, g: 'EQ', section: 'eq2', name: 'EQ 2' }, { at: 0x86, g: 'E2', section: 'fx2', name: 'Effect 2' }];
const NAME = 9, CHARS = 21, DATE = 1, ICON_AT = 8, EDIT = 0x64, PLAYING = 0x65;
/** The six controllers: [name, place of the byte with effect and parameter, place of the source]. */
const CONTROLLERS = [['Pedal 1', 0x30], ['Pedal 2', 0x33], ...range(0, 3).map((i) => [`MIDI ${i + 1}`, 0x21 + 4 * i, 0x20 + 4 * i])];

// ------------------------------------------------------------------ messages
const CMD = { clock: 0x10, system: 0x12, program: 0x14, setClock: 0x18, dumpSystem: 0x1a, dumpProgram: 0x1c, byte: 0x20, word: 0x22, swap: 0x26, copy: 0x27 };
const nib = (b) => Array.from(b).flatMap((v) => [v >> 4, v & 15]);
const unnib = (b) => Uint8Array.from({ length: b.length >> 1 }, (_, i) => (b[2 * i] << 4) | b[2 * i + 1]);
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
export const message = (ch, cmd, ...data) => [0xf0, 0x4c, ch & 15, 0x23, cmd, ...data, 0xf7];
export const programRequest = (ch, n) => message(ch, CMD.program, n);
/** A program for user program n (0-99), the edit program (100) or the playing one (101). */
export const programDump = (ch, n, d) => message(ch, CMD.dumpProgram, n, ...nib(d.subarray(0, SIZE)));
const copy = (ch, a, b) => message(ch, CMD.copy, a, b);
const PCS = 128, SYSTEM = PCS + 13; // the system settings as the unit sends them: 128 program changes, 13 bytes
export const systemDump = (ch, d) => message(ch, CMD.dumpSystem, ...nib(d.subarray(0, PCS)), ...d.subarray(PCS, SYSTEM));
/** Goes before what is sent: after a message that was cut off (a pulled cable) the OS takes the next one for its rest, and would write,
 *  copy or exchange the wrong user programs. Key pressure, which it does not use, ends the cut message (routine 1B6F). */
const clean = (ch) => [0xa0 | ch, 0, 0];
/** The program as the unit has it while it plays: both its copies. */
const playMessages = (ch, d) => { const o = Uint8Array.from(d); o[0] |= 0x80; return [clean(ch), programDump(ch, EDIT, o), programDump(ch, PLAYING, o)]; };
const writes = (ch, d, at, n) => [clean(ch), ...[EDIT, PLAYING].flatMap((to) => { const out = []; for (let i = 0; i < n;) { const two = i + 1 < n; out.push(message(ch, two ? CMD.word : CMD.byte, to, ...nib([at + i]), ...nib(d.subarray(at + i, at + i + (two ? 2 : 1))))); i += two ? 2 : 1; } return out; })];

/** What a message of this unit says, or null. */
export function parse(raw) {
  const n = raw?.length;
  if (!(n > 5) || raw[0] !== 0xf0 || raw[1] !== 0x4c || raw[2] > 15 || raw[3] !== 0x23 || raw[n - 1] !== 0xf7) return null;
  const ch = raw[2], b = Array.from(raw).slice(5, -1);
  if (b.some((v) => v > 127)) return null;
  const low = (from = 0, to = b.length) => b.slice(from, to).every((v) => v < 16);
  switch (raw[4]) {
    case CMD.clock: case CMD.system: return b.length ? null : { kind: 'request', what: raw[4] === CMD.clock ? 'clock' : 'system', ch };
    case CMD.program: return b.length === 1 && b[0] < USERS ? { kind: 'request', what: 'program', n: b[0], ch } : null;
    case CMD.setClock: return b.length === 6 ? { kind: 'clock', data: b, ch } : null;
    case CMD.dumpSystem: return b.length === 2 * PCS + 13 && low(0, 2 * PCS) ? { kind: 'system', data: Uint8Array.from([...unnib(b.slice(0, 2 * PCS)), ...b.slice(2 * PCS)]), ch } : null;
    case CMD.dumpProgram: return b.length === 1 + 2 * SIZE && b[0] <= PLAYING && low(1) ? { kind: 'program', n: b[0], data: unnib(b.slice(1)), ch } : null;
    case CMD.byte: case CMD.word: return b.length === (raw[4] === CMD.byte ? 5 : 7) && low(1) ? { kind: 'write', n: b[0], at: (b[1] << 4) | b[2], data: unnib(b.slice(3)), ch } : null;
    case CMD.swap: case CMD.copy: return b.length === 2 ? { kind: raw[4] === CMD.swap ? 'swap' : 'copy', a: b[0], b: b[1], ch } : null;
    default: return null;
  }
}

// ------------------------------------------------------------------ the program
const used = (d) => !!(d[0] & 0x80);

// The presets are in the unit: the editor has their names (21 characters, as the display breaks them) and reads one when it is opened.
const ROM_TEXTS = FW.PRESET_NAMES.split('|'), PRESET_NAMES = ROM_TEXTS.map((t) => t.trim());
export const ROM = ROM_TEXTS.length;
/** The demo unit's presets. of: the check against the unit's own OS puts that unit's presets here. */
export const demoRom = { of: null };
export const preset = (n) => Uint8Array.from((demoRom.of ?? demoPreset)(n));
/** A program of our own that stands for preset n. */
function demoPreset(n) {
  const d = start((n * 7) % KINDS.E1.length, (n * 3 + 2) % KINDS.E2.length); d[0] |= n % 5; d[ICON_AT] = n % ICONS.length;
  return setName(fit(d), ROM_TEXTS[n]);
}
const SPECIAL = [[0x5c, '¥'], [0x7e, '→'], [0x7f, '←']];
const charOf = (c) => SPECIAL.find(([v]) => v === c)?.[1] ?? (c < 0x20 || c > 0x7f ? ' ' : String.fromCharCode(c));
export const nameText = (d) => Array.from(d.subarray(NAME, NAME + CHARS), charOf).join('').trimEnd();
export function setName(d, t) {
  const s = Array.from(String(t)).map((c) => SPECIAL.find(([, x]) => x === c)?.[0] ?? (c.length === 1 && c >= ' ' && c <= '}' && c !== '\\' ? c.charCodeAt(0) : 0x20));
  for (let i = 0; i < CHARS; i++) d[NAME + i] = s[i] ?? 0x20;
  return d;
}
/** Whether block b works; the unit writes 0 for on, FF for off. */
const works = (d, b) => !(d[BLOCKS[b].at] & 0x80);
const setOn = (d, b, on) => { d[BLOCKS[b].at] = on ? 0 : 0xff; };
/** The type of block b (1-4) in a program: its row of KINDS. */
const typeOf = (d, b) => d[BLOCKS[b].at + 1];
export const kindOf = (d, b) => KINDS[BLOCKS[b].g][typeOf(d, b)] ?? KINDS[BLOCKS[b].g][0];
export const kindText = (d) => [2, 4].map((b) => kindOf(d, b)[1]).join(', ');
export const nameOf = (d) => nameText(d).trim() || kindText(d);
const genuine = (d) => (d[0] & 0x3f) < 5 && [1, 2, 3, 4].every((b) => typeOf(d, b) < (b & 1 ? 2 : KINDS[BLOCKS[b].g].length));
/** A new program: two effects as they start, one after the other, flat equalizers, no controllers. */
export function start(one = 0, two = 0) {
  const d = new Uint8Array(SIZE); d[0] = 0x80; d[BLOCKS[2].at + 1] = d[BLOCKS[4].at + 1] = 255;
  setType(d, 2, one); setType(d, 4, two);
  return setName(d, '');
}
/** Another type in a block, as the unit's TYPE key does it: starting values; controllers that moved the block move nothing. */
export function setType(d, b, type) {
  const { at, g } = BLOCKS[b]; if (d[at + 1] === type) return;
  const init = KINDS[g][type][2]; d[at + 1] = type;
  for (let i = 0; i < init.length / 2; i++) d[at + 2 + i] = parseInt(init.substr(2 * i, 2), 16);
  for (const [, to] of CONTROLLERS) if (d[to] >> 5 === b) d[to] = 0;
}

// ------------------------------------------------------------------ values
const CACHE = new Map();
/** The texts of a row, with its unit. */
export function textsOf([, , , unit, , , lo, hi, table]) {
  const id = `${table},${lo},${hi},${unit}`; let t = CACHE.get(id);
  if (!t) {
    t = table === -1 ? ['up', 'held'] : table === null ? range(lo, hi).map(String) : TEXTS[table][1].slice(lo - TEXTS[table][0], hi - TEXTS[table][0] + 1);
    CACHE.set(id, t = t.map((x) => (unit && NUMBER.test(x) ? `${x} ${UNITS[unit]}` : x)));
  }
  return t;
}
const LONG = { 'Doria': 'Dorian', 'Lydia': 'Lydian', 'MLydn': 'Mixolydian', 'Phryg': 'Phrygian', 'Locri': 'Locrian', UNISN: 'unison', NAROW: 'narrow', SIGNL: 'signal', MANL: 'Manual', NORM: 'normal', INV: 'inverse', REV: 'reverse', DYN: 'dynamic', CROSS: 'cross', PRE: 'pre', POST: 'post', FB: 'feedback', OSC: 'oscillator', SIN: 'sine', TRI: 'triangle', SQR: 'square', PgmUp: 'program up', PgmDw: 'program down', PDL1: 'Pedal 1', BYPAS: 'bypass' };
/** A name out of a list as this editor writes it. */
const nice = (t) => LONG[t] ?? (/^IN/.test(t) ? t.replace('IN', 'input ') : t);
/** A value the page does not reach but the unit's own programs hold (the Modulation Delay starts at 501 ms, a step over its top). */
const beyond = ([, , , unit, , , , , table], v) => { const x = table === null ? String(v) : TEXTS[table][1][v - TEXTS[table][0]]; return x === undefined ? `(${v})` : unit && NUMBER.test(x) ? `${x} ${UNITS[unit]}` : x; };
/** The parameter fields of a row, its byte or word at `at`. */
function shape(row, at) {
  const [, , , , word, , lo, hi, table] = row, t = textsOf(row);
  const get = word ? (d) => signed((d[at] << 8) | d[at + 1], 16) : lo < 0 ? (d) => signed(d[at]) : (d) => d[at];
  const set = word ? (d, v) => { d[at] = (v >> 8) & 0xff; d[at + 1] = v & 0xff; } : (d, v) => { d[at] = v & 0xff; };
  const base = { offset: at, size: word ? 2 : 1, get, set };
  if (table === -1) return { ...base, options: list(t), control: 'switch' };
  const scale = t.length > 12 && t.filter((x) => !Number.isFinite(amount(x))).length < 3;
  if (scale) return { ...base, min: lo, max: hi, ...knob, format: (v) => t[v - lo] ?? beyond(row, v), parse: (x) => { const v = parseText(x, t, lo); return v === null ? null : clampTo(v, lo, hi); } };
  const options = list(t.map(nice), lo);
  // a few of the unit's own presets hold numbers its pages do not reach
  return { ...base, options, control: t.length === 2 ? 'switch' : 'list', dynamic: (d) => { const v = get(d); return v < lo || v > hi ? { options: [...options, [v, `(${v})`]], control: 'list' } : {}; } };
}

// ------------------------------------------------------------------ names, cards and help of the rows
const WORDS = [[/\bFREQ\b|\bFreq\b/g, 'frequency'], [/\bfc\b/g, 'frequency'], [/\bInit\b/g, 'initial'], [/\bTgt\b/g, 'target'], [/\bPDLY\b/g, 'predelay'], [/\bEnv\b|\bENV\b/g, 'envelope'], [/\bTRIG\b/g, 'trigger'], [/\bREC\b/g, 'record'], [/\bOSC\b/g, 'oscillator'], [/\bOUT\b/g, 'output'], [/ON\/OFF/, 'on/off']];
function wordsOf(long) {
  const t = WORDS.reduce((s, [re, to]) => s.replace(re, to), long);
  return cap(t.split(' ').map((w, i) => (/^[A-Z][a-z]+\d?$/.test(w) && i ? w.toLowerCase() : w)).join(' '));
}
const TIMES = /^(Delay (Time|Mix|Level)|Feedback|Release Level|Direct Delay|Time Fine|Tempo|Note$)/;
/** The card of a row and its name there. */
function placeOf(kind, name, long, b) {
  const main = BLOCKS[b].name, is = (...k) => k.includes(name);
  let m;
  if (BLOCKS[b].g === 'EQ') return (m = /^(Low|Hi) (Freq|Gain) ch(\d)$/.exec(long)) ? [`${main}, channel ${m[3]}`, `${m[1] === 'Hi' ? 'High' : 'Low'} ${m[2] === 'Freq' ? 'frequency' : 'gain'}`] : [main, wordsOf(long)];
  if (/^Effect (ON|Balance)/.test(long)) return [main, wordsOf(long)];
  if ((m = /^Band(\d) (FREQ|Gain|Q) ch(\d)$/.exec(long))) return [`Equalizer, channel ${m[3]}`, `Band ${m[1]} ${m[2] === 'Q' ? 'Q' : m[2] === 'Gain' ? 'gain' : 'frequency'}`];
  if ((m = /^EQ Total Level ch(\d)$/.exec(long)) && is('4PEQ')) return [`Equalizer, channel ${m[1]}`, 'Total level'];
  if ((m = /^(LPF|PEQ) (.*)$/.exec(long)) && is('DyFIL')) return [m[1] === 'LPF' ? 'Low pass filter' : 'Parametric EQ', wordsOf(m[2])];
  if (is('DyFIL')) return [/^EQ/.test(long) ? 'Parametric EQ' : 'Control', wordsOf(long.replace(/^EQ /, ''))];
  if ((m = /^SHG(\d) (.*)$/.exec(long))) return [`Sub harmonic ${m[1]}`, wordsOf(m[2].replace(/^ENV /, '').replace(/^OUT /, 'Output '))];
  if ((m = /^Note Interval \((.*)\)$/.exec(long))) return ['Note intervals', cap(m[1].replace(/^b(\d\S*)$/, 'flat $1'))];
  if ((m = /^(?:Delay|Feedback|LPF)(\d) /.exec(long)) && is('DbDLY')) return [`Delay ${m[1]}`, wordsOf(long.replace(/^(\w+)\d/, '$1').replace(/^Delay /, ''))];
  if ((m = /^Tap(\d) (Time|Level)/.exec(long))) return [m[2] === 'Time' ? 'Tap times' : 'Tap levels', wordsOf(long.replace(/^Tap(\d) (Time ?|Level)/, 'Tap $1 ')).trim()];
  if (/ER\d? (Time|Level)/.test(long)) return ['Early reflections', wordsOf(long)];
  if ((m = /^(Center) (.*)$/.exec(long))) return ['Center', wordsOf(m[2])];
  if (is('GtREV') && /^(Envelope|Release|Gate)/.test(long)) return ['Gate', wordsOf(long)];
  if (/^(Size|Spread|Presence|Rotate|Reverb Time|Predelay)/.test(long) && !is('GATE')) return ['Reverb', wordsOf(long)];
  if (is('SwDLY', 'DcDLY', 'DcREV') && !/^(Delay|Feedback|LPF)/.test(long)) return ['Control', wordsOf(long)];
  if (is('A.PAN') && /^(Trigger|Signal|TRIG|$)/.test(long)) return ['Trigger', wordsOf(long || 'TRIG Key')];
  if (/^(LFO|Depth|Step|Panning)/.test(long) && !is('ROTRY')) return ['Modulation', wordsOf(long)];
  if (/^[LH]PF/.test(long)) return ['Filter', wordsOf(long)];
  if (is('FREEZ')) return [/Point/.test(long) ? 'Playback' : /Play/.test(long) ? 'Playback' : 'Recording', wordsOf(long)];
  if (is('HdDLY') && /REC/.test(long)) return [main, wordsOf(long)];
  if (TIMES.test(long) || (is('PHASE') && /^Delay/.test(long))) return ['Delay', wordsOf(long)];
  return [main, wordsOf(long)];
}
const HELP = [
  [/ON\/OFF/, 'Off: the sound passes unchanged'], [/^Effect Balance|^Delay Mix/, 'Direct sound : effect sound. Type the share of the effect'], [/^LFO Phase/, 'How far the LFOs of the two channels are apart, in degrees'], [/^LFO Freq/, 'Speed'], [/^LFO Wave/, 'The way it moves'], [/^Depth/, 'How far it moves'],
  [/^Feedback Mode|^Feedback\d Mode/, 'Cross: each channel feeds the other'], [/^Feedback/, 'How much comes back; minus: turned over'], [/^Direct Delay/, 'Delay of the direct sound'], [/^Direct Blend/, 'Direct sound mixed in'], [/^Release Level/, 'How loud the repeats go on after the effect is turned off'],
  [/^Time Fine/, 'Fine adjustment of the time'], [/^Tempo/, 'The delay time as quarter notes a minute'], [/^Note$/, 'The note value of the delay: 8D is a dotted eighth, 8/3 a triplet eighth'], [/^Note Interval/, 'How far this note, counted from the key, is moved. A change makes the scale User'], [/^Tap\d Time/, 'Time of this tap'], [/^Tap\d Level/, 'Level of this tap'],
  [/Predelay|PDLY/, 'Time before it starts'], [/^Reverb Time/, 'How long it takes to die away'], [/^Size/, 'Size of the room'], [/^Spread/, 'How wide and dense the sound spreads'], [/^Presence/, 'More or less of the high frequencies'], [/^Rotate High/, 'How long the highs last against the reverb time'], [/^Rotate Low/, 'The lows in the reverb'], [/ER\d? Time/, 'Time of this early reflection; cross: from the other channel'], [/ER\d? Level/, 'Level of this early reflection'],
  [/Threshold/, 'Level where it starts to work'], [/^Sensitivity|Sensitivity$|^Control Sense/, 'How strongly it follows the control signal'], [/^Attack|Attack$/, 'Time to its full effect'], [/^Release|Release$/, 'Time to go back'], [/^TRIG Mask/, 'For this long no new trigger is taken'], [/^Control Source|^Modulation Source|^REC Source/, 'What it works from: a channel, an input, both, or the manual value'], [/^Control Polarity/, 'Inverse: works the other way round'], [/^Control Target/, 'Which place is turned down: before or after the effect, or the feedback'], [/^Manual/, 'Its place without a control signal'],
  [/^Ratio/, 'How strongly loud parts are turned down'], [/^Gate Time/, 'How long it stays open'], [/^(Output )?Level/, 'Loudness after it'], [/^Pitch Fine|^Pitch$/, 'How far the pitch moves'], [/^Pitch ch/, 'How far the pitch moves; 100 cents are a semitone'], [/^Pitch/, 'How far the pitch moves'], [/^Base Key/, 'The key of the piece'], [/^Scale/, 'The scale: sets the twelve intervals below'],
  [/^Trigger Select/, 'What starts the panning: by itself, the key, or a signal'], [/^Panning Step/, 'The part of a turn it moves with each trigger'], [/^REC Trigger/, 'Held: records what is then repeated'], [/^REC Ready/, 'Held: gets ready to record'], [/^REC Key/, 'Held: records, when the mode is Key'], [/^Play Key/, 'Held: plays what was recorded'], [/^$/, 'Held: starts the panning, when the trigger is Key'], [/^Recording Mode/, 'Auto: records when the signal passes the threshold'], [/Point/, 'Place in the recording'],
  [/^Speed Select/, 'Slow or fast rotors'], [/^Speed Ratio/, 'Speeds up or slows down both'], [/^Speaker Balance/, 'Horn : rotor'], [/^Drive|^Gain ch/, 'How hard it is driven'], [/Color/, 'Character of the distortion'], [/^Tone/, 'Brightness'], [/^Noise Red/, 'How strongly hiss is taken away'], [/^Resonance/, 'How sharp the notches are'], [/^Step/, 'Speed at which it moves in steps; OFF: smoothly'],
  [/Form/, 'The way the envelope runs: straight (LIN) or curved (EXP)'], [/Direction/, 'Reverse: rises in place of falling'], [/Env(elope)? Time/, 'Length of the envelope'], [/^Cancel/, 'Place of the voice to take out, between the channels'], [/(FREQ|Freq|Frequency|fc)/, 'Its frequency'], [/ Q /, 'Width of the band: higher is narrower'], [/Gain/, 'Boost or cut'], [/Mode/, 'How it works'], [/Time|Length/, 'Time. Type ms or s'], [/Level/, 'Loudness'],
];
const helpOf = (long) => HELP.find(([re]) => re.test(long))?.[1] ?? wordsOf(long);

// ------------------------------------------------------------------ parameters
const params = [];
const structureText = ['Effect 1, then effect 2', 'Effect 2, then effect 1', 'Side by side, one input', 'Two inputs, one output', 'Two separate effects'];
const ICON_NAMES = ['Guitarist', 'Guitar amp', 'Picking hand', 'Electric guitar', 'Acoustic guitar', 'Bass guitar', 'Congas', 'Drum kit', 'Bass drum', 'Snare drum', 'Cymbal', 'Female singer', 'Male singer', 'Saxophone', 'Trumpet', 'Violin', 'Grand piano', 'Organ', 'Synthesizer', 'Solo', 'Backing', 'Rhythm', 'Live', 'Sampler', 'Mix down', '2 mix'];
const twoDigits = (v) => v.toString(16).padStart(2, '0');
const dateOf = (d) => (d[DATE + 1] ? `20${twoDigits(d[DATE])}-${twoDigits(d[DATE + 1])}-${twoDigits(d[DATE + 2])} ${twoDigits(d[DATE + 3])}:${twoDigits(d[DATE + 4])}`.replace(/^20([89]\d)/, '19$1') : '--');
params.push(
  { key: 'structure', label: 'Structure', group: 'Program', section: 'main', offset: 0, size: 1, get: (d) => d[0] & 0x3f, set: (d, v) => { d[0] = (d[0] & 0xc0) | v; }, options: structureText.map((t, i) => [i, `${i + 1}: ${t}`]), control: 'list', help: 'How the two effects are connected' },
  { key: 'icon', label: 'Picture', group: 'Program', section: 'main', offset: ICON_AT, options: list(ICON_NAMES), control: 'list', help: 'The picture the display shows with the program' },
  { key: 'protect', label: 'Protect', group: 'Program', section: 'main', offset: 0, size: 1, get: (d) => (d[0] >> 6) & 1, set: (d, v) => { d[0] = (d[0] & 0xbf) | (v << 6); }, options: ON, control: 'switch', help: 'On: the unit\'s own SAVE does not overwrite the program. Store here does all the same' },
  { key: 'date', label: 'Saved', group: 'Program', section: 'main', offset: DATE, size: 1, ...shown((d) => d.subarray(DATE, DATE + 5).reduce((p, x) => p * 256 + x, 0), () => ''), dynamic: (d) => ({ options: [[d.subarray(DATE, DATE + 5).reduce((p, x) => p * 256 + x, 0), dateOf(d)]] }), help: 'When the program was stored' },
  ...LEVEL.map((row) => ({ key: `level${row[5]}`, label: wordsOf(row[2]), group: 'Levels', section: 'main', ...shape(row, row[5]), help: /^Eff/.test(row[2]) ? 'Loudness of the effects' : 'Loudness of the direct sound. Not used while the unit\'s Direct Level Mode is OFF' })),
);
/** The twelve note intervals the unit works out for a pitch, a key and a scale. */
export function intervals(pitch, key, scale) {
  const mask = SCALES[scale], out = Array(12).fill(0);
  if (!mask || !pitch) return out;
  return out.map((_, k) => {
    let n = 0, left = Math.abs(pitch); const dir = Math.sign(pitch);
    while (left) { n += dir; if ((mask >> ((((k + n) % 12) + 12) % 12)) & 1) left--; }
    return n;
  });
}
export const keyOf = (b, type, at) => `b${b}_${type}_${at}`;
for (const b of [1, 2, 3, 4]) {
  const { at, g, section, name: main } = BLOCKS[b], kinds = KINDS[g], eq = g === 'EQ';
  params.push(
    { key: `on${b}`, label: 'On', group: main, section, offset: at, size: 1, get: (d) => (works(d, b) ? 1 : 0), set: (d, v) => setOn(d, b, v), options: ON, control: 'switch', help: helpOf('ON/OFF') },
    eq ? { key: `type${b}`, label: 'Position', group: main, section, offset: at + 1, options: [[0, 'before the effect'], [1, 'after the effect']], control: 'list', help: 'Where the equalizer works' }
      : { key: `type${b}`, label: 'Type', group: main, section, offset: at + 1, options: list(kinds.map(([, t]) => t)), control: 'list', relayout: true, set: (d, v) => setType(d, b, v), help: 'What the effect does. A new one starts with the unit\'s own values' },
  );
  const rows = eq ? [[null, kinds[0]]] : kinds.map((k, i) => [i, k]);
  for (const [type, [name, , , list_]] of rows) for (const row of list_) {
    if (row[5] < 2) continue; // on and off, the place of an equalizer: above
    const [group, full] = placeOf(type, name, row[2], b), label = full.startsWith(`${group} `) ? cap(full.slice(group.length + 1)) : full, is = type === null ? () => true : (d) => d[at + 1] === type, fields = shape(row, at + row[5]), more = fields.dynamic;
    params.push({ key: keyOf(b, type ?? 'eq', row[5]), label, group, section, ...fields, row, block: b, type, momentary: row[8] === -1, help: helpOf(row[2]), dynamic: (d) => (is(d) ? more?.(d) ?? {} : { hidden: true }) });
  }
}
// the Intelligent Pitch: pitch, key and scale set the twelve intervals, an interval makes the scale User
const PITCHER = KINDS.E1.findIndex(([n]) => n === 'I.PCH'), PITCH_AT = BLOCKS[2].at, USER_SCALE = 7;
for (const p of params.filter((x) => x.type === PITCHER && x.block === 2)) {
  const at = p.offset - PITCH_AT, set = p.set;
  if ([2, 4, 5].includes(at)) { p.span = [PITCH_AT + 2, 22]; p.set = (d, v) => { set(d, v); if (d[PITCH_AT + 5] !== USER_SCALE) intervals(signed(d[PITCH_AT + 2]), d[PITCH_AT + 4], d[PITCH_AT + 5]).forEach((n, i) => { d[PITCH_AT + 12 + i] = n & 0xff; }); }; }
  if (at >= 12) { p.span = [PITCH_AT + 2, 22]; p.set = (d, v) => { set(d, v); d[PITCH_AT + 5] = USER_SCALE; }; }
}

// ------------------------------------------------------------------ controllers
const SOURCES = [...range(0, 31).map((c) => [c, `Control ${c}`]), ...range(32, 88).map((v) => [v, `Control ${v + 32}`]), [89, 'Note number'], [90, 'Note velocity'], [91, 'Pitch bend'], [92, 'Channel pressure']];
const TARGETS = [[0, 'off'], [2, 'Effect 1'], [1, 'EQ 1'], [4, 'Effect 2'], [3, 'EQ 2'], [5, 'Levels']];
const choices = new Map();
/** What a controller can move in block b: [place, name]. */
export function targetsOf(d, b) {
  if (!b || b > 5) return [[0, '--']];
  const id = b === 5 ? 'level' : `${BLOCKS[b].g}${typeOf(d, b)}`; let c = choices.get(id);
  if (!c) choices.set(id, c = (b === 5 ? LEVEL : kindOf(d, b)[3]).filter((r) => r[9]).map((r) => [r[0], r[0] || b === 5 ? wordsOf(r[2] || 'TRIG Key') : 'On/off']));
  return c;
}
for (const [name, to, source] of CONTROLLERS) {
  const id = name.replace(' ', '').toLowerCase(), base = { group: name, section: 'control', size: 1 }, off = (d) => d[to] >> 5 === 0, live = (d) => (off(d) ? { hidden: true } : {});
  if (source !== undefined) params.push({ ...base, key: `${id}_source`, label: 'Source', offset: source, options: SOURCES, control: 'list', help: 'What moves it: a control change, note, bend or pressure' });
  params.push(
    { ...base, key: `${id}_block`, label: 'Moves', offset: to, get: (d) => d[to] >> 5, set: (d, v) => { if (d[to] >> 5 !== v) d[to] = v << 5; }, options: TARGETS, control: 'list', help: 'The part of the program it moves' },
    { ...base, key: `${id}_param`, label: 'Parameter', offset: to, get: (d) => d[to] & 31, set: (d, v) => { d[to] = (d[to] & 0xe0) | v; }, options: [[0, '--']], control: 'list', dynamic: (d) => (off(d) ? { hidden: true } : { options: targetsOf(d, d[to] >> 5) }), help: 'What it moves there' },
    { ...base, key: `${id}_link`, label: 'Link', offset: to + 1, get: (d) => d[to + 1] >> 7, set: (d, v) => { d[to + 1] = (d[to + 1] & 0x7f) | (v << 7); }, options: ON, control: 'switch', dynamic: live, help: 'On: moves the same parameter of the other channel too' },
    { ...base, key: `${id}_center`, label: 'Center', offset: to + 1, get: (d) => d[to + 1] & 0x7f, set: (d, v) => { d[to + 1] = (d[to + 1] & 0x80) | v; }, min: 0, max: 100, ...knob, format: (v) => `${v} %`, parse: (t) => clampTo(amount(t), 0, 100), dynamic: live, help: 'The place of the pedal or controller where the parameter keeps its own value' },
    { ...base, key: `${id}_sens`, label: 'Sensitivity', offset: to + 2, get: (d) => signed(d[to + 2]), set: (d, v) => { d[to + 2] = v & 0xff; }, min: -100, max: 100, ...knob, format: (v) => `${v} %`, parse: (t) => clampTo(amount(t), -100, 100), dynamic: live, help: 'How far it moves the parameter; minus: the other way' },
  );
}

// ------------------------------------------------------------------ pictures: structures, program icons, EQ curves
/** A structure as the unit's STRCT page draws it: inputs at the left, the two effects by name, outputs at the right. */
export function drawStructure(value, d) {
  const [svg, el] = svgOf(208, 76), box = (x, y, b) => { const t = d ? kindOf(d, b)[1] : ''; el('rect', { x, y, width: 72, height: 28, rx: 3, fill: 'none', stroke: 'currentColor' }); el('text', { x: x + 36, y: y + 12, 'text-anchor': 'middle', 'font-size': 10, fill: 'currentColor' }, `Effect ${b / 2}`); if (t) el('text', { x: x + 36, y: y + 23, 'text-anchor': 'middle', 'font-size': 8, fill: 'currentColor', ...(t.length > 15 ? { textLength: 66, lengthAdjust: 'spacingAndGlyphs' } : {}) }, t); };
  const line = (...p) => el('path', { d: `M${p.map((x) => x.join(' ')).join(' L')}`, fill: 'none', stroke: 'currentColor' });
  if (value < 2) { box(24, 24, value ? 4 : 2); box(112, 24, value ? 2 : 4); line([4, 38], [24, 38]); line([96, 38], [112, 38]); line([184, 38], [204, 38]); return svg; }
  box(68, 6, 2); box(68, 42, 4);
  if (value === 2) { line([8, 38], [40, 38], [40, 20], [68, 20]); line([40, 38], [40, 56], [68, 56]); } else { line([8, 20], [68, 20]); line([8, 56], [68, 56]); el('text', { x: 20, y: 16, 'font-size': 8, fill: 'currentColor' }, 'ch1'); el('text', { x: 20, y: 52, 'font-size': 8, fill: 'currentColor' }, 'ch2'); }
  if (value === 4) { line([140, 20], [200, 20]); line([140, 56], [200, 56]); } else { line([140, 20], [168, 20], [168, 56], [140, 56]); line([168, 38], [200, 38]); }
  return svg;
}
/** A program picture, dot by dot as on the display. */
export function drawIcon(value) {
  const [svg, el] = svgOf(ICON.w * 3, ICON.h * 3); let path = '';
  Array.from(ICONS[value] ?? '').forEach((c, i) => { const v = parseInt(c, 16); for (let k = 0; k < 4; k++) if (v & (8 >> k)) { const n = 4 * i + k, x = n % ICON.w, y = Math.floor(n / ICON.w); if (y < ICON.h) path += `M${3 * x} ${3 * y}h3v3h-3z`; } });
  el('path', { d: path, fill: 'currentColor' });
  return svg;
}
const hz = (_v, _k, text) => amount(text), qv = (_v, _k, text) => parseFloat(text);
const groupInfo = {};
for (const b of [1, 3]) for (const ch of [1, 2]) groupInfo[`${BLOCKS[b].name}, channel ${ch}`] = { eq: { range: 24, hz, bands: [{ type: 'lowshelf', label: 'Low', on: `on${b}`, freq: keyOf(b, 'eq', 5 + ch), gain: keyOf(b, 'eq', 1 + ch) }, { type: 'highshelf', label: 'High', on: `on${b}`, freq: keyOf(b, 'eq', 7 + ch), gain: keyOf(b, 'eq', 3 + ch) }] } };
const PEQ = KINDS.E2.findIndex(([n]) => n === '4PEQ'), peqRow = (long) => KINDS.E2[PEQ][3].find((r) => r[2] === long);
for (const ch of [1, 2]) groupInfo[`Equalizer, channel ${ch}`] = { eq: { range: 24, hz, qv, bands: range(1, 4).map((n) => ({ type: 'peak', label: `Band ${n}`, on: 'on4', ...Object.fromEntries([['freq', 'FREQ'], ['gain', 'Gain'], ['q', 'Q']].map(([k, t]) => [k, keyOf(4, PEQ, peqRow(`Band${n} ${t} ch${ch}`)[5])])) })) } };
for (const p of params) groupInfo[p.group] ??= { envelope: false }; // attack and release here are times of a detector
const layout = [...new Set(params.map((p) => p.group))].map((group) => ({ group, ...(/^Equalizer, channel/.test(group) ? { rows: ['Total', 1, 2, 3, 4].map((n) => { const l = n === 'Total' ? 'Total level' : `Band ${n}`; return { label: n === 'Total' ? 'All' : l, keys: params.filter((p) => p.group === group && p.label.startsWith(l)).map((p) => p.key) }; }) } : {}) }));
groupInfo.Program = { draw: ({ data }) => { const box = document.createElement('div'); box.className = 'row'; box.append(drawStructure(data[0] & 0x3f, data), drawIcon(data[ICON_AT])); return box; } };

// ------------------------------------------------------------------ the unit
// used: [user program] -> does it hold one (as last seen). owed: the user program that reading what plays has changed and not yet
// put back, {n, was: its bytes, lent: what stood there meanwhile (null: not known), stale: left by an
// earlier session, which could not tell what stood there}. drop: forgets it
const fresh = () => ({ sysRead: false, used: null, owed: null, reading: null, timer: null, drop: null });
const unit = fresh();
const ask = async (api, msg, ok, timeout) => { api.send([clean(chOf(api.ctx))]); const r = await api.g.client.request(Uint8Array.from(msg), { match: (_x, raw) => { const y = parse(raw); return !!y && ok(y); }, timeout }); return parse(r.raw ?? r); };
const askProgram = (api, n) => ask(api, programRequest(chOf(api.ctx), n), (y) => y.kind === 'program' && y.n === n, 1500);
const NOT_READY = 'The unit does not answer. It takes MIDI messages of this editor only while its display shows MIDI Bulk Receive (SYSTEM, MIDI1, B-Rx)';
const sameBytes = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const kept = (api) => (api.g.demo ? null : api.g.host?.device);
/** What is owed to the unit, also kept with this device's settings: the program that closes may be this one. */
function owe(api, owed) {
  unit.owed = owed; unit.drop = () => owe(api, null);
  kept(api)?.update?.({ hrmp5Owed: owed && { n: owed.n, was: toBase64(owed.was), lent: owed.lent && toBase64(owed.lent) } });
  if (!owed) { clearInterval(unit.timer); unit.timer = null; api.g.leaveGuards?.delete('hrmp5'); } else if (!api.g.leaveGuards?.has('hrmp5')) api.g.leaveGuards?.set('hrmp5', { asks: () => !!unit.owed && !unit.owed.stale, ask: () => leaving(api) });
}
/** One try to put back what is owed: true when the unit has it. Throws when the unit does not answer. */
async function giveBack(api) {
  for (let i = 0; i < 3; i++) {
    const { owed } = unit; if (!owed) return true;
    const now = (await askProgram(api, owed.n)).data;
    if (unit.owed !== owed) return !unit.owed;
    if (sameBytes(now, owed.was)) { owe(api, null); return true; }
    if (owed.stale) return false;
    if (owed.lent && !sameBytes(now, owed.lent)) { owe(api, null); return true; } // somebody stored another program there since: that one stays
    if (i < 2) api.send([clean(chOf(api.ctx)), programDump(chOf(api.ctx), owed.n, owed.was)]);
  }
  return false;
}
const owedText = () => { const { n, was } = unit.owed; return `User program U${n + 1} may still hold a copy of the playing program. It ${used(was) ? `held "${nameOf(was)}"` : 'was empty'} before.`; };
const later = 'MIDIMaster keeps what was there and puts it back as soon as the unit answers. Check the cables and that the display shows MIDI Bulk Receive, and store nothing there on the unit until then.';
/** Tries again until the unit answers. */
function keepTrying(api) {
  clearInterval(unit.timer); let busy = false;
  unit.timer = setInterval(async () => {
    if (api.g.destroyed || !unit.owed) { clearInterval(unit.timer); return; }
    if (busy || unit.reading || api.g.job || api.g.connected === false) return;
    const { n } = unit.owed; busy = true;
    try {
      const done = await giveBack(api); if (done) api.toast?.(`U${n + 1} is as it was.`, 'good'); else if (unit.owed?.stale) { clearInterval(unit.timer); unit.timer = null; }
      api.g.emit?.('refresh');
    } catch { /* still silent */ } finally { busy = false; }
  }, 5000);
  unit.timer.unref?.();
}
/** The question before the device closes while something is owed: true to leave. */
async function leaving(api) {
  await unit.reading?.catch(() => null);
  if (unit.owed) await giveBack(api).catch(() => null);
  return !unit.owed || confirmDialog('Leave the HR-MP5?', `${owedText()} The unit does not answer, so it could not be put back yet. MIDIMaster keeps the copy and tries again when you open the HR-MP5 next time.`, 'Leave', true);
}
/** What an earlier session still owes: put back if the unit answers and the place holds what was left there. */
async function restoreOwed(g) {
  const o = g.host?.device?.value?.hrmp5Owed; unit.owed = null; if (!o) return;
  const api = { g, get ctx() { return g.ctx; }, send: (out) => { for (const x of out) g.client.send(Uint8Array.from(x)).catch(() => {}); } };
  owe(api, { n: o.n, was: bytes64(o.was), lent: o.lent ? bytes64(o.lent) : null, stale: !o.lent });
  keepTrying(api);
}
/** The place to borrow: an empty user program, else U100. The unit is asked for it, so its bytes are here before it changes. */
async function toBorrow(api) {
  const known = unit.used ??= [], order = range(0, USERS - 1).reverse(), look = async (n) => { const x = await askProgram(api, n); known[n] = used(x.data); return { n, was: x.data }; };
  for (const n of order) if (known[n] === false) { const x = await look(n); if (!known[n]) return x; }
  for (const n of order) if (known[n] === undefined) { const x = await look(n); if (!known[n]) return x; }
  return look(USERS - 1);
}
/** The playing program. The unit sends user programs only: a copy of its edit program stands in one for a moment. */
function readPlaying(api) { return (unit.reading ??= borrow(api).finally(() => { unit.reading = null; })); }
async function borrow(api) {
  const silent = (err) => { if (err?.cancelled) throw err; throw new Error(unit.owed ? `The unit stopped answering. ${owedText()} ${later}` : NOT_READY, { cause: err }); };
  if (unit.owed) { let done; try { done = await giveBack(api); } catch (err) { silent(err); } if (!done) throw new Error(`${owedText()} ${unit.owed?.stale ? 'Choose Put it back or Leave it as it is first.' : 'The unit does not take it back.'}`); }
  let place; try { place = await toBorrow(api); } catch (err) { silent(err); } // nothing is changed in a unit that does not answer
  owe(api, { ...place, lent: null });
  api.send([copy(chOf(api.ctx), EDIT, place.n)]);
  let x = null, lost = null, back = false;
  try { x = (await askProgram(api, place.n)).data; if (unit.owed) owe(api, { ...unit.owed, lent: x }); } catch (err) { lost = err; }
  for (let i = 0; i < 2 && !back; i++) try { back = await giveBack(api); if (!back) break; } catch (err) { lost ??= err; if (err?.cancelled) break; }
  if (!back) { keepTrying(api); api.g.emit?.('refresh'); if (!x) silent(lost); api.toast?.(`${owedText()} ${later}`, 'bad', 15000); }
  if (!x) { if (lost?.cancelled) throw lost; throw new Error('The unit did not send the program. Its user programs are as they were. Try again.', { cause: lost }); }
  if (!used(place.was) && sameBytes(x, place.was)) throw new Error('The unit did not take the message to copy its program. Its user programs are as they were. Try again.');
  if (!genuine(x)) throw new Error('The unit sent no program');
  x = Uint8Array.from(x); x[0] |= 0x80;
  return x;
}
async function readUser(api, i) {
  await unit.reading?.catch(() => null); // a borrowed place is not read as what it holds
  let x;
  try { x = await askProgram(api, i); } catch (err) { if (err?.cancelled) throw err; throw new Error(NOT_READY, { cause: err }); }
  if (!used(x.data)) throw new Error(`User program U${i + 1} is empty`);
  return x.data;
}
/** A program for a user memory: marked as used, with this computer's time. */
function stamped(d, now = new Date()) {
  const o = Uint8Array.from(d), bcd = (v) => parseInt(String(v % 100), 16);
  o[0] |= 0x80; o.set([now.getFullYear(), now.getMonth() + 1, now.getDate(), now.getHours(), now.getMinutes()].map(bcd), DATE);
  return o;
}
const userName = (n, ctx) => ctx?.names?.program?.get?.(`1:${n}`);
// Only the unit's own panel loads a preset, and not while MIDI Bulk Receive is shown: the user loads it, the editor reads what plays
// and keeps it (unit-presets.js); or all come from a copy of the user's EPROM.
export const firmware = firmwarePresets({
  id: FAMILY, unit: 'HR-MP5', what: 'presets', why: 'The HR-MP5 loads its presets only from its own panel.', file: "the HR-MP5's program EPROM (128 KB)", size: ROM * SIZE,
  find: (image) => { const at = findRecords(image, ROM_TEXTS.map((t) => setName(new Uint8Array(SIZE), t).slice(NAME, NAME + CHARS)), SIZE, NAME), t = at < 0 ? null : image.slice(at, at + ROM * SIZE); return t && range(0, ROM - 1).every((i) => genuine(t.subarray(i * SIZE, (i + 1) * SIZE))) ? t : null; },
});
/** Preset i of the user's EPROM, or null. */
function fromFirmware(i) { const d = firmware.whole()?.slice(i * SIZE, (i + 1) * SIZE) ?? null; if (d) d[0] |= 0x80; return d; }
async function readPreset(api, i) {
  if (api.g.demo) return preset(i);
  if (!(await api.confirm('Read a preset', `On the HR-MP5 press EXIT and load preset P${i + 1}. Then show MIDI Bulk Receive again (SYSTEM, MIDI1, B-Rx) and press Read.`, 'Read'))) throw new Error(`Preset P${i + 1} was not read.`);
  const d = await readPlaying(api);
  if (nameText(d) !== ROM_TEXTS[i].trimEnd()) throw new Error(`The HR-MP5 has "${nameOf(d)}" loaded, not preset P${i + 1}. Load P${i + 1} on it, show MIDI Bulk Receive again and try once more.`);
  return d;
}
export const presets = unitPresets({ id: FAMILY, unit: 'HR-MP5', what: 'presets', count: ROM, size: SIZE, read: readPreset });
/** Preset i: from the user's EPROM, kept from before, or read from the unit now. */
const romPreset = async (api, i) => fromFirmware(i) ?? presets.fetch(api, i);
const numberText = (n) => (n >= USERS ? `U${n - USERS + 1}` : `P${n + 1}`); // as the program change table counts: presets first
const recallMessages = (i, ctx) => [clean(chOf(ctx)), ...[EDIT, PLAYING].map((to) => copy(chOf(ctx), i, to))];

const program = {
  key: 'program', page: 'Program', icon: '◆', label: 'Program', size: SIZE, cols: 6,
  init: () => start(),
  params,
  sections: [{ key: 'main', label: 'Program' }, { key: 'eq1', label: 'EQ 1' }, { key: 'fx1', label: 'Effect 1' }, { key: 'eq2', label: 'EQ 2' }, { key: 'fx2', label: 'Effect 2' }, { key: 'control', label: 'Controllers' }],
  layout,
  groupInfo,
  galleries: [
    { key: 'structures', page: 'Structures', icon: '▦', param: 'structure', after: 'main', note: 'How the two effects are connected.', label: (v) => `${v + 1}: ${structureText[v]}`, draw: ({ value, data }) => drawStructure(value, data) },
    { key: 'pictures', page: 'Pictures', icon: '▣', param: 'icon', after: 'main', note: 'The picture on the unit\'s display.', label: (v) => ICON_NAMES[v], draw: ({ value }) => drawIcon(value) },
  ],
  nameField: {
    length: CHARS, get: nameText, set: setName, chars: `${range(0x20, 0x7d).filter((c) => c !== 0x5c).map((c) => String.fromCharCode(c)).join('')}¥→←`, label: 'Name',
    send: (d, ctx) => writes(chOf(ctx), d, NAME, CHARS),
    help: 'Up to 21 characters. The unit shows the first 15 as the name; the last 6 usually say what the pedal moves',
  },
  note: 'Get from device puts a copy of the playing program into an empty user program for a moment (U100 if none is empty), then puts back what was there. The unit sends its user programs only, so there is no other way to read what plays. This happens only when you press Get from device. What the place held is read first, written back and compared; if the cable is pulled meanwhile, MIDIMaster keeps it and puts it back when the unit answers again. Changes are heard at once. They are lost when the unit loads another program: Store below keeps them.',
  warning: () => (unit.owed && !unit.reading ? `${owedText()} ${unit.timer ? later : 'Put it back, or save it as a file.'}` : null),
  actions: [
    { label: 'Put it back', title: 'Write what the borrowed user program held before', available: () => !!unit.owed && !unit.reading, run: async (api) => { const { n } = unit.owed; owe(api, { ...unit.owed, stale: false }); let done = false; try { done = await giveBack(api); } catch (err) { throw new Error(`${owedText()} ${NOT_READY}`, { cause: err }); } if (!done) throw new Error(`${owedText()} The unit does not take it back.`); api.toast?.(`U${n + 1} is as it was.`, 'good'); api.refresh?.(); } },
    { label: 'Leave it as it is', title: 'Keep what the user program holds now', available: () => !!unit.owed?.stale && !unit.timer, run: (api) => { owe(api, null); api.refresh?.(); } },
    { label: 'Save the copy', title: 'What the borrowed user program held before, as a file', available: () => !!unit.owed && !unit.reading, run: (api) => { const { n, was } = unit.owed; downloadBlob(Uint8Array.from(programDump(chOf(api.ctx), n, was)), `HR-MP5 U${n + 1} ${used(was) ? nameOf(was).replace(/[^\w -]+/g, '_') : 'empty'}.syx`, 'application/octet-stream'); } },
  ],
  fetch: readPlaying,
  fetchOnOpen: false, // reading borrows a user program: only when asked for
  readNeedsButton: 'only Get from device on the Program page reads it, as that borrows a user program for a moment', // no device tests
  sendParam: (p, _v, d, ctx) => (p.relayout || p.key === 'structure' ? playMessages(chOf(ctx), d) : writes(chOf(ctx), d, ...(p.span ?? [p.offset, p.size ?? 1]))),
  name: nameOf,
  category: () => 'none',
  patchKinds: ['effect'],
  sendAll: { label: 'Send', title: 'Play this on the unit, without storing it', build: (d, ctx) => playMessages(chOf(ctx), d) },
  slots: {
    label: 'Memories', banks: [[0, `Presets P1-P${ROM}`], [1, `User U1-U${USERS}`]],
    count: (bank) => (bank ? USERS : ROM),
    slotLabel: (bank, i) => `${bank ? 'U' : 'P'}${i + 1}`,
    names: (bank) => (bank ? null : PRESET_NAMES),
    note: (bank) => (bank ? 'Edit reads a program and plays it; Store writes the one edited here. Read names takes 15 seconds.' : 'Edit asks you to load the preset on the HR-MP5, then reads it. Each is read once and kept in the Branch Library; reading borrows a user program for a moment, as Get from device does. Load from firmware gets all 100 from a copy of the EPROM. Play sends the preset to the unit.'),
    writable: (bank) => bank === 1,
    name: nameOf,
    fetch: async (api, bank, i) => { const d = bank ? await readUser(api, i) : await romPreset(api, i); api.send(bank ? recallMessages(i, api.ctx) : playMessages(chOf(api.ctx), d)); return d; },
    play: async (api, bank, i) => { api.send(bank ? program.slots.recall(bank, i, api.ctx) : playMessages(chOf(api.ctx), await romPreset(api, i))); },
    scanBank: async (api, _bank, onName) => {
      const seen = [];
      for (let i = 0; i < USERS; i++) { await unit.reading?.catch(() => null); let x; try { x = await askProgram(api, i); } catch (err) { if (err?.cancelled || i) throw err; throw new Error(NOT_READY, { cause: err }); } seen.push(used(x.data)); onName(i, used(x.data) ? nameOf(x.data) : ''); }
      unit.used = seen;
    },
    recall: (bank, i, ctx) => (!bank ? null : unit.used?.[i] === false ? [] : recallMessages(i, ctx)),
    store: (_bank, i, ctx, d) => { if (unit.owed?.n === i) unit.drop(); if (unit.used) unit.used[i] = true; const o = stamped(d); return [clean(chOf(ctx)), programDump(chOf(ctx), i, o), ...playMessages(chOf(ctx), o)]; },
    storeQuestion: (_bank, i, ctx, d) => { const now = userName(i, ctx); return `Write "${nameOf(d)}" into user program U${i + 1} of the HR-MP5${now ? `, which holds "${now}"` : ', replacing what it holds'}? A protected program is replaced too.`; },
  },
  toSyx: (d, ctx) => programDump(chOf(ctx), PLAYING, d),
  fromSyx: (msgs) => { for (const raw of msgs) { const x = parse(raw); if (x?.kind === 'program' && genuine(x.data)) return x.data; } return null; },
  toCommon,
  fromCommon,
};

// ------------------------------------------------------------------ system settings
const initSystem = () => Uint8Array.from(FW.FACTORY.match(/../g), (x) => parseInt(x, 16)).reduce((o, v, i, all) => { if (i < 2 * PCS) { if (!(i & 1)) o[i >> 1] = (v << 4) | all[i + 1]; } else o[i - PCS] = v; return o; }, new Uint8Array(SYSTEM));
const ENTRIES = { object: 'program', values: range(0, ROM + USERS - 1), label: numberText, slot: (n) => (n >= USERS ? [1, n - USERS] : [0, n]) };
const ROM_NAMES = new Map(PRESET_NAMES.map((n, i) => [`0:${i}`, n]));
const memNames = (ctx) => { const m = new Map(ROM_NAMES); ctx?.names?.program?.forEach?.((n, k) => { if (String(k).startsWith('1:') && n) m.set(k, n); }); return m; };
const entryList = { control: 'list', options: programChoices(null, { ...ENTRIES, names: ROM_NAMES }), dynamic: (_d, ctx) => ({ options: programChoices(ctx, { ...ENTRIES, names: memNames(ctx) }) }) };
const set = (at, key, label, group, texts, help, more = {}) => ({ key, label, group, section: 'set', offset: PCS + at, options: list(texts), control: texts.length === 2 ? 'switch' : 'list', help, ...more });
const system = {
  key: 'system', mainlib: false, page: 'System', icon: '⚙', label: 'System settings', size: SYSTEM, cols: 4, autoLoad: true, namesFrom: ['program'],
  init: initSystem,
  params: [
    set(0, 'rxProgram', 'Program changes', 'Receive', ['off', 'on'], 'On: a program change loads a program, as the table on the next tabs says'),
    set(1, 'rxControl', 'Control changes', 'Receive', ['off', 'on'], 'On: control changes work as the program\'s MIDI controllers'),
    set(2, 'rxPressure', 'Channel pressure', 'Receive', ['off', 'on'], 'On: channel pressure works as a MIDI controller'),
    set(3, 'rxBend', 'Pitch bend', 'Receive', ['off', 'on'], 'On: pitch bend works as a MIDI controller'),
    set(4, 'pedal', 'Used as', 'Pedal', FW.SYSTEM_TEXTS.pedal.map(nice), 'What the PEDAL socket is used for'),
    { key: 'pedalMin', label: 'Lowest position', group: 'Pedal', section: 'set', offset: PCS + 6, ...shown((d) => d[PCS + 6], String), help: 'The lowest position of the pedal, as the unit measured it (SYSTEM, PEDAL)' },
    { key: 'pedalMax', label: 'Highest position', group: 'Pedal', section: 'set', offset: PCS + 5, ...shown((d) => d[PCS + 5], String), help: 'The highest position of the pedal, as the unit measured it (SYSTEM, PEDAL)' },
    set(7, 'contrast', 'Contrast', 'Display', range(1, 8).map(String), 'Contrast of the display'),
    set(8, 'display', 'Play display', 'Display', FW.SYSTEM_TEXTS.display, 'NAME: the program\'s name and picture. INFO: its effects'),
    set(9, 'load', 'Load form', 'Display', FW.SYSTEM_TEXTS.load, 'AUTO: the dial loads a program at once. ENTER: the ENTER key does'),
    set(10, 'tunerPitch', 'Calibration', 'Tuner', [], 'The frequency of A for the tuner', { options: list(range(435, 445).map((v) => `${v} Hz`), 5), control: 'list' }),
    set(11, 'tunerType', 'Type', 'Tuner', FW.SYSTEM_TEXTS.tuner.map(nice), 'Tuning of the instrument: normal, a semitone or two lower'),
    { key: 'tunerLevel', label: 'Level', group: 'Tuner', section: 'set', offset: PCS + 12, min: 0, max: 100, ...knob, format: (v) => `${v} %`, parse: (t) => clampTo(amount(t), 0, 100), help: 'Loudness of the sound while the tuner is used' },
    ...range(0, 127).map((p) => ({ key: `p${p}`, label: `Program change ${p + 1}`, group: `Program changes ${p - (p % 16) + 1}-${p - (p % 16) + 16}`, section: `p${p >> 5}`, offset: p, ...entryList, help: `What program change ${p + 1} loads: a preset P or a user program U` })),
  ],
  sections: [{ key: 'set', label: 'Settings' }, ...range(0, 3).map((i) => ({ key: `p${i}`, label: `Program changes ${32 * i + 1}-${32 * i + 32}` }))],
  warning: () => (unit.sysRead ? null : 'These settings have not been read from the unit: changes stay here until Get from device or Send.'),
  note: 'A change is stored on the unit at once. The MIDI channel, omni and the Direct Level Mode are set on the unit only (SYSTEM, MIDI1 and SETUP).',
  actions: [{ label: 'Set the clock', title: 'Set the unit\'s clock to this computer\'s time', run: (api) => { api.send([clean(chOf(api.ctx)), clockMessage(chOf(api.ctx))]); api.toast?.('Clock sent'); } }],
  fetch: async (api) => { let x; try { x = await ask(api, message(chOf(api.ctx), CMD.system), (y) => y.kind === 'system', 2000); } catch (err) { if (err?.cancelled) throw err; throw new Error(NOT_READY, { cause: err }); } unit.sysRead = true; return x.data; },
  receive: (raw) => { const x = parse(raw); if (x?.kind !== 'system') return null; unit.sysRead = true; return x.data; },
  sendParam: (_p, _v, d, ctx) => (unit.sysRead ? [clean(chOf(ctx)), systemDump(chOf(ctx), d)] : []),
  sendAll: {
    label: 'Send', title: 'Send the settings and the 128 program changes',
    question: () => (unit.sysRead ? 'Replace the system settings and program changes of the HR-MP5?' : 'The unit\'s settings have not been read. Replace them, with the pedal\'s range, by the ones shown here? Cancel and use Get from device to keep them.'),
    build: (d, ctx) => { unit.sysRead = true; return [clean(chOf(ctx)), systemDump(chOf(ctx), d)]; },
  },
  toSyx: (d, ctx) => systemDump(chOf(ctx), d),
  fromSyx: (msgs) => { for (const raw of msgs) { const x = parse(raw); if (x?.kind === 'system') return x.data; } return null; },
};
export const clockMessage = (ch, now = new Date()) => message(ch, CMD.setClock, ...[now.getFullYear(), now.getMonth() + 1, now.getDate(), now.getHours(), now.getMinutes(), now.getSeconds()].map((v) => parseInt(String(v % 100), 16)));

// ------------------------------------------------------------------ translation
const clamp01 = (v) => Math.max(0, Math.min(1, v));
/** What the effect types are to other units: [key of effects, name there, type number by unit name]. */
const COMMON = {
  E1: { CHORS: 'chorus', FLANG: 'flanger', PHASE: 'phaser', VIBRT: 'vibrato', TREML: 'tremolo', 'A.PAN': 'auto pan', ENS: 'ensemble', WAH: 'wah', RING: 'ring modulator', ROTRY: 'rotary' },
  delay: ['StDLY', 'MdDLY', 'SwDLY', 'DcDLY', 'TpDLY', 'DbDLY', 'HdDLY', 'TmDLY'], pitch: ['I.PCH', 'PITCH', 'REVRS'], reverb: ['HALL', 'ROOM', 'PLATE', 'DcREV', 'GtREV'], dynamics: { COMP: 'compressor', LIMIT: 'limiter', GATE: 'gate' }, distortion: ['DIST', 'OVD', 'AMP'],
};
const typeNo = (b, name) => KINDS[BLOCKS[b].g].findIndex(([n]) => n === name);
const rowsNamed = (d, b, re) => kindOf(d, b)[3].filter((r) => re.test(r[2]));
/** Text of the first row whose name fits; '' without one. */
function textAt(d, b, re) { const r = rowsNamed(d, b, re)[0]; if (!r) return ''; const s = shape(r, BLOCKS[b].at + r[5]); return textsOf(r)[s.get(d) - r[6]] ?? ''; }
const numberAt = (d, b, re) => amount(textAt(d, b, re));
/** Set the rows whose names fit to the step nearest a number. */
function put(d, b, re, want, log = false) {
  if (!Number.isFinite(want)) return false;
  const rows = rowsNamed(d, b, re), f = (x) => (log ? Math.log(Math.max(0.01, x)) : x);
  for (const r of rows) { const t = textsOf(r); shape(r, BLOCKS[b].at + r[5]).set(d, nearestOf(r[6], r[7], (v) => { const x = amount(t[v - r[6]]); return Number.isFinite(x) ? f(x) : 1e9; }, f(want))); }
  return rows.length > 0;
}
const balanceOf = (d, b) => { const t = textAt(d, b, /^(Effect Balance|Delay Mix)/); return !t ? 1 : /^DRY$/i.test(t) ? 0 : Number.isFinite(amount(t)) ? amount(t) / 100 : 1; };
const shelves = (d, b) => (works(d, b) ? [['Low', 'lowshelf'], ['Hi', 'highshelf']].map(([n, kind]) => ({ name: `${BLOCKS[b].name} ${n === 'Hi' ? 'high' : 'low'}`, kind, hz: numberAt(d, b, new RegExp(`^${n} Freq ch1`)), gain: numberAt(d, b, new RegExp(`^${n} Gain ch1`)) })) : []);
/** Channel 1's EQ bands that work. */
export const eqBandsOf = (d) => [...shelves(d, 1), ...shelves(d, 3), ...(typeOf(d, 4) === PEQ && works(d, 4) ? range(1, 4).map((n) => ({ name: `Band ${n}`, kind: 'peak', hz: numberAt(d, 4, new RegExp(`^Band${n} FREQ ch1`)), gain: numberAt(d, 4, new RegExp(`^Band${n} Gain ch1`)), q: numberAt(d, 4, new RegExp(`^Band${n} Q ch1`)) })) : [])];
function toCommon(d) {
  const effects = {}, bands = eqBandsOf(d), add = (k, v) => { effects[k] ??= Object.fromEntries(Object.entries(v).filter(([, x]) => x === Infinity || typeof x !== 'number' || Number.isFinite(x))); };
  if (bands.some((b) => b.gain)) effects.eq = { type: 'EQ', bands };
  for (const b of [2, 4]) {
    if (!works(d, b)) continue;
    const [name, title] = kindOf(d, b), level = balanceOf(d, b);
    if (b === 2 && COMMON.E1[name] || name === 'WAH') { const f = numberAt(d, b, /^LFO Freq/), depth = numberAt(d, b, /^Depth/) / 100; add('modulation', { type: cap(COMMON.E1[name]), hz: f, rate: clamp01(f / 20), depth, level }); }
    else if (COMMON.delay.includes(name)) add('delay', { type: title, ms: name === 'TmDLY' ? tempoMs(d, b) : numberAt(d, b, /^Delay1? Time/), feedback: Math.abs(numberAt(d, b, /^Feedback1? Level/)) / 100, level });
    else if (COMMON.pitch.includes(name)) add('pitch', { type: title, cents: name === 'I.PCH' ? 100 * signed(d[PITCH_AT + 12]) + numberAt(d, b, /^Pitch Fine/) : numberAt(d, b, /^Pitch/), level });
    else if (COMMON.reverb.includes(name)) add('reverb', { type: title, ...secondsOf(d, b), level });
    else if (COMMON.dynamics[name]) { const type = COMMON.dynamics[name], ratio = textAt(d, b, /^Ratio/); add('dynamics', { type, level: 1, stages: [Object.fromEntries(Object.entries({ type, threshold: name === 'LIMIT' ? numberAt(d, b, /^Threshold/) : NaN, ratio: /INF/.test(ratio) ? Infinity : parseFloat(ratio), attack: numberAt(d, b, /^Attack/), release: numberAt(d, b, /^Release/) }).filter(([, x]) => x === Infinity || typeof x === 'string' || Number.isFinite(x)))] }); }
    else if (COMMON.distortion.includes(name)) add('distortion', { type: title, drive: clamp01(numberAt(d, b, /^Gain ch1/) / 100), level: 1 });
  }
  const data = Array.from(d.slice(0, SIZE));
  return { model: 1, kind: 'effect', name: nameOf(d), effects, extra: { family: FAMILY, model: 'HR-MP5', type: kindText(d), data, match: hashBytes(data) } };
}
const secondsOf = (d, b) => { const seconds = numberAt(d, b, /^Reverb Time/) / 1000, ms = numberAt(d, b, /^Predelay/); return { ...(Number.isFinite(seconds) ? { seconds, time: clamp01(seconds / 10) } : {}), ...(Number.isFinite(ms) ? { preDelayMs: ms, preDelay: clamp01(ms / 500) } : {}) }; };
/** The delay time of a tempo and a note value ("8D", "16/3"). */
function tempoMs(d, b) { const m = /^(\d+)(D|\/3)?$/.exec(textAt(d, b, /^Note$/)), quarter = 60000 / numberAt(d, b, /^Tempo/); return m ? quarter * (4 / Number(m[1])) * (m[2] === 'D' ? 1.5 : m[2] ? 2 / 3 : 1) : NaN; }
/** Values inside the ranges of the unit's pages; no program at all becomes a new one. */
export function fit(d) {
  const o = Uint8Array.from(d.subarray(0, SIZE));
  if (o.length < SIZE || !genuine(o)) return start();
  o[0] |= 0x80; o[ICON_AT] = Math.min(ICONS.length - 1, o[ICON_AT]);
  for (const p of params) {
    if (p.row && p.dynamic(o).hidden) continue;
    if (p.row || p.group === 'Levels') { const [lo, hi] = p.row ? [p.row[6], p.row[7]] : [p.min, p.max], v = p.get(o), w = Math.max(lo, Math.min(hi, v)); if (v !== w) { if (p.size === 2) { o[p.offset] = (w >> 8) & 0xff; o[p.offset + 1] = w & 0xff; } else o[p.offset] = w & 0xff; } }
  }
  for (const [, , source] of CONTROLLERS) if (source !== undefined) o[source] = Math.min(SOURCES.length - 1, o[source]);
  for (const [, to] of CONTROLLERS) { const b = o[to] >> 5; if (b > 5 || (b && !targetsOf(o, b).some(([v]) => v === (o[to] & 31)))) o[to] = 0; if ((o[to + 1] & 0x7f) > 100) o[to + 1] = (o[to + 1] & 0x80) | 100; if (Math.abs(signed(o[to + 2])) > 100) o[to + 2] = 0; }
  for (let i = NAME; i < NAME + CHARS; i++) if (o[i] < 0x20 || o[i] > 0x7f) o[i] = 0x20;
  return o;
}
/** Everything off, one after the other, full levels: the start of a translated program. */
function blank(d) { d[0] = 0x80; for (const b of [1, 2, 3, 4]) { setOn(d, b, 0); if (b & 1) for (const r of KINDS.EQ[0][3]) if (/Gain|Total/.test(r[2])) d[BLOCKS[b].at + r[5]] = 0; } for (const [, to] of CONTROLLERS) d[to] = 0; d[6] = d[7] = 0; d[54] = d[55] = 0; return d; }
function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) {
    r.mapped.push('Program (exact)');
    const d = Uint8Array.from(x.data, (y) => y & 0xff);
    return { data: genuine(d) ? d : fit(d), report: tidyReport(r) };
  }
  const fx = c?.effects || {}, on = (e) => (e && (e.level ?? 1) > 0 ? e : null), d = blank(base?.length === SIZE ? Uint8Array.from(base) : start()), done = new Set(), taken = { 2: false, 4: false };
  if (c?.name) setName(d, String(c.name));
  const use = (b, name) => { d[BLOCKS[b].at + 1] = 255; setType(d, b, typeNo(b, name)); setOn(d, b, 1); taken[b] = true; };
  const level = (b, e) => { if (Number.isFinite(e.level) && put(d, b, /^(Effect Balance|Delay Mix)/, Math.min(99, 100 * clamp01(e.level) * (/delay|reverb|echo/i.test(e.what) ? 0.5 : 1)))) r.approximated.push('Level as a balance of direct and effect sound'); };
  const mod = on(fx.modulation) ?? (on(fx.chorus) ? { type: 'chorus', ...fx.chorus } : null), pitch = on(fx.pitch), delay = on(fx.delay), reverb = on(fx.reverb), dist = on(fx.distortion);
  const dyn = on(fx.dynamics) && (Array.isArray(fx.dynamics.stages) ? fx.dynamics.stages : [fx.dynamics]).find((s) => /comp|limit|gate|ess/i.test(s?.type ?? ''));
  // effect 2 has the reverbs and distortions, effect 1 the modulations and pitch; delays and dynamics go where room is left
  if (reverb) { const t = String(reverb.type ?? ''), sec = reverb.seconds ?? (Number.isFinite(reverb.time) && reverb.time <= 1 ? 10 * reverb.time : NaN); use(4, /plate/i.test(t) ? 'PLATE' : /gate/i.test(t) ? 'GtREV' : /room|ambien|chamber/i.test(t) ? 'ROOM' : 'HALL'); if (put(d, 4, /^Reverb Time/, sec * 1000, true)) r.approximated.push('Reverb time'); if (Number.isFinite(reverb.preDelayMs)) put(d, 4, /^Predelay/, reverb.preDelayMs); level(4, { ...reverb, what: 'reverb' }); done.add('reverb'); r.mapped.push(`Reverb as ${kindOf(d, 4)[1]}`); }
  else if (dist) { use(4, /over/i.test(dist.type ?? '') ? 'OVD' : 'DIST'); if (Number.isFinite(dist.drive)) put(d, 4, /^Gain ch/, 100 * clamp01(dist.drive)); done.add('distortion'); r.mapped.push(`Distortion as ${kindOf(d, 4)[1]}`); }
  if (mod) {
    const t = String(mod.type ?? ''), name = [['FLANG', /flang/i], ['PHASE', /phas/i], ['ROTRY', /rotar|lesl/i], ['TREML', /trem/i], ['VIBRT', /vibr/i], ['A.PAN', /pan/i], ['RING', /ring/i], ['WAH', /wah|filter/i], ['ENS', /ensem/i], ['CHORS', /./]].find(([, re]) => re.test(t))?.[0] ?? 'CHORS', f = mod.hz ?? (Number.isFinite(mod.rate) ? clamp01(mod.rate) * 20 : NaN);
    use(2, name); if (put(d, 2, /^LFO Freq/, f, true)) r.approximated.push('Speed'); if (Number.isFinite(mod.depth) && put(d, 2, /^Depth/, 100 * clamp01(mod.depth))) r.approximated.push('Depth'); if (/CHORS|FLANG|PHASE|ENS/.test(name)) level(2, { ...mod, what: 'modulation' });
    done.add('modulation').add('chorus'); r.mapped.push(`Modulation as ${kindOf(d, 2)[1]}`);
  } else if (pitch) { const cents = Number.isFinite(pitch.cents) ? pitch.cents : Number.isFinite(pitch.semitones) ? 100 * pitch.semitones : 0; use(2, 'PITCH'); put(d, 2, /^Pitch ch/, clampTo(cents, -2400, 2400)); level(2, { ...pitch, what: 'pitch' }); done.add('pitch'); r.mapped.push('Pitch as Dual Pitch Shifter'); }
  if (delay) {
    const b = !taken[2] ? 2 : !taken[4] ? 4 : 0, ms = delay.ms ?? (Number.isFinite(delay.time) && delay.time <= 1 ? delay.time * 1000 : NaN);
    if (b) { use(b, 'StDLY'); if (put(d, b, /^Delay Time/, ms)) r.approximated.push(`Delay time${ms > 682 ? ', cut to 682 ms' : ''}`); put(d, b, /^Feedback Level/, 100 * clamp01(delay.feedback ?? 0)); put(d, b, /^HPF/, 20); put(d, b, /^LPF/, 20000); level(b, { ...delay, what: 'delay' }); done.add('delay'); r.mapped.push('Delay as Stereo Delay'); }
  }
  if (dyn) {
    const b = !taken[4] ? 4 : !taken[2] ? 2 : 0, gate = /gate/i.test(dyn.type);
    if (b) { use(b, gate ? 'GATE' : 'LIMIT'); if (!gate) { if (put(d, b, /^Threshold/, dyn.threshold)) r.approximated.push('Threshold'); const ratio = Number.isFinite(dyn.ratio) ? dyn.ratio : /limit/i.test(dyn.type) || dyn.ratio === Infinity ? 1000 : NaN; if (Number.isFinite(ratio)) { const row = rowsNamed(d, b, /^Ratio/)[0], t = textsOf(row); d[BLOCKS[b].at + row[5]] = ratio >= 100 ? t.length - 1 : nearestOf(0, t.length - 2, (i) => parseFloat(t[i]), ratio); r.approximated.push('Ratio'); } } if (put(d, b, /^Attack/, dyn.attack)) r.approximated.push('Attack'); if (put(d, b, /^Release/, dyn.release)) r.approximated.push('Release'); done.add('dynamics'); r.mapped.push(`Dynamics as ${kindOf(d, b)[1]}`); }
  }
  const bands = (Array.isArray(fx.eq?.bands) ? fx.eq.bands : []).filter((b) => Number.isFinite(b?.hz) && b.hz > 0 && Number.isFinite(b.gain) && b.gain);
  if (bands.length) {
    const low = bands.find((b) => /low/.test(b.kind ?? '')), high = bands.find((b) => /high/.test(b.kind ?? '')), rest = bands.filter((b) => b !== low && b !== high);
    for (const [y, n] of [[low, 'Low'], [high, 'Hi']]) if (y) { setOn(d, 1, 1); put(d, 1, new RegExp(`^${n} Freq`), y.hz, true); put(d, 1, new RegExp(`^${n} Gain`), y.gain); }
    const spare = rest.length && !taken[4];
    if (spare) { use(4, '4PEQ'); put(d, 4, /^EQ Total/, 0); put(d, 4, /^Band\d Gain/, 0); rest.slice(0, 4).forEach((y, i) => { put(d, 4, new RegExp(`^Band${i + 1} FREQ`), y.hz, true); put(d, 4, new RegExp(`^Band${i + 1} Gain`), y.gain); put(d, 4, new RegExp(`^Band${i + 1} Q`), Number.isFinite(y.q) ? y.q : 1, true); }); }
    const left = rest.length - (spare ? Math.min(4, rest.length) : 0);
    if (low || high || spare) { done.add('eq'); r.approximated.push(`EQ as ${[low || high ? 'EQ 1' : '', spare ? '4 Band Equalizer' : ''].filter(Boolean).join(' and ')}`); if (left) r.dropped.push(`${left} EQ band${left > 1 ? 's' : ''}`); }
  }
  for (const k of Object.keys(fx)) if (!done.has(k) && fx[k]) r.dropped.push(`Effect ${k}`);
  if (!done.size) r.dropped.push('Nothing the unit has: both effects are off');
  return { data: fit(d), report: tidyReport(r) };
}

// ------------------------------------------------------------------ demo mode: the unit as its OS acts, showing MIDI Bulk Receive
export function simulate() {
  const empty = () => new Uint8Array(SIZE), st = { users: range(1, USERS).map(empty), edit: preset(0), playing: preset(0), system: initSystem(), clock: [0x26, 1, 1, 0, 0, 0] };
  [0, 3, 8, 21, 40].forEach((n, i) => { st.users[i] = preset(n); }); // a new unit has no user programs: a few presets, to show something
  const at = (n) => (n < USERS ? st.users[n] : n === EDIT ? st.edit : n === PLAYING ? st.playing : null), put_ = (n, d) => { if (n < USERS) st.users[n] = d; else if (n === EDIT) st.edit = d; else if (n === PLAYING) st.playing = d; };
  return {
    state: st,
    handle(raw) {
      const x = parse(raw); if (!x || x.ch !== 0) return [];
      if (x.kind === 'request') return [x.what === 'program' ? programDump(0, x.n, st.users[x.n]) : x.what === 'system' ? systemDump(0, st.system) : message(0, CMD.setClock, ...st.clock)];
      if (x.kind === 'program') put_(x.n, x.data);
      else if (x.kind === 'write') at(x.n)?.set(x.data, x.at);
      else if (x.kind === 'swap') { const [a, b] = [at(x.a), at(x.b)]; if (a && b) { put_(x.a, b); put_(x.b, a); } } else if (x.kind === 'copy') { const a = at(x.a); if (a) put_(x.b, Uint8Array.from(a)); } else if (x.kind === 'system') st.system = x.data; else if (x.kind === 'clock') st.clock = x.data;
      return [];
    },
  };
}
const placeText = (n) => (n < USERS ? `U${n + 1}` : n === EDIT ? 'to edit' : 'to play');
function describe(raw) {
  const x = parse(raw); if (!x) return null;
  const of = (d) => (used(d) ? `${nameOf(d)} (${kindText(d)})` : 'empty');
  switch (x.kind) {
    case 'request': return `HR-MP5 request ${x.what === 'program' ? `program ${placeText(x.n)}` : x.what === 'system' ? 'system settings' : 'clock'}`;
    case 'program': return `HR-MP5 program ${placeText(x.n)}: ${of(x.data)}`;
    case 'system': return 'HR-MP5 system settings';
    case 'clock': return 'HR-MP5 clock';
    case 'write': return `HR-MP5 change of the program ${placeText(x.n)} at ${x.at}`;
    case 'copy': return `HR-MP5 load program ${placeText(x.a)}`;
    default: return `HR-MP5 programs ${placeText(x.a)} and ${placeText(x.b)} change places`;
  }
}
function libraryItems(msgs) {
  const items = [];
  for (const raw of msgs) {
    const x = parse(raw), put_ = (label, name, object, data) => items.push({ key: String(items.length), label, name, object, data, msgs: [Uint8Array.from(raw)] });
    if (x?.kind === 'program' && used(x.data) && genuine(x.data)) put_(x.n < USERS ? `Program U${x.n + 1}` : 'Program', nameOf(x.data), 'program', x.data);
    else if (x?.kind === 'system') put_('System settings', '', 'system', x.data);
  }
  return items;
}
const WIRE = 0.32;
const step = (n) => ({ label: `User program U${n + 1}`, group: 'user programs', entry: `User programs U1-U${USERS}`, bytes: (ctx) => [clean(chOf(ctx)), programRequest(chOf(ctx), n)], expect: 1, timeout: 1500, seconds: 0.13, accept: (raw) => { const x = parse(raw); return x?.kind === 'program' && x.n === n; } });

export default withFirmware(withUnitPresets({
  deviceId: false, // its messages carry the MIDI channel only
  identity: false, // it does not answer an identity request
  coverage: 'Edits what the HR-MP5 plays, heard at once: the 29 types of effect 1, the 20 of effect 2 and the two equalizers with every parameter, name and value text its EDIT pages show, the five structures, levels, the two pedals and four MIDI controllers, name and picture. Reads the playing program, reads and writes the 100 user programs, reads the 100 presets once you load them on the unit, or from its firmware. System page: the program change table, what is received, display, tuner, clock. Set on the unit only: MIDI channel, omni, Direct Level Mode, the pedal\'s range.',
  unitSetup: [
    { name: 'MIDI Bulk Receive', value: 'shown on the display', where: 'SYSTEM, MIDI1, B-Rx', need: 'everything this editor reads and sends.', required: true, more: 'Leave the unit on this page while you edit; it goes on working as usual, but takes no program changes. EXIT leaves it.' },
    { name: 'MIDI channel', value: 'the channel here', where: 'SYSTEM, MIDI1', need: 'everything this editor reads and sends, also with omni on.', required: true },
  ],
  restore: restoreOwed,
  // the speed is measured with requests for a stored program: reading what plays borrows a user program
  speedTest: { only: true, read: { probe: { label: 'request for user program U1', bytes: (ctx) => programRequest(chOf(ctx), 0), match: (raw) => { const x = parse(raw); return x?.kind === 'program' && x.n === 0; } } } },
  minGap: 1,
  gapAfter: (b) => { const x = parse(b); return b.length * WIRE + (!x ? 0 : x.kind === 'request' ? 2 : x.kind === 'program' && x.n >= USERS ? 20 : 2); },
  requests: [
    { label: 'User program U1', bytes: (ctx) => programRequest(chOf(ctx), 0), timeout: 1500 },
    { label: 'System settings', bytes: (ctx) => message(chOf(ctx), CMD.system), timeout: 2000 },
    { label: 'Clock', bytes: (ctx) => message(chOf(ctx), CMD.clock), timeout: 1000 },
  ],
  fullDump: [
    ...range(0, USERS - 1).map(step),
    { label: 'System settings', group: 'system settings', entry: 'System settings', bytes: (ctx) => [clean(chOf(ctx)), message(chOf(ctx), CMD.system)], expect: 1, timeout: 2000, seconds: 0.1, accept: (raw) => parse(raw)?.kind === 'system' },
  ],
  isOwn: (raw) => !!parse(raw),
  recognise: (raw) => ['program', 'system'].includes(parse(raw)?.kind),
  describe,
  libraryItems,
  simulate,
  objects: [program, system],
  midiNotes: [
    'SysEx F0 4C 0n 23 command ... F7, n the unit\'s MIDI channel (omni does not count), taken and answered only while the display shows MIDI Bulk Receive (SYSTEM, MIDI1, B-Rx). No checksum. Bytes of a program are sent as two halves, the upper one first.',
    'Requests: 10 clock, 12 system settings, 14 nn user program nn (0-99). Answers: 18 clock (6 bytes, BCD), 1A system settings, 1C nn program (176 bytes). The same messages write them; a protected program is replaced all the same.',
    'Program numbers in 1C, 20, 22, 26, 27: 0-99 user programs, 64 the program being edited, 65 the one that plays. An edit goes to both, as the unit\'s own keys do it.',
    '20 nn address value writes a byte, 22 a word, 26 aa bb exchanges two programs, 27 aa bb copies aa to bb. The playing program is read by asking for an empty user program (else U100), copying 64 there, asking for it again and writing the first answer back.',
    'Control changes, bend, pressure and notes on the unit\'s channel move what the program\'s MIDI controllers say. Program changes load what the table on the System page says, but not while MIDI Bulk Receive is shown.',
    'The unit can send its programs itself: SYSTEM, MIDI1, B-Tx.',
    'A message that was cut off is not forgotten: the OS takes the next one for its rest. The editor sends a key pressure (An 00 00), which the unit does not use, before its messages: that ends it.',
    'Other commands restart the unit or reach its memory directly. This editor never sends them.',
  ],
}, presets), firmware, ['program']);

export const _test = { unit, fresh, program, system, params, message, playMessages, writes, setType, genuine, typeOf, stamped, initSystem, SYSTEM, CONTROLLERS, EDIT, PLAYING, shape, blank, PITCHER, copy, giveBack, restoreOwed };
