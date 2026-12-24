// Sony DPS-R7 (digital reverb, OS V1.20): the editor from its EPROM (docs/devices/sony-dps7.md). Every parameter, range and value
// text is what the unit's own EDIT pages give (sony-dpsr7-fw.js, written by tools/sony/dps/r7_fw.mjs); the messages, the value
// texts, the memories and the MIDI and System pages are those of all four units (sony-dps-kit.js); all of it is checked against
// the OS in an emulator (tools/sony/dps/check_r7.mjs).
//   program   a memory: one reverb, or two half ones in a row, a pre-effect, a post-effect, input, output, four MIDI controls and
//             the name. The unit takes no single parameter changes: Send writes the program into a user memory and plays it
//   midi      which memory each program change plays, the MIDI channel
//   system    the units of the display and the other SYSTEM settings

import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy as tidyReport } from './translate-helpers.js';
import { firmwarePresets, withFirmware } from './firmware-presets.js';
import { neutralize } from './sony-dps-start.js';
import * as FW from './sony-dpsr7-fw.js';
import * as M from './sony-dps-common.js';
import { makeKit, range, list, cap, bit, shown, spread, onTwoLines, dateWord, numeric, clampTo, controlOptions, hzText, nearestOf, keepInRange, knob, PHASE, ON } from './sony-dps-kit.js';

const { FIRMWARE, KINDS, BLOCKS, LISTS } = FW;
export { FIRMWARE, KINDS, BLOCKS, LISTS };
const { word, setWord } = M;
const FAMILY = 'sony-dpsr7';
const LINE = 23, PRE = 0x10, POST = 0x38, REV1 = 0x60, REV2 = 0x130, SECOND = REV2 - REV1, DATE = 0x200;
export const NAME = 2 * LINE, DATA = 0x202, SIZE = DATA + NAME;

// ------------------------------------------------------------------ the program's format
const LEN = Object.fromEntries(Object.entries(KINDS).map(([k, l]) => [k, Object.fromEntries(l.map(([n, , len]) => [n, len]))]));
/** {rev1, rev2, pre, post}: the kinds of a program. rev1 1-5: one reverb; 9-13: two, the second in rev2; 0: none. */
export const kindsOf = (d) => ({ rev1: d[1], rev2: d[0] & 0x7f, pre: d[2], post: d[3] });
const isDual = (d) => d[1] > 8;
const known = (d) => { const k = kindsOf(d); return LEN.pre[k.pre] && LEN.post[k.post] && (!k.rev1 || LEN.rev[k.rev1]) && (k.rev1 < 9 || (k.rev2 > 8 && LEN.rev[k.rev2])); };
/** The parts a stored program is made of: [place in the editor's data, length]. */
const parts = (d) => { const k = kindsOf(d); return [[0, 16], [PRE, LEN.pre[k.pre]], [POST, LEN.post[k.post]], ...(k.rev1 ? [[REV1, 8 + LEN.rev[k.rev1]]] : []), ...(k.rev1 > 8 ? [[REV2, 8 + LEN.rev[k.rev2]]] : []), [DATE, 2]]; };
/** A program as it is stored -> the editor's data: every part at a fixed place. */
export function expand(rec) {
  if (!rec || rec.length < 16 || !known(rec)) return null;
  const d = new Uint8Array(SIZE); let at = 0;
  for (const [to, n] of parts(rec)) { if (at + n > rec.length) return null; d.set(rec.subarray(at, at + n), to); at += n; }
  let n = 0; d.fill(0x20, DATA);
  while (n < NAME && at < rec.length && rec[at]) { if (rec[at] === 7) { n += rec[at + 1] + 1; at += 2; } else d[DATA + n++] = rec[at++]; }
  return d;
}
const core = (d) => [...parts(d).flatMap(([at, n]) => Array.from(d.subarray(at, at + n))), ...Array.from(d.subarray(DATA, SIZE), (c) => c || 0x20)];
/** The sum of a program's bytes without its name. */
const sum = (b) => b.slice(0, b.length - NAME).reduce((p, x) => p + x, 0) & 0xff;
/** The editor's data as the unit's SAVE key stores it. */
export const compress = (d) => { const b = core(d); return Uint8Array.from([...b, 0, sum(b)]); };
/** The same as it is kept when it came over MIDI: the OS writes the last two bytes the other way round, and reads both. */
const stored = (d) => { const b = core(d); return Uint8Array.from([...b, sum(b), 0]); };
/** Whether a record is a whole program with the right sum, in either place. */
const genuine = (r) => { const n = recordLength(r, 0), s = sum(r.subarray(0, n - 2)); return n > 0 && r.length >= n && !r.subarray(n - 2 - NAME, n - 2).includes(0) && ((!r[n - 2] && r[n - 1] === s) || (!r[n - 1] && r[n - 2] === s)); };
/** How many bytes a stored program takes, from its first byte. */
const recordLength = (b, at) => (known(b.subarray(at, at + 4)) ? parts(b.subarray(at, at + 4)).reduce((p, [, n]) => p + n, 0) + NAME + 2 : 0);

const nameOfKind = (k, n) => KINDS[k].find(([x]) => x === n)?.[1] ?? 'OFF';
export const kindText = (d) => { const k = kindsOf(d); return [k.pre && nameOfKind('pre', k.pre), k.rev1 && nameOfKind('rev', k.rev1), k.rev1 > 8 && nameOfKind('rev', k.rev2), k.post && nameOfKind('post', k.post)].filter(Boolean).join(' + ') || 'no effect'; };
export const nameOf = (d) => M.tidy(M.nameText(d.subarray(DATA, SIZE))) || kindText(d);
const setName = (d, t) => { M.setNameText(d.subarray(DATA, SIZE), t); return d; };

// ------------------------------------------------------------------ the presets
// The request for one can hang these units, and the DPS-R7 has no message to load one or to read what plays: its presets come
// from a copy of the user's EPROM. There a page begins with the place of each; a record ends with the name.
const PAGE = 0x10000;
/** The 100 presets of an image, each after its length (2 bytes), or null. */
function findPresets(image) {
  const names = FW.PRESET_NAMES.split('|');
  for (let page = 0; page + 2 * names.length < image.length; page += PAGE) {
    const out = [];
    const ok = names.every((name, i) => {
      const at = page + word(image, page + 2 * i), n = known(image.subarray(at, at + 4)) ? parts(image.subarray(at, at + 4)).reduce((p, [, x]) => p + x, 0) : 0, end = n ? image.indexOf(0, at + n) : -1;
      if (end < 0 || end - at - n > NAME) return false;
      const r = image.subarray(at, end); out.push(r.length >> 8, r.length & 255, ...r);
      return nameOf(expand(r)) === name;
    });
    if (ok) return Uint8Array.from(out);
  }
  return null;
}
let split = null;
const recordsIn = (t) => { const out = []; for (let i = 0; i + 2 <= t.length;) { const n = word(t, i); out.push(t.slice(i + 2, i + 2 + n)); i += 2 + n; } return out; };
export const firmware = firmwarePresets({
  id: FAMILY, unit: 'DPS-R7', what: 'presets', why: 'The DPS-R7 cannot be asked for its presets safely over MIDI.', file: "the DPS-R7's program EPROM (128 KB)",
  find: findPresets, complete: (t) => { const r = recordsIn(t); return r.length === 100 && r.every((x) => expand(x)); }, changed: (t) => { split = t && recordsIn(t); },
});

const K = makeKit({
  presets: (i) => (split ? expand(split[i]) : null),
  noPresets: 'The DPS-R7 cannot be asked for its presets. Use Load from firmware, or store the preset in a user memory on the unit and edit that memory here',
  presetNote: 'Edit needs Load from firmware: the DPS-R7 cannot be asked for its presets. Without it, store the preset in a user memory on the unit and edit that memory here. The unit plays a preset if a program change holds it (MIDI page).',
  demoPreset: (n) => setName(start(DEMO_KINDS[n % DEMO_KINDS.length], n), onTwoLines(K.PRESET_NAMES[n])),
  model: 'r7', label: 'DPS-R7', full: 1024, fs: 40, area: 0x1da00, div: 2, fw: FW, expand, compress, stored, recordLength, nameOf,
  kindOf: kindText, guarded: (r) => !!(r[0] & 0x80), genuine, single: 0xfcc4, seconds: 44.5, settle: (x, unit) => 45 + (x.kind === 'program' ? (unit.used?.reduce((p, n) => p + n, 0) ?? 0x1da00) / 190 : 0), // a longer or shorter program moves all behind it: 515 ms in a full memory
  scanNote: 'Read names takes 45 seconds: the unit sends all its memories. Edit does that first if it has not been done.', timeUnits: LISTS.timeUnit, demo: [0, 1, 4, 7, 12, 30, 44, 62, 92],
});
const { unit, fresh, values: V, midi, system } = K;
export const { ROM, BYPASS, preset, demoRom, programRequest, programDump, usersDump, parse, levelText, initMidi, initSystem, playMessages, numberText } = K;

/** The parameter fields of a value type of the OS: [min, max] of its record and where it is. */
function shape(type, lo, hi, at) {
  switch (type) {
    case 0: case 42: case 50: return V.time(lo, hi);
    case 4: return V.level(lo, hi, at);
    case 8: return V.phase(at);
    case 10: case 12: case 14: case 18: case 20: return V.percents(lo, hi);
    case 16: return V.speed(lo, hi);
    case 22: return V.degrees(lo, hi);
    case 28: return V.table(LISTS.msec, 0, hi);
    case 30: return { size: 2, options: list(hi > 2 ? LISTS.gatePost : LISTS.gate), control: 'list' };
    case 32: return { min: lo, max: hi, size: 2, ...knob, format: (v) => { const x = Math.floor(Math.abs(v - 256) * 3.90675) / 10; return `${x ? (v > 256 ? '+' : '-') : ''}${x.toFixed(1)} %`; }, parse: (t) => clampTo(numeric(String(t).replace(/([+-])\s+/, '$1')) * 2.56 + 256, lo, hi) };
    case 34: return V.table(LISTS.time1, 3, hi);
    case 36: return V.table(LISTS.time2, 3, hi);
    case 38: return { min: lo, max: hi, size: 2, ...knob, format: (v) => (Math.floor(v * 3.90652) / 1000).toFixed(3), parse: (t) => { const x = numeric(t); return Number.isFinite(x) ? clampTo(x * 256 + (Number.isInteger(x * 256) ? 0 : 0.25), lo, hi) : null; } };
    case 40: return { min: lo, max: hi, size: 2, ...knob, format: (v) => String(5 * v), parse: (t) => clampTo(numeric(t) / 5, lo, hi) };
    case 44: case 52: return { size: 2, options: list(LISTS.form), control: 'list', get: (d) => word(d, at) & 0x7fff, set: (d, v) => setWord(d, at, (word(d, at) & 0x8000) | v) }; // its top bit is the direction
    case 46: case 54: return { ...V.phase(at), options: list(['normal', 'reverse']) };
    case 48: case 56: return { min: lo, max: hi, size: 2, ...knob, format: (v) => `${(v / 100).toFixed(2)} sec`, parse: (t) => clampTo(numeric(t) * (/ms/i.test(t) ? 0.1 : 100), lo, hi) };
    case 58: return { options: ON, control: 'switch' };
    case 60: return V.gain(lo, hi);
    case 62: return V.freq(lo, hi);
    case 64: return V.q(lo, hi);
    case 66: return { options: list(LISTS.wave), control: 'list' };
    case 68: return { options: PHASE, control: 'switch' };
    case 72: return { options: list(LISTS.trigger), control: 'list' };
    case 74: return { min: lo, max: hi, ...knob, format: (v) => `${v} word${v > 1 ? 's' : ''}`, parse: (t) => clampTo(numeric(t) * (/ms/i.test(t) ? 40 : 1), lo, hi) };
    case 76: case 78: { const zero = lo === 15 ? 10 : 0; return { min: lo, max: hi, ...knob, format: (v) => ((v - zero) / 10).toFixed(2), parse: (t) => clampTo(numeric(t) * 10 + zero, lo, hi) }; }
    default: throw new Error(`value type ${type}`);
  }
}

// ------------------------------------------------------------------ what a MIDI control can move
/** The blocks of the EDIT menu by the number they have in a control's target: [title, names]. */
const MENUS = new Map();
function menusOf(d) {
  const k = kindsOf(d), id = `${k.rev1},${k.rev1 > 8 ? k.rev2 : 0},${k.pre},${k.post}`;
  let m = MENUS.get(id);
  if (!m) {
    const at = (block, title, rows) => (rows ? [[block, title, spread(rows).slice(0, 256)]] : []);
    m = [...at(6, 'Input', BLOCKS.input), ...at(4, 'Pre-effect', BLOCKS[`pre${k.pre}`]),
      ...(k.rev1 > 8 ? [...at(0, 'Levels', BLOCKS.levels2), ...at(2, 'Reverb 1', BLOCKS[`rev${k.rev1}`]), ...at(3, 'Reverb 2', BLOCKS[`rev${k.rev2}`])] : k.rev1 ? [...at(0, 'Levels', BLOCKS.levels), ...at(1, 'Reverb', BLOCKS[`rev${k.rev1}`])] : []),
      ...at(5, 'Post-effect', BLOCKS[`post${k.post}`]), ...at(7, 'Output', BLOCKS.output)];
    m.options = m.flatMap(([block, title, names]) => names.map((t, i) => [(block << 12) | i, `${title}: ${t}`]));
    MENUS.set(id, m);
  }
  return m;
}
/** The names the unit shows: Map of target -> name. */
export const targetsOf = (d) => new Map(menusOf(d).flatMap(([block, , names]) => names.map((t, i) => [(block << 12) | i, t])));
const NO_TARGET = 0x6000; // input level sync, as the presets have it with the control off
/** Controls that point into a block that is no longer there are switched off. */
function tidyControls(d) { const ok = new Set(menusOf(d).options.map(([v]) => v)); for (const i of range(0, 3)) if (!ok.has(word(d, 8 + 2 * i))) { d[4 + i] = 125; setWord(d, 8 + 2 * i, NO_TARGET); } }

// ------------------------------------------------------------------ the program's parameters
const HELP = [
  [/limit min$/, 'Lower end of the range it moves in'], [/limit max$/, 'Upper end of the range it moves in'], [/panpot$/, 'Place between the two channels'], [/reverb time$/, 'How long the reverb lasts'],
  [/gate time/, 'How long the reverb is let through. Type ms, s or words'], [/envelope form/, 'Curve of the reverb while the gate is open'], [/envelope direction/, 'normal: dies away; reverse: grows'], [/envelope time/, 'How long that curve takes'], [/release form$/, 'How the reverb ends after the gate'],
  [/(attack|release) time$/, 'How fast the gate opens or closes'], [/feedback time$/, 'Delay of what is fed back'], [/time$/, 'Delay time. Type ms, s, m, feet, words or bpm; a bare number is in the unit shown (System page)'],
  [/presence/, 'How much of the highs the reverb keeps'], [/rotate high$/, 'How long the highs last in the reverb'], [/^rotate/, 'Tone of what goes round in the reverb'], [/^spread$/, 'How far apart the reflections are'], [/^size$/, 'Size of the room'],
  [/hysterisis/, 'How far under the threshold the gate closes again'], [/threshold/, 'Input level that triggers it'], [/exciter level$/, 'Amount of new high harmonics; minus: turned over'], [/direct level$/, 'The sound without the effect'],
  [/level$/, 'Level; per cent or dB, as the System page says'], [/phase$/, 'inverse: turned over'], [/bass freq$/, 'Below this frequency the bass level counts'], [/treble freq$/, 'Above this frequency the treble level counts'], [/PEQ.* freq$/, 'Middle of the parametric band'], [/ q$/, 'Width of the band: q, or octaves as the System page says'],
  [/on\/off$/, 'Works or not'], [/wave select$/, 'Shape of the movement'], [/LFO freq$/, 'Speed of the movement'], [/^depth$/, 'How far it moves'], [/trigger select$/, 'What starts it'], [/LFO step$/, 'How far one trigger moves the panning'], [/LFO start point$/, 'Where in its cycle the panning starts'],
];
const helpOf = (name) => HELP.find(([re]) => re.test(name))?.[1] ?? cap(name);
const TONE = /^((?:predelay RT|delay RT|rotate) )?((?:bass|treble|PEQ) .+)$/;
/** [section, card, label] of a reverb's parameter; n: 1 or 2. */
export function place(name, n = 1) {
  let m; const s = `rev${n}`;
  if ((m = /^early ref\. ?(\d+) (.+)$/.exec(name))) { const a = 8 * Math.floor((m[1] - 1) / 8); return [`early${n}_${a}`, `Early reflection ${m[1]}`, cap(m[2])]; }
  if ((m = /^(2nd |cross )?early ref\. (.+)$/.exec(name))) return [`early${n}_0`, m[1] ? `${cap(m[1].trim())} early reflection` : 'Early reflection', cap(m[2])];
  if ((m = TONE.exec(name))) return [s, m[1] === 'rotate ' ? 'Tone in the reverb' : m[1] ? `${cap(m[1].replace(' RT ', ''))} tone` : 'Tone', cap(m[2])];
  if ((m = /^((?:2nd |cross |2nd cross |center )?(?:predelay|PD)(?: \d)?(?: feedback)?|tap \d|(?:delay )?feedback|send CH1-CH2|dry output|center output|maindelay in \w+) (level|phase|time)$/.exec(name))) return [s, cap(m[1].replace('PD', 'predelay')), cap(m[2])];
  if ((m = /^(gate|envelope|release) (.+)$/.exec(name))) return [s, 'Gate', cap(name)];
  return [s, 'Reverb', cap(name)];
}
const params = [], groupInfo = {};
const keyOf = (id, type, at, ch2) => `${id}_${at}_${type}${ch2 ? 'b' : ''}`;
/** Add a row of the OS's menu. id: its block; on(d): whether the program has it; shift: where a second reverb is. */
function add(id, [name, type, lo, hi, one, two], [section, group, label], on, shift = 0) {
  if (type === 26) return; // time scale: a function of the unit's page, not a value
  const both = two !== undefined;
  for (const [i, x] of [one, ...(both ? [two] : [])].entries()) {
    const at = x + shift, f = shape(type, lo, hi, at);
    params.push({
      key: keyOf(id, type, at, type === 68 && i), label: both ? `${label} ${i + 1}` : label, group, section, offset: at, type, block: id, name: both ? `${name} ch${i + 1}` : name, ...f, ...(type === 68 ? bit(at, i ? 0x80 : 0x40) : {}),
      help: `${helpOf(name)}${both ? `; channel ${i + 1}` : ''}`,
      ...(on ? { dynamic: (d, ctx) => (on(d) ? f.dynamic?.(d, ctx) ?? {} : { hidden: true }) } : {}),
    });
  }
}
/** Neutral values into blocks of parameters. seed: another set of them. */
const plain = (d, seed, ...blocks) => neutralize(unit, d, params.filter((p) => blocks.includes(p.block)), { seed });
/** Change a kind: it starts with neutral values, whatever else the program has stays. */
function setPre(d, k, seed = 0) { if (d[2] === k) return; d[2] = k; d.fill(0, PRE + 16, POST); plain(d, seed, `pre${k}`); tidyControls(d); }
function setPost(d, k, seed = 0) { if (d[3] === k) return; d[3] = k; d.fill(0, POST + 16, REV1); plain(d, seed, `post${k}`); tidyControls(d); }
function setRev1(d, k, seed = 0) {
  if (d[1] === k) return;
  const had = d[1], whole = !had || !k || had > 8 !== k > 8;
  d[1] = k;
  if (whole) { d.fill(0, REV1, DATE); d[0] &= 0x80; if (k > 8) { d[0] |= 9; plain(d, seed, 'lev2', 'rev9x'); } else if (k) plain(d, seed, 'lev'); } else d.fill(0, REV1 + 8, k > 8 ? REV2 : DATE);
  plain(d, seed, `rev${k}`); tidyControls(d);
}
function setRev2(d, k, seed = 0) { if ((d[0] & 0x7f) === k || !isDual(d)) return; d[0] = (d[0] & 0x80) | k; d.fill(0, REV2 + 8, DATE); plain(d, seed, `rev${k}x`); tidyControls(d); }
const DEMO_KINDS = [[1], [2, 1, 1], [3, 2, 3], [4, 0, 1], [5, 4], [12, 1, 0, 9], [9, 0, 2, 10], [13, 3, 0, 11], [1, 5, 7], [10, 6, 5, 12]]; // reverb 1, pre-effect, post-effect, reverb 2
/** A new program: a reverb, a pre- and a post-effect, for two reverbs the second. seed: other neutral values. */
export function start([rev1, pre = 0, post = 0, rev2 = 0], seed = 0) {
  const d = new Uint8Array(SIZE); d.fill(0x20, DATA);
  for (const i of range(0, 3)) { d[4 + i] = 125; setWord(d, 8 + 2 * i, NO_TARGET); } // the MIDI controls are off
  plain(d, seed, 'input', 'output');
  setRev1(d, rev1, seed); if (rev2) setRev2(d, rev2, seed); setPre(d, pre, seed); setPost(d, post, seed);
  return d;
}
const WORDS = { HLR: 'hall', RMR: 'room', PLR: 'plate', GTR: 'gate', ERF: 'early reflections', DL1: 'delay 1', DL2: 'delay 2', SEQ: 'stereo EQ', PHS: 'phase shifter', FLG: 'flanger', SXE: 'stereo exciter + EQ', MXE: 'mono exciter + EQ', GTE: 'gate', APN: 'autopan', OFF: 'off' };
const kindList = (k, test = () => true) => KINDS[k].filter(([n]) => test(n)).map(([n, t]) => [n, t === 'OFF' ? 'off' : `${t} ${WORDS[t]}${n > 8 ? ' (one of two)' : ''}`]);
const DUALS = kindList('rev', (n) => n > 8).map(([n, t]) => [n, t.replace(' (one of two)', '')]);
params.push(
  { key: 'pre', label: 'Pre-effect', group: 'Effects', section: 'main', offset: 2, options: kindList('pre'), control: 'list', set: setPre, help: 'Before the reverb. A new one starts with plain settings' },
  { key: 'rev1', label: 'Reverb 1', group: 'Effects', section: 'main', offset: 1, options: [[0, 'off'], ...kindList('rev')], control: 'list', set: setRev1, help: 'One reverb with the whole unit, or the first of two smaller ones. A new one starts with plain settings' },
  { key: 'rev2', label: 'Reverb 2', group: 'Effects', section: 'main', offset: 0, options: DUALS, control: 'list', get: (d) => d[0] & 0x7f, set: setRev2, dynamic: (d) => (isDual(d) ? {} : { hidden: true }), help: 'The second of two: it gets the input and what Reverb 1 sends to it' },
  { key: 'post', label: 'Post-effect', group: 'Effects', section: 'main', offset: 3, options: kindList('post'), control: 'list', set: setPost, help: 'After the reverb. A new one starts with plain settings' },
  { key: 'protect', label: 'Protect', group: 'Program', section: 'main', ...bit(0, 0x80), offset: 0, options: ON, control: 'switch', help: 'On: the unit\'s own SAVE does not overwrite this memory. A program sent over MIDI does all the same' },
  { key: 'date', label: 'Saved', group: 'Program', section: 'main', offset: DATE, ...shown((d) => word(d, DATE), dateWord), help: 'The date the unit stored with the program' },
);
const IO = (group, strip) => (r) => add(group.toLowerCase(), r, ['main', group, cap(r[0].replace(strip, ''))]);
BLOCKS.input.forEach(IO('Input', 'input '));
BLOCKS.output.forEach(IO('Output', 'output '));
const levelCard = (r) => ['main', 'Levels', cap(r[0])];
BLOCKS.levels.forEach((r) => add('lev', r, levelCard(r), (d) => d[1] > 0 && !isDual(d)));
BLOCKS.levels2.forEach((r) => add('lev2', r, levelCard(r), isDual));
for (const [k] of KINDS.rev) BLOCKS[`rev${k}`].forEach((r) => add(`rev${k}`, r, place(r[0], 1), (d) => d[1] === k));
for (const [k] of KINDS.rev.filter(([n]) => n > 8)) BLOCKS[`rev${k}`].forEach((r) => add(`rev${k}x`, r, place(r[0], 2), (d) => isDual(d) && (d[0] & 0x7f) === k, SECOND));
/** The card of a pre- or post-effect's parameter. */
const FX_TITLE = Object.fromEntries(['pre', 'post'].flatMap((b) => KINDS[b].filter(([n]) => n).map(([n, t]) => [`${b}${n}`, `${cap(b)}: ${WORDS[t]}`])));
for (const b of ['pre', 'post']) for (const [k] of KINDS[b].filter(([n]) => n)) BLOCKS[`${b}${k}`].forEach((r) => add(`${b}${k}`, r, [b, FX_TITLE[`${b}${k}`], / on\/off$/.test(r[0]) ? 'On/off' : cap(r[0].replace(/^autopan /, '').replace(' : ', ' ').replace(/ +/g, ' ').replace('hysterisis', 'hysteresis'))], (d) => d[b === 'pre' ? 2 : 3] === k));
const LIST0 = menusOf([0, 1, 0, 0]).options;
range(1, 4).forEach((n) => {
  const group = `Control ${n}`, at = 6 + 2 * n;
  params.push(
    { key: `cc${n}`, label: 'MIDI control', group, section: 'control', offset: 3 + n, options: controlOptions(LISTS.control), control: 'list', help: 'The control change, note or pressure that moves the parameter' },
    { key: `to${n}`, label: 'Parameter', group, section: 'control', offset: at, size: 2, options: LIST0, control: 'list', dynamic: (d) => ({ options: menusOf(d).options }), help: 'What it moves while the program plays; sync: both channels' },
  );
});
/** EQ curves for the blocks with bass, treble and a parametric band. */
for (const id of ['pre1', 'post1', 'pre4', 'post4', 'pre5', 'post5']) {
  const row = (re) => BLOCKS[id].find((r) => re.test(r[0])), k = (re) => { const r = row(re); return r && keyOf(id, r[1], r[4]); };
  const bands = [['lowshelf', 'bass'], ['peak', 'PEQ'], ['peak', 'PEQ 1'], ['peak', 'PEQ 2'], ['highshelf', 'treble']].filter(([, n]) => row(new RegExp(`^${n} freq$`)));
  groupInfo[FX_TITLE[id]] = { eq: { range: 12, bands: bands.map(([type, n]) => ({ type, label: n, freq: k(new RegExp(`^${n} freq$`)), gain: k(new RegExp(`^${n} level$`)), ...(type === 'peak' ? { q: k(new RegExp(`^${n} +q$`)) } : {}), hz: (_v, _k, text) => hzText(text) })) } };
}
const early = (n, count) => range(0, Math.ceil(count / 8) - 1).map((i) => ({ key: `early${n}_${8 * i}`, label: `${n === 2 ? 'Reverb 2: early' : 'Early'} ref. ${8 * i + 1}-${Math.min(count, 8 * i + 8)}` }));
const program = {
  ...K.programPart, key: 'program', page: 'Program', icon: '◆', label: 'Program', size: SIZE, cols: 6,
  init: () => start([1]),
  params,
  sections: [{ key: 'main', label: 'Program' }, { key: 'pre', label: 'Pre-effect' }, { key: 'rev1', label: 'Reverb 1' }, ...early(1, 48), { key: 'rev2', label: 'Reverb 2' }, ...early(2, 23), { key: 'post', label: 'Post-effect' }, { key: 'control', label: 'MIDI controls' }],
  groupInfo,
  nameField: K.nameLines(DATA, LINE),
  toCommon,
  fromCommon,
};

// ------------------------------------------------------------------ translation
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const byName = (id) => (name, i = 0) => { const r = BLOCKS[id]?.find((x) => x[0] === name); return r ? r[4 + i] ?? r[4] : null; };
const levelAt = (d, at) => (at === null ? 0 : (word(d, at) & 0x7fff) / 1024);
const speedHz = (v) => (v < 100 ? v / 100 : (v - 90) / 10);
const hzOf = (v) => hzText(LISTS.freq[v] ?? '0'), qOf = (v) => Number(LISTS.q[v] ?? 1);
const secondsOf = (k, v) => parseFloat((k === 2 ? LISTS.time2 : LISTS.time1)[v - 3]);
const EQS = { pre: [1, 4, 5], post: [1, 4, 5] }, MODS = { 2: 'Phaser', 3: 'Flanger' };
/** Channel 1's bands of the EQ blocks of a program. */
export const eqBandsOf = (d) => ['pre', 'post'].flatMap((b) => {
  const k = d[b === 'pre' ? 2 : 3], id = `${b}${k}`, at = byName(id);
  if (!EQS[b].includes(k) || !d[BLOCKS[id][0][4]]) return [];
  return [['bass', 'lowshelf'], ['PEQ', 'peak'], ['PEQ 1', 'peak'], ['PEQ 2', 'peak'], ['treble', 'highshelf']].filter(([n]) => at(`${n} freq`) !== null).map(([name, kind]) => ({ name, kind, hz: hzOf(d[at(`${name} freq`)]), gain: (d[at(`${name} level`)] - 120) / 10, ...(kind === 'peak' ? { q: qOf(d[at(`${name} q`) ?? at(`${name}  q`)]) } : {}) }));
});
const tailOf = (d, k, shift) => {
  const at = byName(`rev${k}`), w = (n) => { const a = at(n); return a === null ? NaN : word(d, a + shift); }, time = at('reverb time');
  const seconds = time !== null ? secondsOf(k, w('reverb time')) : (at('gate time') !== null ? w('gate time') / 40000 : NaN), pre = w('predelay 1 time') || w('predelay time');
  return { type: `${WORDS[nameOfKind('rev', k)]} reverb`, ...(Number.isFinite(seconds) ? { seconds, time: clamp01(seconds / 10) } : {}), ...(Number.isFinite(pre) ? { preDelayMs: pre / 40, preDelay: clamp01(pre / 40 / 800) } : {}) };
};
const echoOf = (d, k, shift, level) => { const at = byName(`rev${k}`), first = at(k === 12 ? 'tap 1 time' : 'delay feedback time') + shift, ms = word(d, first) / 40, fb = levelAt(d, at(k === 12 ? 'feedback level' : 'delay feedback level') + shift); return { type: `${WORDS[nameOfKind('rev', k)]}`, ms, time: clamp01(ms / 1366), feedback: clamp01(fb), level }; };
function toCommon(d) {
  const k = kindsOf(d), effects = {}, l2 = byName('levels2');
  const put = (kind, shift, level) => { if (kind === 12 || kind === 13) effects.delay ??= echoOf(d, kind, shift, level); else effects.reverb = { ...tailOf(d, kind, shift), level }; };
  if (k.rev1 > 8) { put(k.rev1, 0, clamp01(levelAt(d, l2('REV1 output level')))); put(k.rev2, SECOND, clamp01(levelAt(d, l2('reverb level')))); } else if (k.rev1) put(k.rev1, 0, clamp01(levelAt(d, byName('levels')('reverb level'))));
  for (const [b, n] of [['pre', k.pre], ['post', k.post]]) {
    const at = byName(`${b}${n}`), type = MODS[n] ?? (b === 'post' && n === 7 ? 'Autopan' : null);
    if (!type || effects.modulation || !d[BLOCKS[`${b}${n}`][0][4]]) continue;
    const hz = speedHz(word(d, at('LFO freq'))), depth = n === 7 ? word(d, at('autopan limit max')) - word(d, at('autopan limit min')) : word(d, at('depth'));
    effects.modulation = { type, level: 1, hz, rate: clamp01(hz / 20), depth: clamp01(depth / 1024) };
  }
  const bands = eqBandsOf(d);
  if (bands.some((b) => b.gain)) effects.eq = { type: 'EQ', bands };
  const data = Array.from(d.slice(0, SIZE));
  return { model: 1, kind: 'effect', name: nameOf(d), effects, extra: { family: FAMILY, model: 'DPS-R7', type: kindText(d), data, match: hashBytes(data) } };
}
/** Values inside the ranges of the unit's pages; an unknown combination becomes a new program. */
export function fit(d) {
  const o = new Uint8Array(SIZE), from = d.subarray(0, SIZE);
  if (!known(from)) return start([1]);
  for (const [at, n] of [...parts(from), [DATA, NAME]]) o.set(from.subarray(at, at + n), at);
  if (!isDual(o)) o[0] &= 0x80;
  tidyControls(o);
  for (const p of params) keepInRange(o, p);
  for (let i = DATA; i < SIZE; i++) if (o[i] < 0x10) o[i] = 0x20;
  return o;
}
const REVERB_KINDS = [[/early|e\.?r\b|ambien/i, 5], [/gate|reverse|inverse|nonlin/i, 4], [/plate|spring/i, 3], [/room|chamber|small|stage/i, 2], [/./, 1]];
function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) {
    r.mapped.push('Program (exact)');
    return { data: fit(Uint8Array.from(x.data, (y) => y & 0xff)), report: tidyReport(r) };
  }
  const fx = c?.effects || {}, has = (k) => fx[k] && (fx[k].level ?? 1) > 0, rv = has('reverb') ? fx.reverb : null, e = has('delay') ? fx.delay : null, done = [];
  const d = base?.length === SIZE ? Uint8Array.from(base) : start([1]), both = (at, v) => { for (const a of at) if (a !== null) setWord(d, a, v); };
  if (c?.name) setName(d, String(c.name));
  if (rv || e) {
    const kind = REVERB_KINDS.find(([re]) => re.test(rv?.type || 'hall'))[1];
    setPre(d, 0); setPost(d, 0); setRev1(d, 0);
    if (e) { setRev1(d, 12); setRev2(d, kind === 4 ? 10 : kind === 5 ? 11 : 9); } else setRev1(d, kind);
    const k2 = kindsOf(d), rk = e ? k2.rev2 : k2.rev1, shift = e ? SECOND : 0, at = byName(`rev${rk}`), lev = byName(e ? 'levels2' : 'levels');
    if (e) {
      const tap = byName('rev12'), ms = e.ms ?? (Number.isFinite(e.time) && e.time <= 1 ? e.time * 1366 : NaN), v = Math.max(1, Math.min(65516, Math.round(ms * 40)));
      done.push('delay'); r.mapped.push('Delay as DL1 (Reverb 1)');
      for (const n of ['tap 2 level', 'dry output level']) both([tap(n), tap(n, 1)], 0);
      if (Number.isFinite(ms)) { both([tap('tap 1 time'), tap('tap 1 time', 1), tap('feedback time')], v); r.approximated.push(ms * 40 > 65516 ? `Delay time (${Math.round(ms)} ms, cut to 1638 ms)` : 'Delay time'); }
      both([tap('tap 1 level'), tap('tap 1 level', 1)], 1024); both([tap('feedback level')], Math.round(1000 * clamp01(e.feedback ?? 0)));
      if (e.feedback) r.approximated.push('Delay feedback');
      both([lev('REV1 output level'), lev('REV1 output level', 1)], Math.round(1024 * clamp01(e.level ?? 1)));
      both([lev('send level'), lev('send level', 1)], 0); both([lev('direct level'), lev('direct level', 1)], 1024);
    }
    both([lev('reverb level'), lev('reverb level', 1)], rv ? Math.round(1024 * clamp01(rv.level ?? 1)) : 0);
    if (rv) {
      done.push('reverb'); r.mapped.push(`Reverb as ${nameOfKind('rev', rk)} ${WORDS[nameOfKind('rev', rk)]}`);
      const s = Number.isFinite(rv.seconds) ? rv.seconds : Number.isFinite(rv.time) ? clamp01(rv.time) * 10 : NaN, pre = Number.isFinite(rv.preDelayMs) ? rv.preDelayMs : Number.isFinite(rv.preDelay) ? clamp01(rv.preDelay) * 800 : NaN;
      if (Number.isFinite(s) && at('reverb time') !== null) { both([at('reverb time') + shift], nearestOf(3, 189, (v) => secondsOf(rk, v), s)); r.approximated.push('Reverb time'); } else if (Number.isFinite(s) && at('gate time') !== null) { both([at('gate time') + shift, at('gate time', 1) + shift], Math.max(1, Math.min(16383, Math.round(s * 40000)))); r.approximated.push('Reverb time as gate time'); }
      const row = BLOCKS[`rev${rk}`].find((y) => /^predelay( 1)? time$/.test(y[0]));
      if (Number.isFinite(pre) && row) { both([row[4], row[5] ?? row[4]].map((a) => a + shift), Math.max(row[2], Math.min(row[3], Math.round(pre * 40)))); r.approximated.push('Pre-delay'); }
    }
  } else r.dropped.push('No reverb or delay in the source: the program keeps its own');
  const mod = has('modulation') ? fx.modulation : null, mk = mod && (/pan/i.test(mod.type ?? '') ? 7 : /phas/i.test(mod.type ?? '') ? 2 : /flang|chorus/i.test(mod.type ?? '') ? 3 : 0);
  if (mk) {
    setPost(d, mk); const at = byName(`post${mk}`), hz = mod.hz ?? (Number.isFinite(mod.rate) ? mod.rate * 20 : 1), dep = clamp01(mod.depth ?? 0.5);
    d[BLOCKS[`post${mk}`][0][4]] = 1; both([at('LFO freq')], nearestOf(10, 290, speedHz, hz));
    if (mk === 7) { both([at('autopan limit min')], Math.round(512 * (1 - dep))); both([at('autopan limit max')], Math.round(512 * (1 + dep))); } else both([at('depth')], Math.round(1024 * dep));
    done.push('modulation'); r.approximated.push(`Modulation as ${WORDS[nameOfKind('post', mk)]} (post-effect)`);
  }
  const bands = (Array.isArray(fx.eq?.bands) ? fx.eq.bands : []).filter((b) => Number.isFinite(b?.hz) && b.hz > 0 && Number.isFinite(b.gain) && b.gain);
  if (bands.length) {
    setPre(d, 1); done.push('eq'); const at = byName('pre1'), free = [...bands].sort((a, b) => a.hz - b.hz), take = (ok) => { const i = free.findIndex(ok); return i < 0 ? null : free.splice(i, 1)[0]; };
    d[at('stereo EQ on/off')] = 1; for (const n of ['bass', 'PEQ', 'treble']) for (const i of [0, 1]) d[at(`${n} level`, i)] = 120;
    const put = (b, n) => { if (!b) return; const [, , lo, hi] = BLOCKS.pre1.find((y) => y[0] === `${n} freq`), f = nearestOf(lo, hi, (v) => Math.log(hzOf(v)), Math.log(b.hz)); for (const i of [0, 1]) { d[at(`${n} freq`, i)] = f; d[at(`${n} level`, i)] = Math.max(0, Math.min(240, Math.round(b.gain * 10 + 120))); } };
    put(take((b) => /low/.test(b.kind ?? '')), 'bass'); put(take((b) => /high/.test(b.kind ?? '')), 'treble');
    const p = take(() => true); put(p, 'PEQ');
    if (p) for (const i of [0, 1]) d[at('PEQ q', i)] = nearestOf(0, 7, (v) => Math.log(qOf(v)), Math.log(Math.max(0.05, p.q ?? 0.7)));
    r.approximated.push('EQ (pre-effect: bass, one parametric band, treble)');
    if (free.length) r.dropped.push(`${free.length} more EQ band${free.length > 1 ? 's' : ''}`);
  }
  for (const k of Object.keys(fx)) if (!done.includes(k) && fx[k]) r.dropped.push(`Effect ${k}`);
  return { data: fit(d), report: tidyReport(r) };
}

export default withFirmware({
  ...K.def,
  coverage: `Edits the DPS-R7's programs (one reverb of five kinds or two of five smaller ones, six pre-effects, seven post-effects, with every parameter, name and value text its EDIT pages show, input, output, the four MIDI controls, the name), reads and writes the 256 user memories, plays any memory a program change holds, and edits the program changes, the MIDI channel and the system settings. The unit takes no single parameter changes: Send writes a memory and plays it. Validated in an emulator of its OS (V${FIRMWARE.version}), not on hardware.`,
  identity: { family: [0x01, 0x00], model: [0x02, 0x00] },
  objects: [program, midi, system],
  midiNotes: [
    'SysEx F0 4C 0n 12 command ... F7, n the unit\'s MIDI channel (omni does not count). Data as bytes in groups of 7, written as 8 characters of 7 bits, most significant first.',
    'Requests: 10 everything, 11 all user memories, 12 system, 13 MIDI, 14-16 nn a program: its number (0-255 user, 256-355 presets) has its upper bits in the command. An empty memory answers with rubbish. With more than half of its memory used the OS writes two bytes into the stored programs each time it is asked for one, so this editor then takes all memories at once.',
    'Dumps: 19 all user memories (end, index, programs), 45 seconds; 1A system (48 bytes), 1B MIDI (258 bytes), 1C-1D nn a program for a user memory. They are taken with bulk dump receive on, off after each power-up; a protected memory is overwritten all the same.',
    'A program: the kinds, four controls, input and pre-effect, output and post-effect, the reverbs that are there, the date, 46 characters of name, a sum of the bytes before the name. Times are samples at 40 kHz.',
    'A memory dump is stored and not played, even if that memory is playing: a program change plays it. Program changes go through a table of 128 (user, preset or BYPASS).',
    'Each program has four MIDI controls (control changes 0-121, note velocity, channel pressure, note number) that move a parameter while it plays; a note can trigger the autopan.',
    'Other commands reach the unit\'s memory directly. This editor never sends them, nor the request for a preset.',
  ],
}, firmware, ['program']);

export const _test = { ...K, unit, fresh, program, midi, system, params, toCommon, fromCommon, recordLength, setName, compress, stored, menusOf, setPre, setPost, setRev1, setRev2 };
