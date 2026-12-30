// The tone generator of Yamaha's Clavinova CVP and PSR arranger keyboards over MIDI (XG, model 4C) on the shared XG core: system, reverb, chorus,
// DSP 1 (the variation block), the further DSPs (the insertion blocks), the master EQ, 16 parts, the microphone (A/D part, vocal harmony) and two
// drum setups. arrangerTables(model) builds one model's tables; addresses, ranges and lists from Yamaha's Data Lists (docs/devices/yamaha-cvp-209.md).
//
// Object data beyond the core's:
//   effects: 00-75 as the core; 80-94 EQ (02 40 00); A0 + n * 40: insertion n: 18 bytes (03 n 00), at 18: 6 (03 n 20), at 20: 20 (03 n 30)
//   parts:   0A pp 40-45 at 29-2E of a part, 08 pp 70-7F at 70
//   mic:     0-14 the A/D part (10 00 00), 20-31 vocal harmony (04 00 00), 34-35 (04 00 14), 40-45 (04 00 20); the CVP-609 / 709 generation: 20-9F the
//            whole of 04 00 00-7F
//   drums:   the CP300: 30 bytes a note: 30 nn 00-0F, 20-2D (EQ)

import * as core from './yamaha-xg-core.js';
import * as FX_FIRST from './yamaha-cvp-fx-data.js';
import * as V from './yamaha-cvp-voices-data.js';
import { DRUM_NOTES as XG_NOTES, KIT_ROWS, KIT_SETUPS, LIST, TEXTS } from './yamaha-mu50-data.js';
import { HARMONY_NAMES, HARMONY_TEXTS, VOCAL_FX, VOCAL_SPECS, VOCAL_START } from './yamaha-cvp-vocal-data.js';

const { PART_SIZE, signed, noteText, xgCore, xgSet, xgRequest } = core;
const range = (n) => Array.from({ length: n }, (_, i) => i), n3 = (v) => String(v).padStart(3, '0');
const pairs = (s) => new Map(s.split('|').filter(Boolean).map((x) => { const i = x.indexOf(':'); return [Number(x.slice(0, i)), x.slice(i + 1)]; }));
export const EQ_AT = 0x80, TAIL_AT = 0x18, WIDE_AT = 0x20, MIC_SIZE = 0x46, insAt = (i) => 0xa0 + i * 0x40;
const OFFSET_AT = 0x29, KIT_BANKS = [127, 126, 120];
export const isKitBank = (msb) => KIT_BANKS.includes(msb);
export const SWITCH = { options: [[0, 'Off'], [1, 'On']], control: 'switch' };
const semis = (v) => `${signed(v)} semitones`, dB = (v) => `${v > 64 ? '+' : ''}${(((v - 64) * 12) / 64).toFixed(1)} dB`;
const control = (title, a) => [
  [a, `${title} Pitch Control`, title, { min: 0x28, max: 0x58, format: semis }], [a + 1, `${title} Filter Control`, title, { format: signed }], [a + 2, `${title} Amplitude Control`, title, { format: signed }],
  [a + 3, `${title} PMod Depth`, title, {}], [a + 4, `${title} FMod Depth`, title, {}], [a + 5, `${title} AMod Depth`, title, {}],
];
const RECEIVE = ['Pitch Bend', 'Channel After Touch', 'Program Change', 'Control Change', 'Poly After Touch', 'Note Message', 'RPN', 'NRPN', 'Modulation', 'Volume', 'Pan', 'Expression', 'Hold 1', 'Portamento', 'Sostenuto', 'Soft Pedal', 'Bank Select'];
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FREQ = { low: [4, FX_FIRST.FX_TEXTS[10].split('|')], mid: [14, FX_FIRST.FX_TEXTS[19].split('|')], high: [28, FX_FIRST.FX_TEXTS[12].split('|')] };
/**
 * A message as the core reads it. The CVP-609 and the CVP-709 send the ten two-byte values of an insertion (03 n 30) with a checksum of
 * their own: it is made from the value's two halves of 8 bits, not from the two bytes of 7 bits that are sent, so it differs above 127.
 */
export function parseXg(raw) {
  const m = core.parseXg(raw);
  if (m || !core.isXg(raw) || (raw[2] & 0xf0) !== 0 || raw.length !== 31 || raw[5] !== 20 || raw[6] !== 3 || raw[8] !== 0x30) return m;
  const data = Array.from(raw.slice(9, -2)), own = range(10).flatMap((i) => { const v = data[2 * i] * 128 + data[2 * i + 1]; return [v >> 8, v & 255]; });
  return core.checksum([...raw.slice(4, 9), ...own]) === raw[29] ? { bulk: true, addr: Array.from(raw.slice(6, 9)), data } : null;
}
const freq = (k) => { const [min, t] = FREQ[k]; return { min, max: min + t.length - 1, format: (v) => t[v - min] ?? String(v) }; };
// what an EQ type loads into 02 40 01-14: the values of the MU units' types of the same names (the documents print none; the editor asks the unit after a change)
const EQ_LOAD = ['400c0700401c070040220700402e070040340700', '3a08070042100300442103003c2c05003a320700', '441007003c181400432207003c28140046300700', '47100700441407003c24050044290a0042320700', '430c07004418070040220500423207003d340700'].map((s) => s.match(/../g).map((x) => parseInt(x, 16)));

// ------------------------------------------------------------------ effects: types and their parameters from the lists of the documents
const lists = new Map();
/** Texts that are names (a speaker, a mode) are a list to choose from; steps of a scale stay a dial. */
const areNames = (t) => t.length < 7 || (t.length <= 20 && t.filter((x) => /^[-+]?\d/.test(x)).length < 2);
/** The delay types that follow the tempo (PSR-8000): one note value for a range of values; [first value of the range, name]. */
const NOTE_STEPS = [[1, '16th'], [1184, '16th/3'], [1579, '16th.'], [1776, '8th'], [2368, '8th/3'], [3157, '8th.'], [3551, '4th'], [4734, '4th/3'], [6312, '4th.']];
const NOTE_CHOICE = NOTE_STEPS.map(([a, n], i) => [Math.round((a + (NOTE_STEPS[i + 1]?.[0] ?? 7101) - 1) / 2), n]);
function noteSpec(min, max) {
  const options = NOTE_CHOICE.filter(([v]) => v <= max), stepped = (v) => options[NOTE_STEPS.findLastIndex(([a]) => a <= v)]?.[1] ?? String(v);
  return { options, min, max, stepped };
}
/** A list of ranges also shows a value that is not the middle of its range. */
const withValue = ({ stepped, ...s }, v) => (stepped && !s.options.some(([x]) => x === v) ? { ...s, options: s.options.map(([x, n]) => (n === stepped(v) ? [v, n] : [x, n])) } : s);
function valueSpec(FX, min, list, max) {
  if (list === -4) return noteSpec(min, max);
  if (list === -1) return { min, max };
  if (list === -2) return { min, max, format: (v) => `${(v / 10).toFixed(1)}ms` };
  if (list === -3) return { min, max, format: signed };
  const text = FX.FX_TEXTS[list], key = `${min}/${max}/${text}`;
  if (!lists.has(key)) { const t = text.split('|').slice(0, max - min + 1); lists.set(key, areNames(t) ? { options: t.map((x, i) => [min + i, x]), min, max } : { min, max, format: (v) => t[v - min] ?? String(v) }); }
  return lists.get(key);
}
/** One list "MSB/LSB/table:name|..." as the core's effect types: [msb, lsb, name, 1, 0, parameters, the 16 values it starts with (STARTS[kind] before FX_START, for a unit whose blocks
 *  start one type differently)]. */
function typeList(FX, text, kind) {
  return text.split('|').filter(Boolean).map((x) => {
    const i = x.indexOf(':'), [msb, lsb, spec] = x.slice(0, i).split('/').map(Number), params = FX.FX_SPECS[spec], start = (FX.STARTS?.[kind]?.[`${msb}/${lsb}`] ?? FX.FX_START[`${msb}/${lsb}`] ?? Array(16).fill('0').join(' ')).split(' ').map(Number);
    for (const [k, , min, , max] of params) start[k] = Math.max(min, Math.min(max, start[k]));
    return [msb, lsb, x.slice(i + 1), 1, 0, params, start];
  });
}
/** The types (their MSB) whose parameters 1-10 have two bytes and are at 03 n 30: named in the MIDI Reference of the CVP-709. In the lists of the older
 *  models every type with a value over 127 is one of them. */
/** Vintage effects of the CVP-709 (MSB 124, 125): values over 127, but not in that list. Their values go to both places as far as one byte holds them. */
const oddWide = (t) => !WIDE.has(t[0]) && t[5].some((p) => p[0] < 10 && p[4] > 127);
const WIDE = new Set([5, 6, 7, 8, 95, 96, 97, 98, 104]), isWide = (t) => !!t && (WIDE.has(t[0]) || oddWide(t));
const twoBytes = (t) => [...t.slice(0, 6), [...t[6].slice(0, 10).flatMap((v) => [v >> 7, v & 127]), ...t[6].slice(10)]];

/**
 * model: {
 *   data: PANEL, DRUM_NOTES, KITS of its document (null: no voice list; KITS null: the sounds of the kits are not known), mask: its bit in them, fx: its group of effect lists (FX), fxData: the file they
 *   are in, late: the blocks of the CVP-709 generation, drumEq: drum setups with an EQ, drumStart: the bytes that every drum note starts with, insertions: how many
 *   insertion blocks, omit: addresses of a part it has not, controllers: how many controllers its effects have, dsp: the number of the variation block
 *   among the DSPs, ownNames: true for Variation and Insertion 1-n in place of DSP n, starts: { block: [msb, lsb] } the types it starts with (block insertion: every insertion), ownInsertion: { n: 'the group whose variation list insertion n uses' }, eq, partEq, mic, harmony, offsets: which blocks it has, wideInsertions: true for a unit that keeps the parameters 1-10 of every insertion type at 03 n 30, noInst: true for a unit whose parts know Single and Multi only }
 */
export function arrangerTables(model) {
  const { insertions = 0, omit = [], controllers = 5, dsp = 1, starts = {}, ownNames = false, partEq = true, eq = true, offsets = true, mic = true, harmony = true, late = false, drumEq = false } = model, FX = model.fxData ?? FX_FIRST, group = FX.FX[model.fx], bit = model.mask;
  /** The name of the variation block (-1) or of insertion i. */
  const variationName = dsp ? `DSP ${dsp}` : 'DSP', dspName = (i) => (ownNames ? (i < 0 ? 'Variation' : `Insertion ${i + 1}`) : i < 0 ? variationName : `DSP ${dsp + 1 + i}`);
  const TYPES = Object.fromEntries(['reverb', 'chorus', 'variation', 'insertion'].map((k) => [k, typeList(FX, group[k], k)]));
  const EFFECTS = { ...TYPES, variation: TYPES.variation.map(twoBytes) };
  /** The types whose parameters 1-10 are at 03 n 30; wideInsertions: a unit that keeps those of every type there. */
  const wideType = (t) => (model.wideInsertions ? !!t : isWide(t));
  /** The types of insertion i. */
  const insTypes = (i) => (model.fullInsertions?.includes(i) ? TYPES.variation : TYPES.insertion);
  const fxParam = (_kind, type, i) => { const p = type?.[5].find((x) => x[0] === i); return p ? { label: p[1], panel: true, ...valueSpec(FX, p[2], p[3], p[4]) } : null; };

  // ---------------------------------------------------------------- voices: "bank/program" -> name; the panel voices by category
  const BANKS = new Map(), PANEL = [], put = (msb, lsb, pgm, name, first) => { const k = msb * 128 + lsb, m = BANKS.get(k) ?? new Map(); BANKS.set(k, m); if (!first || !m.has(pgm)) m.set(pgm, name); };
  range(128).forEach((p) => put(0, 0, p, V.VOICES[p]));
  for (const [l, s] of Object.entries(V.BANKS)) for (const [p, n] of pairs(s)) put(0, Number(l), p, n);
  for (const [p, n] of pairs(V.SFX_VOICES)) put(64, 0, p, n);
  if (model.gm2) for (const [k, s] of Object.entries(V.GM2_BANKS)) for (const [p, n] of pairs(s)) put(...k.split('/').map(Number), p, n);
  const kitNames = new Map(), choice = new Map();
  for (const [cat, list] of Object.entries(model.data?.PANEL ?? {})) for (const x of list.split('|')) {
    const [at, mask, name] = x.split('~'), n = at.split('.').map(Number), [msb, lsb, pgm] = n.length > 2 ? n : [0, ...n];
    if (!(Number(mask) & bit)) continue;
    if (isKitBank(msb)) { if (!kitNames.has(`${msb}/${pgm}`)) kitNames.set(`${msb}/${pgm}`, name); } else put(msb, lsb, pgm, name, true);
    const v = (msb * 128 + lsb) * 128 + pgm;
    if (choice.has(v)) choice.get(v).more++; else { const e = { v, cat, name, more: 0 }; choice.set(v, e); PANEL.push(e); }
  }
  if (!model.data) { kitNames.set('127/0', 'Standard Kit'); }
  if (model.gm2) for (const [p, n] of pairs(V.GM2_KITS)) if (!model.data?.KITS || model.data.KITS.some(([k, mask]) => k === `120/${p}` && mask & bit)) kitNames.set(`120/${p}`, n);
  // several panel voices of one program (the presets of the Organ Flutes) are one choice here
  const PANEL_OPTIONS = PANEL.map((e) => [e.v, e.more > 1 ? `${e.cat}: ${e.name} and ${e.more} more presets` : `${e.cat}: ${e.name}`]);
  const KITS = [...kitNames].map(([k, name]) => { const [msb, pgm] = k.split('/').map(Number); return { msb, pgm, name }; }).sort((a, b) => KIT_BANKS.indexOf(a.msb) - KIT_BANKS.indexOf(b.msb) || a.pgm - b.pgm);
  const kitText = new Map((model.data?.KITS ?? []).filter(([, mask]) => mask & bit).map(([k, , s]) => [k, s])), notes = new Map();
  /** The instruments of a kit: [[note, name]...]. The kits at 127 (and the GM2 ones) list what differs from the first. */
  function kitNotes(msb, pgm) {
    const key = `${msb}/${pgm}`;
    // without a list: the names of XG's own first kit, bare notes for the others
    if (!model.data?.KITS && key !== '127/0') return range(core.NOTES).map((i) => [core.NOTE_LOW + i, '']);
    if (!notes.has(key)) {
      const base = msb === 126 ? new Map() : pairs(model.data?.DRUM_NOTES ?? XG_NOTES);
      for (const [n, x] of pairs(kitText.get(key) ?? '')) if (x) base.set(n, x); else base.delete(n);
      notes.set(key, [...base].sort((a, b) => a[0] - b[0]));
    }
    return notes.get(key);
  }
  const bankName = (v) => { const msb = v >> 7, lsb = v & 127; return msb === 0 ? (lsb > 111 ? `Panel ${n3(lsb)}` : `XG ${n3(lsb)}`) : msb === 64 ? 'XG SFX voices' : msb === 127 ? 'Drum kits' : msb === 126 ? 'SFX kits' : msb === 120 ? 'GM2 drum kits' : msb === 121 ? `GM2 ${n3(lsb)}` : `Panel ${n3(msb)}/${n3(lsb)}`; };
  const BANK_OPTIONS = [...[...BANKS.keys()].sort((a, b) => (a > 111 && a < 128 ? 0 : 1) - (b > 111 && b < 128 ? 0 : 1) || a - b), ...KIT_BANKS.filter((m) => KITS.some((k) => k.msb === m) || (!model.data && m === 126)).map((m) => m * 128)].map((v) => [v, bankName(v)]);
  const number = (p, name) => [p, `${n3(p + 1)} ${name}`.trim()];
  function voiceOptions(msb, lsb) {
    if (isKitBank(msb)) { const l = KITS.filter((k) => k.msb === msb); return model.data ? l.map((k) => number(k.pgm, k.name)) : range(128).map((p) => number(p, l.find((k) => k.pgm === p)?.name ?? '')); }
    const m = BANKS.get(msb * 128 + lsb);
    return m ? [...m].sort((a, b) => a[0] - b[0]).map(([p, n]) => number(p, n)) : range(128).map((p) => number(p, ''));
  }
  const voiceName = (msb, lsb, pgm) => (isKitBank(msb) ? kitNames.get(`${msb}/${pgm}`) : BANKS.get(msb * 128 + lsb)?.get(pgm)) ?? n3(pgm + 1);

  // ---------------------------------------------------------------- the core with these units' differences
  const channelText = (c) => (c > 15 ? 'Off' : String(c + 1)), CHANNELS = [...range(16).map((c) => [c, channelText(c)]), [127, 'Off']];
  const VOCAL = late ? typeList({ FX_SPECS: VOCAL_SPECS, FX_START: VOCAL_START }, [VOCAL_FX, model.vocalMore].filter(Boolean).join('|'), 'vocal') : [], vocal = { types: VOCAL, typeOf: (d) => VOCAL.find((t) => t[0] === d[0x80] && t[1] === d[0x81]), spec: (t, k) => fxParam('vocal', t, k) };
  const MIC = micParams({ harmony, channels: CHANNELS, late, variationName, harmonies: FX.HARMONY, noHarmony: model.noHarmony, vocal }), micSize = late ? LATE_MIC_SIZE : MIC_SIZE;
  const CORE = xgCore({
    data: { EFFECTS, TEXTS, LIST, VOICES: [], BANKS: {}, SFX_VOICES: '', DRUM_KITS: { 0: 'Standard Kit' }, SFX_KITS: {}, DRUM_NOTES: '', KIT_NOTES: {}, KIT_ROWS, KIT_SETUPS }, parts: 16, parse: parseXg, fxParam,
    channelText, channels: CHANNELS, channelHelp: 'The MIDI channel the part receives.', noteText,
    keyAssign: { options: [[0, 'Single'], [1, 'Multi'], ...(model.noInst ? [] : [[2, 'Inst']])], help: `What a repeated note does: Single stops the one before, Multi lets it sound on${model.noInst ? '' : ', Inst is for drum parts'}.` },
    partModes: [[0, 'Normal'], [1, 'Drum'], [2, 'DRUMS1'], [3, 'DRUMS2']],
    partMode: 'Normal: a voice. Drum: a kit as it is. DRUMS1, DRUMS2: a kit with the settings of drum setup 1 or 2, which can be edited.',
    partMore: [
      [0x6d, 'Velocity Limit Low', 'Pitch and range', { min: 1 }], [0x6e, 'Velocity Limit High', 'Pitch and range', { min: 1 }],
      ...(partEq ? [[0x76, 'EQ Low Freq', 'EQ', freq('low')], [0x72, 'EQ Low Gain', 'EQ', { format: dB }], [0x77, 'EQ High Freq', 'EQ', freq('high')], [0x73, 'EQ High Gain', 'EQ', { format: dB }]] : []),
      ...control('Poly After Touch', 0x53), [0x59, 'AC1 Controller', 'AC1', { max: 95, control: 'cc', help: 'The controller that works as AC1 on this part.' }], ...control('AC1', 0x5a), [0x60, 'AC2 Controller', 'AC2', { max: 95, control: 'cc', help: 'The controller that works as AC2 on this part.' }], ...control('AC2', 0x61),
      ...(offsets ? [['Modulation Wheel', 'Modulation Wheel'], ['Pitch Bend', 'Pitch Bend'], ['Channel After Touch', 'Channel After Touch'], ['Poly After Touch', 'Poly After Touch'], ['AC1', 'AC1'], ['AC2', 'AC2']].map(([l, g], i) => [OFFSET_AT + i, `${l} Offset Level`, g, { format: signed, help: 'How far the controller changes the level.' }]) : []),
      ...NOTES.map((n, i) => [0x41 + i, `Tuning ${n}`, 'Scale tuning', { format: (v) => `${signed(v)} cent` }]), ...RECEIVE.map((n, i) => [0x30 + i, `Receive ${n}`, 'Receive', SWITCH]),
    ],
    ...(drumEq ? { noteBlocks: [[0, 16], [0x20, 14]], drumMore: DRUM_MORE } : {}), systemInit: [0, 4, 0, 0, 127, 0, 64], velocityLimits: [1, 127],
    blocks: [
      ...(eq ? [{ key: 'effects', addr: [2, 0x40, 0], size: 21, at: EQ_AT }] : []),
      ...range(insertions).flatMap((i) => [{ key: 'effects', addr: [3, i, 0], size: 18, at: insAt(i) }, { key: 'effects', addr: [3, i, 0x20], size: 6, at: insAt(i) + TAIL_AT }, { key: 'effects', addr: [3, i, 0x30], size: 20, at: insAt(i) + WIDE_AT, when: (d) => wideType(insType(i, d)) }]),
      ...range(16).flatMap((p) => [...(partEq ? [{ key: 'parts', addr: [8, p, 0x70], size: 4, at: p * PART_SIZE + 0x70 }, { key: 'parts', addr: [8, p, 0x74], size: 12, at: p * PART_SIZE + 0x74 }] : []), ...(offsets ? [{ key: 'parts', addr: [0x0a, p, 0x40], size: 6, at: p * PART_SIZE + OFFSET_AT }] : [])]),
      ...(mic ? [{ key: 'mic', addr: [0x10, 0, 0], size: 21, at: 0 }, ...(harmony && late ? LATE_BLOCKS.map(([a, size]) => ({ key: 'mic', addr: [4, 0, a], size, at: 0x20 + a })) : harmony ? [{ key: 'mic', addr: [4, 0, 0], size: 18, at: 0x20 }, { key: 'mic', addr: [4, 0, 0x14], size: 2, at: 0x34 }, { key: 'mic', addr: [4, 0, 0x20], size: 6, at: 0x40 }] : [])] : []),
    ],
    ...(mic ? { objects: { mic: { params: MIC, init: () => micInit(late) } } } : {}),
  });
  const { typeOf } = CORE;

  // ---------------------------------------------------------------- insertion effects and the master EQ
  function insType(i, d) { return insTypes(i).find((t) => t[0] === d[insAt(i)] && t[1] === d[insAt(i) + 1]) ?? null; }
  function loadInsertion(i, t, d) {
    const o = insAt(i), v = t[6];
    range(10).forEach((k) => { d[o + 2 + k] = v[k] & 127; d.set([v[k] >> 7, v[k] & 127], o + WIDE_AT + k * 2); });
    d.set(v.slice(10), o + TAIL_AT);
  }
  const loadEq = (v, d) => { if (EQ_LOAD[v]) d.set(EQ_LOAD[v], EQ_AT + 1); };
  const PART_CHOICE = [...range(16).map((p) => [p, `Part ${p + 1}`]), ...(mic ? [[64, 'Microphone']] : []), [127, 'Off']];
  const partChoice = (at) => ({ control: 'list', options: PART_CHOICE, dynamic: (d) => (PART_CHOICE.some(([v]) => v === d[at]) ? {} : { options: [...PART_CHOICE, [d[at], `Off (${d[at]})`]] }) });
  const CONTROLLERS = [['Mw', 'Modulation Wheel Depth'], ['Bend', 'Pitch Bend Depth'], ['Cat', 'Channel After Touch Depth'], ['Ac1', 'AC1 Depth'], ['Ac2', 'AC2 Depth']];
  function insertParams(i) {
    const o = insAt(i), section = `insert${i + 1}`, title = dspName(i), types = insTypes(i), options = types.map((t) => [t[0] * 128 + t[1], t[2]]), get = (d) => d[o] * 128 + d[o + 1], out = [];
    out.push({
      key: `${section}Type`, label: `${title} Type`, offset: o, size: 2, min: 0, max: 0x3fff, section, group: 'Type', relayout: true, control: 'list', options, get, set: (d, v) => { d[o] = v >> 7; d[o + 1] = v & 127; }, kind: 'insType', ins: i, addr: [3, i, 0],
      dynamic: (d) => (options.some(([v]) => v === get(d)) ? {} : { options: [...options, [get(d), `Type ${d[o]}/${d[o + 1]}`]] }), after: (d, v) => { const t = types.find((x) => x[0] * 128 + x[1] === v); if (t) loadInsertion(i, t, d); },
    }, { key: `${section}Part`, label: `${title} Part`, offset: o + 12, min: 0, max: 127, section, group: 'Type', addr: [3, i, 12], help: 'The part the effect works on.', ...partChoice(o + 12) });
    for (const k of range(16)) for (const two of k < 10 ? [false, true] : [false]) {
      const at = k > 9 ? o + TAIL_AT + k - 10 : two ? o + WIDE_AT + k * 2 : o + 2 + k;
      out.push({
        key: `${section}${two ? 'W' : 'P'}${k + 1}`, label: `${title} parameter ${k + 1}`, offset: at, size: two ? 2 : 1, min: 0, max: two ? 0x3fff : 127, section, group: 'Parameters', addr: [3, i, k > 9 ? 0x20 + k - 10 : two ? 0x30 + k * 2 : 2 + k],
        ...(two ? { get: (d) => d[at] * 128 + d[at + 1], set: (d, v) => { d[at] = v >> 7; d[at + 1] = v & 127; d[o + 2 + k] = v & 127; } } : k < 10 ? { get: (d) => d[at], set: (d, v) => { d[at] = v; d.set([0, v], o + WIDE_AT + k * 2); } } : {}),
        dynamic: (d) => { const t = insType(i, d), s = fxParam('insertion', t, k); if (!s || (k < 10 && two !== wideType(t))) return { hidden: true }; const { panel, ...rest } = s; return { ...withValue(rest, two ? d[at] * 128 + d[at + 1] : d[at]), help: s.label }; },
      });
    }
    CONTROLLERS.slice(0, controllers).forEach(([k, label], n) => out.push({ key: `${section}${k}`, label, offset: o + 13 + n, min: 0, max: 127, section, group: 'Controllers', format: signed, addr: [3, i, 13 + n], help: 'How far the controller moves the effect\'s main parameter.' }));
    return out;
  }
  const EQ_PARAMS = !eq ? [] : [
    { key: 'eqType', label: 'EQ Type', offset: EQ_AT, min: 0, max: 4, options: ['Flat', 'Jazz', 'Pops', 'Rock', 'Classic'].map((t, v) => [v, t]), section: 'eq', group: 'EQ', addr: [2, 0x40, 0], after: (d, v) => loadEq(v, d), kind: 'eqType', relayout: true, help: 'A type loads all five bands.' },
    ...range(5).flatMap((b) => {
      const at = 1 + b * 4, more = { section: 'eq', group: `Band ${b + 1}` }, f = freq(b === 0 ? 'low' : b === 4 ? 'high' : 'mid');
      return [
        { key: `eq${b}Gain`, label: `Band ${b + 1} Gain`, offset: EQ_AT + at, min: 52, max: 76, format: (v) => `${signed(v)} dB`, ...more, addr: [2, 0x40, at] }, { key: `eq${b}Freq`, label: `Band ${b + 1} Frequency`, offset: EQ_AT + at + 1, ...f, ...more, addr: [2, 0x40, at + 1] },
        { key: `eq${b}Q`, label: `Band ${b + 1} Q`, offset: EQ_AT + at + 2, min: 1, max: 120, format: (v) => (v / 10).toFixed(1), ...more, addr: [2, 0x40, at + 2] },
        ...(b % 4 ? [] : [{ key: `eq${b}Shape`, label: `Band ${b + 1} Shape`, offset: EQ_AT + at + 3, min: 0, max: 1, options: [[0, 'Shelving'], [1, 'Peaking']], ...more, addr: [2, 0x40, at + 3] }]),
      ];
    }),
  ];
  const DSP = (s) => (ownNames ? s : s.replace(/^Variation (Type|Mode|Part|parameter|Return$|Pan$)/, `${variationName} $1`).replace('Send Variation', `Send ${variationName}`));
  const stepped = (p) => (p.kind || !/^variationP\d+$/.test(p.key) ? {} : { dynamic: (d) => withValue(p.dynamic(d), d[p.offset] * 128 + d[p.offset + 1]) });
  const effects = [...CORE.PARAMS.effects.filter((p) => controllers > 4 || !/^variationAc[12]$/.test(p.key)).map((p) => (p.section === 'variation' ? { ...p, label: DSP(p.label), ...stepped(p), ...(p.key === 'variationPart' ? partChoice(0x5b) : {}) } : p)), ...range(insertions).flatMap(insertParams), ...EQ_PARAMS];

  // ---------------------------------------------------------------- parts: voice lists of these units; the element reserve is not used
  const at0a = (p) => (p.addr?.[2] >= OFFSET_AT && p.addr[2] < OFFSET_AT + 6 && p.addr[0] === 8 && p.label.endsWith('Offset Level') ? { ...p, addr: [0x0a, p.part, 0x40 + p.addr[2] - OFFSET_AT] } : p);
  const parts = CORE.PARAMS.parts.filter((p) => p.addr?.[2] !== 0 && !omit.includes(p.addr?.[2])).flatMap((p) => {
    const o = p.part * PART_SIZE, bank = (d) => d[o + 1] * 128 + d[o + 2];
    if (p.key.endsWith('_bank')) return [
      ...(PANEL_OPTIONS.length && !model.openBanks ? [{ ...p, key: `p${p.part}_panel`, label: 'Panel voice', size: 3, max: 0x1fffff, options: PANEL_OPTIONS, get: (d) => bank(d) * 128 + d[o + 3], set: (d, v) => d.set([v >> 14, (v >> 7) & 127, v & 127], o + 1), help: 'The voices of the panel by category. The bank and the program follow.',
        dynamic: (d) => { const v = bank(d) * 128 + d[o + 3]; return choice.has(v) ? {} : { options: [...PANEL_OPTIONS, [v, 'Not a panel voice']] }; } }] : []),
      { ...p, options: BANK_OPTIONS, set: (d, v) => { d[o + 1] = v >> 7; d[o + 2] = v & 127; const l = voiceOptions(v >> 7, v & 127); if (!l.some(([x]) => x === d[o + 3])) d[o + 3] = l[0][0]; }, dynamic: (d) => (BANK_OPTIONS.some(([x]) => x === bank(d)) ? {} : { options: [...BANK_OPTIONS, [bank(d), `Bank ${n3(d[o + 1])}/${n3(d[o + 2])}`]] }) },
      ...(model.data && !model.openBanks ? [] : [[1, 'Bank MSB', 'msb'], [2, 'Bank LSB', 'lsb']].map(([k, label, key]) => ({ ...p, key: `p${p.part}_${key}`, label, size: 1, min: 0, max: 127, options: undefined, control: 'number', offset: o + k, get: undefined, set: undefined, dynamic: undefined, help: 'For a bank that the list has not: our document has no list of the panel voices.' }))),
    ];
    if (p.key.endsWith('_voice')) return [{ ...p, options: voiceOptions(0, 0), dynamic: (d) => { const l = voiceOptions(d[o + 1], d[o + 2]); return { options: l.some(([x]) => x === d[o + 3]) ? l : [...l, [d[o + 3], n3(d[o + 3] + 1)]] }; } }];
    return [at0a(p)];
  });

  // ---------------------------------------------------------------- start values, messages
  const EFFECTS_ALL = insAt(insertions), pick = (list, ...names) => names.map((n) => list.findIndex((t) => n.test(t[2]))).find((i) => i >= 0) ?? 0;
  function effectsInit() {
    const d = new Uint8Array(EFFECTS_ALL); d.set([64, 64], 0x0c); d.set([64, 64, 0], 0x2c); d.set([64, 64, 0, 0, 0, 127, 64, 64, 64, 64, 64], 0x56);
    for (const [kind, at, want] of [['reverb', 0, /^HALL ?1$/i], ['chorus', 0x20, /^CHORUS ?1$/i], ['variation', 0x40, /^DELAY ?LCR/i]]) { const own = starts[kind], t = EFFECTS[kind].find((x) => own && x[0] === own[0] && x[1] === own[1]) ?? EFFECTS[kind][pick(EFFECTS[kind], want)]; d.set([t[0], t[1]], at); CORE.loadType(kind, t, d); }
    if (eq) loadEq(0, d);
    range(insertions).forEach((i) => { const l = insTypes(i), t = l.find((x) => starts.insertion && x[0] === starts.insertion[0] && x[1] === starts.insertion[1]) ?? l[pick(l, /^ST AMP1$/, /^CHORUS ?1$/i)]; d.set([t[0], t[1]], insAt(i)); loadInsertion(i, t, d); d.set([127, 64, 64, 64, 64, 64], insAt(i) + 12); });
    return d;
  }
  function partsInit() {
    const d = CORE.INIT.parts();
    range(16).forEach((p) => { if (partEq) d.set([64, 64, 0, 0, 12, 54], p * PART_SIZE + 0x72); if (offsets) d.fill(64, p * PART_SIZE + OFFSET_AT, p * PART_SIZE + OFFSET_AT + 6); });
    return d;
  }
  /** Beyond the core's kits: drumStart: the 16 bytes that every note of the model starts with; a flat EQ where drum setups have one. */
  function loadKit(d, s, msb, pgm) {
    CORE.loadKit(d, s, msb, pgm);
    if (model.drumStart) for (let n = core.NOTE_LOW; n <= core.NOTE_HIGH; n++) d.set(model.drumStart, CORE.drumAt(s, n, 0));
    if (drumEq) for (let n = core.NOTE_LOW; n <= core.NOTE_HIGH; n++) d.set([64, 64, 0, 0, 12, 54, 0, 0, 0, 0, 0, 0, 0, 0], CORE.drumAt(s, n, 16));
  }
  function drumsInit() { const d = CORE.INIT.drums(); range(2).forEach((s) => loadKit(d, s, 127, 0)); return d; }
  const INIT = { ...CORE.INIT, effects: effectsInit, parts: partsInit, drums: drumsInit };
  const BLOCKS = CORE.BLOCKS;
  /** The core's messages; an effect type goes alone and its values are asked for, since no document prints them. */
  function sendParam(p, v, d, ctx) {
    const ask = (...addr) => xgRequest(ctx, addr);
    if (p.kind === 'fxType') return [xgSet(ctx, p.addr, [d[p.offset], d[p.offset + 1]]), ...(p.offset === 0x40 ? [ask(2, 1, 0x40), ask(2, 1, 0x70)] : [ask(2, 1, p.offset), ask(2, 1, p.offset + 0x10)])];
    if (p.kind === 'insType') return [xgSet(ctx, p.addr, [d[p.offset], d[p.offset + 1]]), ask(3, p.ins, 0), ask(3, p.ins, 0x20), ...(wideType(insType(p.ins, d)) ? [ask(3, p.ins, 0x30)] : [])];
    if (p.kind === 'eqType') return [xgSet(ctx, p.addr, [d[p.offset]]), ask(2, 0x40, 0)];
    if (p.kind === 'harmonyType') return [xgSet(ctx, p.addr, [d[p.offset], d[p.offset + 1]]), ask(4, 0, 0), ask(4, 0, 0x20), ...(late ? [ask(4, 0, 0x26)] : [])];
    if (p.kind === 'vocalType') return [xgSet(ctx, p.addr, [d[p.offset], d[p.offset + 1]]), ask(4, 0, 0x60), ask(4, 0, 0x7a)];
    const both = /^insert\dW\d+$/.test(p.key) && v < 128 && oddWide(insType(p.addr[1], d)), one = CORE.sendParam(p, v, d, ctx);
    return both ? [one, xgSet(ctx, [3, p.addr[1], 2 + (p.addr[2] - 0x30) / 2], [v])] : one;
  }
  /** The two-byte copy of one-byte insertion parameters, and the other way round. */
  function level(d) {
    range(insertions).forEach((i) => { const o = insAt(i), wide = wideType(insType(i, d)); range(10).forEach((k) => { if (wide) d[o + 2 + k] = d[o + WIDE_AT + k * 2 + 1]; else d.set([0, d[o + 2 + k]], o + WIDE_AT + k * 2); }); });
    return d;
  }
  function applyMessages(key, msgs, base, opts) {
    if (key !== 'effects') return CORE.applyMessages(key, msgs, base, opts);
    let d = Uint8Array.from(base), count = 0;
    for (const raw of msgs) {
      const m = parseXg(raw), ins = m?.addr[0] === 3 && m.addr[2] < 2 ? m.addr[1] : -1, was = ins >= 0 && ins < insertions ? insType(ins, d) : null;
      const r = CORE.applyMessages(key, [raw], d, opts);
      if (!r.count) continue;
      count++; d = r.data;
      if (m.addr[0] === 2 && m.addr[1] === 0x40 && !m.addr[2] && !m.bulk) loadEq(m.data[0], d);
      const t = ins >= 0 ? insType(ins, d) : null;
      if (t && t !== was) { loadInsertion(ins, t, d); if (m.bulk) { m.data.forEach((v, i) => { d[insAt(ins) + i] = v & 127; }); } }
      if (m.addr[0] === 3 && m.addr[2] < 0x30 && !wideType(insType(m.addr[1], d))) range(10).forEach((k) => d.set([0, d[insAt(m.addr[1]) + 2 + k]], insAt(m.addr[1]) + WIDE_AT + k * 2));
    }
    return { data: level(d), count };
  }
  /** A drum setup has one kit: the parts in the mode of part p all get its kit. */
  function shareKit(d, p) {
    const o = p * PART_SIZE;
    if (p < 16 && d[o + 7] > 1) for (const q of range(16)) if (d[q * PART_SIZE + 7] === d[o + 7]) d.set(d.slice(o + 1, o + 4), q * PART_SIZE + 1);
  }
  return {
    ...core, parseXg, ...CORE, model, isKitBank, BANK_OPTIONS, BLOCKS, EFFECT_TYPES: EFFECTS, EFFECTS_ALL, INIT, INSERTIONS: insertions, DSP: dsp, dspName, KITS, PANEL_OPTIONS, PARAMS: { ...CORE.PARAMS, effects, parts },
    applyMessages, effectsInit, partsInit, micInit: () => micInit(late), MIC_SIZE: micSize, drumsInit, loadKit, fxParam, insType, insTypes, isWide: wideType, kitNotes, loadEq, loadInsertion, sendParam, shareKit, typeOf, voiceName, voiceOptions,
  };
}

// ------------------------------------------------------------------ microphone: the A/D part and the vocal harmony
export const HARMONY = [[89 * 128, 'Vocoder'], [90 * 128, 'Chordal'], [91 * 128, 'Detune'], [92 * 128, 'Chromatic'], [0, 'Thru']];
/** The harmony types of the CVP-609 and the CVP-709, in the order and with the names of the unit. */
const LATE_HARMONY = '12/0:StandardDuet|12/1:StandardTrio|12/2:StandardQuartet|12/33:StudioVocals|12/3:JazzyQuartet|12/4:SchlagerTrio|12/5:Destiny\'sPop|12/34:VocalDoubler|12/6:VocoderVH|12/7:VocoderMONO|12/35:Rock&Roll|12/36:TempoCross|12/37:HeavyVoice|12/38:TelephoneChoir|12/39:LikeThe80s|12/40:Gramophone|12/41:PokerPhaser|12/8:DetuneVoice|12/9:PerfectFourth|12/10:SingCMajorScale|12/11:BalladChoir|12/12:ChurchChoir|12/13:GregorianChoir|12/14:GospelChoir|12/42:CosmicChoir|12/15:AlpenGirls|12/16:CountryRock|12/17:R&BDiva|12/18:ClosedPopChicks|12/43:QueenOfPop|12/19:Bob->Mary|12/20:Mary->Bob|12/44:FlangingVocals|12/21:JazzySisters|12/22:QuartetOnStage|12/45:DelayedHarmony|12/23:KidsChoir|12/46:ChorusChoir|12/47:BohemianVocode|12/48:RobotVoice|90/0:ChordalXG|91/0:DetuneXG|92/0:ChromaticXG|89/0:VocoderXG|64/0:Thru';
/** The ranges of the 48 settings of the harmony (04 00 02-0B, 20-45), as the programs of the CVP-609 and the CVP-709 keep them; null: the program keeps only 0. */
const LATE_RANGE = [[0, 2], ...Array(7).fill(null), [0, 6], null, [0, 11], [0, 2], null, ...Array(3).fill([43, 85]), [0, 40], [0, 7], [0, 3], [0, 3], ...Array(4).fill([2, 126]), ...Array(4).fill([14, 114]), [61, 67], ...Array(3).fill([28, 100]),
  ...Array(4).fill([0, 127]), ...Array(4).fill([1, 127]), [0, 15], [0, 15], [0, 18], [0, 1], ...Array(4).fill([0, 127])];
const LATE_MIC_SIZE = 0xa0, LATE_BLOCKS = [[0, 13], [0x14, 1], [0x16, 2], [0x18, 4], [0x20, 6], [0x26, 0x20], [0x60, 0x18], [0x7a, 6]];
/** The settings (1-48) that a harmony type uses, and the highest table: the unit's own types (12), then the four XG types, which use the same settings here. */
const LATE_USES = { 12: range(48).map((i) => i + 1), 89: [18, 19, 20, ...range(9).map((i) => 21 + i), ...range(16).map((i) => 33 + i)], 90: [17, ...range(30).map((i) => 19 + i)], 91: range(30).map((i) => 19 + i), 92: range(30).map((i) => 19 + i) };
const DRUM_MORE = [
  [20, 'EQ Low Freq', freq('low')], [16, 'EQ Low Gain', { format: dB }], [21, 'EQ High Freq', freq('high')], [17, 'EQ High Gain', { format: dB }],
];
function micInit(late) {
  const d = new Uint8Array(late ? LATE_MIC_SIZE : MIC_SIZE);
  d.set([127], 4); d.set([100], 0x0b); d.set([64], 0x0e); d.set([127, 0, 40, 0], 0x11);
  d.set([90, 0, 0, 0, 0, 64, 0, 0, 0, 64, 64, 64, 127, 64, 64, 64, 64, 64], 0x20); d.set([127, 127], 0x34);
  if (late) { d.fill(0, 0x20, 0x34); d[0x20] = 12; d[0x21] = 1; d[0x2c] = 64; d.set([127, 0, 127, 127, 125, 125, 24, 24], 0x34); d.set([0, 0, 0, 0x42, 0x47, 0x49], 0x40); d.set([21, 0, 0, 11, 0, 50, 0, 10, 0, 78, 0, 64, 0, 0, 0, 0, 0, 0, 0, 0, 0, 20, 0, 64], 0x80); d.set([0, 0, 28, 64, 46, 64], 0x9a); LATE_RANGE.forEach((r, i) => { if (i > 15 && r?.[0]) d[0x36 + i] = 64; }); }
  return d;
}
/** The vocal effect of the microphone (04 00 60-77, 7A-7F): a type of its own list and up to 16 settings, the first ten with two bytes. vocal: { types, typeOf, spec }. */
function vocalParams({ types, typeOf, spec }) {
  const group = 'Vocal effect', o = 0x80, at = (k) => (k < 10 ? 2 + 2 * k : 0x10 + k), options = types.map((t) => [t[0] * 128 + t[1], t[2]]), get = (d) => d[o] * 128 + d[o + 1];
  return [
    { key: 'vhFx', label: 'Vocal Effect', offset: o + 0x16, min: 0, max: 127, options: [[0, 'Off'], [127, 'On']], control: 'switch', group, addr: [4, 0, 0x76], get: (d) => (d[o + 0x16] ? 127 : 0) },
    { key: 'vhFxType', label: 'Vocal Effect Type', offset: o, size: 2, min: 0, max: 0x3fff, control: 'list', options, group, addr: [4, 0, 0x60], kind: 'vocalType', relayout: true, get, set: (d, v) => { d[o] = v >> 7; d[o + 1] = v & 127; },
      after: (d, v) => { const t = types.find((x) => x[0] * 128 + x[1] === v); if (t) t[6].forEach((x, k) => (k < 10 ? d.set([x >> 7, x & 127], o + at(k)) : d.set([x], o + at(k)))); },
      dynamic: (d) => (options.some(([v]) => v === get(d)) ? {} : { options: [...options, [get(d), `Type ${d[o]}/${d[o + 1]}`]] }) },
    { key: 'vh77', label: 'Vocal Effect Output Level', offset: o + 0x17, min: 0, max: 127, group, addr: [4, 0, 0x77] },
    ...range(16).map((k) => {
      const a = o + at(k), wide = k < 10;
      return { key: `vhFxP${k + 1}`, label: `Vocal effect parameter ${k + 1}`, offset: a, size: wide ? 2 : 1, min: 0, max: wide ? 0x3fff : 127, group, addr: [4, 0, 0x60 + at(k)],
        ...(wide ? { get: (d) => d[a] * 128 + d[a + 1], set: (d, v) => { d[a] = v >> 7; d[a + 1] = v & 127; } } : {}), dynamic: (d) => { const s = spec(typeOf(d), k); if (!s) return { hidden: true }; const { panel, ...rest } = s; return rest; } };
    }),
  ];
}
function micParams({ harmony, channels, late, variationName, harmonies, vocal, noHarmony = [] }) {
  const ad = [
    [0x04, 'Channel', { options: channels, control: 'list', help: 'The MIDI channel whose controllers work on the microphone.' }], [0x0b, 'Volume', {}], [0x0e, 'Pan', { min: 1, format: core.panText }], [0x11, 'Dry Level', {}], [0x13, 'Reverb Send', {}], [0x12, 'Chorus Send', {}], [0x14, 'Variation Send', { help: `To ${variationName}, while that is in System mode.` }],
  ].map(([a, label, extra]) => ({ key: `ad${a.toString(16)}`, label, offset: a, min: 0, max: 127, group: 'Microphone', addr: [0x10, 0, a], ...extra }));
  if (late) {
    ad.unshift({ key: 'adGain', label: 'Input', offset: 0, min: 0, max: 1, options: [[0, 'Mic'], [1, 'Line']], group: 'Microphone', addr: [0x10, 0, 0] });
  }
  if (!harmony) return ad;
  const type = (d) => (d[0x20] >= 89 && d[0x20] <= 92 ? d[0x20] * 128 : 0), depth = { format: signed }, thr = { max: 12 };
  const vh = [
    [0x02, 'Harmony Mode', { help: 'A number: the Data List gives no names for the modes of the harmony types.' }], [0x03, 'Harmony Gender Type', { options: [[0, 'Off'], [1, 'Auto']] }], [0x09, 'Upper Gender Depth', depth], [0x0a, 'Lower Gender Depth', depth], [0x07, 'Auto Upper Gender Threshold', thr], [0x08, 'Auto Lower Gender Threshold', thr],
    [0x04, 'Lead Gender Type', { options: [[0, 'Off'], [1, 'Unison'], [2, 'Male'], [3, 'Female']] }], [0x05, 'Lead Gender Depth', depth], [0x06, 'Lead Pitch Correction', { options: [[0, 'Free'], [1, 'Correct']] }],
    [0x0b, 'Lead/Harmony Balance', { min: 1, format: (v) => (v === 64 ? 'L=H' : v < 64 ? `L${64 - v}>H` : `L<H${v - 64}`) }], [0x20, 'Vibrato Depth', { format: (v) => `${Math.round((v * 100) / 127)} cent` }], [0x21, 'Vibrato Rate', { format: (v) => `${(v / 10).toFixed(1)} Hz` }], [0x22, 'Vibrato Delay', { format: (v) => `${(v / 50).toFixed(2)} s` }],
    [0x14, 'Harmony Channel', { options: channels, control: 'list', help: 'The MIDI channel whose notes make the harmony.' }], [0x15, 'Melody Channel', { options: channels, control: 'list', help: 'The MIDI channel that has the melody.' }],
  ].map(([a, label, extra]) => ({ key: `vh${a.toString(16).padStart(2, '0')}`, label, offset: 0x20 + a, min: 0, max: 127, group: 'Vocal harmony', addr: [4, 0, a], ...extra }));
  const typed = late ? vh.filter((p) => p.addr[2] === 0x14) : vh, named = harmonies ?? (late ? LATE_HARMONY : null), types = named ? named.split('|').map((x) => { const i = x.indexOf(':'), [m, l] = x.slice(0, i).split('/').map(Number); return [m * 128 + l, x.slice(i + 1)]; }) : HARMONY;
  const names = HARMONY_NAMES.split('|'), numbered = !late ? [] : range(48).filter((i) => LATE_RANGE[i] && !noHarmony.includes(i + 1)).map((i) => {
    const a = i < 10 ? 2 + i : 0x16 + i, [min, max] = LATE_RANGE[i], texts = HARMONY_TEXTS[i + 1]?.split('|').map((x, k) => [min + k, x]);
    return { key: `vhn${i + 1}`, label: names[i], offset: 0x20 + a, min, max, ...(texts ? { options: texts } : { control: 'number', help: min > 0 && min + max === 128 ? 'The unit has a plain number for it; 64 is the middle.' : 'The unit has a plain number for it.' }), group: 'Harmony settings', addr: [4, 0, a],
      dynamic: (d) => (!LATE_USES[d[0x20]]?.includes(i + 1) ? { hidden: true } : i === 16 && d[0x20] === 90 ? { max: 38, options: texts.slice(0, 39) } : {}) };
  });
  const levels = !late ? [] : [
    [0x16, 'Lead Output Level'], [0x17, 'Harmony Output Level'], [0x18, 'Lead Effect Dry Level'], [0x19, 'Harmony Effect Dry Level'], [0x1a, 'Lead Effect Send Level'], [0x1b, 'Harmony Effect Send Level'], 
  ].map(([a, label]) => ({ key: `vh${a.toString(16)}`, label, offset: 0x20 + a, min: 0, max: 127, group: 'Vocal levels', addr: [4, 0, a] }));
  const effect = !late ? [] : vocalParams(vocal);
  return [
    ...ad, { key: 'vhType', label: 'Harmony Type', offset: 0x20, size: 2, min: 0, max: 0x3fff, options: types, group: 'Vocal harmony', addr: [4, 0, 0], kind: 'harmonyType', ...(late ? { relayout: true } : {}), get: (d) => (named ? d[0x20] * 128 + d[0x21] : type(d)), set: (d, v) => { d[0x20] = v >> 7; d[0x21] = v & 127; } },
    { key: 'vhOn', label: 'Vocal Harmony', offset: 0x2c, min: 0, max: 127, options: [[64, 'On'], [127, 'Off']], group: 'Vocal harmony', addr: [4, 0, 12], get: (d) => (d[0x2c] === 64 ? 64 : 127), help: 'On: it works on the microphone.' }, ...typed, ...levels, ...numbered, ...effect,
  ];
}
