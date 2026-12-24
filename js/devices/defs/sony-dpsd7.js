// Sony DPS-D7 (digital delay, OS V1.50): the editor from its EPROM (docs/devices/sony-dps7.md). Every parameter, range and value
// text is what the unit's own EDIT pages give (sony-dpsd7-fw.js, written by tools/sony/dps/d7_fw.mjs); the messages, the value
// texts, the memories and the MIDI and System pages are those of all four units (sony-dps-kit.js); all of it is checked against
// the OS in an emulator (tools/sony/dps/check_d7.mjs).
//   program   a memory: one of seven delay structures with its own parameters, input, output, EQ, autopan, four MIDI controls and
//             the name. The unit takes no single parameter changes: Send writes the program into a user memory and plays it with
//             a program change
//   midi      which memory each program change plays, the MIDI channel
//   system    the units of the display and the other SYSTEM settings

import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy as tidyReport } from './translate-helpers.js';
import * as FW from './sony-dpsd7-fw.js';
import * as M from './sony-dps-common.js';
import { neutralize } from './sony-dps-start.js';
import { makeKit, onTwoLines, range, list, cap, bit, shown, spread, dateWord, controlOptions, hzText, nearestOf, keepInRange, PHASE, ON } from './sony-dps-kit.js';

const { FIRMWARE, STRUCTS, COMMON, PARAMS, LISTS, FACTORY } = FW;
export { FIRMWARE, STRUCTS, COMMON, PARAMS, LISTS };
const { word, setWord, unhex } = M;
const FAMILY = 'sony-dpsd7';
export const NAME = 46, DATA = 0x17a, SIZE = DATA + NAME;

// ------------------------------------------------------------------ the program's format
export const structOf = (d) => (d[0] >> 2) & 31;
const lengthOf = (s) => STRUCTS[s - 1]?.[1] ?? 0;
const EQ_BLOCK = 0x12, PAN_BLOCK = 0x22, TAPS_END = { 4: 0x178, 5: 0x130 };
const DEFAULTS = { eq: unhex(FACTORY.eq), pan: unhex(FACTORY.pan), tap: unhex(FACTORY.tap) };
/** A program as it is stored (parts equal to their default left out, the name's spaces counted) -> the editor's data. */
export function expand(rec) {
  if (!rec || rec.length < 3) return null;
  const h = word(rec, 0), s = (h >> 10) & 31, len = lengthOf(s);
  if (!len) return null;
  const d = new Uint8Array(SIZE), cut = 8 * (h & 63), end = TAPS_END[s] ?? 0;
  if (cut && (!end || cut > end - 0x48)) return null;
  setWord(d, 0, h & 0xfc00);
  let at = 2;
  for (let i = 2; i < len;) {
    if (i === EQ_BLOCK && h & 0x40) { d.set(DEFAULTS.eq, i); i += 16; } else if (i === PAN_BLOCK && h & 0x100) { d.set(DEFAULTS.pan, i); i += 16; } else if (cut && i >= end - cut && i < end) { d.set(DEFAULTS.tap, i); i += 8; } else d[i++] = rec[at++];
  }
  let n = 0; d.fill(0x20, DATA);
  while (at < rec.length && rec[at]) { if (rec[at] === 7) { n += rec[at + 1] + 1; at += 2; } else { if (n < NAME) d[DATA + n] = rec[at]; n++; at++; } }
  return at > rec.length ? null : d;
}
/** The editor's data as the unit stores it. Only what comes back the same is left out. */
export function compress(d) {
  const s = structOf(d), len = lengthOf(s), same = (at, def) => def.every((x, i) => d[at + i] === x);
  let h = word(d, 0) & 0xfc00, cut = 0; const end = TAPS_END[s] ?? 0;
  if (same(EQ_BLOCK, DEFAULTS.eq)) h |= 0x40;
  if (same(PAN_BLOCK, DEFAULTS.pan)) h |= 0x100;
  while (end && cut < 63 && end - 8 * (cut + 1) >= 0x50 && same(end - 8 * (cut + 1), DEFAULTS.tap)) cut++;
  h |= cut;
  const out = [h >> 8, h & 0xff];
  for (let i = 2; i < len; i++) if (!((h & 0x40 && i >= EQ_BLOCK && i < EQ_BLOCK + 16) || (h & 0x100 && i >= PAN_BLOCK && i < PAN_BLOCK + 16) || (cut && i >= end - 8 * cut && i < end))) out.push(d[i]);
  const sum = out.reduce((p, x) => p + x, 0) & 0xff;
  let n = NAME; while (n && d[DATA + n - 1] === 0x20) n--;
  for (let i = 0; i < n;) { let k = i; while (k < n && d[DATA + k] === 0x20) k++; if (k - i > 2) { out.push(7, k - i - 1); i = k; } else out.push(d[DATA + i++] || 0x20); }
  out.push(0, sum);
  if (out.length & 1) out.push(0);
  return Uint8Array.from(out);
}
/** Whether the sum in a stored program is that of its data. */
function genuine(r) {
  const h = word(r, 0), n = lengthOf((h >> 10) & 31) - (h & 0x40 ? 16 : 0) - (h & 0x100 ? 16 : 0) - 8 * (h & 63);
  let e = n; while (e < r.length && r[e]) e += r[e] === 7 ? 2 : 1;
  return n > 2 && r[e + 1] === (r.subarray(0, n).reduce((p, x) => p + x, 0) & 0xff);
}
/** How many bytes a stored program takes, from its first byte. */
function recordLength(b, at) {
  const h = word(b, at), len = lengthOf((h >> 10) & 31);
  if (!len) return 0;
  let e = at + len - (h & 0x40 ? 16 : 0) - (h & 0x100 ? 16 : 0) - 8 * (h & 63);
  while (e < b.length && b[e]) e += b[e] === 7 ? 2 : 1;
  return ((e + 3) & ~1) - at;
}

export const nameOf = (d) => M.tidy(M.nameText(d.subarray(DATA, SIZE))) || STRUCTS[structOf(d) - 1]?.[0] || '';
const setName = (d, t) => { M.setNameText(d.subarray(DATA, SIZE), t); return d; };

const PAN_TOP = 390; // the unit's dial ends at 290 (20 Hz), but its own preset P85 holds 390
const K = makeKit({
  model: 'd7', label: 'DPS-D7', full: 2048, fs: 48, area: 0x6600, fw: FW, expand, compress, recordLength, nameOf,
  kindOf: (d) => STRUCTS[structOf(d) - 1][0], guarded: (r) => !!(r[0] & 0x80), genuine, seconds: 9.7,
  scanNote: 'Read names takes ten seconds: the unit sends all its memories.', timeUnits: ['word', 'msec', 'm', 'BPM'], demo: [1, 12, 26, 33, 50, 70, 80], demoPreset: (n) => setName(start((n % 7) + 1, n + 1), onTwoLines(K.PRESET_NAMES[n])),
});
const { unit, fresh, values: V, midi, system } = K;
export const { ROM, BYPASS, preset, demoRom, programRequest, programDump, usersDump, parse, levelText, initMidi, initSystem, playMessages, numberText } = K;
/** A program with structure s and neutral values: where a new program and a newly chosen structure start from. seed: another one of them. */
export function start(s, seed = 0) {
  const d = new Uint8Array(SIZE), end = TAPS_END[s] ?? 0;
  d[0] = s << 2; d.set(DEFAULTS.eq, EQ_BLOCK); d.set(DEFAULTS.pan, PAN_BLOCK); d.fill(0x20, DATA);
  for (let i = 0x48; end && i + 8 <= end; i += 8) d.set(DEFAULTS.tap, i);
  neutralize(unit, d, params.filter((p) => p.type !== undefined && (!p.s || p.s === s) && !(p.offset >= 0x68 && p.offset < end)), { seed, off: /autopan/ });
  for (const i of range(0, 3)) d[0x38 + i] = 125; // the MIDI controls are off
  return d;
}
/** The parameter fields of a value type of the OS: [min, max] of its record and where it is. */
function shape(type, lo, hi, at) {
  switch (type) {
    case 0: return V.time(lo, hi);
    case 2: return V.time(lo, hi, 2);
    case 4: return V.level(lo, hi, at);
    case 8: return V.phase(at);
    case 6: case 10: case 12: case 14: case 18: case 20: return V.percents(lo, hi);
    case 16: return V.speed(lo, hi);
    case 22: return V.degrees(lo, hi);
    case 28: return { options: ON, control: 'switch' };
    case 30: return V.gain(lo, hi);
    case 32: return V.freq(lo, hi);
    case 34: return V.q();
    case 36: return { options: list(LISTS.wave), control: 'list' };
    case 38: return { options: PHASE, control: 'switch' };
    case 42: return { options: list(LISTS.trigger), control: 'list' };
    case 44: return { options: controlOptions(LISTS.control), control: 'list' };
    default: throw new Error(`value type ${type}`);
  }
}

// ------------------------------------------------------------------ the program's parameters
/** The names a MIDI control can have, in the unit's order: input, output, EQ, autopan, then the structure's. */
const SHARED = spread([...COMMON.input, ...COMMON.output, ...COMMON.eq, ...COMMON.pan]);
export const TARGETS = PARAMS.map((rows) => [...SHARED, ...spread(rows)]);

const HELP = [
  [/panpot limit min$|limit min$/, 'Lower end of the range it moves in'], [/panpot limit max$|limit max$/, 'Upper end of the range it moves in'], [/panpot$/, 'Place between the two channels'],
  [/pre delay fdbk time$|feedback \d? ?time$|cross feedback time$/, 'Delay of what is fed back'], [/time$/, 'Delay time. Type ms, s, m, words or bpm; a bare number is in the unit shown (System page)'],
  [/trigger threshold$/, 'Input level that starts the panning'], [/level$/, 'Level; per cent or dB, as the System page says'], [/phase$/, 'inverse: turned over'],
  [/^round$/, 'Rounding of the output'], [/bass freq$/, 'Below this frequency the bass level counts'], [/treble freq$/, 'Above this frequency the treble level counts'], [/PEQ freq$/, 'Middle of the parametric band'], [/PEQ q$/, 'Width of the band: q, or octaves as the System page says'],
  [/on\/off$/, 'Works or not'], [/wave select$/, 'Shape of the movement'], [/autopan freq$/, 'Speed of the movement'], [/trigger select$/, 'What starts the panning: the input of a channel over the threshold, or a MIDI note'], [/LFO step$/, 'How far one trigger moves the panning'], [/LFO start point$/, 'Where in its cycle the panning starts'],
];
const helpOf = (name) => HELP.find(([re]) => re.test(name))?.[1] ?? name;
/** [section, card, label] of a structure's parameter. */
export function place(name) {
  let m;
  if ((m = /^tap (\d+) (.+)$/.exec(name))) { const a = 8 * Math.floor((m[1] - 1) / 8); return [`taps${a}`, `Tap ${m[1]}`, cap(m[2])]; }
  if ((m = /^early rfl\. (\d+) (.+)$/.exec(name))) return ['early', `Early reflection ${m[1]}`, cap(m[2])];
  if ((m = /^cross (tap \d+|pre delay|feedback) (.+)$/.exec(name))) return ['cross', `Cross ${m[1]}`, cap(m[2])];
  if ((m = /^pre delay( \d)?( fdbk)? (.+)$/.exec(name))) return ['delay', `Pre delay${m[1] ?? ''}${m[2] ? ' feedback' : ''}`, cap(m[3])];
  if ((m = /^(?:feedback|fdbk)( \d)? ((?:bass|treble|PEQ) .+)$/.exec(name))) return ['delay', `Feedback${m[1] ?? ''} tone`, cap(m[2])];
  if ((m = /^(?:feedback|fdbk)( \d)? (.+)$/.exec(name))) return ['delay', `Feedback${m[1] ?? ''}`, cap(m[2])];
  if ((m = /^(delay \d|mix) (.+)$/.exec(name))) return ['delay', cap(m[1]), cap(m[2])];
  return ['delay', 'Delay', cap(name.replace(/^delay /, ''))];
}
const params = [], groupInfo = {};
const keyOf = (s, type, at, ch2) => `${s ? `s${s}` : 'c'}_${at}_${type}${ch2 ? 'b' : ''}`;
function add(s, [name, type, lo, hi, one, two], [section, group, label]) {
  const both = two !== undefined;
  for (const [i, at] of [one, ...(both ? [two] : [])].entries()) {
    const f = shape(type, lo, hi, at), x = type === 38 ? bit(at, i ? 0x80 : 0x40) : {};
    params.push({
      key: keyOf(s, type, at, type === 38 && i), label: both ? `${label} ${i + 1}` : label, group, section, offset: at, s, type, name: both ? `${name} ch${i + 1}` : name, ...f, ...x,
      help: `${helpOf(name)}${both ? `; channel ${i + 1}` : ''}`,
      ...(s ? { dynamic: (d, ctx) => (structOf(d) === s ? f.dynamic?.(d, ctx) ?? {} : { hidden: true }) } : {}),
    });
  }
}
params.push(
  {
    key: 'structure', label: 'Structure', group: 'Program', section: 'main', offset: 0, options: STRUCTS.map(([n], i) => [i + 1, `${n} DELAY`]), control: 'list', get: structOf, set: (d, v) => { d[0] = (d[0] & 0x83) | (v << 2); },
    help: 'The kind of delay. On the unit it comes with the program; here a new one starts with plain settings',
    after: (d, s) => {
      const from = start(s), len = lengthOf(s);
      d.fill(0, 0x44, DATA); d.set(from.subarray(0x44, len), 0x44);
      for (const i of range(0, 3)) if (word(d, 0x3c + 2 * i) >= SHARED.length) { d[0x38 + i] = 125; setWord(d, 0x3c + 2 * i, 0); }
    },
  },
  { key: 'protect', label: 'Protect', group: 'Program', section: 'main', offset: 0, ...bit(0, 0x80), options: ON, control: 'switch', help: 'On: the unit\'s own SAVE does not overwrite this memory. A program sent over MIDI does all the same' },
  {
    key: 'date', label: 'Saved', group: 'Program', section: 'main', offset: 0, ...shown((d) => word(d, lengthOf(structOf(d)) - 2), dateWord), help: 'The date the unit stored with the program',
  },
);
const own = (group, strip) => (row) => add(0, row, ['main', group, cap(row[0].replace(strip, ''))]);
COMMON.input.forEach((r) => add(0, r, ['main', 'Input', cap(r[0].replace('input ', ''))]));
COMMON.output.forEach(own('Output', 'output '));
PARAMS.forEach((rows, i) => rows.forEach((r) => add(i + 1, r, place(r[0]))));
COMMON.eq.forEach((r) => add(0, r, ['eq', 'EQ', r[0] === 'EQ on/off' ? 'On/off' : cap(r[0])]));
COMMON.pan.forEach((r) => add(0, r, ['pan', 'Autopan', cap(r[0].replace('autopan ', ''))]));
const LONGEST = Math.max(...TARGETS.map((t) => t.length));
range(1, 4).forEach((n) => {
  const [cc, name] = [COMMON.midi[2 * n - 2], COMMON.midi[2 * n - 1]], group = `Control ${n}`;
  params.push(
    { key: `cc${n}`, label: 'MIDI control', group, section: 'control', offset: cc[4], ...shape(...cc.slice(1, 5)), help: 'The control change, note or pressure that moves the parameter' },
    { key: `to${n}`, label: 'Parameter', group, section: 'control', offset: name[4], size: 2, options: range(0, LONGEST - 1).map((v) => [v, `Parameter ${v + 1}`]), control: 'list', dynamic: (d) => ({ options: list(TARGETS[structOf(d) - 1] ?? SHARED) }), help: 'What it moves while the program plays; sync: both channels' },
  );
});
const freqHz = (_v, _k, text) => hzText(text);
function curves(s, rows, group, title) {
  const at = (re) => rows.find((r) => re.test(r[0]));
  const bass = at(/bass freq$/); if (!bass) return;
  const k = (re, i) => { const r = at(re); return r && r[4 + i] !== undefined ? keyOf(s, r[1], r[4 + i]) : undefined; };
  const bands = (i) => [['lowshelf', 'bass'], ['peak', 'PEQ'], ['highshelf', 'treble']].filter(([, n]) => at(new RegExp(`${n} freq$`))).map(([type, n]) => ({ type, label: n, freq: k(new RegExp(`${n} freq$`), i), gain: k(new RegExp(`${n} level$`), i), ...(n === 'PEQ' ? { q: k(/PEQ q$/, i) } : {}), hz: freqHz }));
  groupInfo[group] = { ...(title ? { note: title } : {}), eq: { range: 12, bands: bands(0) } };
}
curves(0, COMMON.eq, 'EQ');

const taps = range(0, 4).map((i) => ({ key: `taps${8 * i}`, label: `Taps ${8 * i + 1}-${Math.min(38, 8 * i + 8)}` }));
const program = {
  ...K.programPart, key: 'program', page: 'Program', icon: '◆', label: 'Program', size: SIZE, cols: 6,
  init: () => start(1),
  params,
  sections: [{ key: 'main', label: 'Program' }, { key: 'delay', label: 'Delay' }, ...taps, { key: 'early', label: 'Early reflections' }, { key: 'cross', label: 'Cross delays' }, { key: 'eq', label: 'EQ' }, { key: 'pan', label: 'Autopan' }, { key: 'control', label: 'MIDI controls' }],
  groupInfo,
  nameField: K.nameLines(DATA, 23),
  toCommon,
  fromCommon,
};

// ------------------------------------------------------------------ translation
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const find = (d, re, i = 0) => { const r = PARAMS[structOf(d) - 1]?.find((x) => re.test(x[0])); return r ? { row: r, at: r[4 + i] ?? r[4] } : null; };
const timeOf = (d, x) => (x ? (word(d, x.at) * (x.row[1] === 2 ? 2 : 1)) / 48 : NaN);
const FIRST = /^(delay|delay 1|tap 1|early rfl\. 1) time$/, FEEDBACK = /^feedback( 1)? level$/;
const hzOf = (v) => hzText(LISTS.freq[v] ?? '0'), qOf = (v) => Number(LISTS.q[v] ?? 1);
/** Channel 1's bands of the EQ block: [{name, kind, hz, gain, q}]. */
export const eqBandsOf = (d) => (d[0x12] ? [['bass', 'lowshelf', 0x16, 0x14], ['PEQ', 'peak', 0x1e, 0x1c], ['treble', 'highshelf', 0x1a, 0x18]].map(([name, kind, f, g]) => ({ name, kind, hz: hzOf(d[f]), gain: (d[g] - 120) / 10, ...(kind === 'peak' ? { q: qOf(d[0x20]) } : {}) })) : []);
const panHz = (v) => (v < 100 ? v / 100 : (v - 90) / 10);
function toCommon(d) {
  const s = structOf(d), type = `${STRUCTS[s - 1]?.[0]} DELAY`, ms = timeOf(d, find(d, FIRST)), fb = find(d, FEEDBACK), effects = {};
  effects.delay = { type, level: clamp01(word(d, 0x32) % 0x8000 / 2048), ms, time: clamp01(ms / 1366), feedback: fb ? clamp01((word(d, fb.at) & 0x7fff) / 2048) : 0 };
  if (d[0x22]) { const hz = panHz(word(d, 0x24)); effects.modulation = { type: 'Autopan', level: 1, hz, rate: clamp01(hz / 20), depth: clamp01((word(d, 0x2a) - word(d, 0x28)) / 2048) }; }
  const bands = eqBandsOf(d);
  if (bands.some((b) => b.gain)) effects.eq = { type: 'EQ', bands };
  const data = Array.from(d.slice(0, SIZE));
  return { model: 1, kind: 'effect', name: nameOf(d), effects, extra: { family: FAMILY, model: 'DPS-D7', type, data, match: hashBytes(data) } };
}
/** Values inside the ranges of the unit's pages; an unknown structure becomes a new program. */
export function fit(d) {
  const o = Uint8Array.from(d.subarray(0, SIZE)), s = structOf(o);
  if (!STRUCTS[s - 1]) return start(1);
  o[0] &= 0xfc; o[1] = 0; o.fill(0, lengthOf(s), DATA);
  for (const p of params) keepInRange(o, p, p.type === 16 ? PAN_TOP : undefined);
  for (let i = DATA; i < SIZE; i++) if (o[i] < 0x10) o[i] = 0x20;
  return o;
}
function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) {
    r.mapped.push('Program (exact)');
    return { data: fit(Uint8Array.from(x.data, (y) => y & 0xff)), report: tidyReport(r) };
  }
  const fx = c?.effects || {}, has = (k) => fx[k] && (fx[k].level ?? 1) > 0, e = has('delay') ? fx.delay : null, done = [];
  const fb = clamp01(e?.feedback ?? 0), d = e ? start(fb ? 2 : 1) : base?.length === SIZE ? Uint8Array.from(base) : start(1);
  if (c?.name) setName(d, String(c.name));
  if (e) {
    const ms = e.ms ?? (Number.isFinite(e.time) && e.time <= 1 ? e.time * 1366 : NaN), t = find(d, FIRST), v = Math.round(ms * 48);
    done.push('delay'); r.mapped.push(`Delay as ${STRUCTS[structOf(d) - 1][0]} DELAY`);
    if (Number.isFinite(v)) { for (const i of [0, 1]) setWord(d, t.row[4 + i], Math.max(t.row[2], Math.min(t.row[3], v))); r.approximated.push(v > t.row[3] ? `Delay time (${Math.round(ms)} ms, cut to ${Math.round(t.row[3] / 48)} ms)` : 'Delay time'); }
    if (fb) { const f = find(d, FEEDBACK); for (const i of [0, 1]) setWord(d, f.row[4 + i], Math.round(fb * 2048)); r.approximated.push('Delay feedback'); }
    if (Number.isFinite(e.level)) for (const o of [0x32, 0x34]) setWord(d, o, Math.round(clamp01(e.level) * 2048));
  } else r.dropped.push('No delay in the source: the program keeps its own');
  const pan = has('modulation') && /pan/i.test(fx.modulation.type ?? '') ? fx.modulation : null;
  d[0x22] = pan ? 1 : 0;
  if (pan) {
    const hz = pan.hz ?? (Number.isFinite(pan.rate) ? pan.rate * 20 : 1), dep = clamp01(pan.depth ?? 1);
    setWord(d, 0x24, nearestOf(10, 290, panHz, hz)); setWord(d, 0x28, Math.round(1024 * (1 - dep))); setWord(d, 0x2a, Math.round(1024 * (1 + dep)));
    done.push('modulation'); r.approximated.push('Autopan');
  }
  const bands = (Array.isArray(fx.eq?.bands) ? fx.eq.bands : []).filter((b) => Number.isFinite(b?.hz) && b.hz > 0 && Number.isFinite(b.gain) && b.gain);
  if (bands.length) {
    d.set(DEFAULTS.eq, EQ_BLOCK); d[0x12] = 1; done.push('eq');
    const free = [...bands].sort((a, b) => a.hz - b.hz), take = (ok) => { const i = free.findIndex(ok); return i < 0 ? null : free.splice(i, 1)[0]; };
    const put = (b, f, g, lo, hi) => { if (!b) return; const n = nearestOf(lo, hi, (v) => Math.log(hzOf(v)), Math.log(b.hz)); for (const i of [0, 1]) { d[f + i] = n; d[g + i] = Math.max(0, Math.min(240, Math.round(b.gain * 10 + 120))); } };
    put(take((b) => /low/.test(b.kind ?? '')), 0x16, 0x14, 4, 0x38);
    put(take((b) => /high/.test(b.kind ?? '')), 0x1a, 0x18, 0x20, 0x42);
    const p = take(() => true); put(p, 0x1e, 0x1c, 0x10, 0x42);
    if (p) for (const i of [0, 1]) d[0x20 + i] = nearestOf(0, 7, (v) => Math.log(qOf(v)), Math.log(Math.max(0.05, p.q ?? 0.7)));
    r.approximated.push('EQ (bass, one parametric band, treble)');
    if (free.length) r.dropped.push(`${free.length} more EQ band${free.length > 1 ? 's' : ''}`);
  } else if (e) d[0x12] = 0;
  for (const k of Object.keys(fx)) if (!done.includes(k) && fx[k]) r.dropped.push(`Effect ${k}`);
  return { data: fit(d), report: tidyReport(r) };
}

export default {
  ...K.def,
  coverage: `Edits the DPS-D7's programs (all seven delay structures with every parameter, name and value text its EDIT pages show, input, output, EQ, autopan, the four MIDI controls, the name), reads and writes the 256 user memories, plays any memory a program change holds, and edits the program changes, the MIDI channel and the system settings. The unit takes no single parameter changes: Send writes a memory and plays it. Validated in an emulator of its OS (V${FIRMWARE.version}), not on hardware.`,
  identity: { family: [0x01, 0x00], model: [0x01, 0x00] },
  objects: [program, midi, system],
  midiNotes: [
    'SysEx F0 4C 0n 11 command ... F7, n the unit\'s MIDI channel (omni does not count). Data as bytes in groups of 7, written as 8 characters of 7 bits, most significant first.',
    'Requests: 10 everything, 11 all user memories, 12 system, 13 MIDI, 14-16 nn a program: its number (0-255 user, 256-355 presets) has its upper bits in the command. An empty memory answers with something that is no message.',
    'Dumps: 19 all user memories (end, index, programs), 1A system (48 bytes), 1B MIDI (258 bytes), 1C-1D nn a program for a user memory. They are taken with bulk dump receive on, off after each power-up; a protected memory is overwritten all the same.',
    'A stored program leaves out the EQ, the autopan and the last taps where they are at their default; the name counts its spaces; then a sum of the data bytes.',
    'A memory dump is stored and not played, even if that memory is playing: a program change plays it. Program changes go through a table of 128 (user, preset or BYPASS).',
    'Each program has four MIDI controls (control changes 0-121, note velocity, channel pressure, note number) that move a parameter while it plays; a note can trigger the autopan.',
    'Other commands reach the unit\'s memory directly. This editor never sends them.',
  ],
};

export const _test = { ...K, unit, fresh, program, midi, system, params, toCommon, fromCommon, recordLength, setName, compress, SHARED };
