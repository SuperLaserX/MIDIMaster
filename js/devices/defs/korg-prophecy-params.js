// Korg Prophecy: the parameters of a program (535 bytes), the global settings (574) and an arpeggio pattern (128). The MOSS engine is
// the Trinity's Solo program with a few bytes in other places: its rows are taken from korg-trinity-voices.js, with this unit's own
// numbers and texts (korg-prophecy-data.js). docs/devices/korg-prophecy.md.
//
// p.no: the number in a change message; p.group41: 0 global, 1 program, 2 pattern.

import { readParam, writeParam } from '../../core/model/memmap.js';
import { noteName } from '../../core/music.js';
import { SOLO } from './korg-trinity-voices.js';
import { LISTS, LFO_HZ, EQ_HIGH, EQ_LOW, NUMBERS, BODIES } from './korg-prophecy-data.js';
import { SIZE, putText } from './korg-prophecy-codec.js';

/** The value of a setting from the byte a change message carries. */
export const fromByte = (p, v) => (p.signed && v > 127 ? v - 256 : v);
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const list = (t, first = 0) => t.map((x, i) => [i + first, x]);
const signed = (v) => (v > 0 ? `+${v}` : String(v));
const two = (v) => String(v).padStart(2, '0');
const three = (v) => String(v).padStart(3, '0');
const times = (step, digits) => (v) => `${v < 0 ? '-' : '+'}${Math.abs(v * step).toFixed(digits)}`;
const PE_LIST = [[0, 'OFF'], ...list(LISTS.pe).slice(1)];
const ONOFF = list(['OFF', 'ON']);
const pan = (v) => (v === 0 ? 'LEFT' : v === 64 ? 'CENTER' : v === 127 ? 'RIGHT' : v < 64 ? `L\u2190${two(64 - v)}` : `${two(v - 64)}\u2192R`);

// ------------------------------------------------------------------ program
export const BODY = [172, 220], BODY_SIZE = 34;
/** The type of each oscillator by OSC Set (null: one oscillator): 0 standard, 1 comb, 2 VPM, 3 modulation, 4 brass, 5 reed, 6 pluck. */
export const SETS = [[0, 0], [0, 1], [0, 2], [0, 3], [1, 1], [1, 2], [1, 3], [2, 2], [2, 3], [4, null], [5, null], [6, null]];
const SET_AT = 138;
export const SET_NO = 0x9a, SET_KEY = 'v28_0';
export const plan = (d) => SETS[Math.min(d[SET_AT], 11)];
/** Where a byte of the Solo program is here. */
export const placeOf = (o) => (o < 199 ? o : o < 240 ? o + 7 : o < 409 ? o + 14 : o + 20);
/** Another set: an oscillator that becomes another type gets that type's starting values, as in the unit. */
export function setOscillators(d, v) {
  const was = plan(d); d[SET_AT] = v;
  plan(d).forEach((t, o) => { if (t !== null && t !== was[o]) d.set([...BODIES[t], ...Array(BODY_SIZE - BODIES[t].length).fill(0)], BODY[o]); });
}

const KIND = { 0: 'priority', 1: 'trigger', 2: 'side', 3: 'scaleKey', 4: 'scale', 7: 'set', 8: 'octave', 9: 'bend', 10: 'lfo', 11: 'source', 12: 'osc', 13: 'subWave', 14: 'table', 15: 'routing', 16: 'filter', 17: 'eg', 18: 'sign', 19: 'fx', 20: 'lfoWave', 21: 'lfoMode', 22: 'stdWave', 23: 'combWave', 24: 'vpmWave', 25: 'modWave1', 26: 'modWave2', 27: 'modType', 28: 'modInput', 29: 'carrier', 30: 'slave', 31: 'brass', 32: 'direction', 33: 'bell', 34: 'reed', 35: 'pluckFilter' };
const LABEL = {
  'JS(+X)': 'Bend Up', 'JS(-X)': 'Bend Down', 'JS(+X) Step': 'Up Step', 'JS(-X) Step': 'Down Step', 'JS(+Y)': 'CC#1 Intensity', 'Mod.': 'Mod. Source', Transpose: 'Semitone', Tune: 'Fine Tune', 'Velocity Control': 'Time by Velocity',
  'Category A': 'Category', 'Sweep Direction Mod.': 'Sweep Source', Shaping: 'Shape',
};
const SECTION = { dist: 'fx' };
const CARD = { Oscillators: 'Oscillators', 'Pan/Send': 'Output', Effect: 'Effects', Input: 'Comb Filter', 'OSC Setting': 'Wave', 'Assign/Hold': 'Keyboard' };
/** Cards and labels of single settings, by number. */
const OWN = {
  0xac: [null, 'Aftertouch Bend'], 0xba: [null, 'Aftertouch Intensity'], 0xc8: [null, 'Aftertouch Intensity'], 0x1a6: ['Modulator', 'Pitch Mod. Source'], 0x1a7: ['Modulator', 'Pitch Mod. Intensity'], 0x1ac: ['Modulator', 'EG Intensity Keyboard Track'],
  0x1c4: ['Pressure', 'Mod. Source'], 0x1c5: ['Pressure', 'Mod. Intensity'], 0x1c8: ['Lip', 'Character'], 0x1c9: ['Lip', 'Character Mod. Source'], 0x1ca: ['Lip', 'Character Mod. Intensity'],
  0x1cd: ['Bell', 'Type'], 0x1ce: ['Bell', 'Tone'], 0x1cf: ['Bell', 'Resonance'], 0x1d0: ['Noise', 'Level'], 0x1eb: ['Reed', 'Mod. Source'], 0x1ec: ['Reed', 'Mod. Intensity'], 0x1f0: ['Noise', 'Level'], 0x202: ['Attack', 'Noise Balance'], 0x161: ['Wah', 'Balance Mod. Intensity'],
};
for (const n of [0x158, 0x171, 0x177]) OWN[n] = [null, 'Balance Mod. Intensity'];
for (const n of [0x157, 0x170, 0x176]) OWN[n] = [null, 'Balance Mod. Source'];
const FORMAT = {
  0x163: (v) => `${v + 1} ms`, 0x16c: (v) => `${(v + 1) * 12} ms`, 0x172: (v) => `${(v + 1) * 2} ms`,
  0xb3: (v) => `${times(0.1, 1)(v)} Hz`, 0xc1: (v) => `${times(0.1, 1)(v)} Hz`,
  ...Object.fromEntries([0x69, 0x76, 0x83, 0x90].map((n) => [n, (v) => `${LFO_HZ[v]} Hz`])),
};
function kindOf(k, min, no, first) {
  const own = FORMAT[no] ? { signed: min < 0, format: FORMAT[no] } : null;
  if (own) return own;
  if (k[0] === 'L') return { options: list(LISTS[KIND[k.slice(1)]], first) };
  if (no === 0xad) return { options: list(['NORMAL', 'FINGERED']) };
  if (k[0] === 'c') return { options: list(LISTS.category) };
  if (k === 'b') return { options: ONOFF };
  if (k === 'n') return { format: noteName };
  if (k === 'p') return { format: pan };
  if (k[0] === 'x') return { signed: true, format: times(0.02, 2) };
  return min < 0 ? { signed: true, format: signed } : {};
}

function programParams() {
  const out = [], rows = new Map();
  const add = (p) => { out.push({ group41: 1, ...p }); return out.at(-1); };
  SOLO.rows.forEach(([id, sub, offset, bits, s, c, label, k, min, max, bias, when], i) => {
    const no = NUMBERS[i];
    if (!no) return;
    const osc = when >= 0 ? (SOLO.sections[s] === 'osc2' ? 1 : 0) : null;
    const [card, name] = OWN[no] ?? [];
    const group = card ?? CARD[SOLO.cards[c]] ?? SOLO.cards[c];
    const p = add({
      key: `v${id}_${sub}`, label: name ?? (LABEL[label] ?? label).replace(/ Mod\.$/, ' Mod. Source'), group, section: group === 'Category' || group === 'Oscillators' ? 'common' : SECTION[SOLO.sections[s]] ?? SOLO.sections[s],
      no: osc === null ? no : no | (0x1000 << osc), offset: osc === null ? placeOf(offset) : offset - [172, 213][osc] + BODY[osc], ...(bits ? { shift: bits % 100, bits: Math.floor(bits / 100) } : {}), ...(k[0] === 'L' ? {} : { min, max }), ...kindOf(k, min, no, bias), base: bias, osc, when, solo: i,
    });
    if (no === 0x9a) Object.assign(p, { label: 'OSC Set', relayout: true, owns: [SET_AT, ...range(BODY_SIZE, (n) => BODY[0] + n), ...range(BODY_SIZE, (n) => BODY[1] + n)], get: (d) => Math.min(11, d[SET_AT]), set: (d, v) => setOscillators(d, v) });
    rows.set(`${id}.${sub}`, p);
  });
  // the equalizer, what the Solo program does not have
  const eq = (no, at, label, max, more) => add({ key: `eq${no}`, label, group: at < 426 ? 'EQ High' : 'EQ Low', section: 'fx', no, offset: at, min: 0, max, ...more });
  const hz = (t) => ({ options: t.map((x, i) => [i, `${x.endsWith('k') ? x.slice(0, -1) : x} ${t === EQ_HIGH || x.endsWith('k') ? 'kHz' : 'Hz'}`]), control: 'knob' });
  for (const [n, at, t] of [[0x178, 423, EQ_HIGH], [0x17b, 426, EQ_LOW]]) { eq(n, at, 'Frequency', 49, hz(t)); eq(n + 1, at + 1, 'Q', 29); eq(n + 2, at + 2, 'Gain', 18, { min: -18, signed: true, format: signed }); }
  // controllers
  const wheels = ['Wheel 1', 'Wheel 2', 'Wheel 3 Up', 'Wheel 3 Down', 'Ribbon X', 'Ribbon Z', 'Foot Pedal'];
  wheels.forEach((label, i) => add({ key: `wheel${i}`, label, group: i < 4 ? 'Wheels' : i < 6 ? 'Ribbon' : 'Foot', section: 'control', no: 0x21e + i, offset: 435 + i, options: list(LISTS.wheel) }));
  add({ key: 'footSwitch', label: 'Foot Switch', group: 'Foot', section: 'control', no: 0x225, offset: 442, options: list(LISTS.footSwitch) });
  add({ key: 'ribbonCenter', label: 'X Variable Center', group: 'Ribbon', section: 'control', no: 0x226, offset: 443, options: ONOFF, hint: 'The place touched first is the middle of the ribbon.' });
  rows.set('28.17', add({ key: 'portaOn', label: 'Portamento', group: 'Portamento', section: 'pitch', no: 0x280, offset: 530, bits: 1, shift: 0, options: ONOFF }));
  // performance editor: four sets of five knobs
  for (let k = 0; k < 5; k++) add({ key: `knob${k}`, label: `Knob ${k + 1}`, group: 'Knob Positions', section: 'pe', no: 0x27b + k, offset: 525 + k, min: 0, max: 127 });
  for (let e = 0; e < 4; e++) {
    const group = `PE${e + 1}`;
    add({ key: `pe${e}On`, label: 'Active', group, section: 'pe', no: 0x277 + e, offset: 524, shift: e, bits: 1, options: ONOFF });
    for (let k = 0; k < 5; k++) {
      const no = 0x227 + 20 * e + 4 * k, at = 444 + 20 * e + 4 * k, base = { group, section: 'pe', knob: k }, key = `pe${e}k${k}`;
      add({ ...base, key: `${key}To`, label: `Knob ${k + 1} Parameter`, no, offset: at, options: PE_LIST });
      add({ ...base, key: `${key}L`, label: `Knob ${k + 1} Left`, no: no + 1, offset: at + 1, min: 0, max: 100, unit: '%' });
      add({ ...base, key: `${key}R`, label: `Knob ${k + 1} Right`, no: no + 2, offset: at + 2, min: 0, max: 100, unit: '%' });
      add({ ...base, key: `${key}C`, label: `Knob ${k + 1} Curve`, no: no + 3, offset: at + 3, options: list(LISTS.curve) });
    }
  }
  const val = (d, key) => readParam(d, rows.get(key));
  for (const p of out) {
    const tests = [];
    if (p.when >= 0) tests.push((d) => plan(d)[p.osc] === p.when);
    if (/^OSC ?2/.test(p.group)) tests.push((d) => plan(d)[1] !== null);
    const m = p.group === 'Ring' ? 0 : p.group === 'Cross' ? 1 : p.group === 'Sync' ? 2 : null;
    if (m !== null) tests.push((d) => val(d, '52.0') === m);
    const fx = /^Chorus|^Delay$/.test(p.group) ? 0 : p.group === 'Reverb' ? 1 : null;
    if (fx !== null) tests.push((d) => val(d, '40.0') === fx);
    if (tests.length) p.dynamic = (d) => (tests.every((t) => t(d)) ? {} : { hidden: true });
  }
  rows.get('52.0').relayout = true; rows.get('40.0').relayout = true;
  rows.get('27.0').label = 'Category';
  return { params: [...out, ...kept(SIZE.program, out, [[0, 16]], () => 'common')], rows };
}

/** Bits the unit has no page for: shown nowhere, kept as they are. */
function kept(size, params, texts, section) {
  const used = new Uint8Array(size);
  for (const [at, n] of texts) used.fill(255, at, at + n);
  for (const p of params) { if (p.owns) { used[p.offset] = 255; continue; } used[p.offset] |= p.bits ? (2 ** p.bits - 1) << (p.shift || 0) : 255; }
  return range(size, (i) => i).filter((i) => used[i] !== 255).map((i) => {
    const mask = ~used[i] & 255;
    return { key: `spare${i}`, label: `Byte ${i}`, group: 'Kept', section: section(i), offset: i, min: 0, max: 255, get: (d) => d[i] & mask, set: (d, v) => { d[i] = (d[i] & ~mask) | (v & mask); }, hidden: true, readOnly: true, generator: false };
  });
}
const built = programParams();
export const PROGRAM = built.params;
export const PROGRAM_SECTIONS = Object.entries({ common: 'Common', pitch: 'Pitch', osc1: 'OSC 1', osc2: 'OSC 2', sub: 'Sub / Noise', shape: 'Wave Shape', mixer: 'Mixer', filter1: 'Filter 1', filter2: 'Filter 2', amp: 'Amp', fx: 'Effects', eg: 'EG', lfo: 'LFO', control: 'Controllers', pe: 'Knobs (PE)' }).map(([key, label]) => ({ key, label }));
/** The program through the pages and items of the Solo program, for the translator the two share. That counts EGs and LFOs from 0, this
 *  unit from 1 and 7 (base). */
export const VOICE = {
  plan, rows: built.rows,
  value: (d, id, sub) => { const p = built.rows.get(`${id}.${sub}`); return p ? readParam(d, p) - (p.base || 0) : 0; },
  put: (d, id, sub, v) => { const p = built.rows.get(`${id}.${sub}`); if (p) writeParam(d, p, v + (p.base || 0)); },
};

// ------------------------------------------------------------------ global
export const ID_SIZE = 192, CONTROLLERS = ['Pitch Bend', 'Aftertouch', ...range(96, (i) => `CC#${two(i)}`)];
const SLOTS = [...['A', 'B', 'Card '].flatMap((b) => range(64, (i) => `${b}${two(i)}`))];
export const mapGroup = (i) => `${['A', 'B', 'Card'][i >> 2]} ${two((i & 3) * 16)}-${two((i & 3) * 16 + 15)}`;
export const ccGroup = (i) => (i < 2 ? 'Pitch Bend, Aftertouch' : `CC#${two(((i - 2) >> 4) * 16)}-${two(((i - 2) >> 4) * 16 + 15)}`);
function globalParams() {
  const out = [];
  const add = (no, offset, section, group, key, label, more) => out.push({ group41: 0, no, offset, section, group, key, label, ...more });
  const s = (min, max, format = signed) => ({ min, max, signed: true, format });
  const bit = (shift, texts = ['OFF', 'ON']) => ({ shift, bits: 1, options: list(texts) });
  add(1, 0, 'main', 'Tuning', 'tune', 'Master Tune', s(-100, 100, (v) => `${(440 + v / 10).toFixed(1)} Hz`));
  add(2, 1, 'main', 'Tuning', 'transpose', 'Transpose', s(-12, 12));
  add(9, 6, 'main', 'Tuning', 'transposeAt', 'Transpose Position', bit(2, LISTS.transpose));
  add(3, 2, 'main', 'Curves', 'velocityCurve', 'Velocity Curve', { options: list(range(8, (i) => String(i + 1))) });
  add(4, 3, 'main', 'Curves', 'touchCurve', 'Aftertouch Curve', { options: list(range(8, (i) => String(i + 1))) });
  add(5, 4, 'main', 'Curves', 'touchSense', 'Aftertouch Sense', { min: 0, max: 99 });
  add(6, 5, 'main', 'Curves', 'ribbonSense', 'Ribbon Z Sense', { min: 0, max: 99 });
  add(13, 6, 'main', 'Panel', 'dlyRev', 'Delay / Reverb', bit(6, LISTS.dlyRev));
  add(10, 6, 'main', 'Panel', 'octaveMode', 'Octave Switches', bit(3, ['LAT (latch)', 'ULAT (unlatch)']));
  add(11, 6, 'main', 'Panel', 'pageMemory', 'Page Memory', bit(4));
  add(12, 6, 'main', 'Panel', 'tensHold', "10's Hold", bit(5));
  add(170, 163, 'main', 'Memory Protect', 'protectProgram', 'Program', bit(0));
  add(171, 163, 'main', 'Memory Protect', 'protectPattern', 'Pattern', bit(1));
  add(7, 6, 'control', 'Pedals', 'pedalPolarity', 'Foot Pedal Polarity', bit(0, LISTS.footPolarity));
  add(8, 6, 'control', 'Pedals', 'switchPolarity', 'Foot Switch Polarity', bit(1, LISTS.footPolarity));
  for (let i = 0; i < 5; i++) add(172 + i, 164 + i, 'control', 'Knob Controllers', `knobCc${i}`, `Knob ${i + 1}`, { options: list(LISTS.wheel) });
  add(177, 169, 'control', 'Arpeggio Controllers', 'arpVelocity', 'Velocity', { options: list(LISTS.arpControl) });
  add(178, 170, 'control', 'Arpeggio Controllers', 'arpGate', 'Gate', { options: list(LISTS.arpControl) });
  for (let i = 0; i < 5; i++) add(179 + i, 171 + i, 'control', 'External Switches (EC5)', `ec5${i}`, `Switch ${'ABCDE'[i]}`, { options: list(LISTS.ec5) });
  add(184, 176, 'midi', 'MIDI', 'channel', 'Global Channel', { options: list(range(16, (i) => String(i + 1))) });
  add(185, 177, 'midi', 'MIDI', 'local', 'Local', bit(0));
  add(186, 177, 'midi', 'MIDI', 'omni', 'Omni', bit(1));
  add(187, 177, 'midi', 'MIDI', 'clock', 'Clock Source', bit(2, ['INTERNAL', 'EXTERNAL']));
  add(188, 178, 'midi', 'SysEx Filter', 'sysexOut', 'Transmit', bit(0));
  add(189, 178, 'midi', 'SysEx Filter', 'sysexIn', 'Receive', { ...bit(1, ['DISABLE', 'ENABLE']), readOnly: true, hint: 'Only on the unit: without it nothing can be edited here.' });
  add(190, 179, 'midi', 'Program Change', 'programOut', 'Transmit', bit(0));
  add(191, 179, 'midi', 'Program Change', 'programIn', 'Receive', bit(1));
  const none = (v) => (v < 0 ? '---' : three(v));
  ['A', 'B', 'Card'].forEach((b, i) => { add(192 + 2 * i, 181 + 2 * i, 'map', 'Bank Select', `bank${i}Msb`, `Bank ${b} MSB`, { ...s(-1, 127, none), control: 'number' }); add(193 + 2 * i, 180 + 2 * i, 'map', 'Bank Select', `bank${i}Lsb`, `Bank ${b} LSB`, { ...s(-1, 127, none), control: 'number' }); });
  SLOTS.forEach((t, i) => add(198 + i, 186 + i, 'map', mapGroup(i >> 4), `pc${i}`, t, { min: 0, max: 127, format: three, control: 'number' }));
  CONTROLLERS.forEach((t, i) => {
    const at = 378 + 2 * i, no = 390 + 4 * i, g = ccGroup(i);
    add(no, at, 'cc', g, `cc${i}Out`, `${t} Transmit`, bit(0));
    add(no + 1, at, 'cc', g, `cc${i}In`, `${t} Receive`, { shift: 1, bits: 2, options: list(LISTS.receive) });
    add(no + 3, at + 1, 'cc', g, `cc${i}To`, `${t} Translation`, { options: list(LISTS.translate) });
    add(no + 2, at, 'cc', g, `cc${i}Ret`, `${t} Return`, bit(3));
  });
  const cents = { ...s(-100, 100), control: 'number' };
  LISTS.scaleKey.forEach((k, i) => add(14 + i, 7 + i, 'scale', 'User Scale 1', `scale1k${i}`, k, cents));
  range(128, (i) => add(26 + i, 19 + i, 'scale', `User Scale 2: ${scaleGroup(i)}`, `scale2k${i}`, noteName(i), cents));
  return [...out, ...kept(SIZE.global, out, [], () => 'main')];
}
function scaleGroup(i) { const a = Math.floor(i / 24) * 24; return `${noteName(a)}-${noteName(Math.min(127, a + 23))}`; }
export const GLOBAL = globalParams();
export const GLOBAL_SECTIONS = Object.entries({ main: 'General', control: 'Controllers', midi: 'MIDI', map: 'Program numbers', cc: 'MIDI controllers', scale: 'User scales' }).map(([key, label]) => ({ key, label }));

// ------------------------------------------------------------------ arpeggio pattern
export const PATTERNS = ['UP', 'DOWN', 'ALT1', 'ALT2', 'RAND', 'PAT1', 'PAT2', 'PAT3', 'PAT4', 'PAT5'];
export const STEPS = 24, STEP_AT = 32, KIND_AT = 16, USER = 5, END = 13;
/** Steps in use: up to the first with tone LOOP. */
export const patternLength = (d) => { for (let i = 1; i < STEPS; i++) if (d[STEP_AT + 4 * i + 1] === END) return i; return STEPS; };
function patternParams() {
  const out = [];
  const add = (offset, group, key, label, more) => out.push({ group41: 2, no: offset + 1, offset, group, key, label, ...more });
  const user = { dynamic: (d) => (d[KIND_AT] < USER ? { hidden: true } : {}) };
  add(17, 'Pattern', 'base', 'Step Base', { options: list(LISTS.stepBase) });
  add(18, 'Pattern', 'sort', 'Sort', { options: ONOFF, hint: 'ON: the notes in order of pitch. OFF: as they were played.' });
  add(19, 'Pattern', 'low', 'Keyboard Bottom', { min: 0, max: 127, format: noteName }); add(20, 'Pattern', 'high', 'Keyboard Top', { min: 0, max: 127, format: noteName });
  add(27, 'Pattern', 'type', 'Arpeggio Type', { options: list(LISTS.arpType), ...user }); add(28, 'Pattern', 'alternation', 'Octave Alternation', { options: list(LISTS.octAlt), ...user });
  add(21, 'Velocity and Gate', 'velocity', 'Velocity', { min: 1, max: 129, format: (v) => (v === 129 ? 'STEP' : v === 128 ? 'KEY' : three(v)) }); add(23, 'Velocity and Gate', 'velocityInt', 'Velocity Controller Intensity', { min: -99, max: 99, signed: true, format: signed });
  add(24, 'Velocity and Gate', 'gate', 'Gate', { min: 1, max: 101, format: (v) => (v === 101 ? 'STEP' : `${v}%`) }); add(26, 'Velocity and Gate', 'gateInt', 'Gate Controller Intensity', { min: -99, max: 99, signed: true, format: signed });
  for (let i = 0; i < STEPS; i++) {
    const at = STEP_AT + 4 * i, step = `Step ${i + 1}`;
    add(at + 1, 'Steps', `s${i}Tone`, `${step} Tone`, { min: 1, max: i ? END : 12, format: (v) => (v === END ? 'LOOP' : two(v)), ...user, ...(i ? { relayout: true } : {}) });
    add(at + 2, 'Steps', `s${i}Vel`, `${step} Velocity`, { min: 1, max: 127, ...user });
    add(at + 3, 'Steps', `s${i}Gate`, `${step} Gate`, { min: 0, max: 100, format: (v) => (v ? `${v}%` : 'OFF'), ...user });
    add(at, 'Steps', `s${i}Off`, `${step} Offset`, { min: -49, max: 49, signed: true, format: (v) => `${signed(v)}%`, ...user });
  }
  return [...out, ...kept(SIZE.pattern, out, [], () => undefined)];
}
export const PATTERN = patternParams();

// ------------------------------------------------------------------ starting points
const least = (d, params) => { for (const p of params) if (!p.owns && !p.readOnly && (p.when === undefined || p.when < 0)) writeParam(d, p, Math.max(p.options ? p.options[0][0] : p.min, 0)); };
export function initProgram(name = 'Init Program') {
  const d = new Uint8Array(SIZE.program);
  least(d, PROGRAM);
  for (const p of PROGRAM) { if (p.offset < 172 && p.options === undefined && p.min < 0) writeParam(d, p, 0); if (p.format === noteName) writeParam(d, p, 60); }
  d[SET_AT] = 0; for (const b of BODY) d.set(BODIES[0], b);
  const V = (id, sub, v) => VOICE.put(d, id, sub, v);
  V(0x1b, 5, 1); V(0x1c, 1, 2); V(0x1c, 5, 2); V(0x1c, 9, 2); V(0x1c, 10, -2);
  for (const s of [2, 3, 12, 13]) V(0x1d, s, 50); // the pitch follows the keys
  for (const n of [0, 1]) { V(0x1d, 10 * n + 7, 10); V(0x20 + n, 0, 0); V(0x20 + n, 11, 99); V(0x31, 9 * n + 2, 99); V(0x31, 9 * n + 3, 0); }
  V(0x22, 0, 99); V(0x22, 9, 0);
  V(0x23, 1, 1); V(0x23, 2, 99); V(0x23, 3, 99); V(0x23, 0, 0); V(0x24, 1, 0); V(0x24, 2, 99); V(0x24, 3, 99);
  for (const at of [0, 9]) { V(0x25, at, 99); V(0x25, at + 5, 6); V(0x25, at + 6, 99); }
  V(0x25, 18, 64); V(0x25, 21, 127);
  [0, 0, 99, 0, 99, 0, 99, 10].forEach((v, i) => V(0x26, i, v));
  for (let e = 0; e < 4; e++) [0, 0, 99, 50, 50, 50, 50, 20, 0].forEach((v, i) => V(0x29 + e, i, v));
  for (let l = 0; l < 4; l++) { V(0x2d + l, 0, 0); V(0x2d + l, 3, 100); }
  V(0x27, 1, 50); V(0x27, 2, 50); V(0x27, 7, 20); V(0x27, 8, 80); V(0x27, 11, 80); V(0x28, 1, 10); V(0x28, 4, 20); V(0x28, 10, 25); V(0x28, 11, 30); V(0x28, 16, 10); V(0x28, 17, 50);
  d.set([30, 10, 0, 15, 10, 0], 423);
  d.set([1, 6, 7, 8, 21, 22, 23, 1, 0], 435); // wheel 1 bends, wheel 2 CC#1, wheel 3 CC#2 and 3, the ribbon CC#16 and 17, the pedal CC#18
  ['Filter1_Fc', 'Filt1_Resonance', 'Filter1FcEGInt', 'AEG_AttackTime', 'AEG_ReleaseTime'].forEach((t, k) => d.set([LISTS.pe.indexOf(t), 0, 100, 0], 444 + 4 * k));
  for (let k = 5; k < 20; k++) d.set([0, 0, 100, 0], 444 + 4 * k);
  d[524] = 1;
  return putText(d, name);
}
export function initGlobal() {
  const d = new Uint8Array(SIZE.global);
  d.set([0, 0, 2, 0, 99, 99, 32]);
  putText(d, '', 147);
  d.set([0, 24, 25, 26, 27, 28, 27, 28, 13, 6, 12, 2, 1, 0, 1, 3, 3, 0, 0, 1, 0, 2, 0], 163);
  for (let i = 0; i < 192; i++) d[186 + i] = i & 63;
  for (let i = 0; i < 98; i++) d.set([i < 2 ? 5 : 3, i], 378 + 2 * i);
  return d;
}
export function initPattern(slot = USER) {
  const d = new Uint8Array(SIZE.pattern);
  putText(d, 'INIT');
  d.set([Math.min(slot, USER), 2, 1, 0, 127, slot < USER ? 128 : 129, 0, 99, slot < USER ? 80 : 101, 0, 99, 0, 0], KIND_AT);
  for (let i = 0; i < STEPS; i++) d.set([0, i < 8 ? (i % 4) + 1 : i === 8 ? END : 1, 100, 50], STEP_AT + 4 * i);
  return d;
}
