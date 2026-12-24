// Sony DPS-F7 (digital dynamic filter, OS V1.03): the editor from its EPROM (docs/devices/sony-dps7.md). Every parameter, range and
// value text is what the unit's own EDIT pages give (sony-dpsf7-fw.js, written by tools/sony/dps/f7_fw.mjs); the messages, the
// memories and the MIDI and System pages are those of all four units (sony-dps-kit.js); all of it is checked against the OS in an
// emulator (tools/sony/dps/check_f7.mjs).
//   program   what the unit plays, or a memory: one of ten effects with its parameters, four MIDI controls, the name. Changes are
//             heard at once; Store writes a user memory
//   midi      which memory each program change plays, the MIDI channel, what is received
//   synth     tuning and controllers of the synthesizer and drum effects
//   system    the units of the display and the other SYSTEM settings

import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy as tidyReport } from './translate-helpers.js';
import * as FW from './sony-dpsf7-fw.js';
import * as M from './sony-dps-common.js';
import { neutralize } from './sony-dps-start.js';
import { makeKit, onTwoLines, range, list, cap, bit, shown, dateWord, clampTo, hzText, nearestOf, keepInRange, knob, PHASE, ON } from './sony-dps-kit.js';

const { FIRMWARE, KINDS, BLOCKS, LISTS, TEXTS, OTHER, EXPANDER, TARGETS, FREQS } = FW;
export { FIRMWARE, KINDS, BLOCKS, LISTS, TARGETS };
const { word } = M;
const FAMILY = 'sony-dpsf7';
// the editor's data has every part where the unit's edit buffer has it (FCB4h on): flags, effect, its data, controls, date, name
const LINE = 23, CONTROLS = 0x100, EACH = 6, DATE = 0x118, OFF = 124;
export const DATA = 0x11a, NAME = 2 * LINE, SIZE = 0x148;

// ------------------------------------------------------------------ the program's format
const LEN = new Map(KINDS.map(([n, , len, controls]) => [n, [len, controls]]));
const known = (d) => !(d[0] & 0x7f) && LEN.has(d[1]);
/** Where the parts of a stored program go, in its order: [place, length]. */
const parts = (d) => { const [len, controls] = LEN.get(d[1]); return [[0, 2 + len], ...(controls ? [[CONTROLS, 4 * EACH]] : []), [DATE, 2]]; };
const total = (d) => parts(d).reduce((p, [, n]) => p + n, 0);
/** A program as it is stored -> the editor's data. */
export function expand(rec) {
  if (!rec || rec.length < 4 || !known(rec)) return null;
  const d = new Uint8Array(SIZE); let at = 0;
  for (const [to, n] of parts(rec)) { if (at + n > rec.length) return null; d.set(rec.subarray(at, at + n), to); at += n; }
  unpackName(d, rec, at);
  return d;
}
function unpackName(d, rec, at) {
  let n = 0; d.fill(0x20, DATA, DATA + NAME);
  while (n < NAME && at < rec.length && rec[at]) { if (rec[at] === 7) { n += rec[at + 1] + 1; at += 2; } else d[DATA + n++] = rec[at++]; }
}
/** The editor's data as the unit stores it: runs of three or more spaces of the name as 7 and one less than their number, 0, the
 *  sum of all before the name, an even length. */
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
  const r = b.subarray(at); if (r.length < 4 || !known(r)) return 0;
  let n = total(r); while (n < r.length && r[n]) n += r[n] === 7 ? 2 : 1;
  return n < r.length ? (n + 3) & ~1 : 0;
}
/** Whether a record is a whole program with the right sum. */
function genuine(r) {
  if (!recordLength(r, 0)) return false;
  const n = total(r); let e = n; while (r[e]) e += r[e] === 7 ? 2 : 1;
  return r.subarray(0, n).reduce((p, x) => p + x, 0) % 256 === r[e + 1];
}
const WORDS = { 0: 'no effect', 1: 'parametric EQ', 2: 'exciter', 4: 'sub harmonics', 5: 'compressor and expander', 6: 'dynamic filter 1', 7: 'dynamic filter 2', 8: 'saturation', 9: 'vocoder', 11: 'drum sounds', 12: 'synthesizer' };
export const kindText = (d) => KINDS.find(([n]) => n === d[1])?.[1] ?? '?';
export const nameOf = (d) => M.tidy(M.nameText(d.subarray(DATA, DATA + NAME))) || `${kindText(d)} ${WORDS[d[1]] ?? ''}`;
const setName = (d, t) => { M.setNameText(d.subarray(DATA, DATA + NAME), t); return d; };
/** What the edit buffer holds without what earlier programs left in it. */
function clean(b) {
  if (b.length < SIZE || !known(b)) return null;
  const d = new Uint8Array(SIZE);
  for (const [at, n] of parts(b)) d.set(b.subarray(at, at + n), at);
  unpackName(d, b, DATA);
  return d;
}

const more = (key, label, group, offset, options, help) => ({ key, label, group, offset, options, control: options.length === 2 ? 'switch' : 'list', help });
const K = makeKit({
  model: 'f7', label: 'DPS-F7', full: 1024, fs: 48, area: 0x6dd0, fw: FW, expand, compress, recordLength, nameOf, kindOf: kindText, genuine, guarded: (r) => !!(r[0] & 0x80),
  live: { from: 2, to: DATE, whole: (p) => !!p.whole, pick: clean, buffer: [0xfcb4, SIZE], version: [0x180, `ver ${FIRMWARE.version}`] },
  synth: {
    receives: [['Program changes', 1, 'On: a program change loads a memory'], ['Control changes', 2, 'On: control changes are taken'], ['Channel pressure', 4, 'On: channel pressure is taken'], ['Pitch bend', 8, 'On: the pitch wheel is taken']],
    system: [
      more('editMode', 'Edit mode', 'Display and dial', 38, list(LISTS.editMode), 'How the EDIT pages step: all parameters or both channels as one (sync), by section or by block'),
      more('protectDisplay', 'Key protect display', 'Display and dial', 37, list(LISTS.protectDisplay), 'What the display shows while the keys are locked'),
      more('thruLevel', 'Program change thru level', 'Audio', 39, list(range(0, 10).map(String)), 'The unit\'s "program change thru level", 0 to 10'),
      more('synthOutput', 'Synth output', 'Audio', 40, ON, 'Off: the synthesizer and drum effects make no sound'),
    ],
  },
  seconds: 10.4, settle: (x) => (x.kind === 'edit' ? 2 : 25),
  scanNote: 'Read names takes 10 seconds: the unit sends all its memories.', timeUnits: LISTS.timeUnit, demo: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  demoPreset: (n) => setName(start(KINDS[n === 99 ? 0 : (n % 10) + 1][0], n), onTwoLines(K.PRESET_NAMES[n])),
});
const { unit, fresh, values: V, midi, system } = K;
export const { ROM, BYPASS, preset, demoRom, programRequest, programDump, usersDump, parse, initMidi, initSystem, playMessages, numberText } = K;

// ------------------------------------------------------------------ values
/** The texts of a list, in the unit the System page has. */
const textsOf = (n) => { const o = OTHER[n]; return TEXTS[o && (o[0] === 'time' ? unit.time === 0 : unit[o[0]] === 1) ? o[1] : n]; };
const note = (t) => t.replace(/^([A-G]#?) ?(\d)$/, '$1$2');
/** The number in a text, times in ms and frequencies in Hz; of a pair ("1 : 4.0", "70% : 30%") the part that changes. */
export function amount(text) {
  let t = String(text).replace(/([+-])\s+(?=[\d.])/, '$1').replace(/^\s*1\s*:\s*(?=\d)/, ''); if (/%?\s*:\s*\d+\s*%/.test(t)) t = t.split(':')[1];
  if (/^\s*-*\s*[LR]\s*\d/i.test(t)) t = t.replace(/^.*?([LR])\s*/i, (_, s) => (/l/i.test(s) ? '-' : ''));
  const m = /[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)/.exec(t); if (!m) return NaN;
  const rest = t.slice(m.index + m[0].length);
  return parseFloat(m[0].replace(',', '.')) * (/^\s*k/i.test(rest) || (/^\s*s/i.test(rest) && !/^\s*semi/i.test(rest)) ? 1000 : 1);
}
const plain = (t) => String(t).replace(/\s+/g, '').toLowerCase();
/** The value in lo-hi whose text is nearest to a typed one. */
function parseText(t, texts, lo, hi) {
  const vs = range(lo, hi), same = vs.find((v) => plain(texts[v - lo]) === plain(t)); if (same !== undefined) return same;
  if (/^\s*(-+|off|-?inf\w*)\s*(dB)?\s*$/i.test(t)) return vs.find((v) => /^--/.test(texts[v - lo])) ?? null;
  const x = amount(t); if (!Number.isFinite(x)) return null;
  return vs.reduce((p, v) => { const e = Math.abs(amount(texts[v - lo]) - x); return e < p[1] ? [v, e] : p; }, [null, Infinity])[0];
}
/** Whether a list is a scale (a knob with the unit's texts) or names (a menu). */
const scale = (texts) => texts.length > 10 && texts.filter((t) => Number.isFinite(amount(t)) && !/^[A-G]#? ?\d/.test(t)).length > texts.length - 2;
const SIGNED = [0x7c, 0x84, 0x134, 0x158], LISTED = [0x48, 0x6c, 0xac]; // frequencies and semitones as menus
/** The parameter fields of a row of the OS's menu, its byte at `at` (the row's own place, or a range's end). */
function shape([, type, lo, hi, , , n, mask = 0], at) {
  const field = (get, set, top = hi - lo) => {
    const t = TEXTS[n], swap = OTHER[n], first = lo > 127 ? 0 : lo;
    if (scale(t) && !LISTED.includes(type)) return { min: first, max: first + top, ...knob, get, set, format: (v) => textsOf(n)[v - first] ?? String(v), parse: (x) => parseText(x, textsOf(n), first, first + top) };
    return { get, set, options: list(t.map(note), first), control: t === TEXTS[0] ? 'switch' : 'list', ...(swap ? { dynamic: () => ({ options: list(textsOf(n), first) }) } : {}) };
  };
  const low = (m, shift = 0) => [(d) => (d[at] & m) >> shift, (d, v) => { d[at] = (d[at] & ~m) | (v << shift); }];
  switch (type) {
    case 0: return { ...V.time(lo, hi), size: 2 };
    case 0x7c: case 0x84: case 0x134: case 0x158: return field((d) => (d[at] & 0x80 ? d[at] - 128 : 127 - d[at]), (d, v) => { d[at] = d[at] & 0x80 ? 128 + v : 127 - v; });
    case 0x88: case 0x14c: return { options: PHASE, control: 'switch', get: (d) => (d[at] & 0x80 ? 0 : 1), set: (d, v) => { if (!(d[at] & 0x80) !== !!v) d[at] ^= 0xff; } };
    case 0x58: return { options: ON, control: 'switch', ...bit(at, 0x80) };
    case 0x54: case 0x10c: return field(...low(0x7f));
    case 0x90: return { options: PHASE, control: 'switch', ...bit(at, 0x10) };
    case 0x8c: case 0x138: return { options: ON, control: 'switch', ...bit(at, 1) };
    case 0x13c: return field(...low(0xf0, 4));
    case 0x140: return field(...low(0xc0, 6), 2);
    case 0x94: return field(...low(0x3f));
    // boost or cut of a band: a bit of both its levels, 18 dB up or down from 0
    case 0x15c: return { options: list(TEXTS[n]), control: 'switch', ...bit(at, 0x80), span: [at, 2], set: (d, v) => { if (!!(d[at] & 0x80) !== !!v) for (const a of [at, at + 1]) d[a] = Math.max(0, 36 - (d[a] & 0x7f)) | (v ? 0x80 : 0); } };
    case 0x160: { const texts = (d) => (d[at] & 0x80 ? CUT : TEXTS[n]), make = (t) => ({ format: (v) => t[v], parse: (x) => parseText(x, t, 0, 36) }), [get, set] = low(0x7f); return { min: 0, max: 36, ...knob, get, set, ...make(TEXTS[n]), dynamic: (d) => make(texts(d)) }; }
    case 0x350: return { options: list(LISTS.control.map((t, v) => controlName(t, v))), control: 'list' };
    default: if (mask) { let s = 0; while (!((mask >> s) & 1)) s++; return field(...low(mask, s)); } if (n === null || n === undefined) throw new Error(`value type ${type}`); return field((d) => d[at], (d, v) => { d[at] = v; });
  }
}
const CUT = TEXTS.find((t) => t.length === 37 && t[0] === '-18.0 dB');
const controlName = (t, v) => (v > 120 ? t : /^\d+$/.test(t) ? `Control ${t}` : `Control ${v} ${t}`);

// ------------------------------------------------------------------ where a parameter goes
/** [tab, card] of a part of an effect; ch: the channel (1, 2, null both). */
function placeOf(kind, title, name, ch) {
  const m = /^(SIN|NS|PLS)-(.*)$/.exec(title);
  if (m) return [{ SIN: 'sine', NS: 'noise', PLS: 'pulse' }[m[1]], `${{ SIN: 'Sine', NS: 'Noise', PLS: 'Pulse' }[m[1]]} ${m[2]}`];
  if (title === 'SCLP') return ['main', 'Soft clipper'];
  switch (kind) {
    case 1: return title === 'OUTPUT' ? ['main', 'Output'] : ch ? ['eq', `Channel ${ch}`] : ['eq', 'Bands'];
    case 2: return title === 'HPF1' || title === 'HPF2' ? ['filter', title] : title === 'DYC' ? ['dyn', 'Dynamic control'] : title === 'GATE' ? ['dyn', 'Gate'] : ['main', title === 'PATH' ? 'Signal path' : 'Levels'];
    case 4: return /^BAND/.test(title) ? ['bands', `Band ${title.slice(4)}`] : ['main', title === 'FREQ' ? 'Frequencies' : 'Levels'];
    case 5: return title === 'DYN' ? ['dyn', /^side|^control|^MIDI/.test(name) ? 'Side chain' : ch ? `Dynamics, channel ${ch}` : 'Dynamics'] : /^[AB]\./.test(title) ? ['eq', `Path ${title[0]}${ch ? `, channel ${ch}` : ''}`] : ['main', /^path A/.test(name) ? 'Path A' : /^path B/.test(name) ? 'Path B' : 'Output'];
    case 6: return /-EF$/.test(title) ? ['env', `Envelope follower: ${{ P1: 'PEQ 1', P2: 'PEQ 2' }[title.slice(0, 2)] ?? title.slice(0, 3)}`] : title === 'INPUT' || title === 'OUTPUT' ? ['main', 'Levels'] : ['filter', { PEQ1: 'Moving PEQ 1', PEQ2: 'Moving PEQ 2', LPF: 'Moving LPF', HFB: 'Booster' }[title]];
    case 7: return title === 'OUTPUT' ? ['main', 'Output'] : /^E/.test(title) || title === 'LFO' ? ['env', { EF1: 'Envelope follower 1', EF2: 'Envelope follower 2', EG: 'Envelope generator', LFO: 'LFO' }[title]] : ['filter', { BPF: 'Band pass (BPF)', MMF: 'Multi mode (MMF)', HPF: 'High pass (HPF)', DCF: 'Mix of the filters' }[title]];
    case 8: return title === 'PEQ' || title === 'BEH' ? ['eq', ch ? `EQ, channel ${ch}` : 'EQ'] : title === 'HPF' ? ['filter', 'High pass'] : ['main', title === 'STR' ? `Saturation${ch ? `, channel ${ch}` : ''}` : 'Input and output'];
    case 9: return /^BAND/.test(title) ? ['bands', 'Vocoder bands'] : title === 'PASS' ? ['bands', 'High frequencies past the bands'] : ['main', { OUTPUT: 'Levels', FREQ: 'Frequencies', DIST: 'Distortion', TRBL: 'Treble' }[title]];
    case 11: return ['main', 'Total level'];
    default: break;
  }
  if (/^OSC/.test(title)) return ['osc', `Oscillator ${title[3]}`];
  if (/^EG/.test(title)) return ['env', `EG${title[2]}`];
  return { MODE: ['main', 'Playing'], OUTPUT: ['main', /^(delay|feedback)/.test(name) ? 'Delay' : 'Levels'], 'P.EG': ['osc', 'Pitch envelope'], 'W.LFO': ['osc', 'Wave shape LFO'], BEND: ['osc', 'Pitch bend'], VIB: ['osc', 'Vibrato'], LPF: ['filter', 'LPF'], BPF1: ['filter', 'BPF1'], BPF2: ['filter', 'BPF2'], HPF: ['filter', 'HPF'], DIRECT: ['filter', 'Direct'] }[title];
}
/** A row's name without what its card says already. */
function labelOf(kind, title, name) {
  let t = name, first = `${title.toLowerCase()} `;
  if (kind === 5) t = t.replace(/^path [AB] /, '');
  if (kind !== 1 && !(kind === 8 && title === 'PEQ') && !/^(IN|OUT)PUT$/.test(title) && t.toLowerCase().startsWith(first)) t = t.slice(first.length); else if (/^EF side/.test(t)) t = t.slice(3);
  if (/^OSC\d/.test(title)) t = t.replace(/^OSC /, '');
  return cap(t.replace(/\bfreq\b/, 'frequency').replace(/^wave shape mod/, 'shape mod').replace(/^(section|band(?= on)) /, ''));
}
const HELP = [
  [/on\/off$/, 'Works or not'], [/link/, 'On: both follow one'], [/^frequency pattern$/, 'One of the sets of band frequencies'], [/^shift$/, 'Moves the output bands down or up against the input bands'], [/panpot/, 'Place between the two channels'], [/key control|control number/, 'The control change, note or pressure that opens it'],
  [/^gain recover$/, 'Gives back the level the clipper takes'], [/soft clipper level|saturation level/, 'Level where peaks are rounded off'], [/drive$/, 'How hard it is distorted'], [/^basic mode$/, 'compressor or expander'], [/ratio$/, 'How strongly it changes the level'],
  [/threshold/, 'Input level where it starts'], [/sensitivity/, 'How strongly it follows the input'], [/attack time/, 'Time to its full effect'], [/release time/, 'Time to go back'], [/hold time/, 'How long it stays'], [/decay time/, 'Time from the peak to the sustain level'], [/sustain level/, 'Level while the note or trigger holds'], [/mask time/, 'For this long a new trigger is not taken'],
  [/delay/, 'Delay time. Type ms, s or words'], [/phase$/, 'inverse: turned over'], [/trigger source|side in mode|EF source|signal source|^input$/, 'What it works from'], [/sidechain|^side /, 'Filter before the detector: what it listens to'], [/source|select/, 'What moves it'], [/intensity|KBD track$/, 'How far it is moved; minus: the other way'],
  [/break key/, 'The key from which the keyboard moves it'], [/time SW/, 'Whether the time follows it: +, off or - (the other way)'], [/velocity type/, 'How the velocity sets the level'], [/^mode$/, 'boost or cut of the band; both its levels turn over'], [/initial/, 'Where it stands without the source'], [/target|max /, 'Where the source moves it at most'],
  [/(^|[^n]) ?q$|resonance/, 'Width of the band'], [/fine/, 'Fine tuning in cents'], [/coarse/, 'Semitones up'], [/octave/, 'Pitch as the length of an organ pipe'], [/freq/, 'Its frequency'], [/level/, 'Level; per cent or dB, as the System page says'], [/time/, 'How long it takes'], [/gain$/, 'Gain of the detector'],
];
const helpOf = (name) => HELP.find(([re]) => re.test(name))?.[1] ?? cap(name);

// ------------------------------------------------------------------ parameters
const partOf = (kind, title) => BLOCKS[kind].find(([t]) => t === title)[1];
const placeIn = (kind, title, name) => partOf(kind, title).find(([n]) => n === name)[4];
/** The frequency of a band by the pattern chosen ("off", "flat" where it has none). */
export const bandText = (d, band) => (FREQS[d[1]]?.[d[d[1] === 4 ? 2 : 6] - 1]?.[band - 1] ?? '').replace(/(\d)([kH])/, '$1 $2');
/** Whether the unit shows no value for a row now: [title, name, channel] -> data -> true. */
function unused(kind, title, name, ch) {
  if (kind === 6 && /-EF$/.test(title) && /^side/.test(name)) { const at = placeIn(6, title, 'EF sidechain filter'); return name === 'side PEQ level' ? (d) => d[at] !== 1 : (d) => !d[at]; }
  if (kind === 2 && title === 'OUTPUT' && (/^dry/.test(name) ? ch === 2 : ch === 1)) return (d) => d[2] === 2;
  if (kind === 4 && /^BAND/.test(title)) return (d) => bandText(d, Number(title.slice(4))) === 'off';
  if (kind === 5 && name === 'ratio') return (d) => d[1 + ch] === 1;
  if (kind === 5 && name === 'expander ratio') return (d) => d[1 + ch] !== 1;
  if (kind === 12 && title === 'BPF1' && /^(frequency|KBD track|filter EG)/.test(name)) { const at = placeIn(12, 'BPF1', 'LPF-BPF1 link on/off'); return (d) => !!d[at]; }
  return null;
}
const params = [];
// a label without the title of the card it is on
const inGroup = (label, group) => (label.startsWith(`${group} `) ? cap(label.slice(group.length + 1)) : label);
export const keyOf = (kind, type, at, mask) => `e${kind}_${at}_${type}${mask ? `_${mask}` : ''}`;
function add(kind, title, row) {
  const [name, type, , , one, two = null, , mask] = row;
  if (type === 0x354) { // a range of MIDI values, two bytes; the unit keeps them in order
    for (const [i, end] of ['from', 'to'].entries()) params.push({ ...midiEnd(one, i, [one, 2]), key: keyOf(kind, type, one + i), label: `MIDI ${end}`, ...sectionOf(kind, title, name, null), type, name: `${name} ${end}`, kind, title, dynamic: (d) => (d[1] === kind ? {} : { hidden: true }), help: `The MIDI value that ${i ? 'closes' : 'opens'} its range` });
    return;
  }
  for (const [i, at] of [one, ...(two === null ? [] : [two])].entries()) {
    const ch = two === null ? null : i + 1, f = { size: 1, ...shape(row, at) }, was = f.dynamic, gone = unused(kind, title, name, ch), place = placeOf(kind, title, name, ch), inCard = ch && new RegExp(`hannel ${ch}$`).test(place[1]);
    params.push({
      key: keyOf(kind, type, at, mask), label: `${inGroup(labelOf(kind, title, name), place[1])}${ch && !inCard ? ` ch${ch}` : ''}`, section: place[0], group: place[1], offset: at, type, kind, title, name, ch, ...f,
      help: `${helpOf(name)}${ch ? `; channel ${ch}` : ''}`,
      dynamic: (d, ctx) => (d[1] !== kind || gone?.(d) ? { hidden: true } : was?.(d, ctx) ?? {}),
    });
  }
}
const sectionOf = (...a) => { const [section, group] = placeOf(...a); return { section, group }; };
/** An end of a range of MIDI values at base, base + 1: from never over to. */
const midiEnd = (base, i, span) => ({ offset: base + i, size: 1, min: 0, max: 127, ...knob, span, get: (d) => d[base + i], set: (d, v) => { d[base + i] = v; if (i ? d[base] > v : d[base + 1] < v) d[base + 1 - i] = v; }, format: String, parse: (t) => clampTo(amount(t), 0, 127) });

const STARTS_OFF = /gate|link|control|clipper|offset|adjuster|distortion|booster|enhancer|HPF|pass|vibrato|direct|decay/;
/** Another effect, with neutral values and its MIDI controls off; name and protection stay. seed: another one of them. */
function setKind(d, k, seed = 0) {
  if (d[1] === k) return;
  d[1] = k; d.fill(0, 2, DATE);
  neutralize(unit, d, params.filter((p) => p.kind === k && p.name && p.name !== 'expander ratio'), { seed, off: STARTS_OFF, hidden: true });
  if (k === 11) BLOCKS[11].forEach(([, rows], i) => rows.forEach((r) => { if (r[0] === 'trigger source') d[r[4]] = r[2] + i; })); // each drum on a key of its own
  if (LEN.get(k)[1]) for (const n of range(1, 4)) { const at = controlAt(n); d[at] = OFF; d[at + 1] = 0; d[at + 2] = 127; d[at + 3] = 0; fullRange(d, n); }
}
/** A new program with effect k. */
export function start(k, seed = 0) { const d = new Uint8Array(SIZE); d[1] = 255; setKind(d, k, seed); d.fill(0x20, DATA, DATA + NAME); return d; }
params.push(
  { key: 'kind', label: 'Effect', group: 'Program', section: 'main', offset: 1, options: KINDS.map(([n, t]) => [n, n ? `${t} ${WORDS[n]}` : 'off']), control: 'list', whole: true, set: setKind, help: 'What the unit does. A new one starts with plain settings' },
  { key: 'protect', label: 'Protect', group: 'Program', section: 'main', ...bit(0, 0x80), offset: 0, options: ON, control: 'switch', whole: true, help: 'On: the unit\'s own SAVE does not overwrite this memory. A program stored over MIDI does all the same' },
  { key: 'date', label: 'Saved', group: 'Program', section: 'main', offset: DATE, ...shown((d) => word(d, DATE), dateWord), help: 'The date the unit stored with the program' },
);
for (const [kind, blocks] of Object.entries(BLOCKS)) for (const [title, rows] of blocks) {
  const k = Number(kind), band = /^BAND(\d+)$/.exec(title);
  if (band) params.push({ key: `e${k}_band${band[1]}`, label: 'Frequency', ...sectionOf(k, title, '', null), offset: 0, ...shown(() => 0, () => ''), dynamic: (d) => (d[1] === k ? { options: [[0, bandText(d, Number(band[1]))]] } : { hidden: true }), help: 'Its frequency: the pattern on the Program tab sets it' });
  for (const row of rows) { add(k, title, row); if (k === 5 && row[0] === 'ratio') add(k, title, ['expander ratio', ...EXPANDER.slice(1)]); }
}

// ------------------------------------------------------------------ MIDI controls: number, MIDI range, what they move, its range
const controlAt = (n) => CONTROLS + EACH * (n - 1);
const targetRow = (d, n) => { const t = TARGETS[d[1]]?.[d[controlAt(n) + 3]]; return t ? BLOCKS[d[1]][t[1]][1][t[2]] : null; };
const NONE = { options: undefined, get: undefined, set: undefined, format: undefined, parse: undefined, control: undefined, min: undefined, max: undefined };
const RANGES = new Map();
/** The parameter fields of a range's end: the moved parameter's own values. */
function rangeShape(d, n, i) {
  const row = targetRow(d, n); if (!row) return { hidden: true };
  const at = controlAt(n) + 4 + i, id = `${at},${row[1]},${row[2]},${row[3]},${row[6]}`; let f = RANGES.get(id);
  if (!f) RANGES.set(id, f = { ...NONE, ...shape(row, at) });
  return f.dynamic ? { ...f, ...f.dynamic(d) } : f;
}
/** The whole range of what control n moves, as the unit sets it when a parameter is chosen. */
function fullRange(d, n) { const row = targetRow(d, n), at = controlAt(n); if (row) { d[at + 4] = row[2]; d[at + 5] = row[3]; } }
const TARGET_LISTS = Object.fromEntries(Object.entries(TARGETS).map(([k, l]) => [k, list(l.map(([t]) => cap(t)))]));
/** The names the unit shows: Map of target -> name. */
export const targetsOf = (d) => new Map((TARGETS[d[1]] ?? []).map(([t], v) => [v, t]));
range(1, 4).forEach((n) => {
  const group = `Control ${n}`, at = controlAt(n), span = [at, EACH], has = (d) => !!LEN.get(d[1])?.[1], base = { group, section: 'control', size: 1, span };
  params.push(
    { ...base, key: `cc${n}`, label: 'MIDI control', offset: at, options: list(LISTS.control.map(controlName)), control: 'list', dynamic: (d) => ({ hidden: !has(d) }), help: 'The control change, note or pressure that works; the effects DF1 and DF2 choose what it moves as a source on their own tabs' },
    ...['MIDI from', 'MIDI to'].map((label, i) => ({ ...base, ...midiEnd(at + 1, i, span), key: `midi${i ? 'to' : 'from'}${n}`, label, dynamic: (d) => ({ hidden: !has(d) }), help: `The MIDI value for the ${i ? 'end' : 'start'} of its range` })),
    { ...base, key: `to${n}`, label: 'Parameter', offset: at + 3, options: TARGET_LISTS[1], control: 'list', dynamic: (d) => (TARGETS[d[1]] ? { options: TARGET_LISTS[d[1]] } : { hidden: true }), set: (d, v) => { if (d[at + 3] === v) return; d[at + 3] = v; fullRange(d, n); }, help: 'What it moves while the program plays; sync: both channels. A new one starts with its whole range' },
    ...['Range from', 'Range to'].map((label, i) => ({ ...base, key: `${i ? 'upto' : 'from'}${n}`, label, offset: at + 4 + i, min: 0, max: 255, ...knob, dynamic: (d) => rangeShape(d, n, i), help: `The parameter's value at MIDI ${i ? 'to' : 'from'}` })),
  );
});

// ------------------------------------------------------------------ EQ curves
const groupInfo = {};
const eqBand = (kind, title, prefix, type, ch) => {
  const of = (re) => { const p = params.find((x) => x.kind === kind && x.title === title && re.test(x.name) && (x.ch === ch || x.ch === null)); return p?.key; };
  return { type, label: prefix, on: of(/on\/off$/), freq: of(/freq(uency)?$/), gain: of(/level$/), ...(type === 'peak' ? { q: of(/ q$/) } : {}), hz: (_v, _k, text) => hzText(text), qv: (_v, _k, text) => qOf(text) };
};
/** The width of a band as q, from either unit's text. */
const qOf = (text) => { const i = TEXTS[5].indexOf(text); return Number(i < 0 ? text : TEXTS[4][i]); };
for (const ch of [1, 2]) {
  groupInfo[`Channel ${ch}`] = { eq: { range: 12, bands: [['BASS', 'Bass', 'lowshelf'], ...range(1, 4).map((i) => [`PEQ${i}`, `PEQ${i}`, 'peak']), ['TRBL', 'Treble', 'highshelf']].map(([t, l, type]) => eqBand(1, t, l, type, ch)) } };
  for (const p of ['A', 'B']) groupInfo[`Path ${p}, channel ${ch}`] = { eq: { range: 12, bands: [[`${p}.BASS`, 'Bass', 'lowshelf'], [`${p}.PEQ`, 'PEQ', 'peak'], [`${p}.TRBL`, 'Treble', 'highshelf']].map(([t, l, type]) => eqBand(5, t, l, type, ch)) } };
  groupInfo[`EQ, channel ${ch}`] = { eq: { range: 12, bands: [['PEQ', 'PEQ', 'peak'], ['BEH', 'Bass enhancer', 'peak']].map(([t, l, type]) => eqBand(8, t, l, type, ch)) } };
}
// times of a detector or a single stage are no envelope to draw
for (const p of params) if (p.section !== 'env' || /follower|^LFO/.test(p.group)) groupInfo[p.group] ??= { envelope: false };
groupInfo['Vocoder bands'].wide = true;
const program = {
  ...K.programPart, key: 'program', page: 'Program', icon: '◆', label: 'Program', size: SIZE, cols: 6,
  init: () => start(1),
  params,
  sections: [{ key: 'main', label: 'Program' }, { key: 'eq', label: 'Equalizer' }, { key: 'dyn', label: 'Dynamics' }, { key: 'bands', label: 'Bands' }, { key: 'osc', label: 'Oscillators' }, { key: 'filter', label: 'Filters' }, { key: 'env', label: 'Envelopes' }, { key: 'sine', label: 'Sine drums' }, { key: 'noise', label: 'Noise drums' }, { key: 'pulse', label: 'Pulse drums' }, { key: 'control', label: 'MIDI controls' }],
  layout: [...new Set(params.map((p) => p.group))].map((group) => ({ group, ...(group === 'Vocoder bands' ? { rows: range(1, 16).map((b) => ({ label: `Band ${b}`, keys: [...params.filter((p) => p.kind === 9 && p.title === `BAND${b}`).map((p) => p.key), `e9_band${b}`] })) } : {}) })),
  groupInfo,
  nameField: K.nameLines(DATA, LINE),
  toCommon,
  fromCommon,
};

// ------------------------------------------------------------------ SYS.SG: the synthesizer
const synth = {
  key: 'synth', mainlib: false, page: 'Synth', icon: '♫', label: 'Synthesizer settings', size: 16, cols: 4, autoLoad: true,
  init: () => M.unhex(FW.FACTORY.synth),
  params: [
    { key: 'tune', label: 'Master tune', group: 'Tuning', offset: 0, min: 0, max: LISTS.tune.length - 1, ...knob, format: (v) => LISTS.tune[v], parse: (t) => parseText(t, LISTS.tune, 0, LISTS.tune.length - 1), help: 'The frequency of A' },
    { key: 'transpose', label: 'Transpose', group: 'Tuning', offset: 1, options: list(LISTS.transpose), control: 'list', help: 'Moves the keyboard, 100 cent a semitone' },
    ...[['Main volume', 1, 'control change 7'], ['Damper', 2, 'the hold pedal'], ['Portamento', 4, 'the portamento switch'], ['Portamento time', 8, 'control change 5']].map(([label, mask, what]) => ({ key: `rx${mask}`, label, group: 'Receive', offset: 2, ...bit(2, mask), options: ON, control: 'switch', help: `On: the synthesizer takes ${what}` })),
  ],
  warning: () => (unit.synthRead ? null : 'These settings have not been read from the unit: changes stay here until Get from device or Send.'),
  note: 'For the effects SYN and PRC. A change is stored on the unit at once; system exclusive receive must be on.',
  fetch: async (api) => { const x = await K.ask(api, K.request(K.chOf(api.ctx), 'synth'), (y) => y.kind === 'synth', 2500); unit.synthRead = true; return x.data; },
  receive: (raw) => { const x = parse(raw); if (x?.kind !== 'synth') return null; unit.synthRead = true; return x.data; },
  sendParam: (_p, _v, d, ctx) => (unit.synthRead ? [K.synthDump(K.chOf(ctx), d)] : []),
  sendAll: {
    label: 'Send', title: 'Send the synthesizer settings',
    question: () => (unit.synthRead ? 'Replace the synthesizer settings of the DPS-F7?' : 'The unit\'s settings have not been read. Replace them by the ones shown here? Cancel and use Get from device to keep them.'),
    build: (d, ctx) => { unit.synthRead = true; return [K.synthDump(K.chOf(ctx), d)]; },
  },
  toSyx: (d, ctx) => K.synthDump(K.chOf(ctx), d),
  fromSyx: (msgs) => { for (const raw of msgs) { const x = parse(raw); if (x?.synth || x?.kind === 'synth') return x.synth ?? x.data; } return null; },
};

// ------------------------------------------------------------------ translation
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const rowOf = (kind, title, name) => partOf(kind, title).find(([n]) => n === name);
/** The text and number of a row's value, channel i + 1. */
const textAt = (d, kind, title, name, i = 0) => { const r = rowOf(kind, title, name), at = i ? r[5] ?? r[4] : r[4], [t, , lo] = [TEXTS[r[6]], 0, r[2]]; return t[lo > 127 ? (d[at] & 0x80 ? d[at] - 128 : 127 - d[at]) : (d[at] & (r[1] === 0x54 ? 0x7f : 0xff)) - lo] ?? ''; };
const numberAt = (...a) => amount(textAt(...a));
/** Set a row to the step nearest to a number, in both channels. */
function put(d, kind, title, name, want) {
  const r = rowOf(kind, title, name), t = TEXTS[r[6]], log = /Hz|sec| : /.test(t[1]) || r[1] === 0x4c, f = (x) => (log ? Math.log(Math.max(0.05, x)) : x), v = nearestOf(0, t.length - 1, (i) => { const x = amount(t[i]); return Number.isFinite(x) ? f(x) : 1e9; }, f(want));
  for (const at of [r[4], r[5]]) if (at !== null && at !== undefined) d[at] = r[2] + v;
}
const onOff = (d, kind, title, v) => { const r = partOf(kind, title).find(([n]) => /on\/off$/.test(n)); d[r[4]] = v ? 1 : 0; };
const EQS = { 1: [['BASS', 'bass', 'lowshelf'], ...range(1, 4).map((i) => [`PEQ${i}`, `PEQ${i}`, 'peak']), ['TRBL', 'treble', 'highshelf']], 5: [['A.BASS', 'path A bass', 'lowshelf'], ['A.PEQ', 'path A PEQ', 'peak'], ['A.TRBL', 'path A treble', 'highshelf']], 8: [['PEQ', 'PEQ', 'peak']] };
const freqName = (kind, title, name) => (rowOf(kind, title, `${name} frequency`) ? `${name} frequency` : `${name} freq`);
/** Channel 1's EQ bands that are on. */
export const eqBandsOf = (d) => (EQS[d[1]] ?? []).filter(([t]) => d[partOf(d[1], t)[0][4]]).map(([t, n, kind]) => ({ name: n, kind, hz: numberAt(d, d[1], t, freqName(d[1], t, n)), gain: numberAt(d, d[1], t, `${n} level`), ...(kind === 'peak' ? { q: numberAt(d, d[1], t, `${n} q`) } : {}) }));
function toCommon(d) {
  const effects = {}, k = d[1], bands = eqBandsOf(d);
  if (bands.some((b) => b.gain)) effects.eq = { type: 'EQ', bands };
  if (k === 5) {
    const expander = d[2] === 1, ratio = expander ? amount(TEXTS[EXPANDER[6]][d[EXPANDER[4]]]) : numberAt(d, 5, 'DYN', 'ratio');
    effects.dynamics = { type: expander ? 'expander' : 'compressor', level: 1, stages: [{ type: expander ? 'expander' : 'compressor', threshold: numberAt(d, 5, 'DYN', 'threshold level'), ratio: Number.isFinite(ratio) ? ratio : Infinity, attack: numberAt(d, 5, 'DYN', 'attack time'), release: numberAt(d, 5, 'DYN', 'release time') }].map((s) => Object.fromEntries(Object.entries(s).filter(([, v]) => typeof v === 'string' || Number.isFinite(v)))) };
  }
  if (k === 7) effects.modulation = { type: 'Wah / dynamic filter', level: numberAt(d, 7, 'OUTPUT', 'output level') / 100 };
  if (k === 8) effects.distortion = { type: 'Saturation', level: 1 };
  if (k === 9) effects.modulation = { type: 'Vocoder', level: numberAt(d, 9, 'OUTPUT', 'output level') / 100 };
  if (k === 12) { const at = rowOf(12, 'OUTPUT', 'delay time')[4], level = numberAt(d, 12, 'OUTPUT', 'delay level') / 100; if (level > 0) effects.delay = { type: 'Delay', ms: word(d, at) / 48, feedback: clamp01(numberAt(d, 12, 'OUTPUT', 'feedback level') / 100), level: clamp01(level) }; }
  const data = Array.from(d.slice(0, SIZE));
  return { model: 1, kind: 'effect', name: nameOf(d), effects, extra: { family: FAMILY, model: 'DPS-F7', type: kindText(d), data, match: hashBytes(data) } };
}
/** Values inside the ranges of the unit's pages; an unknown effect becomes preset 1. */
export function fit(d) {
  const o = clean(Uint8Array.from(d.subarray(0, SIZE)));
  if (!o) return start(1);
  for (const n of range(1, 4)) { const at = controlAt(n); if (!LEN.get(o[1])[1]) break; if (o[at] > OFF) o[at] = OFF; for (const a of [1, 2]) o[at + a] = Math.min(127, o[at + a]); if (o[at + 1] > o[at + 2]) o.set([o[at + 2], o[at + 1]], at + 1); if (TARGETS[o[1]] && !targetRow(o, n)) { o[at] = OFF; o[at + 3] = 0; fullRange(o, n); } }
  for (const p of params) if (p.kind === undefined ? p.section === 'control' : p.kind === o[1]) keepInRange(o, p);
  for (let i = DATA; i < DATA + NAME; i++) if (o[i] < 0x10) o[i] = 0x20;
  return o;
}
function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) {
    r.mapped.push('Program (exact)');
    return { data: fit(Uint8Array.from(x.data, (y) => y & 0xff)), report: tidyReport(r) };
  }
  const fx = c?.effects || {}, d = base?.length === SIZE ? Uint8Array.from(base) : start(1), done = [];
  const dyn = fx.dynamics && (Array.isArray(fx.dynamics.stages) ? fx.dynamics.stages : [fx.dynamics]).find((s) => /comp|limit|expand|gate|ess/i.test(s?.type ?? '')), mod = String(fx.modulation?.type ?? '');
  const bands = (Array.isArray(fx.eq?.bands) ? fx.eq.bands : []).filter((b) => Number.isFinite(b?.hz) && b.hz > 0 && Number.isFinite(b.gain) && b.gain);
  if (c?.name) setName(d, String(c.name));
  if (dyn) {
    const expander = /expand|gate/i.test(dyn.type); setKind(d, 5); d[2] = d[3] = expander ? 1 : 0; done.push('dynamics'); r.mapped.push(`Dynamics as ECL ${expander ? 'expander' : 'compressor'}`);
    for (const [k, row] of [['threshold', 'threshold level'], ['attack', 'attack time'], ['release', 'release time']]) if (Number.isFinite(dyn[k])) { put(d, 5, 'DYN', row, dyn[k]); r.approximated.push(cap(k)); }
    const ratio = Number.isFinite(dyn.ratio) ? dyn.ratio : /limit/i.test(dyn.type) ? 1000 : NaN;
    if (Number.isFinite(ratio)) { const t = TEXTS[expander ? EXPANDER[6] : rowOf(5, 'DYN', 'ratio')[6]], v = ratio >= 200 ? t.length - 1 : nearestOf(0, t.length - 2, (i) => Math.log(amount(t[i])), Math.log(Math.max(1, ratio))), at = expander ? EXPANDER[4] : rowOf(5, 'DYN', 'ratio')[4]; d[at] = d[at + 1] = v; r.approximated.push('Ratio'); }
  } else if (/wah|filter/i.test(mod)) { setKind(d, 7); done.push('modulation'); r.approximated.push('Wah as DF2, with its own settings'); } else if (/vocod/i.test(mod)) { setKind(d, 9); done.push('modulation'); r.approximated.push('Vocoder as VOC, with its own settings'); } else if (fx.distortion) { setKind(d, 8); done.push('distortion'); r.approximated.push('Distortion as NLS saturation, with its own settings'); } else if (bands.length) setKind(d, 1);
  else r.dropped.push('No EQ, dynamics, wah, vocoder or distortion in the source: the program keeps its own effect');
  const slots = EQS[d[1]];
  if (bands.length && slots) {
    done.push('eq'); const free = [...bands].sort((a, b) => Math.abs(b.gain) - Math.abs(a.gain)), take = (ok) => { const i = free.findIndex(ok); return i < 0 ? null : free.splice(i, 1)[0]; };
    if (d[1] === 1) { onOff(d, 1, 'HFA', 0); onOff(d, 1, 'SCLP', 0); put(d, 1, 'OUTPUT', 'output level', 0); }
    for (const [title, name, kind] of slots) {
      const b = take((y) => (kind === 'peak' ? !/shelf|low|high/.test(y.kind ?? '') : (y.kind ?? '').includes(kind.slice(0, 3)))); onOff(d, d[1], title, !!b); if (!b) continue;
      put(d, d[1], title, freqName(d[1], title, name), b.hz); put(d, d[1], title, `${name} level`, b.gain); if (kind === 'peak') put(d, d[1], title, `${name} q`, Number.isFinite(b.q) ? b.q : 0.7);
    }
    r.approximated.push(`EQ as ${kindText(d)}`); if (free.length) r.dropped.push(`${free.length} more EQ band${free.length > 1 ? 's' : ''}`);
  }
  for (const k of Object.keys(fx)) if (!done.includes(k) && fx[k]) r.dropped.push(`Effect ${k}`);
  return { data: fit(d), report: tidyReport(r) };
}

export default {
  ...K.def,
  coverage: `Edits what the DPS-F7 plays, heard at once: its ten effects (parametric EQ, exciter, sub harmonics, compressor and expander, two dynamic filters, saturation, vocoder, drum sounds, synthesizer) with every parameter, name and value text its EDIT pages show, the four MIDI controls with their ranges, the name. Reads the playing program, reads and writes the 256 user memories, loads any memory or preset, and edits the program changes, the MIDI, synthesizer and system settings. Validated in an emulator of its OS (V${FIRMWARE.version}), not on hardware.`,
  identity: { family: [0x01, 0x00], model: [0x04, 0x00] },
  objects: [program, midi, synth, system],
  midiNotes: [
    'SysEx F0 4C 0n 14 command ... F7, n the unit\'s MIDI channel (omni does not count) or 7F. Data as bytes in groups of 7, written as 8 characters of 7 bits, most significant first. All of it only with system exclusive receive on, off after each power-up.',
    'Requests: 10 everything, 11 all user memories, 12 system, 13 MIDI, 14-15 nn a user program, its number with the upper bit in the command, 16 nn a preset, 17 synthesizer settings. An empty memory does not answer.',
    'Dumps: 18 everything in one message, 19 all user memories (end, index, programs), 10 seconds; 1A system (48 bytes), 1B MIDI (260 bytes), 1C-1D nn a program for a user memory, 1F synthesizer (16 bytes). A protected memory is overwritten all the same.',
    'At any time: 28-2A nn loads a memory or preset, 54 plays the program sent with it, 50-52 nn writes values into the playing program from place nn on, 41 reads memory contents (answered with 40). The editor reads only the version text and the playing program.',
    'A program: flags, the effect, its values, four controls (control, MIDI range, target, its range), the date, the name of 46 characters, a sum of the bytes before the name.',
    'The effects SYN and PRC are played by notes on the unit\'s channel.',
    'Other commands reach the unit\'s memory directly. This editor never sends them.',
  ],
};

export const _test = { ...K, unit, fresh, program, midi, system, synth, params, toCommon, fromCommon, recordLength, genuine, setName, compress, setKind, clean, controlAt, fullRange, parseText, SIGNED };
