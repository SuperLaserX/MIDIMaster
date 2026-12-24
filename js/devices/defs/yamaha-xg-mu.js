// Yamaha's MU units with two part groups (MU80, MU90, MU100R) or four (MU128): 32 or 64 XG parts, two A/D input parts, a multi EQ, one or two insertion
// effects and four drum setups, on the shared XG core. muTables(unit) builds a unit's tables. Ranges, couplings and texts from the
// units' operating systems run in the project's interpreters (docs/devices/yamaha-mu80.md).
//
// Object data beyond the core's:
//   system:  0-6 XG system, 7 sound module (the editor's; no message tells it), 8-17 settings (model 49, 00 00 00-09), 18 on (00 00 10
//            on), then A/D Mono/Stereo (model 4C, 11 00 00) where the unit has it
//   effects: 00-75 as the core; 80-94 EQ (02 40 00); A0 insertion 1: A0-B1 (03 00 00), B8-BD (03 00 20), C0-D3 (03 00 30, where the
//            unit has it); E0 insertion 2, the same way
//   parts:   the XG parts of 128 bytes (and more blocks of theirs, unit.partBlocks), then the two A/D parts (10 nn 00, 30)

import { xgCore, xgSet, xgBulk, xgRequest, parseXg, signed, YAMAHA, PART_SIZE, checksum } from './yamaha-xg-core.js';
import * as core from './yamaha-xg-core.js';
import * as Q from './yamaha-qy700-data.js';

const n3 = (v) => String(v).padStart(3, '0');
const pairs = (s) => new Map(s.split('|').filter(Boolean).map((x) => { const i = x.indexOf(':'); return [Number(x.slice(0, i)), x.slice(i + 1)]; }));
const numbered = (names) => names.map((n, p) => [p, `${n3(p + 1)} ${n}`]);
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteText = (n) => `${NAMES[n % 12]}${Math.floor(n / 12) - 2}`;
const n2 = (v) => String(v).padStart(2, '0');
const semis = (v) => `${signed(v)} semitones`;
const pan1 = { min: 1, format: core.panText };
export const SWITCH = { options: [[0, 'Off'], [1, 'On']], control: 'switch' };
const RECEIVE = ['Pitch Bend', 'Channel After Touch', 'Program Change', 'Control Change', 'Poly After Touch', 'Note Message', 'RPN', 'NRPN', 'Modulation', 'Volume', 'Pan', 'Expression', 'Hold 1', 'Portamento', 'Sostenuto', 'Soft Pedal', 'Bank Select'];
const control = (title, a) => [
  [a, `${title} Pitch Control`, title, { min: 0x28, max: 0x58, format: semis }], [a + 1, `${title} Filter Control`, title, { format: signed }], [a + 2, `${title} Amplitude Control`, title, { format: signed }],
  [a + 3, `${title} PMod Depth`, title, {}], [a + 4, `${title} FMod Depth`, title, {}], [a + 5, `${title} AMod Depth`, title, {}],
];
const CC = { min: 0, max: 95, control: 'cc' };
const receive = (group) => RECEIVE.map((n, i) => [0x30 + i, `Receive ${n}`, group, SWITCH]);
const tuning = (group) => NAMES.map((n, i) => [0x41 + i, `Tuning ${n}`, group, { format: (v) => `${signed(v)} cent` }]);

export const MODE = { XG: 0, TG300: 1, CM: 2, PERFORM: 3 };
export const MODES = [[0, 'XG'], [1, 'TG300'], [2, 'C/M'], [3, 'PFM']]; // the order on the panel (unit.modes: where it differs)
const MODE_AT = 7;
export const SETTINGS_AT = 8;
const SETTINGS = 10;
export const EQ_AT = 0x80;
export const insAt = (i) => 0xa0 + i * 0x40;
const TAIL_AT = 0x18, WIDE_AT = 0x20;
const AD = 2;

// the part EQ, HPF and velocity settings of the later units: where the blocks lie in a part and in a drum note
const PART_EQ_BLOCKS = [{ addr: [8, 0x70], size: 4, at: 0x70 }, { addr: [8, 0x74], size: 12, at: 0x74 }, { addr: [0x0a, 0x20], size: 2, at: 0x29 }];
const NOTE_EQ_BLOCKS = [[0, 16], [0x20, 14], [0x50, 2], [0x60, 2]];
const LOW = { min: 4, max: 40 }, HIGH = { min: 28, max: 58 };
const partEqParams = (freq) => [
  [0x29, 'HPF Cutoff', 'Filter and EG', { format: signed }],
  [0x76, 'EQ Low Freq', 'EQ', { ...LOW, format: freq }], [0x72, 'EQ Low Gain', 'EQ', { format: signed }], [0x77, 'EQ High Freq', 'EQ', { ...HIGH, format: freq }], [0x73, 'EQ High Gain', 'EQ', { format: signed }],
];
const SENS = { min: 48, max: 80, format: signed };
const drumEq = (freq) => [
  [0x10, 'EQ Low Gain', { format: signed }], [0x11, 'EQ High Gain', { format: signed }], [0x14, 'EQ Low Freq', { ...LOW, format: freq }], [0x15, 'EQ High Freq', { ...HIGH, format: freq }],
  [0x1e, 'HPF Cutoff', { format: signed }], [0x20, 'Velocity Pitch Sens', SENS], [0x21, 'Velocity LPF Sens', SENS],
];

// ------------------------------------------------------------------ model 49: settings, performances, panel keys
export const OWN = 0x49, OWN_LATER = 0x59; // 59: the performances of the MU90 and MU100R
const dev = (ctx) => (ctx?.deviceId ?? 0) & 15;
export const ownSet = (ctx, addr, bytes, model = OWN) => [0xf0, YAMAHA, 0x10 | dev(ctx), model, ...addr, ...bytes, 0xf7];
export const ownRequest = (ctx, addr, model = OWN) => [0xf0, YAMAHA, 0x20 | dev(ctx), model, ...addr, 0xf7];
export const ownAsk = (ctx, addr, model = OWN) => [0xf0, YAMAHA, 0x30 | dev(ctx), model, ...addr, 0xf7];
export function ownBulk(ctx, addr, bytes, model = OWN) {
  const body = [bytes.length >> 7, bytes.length & 127, ...addr, ...bytes];
  return [0xf0, YAMAHA, dev(ctx), model, ...body, checksum(body), 0xf7];
}
export const isOwn = (raw) => raw?.length > 7 && raw[0] === 0xf0 && raw[1] === YAMAHA && (raw[3] === OWN || raw[3] === OWN_LATER);
/** A message of model 49 or 59: { bulk, addr, data } or null. */
export function parseOwn(raw) {
  if (!isOwn(raw)) return null;
  const as4c = Array.from(raw); as4c[3] = 0x4c;
  return parseXg(as4c);
}

// The mode changes. XG and TG300 have a message of their own; the others are reached with the unit's panel keys, which it also
// takes over MIDI (model 49, 0A 00 key: 1 press, 0 release): MODE, then VALUE + as often as the mode needs, PLAY. XG first.
export const XG_ON = (ctx) => xgSet(ctx, [0, 0, 0x7e], [0]);
const GS_RESET = [0xf0, 0x41, 0x10, 0x42, 0x12, 0x40, 0x00, 0x7f, 0x00, 0x41, 0xf7];
const KEY = { play: 0, mode: 2, down: 10, up: 14 };
const press = (ctx, key) => [ownSet(ctx, [0x0a, 0, key], [1]), ownSet(ctx, [0x0a, 0, key], [0])];
/** keysFromPfm: the unit takes no XG System On in the mode PFM; its keys get it to XG first. */
export function moduleMessages(mode, ctx, modes = MODES, keysFromPfm = false) {
  if (keysFromPfm) return [...press(ctx, KEY.mode), ...modes.slice(1).flatMap(() => press(ctx, KEY.down)), ...press(ctx, KEY.play), ...moduleMessages(mode, ctx, modes)];
  if (mode === MODE.XG) return [XG_ON(ctx)];
  if (mode === MODE.TG300) return [XG_ON(ctx), GS_RESET];
  return [XG_ON(ctx), ...press(ctx, KEY.mode), ...Array.from({ length: modes.findIndex(([v]) => v === mode) }, () => press(ctx, KEY.up)).flat(), ...press(ctx, KEY.play)];
}
const same = (a, b) => a.length === b.length && b.every((x, i) => x === a[i]);
export const isModuleChange = (raw) => { const r = Array.from(raw); return same(r, GS_RESET) || (r.length === 9 && r[1] === YAMAHA && r[3] === 0x4c && !r[4] && !r[5] && r[6] === 0x7e); };

/** The five types of the EQ: what each loads into 02 40 01-14 (gain, frequency, Q and shape of five bands). */
const EQ_NAMES = ['Flat', 'Jazz', 'Pops', 'Rock'];
const EQ_LOAD = [
  '400c0700401c070040220700402e070040340700', '3a08070042100300442103003c2c05003a320700', '441007003c181400432207003c28140046300700', '47100700441407003c24050044290a0042320700', '430c07004418070040220500423207003d340700',
].map((s) => s.match(/../g).map((x) => parseInt(x, 16)));

/**
 * unit: {
 *   name, data: its generated tables (names, kits, FX_TEXTS, EFFECTS, START), insertions: 1 or 2,
 *   kitBank127: true where the drum parts of the mode TG300 start with the bank MSB 127 as well (0 after a program),
 *   keysFromPfm: true where the mode PFM is left with the panel keys only,
 *   eqTypeLast: true where a bulk dump that holds the EQ's type loads the type's values over those it brings (the values are sent apart),
 *   insTailApart: true where a dump of 03 nn 00 with a `wide` type loads that type's values over all it brings (the part and the
 *     controllers are sent once more),
 *   wideAsked: true where the block 03 nn 30 is there (asked for, taken) only while such a type is set,
 *   wide: the insertion types (MSB) whose parameters 1-10 have two bytes and are set at 03 nn 30 (the others: one byte, 03 nn 02),
 *   eqType5: its name of the EQ's fifth type, eqLock: of the setting EQ Lock,
 *   insertName: what its display calls the insertion effect, insertPart: that part parameter's name (#: the number),
 *   adOnly: the places of an A/D part it uses (the others it holds at 0; left out: all),
 *   partEq: true where every part and drum note has an EQ, a HPF and drum notes more velocity settings (blocks 08 pp 70, 74, 0A pp 20;
 *     3s nn 20, 50, 60),
 *   pushLimits: false where the note limits do not take each other along, eqShapes: false where only bands 1 and 5 have a shape,
 *   outSel: true where parts and drum notes choose an output (0A pp 10, 3n nn 40),
 *   mapAt: the place of the setting that picks the voices of bank 0 (0: data.BASIC_VOICES and kit 127 in place of kit 0),
 *   parts: how many XG parts (32 where left out; the channels are as many), channelHelp: what the parameter Channel says,
 *   modes: its sound module modes, where they are not MODES (without C/M: data has no CM_ tables), rcvOn: its name of RcvGMExcl,
 *   reservePool: how many parts share 64 element reserves (left out: all of them),
 *   perfAll: false where the channel of the mode PFM cannot be "all",
 *   pfmDeaf: true where the mode PFM neither sends nor takes the XG system block and Map,
 *   adStereo: true where the two A/D inputs can be one stereo part (11 00 00),
 *   settingsMore: more settings [[place, label, extra]...] (place 10 on: addresses 00 00 10 on; without a gap in the data),
 *   perf: the performances' format (yamaha-xg-mu-perf.js) }
 */
export function muTables(unit) {
  const { data, insertions = 1, wide = false, partEq = false, pushLimits = true, eqShapes = true, settingsMore = [], outSel = false, mapAt = null, modes = MODES, adStereo = false } = unit;
  const partBlocks = [...(partEq ? PART_EQ_BLOCKS : []), ...(outSel ? [{ addr: [0x0a, 0x10], size: 1, at: 0x2b }] : [])];
  const OUTPUT = { options: [[0, 'stereo'], [8, 'ind1+2'], [40, 'ind1'], [41, 'ind2']], help: 'The output jacks the sound goes to.' };
  const EQ_TYPES = [...EQ_NAMES, unit.eqType5];
  const PARTS = unit.parts ?? 32, ALL_PARTS = PARTS + AD;
  const channelText = (c) => (c >= PARTS ? 'Off' : `${'ABCD'[c >> 4]}${n2((c & 15) + 1)}`);
  const CHANNELS = [...Array.from({ length: PARTS }, (_, c) => [c, channelText(c)]), [127, 'Off']];
  const hasCM = modes.some(([m]) => m === MODE.CM);
  const eqText = data.EQ_FREQ.split('|');
  const eqFreq = (v) => eqText[v - 4] ?? String(v);
  const EFFECTS_ALL = insAt(insertions);
  const MORE_AT = SETTINGS_AT + SETTINGS, MORE_ADDR = settingsMore.map(([i]) => 0x10 + i - SETTINGS); // where they are in the data, and their addresses
  const STEREO_AT = MORE_AT + settingsMore.length;
  const SYSTEM_SIZE = STEREO_AT + (adStereo ? 1 : 0);

  // ---------------------------------------------------------------- the sound module modes
  const modeOf = (ctx) => ctx?.data?.system?.[MODE_AT] ?? MODE.XG;
  const TG0 = data.TG_VOICES.split('|');
  const TG_LISTS = new Map(Object.entries(data.TG_BANKS).map(([b, s]) => { const own = pairs(s); return [Number(b), numbered(TG0.map((n, p) => own.get(p) ?? n))]; }));
  TG_LISTS.set(0, numbered(TG0));
  const kitList = (kits) => Object.entries(kits).map(([p, n]) => [Number(p), `${n3(Number(p) + 1)} ${n}`]);
  const TG_KIT_LIST = kitList(data.TG_KITS), CM_KIT_LIST = hasCM ? kitList(data.CM_KITS) : [], CM_LIST = hasCM ? numbered(data.CM_VOICES.split('|')) : [];
  const TG_BANK_OPTIONS = [...TG_LISTS.keys()].sort((a, b) => a - b).map((b) => [b * 128, b > 125 ? `C/M ${n3(b)}` : `Bank ${n3(b)}`]);
  const plain = Array.from({ length: 128 }, (_, p) => [p, n3(p + 1)]);
  const SOUNDS = {
    [MODE.TG300]: { banks: TG_BANK_OPTIONS, kits: [[0, 'Drum kits']], voices: (msb, _l, kit) => (kit ? TG_KIT_LIST : TG_LISTS.get(msb) ?? plain) },
    [MODE.CM]: { banks: [[127 * 128, 'C/M']], kits: [[0, 'Drum kit']], voices: (_m, _l, kit) => (kit ? CM_KIT_LIST : CM_LIST) },
  };
  // the setting Map: other voices in bank 0
  const BASIC = mapAt === null ? null : pairs(data.BASIC_VOICES);
  const isBasic = (ctx) => !!BASIC && ctx?.data?.system?.[SETTINGS_AT + mapAt] === 0;
  const basicVoices = (ctx) => (isBasic(ctx) ? BASIC : null);
  const BASIC_KITS = BASIC && Object.entries(data.DRUM_KITS).map(([p, n]) => [Number(p), `${n3(Number(p) + 1)} ${p === '0' ? data.DRUM_KITS[127] : n}`]);
  const BASIC_SOUNDS = { xg: true, voices: (msb, lsb) => (msb === 127 ? BASIC_KITS : CORE.voiceOptions(msb, lsb, BASIC)) };
  const sounds = (ctx) => SOUNDS[modeOf(ctx)] ?? (modeOf(ctx) === MODE.XG && isBasic(ctx) ? BASIC_SOUNDS : null);
  const NOTE_LISTS = new Map();
  /** The kit of a drum part in the modes TG300 and C/M (part: [bank MSB, program], null: no part): { name, notes }; XG: null, but for
   *  the first kit with the voices of the setting Map. */
  function kitOf(part, ctx) {
    const mode = modeOf(ctx);
    if (mode === MODE.XG && isBasic(ctx) && (!part || (part[0] === 127 && !part[1]))) return { name: data.DRUM_KITS[127], notes: CORE.kitNotes(127, 127) };
    if (mode !== MODE.TG300 && mode !== MODE.CM) return null;
    const pgm = part?.[1] ?? (mode === MODE.CM ? 127 : 0);
    const kits = mode === MODE.CM ? data.CM_KITS : data.TG_KITS;
    const key = `${mode}/${pgm}`;
    if (!NOTE_LISTS.has(key)) {
      const notes = pairs(mode === MODE.CM ? data.CM_NOTES : data.TG_NOTES);
      if (mode === MODE.TG300) for (const [n, x] of pairs(data.TG_KIT_NOTES[pgm] ?? '')) if (x) notes.set(n, x); else notes.delete(n);
      NOTE_LISTS.set(key, [...notes].sort((a, b) => a[0] - b[0]));
    }
    return { name: kits[pgm] ?? kits[0] ?? kits[127], notes: NOTE_LISTS.get(key) };
  }

  // ---------------------------------------------------------------- effect parameters: the unit's own names, ranges and texts
  const text = (x) => (/^0\d+$/.test(x) ? String(Number(x)) : x.replace(/^([+-])0(\d)/, '$1$2').replace(/^\+0(?=\D|$)/, '0'));
  const TEXTS = data.FX_TEXTS.map((s) => s.split('|').map(text));
  const lists = new Map();
  function valueSpec(min, list, max) {
    if (list === -1) return { min, max };
    if (list === -2) return { min, max, format: (v) => `${(v / 10).toFixed(1)}ms` };
    if (list === -3) return { min, max, format: signed };
    const t = TEXTS[list], key = `${min}/${list}/${max}`;
    if (!lists.has(key)) lists.set(key, max - min < 6 ? { options: t.slice(0, max - min + 1).map((x, i) => [min + i, x]), min, max } : { min, max, format: (v) => t[v - min] ?? String(v) });
    return lists.get(key);
  }
  /** What parameter i (0-15) of an effect type is, or null. */
  function ownFx(kind, type, i) {
    const own = unit.fxParam?.(kind, type, i);
    if (own) return own;
    const p = type[5].find((x) => x[0] === i && x[2] < x[4]); // one value only: held there
    return p ? { label: p[1], panel: p[5] === 1, ...(p[5] === 2 ? { free: true } : {}), ...valueSpec(p[2], p[3], p[4]) } : null;
  }

  // ---------------------------------------------------------------- the core with this unit's differences
  const insBlocks = Array.from({ length: insertions }, (_, i) => [
    { key: 'effects', addr: [3, i, 0], size: 18, at: insAt(i) }, { key: 'effects', addr: [3, i, 0x20], size: 6, at: insAt(i) + TAIL_AT },
    ...(wide ? [{ key: 'effects', addr: [3, i, 0x30], size: 20, at: insAt(i) + WIDE_AT, ...(unit.wideAsked ? { when: (d) => wide.includes(d[insAt(i)]) } : {}) }] : []),
  ]).flat();
  const adAt = (n, a = 0) => (PARTS + n) * PART_SIZE + a;
  const CORE = xgCore({
    data: { ...data, TEXTS: Q.TEXTS, LIST: Q.LIST }, parts: PARTS, setups: 4, ...(partEq ? { noteBlocks: [...NOTE_EQ_BLOCKS, ...(outSel ? [[0x40, 1]] : [])], drumMore: [...drumEq((v) => eqFreq(v)), ...(outSel ? [[0x22, 'OutPtSel', OUTPUT]] : [])] } : {}), fxParam: ownFx, sounds,
    channelText, channels: CHANNELS, channelHelp: unit.channelHelp ?? 'The MIDI channel the part receives: A01-A16 at the input MIDI IN A, B01-B16 at MIDI IN B.', noteText,
    keyAssign: { options: [[0, 'Single'], [1, 'Multi']], help: 'What a repeated note does: Single stops the one before, Multi lets it sound on.' },
    partModes: [[0, 'normal'], [1, 'drum'], [2, 'drumS1'], [3, 'drumS2'], [4, 'drumS3'], [5, 'drumS4']],
    partMode: 'normal: a voice. drum: a kit as it is. drumS1 to drumS4: a kit with the settings of drum setup 1 to 4, which can be edited.',
    partMore: [
      [0x6d, 'Velocity Limit Low', 'Pitch and range', { min: 1 }], [0x6e, 'Velocity Limit High', 'Pitch and range', { min: 1 }],
      ...control('Poly After Touch', 0x53),
      [0x59, 'AC1 Controller', 'AC1', { ...CC, help: 'The controller that works as AC1 on this part.' }], ...control('AC1', 0x5a),
      [0x60, 'AC2 Controller', 'AC2', { ...CC, help: 'The controller that works as AC2 on this part.' }], ...control('AC2', 0x61),
      ...tuning('Scale tuning'), ...receive('Receive'), ...(partEq ? partEqParams((v) => eqFreq(v)) : []), ...(outSel ? [[0x2b, 'OutPtSel', 'Mix', OUTPUT]] : []),
    ],
    systemInit: [0, 4, 0, 0, 127, 0, 64], velocityLimits: [1, 127],
    blocks: [
      { key: 'effects', addr: [2, 0x40, 0], size: 21, at: EQ_AT }, ...insBlocks,
      ...Array.from({ length: PARTS }, (_, p) => partBlocks.map((b) => ({ key: 'parts', addr: [b.addr[0], p, b.addr[1]], size: b.size, at: p * PART_SIZE + b.at }))).flat(),
      ...Array.from({ length: AD }, (_, n) => [{ key: 'parts', addr: [0x10, n, 0], size: 21, at: adAt(n) }, { key: 'parts', addr: [0x10, n, 0x30], size: 49, at: adAt(n, 0x30) }]).flat(),
    ],
  });
  const { typeOf, loadType } = CORE;
  const isStereo = (addr) => adStereo && addr[0] === 0x11 && !addr[2];
  const placeOf = (addr) => (isStereo(addr) ? { key: 'system', at: STEREO_AT } : CORE.placeOf(addr));

  // ---------------------------------------------------------------- insertion effects and EQ
  const INS = data.EFFECTS.insertion;
  const insType = (i, d) => INS.find((t) => t[0] === d[insAt(i)] && t[1] === d[insAt(i) + 1]) ?? null;
  /** Put a type's own parameter values into insertion i, as the unit does when the type is chosen. */
  function loadInsertion(i, t, d) {
    const o = insAt(i), v = t[6];
    for (let k = 0; k < 10; k++) { d[o + 2 + k] = v[k] & 127; if (wide) { d[o + WIDE_AT + k * 2] = v[k] >> 7; d[o + WIDE_AT + k * 2 + 1] = v[k] & 127; } }
    d.set(v.slice(10, 16), o + TAIL_AT);
  }
  const loadEq = (v, d) => { if (EQ_LOAD[v]) d.set(EQ_LOAD[v], EQ_AT + 1); };
  const NOT_SHOWN = 'The unit keeps and uses this value but has no screen for it (name from Yamaha\'s XG format).';
  const PART_CHOICE = [...Array.from({ length: PARTS }, (_, p) => [p, `Part ${p + 1} (${channelText(p)})`]), [64, 'A/D part 1'], [65, 'A/D part 2'], [127, 'Off']];
  const partChoice = (at) => ({ control: 'list', options: PART_CHOICE, dynamic: (d) => (PART_CHOICE.some(([v]) => v === d[at]) ? {} : { options: [...PART_CHOICE, [d[at], `Off (${d[at]})`]] }) });
  const FX_CONTROL = [['Mw', 'Modulation Wheel Depth'], ['Bend', 'Pitch Bend Depth'], ['Cat', 'Channel After Touch Depth'], ['Ac1', 'AC1 Depth'], ['Ac2', 'AC2 Depth']];
  function insertParams(i) {
    const out = [], o = insAt(i), section = `insert${i + 1}`, title = insertions > 1 ? `${unit.insertName} ${i + 1}` : unit.insertName;
    const get = (d) => d[o] * 128 + d[o + 1];
    const types = INS.map((t) => [t[0] * 128 + t[1], t[2]]);
    out.push({
      key: `${section}Type`, label: `${title} Type`, offset: o, size: 2, min: 0, max: 0x3fff, section, group: 'Type', relayout: true, control: 'list', options: types, get, set: (d, v) => { d[o] = v >> 7; d[o + 1] = v & 127; },
      dynamic: (d) => (types.some(([v]) => v === get(d)) ? {} : { options: [...types, [get(d), `Type ${d[o]}/${d[o + 1]}`]] }),
      after: (d, v) => { const t = INS.find((x) => x[0] * 128 + x[1] === v); if (t) loadInsertion(i, t, d); },
      addr: [3, i, 0],
    }, { key: `${section}Part`, label: unit.insertPart.replace('#', i + 1), offset: o + 12, min: 0, max: 127, section, group: 'Type', addr: [3, i, 12], help: 'The part the effect works on.', ...partChoice(o + 12) });
    // parameters 1-10 are in two places that say the same; the unit takes a change only in the type's own one
    const isWide = (d) => !!wide && wide.includes(d[o]);
    for (const [k, two] of [...Array.from({ length: 16 }, (_, n) => [n, false]), ...(wide ? Array.from({ length: 10 }, (_, n) => [n, true]) : [])]) {
      const at = k > 9 ? o + TAIL_AT + k - 10 : two ? o + WIDE_AT + k * 2 : o + 2 + k;
      out.push({
        key: `${section}${two ? 'W' : 'P'}${k + 1}`, label: `${title} parameter ${k + 1}`, offset: at, size: two ? 2 : 1, min: 0, max: two ? 0x3fff : 127, section, group: 'Parameters', addr: [3, i, k > 9 ? 0x20 + k - 10 : two ? 0x30 + k * 2 : 2 + k],
        ...(two ? { get: (d) => d[at] * 128 + d[at + 1], set: (d, v) => { d[at] = v >> 7; d[at + 1] = v & 127; d[o + 2 + k] = v & 127; } }
          : wide && k < 10 ? { get: (d) => d[at], set: (d, v) => { d[at] = v; d[o + WIDE_AT + k * 2] = 0; d[o + WIDE_AT + k * 2 + 1] = v; } } : {}),
        dynamic: (d) => {
          const t = insType(i, d), s = t && ownFx('insertion', t, k);
          if (!s || (k < 10 && two !== isWide(d))) return { hidden: true };
          const { panel, free, ...rest } = s;
          return { ...rest, group: panel ? 'Parameters' : 'Not on the unit\'s screens', help: panel ? s.label : `${s.label}. ${NOT_SHOWN}` };
        },
      });
    }
    FX_CONTROL.forEach(([k, label], n) => out.push({ key: `${section}${k}`, label, offset: o + 13 + n, min: 0, max: 127, section, group: 'Controllers', format: signed, addr: [3, i, 13 + n], help: 'How far the controller moves the effect\'s main parameter.' }));
    return out;
  }
  const FREQ = [[4, 40], [14, 54], [14, 54], [14, 54], [28, 58]];
  const Q_FORM = { min: 1, max: 120, format: (v) => (v / 10).toFixed(1) };
  const gain = { min: 52, max: 76, format: (v) => `${signed(v)} dB` };
  const EQ_PARAMS = [
    { key: 'eqType', label: 'EQ Type', offset: EQ_AT, min: 0, max: 4, options: EQ_TYPES.map((t, v) => [v, t]), section: 'eq', group: 'EQ', addr: [2, 0x40, 0], after: (d, v) => loadEq(v, d), relayout: true, help: 'A type loads all five bands.' },
    ...[0, 1, 2, 3, 4].flatMap((b) => {
      const at = 1 + b * 4, more = { section: 'eq', group: `Band ${b + 1}` };
      return [
        { key: `eq${b}Gain`, label: `Band ${b + 1} Gain`, offset: EQ_AT + at, ...gain, ...more, addr: [2, 0x40, at] },
        { key: `eq${b}Freq`, label: `Band ${b + 1} Frequency`, offset: EQ_AT + at + 1, min: FREQ[b][0], max: FREQ[b][1], format: eqFreq, ...more, addr: [2, 0x40, at + 1] },
        { key: `eq${b}Q`, label: `Band ${b + 1} Q`, offset: EQ_AT + at + 2, ...Q_FORM, ...more, help: NOT_SHOWN, addr: [2, 0x40, at + 2] },
        // in Yamaha's XG format only bands 1 and 5 have a shape; the unit keeps 0 or 1 for the others too
        ...(b % 4 && !eqShapes ? [] : [{ key: `eq${b}Shape`, label: `Band ${b + 1} Shape`, offset: EQ_AT + at + 3, min: 0, max: 1, ...more, addr: [2, 0x40, at + 3], ...(b % 4 ? { options: [[0, '0'], [1, '1']], help: `Kept by the unit; Yamaha's XG format gives this band no shape. ${NOT_SHOWN}` } : { options: [[0, 'Shelving'], [1, 'Peaking']], help: NOT_SHOWN }) }]),
      ];
    }),
  ];
  const varPart = CORE.PARAMS.effects.find((p) => p.key === 'variationPart');
  const effects = [
    ...CORE.PARAMS.effects.map((p) => (p === varPart ? { ...p, ...partChoice(0x5b) } : p)),
    ...Array.from({ length: insertions }, (_, i) => insertParams(i)).flat(), ...EQ_PARAMS,
  ];

  // ---------------------------------------------------------------- start values (what differs from the core's)
  /** Put patches ("offset hex:bytes hex" by object) into data. */
  function patch(key, mode, d) {
    for (const s of (data.START?.[mode]?.[key] ?? '').split(' ').filter(Boolean)) { const [a, b] = s.split(':'); d.set(b.match(/../g).map((x) => parseInt(x, 16)), parseInt(a, 16)); }
    return d;
  }
  /** wideAsked: the two-byte copy of the one-byte insertion parameters, which such a unit does not tell. */
  function copyNarrow(d) {
    if (unit.wideAsked) for (let i = 0; i < insertions; i++) if (!wide.includes(d[insAt(i)])) for (let k = 0; k < 10; k++) d.set([0, d[insAt(i) + 2 + k]], insAt(i) + WIDE_AT + k * 2);
    return d;
  }
  /** Effects, parts and drum setups as a sound module mode starts. */
  function startOf(key, mode = MODE.XG) {
    const size = { effects: EFFECTS_ALL, parts: ALL_PARTS * PART_SIZE }[key];
    const d = size ? new Uint8Array(size) : CORE.INIT[key]();
    if (size) d.set(CORE.INIT[key]());
    patch(key, 'XG', d);
    if (mode === MODE.TG300 || mode === MODE.CM) patch(key, 'TG300', d);
    return key === 'effects' ? copyNarrow(d) : d;
  }

  // ---------------------------------------------------------------- parts
  // a low note limit set above the high one takes the high one along, and the other way round; a new channel switches the
  // portamento off
  const pushLimit = (at, a) => pushLimits && ((d, v) => { const other = a === 0x0f ? at + 1 : at - 1; if (a === 0x0f ? d[other] < v : d[other] > v) d[other] = v; }) || undefined;
  const xgParts = CORE.PARAMS.parts.map((p) => {
    const a = p.addr?.[2];
    if (a === 0) return { ...p, max: 64, help: `Notes kept for this part. The unit does not take a value that brings the sum of ${unit.reservePool ? 'parts 1-32, or of parts 33-64,' : 'all parts'} over 64.` };
    const other = partBlocks.find((b) => a >= b.at && a < b.at + b.size);
    if (other) return { ...p, addr: [other.addr[0], p.part, other.addr[1] + a - other.at] };
    if (a === 0x04) return { ...p, after: (d) => { d[p.offset - 4 + 0x67] = 0; } };
    return a === 0x0f || a === 0x10 ? { ...p, after: pushLimit(p.offset, a) } : p;
  });
  const HIDDEN = 'Not on the unit\'s screens';
  /** The programs of an A/D part: name, the volume, chorus and reverb send it brings, and the variation effect it loads (02 01 40 and
   *  70), which only A/D part 1 can have. */
  const AD_LOAD = data.AD_PROGRAMS;
  const adPrograms = (n) => AD_LOAD.filter((l) => !n || !l[4]).map(([name], v) => [v, `${n3(v + 1)} ${name}`]);
  const adProgram = (o, d) => { const l = AD_LOAD[d[o + 3]]; if (l) { d[o + 0x0b] = l[1]; d[o + 0x12] = l[2]; d[o + 0x13] = l[3]; } };
  const AD_BANK = { readOnly: true, help: 'The unit has only the programs of bank 0 here.' };
  const AD_LIST = [
    [0x03, 'Program', 'Input', { kind: 'adProgram', control: 'list' }],
    [0x00, 'Input Gain', 'Input', { options: [[0, 'Mic'], [1, 'Line']], help: NOT_SHOWN }],
    [0x04, 'Channel', 'Input', { options: CHANNELS, control: 'list', help: 'The MIDI channel whose controllers and program changes work on the A/D part.' }],
    [0x0b, 'Volume', 'Mix', {}], [0x0e, 'Pan', 'Mix', pan1], [0x13, 'Reverb Send', 'Mix', {}], [0x12, 'Chorus Send', 'Mix', {}], [0x14, 'Variation Send', 'Mix', { help: 'Used while the variation effect is in System mode.' }], [0x11, 'Dry Level', 'Mix', { help: 'Used while the variation effect is in System mode.' }],
    [0x59, 'AC1 Controller', 'Controllers', { ...CC, help: `The controller that works as AC1 on this part. ${NOT_SHOWN}` }], [0x60, 'AC2 Controller', 'Controllers', { ...CC, help: `The controller that works as AC2 on this part. ${NOT_SHOWN}` }],
    ...receive('Receive'),
    // kept and sent, as for the other parts, without a use for an audio input that anything of the unit shows
    [0x01, 'Bank MSB', HIDDEN, AD_BANK], [0x02, 'Bank LSB', HIDDEN, AD_BANK], [0x05, 'Mono/Poly', HIDDEN, { options: [[0, 'Mono'], [1, 'Poly']] }], [0x06, 'Key Assign', HIDDEN, { options: [[0, 'Single'], [1, 'Multi']] }], [0x07, 'Part Mode', HIDDEN, { max: 5 }],
    [0x08, 'Note Shift', HIDDEN, { min: 0x28, max: 0x58, format: semis }], [0x09, 'Detune', HIDDEN, { nibbles: 2, min: 0, max: 255, format: (v) => `${v > 128 ? '+' : ''}${((v - 128) / 10).toFixed(1)} Hz` }],
    [0x0c, 'Velocity Depth', HIDDEN, {}], [0x0d, 'Velocity Offset', HIDDEN, {}], [0x0f, 'Note Limit Low', HIDDEN, { format: noteText, control: 'list' }], [0x10, 'Note Limit High', HIDDEN, { format: noteText, control: 'list' }],
    ...tuning(HIDDEN), ...[...control('Channel After Touch', 0x4d), ...control('Poly After Touch', 0x53), ...control('AC1', 0x5a)].map(([a, l, , e]) => [a, l, HIDDEN, e]),
  ];
  const adParts = Array.from({ length: AD }, (_, n) => AD_LIST.filter(([a]) => !unit.adOnly || unit.adOnly.includes(a)).map(([a, label, group, extra]) => ({
    section: `ad${n + 1}`, ad: n, key: `ad${n + 1}_${a.toString(16).padStart(2, '0')}`, label, offset: adAt(n, a), min: 0, max: 127, group, addr: [0x10, n, a], ...extra,
    ...(a === 3 ? { options: adPrograms(n), max: adPrograms(n).length - 1, help: n ? 'Off, or a setting for the input: it brings its own volume and sends.' : 'Off, or a setting for the input: it brings its own volume and sends. From 006 on it also puts its own variation effect on this part.', after: (d) => adProgram(adAt(n), d) } : a === 0x0f || a === 0x10 ? { after: pushLimit(adAt(n, a), a) } : {}),
  }))).flat();
  const partLabel = (p) => (p < PARTS ? `Part ${p + 1}` : `A/D part ${p - PARTS + 1}`);

  // the drum page shows these as they are stored in the modes TG300 and C/M (their kits' own scale), as +/- in XG
  const RAW_DRUM = new Set(['Pitch Coarse', 'Cutoff Frequency', 'Resonance', 'EG Attack', 'EG Decay1', 'EG Decay2']);
  const drums = CORE.PARAMS.drums.map((p) => (RAW_DRUM.has(p.label) ? { ...p, dynamic: (_d, ctx) => (sounds(ctx) && !sounds(ctx).xg ? { format: String } : {}) } : p));

  // ---------------------------------------------------------------- system and settings
  const setting = (i, label, extra) => ({ key: `set${i}`, label, offset: SETTINGS_AT + i, min: 0, max: 1, group: unit.name, own: [0, 0, i < SETTINGS ? i : 0x10 + i - SETTINGS], ...extra });
  // In PFM the units with adStereo leave that request unanswered; those with pfmDeaf also those for the XG system block and Map, and
  // they take no change of them (all seen in their OS). The page does not show them in PFM, and nothing sends or saves them there.
  const PFM_SILENT = new Set([...(adStereo ? ['adStereo'] : []), ...(unit.pfmDeaf ? [...CORE.SYSTEM.map((p) => p.key), 'set12'] : [])]);
  const silentNow = (d, key) => d[MODE_AT] === MODE.PERFORM && PFM_SILENT.has(key);
  const SYSTEM = [
    { key: 'module', label: 'Sound module', offset: MODE_AT, min: 0, max: 3, options: modes, group: 'Sound module', readOnly: true, relayout: true, help: `The mode the ${unit.name} was in when it was read. Change it with the button Sound module.` },
    ...CORE.SYSTEM,
    setting(3, unit.rcvOn ?? 'RcvGMExcl', { ...SWITCH, help: `Take the messages XG System On and GM System On and the reset of the mode ${modes[1][1]}. The button Sound module needs it.` }), setting(4, 'RcvBankSel', { ...SWITCH, help: 'Take bank selects.' }),
    setting(0, 'Mute Lock', { ...SWITCH, help: 'On: a program change from outside leaves the mutes as they are.' }),
    setting(1, 'AD PartLock', { ...SWITCH, help: 'On: the unit takes no change of the A/D parts over MIDI, from this editor either.' }),
    setting(2, unit.eqLock ?? 'EQ Lock', { ...SWITCH, help: 'On: the unit takes no change of the EQ over MIDI, from this editor either.' }),
    setting(5, 'DumpIntrval', { options: [50, 100, 150, 200, 300].map((ms, v) => [v, `${ms} ms`]), help: `The pause between the messages of a dump. The answers to this editor wait as long; after a change the ${unit.name} may answer nothing for 4 seconds.` }),
    setting(8, 'Contrast', { max: 7, format: (v) => String(v + 1) }),
    setting(9, 'Thru Port', { options: Array.from({ length: 8 }, (_, v) => [v, String(v + 1)]), help: 'The port of the computer connection that is passed on at MIDI OUT.' }),
    ...settingsMore.map(([i, l, e], k) => ({ ...setting(i, l, e), offset: MORE_AT + k })),
    setting(6, 'Receive channel', { group: 'PFM', options: [...Array.from({ length: 16 }, (_, v) => [v, String(v + 1)]), ...(unit.perfAll === false ? [] : [[16, 'all']])], control: 'list', help: 'The MIDI channel in the sound module mode PFM.' }),
    setting(7, 'SysTran', { group: 'PFM', min: 0x28, max: 0x58, format: semis, help: 'Transposes the performances.' }),
    ...(adStereo ? [{ key: 'adStereo', label: 'A/D input', offset: STEREO_AT, min: 0, max: 1, group: unit.name, options: [[0, 'Mono'], [1, 'Stereo']], addr: [0x11, 0, 0], help: `Stereo: both inputs go to A/D part 1, and A/D part 2 has no use. The ${unit.name} has no screen for it; XG System On sets it back to Mono.` }] : []),
  ].map((p) => (PFM_SILENT.has(p.key) ? { ...p, dynamic: (d) => (silentNow(d, p.key) ? { hidden: true } : {}) } : p));
  /** Whether the unit takes the messages that change its sound module (RcvGMExcl). */
  const takesModes = (system) => !system || !!system[SETTINGS_AT + 3];
  /** Whether the settings AD PartLock and EQ Lock are on. */
  const locks = (system) => ({ ad: !!system?.[SETTINGS_AT + 1], eq: !!system?.[SETTINGS_AT + 2] });
  const systemInit = () => Uint8Array.from([...CORE.systemInit(), MODE.XG, ...data.SETTINGS, ...(adStereo ? [0] : [])]);
  const systemMessages = (d, ctx) => [
    ...(silentNow(d, 'volume') ? [] : CORE.objectMessages('system', d.subarray(0, 7), ctx)), ownBulk(ctx, [0, 0, 0], Array.from(d.subarray(SETTINGS_AT, SETTINGS_AT + SETTINGS))),
    ...MORE_ADDR.map((a, i) => (silentNow(d, `set${settingsMore[i][0]}`) ? null : ownSet(ctx, [0, 0, a], [d[MORE_AT + i]]))).filter(Boolean), ...(adStereo && !silentNow(d, 'adStereo') ? [xgSet(ctx, [0x11, 0, 0], [d[STEREO_AT]])] : []),
  ];
  /** Put system messages (both models) into the data; { data, count }. */
  function applySystem(msgs, base) {
    const d = Uint8Array.from(base);
    let count = 0;
    for (const raw of msgs) {
      const x = parseXg(raw), o = parseOwn(raw);
      if (x && isStereo(x.addr)) { d[STEREO_AT] = x.data[0] ? 1 : 0; count++; continue; }
      const at = x && placeOf(x.addr)?.key === 'system' ? x.addr[2] : o && !o.addr[0] && !o.addr[1] ? (o.addr[2] < SETTINGS ? SETTINGS_AT + o.addr[2] : MORE_ADDR.includes(o.addr[2]) ? MORE_AT + MORE_ADDR.indexOf(o.addr[2]) : -1) : -1;
      if (at < 0) continue;
      const end = at < MODE_AT ? MODE_AT : at < SETTINGS_AT + SETTINGS ? SETTINGS_AT + SETTINGS : STEREO_AT;
      (x ?? o).data.forEach((v, i) => { if (at + i < end) d[at + i] = v & 127; });
      count++;
    }
    return { data: d, count };
  }

  // ---------------------------------------------------------------- messages
  /** The core's, and what a type sent alone brings along (insertion effects, EQ). */
  function applyMessages(key, msgs, base, opts) {
    if (key !== 'effects') return CORE.applyMessages(key, msgs, base, opts);
    let d = Uint8Array.from(base), count = 0;
    for (const raw of msgs) {
      const r = CORE.applyMessages(key, [raw], d, opts);
      if (!r.count) continue;
      count++; d = r.data;
      const m = parseXg(raw);
      if (m.bulk || m.addr[2]) continue;
      if (m.addr[0] === 2 && m.addr[1] === 0x40) loadEq(m.data[0], d);
      if (m.addr[0] === 3) { const t = insType(m.addr[1], d); if (t) loadInsertion(m.addr[1], t, d); }
    }
    return { data: copyNarrow(d), count };
  }
  /** All element reserves at 0, before the parts are sent: the unit does not take one that brings the sum with the parts it still
   *  holds over 64, not even in a bulk. */
  const freeReserves = (ctx) => Array.from({ length: PARTS }, (_, p) => xgSet(ctx, [8, p, 0], [0]));
  /** An object as bulk dumps, as the unit takes them in its present mode. */
  function objectMessages(key, d, ctx) {
    if (key === 'system') return systemMessages(d, ctx);
    if (key === 'effects' && unit.eqTypeLast) {
      const isEq = (m) => m[6] === 2 && m[7] === 0x40;
      return CORE.objectMessages(key, d, ctx).flatMap((m) => (isEq(m) ? [xgBulk(ctx, [2, 0x40, 0], [d[EQ_AT]]), xgBulk(ctx, [2, 0x40, 1], Array.from(d.subarray(EQ_AT + 1, EQ_AT + 21)))] : [m]));
    }
    if (key === 'effects' && unit.insTailApart) {
      const late = (m) => m[6] === 3 && !m[8] && wide.includes(d[insAt(m[7])]);
      return CORE.objectMessages(key, d, ctx).flatMap((m) => (late(m) ? [m, xgBulk(ctx, [3, m[7], 12], Array.from(d.subarray(insAt(m[7]) + 12, insAt(m[7]) + 18)))] : [m]));
    }
    if (key !== 'parts') return CORE.objectMessages(key, d, ctx);
    const e = Uint8Array.from(d);
    // C/M: a pan goes out mirrored (what is sent as left is kept as right)
    if (modeOf(ctx) === MODE.CM) for (let p = 0; p < PARTS; p++) { const at = p * PART_SIZE + 0x0e; e[at] = e[at] ? 128 - e[at] : 127; }
    return [...freeReserves(ctx), ...CORE.objectMessages(key, e, ctx)];
  }
  /** The message(s) for one changed parameter (its value already in d). */
  function sendParam(p, v, d, ctx) {
    // a program of A/D part 1 can bring a variation effect: it is asked for
    if (p.kind === 'adProgram') return [xgSet(ctx, p.addr, [d[p.offset]]), ...(AD_LOAD[d[p.offset]]?.[4] ? [xgRequest(ctx, [2, 1, 0x40]), xgRequest(ctx, [2, 1, 0x70])] : [])];
    if (p.own) return ownSet(ctx, p.own, [d[p.offset]]);
    if (p.ad !== undefined && p.nibbles) return [0, 1].map((i) => xgSet(ctx, [0x10, p.ad, p.addr[2] + i], [d[p.offset + i]])); // an A/D part takes the halves one by one
    if (p.part !== undefined && modeOf(ctx) === MODE.CM) {
      const o = p.part * PART_SIZE;
      if (p.kind === 'voice') return [xgSet(ctx, [8, p.part, 3], [d[o + 3]]), xgRequest(ctx, [8, p.part, 0])]; // only the program counts
      if (p.addr[2] === 0x0e) return xgSet(ctx, p.addr, [v ? 128 - v : 127]);
    }
    return CORE.sendParam(p, v, d, ctx);
  }
  /** A drum setup has one kit: the parts in the mode of part p (drumS1 to drumS4) all get its kit. */
  function shareKit(d, p) {
    const o = p * PART_SIZE;
    if (p >= PARTS || d[o + 7] < 2) return;
    for (let q = 0; q < PARTS; q++) if (d[q * PART_SIZE + 7] === d[o + 7]) d.set(d.slice(o + 1, o + 4), q * PART_SIZE + 1);
  }
  /** The mode a set of parts belongs to, from what the unit answered for them (list: the ones read). */
  function moduleOfParts(parts, last = MODE.XG, list = Array.from({ length: PARTS }, (_, p) => p)) {
    const g = (p, a) => parts[p * PART_SIZE + a];
    if (unit.kitBank127) {
      // the kits have the XG's bank in the other mode too; what tells them apart is how a mode change leaves part 10
      const known = last === MODE.PERFORM ? MODE.XG : last;
      if (list.some((p) => g(p, 7) > 0 && g(p, 1) < 126)) return MODE.TG300;
      if (!list.includes(9) || !g(9, 7)) return known;
      return !g(9, 0) && g(9, 6) ? MODE.XG : g(9, 0) && !g(9, 6) ? MODE.TG300 : known;
    }
    const kits = list.filter((p) => g(p, 7) > 0);
    if (kits.some((p) => g(p, 1) > 125)) return MODE.XG;
    const normal = list.filter((p) => !g(p, 7));
    if (hasCM && normal.length && normal.every((p) => g(p, 1) > 125)) return MODE.CM;
    if (kits.length) return MODE.TG300;
    return last === MODE.PERFORM ? MODE.XG : last;
  }

  return {
    ...core, ...CORE, unit, SWITCH, MODE, MODES: modes, CHANNEL_COUNT: PARTS, OWN, ownSet, ownRequest, ownAsk, ownBulk, isOwn, parseOwn, XG_ON, moduleMessages: (mode, ctx) => moduleMessages(mode, ctx, modes, unit.keysFromPfm), modeName: (m) => modes.find(([v]) => v === m)?.[1] ?? '', isModuleChange,
    ALL_PARTS, AD, adAt, SYSTEM_SIZE, STEREO_AT, adStereo, MORE_AT, MORE_ADDR, SETTINGS_AT, EFFECTS_ALL, EQ_AT, EQ_LOAD, EQ_TYPES, INSERTIONS: insertions, WIDE_AT, insAt, insType, loadInsertion, loadEq, adProgram, adPrograms, AD_LOAD, valueSpec, eqFreq,
    PARAMS: { ...CORE.PARAMS, system: SYSTEM, effects, parts: [...xgParts, ...adParts], drums },
    INIT: { system: systemInit, effects: () => startOf('effects'), parts: () => startOf('parts'), drums: () => startOf('drums') },
    startOf, systemInit, effectsInit: () => startOf('effects'), partsInit: () => startOf('parts'), drumsInit: () => startOf('drums'),
    PFM_SILENT, locks, takesModes, RCV_ON: unit.rcvOn ?? 'RcvGMExcl', modeOf, isBasic, basicVoices, sounds, kitOf, noteText, partLabel, systemMessages, applySystem, applyMessages, freeReserves, objectMessages, sendParam, shareKit, moduleOfParts, placeOf, typeOf, loadType,
  };
}
