// Korg N1, N1R, N5 and N5EX: every parameter of the programs, combinations, performances, drum kits, effects and global settings, with the names of
// the display as Korg's owner's manuals print them. The oscillators, timbres, drums and parts are the NS5R's records (korg-ns5r-params.js).
//
// What a parameter is in a message: no(d) [msb, lsb] of a change in an edit mode (08); play: number of a change in performance play mode (08);
// at: an address (12), wire(v) its value there; otherwise it travels with its record.

import { programChoices } from '../generic/program-list.js';
import { noteName } from '../../core/music.js';
import { SIZE, PERF } from './korg-n5-codec.js';
import { kept } from './korg-ai2-params.js';
import * as F from './korg-ai2-fx.js';
import * as NS from './korg-ns5r-params.js';
import { KITS } from './korg-ns5r-data.js';
import { BANKS, soundsOf, drumsOf } from './korg-n5-data.js';

export const { list, three, s8, NOTES12, USER_KITS, KIT_KEYS, drumAt, KIT_COLUMNS } = NS;
export { KITS, BANKS };
const signed = (v) => (v > 0 ? `+${v}` : String(v));
const named = (...names) => names.map((n, i) => [i, n]);
const OFF_ON = named('OFF', 'ON');
const u7 = (offset) => ({ offset, min: 0, max: 127 });
const range = (offset, max) => ({ offset, min: -max, max, signed: true, format: signed });
const wide = (offset) => ({ offset, min: -128, max: 127, signed: true, format: signed });
const bit = (offset, shift) => ({ offset, shift, bits: 1, options: OFF_ON });
export const panText = (v) => (v === 0 ? 'RND' : v > 127 ? 'OFF' : NS.panText(v));
/** Pan with OFF: the sound goes to the sends only. */
const panOff = { max: 128, format: panText };

// ------------------------------------------------------------------ banks
export const bankAt = (label) => BANKS.findIndex((b) => b.label === label);
export const PART = SIZE.part;
export const partAt = (n) => PART * n;
const SILENT = bankAt('****');
export const bankOf = (msb, lsb) => (msb === 63 ? SILENT : NS.bankOf(msb, lsb));
const wireBank = (i) => (i === SILENT ? [63, 0] : NS.wireBank(i));
export const isCombiBank = (i) => /^(Cmb|yDr1)/.test(BANKS[i].label);
/** Banks of 100 sounds, numbered from 0. */
export const small = (i) => /^(Prg|Cmb)/.test(BANKS[i].label);
export const soundCount = (i) => (small(i) ? 100 : 128);
export const soundNumber = (i, n) => three(small(i) ? n : n + 1);
/** The kits, by number: the place that a part plays each from. 21 and 22 are in the combination bank yDr1, 34 in a program of the unit's own bank: no place here. */
export const KIT_PLACES = NS.KIT_PLACES.map((p, k) => (k === 21 || k === 22 || k === 34 ? null : [31, 32, 33, 35, 36].includes(k) ? { 31: [82, 0, 69], 32: [82, 0, 9], 33: [81, 0, 69], 35: [83, 0, 69], 36: [83, 0, 9] }[k] : p));
/** Whether a part plays a drum kit there. A kit in a program of the unit's own bank is not known here. */
export const playsKit = (msb, lsb, n) => { const { label } = BANKS[bankOf(msb, lsb)]; return /^(rDrm|kDrm|yDr2)$/.test(label) || (/^Prg[ABC]$/.test(label) && KIT_PLACES.some((k) => k && k[0] === msb && k[2] === n)); };
const USER = { PrgU: 'program', CmbU: 'combi' };
const soundName = (i, n, ctx) => ctx?.names?.[USER[BANKS[i].label]]?.get?.(`${i}:${n}`)?.trim?.() ?? BANKS[i].names?.[n] ?? '';
/** The sounds of a bank as a list: number and name. */
export function soundList(i, ctx, now) {
  const all = programChoices(null, { count: soundCount(i), label: (n) => `${soundNumber(i, n)} ${soundName(i, n, ctx)}`.trim() });
  return BANKS[i].names?.includes('') ? all.filter(([n]) => BANKS[i].names[n] || n === now) : all;
}
const bankLabel = (i) => (USER[BANKS[i].label] ? `${BANKS[i].label} (own)` : BANKS[i].label);
export const PART_BANKS = BANKS.map((_b, i) => [i, bankLabel(i)]);
/** A timbre's banks in the order of the change message. */
export const TIMBRE_BANKS = ['PrgU', 'PrgA', 'PrgB', 'PrgC', 'GM-b', 'GM-a', ...NS.TIMBRE_BANKS.map((i) => BANKS[i].label).filter((l) => !/^(Prg|GM)/.test(l))].map(bankAt);
/** A part goes to another kind of sound: the part mode goes with it. */
export function putSound(d, a, [msb, lsb, n]) {
  const i = bankOf(msb, lsb);
  d[a] = msb; d[a + 1] = lsb; d[a + 2] = n < soundCount(i) ? n : 0;
  const kit = playsKit(msb, lsb, d[a + 2]);
  if (kit && !d[a + 7]) d[a + 7] = 1;
  if (!kit) d[a + 7] = 0;
}
const OWN = { banks: BANKS, partBanks: PART_BANKS, bankOf, wireBank, soundList, putSound, playsKit };

// ------------------------------------------------------------------ effects
/** The nine effect banks by their number in a program or combination; msb: in the change 12 00 00 07; names: what a name dump calls the bank. */
export const FX_BANKS = [['U', 88, 8], ['A', 89, 9], ['B', 90, 10], ['C', 91, 11], ['u', 80, 12], ['a', 81, 13], ['b', 82, 14], ['c', 83, 15], ['G', 0, null]].map(([label, msb, names]) => ({ label, msb, names }));
export const FX_BANK_NAMES = FX_BANKS.map((b, i) => [i, { U: 'U (own, of CmbU)', u: 'u (own, of PrgU)', G: 'G (GM)' }[b.label] ?? `${b.label} (of ${b.label < 'a' ? 'Cmb' : 'Prg'}${b.label.toUpperCase()})`]);
const fxNumber = (b, n) => three(b === 8 ? n + 1 : n);
const fxList = (b, ctx) => programChoices(null, { count: b === 8 ? 128 : 100, label: (n) => `${FX_BANKS[b].label}:${fxNumber(b, n)} ${ctx?.names?.effect?.get?.(`${b}:${n}`)?.trim?.() ?? ''}`.trim() });
/** The effect that a program or combination brings along. */
const fxChoice = (at, section) => [
  { key: 'ownfxbank', label: 'Fx(Bank)', group: 'Effect', section, offset: at, min: 0, max: 8, options: FX_BANK_NAMES, relayout: true, generator: false, help: 'The effect that the unit loads with this sound on the Upper part', no: () => [0, at], set: (d, v) => { if (d[at] !== v) { d[at] = v; if (v !== 8 && d[at + 1] > 99) d[at + 1] = 0; } }, get: (d) => d[at] },
  { key: 'ownfx', label: 'Fx(Name)', group: 'Effect', section, offset: at + 1, min: 0, max: 127, options: fxList(8), generator: false, dynamic: (d, ctx) => ({ options: fxList(Math.min(8, d[at]), ctx) }), no: () => [0, at + 1] },
];
const FILTER = 48;
export const EFFECT_TYPES = [...NS.EFFECT_TYPES, 'Reso.Filter'];
const TYPE_LIST = EFFECT_TYPES.map((t, i) => [i, `${String(i).padStart(2, '0')} ${t}`]);
const n99 = (label, at) => ({ label, at, min: 0, max: 99 });
const FILTER_ROWS = [n99('Trim', 9), { label: 'LFO', at: 16, min: 0, max: 127 }, { label: 'Trg', at: 15, min: 0, max: 2, options: named('Single', 'Multi1', 'Multi2') }, n99('Reso', 10), n99('Fc', 11), { label: 'EGint', at: 12, min: -99, max: 99, signed: true, format: signed }, { label: 'AttackTime', at: 13, min: 0, max: 127 }, { label: 'DecayTime', at: 14, min: 0, max: 127 }];
export const rowsOf = (type) => (type === FILTER ? FILTER_ROWS : F.ROWS[type] ?? []);
export const FX = 8; // the effect block after the eight letters of its name
export function setType(d, at, e, type) {
  if (type !== FILTER) { NS.setType(d, at, e, type); return; }
  const p = F.place(at, e); // starting values of this editor: Korg's documents print none
  d[p.type] = type; d[p.balance] = d[p.balance + 1] = 100;
  d.set([99, 50, 50, 50, 0, 60, 1, 0], p.rows + 9);
}
const outPan = (v) => (v === 0 ? 'OFF' : v === 1 ? 'R' : v === 101 ? 'L' : `${String(v - 1).padStart(2, '0')}:${String(101 - v).padStart(2, '0')}`);
const PLACEMENTS = ['SERIAL', 'PARA.1', 'PARA.2', 'PARA.3', 'SERI.S', 'PARA.S'];
/** The effect record at `at`; four: the unit has outputs 3 and 4, and two placements more for them. */
export function effectParams(at, section, four, base = {}) {
  const b = at + FX;
  const place = (d) => d[b + 8] >> 4;
  const own = { section, fx: true, ...base };
  const out = [];
  for (const e of [0, 1]) {
    const p = F.place(b, e);
    const card = { ...own, group: `Effect ${e + 1}` };
    const none = (d) => !d[p.type];
    const later = { ...card, dynamic: (d) => (none(d) ? { hidden: true } : {}) };
    out.push(
      { key: `fx${e + 1}type`, label: 'Type', ...card, offset: p.type, min: 0, max: FILTER, options: TYPE_LIST, relayout: true, whole: true, help: 'A new type starts from its own values. Sym.Ensmbl and a second modulation effect do not go together: the list leaves out what does not fit',
        dynamic: (d) => ({ options: TYPE_LIST.filter(([t]) => t === d[p.type] || F.fits(t, d[b + 1 - e])) }), get: (d) => d[p.type], set: (d, v) => { if (d[p.type] !== v) setType(d, b, e, v); } },
      { key: `fx${e + 1}on`, label: 'SW', ...card, offset: b + 8, shift: p.on, bits: 2, min: 0, max: 1, options: OFF_ON, no: () => [0, 10 + e], get: (d) => ((d[b + 8] >> p.on) & 3 ? 1 : 0), set: (d, v) => { d[b + 8] = (d[b + 8] & ~(3 << p.on)) | (v ? 3 << p.on : 0); } },
      ...[0, 1].map((half) => ({
        key: `fx${e + 1}balance${half ? 2 : ''}`, label: half ? 'DRY:FX 2' : 'DRY:FX', ...card, offset: p.balance + half, min: 0, max: 100, format: F.balanceText, no: () => [1 + e, 2 + half],
        get: (d) => d[p.balance + half], set: (d, v) => { d[p.balance + half] = v; if (!half && !F.halves(d[p.type])?.[1]) d[p.balance + 1] = v; }, // an effect with one balance keeps it in both bytes
        dynamic: (d) => { const h = F.halves(d[p.type]); return none(d) || (half && !h?.[1]) ? { hidden: true } : h ? { label: `${h[half]} DRY:FX` } : {}; },
      })),
      { key: `fx${e + 1}source`, label: 'MOD.SRC', ...later, offset: p.source, min: 0, max: 6, options: named('NONE', 'MOD.1', 'MOD.2', 'MOD.3', 'AFTR.T', 'VDA-EG (5)', 'VDA-EG (6)'), no: () => [1 + e, 0], help: 'MOD.1, 2 and 3 are the controllers 1, 16 and 17. Korg names six sources for seven numbers: one of the last two is VDA-EG' },
      { key: `fx${e + 1}intensity`, label: 'INT', ...later, ...range(p.intensity, 15), no: () => [1 + e, 1] },
      ...list(8, (i) => {
        const row = (d) => rowsOf(d[p.type])[i];
        return {
          key: `fx${e + 1}v${i + 1}`, label: `Value ${i + 1}`, ...card, offset: p.rows + 9 + i, min: -99, max: 500, value: true, no: (d) => { const r = row(d); return r ? [1 + e, r.at - 5] : null; }, message: (v, d) => (row(d)?.bit ? d[p.rows + row(d).at] : v),
          get: (d) => { const r = row(d); return r ? F.readRow(d, p.rows, r) : 0; }, set: (d, v) => { const r = row(d); if (r) F.writeRow(d, p.rows, r, Math.max(r.min, Math.min(r.max, v))); },
          dynamic: (d) => { const r = row(d); return r ? { label: r.label, min: r.min, max: r.max, format: r.format, options: r.options, signed: r.signed } : { hidden: true }; },
        };
      }),
    );
  }
  const card = { ...own, group: 'PAN/OUT' };
  out.push(
    { key: 'fxplacement', label: 'Placement', ...card, offset: b + 8, shift: 4, bits: 4, min: 0, max: four ? 5 : 3, options: named(...PLACEMENTS.slice(0, four ? 6 : 4)), relayout: true, whole: true, help: four ? 'SERI.S and PARA.S use the outputs 3 and 4' : 'PARA.3 has levels to left and right for each effect',
      get: place, set: (d, v) => { const was = place(d); d[b + 8] = (d[b + 8] & 15) | (v << 4); if (v === 3 && was !== 3) d[b + 6] = d[b + 7] = 0x55; if (v !== 3 && was === 3) { d[b + 6] = 101; d[b + 7] = 1; } } },
    ...[0, 1].map((o) => ({ key: `fxout${o + 3}`, label: `PAN ${o + 3}`, ...card, offset: b + 6 + o, min: 0, max: 101, control: 'list', options: [0, ...list(101, (i) => 101 - i)].map((v) => [v, outPan(v)]), no: () => [0, 12 + o], dynamic: (d) => (place(d) > 2 ? { hidden: true } : {}) })),
    ...list(4, (k) => ({ key: `fxlevel${k}`, label: ['1-L', '1-R', '2-L', '2-R'][k], ...card, offset: b + 6 + (k >> 1), shift: k % 2 ? 0 : 4, bits: 4, min: 0, max: 9, no: () => [0, 14 + k], dynamic: (d) => (place(d) === 3 ? {} : { hidden: true }) })),
  );
  return out;
}

// ------------------------------------------------------------------ programs
export const OSC = 22;
export const OSC2 = 78;
export const isDrums = (d) => d[10] === 2;
/** How a record writes OSC Octave: the numbers 0-3 (Korg's table) or semitones (the NS5R, whose table reads the same). */
export function octaveForm(d) {
  const o = [d[OSC + 2], d[OSC + OSC2 + 2]];
  return o.some((v) => v > 0 && v < 4) ? 'number' : 'semitones';
}
const OCTAVES = [-24, -12, 0, 12];
function program(more) {
  const sounds = soundsOf(more).map((x, i) => [i, `${three(i)} ${x}`]);
  const osc = (o) => {
    const a = OSC + OSC2 * o;
    const hide = o ? { dynamic: (d) => (d[10] === 1 ? {} : { hidden: true }) } : {};
    const rows = NS.oscRows(o, a, sounds).map((p) => {
      if (p.label === 'OSC Panpot') return { ...p, min: 0, ...panOff };
      if (p.label !== 'OSC Octave') return p;
      return { ...p, get: (d) => (octaveForm(d) === 'number' ? OCTAVES[d[a + 2] & 3] : s8(d[a + 2])), set: (d, v) => { const x = octaveForm(d); d[a + 2] = x === 'number' ? OCTAVES.indexOf(v) : v & 255; } };
    });
    const own = [
      { label: 'P.BndRange', group: 'Controllers', ...range(a + 72, 24), help: 'Used when the pitch bend of the part is PRG' }, { label: 'MW PLFOInt', group: 'Controllers', ...u7(a + 74), help: 'Modulation wheel to pitch LFO' }, { label: 'MW PLFOSpd', group: 'Controllers', ...u7(a + 75) },
      { label: 'AftPLFOInt', group: 'Controllers', ...u7(a + 76), help: 'Aftertouch to pitch LFO' }, { label: 'AftPLFOSpd', group: 'Controllers', ...u7(a + 77) },
    ].map((p, i) => ({ key: `o${o + 1}p${83 + i}`, section: `osc${o + 1}`, no: () => [1 + o, 83 + i], ...p, ...hide }));
    return [...rows, ...own, kept(`osc${o + 1}`, a + 73)];
  };
  return [
    ...NS.nameKeys(10, 'common'),
    { key: 'mode', label: 'OSC Mode', group: 'Oscillators', section: 'common', offset: 10, min: 0, max: 2, options: named('SINGLE', 'DOUBLE', 'DRUMS'), whole: true, relayout: true, get: (d) => d[10], set: (d, v) => { if ((v === 2) !== (d[10] === 2)) d[OSC] = d[OSC + 1] = 0; d[10] = v; } },
    ...fxChoice(11, 'common'),
    ...[
      ['MONO/POLY', { offset: 13, min: 0, max: 1, options: named('MONO', 'POLY') }], ['Porta.Sw', { offset: 14, min: 0, max: 1, options: OFF_ON }], ['Porta.Time', { ...u7(15), help: '1 is fast, 127 slow' }], ['BndWhl VDF', wide(16)], ['ModWhl VDF', { ...u7(17), help: 'Modulation wheel to VDF LFO' }],
      ['Aft.T Bend', range(18, 24)], ['Aft.T VDA', wide(19)], ['Aft.T VDF', wide(20)], ['Aft VDFLFO', u7(21)],
    ].map(([label, how], i) => ({ key: `c${13 + i}`, label, group: 'Control', section: 'common', no: () => [0, 13 + i], ...how })),
    ...osc(0), ...osc(1),
  ];
}
export const PROGRAM_SECTIONS = NS.PROGRAM_SECTIONS;

// ------------------------------------------------------------------ combinations
export const TIMBRES = 8;
export const timbreAt = (t) => 12 + 14 * t;
export const COMBI_SECTIONS = NS.COMBI_SECTIONS;
const TIMBRE_LIST = TIMBRE_BANKS.map((b, i) => [i, bankLabel(b)]);
const COMBI_PARAMS = [
  ...NS.nameKeys(10, 't0'), ...fxChoice(10, 'effect'),
  ...list(TIMBRES, (t) => NS.timbreParams(t, { at: timbreAt(t), list: TIMBRE_LIST, banks: TIMBRE_BANKS, bankOf, wireBank, soundList }).map((p) => (p.label === 'Panpot' ? { ...p, ...panOff } : p))).flat(),
];
export const drumSound = (more, d, at) => drumsOf(more)[(d[at] << 8) | d[at + 1]] ?? '?';
const KIT_LABELS = { 'Rel.RevSend': 'Rel.C Send', 'Rel.ChoSend': 'Rel.D Send' };
export const KIT_COLUMN_LABELS = KIT_COLUMNS.map((c) => (KIT_LABELS[c.key] ? { ...c, label: KIT_LABELS[c.key] } : c));
const kit = (more) => NS.drumParams(0, 'keys', null, drumsOf(more).map((x, i) => [i, `${three(i)} ${x}`])).map((p) => (p.column === 'Panpot' ? { ...p, ...panOff } : KIT_LABELS[p.column] ? { ...p, label: KIT_LABELS[p.column] } : p));

// ------------------------------------------------------------------ performances
const C = PERF.common;
const BEND = 49;
const partRows = (n) => NS.partParams(n, OWN).map((p) => {
  const a = partAt(n);
  const off = p.offset - a;
  if (off === 14 && p.label === 'Panpot') return { ...p, ...panOff, two: true, wire: (v) => (v > 127 ? [0, 1] : [v, 0]) };
  if (off === 9) { const { at: _at, two: _two, wire: _wire, ...rest } = p; return rest; } // cents in the record, other steps in the change: with the record
  if (off === BEND) return { ...p, min: -25, format: (v) => (v === -25 ? 'PRG' : signed(v)), help: 'PRG: the P.BndRange of the program' };
  return p;
});
export const KNOBS = ['OFF', 'VDFA ATTACK', 'VDFA RELEASE', 'VDFA DECAY', 'VDF CUTOFF', 'EFFECT D.MOD', 'Lo:Up BALANCE', 'PANPOT', 'Porta TIME', 'FX.1 SEND', 'FX.2 SEND', 'Volume', 'Express', 'Mod.2', 'Mod.3', ...list(96, (i) => `CTRL#${three(i)}`)];
const KNOB_LIST = named(...KNOBS);
export const ARPEGGIOS = ['UP', 'DOWN', 'ALT1', 'ALT2', 'RANDOM', 'ARP 1', 'ARP 2', 'ARP 3', 'ARP 4', 'ARP 5', 'ARP 6', 'B-TECHNO', 'B-DANCE', 'B-FUNK', 'B-SOUL', 'B-JAZZ', 'D-TECHNO', 'D-JUNGLE', 'D-FUNK', 'D-R&B'];
const PARTS = list(PERF.parts, (n) => [n, `Part ${n + 1}`]);
/** rack: the N1R, without a keyboard; keys: the range of the split point. */
const performanceCommon = ({ rack, keys }) => [
  ['volume', 'Master Volume', 'Master', { ...u7(C), at: [0, 0, 4] }], ['balance', 'Master Balance', 'Master', { offset: C + 1, min: 1, max: 127, format: panText, at: [0, 0, 6] }],
  ['upper', 'UPPER', 'Part and split', { offset: C + 2, min: 0, max: 15, options: PARTS, play: 1, upper: true, help: 'The part that the keyboard plays. The Program, Combination and Drum kit pages use it' }],
  ['lower', 'LOWER', 'Part and split', { offset: C + 3, min: 0, max: 15, options: PARTS, play: 2 }],
  ['layer', 'LAYER / SPLIT', 'Part and split', { offset: C + 5, bits: 2, min: 0, max: 2, options: named('Single', 'Layer', 'Split'), play: 5 }],
  ['split', 'S.POINT', 'Part and split', { offset: C + 6, min: keys[0], max: keys[1], format: noteName, play: 6, help: 'The first key of the Upper part' }],
  ['lowup', 'Lo:Up BALANCE', 'Part and split', { ...u7(C + 4), help: '0 lower, 64 even, 127 upper' }],
  ['octave', 'OCTAVE', 'Part and split', { offset: C + 5, shift: 4, bits: 4, min: -2, max: 2, options: [-2, -1, 0, 1, 2].map((v) => [v, signed(v)]), get: (d) => ((d[C + 5] >> 4) ^ 8) - 8, set: (d, v) => { d[C + 5] = (d[C + 5] & 15) | ((v & 15) << 4); }, play: 4 }],
  ['knobs', 'KNOB SELECT', 'KNOB-ASSIGN', { offset: C + 7, min: 0, max: rack ? 2 : 1, options: named(...(rack ? ['Default', 'Assign', 'Arpeggio'] : ['Default Set', 'Assign Set'])), play: 3 }],
  ...list(4, (k) => [`knob${k + 1}`, `ASSIGN ${k + 1}`, 'KNOB-ASSIGN', { offset: C + 8 + k, min: 0, max: 110, options: KNOB_LIST }]),
  ...(rack ? [] : [['wheel', 'Modulation Wheel', 'ASSIGN PEDAL/SW', { offset: C + 12, min: 0, max: 110, options: KNOB_LIST }], ['pedal', 'Assignable Pedal', 'ASSIGN PEDAL/SW', { offset: C + 13, min: 0, max: 110, options: KNOB_LIST }]]),
  ['switch', rack ? 'Damper Pedal' : 'Assignable Switch', 'ASSIGN PEDAL/SW', { offset: C + 14, min: 0, max: rack ? 2 : 7, options: rack ? named('Upper + Lower', 'Lower', 'Upper') : named('Damper', 'Lower Damper', 'Upper Damper', 'PFRM#UP', 'PFRM#DOWN', 'FX1.On/Off', 'FX2.On/Off', 'SCALE Switch') }],
  ['arp', 'ARPG', 'Arpeggiator', { ...bit(C + 15, 0), play: 7 }], ['arptype', 'TYPE', 'Arpeggiator', { offset: C + 16, min: 0, max: 19, options: ARPEGGIOS.map((x, i) => [i, `${String(i + 1).padStart(2, '0')}:${x}`]), play: 9 }],
  ['arplatch', 'LATCH / K.SYNC', 'Arpeggiator', { offset: C + 15, shift: 2, bits: 2, min: 0, max: 3, options: named('OFF', 'LATCH', 'K.SYNC', 'L&K.S'), play: 8 }], ['arpoct', 'OCT', 'Arpeggiator', { offset: C + 17, min: 1, max: 4, options: list(4, (i) => [i + 1, String(i + 1)]), play: 10 }],
  ['arpspeed', 'SPEED', 'Arpeggiator', { offset: C + 18, min: 40, max: 240, format: (v) => `${v} BPM`, play: 11 }], ['arpsort', 'SORT', 'Arpeggiator', { ...bit(C + 15, 1), help: 'ON: in the order of pitch; OFF: as played' }],
  ['arpstep', 'STEPBASE', 'Arpeggiator', { offset: C + 19, min: 0, max: 5, options: named('1/4', '1/4 triplet', '1/8', '1/8 triplet', '1/16', '1/16 triplet') }], ['arpgate', 'GATE', 'Arpeggiator', { offset: C + 20, min: 1, max: 101, format: (v) => (v > 100 ? 'STEP' : `${v}%`) }],
  ['arpvel', 'VEL', 'Arpeggiator', { offset: C + 21, min: 1, max: 129, format: (v) => (v === 128 ? 'KEY' : v === 129 ? 'STEP' : String(v)) }], ['arpzone', 'ZONE', 'Arpeggiator', { offset: C + 22, min: 1, max: 3, options: [[1, 'LOWER'], [2, 'UPPER'], [3, 'ALL']] }], ['arpswing', 'SWING', 'Arpeggiator', { ...range(C + 23, 99), format: (v) => `${signed(v)}%` }],
].map(([key, label, group, how]) => ({ key, label, group, section: group === 'Arpeggiator' ? 'arp' : 'common', ...how }))
  .concat(kept('common', C + 5, { shift: 2, bits: 2 }), kept('arp', C + 15, { shift: 4, bits: 4 }), rack ? [kept('common', C + 12), kept('common', C + 13)] : []);
export const PERFORMANCE_SECTIONS = [{ key: 'parts', label: 'MIDI channels' }, { key: 'common', label: 'Common' }, { key: 'arp', label: 'Arpeggiator' }, ...list(PERF.parts, (n) => ({ key: `p${n}`, label: `Part ${n + 1}` })), { key: 'effect', label: 'Effect' }];

// ------------------------------------------------------------------ global
const PORTS = named('A (Int)', 'B (Int)', 'C (Ext)');
const COLOR = named('GRN', 'ORG');
const PROTECT = 'ON also refuses what this editor sends';
const global = ({ rack }) => [
  ['Master Tune', 'Master', { offset: 10, size: 2, bias: 1024, min: -1000, max: 1000, format: (v) => `${v > 0 ? '+' : ''}${(v / 10).toFixed(1)} cent` }], ['Master K.Shift', 'Master', range(12, 24)],
  ...(rack ? [['ARPG OUT', 'Master', { offset: 14, min: 0, max: 1, options: OFF_ON, help: 'ON: the notes of the arpeggiator go to MIDI OUT' }], ['SINGLE Ch. LAYER/SPLIT', 'Master', { offset: 16, min: 0, max: 1, options: OFF_ON, help: 'ON: one MIDI channel plays the Upper and the Lower part' }]]
    : [['K.S.Position', 'Master', { offset: 14, min: 0, max: 1, options: named('AfterKBD', 'BeforeTG') }], ['LOCAL CTRL', 'KBD.CONTROL', { offset: 16, min: 0, max: 1, options: OFF_ON, help: 'OFF: the keyboard does not play the unit\'s own sounds' }], ['SW POL', 'KBD.CONTROL', { offset: 19, min: 0, max: 1, options: named('-', '+') }]]),
  ['CURVE VEL', 'KBD.CONTROL', { offset: 17, min: 1, max: 8, options: list(8, (i) => [i + 1, `0${i + 1}`]) }], ['CURVE AFT', 'KBD.CONTROL', { offset: 18, min: 1, max: 8, options: list(8, (i) => [i + 1, `0${i + 1}`]), help: '3 is the normal curve; 8 is random' }],
  ['CLKSRC', 'HARDWARE', { offset: 13, min: 0, max: 2, options: named('INT', 'MIDI', 'PCIF'), help: 'What the arpeggiator follows' }], ['CH', 'HARDWARE', { offset: 2, min: 0, max: 15, options: list(16, (i) => [i, `Ch ${i + 1}`]), relayout: true, help: 'Exclusive channel: set the same one on the Connect page afterwards' }],
  ['BPS', 'HARDWARE', { offset: 0, min: 0, max: 1, options: named('31.25', '38.4'), help: 'The speed of the TO HOST socket: the computer must use the same' }], ['BANKMAP', 'HARDWARE', { offset: 1, min: 0, max: 1, options: named('Default', '05R/W') }], ['PCIF-PORT', 'HARDWARE', { offset: 3, shift: 5, bits: 1, options: named('Native', 'Emulate') }], ['LCD', 'HARDWARE', { offset: 8, min: 0, max: 31, help: 'Contrast' }],
  ['PRG', 'MIDI filter', bit(15, 0)], ['AFT', 'MIDI filter', bit(15, 1)], ['CTRL', 'MIDI filter', bit(15, 2)], ['EXCL', 'MIDI filter', { ...bit(15, 3), help: 'OFF: this editor cannot reach the unit any more; only its panel switches it on again' }],
  ['Prg', 'PROTECT', { ...bit(3, 0), help: PROTECT }], ['Cmb', 'PROTECT', { ...bit(3, 1), help: PROTECT }], ['Drm', 'PROTECT', { ...bit(3, 2), help: PROTECT }], ['Eff', 'PROTECT', { ...bit(3, 3), help: PROTECT }],
  ['GMOn', 'Rx.SWITCH', bit(5, 0)], ['GSOn', 'Rx.SWITCH', bit(5, 1)], ['XGOn', 'Rx.SWITCH', bit(5, 2)], ['COLOR GM', 'Rx.SWITCH', { offset: 4, bits: 1, options: COLOR }], ['COLOR GS', 'Rx.SWITCH', { offset: 4, shift: 1, bits: 1, options: COLOR }], ['COLOR XG', 'Rx.SWITCH', { offset: 4, shift: 2, bits: 1, options: COLOR }],
].map(([label, group, how], i) => ({ key: `g${i}`, label, group, section: 'global', ...how })).concat(
  kept('global', 3, { shift: 4, bits: 1 }), kept('global', 3, { shift: 6, bits: 2 }), kept('global', 4, { shift: 3, bits: 5 }), kept('global', 5, { shift: 3, bits: 5 }), kept('global', 6), kept('global', 7), kept('global', 9), kept('global', 15, { shift: 4, bits: 4 }), rack ? kept('global', 19) : [],
  list(16, (i) => ({ key: `port${i}`, label: `MIDI Ch. ${i + 1}`, group: 'MIDI TO PORT', section: 'ports', offset: 20 + i, min: 0, max: 2, options: PORTS })),
  list(128, (i) => ({ key: `prgport${i}`, label: `Prg ${three(i + 1)}`, group: 'PROG TO PORT', section: 'ports', offset: 36 + i, min: 0, max: 3, options: [...PORTS, [3, 'Ignore']], generator: false })),
).flat();
export const GLOBAL_SECTIONS = [{ key: 'global', label: 'Global' }, { key: 'ports', label: 'Ports' }];
export const GLOBAL_GROUPS = { 'MIDI TO PORT': { table: true, note: 'Used when PCIF-PORT is Native.' }, 'PROG TO PORT': { table: true, note: 'Used when PCIF-PORT is Native.' } };

/** The parameters of a model. sounds, drums: with the later multisounds and drum samples; four: outputs 3 and 4; rack; keys. */
export function paramsOf(model) {
  return {
    program: program(model.sounds), combi: COMBI_PARAMS, kit: kit(model.drums), effect: [...NS.nameKeys(8, 'effects'), ...effectParams(0, 'effects', model.four), kept('effects', 37)],
    performance: [...list(PERF.parts, partRows).flat(), ...performanceCommon(model), ...effectParams(PERF.effect, 'effect', model.four, { effect: true }), kept('effect', PERF.effect + 37), ...list(8, (i) => kept('effect', PERF.effect + i))],
    global: global(model),
  };
}
