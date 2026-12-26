// The Roland XV family's parameters by block: the rows of roland-xv-fw.js (ranges, first values and value texts of each
// unit) with a label, a card and the control they need. Used by roland-xv.js.

import { TEXTS, BLOCKS, DIFFS, MFX_TYPES, CHORUS_TYPES, REVERB_TYPES, FX_UNITS, WAVES } from './roland-xv-fw.js';
import { SRJV80_BOARDS } from './roland-srjv80.js';

const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
export const num3 = (n) => String(n).padStart(3, '0');
const plus = (v) => (v > 0 ? `+${v}` : String(v));
const KEYS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
export const noteName = (v) => `${KEYS[v % 12]}${Math.floor(v / 12) - 1}`;

/**
 * A unit of another family that has these blocks (the SD-90 and SD-80): {rows: {block: rows}, cards: {block: (i) => card or undefined},
 * fx: {kind: {[type]: {name?, p?}}}, waves: {id, names}}; what is not given is the XV-5050's. A unit with effects of its own gives
 * types: {kind: [{name, dest?, p}]} (all of them, by number) and shape: {kind: what differs from FX}; fxBlocks: {block: kind} for effect
 * blocks under other names.
 */
const UNITS = new Map();
export const addUnit = (model, unit) => { UNITS.set(model, unit); };

/** Rows of a block on one unit. */
export function rowsOf(model, key) {
  const own = UNITS.get(model)?.rows?.[key];
  if (own) return own;
  const d = DIFFS[model]?.[key];
  return Array.isArray(d) ? d : d ? BLOCKS[key].map((r, i) => d[i] ?? r) : BLOCKS[key];
}

/** How a list shows: choices as a list, amounts (levels, notes, times, pans) as a text on a knob. */
function listLook(list, min) {
  const amount = list.length > 18 && (list[0] === 'REAL' || !/^(OFF|PERFORM|[A-Z]{3,}|-|1\/ 4)$/.test(list[0])) && list.filter((s) => /^([-+LRDA]?\d|[A-G][#b]?-?\d)/.test(s)).length > list.length * 0.6;
  return amount ? { format: (v) => list[v - min] ?? String(v) } : { options: list.map((s, i) => [min + i, s]) };
}
/** Control and texts of a row's look (an array: a list of its own, or [value, text] pairs). bias: what 0 is stored as (64 for signed bytes, 0 in effect parameters). */
export function lookOf(look, min, bias = 64) {
  if (typeof look === 'number') return listLook(TEXTS[look], min);
  if (Array.isArray(look)) return Array.isArray(look[0]) ? { options: look } : listLook(look, min);
  const unit = look.slice(2);
  if (look[0] === 'n') return unit ? { format: (v) => `${v}${unit}` } : {};
  return look[0] === '+' ? { format: (v) => `${plus(v - bias)}${unit}` } : {};
}

// ------------------------------------------------------------------ wave groups and waves
export const SRJV_TITLES = { 1: 'Pop', 2: 'Orchestral', 3: 'Piano', 4: 'Vintage Synth', 5: 'World', 6: 'Dance', 7: 'Super Sound Set', 8: 'Keyboards of the 60s & 70s', 9: 'Session', 10: 'Bass & Drum', 11: 'Techno', 12: 'Hip Hop', 13: 'Vocal', 14: 'Asia', 15: 'Special FX', 16: 'Orchestral II', 17: 'Country', 18: 'Latin', 19: 'House', 97: 'Experience III', 98: 'Experience II', 99: 'Experience' };
export const SRX_TITLES = { 1: 'Dynamic Drum Kits', 2: 'Concert Piano', 3: 'Studio', 4: 'Symphonique Strings', 5: 'Supreme Dance', 6: 'Complete Orchestra', 7: 'Ultimate Keys', 8: 'Platinum Trax', 9: 'World Collection', 10: 'Big Brass Ensemble', 11: 'Complete Piano', 12: 'Classic EPs' };
const two = (n) => String(n).padStart(2, '0');
export const boardLabel = (id) => `SR-JV80-${two(id)}${SRJV_TITLES[id] ? ` ${SRJV_TITLES[id]}` : ''}`;
export const srxLabel = (id) => `SRX-${two(id)}${SRX_TITLES[id] ? ` ${SRX_TITLES[id]}` : ''}`;

const numberOptions = (n, name) => [[0, 'OFF'], ...range(n, (i) => [i + 1, `${num3(i + 1)}${name(i) ? ` ${name(i)}` : ''}`])];
const INT_LIST = numberOptions(WAVES.length, (i) => WAVES[i]);
const lists = new Map();
/** The waves of a group as a list with their names, or null when the names are not known. */
export function waveList(type, id) {
  if (type === 0) return INT_LIST;
  const names = type === 1 ? SRJV80_BOARDS[id]?.waves : null;
  if (!names) return null;
  if (!lists.has(id)) lists.set(id, numberOptions(names.length, (i) => names[i]));
  return lists.get(id);
}
export const waveName = (type, id, n) => (n ? (type === 0 ? WAVES : type === 1 ? SRJV80_BOARDS[id]?.waves : null)?.[n - 1] ?? null : null);

const withNow = (list, v, label) => (list.some(([x]) => x === v) ? list : [...list, [v, label(v)]]);

/**
 * Wave group type, group ID and wave L / R of a tone or a rhythm key's wave: parameters at a known distance from each other.
 * caps: {jv80, samples}: what the unit can hold; {rom: {id, names}}: it has a wave ROM of its own under this group ID and nothing else.
 */
export const waveParams = (caps) => ({
  type: (label) => ({ label, relayout: true, wave: 'type', dynamic: (d, _c, p) => ({ options: withNow([[0, 'INT'], ...(caps.jv80 ? [[1, 'SR-JV80']] : []), ...(caps.rom ? [] : [[2, 'SRX']]), ...(caps.samples ? [[3, 'SAMPLE']] : [])], d[p.offset], (v) => `${TEXTS[p.list][v]} (not on this unit)`) }) }),
  id: (label) => ({
    label, relayout: true, wave: 'id',
    dynamic: (d, _c, p) => {
      const type = d[p.offset - 1];
      const now = p.read(d);
      if (type === 0) return { options: withNow([[caps.rom?.id ?? 1, 'INT']], now, (v) => `ID ${v}`) };
      if (type === 1) return { options: withNow(Object.keys(SRJV_TITLES).map((k) => [Number(k), boardLabel(k)]), now, (v) => boardLabel(v)) };
      if (type === 2) return { options: withNow(Object.keys(SRX_TITLES).map((k) => [Number(k), srxLabel(k)]), now, (v) => srxLabel(v)) };
      return { options: withNow([[1, 'USER']], now, (v) => `ID ${v}`) }; // the XV-5080 has one place for samples, number 1
    },
  }),
  wave: (label, back) => ({
    label, wave: 'number',
    dynamic: (d, _c, p) => {
      const type = d[p.offset - back - 1];
      const id = readN(d, p.offset - back);
      const list = !caps.rom ? waveList(type, id) : type === 0 && id === caps.rom.id ? (caps.rom.list ??= numberOptions(caps.rom.names.length, (i) => caps.rom.names[i])) : null;
      const now = p.read(d);
      return list ? { options: withNow(list, now, (v) => String(v)) } : { input: 'number', format: (v) => (v ? String(v) : 'OFF') };
    },
  }),
});
export const readN = (d, o) => (d[o] << 12) | (d[o + 1] << 8) | (d[o + 2] << 4) | d[o + 3];

// ------------------------------------------------------------------ effects
export const FX = {
  mfx: { name: 'MFX', first: 17, params: 32, place: 7, control: 13 },
  chorus: { name: 'Chorus', first: 4, params: 12, place: 3 },
  reverb: { name: 'Reverb', first: 3, params: 20, place: 3 },
};
/** How the block of an effect is laid out on a unit. */
export const fxShape = (model, kind) => ({ ...FX[kind], ...UNITS.get(model)?.shape?.[kind] });
const SHARED = { mfx: MFX_TYPES, chorus: CHORUS_TYPES, reverb: REVERB_TYPES };
const made = new Map();
/**
 * The effect types of a unit by its own numbers: [{name, from: the same type's number on the XV-5050, dest, p}]. The XV-3080 and XV-88
 * number the multi-effects from 71 on themselves.
 */
export function fxTypes(model, kind) {
  const id = `${model} ${kind}`;
  if (!made.has(id)) {
    const own = FX_UNITS[model]?.[kind];
    const all = UNITS.get(model)?.types?.[kind];
    made.set(id, all ? all.map((t, i) => ({ ...t, from: i })) : own ? own.map(([from, name, dest, other]) => ({
      name, from, ...(dest === null ? {} : { dest }),
      p: SHARED[kind][from].p.map((x, i) => (other[i] ? [x[0], x[1], other[i][0], other[i][1], other[i][2], other[i][3]] : x)),
    })) : SHARED[kind].map((t, i) => ({ ...t, ...UNITS.get(model)?.fx?.[kind]?.[i], from: i })));
  }
  return made.get(id);
}
/** A type of one unit on another: its number there, or 0 (off) when that unit does not have it. */
export const fxMove = (kind, type, from, to) => {
  const same = fxTypes(from, kind)[type]?.from;
  return same === undefined ? 0 : Math.max(0, fxTypes(to, kind).findIndex((t) => t.from === same));
};
const ZERO = 32768; // effect parameters: 32768 + value in four nibbles
const slotOf = (fx, place) => (place - fx.place) / 4;
/** Parameter i (0..) of an effect type: [place, name, min, max, first value, look, [slot, value]: counts only while that slot has this value] or undefined. */
export const fxParam = (model, kind, type, i) => { const fx = fxShape(model, kind); return fxTypes(model, kind)[type]?.p.find((x) => slotOf(fx, x[0]) === i); };
/** The bytes of all the parameters of an effect with a type's first values. */
export function fxFirst(model, kind, type) {
  const fx = fxShape(model, kind);
  return range(fx.params, (i) => { const v = ZERO + (fxParam(model, kind, type, i)?.[4] ?? 0); return [v >> 12, (v >> 8) & 15, (v >> 4) & 15, v & 15]; }).flat();
}
/** Amp Presence (guitar amp simulator) counts below 0 with the amp type MATCH DRIVE. */
const matchDrive = (d, p, first) => readN(d, p.typeOffset + first + 4) - ZERO === 2;
/** Effect parameter i of a block whose type byte is at typeOffset. */
const fxRow = (model, kind, i) => ({
  label: `${fxShape(model, kind).name} parameter ${i + 1}`, bias: ZERO, fxSlot: i,
  dynamic: (d, _c, p) => {
    const x = fxParam(model, kind, d[p.typeOffset], i);
    if (!x || (x[6] && readN(d, p.typeOffset + fxShape(model, kind).first + x[6][0] * 4) - ZERO !== x[6][1])) return { hidden: true };
    const look = x[1] === 'Amp Presence' && matchDrive(d, p, fxShape(model, kind).first) ? { format: (v) => (v ? `-${v}` : '0') } : lookOf(x[5], x[2], 0);
    return { label: x[1], min: x[2], max: x[3], ...look, ...(look.options ? { options: withNow(look.options, p.read(d), (v) => String(v)) } : {}) };
  },
});

// ------------------------------------------------------------------ labels and cards
const env = (n, a, levels) => [...range(4, (i) => `${n}-env time ${i + 1}`), ...levels.map((l) => `${n}-env level ${l}`)].slice(a);
const ctl = (n) => [`Ctrl ${n} source`, ...range(4, (i) => [`Ctrl ${n} dest ${i + 1}`, `Ctrl ${n} sens ${i + 1}`]).flat()];
const lfo = (n) => ['waveform', 'rate', 'offset', 'rate detune', 'delay time', 'delay keyfollow', 'fade mode', 'fade time', 'key trigger', 'pitch depth', 'filter depth', 'level depth', 'pan depth'].map((x) => `LFO${n} ${x}`);
const SENDS = ['Chorus send (MFX)', 'Reverb send (MFX)', 'Chorus send (not MFX)', 'Reverb send (not MFX)'];
export const NAME12 = range(12, (i) => `Name ${i + 1}`);
const PITCH_ENV = ['P-env depth', 'P-env velocity sens', 'P-env velocity time 1', 'P-env velocity time 4'];
const FILTER = ['Filter type', 'Cutoff frequency'];

export const LABELS = {
  system: ['Sound mode', 'Master tune', 'Master key shift', 'Master level', 'Scale tune switch', 'Patch remain', 'Mix/Parallel', 'MFX switch', 'Chorus switch', 'Reverb switch',
    'Performance control channel', 'Performance bank MSB', 'Performance bank LSB', 'Performance program', 'Patch receive channel', 'Patch bank MSB', 'Patch bank LSB', 'Patch program',
    'Clock source', 'System tempo', 'System control 1 source', 'System control 2 source', 'System control 3 source', 'System control 4 source', 'Receive program change', 'Receive bank select'],
  patch: [...NAME12, 'Category', 'Tone type', 'Patch level', 'Patch pan', 'Patch priority', 'Coarse tune', 'Fine tune', 'Octave shift', 'Stretch tune depth', 'Analog feel', 'Key assign mode', 'Legato switch', 'Legato retrigger',
    'Portamento switch', 'Portamento mode', 'Portamento type', 'Portamento start', 'Portamento time', 'Clock source', 'Tempo', 'One shot mode', 'Cutoff offset', 'Resonance offset', 'Attack offset', 'Release offset', 'Velocity sens offset',
    'Output assign', 'TMT control switch', 'Bend range up', 'Bend range down', ...ctl(1), ...ctl(2), ...ctl(3), ...ctl(4)],
  tmt: ['Structure type 1 & 2', 'Booster 1 & 2', 'Structure type 3 & 4', 'Booster 3 & 4', 'TMT velocity control',
    ...[1, 2, 3, 4].flatMap((t) => ['switch', 'key range lower', 'key range upper', 'key fade lower', 'key fade upper', 'velocity range lower', 'velocity range upper', 'velocity fade lower', 'velocity fade upper'].map((x) => `Tone ${t} ${x}`))],
  tone: ['Tone level', 'Coarse tune', 'Fine tune', 'Random pitch depth', 'Tone pan', 'Pan keyfollow', 'Random pan depth', 'Alternate pan depth', 'Envelope mode', 'Delay mode', 'Delay time', 'Dry send level', ...SENDS, 'Output assign',
    'Receive bender', 'Receive expression', 'Receive hold-1', 'Receive pan mode', 'Redamper switch', ...[1, 2, 3, 4].flatMap((c) => range(4, (i) => `Ctrl ${c} switch ${i + 1}`)),
    'Wave group type', 'Wave group ID', 'Wave number L (mono)', 'Wave number R', 'Wave gain', 'FXM switch', 'FXM color', 'FXM depth', 'Wave tempo sync', 'Pitch keyfollow',
    ...PITCH_ENV, 'P-env time keyfollow', ...env('P', 0, [0, 1, 2, 3, 4]),
    ...FILTER, 'Cutoff keyfollow', 'Cutoff velocity curve', 'Cutoff velocity sens', 'Resonance', 'Resonance velocity sens', 'F-env depth', 'F-env velocity curve', 'F-env velocity sens', 'F-env velocity time 1', 'F-env velocity time 4', 'F-env time keyfollow', ...env('F', 0, [0, 1, 2, 3, 4]),
    'Bias level', 'Bias position', 'Bias direction', 'A-env velocity curve', 'A-env velocity sens', 'A-env velocity time 1', 'A-env velocity time 4', 'A-env time keyfollow', ...env('A', 0, [1, 2, 3]), ...lfo(1), ...lfo(2)],
  key: [...NAME12, 'Assign type', 'Mute group', 'Key level', 'Coarse tune', 'Fine tune', 'Random pitch depth', 'Key pan', 'Random pan depth', 'Alternate pan depth', 'Envelope mode', 'Dry send level', ...SENDS, 'Output assign',
    'Bend range', 'Receive expression', 'Receive hold-1', 'Receive pan mode', 'Wave velocity control',
    ...[1, 2, 3, 4].flatMap((w) => ['switch', 'group type', 'group ID', 'number L (mono)', 'number R', 'gain', 'FXM switch', 'FXM color', 'FXM depth', 'tempo sync', 'coarse tune', 'fine tune', 'pan', 'random pan', 'alternate pan', 'level', 'velocity range lower', 'velocity range upper', 'velocity fade lower', 'velocity fade upper'].map((x) => `Wave ${w} ${x}`)),
    ...PITCH_ENV, ...env('P', 0, [0, 1, 2, 3, 4]), ...FILTER, 'Cutoff velocity curve', 'Cutoff velocity sens', 'Resonance', 'Resonance velocity sens', 'F-env depth', 'F-env velocity curve', 'F-env velocity sens', 'F-env velocity time 1', 'F-env velocity time 4', ...env('F', 0, [0, 1, 2, 3, 4]),
    'A-env velocity curve', 'A-env velocity sens', 'A-env velocity time 1', 'A-env velocity time 4', ...env('A', 0, [1, 2, 3])],
  rhythm: [...NAME12, 'Rhythm level', 'Clock source', 'Tempo', 'One shot mode', 'Output assign'],
  perform: [...NAME12, 'Solo part', 'MFX control channel', 'MFX control MIDI 1', 'MFX control MIDI 2', ...range(32, (i) => `Voice reserve ${i + 1}`), 'MFX 1 source', 'MFX 2 source', 'MFX 3 source', 'Chorus source', 'Reverb source'],
  part: ['Receive channel', 'Receive switch', 'Receive MIDI 1', 'Receive MIDI 2', 'Bank MSB', 'Bank LSB', 'Program', 'Part level', 'Part pan', 'Coarse tune', 'Fine tune', 'Mono/poly', 'Legato switch', 'Pitch bend range', 'Portamento switch', 'Portamento time',
    'Cutoff offset', 'Resonance offset', 'Attack time offset', 'Release time offset', 'Octave shift', 'Velocity sens offset', 'Key range lower', 'Key range upper', 'Key fade lower', 'Key fade upper', 'Mute', 'Dry send level', 'Chorus send level', 'Reverb send level', 'Output assign', 'Output MFX select'],
  split: ['Partial number', 'Assign type', 'Mute group', 'Dry send level', ...SENDS, 'Output assign'],
  pMfx: ['MFX type', 'MFX dry send', 'MFX chorus send', 'MFX reverb send', 'MFX output assign', ...[1, 2, 3, 4].flatMap((n) => [`MFX control ${n} source`, `MFX control ${n} sens`]), ...[1, 2, 3, 4].map((n) => `MFX control ${n} destination`)],
  pChorus: ['Chorus type', 'Chorus level', 'Chorus output assign', 'Chorus output select'],
  pReverb: ['Reverb type', 'Reverb level', 'Reverb output assign'],
};
const CC = / \((CC|RPN|MONO).*\)$/;
export const labelOf = (block, i, row) => LABELS[block]?.[i] ?? row[0].replace(CC, '');

const cards = (list) => (i) => list.find(([to]) => i < to)[1];
export const CARDS = {
  patch: cards([[12, 'Name'], [22, 'Common'], [30, 'Key assign and portamento'], [33, 'Common'], [38, 'Offsets'], [40, 'Common'], [42, 'Key assign and portamento'], [51, 'Controller 1'], [60, 'Controller 2'], [69, 'Controller 3'], [78, 'Controller 4']]),
  tmt: cards([[5, 'Structure'], [14, 'Tone 1'], [23, 'Tone 2'], [32, 'Tone 3'], [41, 'Tone 4']]),
  tone: cards([[1, 'Amplifier'], [4, 'Pitch'], [8, 'Pan'], [11, 'Wave'], [17, 'Output'], [22, 'MIDI and controllers'], [38, 'MIDI and controllers'], [47, 'Wave'], [62, 'Pitch'], [84, 'Filter'], [99, 'Amplifier'], [112, 'LFO 1'], [125, 'LFO 2']]),
  key: cards([[12, 'Name'], [15, 'Key'], [18, 'Pitch'], [21, 'Key'], [22, 'Key'], [28, 'Output'], [33, 'Key'], [53, 'Wave 1'], [73, 'Wave 2'], [93, 'Wave 3'], [113, 'Wave 4'], [126, 'Pitch'], [146, 'Filter'], [157, 'Amplifier']]),
  rhythm: cards([[12, 'Name'], [17, 'Common']]),
  perform: cards([[12, 'Name'], [16, 'Common'], [48, 'Voice reserve'], [53, 'Effect sources']]),
  part: cards([[4, 'MIDI'], [7, 'Patch'], [9, 'Level and output'], [22, 'Tone'], [26, 'Key range'], [27, 'MIDI'], [32, 'Level and output']]),
  system: cards([[4, 'Mode and tuning'], [6, 'Mode and tuning'], [10, 'Effects'], [14, 'Performance'], [18, 'Patch'], [20, 'Clock'], [24, 'System controllers'], [26, 'MIDI']]),
};

/** Parameters of the plain rows of a block: [{label, group, offset (in the block), bytes, min, max, default, ...control}]. */
export function blockParams(model, block, { group, caps }) {
  const rows = rowsOf(model, block);
  const kind = UNITS.get(model)?.fxBlocks?.[block] ?? { pMfx: 'mfx', pChorus: 'chorus', pReverb: 'reverb', pInput: 'input' }[block];
  const fx = kind && fxShape(model, kind);
  const W = caps.wave ?? waveParams(caps);
  let offset = 0;
  return rows.map((row, i) => {
    const [, bytes, min, max, def, look] = row;
    const label = labelOf(block, i, row);
    const at = offset;
    offset += bytes;
    const p = { block, index: i, label, offset: at, min, max, default: def, group: group ?? UNITS.get(model)?.cards?.[block]?.(i) ?? CARDS[block]?.(i) ?? 'Settings', ...(bytes > 1 ? { nibbles: bytes } : {}), ...(typeof look === 'number' ? { list: look } : {}) };
    if (/^Name \d/.test(label)) return { ...p, label, kind: 'char', hidden: true };
    if (fx && at >= fx.first) return { ...p, ...fxRow(model, kind, (at - fx.first) / 4), min: min - ZERO, max: max - ZERO, default: 0 };
    if (look === 'x') return { ...p, hidden: true }; // reserved
    if (/ type$/.test(label) && fx) return { ...p, options: fxTypes(model, kind).map((t, v) => [v, t.name]).filter(([v]) => v >= min), max: Math.min(max, fxTypes(model, kind).length - 1), relayout: true, fx: kind, help: 'A new type starts with its own first values.' };
    if (fx && /control \d destination/.test(label)) {
      return { ...p, dynamic: (d, _c, q) => { const dest = fxTypes(model, 'mfx')[d[q.typeOffset]]?.dest; const l = (Array.isArray(dest) ? dest : TEXTS[dest]) ?? ['OFF']; return { options: withNow(l.map((s, k) => [k, s]), d[q.offset], (v) => `Parameter ${v}`) }; } };
    }
    if (/group type$/.test(label)) return { ...p, ...W.type(label) };
    if (/group ID$/.test(label)) return { ...p, ...W.id(label) };
    if (/number L/.test(label)) return { ...p, ...W.wave(label, 4) };
    if (/number R$/.test(label)) return { ...p, ...W.wave(label, 8) };
    if (block === 'key' && label === 'Coarse tune') return { ...p, format: noteName, help: 'The pitch the wave plays at: C4 is its own.' };
    if (/^Category$/.test(label)) return { ...p, ...lookOf(look, min), max: (Array.isArray(look) ? look : TEXTS[look]).length - 1 };
    if (/ (MSB|LSB)( \(CC.*)?$/.test(label) && max < 128) return { ...p, input: 'number' };
    return { ...p, ...(look === 'raw' ? {} : lookOf(look, min)) };
  });
}
