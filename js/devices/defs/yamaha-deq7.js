// Yamaha DEQ7 (1987 digital equalizer, firmware v1.6 '8907'): the editor from its EPROM (see docs/devices/yamaha-deq7.md).
// Every value's text is what the unit's display shows for it, and every page name is its own (yamaha-deq7-fw.js,
// written by tools/yamaha/deq7/deq7_fw.mjs from the firmware run in an emulator); the messages are those its MIDI parser
// takes (yamaha-deq7-common.js):
//   parameter change F0 43 1n   a delay / output level or an EQ parameter of the memory the unit plays (its edit
//                               buffer); the unit sends the same for each panel edit
//   memory dump / request       a memory 1-90 (ROM 1-30, user 31-90): a dump into 31-90 is written there and played
//   bank dump / request, select bank   the program change tables A-D, and which one program changes use
//   program change              plays the memory the current bank's table gives
// A memory holds its title, type (30 kinds of EQ, each with its own parameters), EQ BYPASS, the two delays and output
// levels and up to 42 EQ parameters. TYPE, EQ BYPASS and the title travel only in a memory dump (Send / Store). The
// unit takes none of this with PROTECT on or a UTILITY page shown.

import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { programChoices } from '../generic/program-list.js';
import { eqResponse } from '../../core/ui/eqgraph.js';
import { FIRMWARE, TYPES, RECORDS, LISTS, DELAY_UNITS, PRESET_TITLES, BANKS, CHARS, TIMES } from './yamaha-deq7-fw.js';
import { needsUnit } from './unit-presets.js';
import { neutral } from './yamaha-fx-start.js';
import * as M from './yamaha-deq7-common.js';

export { FIRMWARE, TYPES, RECORDS, LISTS, DELAY_UNITS, BANKS, CHARS, TIMES };
const { O, SIZE, ROM, MEMORIES } = M;
const FAMILY = 'yamaha-deq7';
const USER = MEMORIES - ROM; // 60
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const BANK_NAMES = ['A', 'B', 'C', 'D'];

/** What the editor knows of the unit: the memory it plays (and that memory's type), its program change bank, the
 *  user memory Get reads and Send writes. */
const unit = { playing: null, bank: null, target: 31 };

// ------------------------------------------------------------------ texts
/** The LCD's character for code c (the HD44780 A00 set the title table uses). */
export function lcdChar(c) {
  if (c === 0x5c) return '¥';
  if (c === 0x7e) return '→';
  if (c === 0x7f) return '←';
  if (c >= 0xa1 && c <= 0xdf) return String.fromCharCode(0xff61 + c - 0xa1);
  if (c === 0xe1) return 'ä';
  if (c === 0xef) return 'ö';
  if (c === 0xf5) return 'ü';
  return c >= 0x20 && c < 0x7e ? String.fromCharCode(c) : ' ';
}
// the title's characters: TITLE EDIT's (CHARS, in its order), then the other ASCII codes the display shows, which a
// memory dump carries as well (the ROM titles use ( and ))
const CODES = [...CHARS, ...range(0x20, 0x7d).filter((c) => !CHARS.includes(c))];
const CHAR_OF = new Map(CODES.map((c) => [c, lcdChar(c)]));
const CODE_OF = new Map(CODES.map((c) => [lcdChar(c), c]));
const TITLE_CHARS = CODES.map(lcdChar).join('');
export const titleOf = (d) => Array.from(d.subarray(0, 16), (c) => CHAR_OF.get(c) ?? lcdChar(c)).join('').replace(/\s+$/, '');
export function setTitle(d, text) {
  const t = [...String(text ?? '')].filter((ch) => CODE_OF.has(ch));
  for (let i = 0; i < 16; i++) d[i] = i < t.length ? CODE_OF.get(t[i]) : 0x20;
  return d;
}
/** A value as the display shows it (spaces closed up), with the page's unit after it. */
export function valueText(r, v) {
  const R = RECORDS[r];
  const L = LISTS[R.list];
  const t = (L.texts[v - L.lo] || String(v)).replace(/\s+/g, ' ').trim();
  if (R.list === 'delay') return t.replace(/(\d)ms$/, '$1 ms');
  if (!R.unit || R.unit === '(Q)') return t;
  return `${t} ${R.unit}`;
}
const typeOf = (d) => d[O.type] & 0x1f;
const TYPE_BY = new Map(TYPES.map((t) => [t.type, t]));
export const typeName = (t) => TYPE_BY.get(t)?.name ?? `type ${t}`;
/** The titles of the ROM memories, all the editor holds of them: their settings are read from the unit. */
export const PRESET_NAMES = PRESET_TITLES.split('|');
/** Neutral settings of type t (graphic bands flat, filters open) under its ROM memory's title. */
export function start(t, seed = 0) {
  const T = TYPE_BY.get(t), d = new Uint8Array(SIZE);
  setTitle(d, PRESET_NAMES[T.preset - 1]);
  d[O.lOut] = d[O.rOut] = 100;
  d[O.type] = t;
  T.records.forEach((r, p) => { const R = RECORDS[r]; d[O.eq + p] = neutral(T.labels[p].replace(/^[LR] /, ''), R.lo, R.hi, (v) => valueText(r, v), seed && seed + p) & 0xff; });
  return d;
}
/** What the demo unit's ROM memories hold: made up, or what a check puts here (the EPROM's, by memory). */
export const demoRom = { of: null };
export const demoPreset = (i) => (demoRom.of ? Uint8Array.from(demoRom.of[i]) : start(TYPES[i].type, i + 1));
/** Memory m's place in the slots: ROM 1-30 bank 0, user 31-90 bank 1. */
const slotOf = (m) => (m <= ROM ? [0, m - 1] : [1, m - ROM - 1]);
const memOf = (bank, i) => (bank ? ROM + 1 + i : i + 1);

// ------------------------------------------------------------------ the memory (the 'effect' object)
const DYNAMIC = new Set([9, 10, 20, 21, 30, 31]);
/** The card an EQ parameter is drawn in: its side (L / R pages), and filters apart from the bands. */
function cardOf(T, label) {
  const side = /^L /.test(label) ? 'Left' : /^R /.test(label) ? 'Right' : '';
  const base = side ? label.slice(2) : label;
  if (DYNAMIC.has(T.type)) return { group: `${T.name}`, label: base };
  const filter = /^(HPF|LPF|NOTCH)/.test(base);
  const part = filter ? (side ? `${side} filters` : 'Filters') : side || 'EQ';
  return { group: `${part}: ${T.name}`, label: base };
}
const hzOf = (text) => {
  const m = /([\d.]+)\s*(K?)Hz/i.exec(text || '');
  return m ? parseFloat(m[1]) * (m[2] ? 1000 : 1) : NaN;
};
// the Q of a graphic EQ's bands from the type's name (1/1, 2/3, 1/2 or 1/3 octave apart): Q = sqrt(2^n) / (2^n - 1)
const octQ = (name) => { const m = /(\d)\/(\d)oct/.exec(name); if (!m) return 1.41; const n = Number(m[1]) / Number(m[2]); return Math.sqrt(2 ** n) / (2 ** n - 1); };

const FT_HELP = { 0: 'Ft. CNT: the foot controller jack', 1: 'MIDI Ft: control change 4', 2: 'NOTE #: the note numbers received' };
function eqParam(T, p) {
  const r = T.records[p];
  const R = RECORDS[r];
  const { group, label } = cardOf(T, T.labels[p]);
  const signed = R.lo < 0;
  let help = `${T.labels[p]}: ${valueText(r, R.lo)} to ${valueText(r, R.hi)}`;
  if (R.list === 'control') help = `What moves the dynamic EQ: ${Object.values(FT_HELP).join('; ')}`;
  if (R.list === 'ftCtrl') help = 'Ft.CTRL: the parameter the foot controller jack sets (OFF, F DEPTH or LFO FRQ)';
  if (R.list === 'freq' && LISTS.freq.texts[R.lo - LISTS.freq.lo] === 'THRU') help += ' (THRU: off)';
  if (R.list === 'freq' && LISTS.freq.texts[R.hi - LISTS.freq.lo] === 'THRU') help += ' (THRU: off)';
  const pedal = T.pedal;
  return {
    key: `t${T.type}p${p}`, label, group, offset: O.eq + p, signed, g: 1, p, type: T.type,
    options: range(R.lo, R.hi).map((v) => [v, valueText(r, v)]),
    help,
    dynamic: (d) => {
      if (typeOf(d) !== T.type) return { hidden: true };
      if (pedal && Object.values(pedal.targets).includes(p)) {
        const by = Number(Object.keys(pedal.targets).find((k) => pedal.targets[k] === p));
        if (d[O.eq + pedal.param] === by) return { help: `${help}. Ft.CTRL hands it to the foot controller jack: moving the pedal sets it` };
      }
      return {};
    },
  };
}
/** The graph bands of a card's own parameters: graphic bands (peaks at the page's frequency, the Q of the type's
 *  spacing), parametric bands, shelves. */
function cardBands(T, ps) {
  const bands = [];
  const byLabel = (l) => ps.find((p) => p.label === l);
  for (const p of ps) {
    if (RECORDS[T.records[p.p]].list === 'db' && /Hz$/.test(p.label)) bands.push({ type: 'peak', freq: hzOf(p.label), gain: p.key, q: octQ(T.name), label: p.label });
  }
  for (const n of [1, 2, 3, 4]) {
    const f = byLabel(`BAND${n} FREQ`); const g = byLabel(`BAND${n} GAIN`); const q = byLabel(`BAND${n} Q`);
    if (f && g && q) bands.push({ type: 'peak', freq: f.key, gain: g.key, q: q.key, label: `BAND${n}`, hz: (_v, _k, t) => hzOf(t), qv: (_v, _k, t) => parseFloat(t) });
  }
  for (const [name, type] of [['BASS', 'lowshelf'], ['TREBLE', 'highshelf']]) {
    const f = byLabel(`${name} FREQ`); const g = byLabel(`${name} GAIN`);
    if (f && g) bands.push({ type, freq: f.key, gain: g.key, label: name, hz: (_v, _k, t) => hzOf(t) });
  }
  return bands;
}
const isCut = (p) => /^(HPF|LPF)( FREQ)?$/.test(p.label) && RECORDS[TYPE_BY.get(p.type).records[p.p]].list === 'freq';
const cutBand = (p) => {
  const low = p.label.startsWith('HPF');
  return { type: low ? 'lowcut' : 'highcut', freq: p.key, label: p.label.replace(/ FREQ$/, ''), hz: (_v, _k, t) => (t === 'THRU' ? (low ? 1 : 1e6) : hzOf(t)) };
};
const sideOfGroup = (g) => (/^Left/.test(g) ? 'Left' : /^Right/.test(g) ? 'Right' : '');
const isFilterCard = (g) => /^(Left filters|Right filters|Filters):/.test(g);

const memParams = [
  {
    key: 'type', label: 'EQ type', group: 'Memory', offset: O.type, bits: 5, options: TYPES.map((t) => [t.type, t.name]),
    help: 'The kind of EQ (the 30 types of the ROM memories). A new type starts with neutral values; it reaches the DEQ7 with Send',
    after: (d, v) => { d.set(start(v).subarray(O.eq, O.type), O.eq); },
  },
  { key: 'bypass', label: 'EQ BYPASS', group: 'Memory', offset: O.type, shift: 7, bits: 1, options: [[0, 'Off'], [1, 'On']], control: 'switch', help: 'The BYPASS key: kept with the memory; it reaches the DEQ7 with Send' },
  ...[['lDelay', 3, 0], ['rDelay', 4, 1], ['lOut', 1, 2], ['rOut', 2, 3]].map(([key, r, p]) => ({
    key, label: RECORDS[r].name, group: 'Delay and level', offset: O[key], g: 0, p, options: range(RECORDS[r].lo, RECORDS[r].hi).map((v) => [v, valueText(r, v)]),
    ...(r >= 3 ? {
      help: `${RECORDS[r].name}: 0-255 steps (the DELAY DISPLAY unit SECOND)`,
      dynamic: (d) => { const v = d[O[key]]; return { help: `${RECORDS[r].name}: ${valueText(r, v)}; the unit shows it as ${DELAY_UNITS.meter[v].replace(/\s+/g, ' ')} (METER) or ${DELAY_UNITS.feet[v].replace(/\s+/g, ' ')} (FEET)` }; },
    } : { help: `${RECORDS[r].name}: 0-100` }),
  })),
];
const eqParams = TYPES.flatMap((T) => T.records.map((_, p) => eqParam(T, p)));
const params = [...memParams, ...eqParams];

const groupInfo = {
  Memory: { note: 'TYPE, EQ BYPASS and the title are sent with the whole memory (Send).' },
};
const layout = [{ group: 'Memory' }, { group: 'Delay and level' }];
for (const T of TYPES) {
  const mine = eqParams.filter((p) => p.type === T.type);
  const groups = [...new Set(mine.map((p) => p.group))];
  for (const gname of groups) {
    layout.push({ group: gname });
    // BAND REJECT: high and low pass side by side, not a chain a curve can show
    if (/BAND REJECT/.test(T.name)) continue;
    const ps = mine.filter((p) => p.group === gname);
    const side = sideOfGroup(gname);
    // an EQ card's curve has the high / low pass of its side (or of both); a filter card draws its own when the type
    // has no EQ card on that side (band pass, the notch types)
    const eqCard = groups.some((x) => !isFilterCard(x) && x !== T.name && (!side || sideOfGroup(x) === side));
    const cuts = isFilterCard(gname)
      ? (eqCard ? [] : ps.filter(isCut))
      : mine.filter((p) => isCut(p) && isFilterCard(p.group) && ['', side].includes(sideOfGroup(p.group)));
    const bands = [...cardBands(T, ps), ...cuts.map(cutBand)];
    if (bands.length) groupInfo[gname] = { eq: { bands, range: 18 } };
  }
  if (T.pedal) groupInfo[T.name] = { note: 'Ft.CTRL hands F DEPTH or LFO FREQ to the foot controller jack: moving the pedal sets it (and Store keeps what it set).' };
}

/** The memory's name: its title, or the type's name for an empty title. */
export const nameOf = (d) => titleOf(d) || typeName(typeOf(d));

// ------------------------------------------------------------------ the translator
const dbOf = (r, v) => parseFloat(LISTS[RECORDS[r].list].texts[v - LISTS[RECORDS[r].list].lo]) || 0;
/** The EQ of a memory as bands per side: [{name, kind, hz, gain, q}] (graphic bands, parametric bands, shelves, filters). */
export function bandsOf(d) {
  const T = TYPE_BY.get(typeOf(d));
  if (!T) return { left: [], right: [], common: [] };
  const out = { left: [], right: [], common: [] };
  const val = (p) => { const R = RECORDS[T.records[p]]; const x = d[O.eq + p]; return R.lo < 0 ? (x << 24) >> 24 : x; };
  const text = (p) => valueText(T.records[p], val(p));
  const at = (label) => T.labels.indexOf(label);
  for (const [p, label] of T.labels.entries()) {
    const side = /^L /.test(label) ? 'left' : /^R /.test(label) ? 'right' : 'common';
    const base = side === 'common' ? label : label.slice(2);
    const R = RECORDS[T.records[p]];
    const pre = side === 'common' ? '' : label.slice(0, 2);
    let band = null;
    if (R.list === 'db' && /Hz$/.test(base)) band = { name: label, kind: 'peak', hz: hzOf(base), gain: dbOf(T.records[p], val(p)), q: octQ(T.name) };
    else if (/^BAND\d FREQ$/.test(base)) {
      const n = base.slice(0, 5);
      band = { name: `${pre}${n}`, kind: 'peak', hz: hzOf(text(p)), gain: dbOf(T.records[at(`${pre}${n} GAIN`)], val(at(`${pre}${n} GAIN`))), q: parseFloat(text(at(`${pre}${n} Q`))) };
    } else if (/^(BASS|TREBLE) FREQ$/.test(base)) {
      const n = base.split(' ')[0];
      band = { name: `${pre}${n}`, kind: n === 'BASS' ? 'lowshelf' : 'highshelf', hz: hzOf(text(p)), gain: dbOf(T.records[at(`${pre}${n} GAIN`)], val(at(`${pre}${n} GAIN`))) };
    } else if (/^(BASS|TREBLE)$/.test(base)) band = { name: label, kind: base === 'BASS' ? 'lowshelf' : 'highshelf', gain: dbOf(T.records[p], val(p)) };
    else if (R.list === 'freq' && /^(HPF|LPF|NOTCH)/.test(base) && text(p) !== 'THRU') {
      band = { name: label.replace(/ FREQ$/, ''), kind: /^HPF/.test(base) ? 'lowcut' : /^LPF/.test(base) ? 'highcut' : 'notch', hz: hzOf(text(p)) };
    }
    if (band) out[side].push(band);
  }
  return out;
}
function toCommon(d) {
  const T = TYPE_BY.get(typeOf(d));
  const b = bandsOf(d);
  const left = [...b.left, ...b.common];
  const right = [...b.right, ...b.common];
  const stereo = b.left.length > 0 && b.right.length > 0;
  const eq = { type: `DEQ7 ${T?.name ?? 'EQ'}`, bands: b.left.length || !b.right.length ? left : right, level: d[O.lOut] / 100, bypass: (d[O.type] & M.BYPASS) !== 0 };
  if (stereo) eq.sections = [left, right];
  const delay = d[O.lDelay] || d[O.rDelay] ? { leftMs: parseFloat(LISTS.delay.texts[d[O.lDelay]]) || 0, rightMs: parseFloat(LISTS.delay.texts[d[O.rDelay]]) || 0 } : null;
  return {
    model: 1, kind: 'effect', name: nameOf(d), effects: { eq, ...(delay ? { delay } : {}) },
    extra: { family: FAMILY, model: 'DEQ7', type: T?.name, data: Array.from(d.slice(0, SIZE)), match: hashBytes(d.slice(0, SIZE)) },
  };
}
const nearest = (values, want, f = (x) => x) => values.reduce((a, x) => (Math.abs(f(x) - want) < Math.abs(f(a) - want) ? x : a));
/** Values inside each parameter's range for the memory's type (what the unit would keep). */
export function fit(d) {
  const out = Uint8Array.from(d);
  if (!TYPE_BY.has(typeOf(out))) out.set(start(1).subarray(O.eq, SIZE), O.eq);
  const T = TYPE_BY.get(typeOf(out));
  for (const [p, r] of T.records.entries()) {
    const R = RECORDS[r];
    const x = R.lo < 0 ? (out[O.eq + p] << 24) >> 24 : out[O.eq + p];
    if (x < R.lo || x > R.hi) out[O.eq + p] = Math.max(R.lo, Math.min(R.hi, x)) & 0xff;
  }
  if (out[O.lOut] > 100) out[O.lOut] = 100;
  if (out[O.rOut] > 100) out[O.rOut] = 100;
  for (let i = 0; i < 16; i++) if (!CHAR_OF.has(out[i])) out[i] = 0x20;
  return out;
}
function fromCommon(c, base) {
  const r = emptyReport();
  const x = c?.extra;
  if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) {
    r.mapped.push(`Memory (exact, ${x.type || 'DEQ7'})`);
    return { data: fit(Uint8Array.from(x.data, (y) => y & 0xff)), report: tidy(r) };
  }
  const eq = c?.effects?.eq;
  const src = (Array.isArray(eq?.bands) ? eq.bands : []).filter((b) => Number.isFinite(b?.hz) && b.hz > 0);
  const graphic = src.length > 6 || src.some((b) => !Number.isFinite(b.q) && b.kind === 'peak');
  const baseType = base?.length === SIZE ? typeOf(base) : 0;
  const peq = [5, 16];
  const geq = [1, 2, 3, 12, 13, 14];
  const t = !src.length ? baseType || 1 : graphic ? (geq.includes(baseType) ? baseType : 3) : (peq.includes(baseType) ? baseType : 5);
  const T = TYPE_BY.get(t) || TYPE_BY.get(1);
  const d = base?.length === SIZE && baseType === T.type ? Uint8Array.from(base) : start(T.type);
  if (c?.name) setTitle(d, String(c.name).slice(0, 16));
  if (!src.length) {
    r.dropped.push('No EQ bands in the source: the memory keeps its EQ');
  } else if (geq.includes(T.type)) {
    // each band: the source's response at the band's frequency, to the nearest step the display shows
    const spec = src.map((b) => ({ type: ['lowshelf', 'highshelf', 'lowcut', 'highcut', 'peak'].includes(b.kind) ? b.kind : 'peak', f: b.hz, g: Number(b.gain) || 0, q: b.q }));
    for (const [p, label] of T.labels.entries()) {
      const hz = hzOf(label.replace(/^[LR] /, ''));
      if (!Number.isFinite(hz)) continue;
      const want = Math.max(-18, Math.min(18, eqResponse(spec, [hz])[0]));
      d[O.eq + p] = nearest(range(-48, 48), want, (v) => dbOf(T.records[p], v)) & 0xff;
    }
    r.approximated.push(`EQ as ${T.name}: each band at the source's response there`);
  } else {
    const peaks = src.filter((b) => (b.kind ?? 'peak') === 'peak').slice(0, 4);
    for (const side of ['', 'L ', 'R ']) {
      peaks.forEach((b, i) => {
        const f = T.labels.indexOf(`${side}BAND${i + 1} FREQ`);
        const g = T.labels.indexOf(`${side}BAND${i + 1} GAIN`);
        const q = T.labels.indexOf(`${side}BAND${i + 1} Q`);
        if (f < 0) return;
        d[O.eq + f] = nearest(range(1, 117), Math.log(b.hz), (v) => Math.log(hzOf(valueText(T.records[f], v)) || 1));
        d[O.eq + g] = nearest(range(-48, 48), Number(b.gain) || 0, (v) => dbOf(T.records[g], v)) & 0xff;
        if (Number.isFinite(b.q)) d[O.eq + q] = nearest(range(0, 40), b.q, (v) => parseFloat(valueText(T.records[q], v)));
      });
    }
    r.approximated.push(`EQ as ${T.name}: the first ${peaks.length} peak bands (frequency, gain, Q to the nearest steps)`);
    if (src.length > peaks.length) r.dropped.push(`${src.length - peaks.length} more bands (the PEQ has 4)`);
  }
  for (const k of Object.keys(c?.effects || {})) if (k !== 'eq') r.dropped.push(`Effect ${k}`);
  return { data: fit(d), report: tidy(r) };
}

// ------------------------------------------------------------------ the bank tables (the 'system' object)
const SYS = 4 * 128 + 1; // tables A-D (program change 1-128 -> memory 0-90), then the bank program changes use (0-3)
export const initSystem = () => { const d = new Uint8Array(SYS); BANKS.forEach((h, b) => d.set(M.unhex(h), b * 128)); return d; };
const memLabel = (v) => (v ? String(v) : '--');
// the PGM lists: ROM memories 1-30 always carry their titles, user memories 31-90 the names read for them
const ROM_NAMES = new Map(PRESET_NAMES.map((n, i) => [`0:${i}`, n]));
const memNames = (ctx) => { const m = new Map(ROM_NAMES); ctx?.names?.effect?.forEach?.((n, k) => { if (!String(k).startsWith('0:')) m.set(k, n); }); return m; };
const MEM_LIST = { object: 'effect', values: range(0, MEMORIES), label: memLabel, slot: (v) => (v ? slotOf(v) : null) };
const memList = () => ({ options: programChoices(null, { ...MEM_LIST, names: ROM_NAMES }), dynamic: (d, ctx) => ({ options: programChoices(ctx, { ...MEM_LIST, names: memNames(ctx) }) }) });
const sysParams = [
  { key: 'bank', label: 'BANK', group: 'Program change', offset: 4 * 128, options: BANK_NAMES.map((n, b) => [b, n]), help: 'The bank whose table program changes use (MIDI CONTROL BANK). The unit cannot send it: this is the bank the editor chose last' },
  ...range(0, 3).flatMap((b) => range(0, 127).map((p) => ({
    key: `b${b}p${p}`, label: `PGM ${p + 1}`, section: BANK_NAMES[b], group: `Bank ${BANK_NAMES[b]}, PGM ${p - (p % 16) + 1}-${p - (p % 16) + 16}`, offset: b * 128 + p, bank: b,
    ...memList(),
    help: `Program change ${p + 1} (value ${p}) plays this memory while bank ${BANK_NAMES[b]} is selected (-- nothing)`,
  }))),
];
const tablesOf = (ctx) => {
  const s = ctx?.data?.system;
  return s?.length === SYS ? range(0, 3).map((b) => s.subarray(b * 128, b * 128 + 128)) : BANKS.map((h) => M.unhex(h));
};

// ------------------------------------------------------------------ playing a memory
/** The messages that make the unit play memory m: a program change its tables give (the current bank's first, else
 *  another bank's with the bank select before it); none when no table holds m. */
export function playMessages(m, ctx) {
  const tables = tablesOf(ctx);
  const cur = unit.bank ?? ctx?.data?.system?.[4 * 128] ?? 0;
  const order = [cur, ...[0, 1, 2, 3].filter((b) => b !== cur)];
  for (const b of order) {
    const p = Array.from(tables[b]).indexOf(m);
    if (p < 0) continue;
    const out = [];
    if (b !== unit.bank) out.push(M.selectBank(chOf(ctx), b + 1));
    out.push([0xc0 | chOf(ctx), p]);
    unit.bank = b;
    return out;
  }
  return [];
}
function playing(m, d) { unit.playing = { m, type: typeOf(d) }; }
async function readMemory(api, m) {
  const ch = chOf(api.ctx);
  const reply = await api.g.client.request(Uint8Array.from(M.requestMemory(ch, m)), {
    match: (_x, raw) => { const y = M.parse(raw); return y?.kind === 'memory' && y.m === m; }, timeout: 3000,
  });
  const y = M.parse(reply.raw ?? reply);
  if (!y.ok) throw new Error(`Memory ${m}: the checksum does not match`);
  return y.data;
}
async function readBank(api, b) {
  const reply = await api.g.client.request(Uint8Array.from(M.requestBank(chOf(api.ctx), b + 1)), {
    match: (_x, raw) => { const y = M.parse(raw); return y?.kind === 'bank' && y.b === b + 1; }, timeout: 3000,
  });
  const y = M.parse(reply.raw ?? reply);
  if (!y.ok) throw new Error(`Bank ${BANK_NAMES[b]}: the checksum does not match`);
  return y.table;
}
/** Read memory m and play it (so the edits that follow change it). */
async function editMemory(api, m, d) {
  const out = playMessages(m, api.ctx);
  if (out.length) { api.send(out); playing(m, d); }
  return d;
}

// ------------------------------------------------------------------ demo mode: the unit as its firmware acts
const clampRec = (r, v) => {
  const R = RECORDS[r];
  const x = R.lo < 0 ? (v << 24) >> 24 : v;
  if (x >= R.lo && x <= R.hi) return x & 0xff;
  if (R.wrap) return (x > R.hi ? R.lo : R.hi) & 0xff;
  return (x > R.hi ? R.hi : R.lo) & 0xff;
};
/** The edit buffer after a parameter change (the unit keeps values in the page's range). */
export function applyParam(d, g, p, v) {
  const out = Uint8Array.from(d);
  if (g === 0) { if (p > 3) return out; out[O.lDelay + p] = clampRec([3, 4, 1, 2][p], v); return out; }
  const T = TYPE_BY.get(typeOf(out));
  if (!T || p >= T.records.length) return out;
  out[O.eq + p] = clampRec(T.records[p], v);
  return out;
}
/** What CONVERT makes of a memory (the type, its ROM memory's title, the parameters copied after themselves), or null. */
export function convert(d) {
  const c = TYPE_BY.get(typeOf(d))?.convert;
  if (!c) return null;
  const out = Uint8Array.from(d);
  if (c.copy) out.copyWithin(O.eq + c.copy, O.eq, O.eq + c.copy);
  out[O.type] = (out[O.type] & M.BYPASS) | c.to;
  setTitle(out, PRESET_NAMES[TYPE_BY.get(c.to).preset - 1]);
  return out;
}
export function initMemories() {
  const mem = range(1, MEMORIES).map((m) => demoPreset((m - 1) % ROM));
  return mem;
}
export function simulate(o = {}) {
  const st = { channel: o.channel ?? null, memories: initMemories(), tables: BANKS.map((h) => M.unhex(h)), bank: 0, playing: 1, buffer: demoPreset(0) };
  const mine = (ch) => st.channel === null || ch === st.channel;
  const recall = (m) => { st.playing = m; st.buffer = Uint8Array.from(st.memories[m - 1]); };
  return {
    state: st,
    handle(b) {
      if ((b[0] & 0xf0) === 0xc0) {
        if (!mine(b[0] & 15)) return [];
        const m = st.tables[st.bank][b[1] & 0x7f];
        if (m) recall(m);
        return [];
      }
      const x = M.parse(b);
      if (!x || !mine(x.ch)) return [];
      const ch = st.channel ?? 0;
      if (x.kind === 'param') { st.buffer = applyParam(st.buffer, x.g, x.p, x.v); return []; }
      if (x.kind === 'request') {
        if (x.what === 'M' && x.n >= 1 && x.n <= MEMORIES) return [M.memoryDump(ch, x.n, st.memories[x.n - 1])];
        if (x.what === 'T' && x.n >= 1 && x.n <= 4) return [M.bankDump(ch, x.n, st.tables[x.n - 1])];
        if (x.what === 'U' && x.n >= 1 && x.n <= 4) st.bank = x.n - 1;
        return [];
      }
      if (x.kind === 'memory' && x.ok && x.m > ROM && x.m <= MEMORIES && TYPE_BY.has(typeOf(x.data))) { st.memories[x.m - 1] = Uint8Array.from(x.data); recall(x.m); }
      if (x.kind === 'bank' && x.ok && x.b >= 1 && x.b <= 4 && x.table.every((m) => m <= MEMORIES)) st.tables[x.b - 1] = Uint8Array.from(x.table);
      return [];
    },
  };
}

// ------------------------------------------------------------------ messages by name, files
const isOwn = (raw) => !!M.parse(raw);
function describe(raw) {
  if (!raw?.length) return null;
  const x = M.parse(raw);
  if (!x) return null;
  if (x.kind === 'param') {
    if (x.g === 0) return `DEQ7 ${RECORDS[[3, 4, 1, 2][x.p]]?.name ?? `parameter 0/${x.p}`} = ${x.v}`;
    return `DEQ7 EQ parameter ${x.p} = ${x.v >= 128 ? x.v - 256 : x.v}`;
  }
  if (x.kind === 'request') return x.what === 'M' ? `DEQ7 request memory ${x.n}` : x.what === 'T' ? `DEQ7 request bank ${BANK_NAMES[x.n - 1] ?? x.n}` : `DEQ7 select bank ${BANK_NAMES[x.n - 1] ?? x.n}`;
  if (x.kind === 'memory') return `DEQ7 memory ${x.m}: ${nameOf(x.data)} (${typeName(typeOf(x.data))})${x.ok ? '' : ', bad checksum'}`;
  return `DEQ7 bank ${BANK_NAMES[x.b - 1] ?? x.b} program change table${x.ok ? '' : ', bad checksum'}`;
}
function libraryItems(msgs) {
  const items = [];
  let sys = null;
  for (const raw of msgs) {
    const x = M.parse(raw);
    if (x?.kind === 'memory' && x.ok) items.push({ key: String(items.length), label: `Memory ${x.m}`, name: nameOf(x.data), object: 'effect', data: x.data, msgs: [raw] });
    else if (x?.kind === 'bank' && x.ok && x.b >= 1 && x.b <= 4) {
      sys = sys || initSystem();
      sys.set(x.table, (x.b - 1) * 128);
      items.push({ key: String(items.length), label: `Bank ${BANK_NAMES[x.b - 1]}`, name: '', object: 'system', data: Uint8Array.from(sys), msgs: [raw] });
    }
  }
  return items;
}
/** The pause after a message before the next one (def.gapAfter): its time on the wire and the time the unit takes it
 *  (TIMES, measured in the emulator at the unit's 1 MHz E clock), so its 256-byte receive ring never fills. */
function gapAfter(bytes, ctx) {
  const wire = bytes.length * 0.32;
  if ((bytes[0] & 0xf0) === 0xc0) return wire + TIMES.recall;
  const x = M.parse(bytes);
  if (!x) return 0;
  if (x.kind === 'param') {
    if (x.g === 0) return wire + TIMES.group0;
    const t = unit.playing?.type ?? (ctx?.data?.effect ? typeOf(ctx.data.effect) : 0);
    return wire + (TIMES.param[t]?.[x.p] ?? Math.max(...Object.values(TIMES.param).flat()));
  }
  if (x.kind === 'memory') return wire + TIMES.memory;
  if (x.kind === 'bank') return wire + 20;
  if (x.kind === 'request' && x.what === 'U') return wire + 10;
  return 0;
}

const liveOk = (d) => !unit.playing || unit.playing.type == null || unit.playing.type === typeOf(d);
const storeQuestion = (m, d) => `Write "${nameOf(d)}" into memory ${m} of the DEQ7? It stores it at once (replacing what memory ${m} holds) and plays it. PROTECT must be off and no UTILITY page shown.`;

const effect = {
  key: 'effect', page: 'Memory', icon: '◆', label: 'Memory', size: SIZE, cols: 4,
  init: () => start(1),
  params,
  layout,
  groupInfo,
  nameField: {
    length: 16, get: titleOf, set: setTitle, chars: TITLE_CHARS, label: 'Title',
    help: 'Letters, digits, ä ö ü, symbols and katakana (TITLE EDIT\'s characters, and the other ASCII symbols the display shows). Sent with the whole memory',
  },
  warning: (ctx) => {
    const d = ctx?.data?.effect;
    if (!d || !unit.playing || liveOk(d)) return null;
    return `The DEQ7 plays memory ${unit.playing.m} (${typeName(unit.playing.type)}): changes reach it after Send writes this memory (${typeName(typeOf(d))}) into memory ${unit.target}.`;
  },
  note: () => `Each change goes to the memory the DEQ7 plays${unit.playing ? ` (${unit.playing.m})` : ''}; Send writes this one into memory ${unit.target} and plays it. Get reads memory ${unit.target} and plays it. The unit takes nothing with PROTECT on or a UTILITY page shown.`,
  target: {
    label: 'Memory', title: 'The user memory Get reads and Send writes (31-90)',
    options: (ctx) => range(ROM + 1, MEMORIES).map((m) => { const n = ctx?.names?.effect?.get?.(`1:${m - ROM - 1}`); return [m, n ? `${m} ${String(n).trim()}` : String(m)]; }),
    value: () => unit.target,
    set: (v) => { unit.target = Number(v); },
  },
  fetch: async (api) => { const m = unit.target; return editMemory(api, m, await readMemory(api, m)); },
  receive: (raw, data) => {
    const x = M.parse(raw);
    if (x?.kind === 'memory' && x.ok) { playing(x.m, x.data); if (x.m > ROM) unit.target = x.m; return x.data; }
    if (x?.kind === 'param' && liveOk(data)) return applyParam(data, x.g, x.p, x.v);
    return null;
  },
  name: nameOf,
  category: () => 'none',
  patchKinds: ['effect'],
  sendParam: (p, v, d, ctx) => (p.g === undefined || !liveOk(d) ? [] : [M.param(chOf(ctx), p.g, p.p, v)]),
  sendAll: {
    label: 'Send', title: 'Write this memory into the memory chosen above (31-90); the DEQ7 stores it and plays it',
    question: (d) => storeQuestion(unit.target, d),
    build: (d, ctx) => { playing(unit.target, d); return [M.memoryDump(chOf(ctx), unit.target, d)]; },
  },
  actions: [
    {
      label: 'Convert', title: 'CONVERT (UTILITY): an L=R type into its L/R type (the left values copied to the right), or a 1/3 octave Lch type into Rch and back. Send writes it',
      disabled: (g) => (convert(g.objectData?.effect || start(1)) ? null : 'This type has no CONVERT'),
      run: (api) => { const c = convert(api.data); if (c) api.setData(c); },
    },
  ],
  slots: {
    label: 'Memories', banks: [[0, 'ROM 1-30'], [1, 'User 31-90']],
    count: (bank) => (bank ? USER : ROM),
    slotLabel: (bank, i) => String(memOf(bank, i)),
    names: (bank) => (bank ? null : PRESET_NAMES),
    note: (bank) => (bank ? 'Edit reads a memory and plays it; Store writes the editor\'s memory there (the DEQ7 then plays it); Play sends the program change a bank table gives for it.'
      : 'Edit reads the memory from the unit, which has to be connected, and plays it. There is one ROM memory for each type; Store into a user memory to keep changes.'),
    writable: (bank) => bank === 1,
    name: nameOf,
    fetch: async (api, bank, i) => {
      const m = memOf(bank, i);
      if (bank) unit.target = m;
      else needsUnit(api, 'DEQ7', 'its ROM memories');
      return editMemory(api, m, await readMemory(api, m));
    },
    fetchName: async (api, bank, i) => (bank ? nameOf(await readMemory(api, memOf(bank, i))) : PRESET_NAMES[i]),
    recall: (bank, i, ctx) => {
      const m = memOf(bank, i);
      const out = playMessages(m, ctx);
      if (out.length) unit.playing = { m, type: bank ? (unit.playing?.m === m ? unit.playing.type : null) : TYPES[i].type };
      return out;
    },
    store: (bank, i, ctx, d) => { const m = memOf(bank, i); unit.target = m; playing(m, d); return [M.memoryDump(chOf(ctx), m, d)]; },
    storeQuestion: (bank, i, _ctx, d) => storeQuestion(memOf(bank, i), d),
  },
  toSyx: (d, ctx) => M.memoryDump(chOf(ctx), unit.target, d),
  fromSyx: (msgs) => { for (const raw of msgs) { const x = M.parse(raw); if (x?.kind === 'memory' && x.ok) return x.data; } return null; },
  toCommon,
  fromCommon,
};

const system = {
  key: 'system', page: 'Program change', icon: '⚙', label: 'Program change tables', size: SYS, cols: 4,
  init: initSystem,
  params: sysParams,
  sections: BANK_NAMES.map((n) => ({ key: n, label: `Bank ${n}` })),
  namesFrom: ['effect'],
  note: 'Each bank (A-D) gives every program change 1-128 a memory. A change is sent at once (the bank\'s whole table); BANK picks the bank program changes use. The unit cannot report its bank: BANK shows the editor\'s last choice.',
  fetch: async (api) => {
    const d = Uint8Array.from(api.data);
    for (let b = 0; b < 4; b++) d.set(await readBank(api, b), b * 128);
    return d;
  },
  receive: (raw, data) => { const x = M.parse(raw); if (x?.kind !== 'bank' || !x.ok || x.b < 1 || x.b > 4) return null; const d = Uint8Array.from(data); d.set(x.table, (x.b - 1) * 128); return d; },
  sendParam: (p, v, d, ctx) => {
    if (p.key === 'bank') { unit.bank = v; return [M.selectBank(chOf(ctx), v + 1)]; }
    return [M.bankDump(chOf(ctx), p.bank + 1, d.subarray(p.bank * 128, p.bank * 128 + 128))];
  },
  sendAll: {
    label: 'Send', title: 'Send the four tables and the bank',
    build: (d, ctx) => { unit.bank = d[4 * 128]; return [...range(0, 3).map((b) => M.bankDump(chOf(ctx), b + 1, d.subarray(b * 128, b * 128 + 128))), M.selectBank(chOf(ctx), d[4 * 128] + 1)]; },
  },
  actions: [{ label: 'Factory tables', title: 'The tables the factory initialisation writes: program 1-90 to memory 1-90, 91-128 to memory 1-38, in every bank', run: (api) => { const d = initSystem(); d[4 * 128] = api.data[4 * 128]; api.setData(d); } }],
  toSyx: (d, ctx) => range(0, 3).flatMap((b) => M.bankDump(chOf(ctx), b + 1, d.subarray(b * 128, b * 128 + 128))),
  fromSyx: (msgs) => {
    let d = null;
    for (const raw of msgs) { const x = M.parse(raw); if (x?.kind === 'bank' && x.ok && x.b >= 1 && x.b <= 4) { d = d || initSystem(); d.set(x.table, (x.b - 1) * 128); } }
    return d;
  },
};

const memoryRequest = (m) => ({
  label: `Memory ${m}`, group: 'the 60 user memories', entry: 'User memories 31-90', bytes: (ctx) => M.requestMemory(chOf(ctx), m), expect: 1, timeout: 3000, seconds: 0.1,
  accept: (raw) => { const x = M.parse(raw); return x?.kind === 'memory' && x.m === m; },
});
const bankRequest = (b) => ({
  label: `Bank ${BANK_NAMES[b]}`, group: 'the program change tables', entry: 'Program change tables A-D', bytes: (ctx) => M.requestBank(chOf(ctx), b + 1), expect: 1, timeout: 3000, seconds: 0.1,
  accept: (raw) => { const x = M.parse(raw); return x?.kind === 'bank' && x.b === b + 1; },
});

export default {
  coverage: `Edits the DEQ7's memories (all 30 types: graphic and parametric EQs, tone controls, filters, notches, dynamic EQs and filters, with the page names and value texts its display shows; title, delays, output levels, EQ BYPASS), reads and writes its user memories 31-90, plays any memory, does CONVERT, and edits the four program change tables. Validated in an emulator of its OS (v${FIRMWARE.version}), not on hardware.`,
  unitSetup: [
    { name: 'PROTECT', value: 'OFF', where: 'Hold PARAM and press DATA -1', need: 'everything this editor reads and sends.', required: true },
    { name: 'UTILITY pages', value: 'closed', need: 'everything this editor reads and sends.', required: true },
  ],
  // no def.sysex: SysEx goes on the unit's MIDI channel (or any with OMNI), there is no device ID
  minGap: 20,
  gapAfter,
  requests: [
    { label: 'Memory (the one chosen on the Memory page)', bytes: (ctx) => M.requestMemory(chOf(ctx), unit.target), timeout: 3000 },
    ...range(0, 3).map((b) => ({ label: `Bank ${BANK_NAMES[b]} table`, bytes: (ctx) => M.requestBank(chOf(ctx), b + 1), timeout: 3000 })),
  ],
  fullDump: [...range(ROM + 1, MEMORIES).map(memoryRequest), ...range(0, 3).map(bankRequest)],
  isOwn,
  recognise: (raw) => { const x = M.parse(raw); return (x?.kind === 'memory' || x?.kind === 'bank') && x.ok; },
  describe,
  libraryItems,
  simulate,
  objects: [effect, system],
  midiNotes: [
    'SysEx is taken when (byte 2 XOR the MIDI CONTROL CHANNEL) leaves 00h, 10h or 20h, any channel with OMNI (the default). Nothing is taken with PROTECT on or a UTILITY page shown.',
    'Parameter change F0 43 1n g p vh vl F7: g 0 = L DELAY, R DELAY, L OUT LEVEL, R OUT LEVEL (p 0-3), g 1 = EQ parameter p (0-41) of the type; value vh x 16 + vl (two\'s complement for dB). The unit keeps it in the page\'s range and sends the same for each panel edit.',
    'Requests F0 43 2n 7E "LM  8356" M m F7 (memory 1-90), T b F7 (bank 1-4 = A-D); U b selects the bank program changes use.',
    'Memory dump F0 43 0n 7E 01 08 "LM  8356" M m, bytes 0-61 as high / low nibbles, the type (1-31, not 11) and EQ BYPASS (0 / 1), checksum, F7: taken for memories 31-90 (written, then played). The unit sends it when a memory is recalled on its panel.',
    'Bank dump F0 43 0n 7E 01 0A "LM  8356" T b, the memory (0-90, 0 none) of program change 1-128, checksum, F7. Checksum: -(sum of the counted bytes) & 7Fh.',
    'Program change n plays the memory that entry n + 1 of the current bank\'s table gives (the unit does not send it). Control change 4 is the foot controller for the dynamic types (MIDI Ft); note numbers drive them with NOTE #.',
  ],
};

export const _test = { unit, effect, system, params, sysParams, toCommon, fromCommon, describe, libraryItems, gapAfter, playMessages, isOwn, groupInfo, layout };
