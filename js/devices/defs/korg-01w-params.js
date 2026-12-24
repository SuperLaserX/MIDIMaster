// Korg 01/W family: every parameter of programs, combinations, songs, drum kits and global settings, with the place on the unit's
// display that names it in a change (`no`: page, line, place) and its display texts. The records have the 03R/W's layout; the five
// bytes that it keeps empty hold the wave shaping here.

import { programList } from '../generic/program-list.js';
import { charRange } from '../generic/namefield.js';
import { noteName } from '../../core/music.js';
import * as A from './korg-ai2-params.js';
import * as F from './korg-ai2-fx.js';
import { SIZE, place as at } from './korg-01w-codec.js';
import { SLOWEST } from './korg-01w-sequence.js';
import { MULTISOUNDS, DRUM_SOUNDS, PRO_DRUMS, SHAPES, EFFECTS, FX_DEFAULTS, FX_PLACES } from './korg-01w-data.js';

const { list, named, signed, three, kept, range, DIS_ENA, OFF_ON } = A;
export const { COMBI_FX, KIT_COUNT, KIT_KEYS, kitAt, PROGRAM_SECTIONS, FX_GROUPS, partSections, isDrums } = A;

export const PROGRAM_FX = 143, SONG_FX = 48;
export const OSC2 = 51;
export const PROGRAMS = 200;
export const DEMO_PAN = [3, 5, 7];
export const KITS = ['Bank A: Drum Kit 1', 'Bank A: Drum Kit 2', 'Bank B: Drum Kit 1', 'Bank B: Drum Kit 2'];
/** Timbres and tracks: 11 bytes each. */
export const LAYOUT = { combi: { at: 40, parts: 8, name: 'Timbre', fx: COMBI_FX }, song: { at: 77, parts: 16, name: 'Track', fx: SONG_FX } };
export const partAt = (L, t) => L.at + 11 * t;

// ------------------------------------------------------------------ names
const chars = charRange(32, 126);
export const nameField = (from, more = {}) => ({ ...A.nameField(), chars, get: (d) => String.fromCharCode(...d.slice(from, from + 10)).replace(/[^\x20-\x7e]/g, ' ').trimEnd(), set: (d, t) => { for (let i = 0; i < 10; i++) d[from + i] = t.charCodeAt(i) || 32; return d; }, ...more });
export const panText = (v) => ['A', '9:1', '8:2', '7:3', '6:4', '5:5', '4:6', '3:7', '2:8', '1:9', 'B', 'C', 'C+D', 'D', 'ALL', 'PRG'][v] ?? '?';
const PAN = list(15, (i) => [i, panText(i)]);
const PART_PAN = list(16, (i) => [i, panText(i)]);
const PAN_HELP = 'A and B: outputs 1 and 2 with the place between them; C, D, C+D: to the effects\' inputs C and D; ALL: to all four';
const WAVES = named('TRIANGLE', 'SAW UP', 'SAW DOWN', 'SQUARE', 'RANDOM');
/** The modulation sources; S+: the slider with another one. */
export const SOURCES = ['NONE', 'JS(+Y)', 'JS(-Y)', 'AFTT', 'PEDAL1', 'PEDAL2', 'VDA-EG', 'SLIDER', 'S+J(+)', 'S+J(-)', 'S+AFTT', 'S+PDL1', 'S+PDL2', 'S+VDA'];
export const slotName = (n) => `${n < 100 ? 'A' : 'B'}${String(n % 100).padStart(2, '0')}`;

// ------------------------------------------------------------------ effects
const TYPES = EFFECTS.map((x, i) => [i, `${String(i).padStart(2, '0')} ${x}`]);
/** The type with its starting values, as the unit loads them. */
export function setType(d, fx, e, type) {
  const p = F.place(fx, e);
  const [b1, b2, ...rows] = FX_DEFAULTS[type];
  d[p.type] = type; d[p.balance] = b1; d[p.balance + 1] = b2;
  rows.forEach((v, i) => { d[p.rows + 9 + i] = v; });
}
/** The X5's effect parameters, with this unit's places. A value's place depends on the type. */
function effects(params, fx) {
  const PLACES = { type: [0, 0, 0], on: [0, 0, 4], source: [0, 0, 5], intensity: [0, 0, 7] };
  return params.map((p) => {
    const m = /^fx([12])(type|on|source|intensity|balance2?|v(\d))$/.exec(p.key);
    const more = {};
    if (m) {
      const e = Number(m[1]) - 1;
      const type = (d) => d[F.place(fx, e).type];
      if (PLACES[m[2]]) more.no = at(8, 3 * e, PLACES[m[2]][2]);
      else if (m[3]) more.no = (d) => { const k = FX_PLACES[type(d)][m[3] - 1]; return k === undefined ? null : at(8, 3 * e + 1, Number(k)); };
      else more.no = (d) => at(8, 3 * e + 1, F.halves(type(d)) && m[2] === 'balance' ? 3 : 7);
      if (m[2] === 'type') Object.assign(more, { whole: false, options: TYPES, help: 'Symphonic Ensemble and a second modulation effect do not go together: the list leaves out what does not fit', dynamic: (d) => ({ options: TYPES.filter(([t]) => t === type(d) || F.fits(t, d[fx + 1 - e])) }), set: (d, v) => { if (type(d) !== v) setType(d, fx, e, v); } });
      if (m[2] === 'source') Object.assign(more, { max: 13, options: named(...SOURCES), help: 'S+: the slider and the other one together' });
    } else if (p.key === 'fxplacement') Object.assign(more, { no: at(8, 5, 0), whole: false });
    else if (/^fxout/.test(p.key)) Object.assign(more, { no: at(8, 5, p.key === 'fxout3' ? 2 : 5), message: (v) => (v ? 101 - v : -1), received: (v) => (v < 0 ? 0 : 101 - v) });
    return { ...p, ...more };
  });
}

// ------------------------------------------------------------------ program
/** Sounds of a PCM card: 1000h and up. A change does not reach them: the program goes whole. */
export const CARD = 0x1000;
const PROGRAM_KITS = [[0, 'Drum Kit 1 (of the bank it is in)'], [1, 'Drum Kit 2 (of the bank it is in)']];
/** Where the display has a value: by its byte, and its first bit or the place in a row of four switches. */
const COMMON_AT = {
  10: [0, 0, 0], 11: [0, 1, 0], '11.1': [0, 1, 4], 18: [0, 4, 0], 19: [0, 4, 3], 20: [0, 4, 5], 21: [0, 5, 0], 22: [0, 5, 1], 23: [0, 5, 2], 24: [0, 5, 3], 25: [0, 5, 4], 26: [0, 5, 5], 28: [0, 5, 6], 27: [0, 5, 7],
  37: [6, 0, 0], 33: [6, 0, 4], 38: [7, 0, 0], 34: [7, 0, 4], 36: [7, 1, 0], 29: [7, 3, 0], 30: [7, 3, 3], 32: [7, 3, 5], 31: [7, 3, 6], '29.5': [7, 4, 0], 35: [7, 4, 5], 39: [7, 4, 6], '29.7': [7, 4, 7],
};
const OSC_AT = {
  12: [0, 2, 0], 65: [0, 2, 3], 14: [0, 2, 4], 40: [0, 2, 5], 90: [0, 2, 7], 87: [1, 0, 0], 88: [1, 0, 5], 82: [1, 4, 0], 86: [1, 4, 4], 83: [1, 4, 5], 84: [1, 4, 6], 85: [1, 4, 7],
  50: [2, 0, 0], 52: [2, 1, 0], 51: [2, 1, 4], 89: [2, 1, 6], 53: [2, 2, 0], 56: [2, 2, 4], 55: [2, 3, 0], 79: [2, 3, 4], 54: [2, 4, 0], 78: [2, 4, 4], 57: [2, 5, 0], 58: [2, 5, 1], 59: [2, 5, 2], 60: [2, 5, 3], 61: [2, 5, 4], 62: [2, 5, 5], 63: [2, 5, 6], 64: [2, 5, 7],
  68: [4, 0, 0], 67: [4, 2, 0], 66: [4, 2, 4], '89.4': [4, 2, 6], 70: [4, 3, 0], 81: [4, 3, 4], 69: [4, 4, 0], 80: [4, 4, 4], 71: [4, 5, 0], 72: [4, 5, 1], 73: [4, 5, 2], 74: [4, 5, 3], 75: [4, 5, 4], 76: [4, 5, 5], 77: [4, 5, 6],
  41: [6, 2, 0], 42: [6, 2, 3], 45: [6, 2, 5], 43: [6, 2, 6], 44: [6, 2, 7], 46: [6, 3, 0], 49: [6, 3, 3], 47: [6, 3, 5], 48: [6, 3, 6], '41.7': [6, 3, 7],
};
/** Oscillator 2's are one line further down (its sound, its wave shape), two (Emphasis, the pitch MG) or on the next page. */
const second = ([p, l, k]) => (p === 0 || (p === 1 && l === 4) ? [p, l + 1, k] : p === 1 || p === 6 ? [p, l + 2, k] : [p + 1, l, k]);
const LIFE = { AT: 0, DT: 1, ST: 2, RT: 3 };
function placed(p) {
  if (p.name || p.hidden || p.fx || p.no === undefined) return p;
  const o = /^o(\d)p/.exec(p.key)?.[1];
  const own = o && !(p.offset >= 18 && p.offset <= 20);
  const byte = o === '2' && own ? p.offset - (p.offset < 40 ? 3 : OSC2) : p.offset;
  const where = (own ? OSC_AT : COMMON_AT)[p.shift ? `${byte}.${p.shift}` : byte];
  if (!where) throw new Error(`no place for ${p.key} ${p.label}`);
  const [pg, l, k] = o === '2' && own ? second(where) : where;
  const life = LIFE[/^(..) Switch$/.exec(p.label)?.[1]];
  // a switch's change counts from 0: '-', '0', '+'
  if (life !== undefined) return { ...p, no: at(pg, l, k + life), message: (v) => v + 1, received: (v) => v - 1 };
  return { ...p, no: at(pg, l, k) };
}
const shapeOf = (o) => {
  const b = o ? OSC2 : 0;
  const line = (k) => at(1, 4 + o, k);
  const own = { group: 'Wave Shaping', section: `osc${o + 1}`, dynamic: (d) => (o && d[10] !== 1 ? { hidden: true } : {}) };
  return [
    // the unit turns it off by the top bit and keeps the shape: 80h in its own programs, FF after its panel
    { key: `o${o + 1}shape`, label: 'Shape', ...own, offset: 82 + b, min: -1, max: 59, no: line(0), options: [[-1, 'OFF'], ...SHAPES.map((x, i) => [i, `${String(i).padStart(2, '0')} ${x}`])], get: (d) => (d[82 + b] & 0x80 ? -1 : d[82 + b]), set: (d, v) => { if (v >= 0) d[82 + b] = v; else if (!(d[82 + b] & 0x80)) d[82 + b] = 0xff; } },
    { key: `o${o + 1}shapevel`, label: 'Velocity Sense', ...own, ...A.s99(86 + b), no: line(4) },
    { key: `o${o + 1}shapestart`, label: 'Start', ...own, ...A.u99(83 + b), no: line(5) }, { key: `o${o + 1}shapetime`, label: 'Decay Time', ...own, ...A.u99(84 + b), no: line(6) }, { key: `o${o + 1}shapesustain`, label: 'Sustain', ...own, ...A.u99(85 + b), no: line(7) },
  ];
};
function programParams(pro) {
  const have = MULTISOUNDS.slice(0, pro ? 256 : 255);
  const SOUNDS = [...have.map((x, i) => [i, `${three(i)} ${x}`]), ...list(100, (n) => [CARD + n, `C${String(n).padStart(2, '0')} PCM card`])];
  const V = { soundsFor: (d, k) => { const v = d[k] | (d[k + 1] << 8); return SOUNDS.some(([x]) => x === v) ? SOUNDS : [...SOUNDS, [v, v === 255 ? `255 ${MULTISOUNDS[255]} (01/W Pro)` : `${v} ?`]]; } };
  const form = {
    osc2: OSC2, osc2No: 65, up: 4, less: 2, pan: PAN, sends: false, waves: WAVES, color: 'Emphasis', fx: [PROGRAM_FX, 0, false, false],
    sound: { max: CARD + 99, message: (v) => v, received: (v) => v, whole: (d, k) => !isDrums(d) && d[k + 1] > 0 }, kitsFor: () => PROGRAM_KITS,
    spare: [[41, 3, 4], [89, 2, 2], [89, 6, 2]], end: [142],
  };
  const all = effects(A.programParams(V, form), PROGRAM_FX).map((p) => {
    const q = p.label === 'Pan' ? { ...p, help: PAN_HELP } : p.key === 'o1p0' || p.key === 'o2p0' ? { ...p, relayout: true, whole: (d) => p.whole(d, p.offset) } : p;
    // the sound comes back with the mode: DRUMS keeps the number of its kit in the sound's place
    return p.key === 'mode' ? { ...q, whole: false, after: undefined, also: (d) => (d[10] === 2 ? null : 'o1p0') } : q;
  }).map(placed);
  const end = (o) => all.findLastIndex((p) => p.section === `osc${o + 1}`) + 1;
  for (const o of [1, 0]) all.splice(end(o), 0, ...shapeOf(o));
  return all;
}
export const programGroups = (params) => ({ ...A.programGroups(params), 'Wave Shaping': { note: 'Bends the sound\'s wave before the filter. Start, Decay Time and Sustain: how far, over time.' } });

// ------------------------------------------------------------------ combinations and songs
const programsOf = programList({ object: 'program', values: list(PROGRAMS, (v) => v), label: slotName, slot: (v) => [Math.floor(v / 100), v % 100] });
/** [label, group, place, page and line of a combination's change] */
const PART_ROWS = [
  ['Level', 'Part', { off: 1, min: 0, max: 127 }, [0, 5]],
  ['Pan', 'Part', { off: 4, options: PART_PAN, help: `PRG: the program's own. ${PAN_HELP}` }, [1, 5]],
  ['Transpose', 'Pitch', { off: 2, signed: true, min: -24, max: 24, format: signed }, [1, 0]], ['Detune', 'Pitch', { off: 3, signed: true, min: -50, max: 50, format: signed }, [1, 4]],
  ['Key Bottom', 'Key and velocity', { off: 6, min: 0, max: 127, format: noteName, pair: [5, 1] }, [2, 5]], ['Key Top', 'Key and velocity', { off: 5, min: 0, max: 127, format: noteName, pair: [6, -1] }, [2, 4]],
  ['Velocity Bottom', 'Key and velocity', { off: 8, min: 1, max: 127, pair: [7, 1] }, [2, 3]], ['Velocity Top', 'Key and velocity', { off: 7, min: 1, max: 127, pair: [8, -1] }, [2, 0]],
  ['Program Change', 'MIDI filter', { off: 9, bits: 1, options: DIS_ENA }, [3, 0]], ['Damper', 'MIDI filter', { off: 9, shift: 1, bits: 1, options: DIS_ENA }, [3, 4]],
  ['Aftertouch', 'MIDI filter', { off: 9, shift: 2, bits: 1, options: DIS_ENA }, [3, 5]], ['Control Change', 'MIDI filter', { off: 9, shift: 3, bits: 1, options: DIS_ENA }, [3, 3]],
];
const CHANNEL = { min: 0, max: 15, options: list(16, (i) => [i, `Ch ${i + 1}`]) };
/** The programs an EXT timbre sends to other units: numbers alone. */
const OUTSIDE = { max: 127, options: list(128, (i) => [i, `P${three(i)}`]) };
/** A timbre's mode: 0 OFF, 1 INT, 2 EXT. */
export const readMode = (d, a) => (d[a + 10] & 0x10 ? 0 : d[a + 10] & 0x20 ? 2 : 1);
export const writeMode = (d, a, v) => { d[a + 10] = (d[a + 10] & ~0x30) | [0x10, 0, 0x20][v]; };
function partParams(kind) {
  const L = LAYOUT[kind];
  const combi = kind === 'combi';
  return list(L.parts, (t) => {
    const a = partAt(L, t);
    const own = { section: `t${t}`, part: t };
    const no = (w) => (combi ? { no: at(w[0], w[1], t) } : {});
    return [
      ...(combi ? [
        { key: `t${t}mode`, label: 'Mode', group: 'Part', ...own, offset: a + 10, min: 0, max: 2, options: named('OFF', 'INT', 'EXT'), ...no([0, 0]), relayout: true, help: 'INT plays here, EXT sends its notes to MIDI OUT only', get: (d) => readMode(d, a), set: (d, v) => { writeMode(d, a, v); if (v === 2 && d[a] > 127) d[a] = 127; } },
        { key: `t${t}channel`, label: 'Channel', group: 'Part', ...own, offset: a + 10, bits: 4, ...CHANNEL, ...no([0, 3]) },
      ] : [
        { key: `t${t}mode`, label: 'Status', group: 'Part', ...own, offset: 16 + t, bits: 2, min: 0, max: 3, options: named('OFF', 'INT', 'EXT', 'BOTH'), relayout: true, help: 'INT plays here, EXT plays MIDI OUT, BOTH plays both' },
        { key: `t${t}mute`, label: 'Mute', group: 'Part', ...own, offset: 16 + t, shift: 2, bits: 1, options: OFF_ON }, { key: `t${t}protect`, label: 'Protect', group: 'Part', ...own, offset: 34 + (t >> 3), shift: t & 7, bits: 1, options: OFF_ON, help: 'ON: the track cannot be recorded or edited on the unit' },
        // the unit keeps a second copy with the track's other values
        { key: `t${t}channel`, label: 'Channel', group: 'Part', ...own, offset: t, ...CHANNEL, get: (d) => d[t] & 15, set: (d, v) => { d[t] = v; d[a + 10] = v; } },
        { ...kept(own.section, 16 + t, { shift: 3, bits: 5 }), key: `t${t}kept` }, kept(own.section, a + 10),
      ]),
      { key: `t${t}program`, label: 'Program', group: 'Part', ...own, offset: a, min: 0, max: PROGRAMS - 1, ...no([0, 4]), generator: false, ...programsOf, ...(combi ? { dynamic: (d, ctx) => (readMode(d, a) === 2 ? OUTSIDE : programsOf.dynamic(d, ctx)) } : {}) },
      ...PART_ROWS.map(([label, group, { off, pair, ...how }, w], i) => ({
        key: `t${t}p${i}`, label, group, ...own, offset: a + off, ...how, ...no(w),
        // the unit moves the other end along when they would cross
        ...(pair ? { get: (d) => d[a + off], set: (d, v) => { d[a + off] = v; if ((d[a + pair[0]] - v) * pair[1] < 0) d[a + pair[0]] = v; } } : {}),
      })),
      kept(own.section, a + 9, { shift: 4, bits: 4 }), ...(combi ? [kept(own.section, a + 10, { shift: 6, bits: 2 })] : []),
    ];
  }).flat();
}
export const COMBI_PARAMS = [...A.nameKeys('t0'), kept('t0', 10), ...partParams('combi'), ...effects(A.fxParams(COMBI_FX, 0, false, false), COMBI_FX)];

// ------------------------------------------------------------------ the settings of a song
const beats = [[1, 9], [2, 16], [3, 16]].flatMap(([k, n]) => list(n, (i) => [(k << 4) | i, `${i + 1}/${2 << k}`]));
const inSong = { section: 'song', group: 'Song' };
export const SONG_PARAMS = [
  ...list(10, (i) => ({ key: `name${i + 1}`, label: `Name ${i + 1}`, group: 'Name', section: 'song', offset: 37 + i, min: 0, max: 255, hidden: true, name: true, generator: false })),
  { key: 'tempo', label: 'Tempo', ...inSong, offset: 33, min: 10, max: 210, format: (v) => `${v + SLOWEST} BPM`, parse: (t) => Number.parseInt(t, 10) - SLOWEST, help: 'Used while the tempo track is off' },
  { key: 'tempotrack', label: 'Tempo Track', ...inSong, offset: 262, options: [[0, 'MAN'], [1, 'AUT']], help: 'AUT: the tempo follows the tempo track' },
  { key: 'beat', label: 'Time Signature', ...inSong, offset: 32, bits: 6, options: beats, generator: false, help: 'For new bars: each recorded bar keeps its own' },
  { key: 'resolution', label: 'Base Resolution', ...inSong, offset: 32, shift: 7, bits: 1, options: [[0, 'High (1/96)'], [1, 'Low (1/48)']], readOnly: true, generator: false, help: 'Steps to a quarter note. Fixed here: the events count in it' }, kept('song', 32, { shift: 6, bits: 1 }),
  { key: 'next', label: 'Next Song', ...inSong, offset: 36, min: 0, max: 255, options: [[255, 'OFF'], ...list(10, (i) => [0x80 | i, `Song ${i}, plays on`]), ...list(10, (i) => [i, `Song ${i}, stops`])] },
  { key: 'metrolevel', label: 'Level', section: 'song', group: 'Metronome', ...A.u99(259) }, { key: 'metropan', label: 'Pan', section: 'song', group: 'Metronome', offset: 260, options: list(14, (i) => [i, panText(i)]) }, { key: 'leadin', label: 'Lead In', section: 'song', group: 'Metronome', offset: 261, min: 0, max: 2, format: (v) => `${v} bar${v === 1 ? '' : 's'}` },
  ...partParams('song'), ...effects(A.fxParams(SONG_FX, 0, false, false), SONG_FX).map(({ no, ...p }) => p),
  ...[47, ...list(6, (i) => 253 + i), ...list(9, (i) => 263 + i)].map((o) => kept('song', o)),
];

// ------------------------------------------------------------------ drum kits
export const ASSIGNS = ['---', ...list(9, (i) => `EX${i + 1}`)];
/** Drum sounds of a kit's record: 0 none, 1-119 the unit's, 120-239 a PCM card's, 240-249 the last ten of the Pro and ProX. */
const CARD_DRUM = 120, PRO_DRUM = 240;
export const drumName = (v) => (!v ? 'No Assign' : v < CARD_DRUM ? DRUM_SOUNDS[v - 1] : v < PRO_DRUM ? `PCM card C${String(v - CARD_DRUM).padStart(2, '0')}` : PRO_DRUMS[v - PRO_DRUM] ?? '?');
const KIT_ROWS = [
  ['Drum Sound', 1, { off: 0, min: 0, max: 249 }], ['Key', 2, { off: 1, min: 12, max: 115 }, 'Each key plays one drum'],
  ['Tune', 3, { off: 3, signed: true, min: -120, max: 120, format: signed }], ['Level', 4, { off: 4, signed: true, min: -99, max: 99, format: signed }], ['Decay', 5, { off: 5, signed: true, min: -99, max: 99, format: signed }],
  ['Pan', 6, { off: 2, bits: 4, options: PAN }, PAN_HELP], ['Assign', 7, { off: 2, shift: 4, bits: 4, options: named(...ASSIGNS) }, 'EX1-EX9: drums of one group cut each other off'],
];
export const KIT_COLUMNS = KIT_ROWS.map(([label, , , help]) => ({ key: label, label, ...(label === 'Drum Sound' ? { dims: true } : {}), ...(help ? { help } : {}) }));
function keyOptions(d, i) {
  const taken = new Set(d ? list(KIT_COUNT, (k) => (k === i ? -1 : d[kitAt(k) + 1])) : []);
  return list(KIT_KEYS[1] - KIT_KEYS[0] + 1, (k) => KIT_KEYS[0] + k).filter((k) => !taken.has(k)).map((k) => [k, noteName(k)]);
}
function kitParams(pro) {
  const label = (v) => `${three(v - 1)} ${drumName(v)}`;
  const DRUMS = [[0, 'No Assign'], ...DRUM_SOUNDS.map((_, i) => [i + 1, label(i + 1)]), ...(pro ? PRO_DRUMS.map((x, i) => [PRO_DRUM + i, x]) : []), ...list(100, (i) => [CARD_DRUM + i, drumName(CARD_DRUM + i)])];
  const other = (v) => (DRUMS.some(([x]) => x === v) ? {} : { options: [...DRUMS, [v, `${drumName(v)}${v >= PRO_DRUM ? ' (01/W Pro)' : ''}`]] });
  return list(KIT_COUNT, (i) => [
    ...KIT_ROWS.map(([name, item, { off, ...how }]) => ({
      key: `k${i}i${item}`, label: name, group: `#${String(i).padStart(2, '0')}`, section: 'keys', index: i, item, column: name, offset: kitAt(i) + off, ...how,
      ...(item === 1 ? { options: DRUMS, relayout: true, dynamic: (d) => other(d[kitAt(i)]) } : {}),
      ...(item === 2 ? { control: 'list', relayout: true, options: keyOptions(null, i), dynamic: (d) => ({ options: keyOptions(d, i) }) } : {}),
    })),
    { ...kept('keys', kitAt(i) + 6), key: `k${i}kept` },
  ]).flat();
}

// ------------------------------------------------------------------ global
export const SCALES = ['EQUAL TEMP', 'EQUAL TEMP2', 'PURE MAJOR', 'PURE MINOR', 'USER SCALE'];
const PEDALS = named('OFF', 'Program Up', 'Program Down', 'SEQ Start/Stop', 'SEQ Punch In/Out', 'Effect1 On/Off', 'Effect2 On/Off', 'Volume', 'VDF Cutoff', 'Effect Control', 'Data Entry');
const CURVE = list(8, (i) => [i, String(i + 1)]);
export const GLOBAL_SECTIONS = [{ key: 'global', label: 'Global' }];
export const GLOBAL_PARAMS = [
  { key: 'tune', label: 'Master Tune', group: 'Pitch', offset: 0, min: -50, max: 50, signed: true, format: A.tuneText }, { key: 'transpose', label: 'Key Transpose', group: 'Pitch', ...range(1, 12) },
  { key: 'velcurve', label: 'Velocity Curve', group: 'Curves', offset: 19, options: CURVE }, { key: 'aftcurve', label: 'Aftertouch Curve', group: 'Curves', offset: 20, options: CURVE },
  { key: 'damper', label: 'Damper Polarity', group: 'Pedals', offset: 2, options: named('+', '-') }, { key: 'pedal1', label: 'Assignable Pedal 1', group: 'Pedals', offset: 3, options: PEDALS }, { key: 'pedal2', label: 'Assignable Pedal 2', group: 'Pedals', offset: 4, options: PEDALS },
  { key: 'scale', label: 'Scale Type', group: 'Scale', offset: 5, options: named(...SCALES) }, { key: 'scalekey', label: 'Scale Key', group: 'Scale', offset: 6, options: named(...A.NOTES12), help: 'Used by PURE MAJOR and PURE MINOR' },
  ...A.NOTES12.map((n, i) => ({ key: `user${i}`, label: n, group: 'User Scale', ...range(7 + i, 50) })),
].map((p) => ({ section: 'global', ...p }));

/** The parameters of a unit; pro: with the sounds only the Pro and the ProX have. */
export const series = (pro = false) => ({ pro, PROGRAM_PARAMS: programParams(pro), COMBI_PARAMS, SONG_PARAMS, KIT_PARAMS: kitParams(pro), GLOBAL_PARAMS });
export { SIZE };
