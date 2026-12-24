// Sony DPS-M7 (digital sonic modulator, OS V1.04): the editor from its EPROM (docs/devices/sony-dps7.md). Every parameter, range
// and value text is what the unit's own EDIT pages give (sony-dpsm7-fw.js, written by tools/sony/dps/m7_fw.mjs); the messages, the
// memories and the MIDI and System pages are those of all four units (sony-dps-kit.js); all of it is checked against the OS in an
// emulator (tools/sony/dps/check_m7.mjs).
//   program   what the unit plays, or a memory: one of 20 modulations, two pre-effects, a post-effect, an envelope, input, output,
//             four MIDI controls and the name. Changes are heard at once; Store writes a user memory
//   midi      which memory each program change plays, the MIDI channel
//   system    the units of the display and the other SYSTEM settings

import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy as tidyReport } from './translate-helpers.js';
import * as FW from './sony-dpsm7-fw.js';
import * as M from './sony-dps-common.js';
import { neutralize } from './sony-dps-start.js';
import { makeKit, onTwoLines, range, list, cap, bit, shown, dateWord, numeric, clampTo, controlOptions, hzText, nearestOf, keepInRange, knob, PHASE, ON } from './sony-dps-kit.js';

const { FIRMWARE, KINDS, BLOCKS, LISTS, TEXTS, SCALES } = FW;
export { FIRMWARE, KINDS, BLOCKS, LISTS, SCALES };
const { word, setWord } = M;
const FAMILY = 'sony-dpsm7';
// the editor's data has every part where the unit's edit buffer has it (FCCEh on)
const LINE = 23, HEAD = 16, FX = { pre1: 0x20, pre2: 0x30, post: 0x40 }, ENV = 0x50, MOD = 0x70, MODE = MOD + 1, SCALE = MOD + 2, KEY = MOD + 3, NOTES = MOD + 4, DATE = 0x120, RANGES = 0x160;
export const DATA = 0x122, NAME = 2 * LINE, SIZE = 0x170;
const FIXED = 0x80, HARMONY = 0x3c, SHIFTERS = [5, 6, 7];

// ------------------------------------------------------------------ the program's format
const LEN = Object.fromEntries(Object.entries(KINDS).map(([k, l]) => [k, Object.fromEntries(l.map(([n, , len]) => [n, len]))]));
export const kindsOf = (d) => ({ mod: d[2], pre1: d[1] >> 4, pre2: d[1] & 15, post: d[3] >> 4, env: d[3] & 15 });
const known = (d) => { const k = kindsOf(d); return !(d[0] & 0x7f) && k.mod in LEN.mod && k.pre1 in LEN.fx && k.pre2 in LEN.fx && k.post in LEN.fx && k.env in LEN.env; };
/** Where the parts of a stored program go, in its order: [place, length]. */
const parts = (d) => { const k = kindsOf(d); return [[0, HEAD], [RANGES, 16], [HEAD, 16], ...['pre1', 'pre2', 'post'].map((x) => [FX[x], LEN.fx[k[x]]]), [ENV, LEN.env[k.env]], [MOD, LEN.mod[k.mod]], [DATE, 2]]; };
const total = (d) => parts(d).reduce((p, [, n]) => p + n, 0);
/** A program as it is stored -> the editor's data. */
export function expand(rec) {
  if (!rec || rec.length < HEAD || !known(rec)) return null;
  const d = new Uint8Array(SIZE); let at = 0;
  for (const [to, n] of parts(rec)) { if (at + n > rec.length) return null; d.set(rec.subarray(at, at + n), to); at += n; }
  unpackName(d, rec, at);
  return noScale(d);
}
/** With no scale chosen a pitch shifter's key and intervals mean nothing: the OS sets them so when it loads a program. */
function noScale(d) { if (SHIFTERS.includes(d[2]) && !d[SCALE]) { d[KEY] = 1; d.fill(15, NOTES, NOTES + (d[2] === 6 ? 4 : 2)); } return d; }
function unpackName(d, rec, at) {
  let n = 0; d.fill(0x20, DATA, DATA + NAME);
  while (n < NAME && at < rec.length && rec[at]) { if (rec[at] === 7) { n += rec[at + 1] + 1; at += 2; } else d[DATA + n++] = rec[at++]; }
}
/** The editor's data as the unit stores it: runs of three or more spaces of the name as 7 and one less than their number, 0, the sum of all
 *  before the name, an even length. */
export function compress(d) {
  const out = parts(d).flatMap(([at, n]) => Array.from(d.subarray(at, at + n))), sum = out.reduce((p, x) => p + x, 0) & 0xff;
  for (let i = 0; i < NAME;) {
    let n = 0; while (i + n < NAME && (d[DATA + i + n] || 0x20) === 0x20) n++;
    if (n > 2) out.push(7, n - 1); else if (n) out.push(...Array(n).fill(0x20)); else out.push(d[DATA + i]);
    i += n || 1;
  }
  out.push(0, sum); if (out.length & 1) out.push(0);
  return Uint8Array.from(out);
}
/** How many bytes a stored program takes, from its first byte. */
function recordLength(b, at) {
  const r = b.subarray(at); if (r.length < HEAD || !known(r)) return 0;
  let n = total(r); while (n < r.length && r[n]) n += r[n] === 7 ? 2 : 1;
  return n < r.length ? (n + 3) & ~1 : 0;
}
/** Whether a record is a whole program with the right sum. */
function genuine(r) {
  if (!recordLength(r, 0)) return false;
  const n = total(r); let e = n; while (r[e]) e += r[e] === 7 ? 2 : 1;
  return r.subarray(0, n).reduce((p, x) => p + x, 0) % 256 === r[e + 1];
}
const nameOfKind = (k, n) => KINDS[k].find(([x]) => x === n)?.[1] ?? 'OFF';
const partText = (k) => [k.pre1 && nameOfKind('fx', k.pre1), k.pre2 && nameOfKind('fx', k.pre2), k.mod && nameOfKind('mod', k.mod), k.post && nameOfKind('fx', k.post), k.env && nameOfKind('env', k.env)].filter(Boolean).join(' + ') || 'no effect';
export const kindText = (d) => partText(kindsOf(d));
export const nameOf = (d) => M.tidy(M.nameText(d.subarray(DATA, DATA + NAME))) || kindText(d);
const setName = (d, t) => { M.setNameText(d.subarray(DATA, DATA + NAME), t); return d; };
/** What the edit buffer holds without what earlier programs left in it. */
function clean(b) {
  if (b.length < SIZE || !known(b)) return null;
  const d = new Uint8Array(SIZE);
  for (const [at, n] of parts(b)) d.set(b.subarray(at, at + n), at);
  unpackName(d, b, DATA);
  return noScale(d);
}

const K = makeKit({
  model: 'm7', label: 'DPS-M7', full: 1024, fs: 48, area: 0x6dd0, fw: FW, expand, compress, recordLength, nameOf, kindOf: kindText, genuine, guarded: (r) => !!(r[0] & 0x80),
  live: { from: HEAD, to: DATE, whole: (p) => !!p.whole, pick: clean, buffer: [0xfcce, SIZE], version: [0x180, 'ver 1.04'] },
  seconds: 10.5, settle: (x) => (x.kind === 'edit' ? 2 : 25), // in the emulator none is lost without a pause
  scanNote: 'Read names takes 10 seconds: the unit sends all its memories.', timeUnits: LISTS.timeUnit, demo: [0, 1, 2, 7, 16, 37, 55, 66, 79, 93],
  demoPreset: (n) => setName(start({ mod: (n % 20) + 1, pre1: n % 6, pre2: 0, post: n % 7 ? 0 : 2, env: n % 4 }, n), onTwoLines(K.PRESET_NAMES[n])),
});
const { unit, fresh, values: V, midi, system } = K;
export const { ROM, BYPASS, preset, demoRom, programRequest, programDump, usersDump, parse, levelText, initMidi, initSystem, playMessages, numberText } = K;

// ------------------------------------------------------------------ values
/** Seconds in the steps of the envelope and rotor times: hundredths, tenths from 1 s, seconds from 10 s. */
const secondsOf = (v) => (v <= 100 ? v / 100 : v <= 190 ? (v - 90) / 10 : v - 180);
const signed = (v) => (v & 0x8000 ? v - 0x10000 : v);
const signedAt = (at) => ({ get: (d) => signed(word(d, at)), set: (d, v) => setWord(d, at, v & 0xffff) });
/** A level or modulation whose phase is its sign; an inverse 0 is 8000h. */
const size15 = (v) => (v & 0x8000 ? -v & 0x7fff : v), turn = (v, inverse) => (inverse ? (v ? -v & 0xffff : 0x8000) : v);
const turned = (at) => ({ get: (d) => size15(word(d, at)), set: (d, v) => setWord(d, at, turn(v, word(d, at) & 0x8000)) });
const minus = (t) => numeric(String(t).replace(/([+-])\s+/, '$1'));
/** The parameter fields of a value type of the OS: [min, max] of its record and where it is; texts: its list. */
function shape(type, lo, hi, at, texts, name) {
  switch (type) {
    case 0: return V.time(lo, hi);
    case 2: return { ...V.percents(lo, hi), ...turned(at) };
    case 4: return { ...V.level(lo, hi, at), ...turned(at) };
    case 6: case 18: return V.percents(lo, hi);
    case 8: return { size: 2, options: PHASE, control: 'switch', get: (d) => word(d, at) >> 15, set: (d, v) => setWord(d, at, turn(size15(word(d, at)), v)) };
    case 10: return { min: lo, max: hi, size: 2, ...knob, format: (v) => `${v} m`, parse: (t) => clampTo(numeric(t), lo, hi) };
    case 16: { const per = /^OSC/.test(name) ? 20 : 100; return { min: lo, max: hi, size: 2, ...knob, format: (v) => (v ? `${(v / per).toFixed(2)} Hz` : 'off'), parse: (t) => (/off/i.test(t) ? clampTo(0, lo, hi) : clampTo(numeric(t) * (/k/i.test(t) ? 1000 : 1) * per, lo, hi)) }; }
    case 20: return { min: lo, max: hi, size: 2, ...knob, format: (v) => `${v} km/h`, parse: (t) => clampTo(numeric(t), lo, hi) };
    case 22: return V.degrees(lo, hi);
    case 28: return V.table(LISTS.msec.slice(lo), lo, hi);
    case 30: return { min: lo, max: hi, size: 2, ...knob, format: (v) => (Math.floor(v * 3.90652) / 1000).toFixed(3), parse: (t) => { const x = numeric(t); return Number.isFinite(x) ? clampTo(x * 256 + (Number.isInteger(x * 256) ? 0 : 0.25), lo, hi) : null; } };
    case 32: return { min: lo - 2400, max: hi - 2400, size: 2, ...knob, ...signedAt(at), format: (v) => `${v > 0 ? '+' : ''}${v} cent`, parse: (t) => clampTo(minus(t) * (/oct/i.test(t) ? 1200 : /semi/i.test(t) ? 100 : 1), lo - 2400, hi - 2400) };
    case 34: return { min: lo - 1024, max: hi - 1024, size: 2, ...knob, ...signedAt(at), format: (v) => `${v ? (v > 0 ? '+' : '-') : ''}${M.percent(Math.abs(v), 1024)} %`, parse: (t) => { const x = minus(t); return Number.isFinite(x) ? Math.sign(x) * M.parsePercent(Math.min(100, Math.abs(x)), 1024) : null; } };
    case 38: return { min: lo, max: hi, ...knob, format: (v) => `${LISTS.ratio[v]} : 1`, parse: (t) => { const x = numeric(t); return Number.isFinite(x) ? nearestOf(lo, hi, (v) => Number(LISTS.ratio[v]), x) : null; } };
    case 40: return { min: lo, max: hi, ...knob, format: (v) => `${(v / 10).toFixed(1)} dB`, parse: (t) => clampTo(numeric(t) * 10, lo, hi) };
    case 42: return { min: lo, max: hi, ...knob, format: (v) => `${100 - v}:${v}`, parse: (t) => { const m = /:\s*(\d+)/.exec(t); return clampTo(m ? Number(m[1]) : numeric(t), lo, hi); } };
    case 54: return { min: lo, max: hi, ...knob, format: (v) => (v === 241 ? 'auto' : `${secondsOf(v).toFixed(2)} sec`), parse: (t) => { if (/auto/i.test(t)) return clampTo(241, lo, hi); const x = numeric(t) * (/ms/i.test(t) ? 0.001 : 1); return Number.isFinite(x) ? nearestOf(lo, Math.min(hi, 240), secondsOf, x) : null; } };
    case 58: return { options: ON, control: 'switch' };
    case 60: return V.gain(lo, hi);
    case 62: return V.freq(lo, hi);
    case 64: return V.q(lo, hi);
    case 66: return { options: list(LISTS.wave).slice(lo, hi + 1), control: 'list' };
    case 68: return { options: list(['harmony', 'fixed']), control: 'switch', get: (d) => (d[MODE] & FIXED ? 1 : 0), set: (d, v) => changeBlock(d, 0, () => { d[MODE] = v ? FIXED : HARMONY; }), whole: true };
    case 74: return { min: lo, max: hi, ...knob, format: (v) => `${v} word${v > 1 ? 's' : ''}`, parse: (t) => clampTo(numeric(t) * (/ms/i.test(t) ? 48 : 1), lo, hi) };
    default: if (texts === undefined || texts === null) throw new Error(`value type ${type}`); return { options: list(TEXTS[texts], lo), control: hi - lo === 1 ? 'switch' : 'list' };
  }
}
/** Bytes of a value: the types below 24h are words. */
const sizeOf = (type) => (type < 0x24 ? 2 : 1);

// ------------------------------------------------------------------ note intervals of the pitch shifters
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** The cents of a note (0 = C) for a scale, key (1-12) and interval (1-29, 15 unison), as the unit works them out: 0 outside the
 *  scale, else as many steps of the scale up or down. */
export function intervalCents(scale, key, interval, note) {
  const mask = SCALES[scale] ?? 0, inScale = (n) => (mask >> (((n - key + 1) % 12) + 12) % 12) & 1;
  if (!inScale(note)) return 0;
  const steps = Math.abs(interval - 15), dir = Math.sign(interval - 15); let n = note, left = steps, semis = 0;
  while (left) { n += dir; semis++; if (inScale(n)) left--; }
  return 100 * semis * dir;
}
/** Voices of a pitch shifter: [interval of ch1, first note of ch1]. */
const voices = (d) => (d[2] === 6 ? [[NOTES, MOD + 8], [NOTES + 2, MOD + 56]] : [[NOTES, MOD + 6]]);
/** Work out the notes again after a change of scale, key or interval. */
function setIntervals(d, at, v) {
  d[at] = v; noScale(d);
  if (d[SCALE]) for (const [int, notes] of voices(d)) for (const n of range(0, 11)) for (const c of [0, 1]) setWord(d, notes + 4 * n + 2 * c, intervalCents(d[SCALE], d[KEY], d[int + c], n) & 0xffff);
}

// ------------------------------------------------------------------ what a MIDI control can move
const shifted = (rows, by) => rows.map((r) => r.map((v, i) => (i === 4 || (i === 5 && v !== null) ? v + by : v)));
const FXS = Object.fromEntries(Object.entries(FX).map(([slot, at]) => [slot, Object.fromEntries(range(1, slot === 'post' ? 4 : 5).map((k) => [k, shifted(BLOCKS[`fx${k}`], at - FX.pre1)]))]));
const modRows = (d) => BLOCKS[`mod${d[2]}${SHIFTERS.includes(d[2]) && d[MODE] & FIXED ? 'fixed' : ''}`];
const NO_TARGET = 0x5000; // input level sync, as the presets have it with the control off
/** A row's entries in the menu: [name, type, min, max, offset, texts]. */
const entries = (rows) => rows.flatMap(([name, type, lo, hi, at, two, texts, hi2, texts2]) => (two === undefined || two === null ? [[name, type, lo, hi, at, texts]] : [[`${name} sync`, type, lo, hi, at, texts], [`${name} ch1`, type, lo, hi, at, texts], [`${name} ch2`, type, lo, hi2 ?? hi, two, texts2 ?? texts]]));
const MENUS = new Map();
/** What a control can move, by the number it has in the program (the block of the EDIT menu << 12 | the place in it). */
function menusOf(d) {
  const k = kindsOf(d), id = `${k.mod},${k.pre1},${k.pre2},${k.post},${k.env},${SHIFTERS.includes(k.mod) ? d[MODE] & FIXED : 0}`;
  let m = MENUS.get(id);
  if (!m) {
    const blocks = [[0, 'Modulation', modRows(d)], [1, 'Pre-effect 1', FXS.pre1[k.pre1]], [2, 'Pre-effect 2', FXS.pre2[k.pre2]], [3, 'Post-effect', FXS.post[k.post]], [4, 'Envelope', BLOCKS[`env${k.env}`]], [5, 'Input', BLOCKS.input], [6, 'Output', BLOCKS.output]].filter(([, , rows]) => rows).map(([b, t, rows]) => [b, t, entries(rows).slice(0, 256)]);
    m = { info: new Map(blocks.flatMap(([b, , l]) => l.map((e, i) => [(b << 12) | i, e]))), options: blocks.flatMap(([b, title, l]) => l.map((e, i) => [(b << 12) | i, `${title}: ${e[0]}`])) };
    MENUS.set(id, m);
  }
  return m;
}
/** The names the unit shows: Map of target -> name. */
export const targetsOf = (d) => new Map([...menusOf(d).info].map(([v, e]) => [v, e[0]]));
const targetAt = (n) => 6 + 2 * n, rangeAt = (n) => RANGES + 4 * n - 4;
const SCALE_TYPES = [12, 14, 26]; // frequency, depth and time scale: functions of the unit's page, not values of the program
/** The parameter fields of a range's end: the moved parameter's own values, as the unit writes them into it. */
function rangeShape(d, n, at) {
  const [name, type, lo, hi, own, texts] = menusOf(d).info.get(word(d, targetAt(n))) ?? menusOf(d).info.get(NO_TARGET), none = { options: undefined, get: undefined, set: undefined, format: undefined, parse: undefined, control: undefined };
  if (SCALE_TYPES.includes(type & ~1)) return { ...none, min: lo, max: hi, ...knob, format: (v) => `${v} %`, parse: (t) => clampTo(numeric(t), lo, hi) };
  if ((type & ~1) === 8) return { ...none, options: PHASE, control: 'switch', get: (x) => word(x, at) >> 15, set: (x, v) => setWord(x, at, turn(size15(word(x, own)), v)) };
  if (type === 68) return { ...none, options: [[0, 'harmony'], [1, 'harmony (1)'], [FIXED, 'fixed']], control: 'list' };
  return { ...none, ...shape(type & ~1, lo, hi, at, texts, name), size: 2, whole: true };
}
/** The whole range of what control n moves, as the unit sets it when a parameter is chosen. */
function fullRange(d, n) { for (const [i, at] of [rangeAt(n), rangeAt(n) + 2].entries()) { const f = rangeShape(d, n, at), v = f.options ? f.options[i ? f.options.length - 1 : 0][0] : i ? f.max : f.min; if (f.set) f.set(d, v); else setWord(d, at, v); } }
/** Do a change of a block's kind; controls stay with the parameters of the same name, one whose parameter is gone is switched off. */
function changeBlock(d, block, change) {
  const was = range(1, 4).map((n) => menusOf(d).info.get(word(d, targetAt(n))));
  change();
  const { info } = menusOf(d), like = (a, b) => a.slice(0, 4).join() === b.slice(0, 4).join();
  range(1, 4).forEach((n) => {
    if (word(d, targetAt(n)) >> 12 !== block) return;
    const now = [...info].find(([v, e]) => v >> 12 === block && e[0] === was[n - 1]?.[0]);
    if (!now) d[3 + n] = 125;
    setWord(d, targetAt(n), now ? now[0] : NO_TARGET);
    if (!now || !like(now[1], was[n - 1])) fullRange(d, n);
  });
}

const HELP = [
  [/on\/off$/, 'Works or not'], [/mod(ulation)? ?\d?$|freq mod \d?$|freq mod$|f\.mod$/, 'How much the envelope (Envelope tab) moves it'], [/phase$/, 'inverse: turned over'], [/LFO.* phase \d$|LFO phase$|OSC phase$|autopan.* phase( \d)?$/, 'Where in its cycle it starts'],
  [/(freq|frequency)( \d)?$|freq$/, 'Its frequency'], [/speed \((fast|slow)\)$/, 'How fast it turns at this speed'], [/speed select$/, 'The speed it turns at now'], [/depth( \d)?$/, 'How far it moves'], [/wave form$/, 'Shape of the movement'], [/start point$/, 'Where in its cycle a trigger starts it'], [/step$/, 'How far one trigger moves it'],
  [/damping/, 'How much of the highs stays in the feedback'], [/fdbk level$|feedback.* level$|resonance.* level$/, 'How much goes round again'], [/panpot|pan$/, 'Place between the two channels'], [/predelay time$|(delay|predelay|postdelay|tap).* time$|^length$/, 'Delay time. Type ms, s or words; a bare number is in the unit shown (System page)'],
  [/hysterisis/, 'How far under the threshold it goes back'], [/threshold/, 'Input level that triggers it'], [/exciter level$/, 'Amount of new high harmonics; minus: turned over'], [/ratio$/, 'How strongly it holds the level over the threshold'], [/makeup$/, 'Level added after it'],
  [/(attack|release|hold|decay|sustain) time$|(rising|falling) time/, 'How long this part takes'], [/trigger (on|off)? ?delay/, 'Time from the trigger to its start or end'], [/mask time$/, 'For this long a new trigger is not taken; auto: until it has ended'], [/curve$/, 'Shape of this part'], [/select$/, 'What starts or controls it'], [/multiplier$/, 'Input gain of the envelope follower'],
  [/^pitch( \d)?$|^note interval( \d :)? [A-G]#?$/, 'Shift in cents, 100 to a semitone. A change sets the scale to user'], [/^note interval/, 'Shift in steps of the scale; sets all notes'], [/^scale type$/, 'The notes the shift stays in; user: each note as set below'], [/^base key$/, 'The first note of the scale'], [/pitch shifter mode$/, 'harmony: a shift for each note played; fixed: one shift for all'],
  [/mix balance/, 'Share of the two'], [/distance$/, 'How far away the source passes'], [/direct level$/, 'The sound without the effect'], [/level$/, 'Level; per cent or dB, as the System page says'], [/bass freq/, 'Below this frequency the bass level counts'], [/ q$/, 'Width of the band: q, or octaves as the System page says'], [/shifting point$/, 'How much the envelope moves the notches'],
];
const helpOf = (name) => HELP.find(([re]) => re.test(name))?.[1] ?? cap(name);
/** [section, card, label] of a modulation's parameter. */
export function place(name) {
  let m;
  if ((m = /^note interval(?: (\d) :)? ([A-G]#?)$/.exec(name))) return [m[1] === '2' ? 'notes2' : 'notes', m[1] ? `Note intervals, voice ${m[1]}` : 'Note intervals', m[2]];
  if (/^(scale type|base key|note interval)/.test(name)) return ['notes', 'Scale', cap(name)];
  if (/^(treble|bass|PEQ) /.test(name)) return ['mod', 'Tone', cap(name)];
  if ((m = /^(main delay|sub delay) tap (\d ?)?(\w+)$/.exec(name))) return ['delay', cap(`${m[1]}${m[2] ? ` tap ${m[2].trim()}` : ''}`), cap(m[3])];
  if ((m = /^(predelay|postdelay|flanger|feedback|direct delay|main delay|chorus delay|chorus feedback|resonance)( \d)?(?: (fdbk level|fdbk phase|level|phase|time))$/.exec(name))) return ['delay', cap(`${m[1].replace(/^flanger$/, 'feedback').replace(/^direct delay$/, 'direct')}${m[2] ?? ''}`), cap(m[3].replace('fdbk', 'feedback'))];
  if ((m = /^hi freq fdbk damping( \d)?$/.exec(name))) return ['delay', `Feedback${m[1] ?? ''}`, 'High frequency damping'];
  if (name === 'feedback mode') return ['delay', 'Feedback', 'Feedback mode'];
  if ((m = /^(output|panpot)( \d)?(?: (level|phase|panpot))$/.exec(name))) return ['levels', `Output${m[2] ?? ''}`, m[1] === 'panpot' ? 'Panpot' : cap(m[3])];
  if ((m = /^(direct|effect) (.+)$/.exec(name))) return ['levels', cap(m[1]), cap(m[2])];
  if (/mix balance/.test(name)) return ['levels', 'Mix', cap(name)];
  if ((m = /^(pitch LFO|tremolo LFO|autopan|OSC|LFO|S\/H step|manual|horn|rotor|trigger|pitch(?= mod))( \d)? ?(.*)$/.exec(name)) && !/^pitch shift/.test(name)) return ['mod', `${cap(m[1])}${m[2] ?? ''}`, cap(m[3] || m[1])];
  if ((m = /^(rising|falling) time \((\w+)\)$/.exec(name))) return ['mod', cap(m[2]), `${cap(m[1])} time`];
  return ['mod', 'Modulation', cap(name)];
}
const params = [], groupInfo = {};
const keyOf = (id, type, at) => `${id}_${at}_${type}`;
/** Add a row of the OS's menu. id: its block; on(d): whether the program has it; more: fields of its own. */
function add(id, [name, type, lo, hi, one, two = null, texts = null, hi2, texts2], [section, group, label], on, more) {
  if (SCALE_TYPES.includes(type)) return;
  const both = two !== null;
  for (const [i, at] of [one, ...(both ? [two] : [])].entries()) {
    const f = { size: sizeOf(type), ...shape(type, lo, i && hi2 !== undefined ? hi2 : hi, at, i && texts2 !== undefined ? texts2 : texts, name), ...more?.(at) }, was = f.dynamic;
    params.push({
      key: keyOf(id, type, at), label: both ? `${label} ch${i + 1}` : label, group, section, offset: at, type, block: id, name: both ? `${name} ch${i + 1}` : name, ...f,
      help: `${helpOf(name)}${both ? `; channel ${i + 1}` : ''}`,
      ...(on ? { dynamic: (d, ctx) => (on(d) ? was?.(d, ctx) ?? {} : { hidden: true }) } : {}),
    });
  }
}
/** Neutral values into a block's parameters. Scales and pitches stay at no shift. */
const plain = (d, block, seed) => neutralize(unit, d, params.filter((p) => p.block === block && ![32, 68, 70].includes(p.type)), { seed });
/** Change a kind: it starts with neutral values, whatever else the program has stays. seed: another one of them. */
function setMod(d, k, seed = 0) { if (d[2] !== k) changeBlock(d, 0, () => { d.fill(0, MOD, DATE); d[2] = k; if (SHIFTERS.includes(k)) { d[MODE] = HARMONY; noScale(d); } plain(d, `mod${k}`, seed); }); }
function setEnv(d, k, seed = 0) { if ((d[3] & 15) !== k) changeBlock(d, 4, () => { d.fill(0, ENV, ENV + 0x20); d[3] = (d[3] & 0xf0) | k; plain(d, `env${k}`, seed); }); }
function setFx(d, slot, k, seed = 0) {
  if (kindsOf(d)[slot] === k) return;
  changeBlock(d, 1 + Object.keys(FX).indexOf(slot), () => {
    d.fill(0, FX[slot], FX[slot] + 16);
    if (slot === 'pre1') d[1] = (d[1] & 0x0f) | (k << 4); else if (slot === 'pre2') d[1] = (d[1] & 0xf0) | k; else d[3] = (d[3] & 0x0f) | (k << 4);
    plain(d, `${slot}${k}`, seed);
  });
}
/** A new program with these kinds, its MIDI controls off. */
export function start({ mod = 0, pre1 = 0, pre2 = 0, post = 0, env = 0 } = {}, seed = 0) {
  const d = new Uint8Array(SIZE); d.fill(0x20, DATA, DATA + NAME);
  plain(d, 'input', seed); plain(d, 'output', seed);
  for (const n of range(1, 4)) { d[3 + n] = 125; setWord(d, targetAt(n), NO_TARGET); fullRange(d, n); }
  setMod(d, mod, seed); setFx(d, 'pre1', pre1, seed); setFx(d, 'pre2', pre2, seed); setFx(d, 'post', post, seed); setEnv(d, env, seed);
  return d;
}
const NEW = { mod: 1 }; // a new program: a chorus
const WORDS = { SEQ: 'stereo EQ', SXE: 'stereo exciter + EQ', DEX: 'dynamic exciter', GTE: 'gate', CMP: 'compressor', EVF: 'envelope follower', EG1: 'envelope generator 1', EG2: 'envelope generator 2' };
const modWord = (k) => BLOCKS[`mod${k}`]?.[0][0].replace(' on/off', '') ?? '';
const kindList = (k, n = 99) => KINDS[k].filter(([x]) => x <= n).map(([x, t]) => [x, x ? `${t} ${k === 'mod' ? modWord(x) : WORDS[t]}` : 'off']);
const START = 'A new one starts with plain settings';
const fxParam = (key, label, help) => ({ key, label, group: 'Effects', section: 'main', offset: key === 'post' ? 3 : 1, options: kindList('fx', key === 'post' ? 4 : 5), control: 'list', whole: true, get: (d) => kindsOf(d)[key], set: (d, v) => setFx(d, key, v), help: `${help} ${START}` });
params.push(
  fxParam('pre1', 'Pre-effect 1', 'Before the modulation.'),
  fxParam('pre2', 'Pre-effect 2', 'Between pre-effect 1 and the modulation.'),
  { key: 'mod', label: 'Modulation', group: 'Effects', section: 'main', offset: 2, options: kindList('mod'), control: 'list', whole: true, set: setMod, help: START },
  fxParam('post', 'Post-effect', 'After the modulation.'),
  { key: 'env', label: 'Envelope', group: 'Effects', section: 'main', offset: 3, options: kindList('env'), control: 'list', whole: true, get: (d) => d[3] & 15, set: setEnv, help: `Moves the modulation's parameters by the level or a trigger. ${START}` },
  { key: 'protect', label: 'Protect', group: 'Program', section: 'main', ...bit(0, 0x80), offset: 0, options: ON, control: 'switch', whole: true, help: 'On: the unit\'s own SAVE does not overwrite this memory. A program stored over MIDI does all the same' },
  { key: 'date', label: 'Saved', group: 'Program', section: 'main', offset: DATE, ...shown((d) => word(d, DATE), dateWord), help: 'The date the unit stored with the program' },
);
const IO = (group, strip) => (r) => add(group.toLowerCase(), r, ['main', group, cap(r[0].replace(strip, ''))]);
BLOCKS.input.forEach(IO('Input', 'input '));
BLOCKS.output.forEach(IO('Output', 'output '));
const harmonic = (at) => ({ whole: true, set: (d, v) => setIntervals(d, at, v) });
const user = (at) => ({ also: [SCALE, 6], set: (d, v) => { setWord(d, at, v & 0xffff); d[SCALE] = 0; noScale(d); } }); // the unit's page does the same
for (const [k] of KINDS.mod.filter(([n]) => n)) {
  const fixed = BLOCKS[`mod${k}fixed`], has = (rows, r) => rows.some((x) => JSON.stringify(x) === JSON.stringify(r));
  for (const r of BLOCKS[`mod${k}`]) {
    const both = !fixed || has(fixed, r), scaled = r[1] === 70, first = r[0] === 'scale type';
    add(`mod${k}`, r, place(r[0]), (d) => d[2] === k && (both || !(d[MODE] & FIXED)) && (!scaled || first || d[SCALE] > 0), scaled ? harmonic : r[1] === 32 && fixed ? user : null);
  }
  for (const r of fixed?.filter((x) => !has(BLOCKS[`mod${k}`], x)) ?? []) add(`mod${k}fixed`, r, ['mod', 'Pitch', cap(r[0])], (d) => d[2] === k && !!(d[MODE] & FIXED), user);
}
/** The card of a pre-, post-effect's or envelope's parameter. */
const SLOTS = { pre1: 'Pre 1', pre2: 'Pre 2', post: 'Post' }, SHORT = (t) => (/ on\/off$/.test(t) ? 'On/off' : cap(t.replace('hysterisis', 'hysteresis')));
for (const [slot, title] of Object.entries(SLOTS)) for (const [k, rows] of Object.entries(FXS[slot])) {
  const group = `${title}: ${WORDS[nameOfKind('fx', Number(k))]}`;
  rows.forEach((r) => add(`${slot}${k}`, r, ['fx', group, SHORT(r[0])], (d) => kindsOf(d)[slot] === Number(k)));
  const key = (n) => { const r = rows.find((x) => x[0] === n); return r && keyOf(`${slot}${k}`, r[1], r[4]); };
  if (key('bass level')) groupInfo[group] = { eq: { range: 12, bands: [['lowshelf', 'bass'], ['peak', 'PEQ'], ['highshelf', 'treble']].filter(([, n]) => key(`${n} level`)).map(([type, n]) => ({ type, label: n, freq: key(`${n} frequency`), gain: key(`${n} level`), ...(type === 'peak' ? { q: key(`${n} q`) } : {}), hz: (_v, _k, text) => hzText(text) })) } };
}
const STAGE = /^(attack|decay|sustain|release|start|hold) (time|level|curve)$/;
for (const [k] of KINDS.env.filter(([n]) => n)) BLOCKS[`env${k}`].forEach((r) => add(`env${k}`, r, ['env', STAGE.test(r[0]) ? 'Shape' : /^(detector|input|signal)/.test(r[0]) ? 'Detector' : /^(trigger|threshold|hyst)/.test(r[0]) ? 'Trigger' : 'Envelope', SHORT(r[0])], (d) => (d[3] & 15) === k, r[4] === ENV + 1 && k > 1 ? () => ({ whole: true }) : null)); // the trigger has a second place in the unit that only a whole program sets
const LIST0 = menusOf(Uint8Array.from({ length: SIZE }, (_, i) => (i === 2 ? NEW.mod : 0))).options;
range(1, 4).forEach((n) => {
  const group = `Control ${n}`, end = (key, label, at, help) => ({ key: `${key}${n}`, label, group, section: 'control', offset: at, whole: true, ...V.percents(0, 1024), size: 2, dynamic: (d) => rangeShape(d, n, at), help });
  params.push(
    { key: `cc${n}`, label: 'MIDI control', group, section: 'control', offset: 3 + n, whole: true, options: controlOptions(LISTS.control), control: 'list', help: 'The control change, note or pressure that moves the parameter' },
    { key: `to${n}`, label: 'Parameter', group, section: 'control', offset: targetAt(n), size: 2, whole: true, options: LIST0, control: 'list', dynamic: (d) => ({ options: menusOf(d).options }), set: (d, v) => { if (word(d, targetAt(n)) === v) return; setWord(d, targetAt(n), v); fullRange(d, n); }, help: 'What it moves while the program plays; sync: both channels. A new one starts with its whole range' },
    end('from', 'Range from', rangeAt(n), 'The parameter\'s value at the control\'s lowest position'),
    end('upto', 'Range to', rangeAt(n) + 2, 'The parameter\'s value at the control\'s highest position'),
  );
});
const program = {
  ...K.programPart, key: 'program', page: 'Program', icon: '◆', label: 'Program', size: SIZE, cols: 6,
  init: () => start(NEW),
  params,
  sections: [{ key: 'main', label: 'Program' }, { key: 'mod', label: 'Modulation' }, { key: 'notes', label: 'Harmony' }, { key: 'notes2', label: 'Harmony, voice 2' }, { key: 'delay', label: 'Delays' }, { key: 'levels', label: 'Levels' }, { key: 'fx', label: 'Pre/post-effects' }, { key: 'env', label: 'Envelope' }, { key: 'control', label: 'MIDI controls' }],
  groupInfo,
  nameField: K.nameLines(DATA, LINE),
  toCommon,
  fromCommon,
};

// ------------------------------------------------------------------ translation
const clamp01 = (v) => Math.max(0, Math.min(1, v));
/** Kinds by what other devices call them: [our kind, words]. */
const TYPES = [[20, 'Rotary', /rotar|lesl|lezl/i], [12, 'Flanger', /multi.*flang/i], [11, 'Flanger', /flang/i], [10, 'Phaser', /phas/i], [9, 'Ensemble', /ensem|string/i], [4, 'Chorus', /band.*chor/i], [3, 'Chorus', /multi.*chor/i], [2, 'Chorus', /deep.*chor/i], [18, 'Vibrato / tremolo', /vibr|trem/i], [19, 'Ring modulator', /ring/i], [17, 'Doppler', /doppl/i], [16, 'Haas panner', /haas/i], [15, 'Autopan', /pan/i], [14, 'Spiral', /spiral/i], [13, 'Modulation delay', /mod.*delay/i], [1, 'Chorus', /./]];
const PITCH = { 5: 'Pitch shifter', 6: 'Dual pitch shifter', 7: 'Pitch shift modulation', 8: 'Reverse shift' };
const rowsOf = (id) => (name, i = 0) => { const r = BLOCKS[id]?.find((x) => x[0] === name); return r ? (i ? r[5] ?? r[4] : r[4]) : null; };
/** The first LFO of a modulation: names of its speed and depth. */
const LFO = { 1: ['LFO frequency', 'LFO depth 1'], 2: ['LFO frequency', 'LFO depth'], 13: ['LFO frequency', 'LFO depth'], 14: ['autopan frequency', 'autopan depth'], 15: ['LFO 1 frequency', null], 16: ['LFO 1 frequency', null], 17: [null, null], 19: ['OSC frequency', null], 20: ['horn speed (fast)', 'horn depth'] };
const lfoOf = (k) => LFO[k] ?? ['LFO 1 frequency', 'LFO 1 depth'];
const hzOf = (v) => hzText(LISTS.freq[v] || '0'), qOf = (v) => Number(LISTS.q[v] ?? 1);
/** Channel 1's bands of the EQ blocks of a program. */
export const eqBandsOf = (d) => Object.entries(FX).flatMap(([slot, at]) => {
  const k = kindsOf(d)[slot], w = rowsOf(`fx${k}`), by = at - FX.pre1;
  if (!(k === 1 || k === 2) || !d[at]) return [];
  return [['bass', 'lowshelf'], ['PEQ', 'peak'], ['treble', 'highshelf']].filter(([n]) => w(`${n} level`) !== null).map(([name, kind]) => ({ name, kind, hz: hzOf(d[w(`${name} frequency`) + by]), gain: (d[w(`${name} level`) + by] - 120) / 10, ...(kind === 'peak' ? { q: qOf(d[w(`${name} q`) + by]) } : {}) }));
});
function toCommon(d) {
  const k = kindsOf(d), effects = {}, w = rowsOf(`mod${k.mod}`), lev = (n) => { const a = w(n); return a === null ? NaN : size15(word(d, a)) / 1024; };
  if (k.mod && d[MOD]) {
    const level = [lev('effect level'), lev('output 1 level'), lev('output level')].find(Number.isFinite) ?? 1;
    if (PITCH[k.mod]) {
      const a = k.mod === 8 ? w('pitch') : MOD + (k.mod === 6 ? 8 : 6);
      effects.pitch = { type: PITCH[k.mod], cents: signed(word(d, a)), level };
      if (k.mod === 7) { const hz = word(d, w('LFO frequency')) / 100; effects.modulation = { type: 'Chorus', hz, rate: clamp01(hz / 20), depth: clamp01(word(d, w('LFO depth')) / 1024), level }; }
    } else {
      const [f, dep] = lfoOf(k.mod), hz = f ? word(d, w(f)) / (k.mod === 19 ? 20 : 100) : NaN;
      effects.modulation = { type: TYPES.find(([n]) => n === k.mod)[1], ...(Number.isFinite(hz) ? { hz, rate: clamp01(hz / 20) } : {}), ...(dep ? { depth: clamp01(word(d, w(dep)) / 1024) } : {}), level };
    }
  }
  const bands = eqBandsOf(d);
  if (bands.some((b) => b.gain)) effects.eq = { type: 'EQ', bands };
  const data = Array.from(d.slice(0, SIZE));
  return { model: 1, kind: 'effect', name: nameOf(d), effects, extra: { family: FAMILY, model: 'DPS-M7', type: kindText(d), data, match: hashBytes(data) } };
}
/** Values inside the ranges of the unit's pages; an unknown combination becomes a new program. */
export function fit(d) {
  const o = clean(Uint8Array.from(d.subarray(0, SIZE)));
  if (!o || kindsOf(o).post > 4) return start(NEW);
  if (SHIFTERS.includes(o[2]) && o[SCALE]) for (const [int] of voices(o)) for (const [at, lo, hi] of [[KEY, 1, 12], [int, 1, 29], [int + 1, 1, 29]]) o[at] = Math.max(lo, Math.min(hi, o[at]));
  for (const n of range(1, 4)) {
    if (!menusOf(o).info.has(word(o, targetAt(n)))) { o[3 + n] = 125; setWord(o, targetAt(n), NO_TARGET); fullRange(o, n); }
    for (const at of [rangeAt(n), rangeAt(n) + 2]) { const f = rangeShape(o, n, at); if (!f.set && f.options) { if (!f.options.some(([v]) => v === word(o, at))) setWord(o, at, f.options[0][0]); } else if (!f.options) { const v = f.get ? f.get(o) : word(o, at), w = Math.max(f.min, Math.min(f.max, v)); if (w !== v) { if (f.set) f.set(o, w); else setWord(o, at, w); } } }
  }
  for (const p of params) if (p.offset >= RANGES) continue; else if (p.type !== 32 && p.type !== 70) keepInRange(o, p); else { const v = p.dynamic(o); if (!v.hidden) { const at = p.offset; if (p.type === 32) setWord(o, at, Math.max(p.min, Math.min(p.max, signed(word(o, at)))) & 0xffff); else if (p.name === 'scale type') o[at] = Math.min(7, o[at]); } }
  for (let i = DATA; i < DATA + NAME; i++) if (o[i] < 0x10) o[i] = 0x20;
  return o;
}
function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) {
    r.mapped.push('Program (exact)');
    return { data: fit(Uint8Array.from(x.data, (y) => y & 0xff)), report: tidyReport(r) };
  }
  const fx = c?.effects || {}, has = (k) => fx[k] && (fx[k].level ?? 1) > 0, done = [], d = base?.length === SIZE ? Uint8Array.from(base) : start(NEW), both = (k, name, v) => { const w = rowsOf(`mod${k}`); for (const i of [0, 1]) { const a = w(name, i); if (a !== null) setWord(d, a, v); } };
  if (c?.name) setName(d, String(c.name));
  const m = has('modulation') ? fx.modulation : has('chorus') ? { type: 'Chorus', ...fx.chorus } : null, p = !m && has('pitch') ? fx.pitch : null, e = !m && !p && has('delay') ? fx.delay : null;
  if (m) {
    const k = TYPES.find(([, , re]) => re.test(m.type ?? 'chorus'))[0], [f, dep] = lfoOf(k), rows = BLOCKS[`mod${k}`], hz = m.hz ?? (Number.isFinite(m.rate) ? clamp01(m.rate) * 20 : NaN);
    setMod(d, k); d[MOD] = 1; done.push('modulation', 'chorus'); r.mapped.push(`Modulation as ${nameOfKind('mod', k)} ${modWord(k)}`);
    if (f && Number.isFinite(hz)) { const [, , lo, hi] = rows.find((y) => y[0] === f); both(k, f, clampTo(hz * (k === 19 ? 20 : 100), lo, hi)); r.approximated.push('Speed'); }
    if (dep && Number.isFinite(m.depth)) { both(k, dep, Math.round(1024 * clamp01(m.depth))); r.approximated.push('Depth'); }
    if (Number.isFinite(m.level) && rowsOf(`mod${k}`)('effect level') !== null) { both(k, 'effect level', Math.round(1024 * clamp01(m.level))); r.approximated.push('Level'); }
  } else if (p) {
    const cents = Number.isFinite(p.cents) ? p.cents : Number.isFinite(p.semitones) ? p.semitones * 100 : 0;
    setMod(d, 5); d[MOD] = 1; d[MODE] = FIXED; d[SCALE] = 0; for (const a of [MOD + 6, MOD + 8]) setWord(d, a, clampTo(cents, -2400, 2400) & 0xffff);
    both(5, 'effect level', Math.round(1024 * clamp01(p.level ?? 1))); done.push('pitch'); r.mapped.push('Pitch as SPS pitch shifter, fixed');
  } else if (e) {
    const ms = e.ms ?? (Number.isFinite(e.time) && e.time <= 1 ? e.time * 1000 : NaN), k = 5;
    setMod(d, k); d[MOD] = 1; d[MODE] = FIXED; d[SCALE] = 0; for (const a of [MOD + 6, MOD + 8]) setWord(d, a, 0);
    if (Number.isFinite(ms)) both(k, 'predelay time', clampTo(ms * 48, 0, 48000));
    both(k, 'feedback level', Math.round(1023 * clamp01(e.feedback ?? 0))); both(k, 'effect level', Math.round(1024 * clamp01(e.level ?? 1))); both(k, 'direct level', 1024);
    done.push('delay'); r.approximated.push(`Delay as SPS pitch shifter without a shift${ms > 1000 ? ', cut to 1 s' : ''}`);
  } else r.dropped.push('No modulation, pitch or delay in the source: the program keeps its own');
  const bands = (Array.isArray(fx.eq?.bands) ? fx.eq.bands : []).filter((b) => Number.isFinite(b?.hz) && b.hz > 0 && Number.isFinite(b.gain) && b.gain);
  if (bands.length) {
    setFx(d, 'pre1', 1); done.push('eq'); const w = rowsOf('fx1'), free = [...bands].sort((a, b) => a.hz - b.hz), take = (ok) => { const i = free.findIndex(ok); return i < 0 ? null : free.splice(i, 1)[0]; };
    d[FX.pre1] = 1; for (const n of ['bass', 'PEQ', 'treble']) for (const i of [0, 1]) d[w(`${n} level`, i)] = 120;
    const put = (b, n) => { if (!b) return; const [, , lo, hi] = BLOCKS.fx1.find((y) => y[0] === `${n} frequency`), f = nearestOf(lo, hi, (v) => Math.log(hzOf(v)), Math.log(b.hz)); for (const i of [0, 1]) { d[w(`${n} frequency`, i)] = f; d[w(`${n} level`, i)] = clampTo(b.gain * 10 + 120, 0, 240); } };
    put(take((b) => /low/.test(b.kind ?? '')), 'bass'); put(take((b) => /high/.test(b.kind ?? '')), 'treble');
    const q = take(() => true); put(q, 'PEQ');
    if (q) for (const i of [0, 1]) d[w('PEQ q', i)] = nearestOf(0, 7, (v) => Math.log(qOf(v)), Math.log(Math.max(0.05, q.q ?? 0.7)));
    r.approximated.push('EQ (pre-effect 1: bass, one parametric band, treble)');
    if (free.length) r.dropped.push(`${free.length} more EQ band${free.length > 1 ? 's' : ''}`);
  }
  for (const k of Object.keys(fx)) if (!done.includes(k) && fx[k]) r.dropped.push(`Effect ${k}`);
  return { data: fit(d), report: tidyReport(r) };
}

export default {
  ...K.def,
  coverage: `Edits what the DPS-M7 plays, heard at once: 20 modulations, two pre-effects, a post-effect and an envelope with every parameter, name and value text its EDIT pages show, the harmony scales of the pitch shifters, input, output, the four MIDI controls with their ranges, the name. Reads the playing program, reads and writes the 256 user memories, loads any memory or preset, and edits the program changes, the MIDI channel and the system settings. Validated in an emulator of its OS (V${FIRMWARE.version}), not on hardware.`,
  identity: { family: [0x01, 0x00], model: [0x03, 0x00] },
  objects: [program, midi, system],
  midiNotes: [
    'SysEx F0 4C 0n 13 command ... F7, n the unit\'s MIDI channel (omni does not count) or 7F. Data as bytes in groups of 7, written as 8 characters of 7 bits, most significant first.',
    'Requests: 10 everything, 11 all user memories, 12 system, 13 MIDI, 14-15 nn a user program, its number with the upper bit in the command. An empty memory answers with rubbish. A request for a preset (16) stops all further answers until the unit is switched off, so this editor never sends one.',
    'Dumps: 19 all user memories (end, index, programs), 10 seconds; 1A system (48 bytes), 1B MIDI (258 bytes), 1C-1D nn a program for a user memory. They are taken with bulk dump receive on, off after each power-up; a protected memory is overwritten all the same.',
    'At any time: 28-2A nn loads a memory or preset, 54 plays the program sent with it, 50-52 nn writes values into the playing program from place nn on, 41 reads memory contents (answered with 40). The editor reads only the version text and the playing program.',
    'A program: flags, the kinds, four controls and their targets, their ranges, input and output, the parts that are there, the date, the name of 46 characters, a sum of the bytes before the name. Times are samples at 48 kHz.',
    'Each program has four MIDI controls (control changes 0-121, note velocity, channel pressure, note number) that move a parameter inside a range while it plays.',
    'Other commands reach the unit\'s memory directly. This editor never sends them.',
  ],
};

export const _test = { ...K, unit, fresh, program, midi, system, params, toCommon, fromCommon, recordLength, genuine, setName, compress, menusOf, setMod, setEnv, setFx, setIntervals, clean };
