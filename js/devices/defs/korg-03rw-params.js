// Korg 03R/W: every parameter of programs, combinations, the multi, drum kits and global settings, with the unit's own change
// numbers and display texts. A program is the X5's with four reserved bytes more in each oscillator and one pan for all outputs.

import { programList } from '../generic/program-list.js';
import { noteName } from '../../core/music.js';
import * as A from './korg-ai2-params.js';
import { SIZE, ORCH_HIT } from './korg-03rw-codec.js';
import { MULTISOUNDS, DRUM_SOUNDS, G_PROGRAMS } from './korg-03rw-data.js';

const { list, named, signed, three, kept, range, nameKeys, DIS_ENA } = A;
export const { COMBI_FX, KIT_COUNT, KIT_KEYS, kitAt, PROGRAM_SECTIONS, programGroups, FX_GROUPS, partSections, GLOBAL_SECTIONS, nameField, aLabel, isDrums } = A;

export const PROGRAM_FX = 143;
export const OSC2 = 51;
export const PROGRAMS = 229;
export const DEMO_PAN = [3, 5, 7];
export const BANKS = ['A', 'G', 'C', 'D'];
/** Timbres and tracks: 11 bytes each. The unit does not give its tracks: here they are kept in the timbres' form, then 16 bend ranges. */
export const LAYOUT = {
  combi: { at: 40, parts: 8, name: 'Timbre', fx: COMBI_FX, fxNo: 112, step: 8 },
  multi: { at: 29, parts: 16, name: 'Track', fx: 0, fxNo: 112, step: 16 },
};
export const partAt = (L, t) => L.at + 11 * t;
export const BEND_AT = 205;

// ------------------------------------------------------------------ value names
export const panText = (v) => ['A', '9:1', '8:2', '7:3', '6:4', '5:5', '4:6', '3:7', '2:8', '1:9', 'B', 'C', 'C+D', 'D', 'ALL', 'PRG'][v] ?? '?';
const PAN = list(15, (i) => [i, panText(i)]);
const PART_PAN = list(16, (i) => [i, panText(i)]);
const PAN_HELP = 'A and B: outputs 1 and 2 with the place between them; C, D, C+D: to the effects\' inputs C and D; ALL: to all four';
const WAVES = named('TRI', 'SAW\u2191', 'SAW\u2193', 'SQR', 'RAND');
export const gLabel = (n) => (n < 99 ? `G${String(n + 1).padStart(2, '0')}` : String(n + 1));
/** A part's program: 0 OFF, 1-100 bank A, 101-229 bank G (the unit's own numbers). */
export const partProgram = (v) => (!v ? 'OFF' : v <= 100 ? aLabel(v - 1) : `${gLabel(v - 101)} ${G_PROGRAMS[v - 101]}`);

// ------------------------------------------------------------------ program
/** Sounds of a PCM card: 1000h and up in the record, 255 and up in a change. */
export const CARD = 0x1000;
const cardLabel = (n) => `C${three(n)} PCM card`;
const SOUNDS = [...MULTISOUNDS.map((x, i) => [i, `${three(i)} ${x}`]), ...list(100, (n) => [CARD + n, cardLabel(n)])];
const KITS = named('Drum Kit 1', 'Drum Kit 2', 'ROM D.Kit1', 'ROM D.Kit2', 'ROM D.Kit3', 'ROM D.Kit4');
const FORM = {
  osc2: OSC2, osc2No: 65, up: 4, less: 2, pan: PAN, sends: false, waves: WAVES, color: 'Emphasis', fx: [PROGRAM_FX, 151, false],
  sound: { max: CARD + 99, message: (v) => (v >= CARD ? v - CARD + 255 : v), received: (v) => (v > 254 ? v - 255 + CARD : v) }, kitsFor: () => KITS,
  spare: [[41, 3, 4], [82], [83], [84], [85], [86], [89, 2, 2], [89, 6, 2]], end: [142],
};
function programParams() {
  const V = { soundsFor: (d, at) => { const v = d[at] | (d[at + 1] << 8); return SOUNDS.some(([x]) => x === v) ? SOUNDS : [...SOUNDS, [v, `${v} ?`]]; } };
  return A.programParams(V, FORM).map((p) => (p.label === 'Pan' ? { ...p, help: PAN_HELP } : p));
}

// ------------------------------------------------------------------ combinations and the multi
/** [label, group, place, number / parts (nothing: the multi has no such value)] */
function partRows(kind) {
  const multi = kind === 'multi';
  const no = multi ? { level: 1, pan: 2, transpose: 3, detune: 4, program: 6 } : { level: 1, channel: 2, top: 3, bottom: 4, velTop: 5, velBottom: 6, transpose: 7, detune: 8, program: 9, damper: 10, after: 11, control: 12, pan: 13 };
  return [
    ['Channel', 'Part', { off: 10, bits: 4, options: list(16, (i) => [i, `Ch ${i + 1}`]), ...(multi ? { readOnly: true, generator: false, help: 'Fixed: each track plays the channel of its number' } : {}) }, no.channel, true],
    ['Level', 'Part', { off: 1, min: 0, max: 127 }, no.level],
    ['Pan', 'Part', { off: 4, options: PART_PAN, help: `PRG: the program's own. ${PAN_HELP}` }, no.pan],
    ['Transpose', 'Pitch', { off: 2, signed: true, min: -24, max: 24, format: signed }, no.transpose], ['Detune', 'Pitch', { off: 3, signed: true, min: -50, max: 50, format: signed }, no.detune],
    ['Key Bottom', 'Key and velocity', { off: 6, min: 0, max: 127, format: noteName, pair: [5, 1] }, no.bottom], ['Key Top', 'Key and velocity', { off: 5, min: 0, max: 127, format: noteName, pair: [6, -1] }, no.top],
    ['Velocity Bottom', 'Key and velocity', { off: 8, min: 1, max: 127, pair: [7, 1] }, no.velBottom], ['Velocity Top', 'Key and velocity', { off: 7, min: 1, max: 127, pair: [8, -1] }, no.velTop],
    ['Program Change', 'MIDI filter', { off: 9, bits: 1, options: DIS_ENA }, no.program], ['Damper', 'MIDI filter', { off: 9, shift: 1, bits: 1, options: DIS_ENA }, no.damper],
    ['Aftertouch', 'MIDI filter', { off: 9, shift: 2, bits: 1, options: DIS_ENA }, no.after], ['Control Change', 'MIDI filter', { off: 9, shift: 3, bits: 1, options: DIS_ENA }, no.control],
  ];
}
const programsOf = programList({ object: 'program', values: list(PROGRAMS + 1, (v) => v), label: partProgram, slot: (v) => (v >= 1 && v <= 100 ? [0, v - 1] : null) });
export const readProgram = (d, a) => (d[a + 10] & 0x10 ? 0 : 1 + d[a]);
export function writeProgram(d, a, v) {
  d[a] = Math.max(0, v - 1);
  d[a + 10] = (d[a + 10] & ~0x10) | (v ? 0 : 0x10);
}
function partParams(kind) {
  const L = LAYOUT[kind];
  const rows = partRows(kind);
  return list(L.parts, (t) => {
    const a = partAt(L, t);
    const section = `t${t}`;
    return [
      { key: `t${t}program`, label: 'Program', group: 'Part', section, part: t, offset: a, min: 0, max: PROGRAMS, no: t, relayout: true, generator: false, ...programsOf, get: (d) => readProgram(d, a), set: (d, v) => writeProgram(d, a, v) },
      ...rows.map(([label, group, { off, pair, ...how }, block, show], i) => ({
        key: `t${t}p${i}`, label, group, section, part: t, offset: a + off, ...how, ...(block === undefined ? (show ? {} : { hidden: true, readOnly: true, generator: false }) : { no: block * L.step + t }),
        // the unit moves the other end along when they would cross
        ...(pair ? { get: (d) => d[a + off], set: (d, v) => { d[a + off] = v; if ((d[a + pair[0]] - v) * pair[1] < 0) d[a + pair[0]] = v; } } : {}),
      })),
      ...(kind === 'multi' ? [{ key: `t${t}bend`, label: 'Bend Range', group: 'Pitch', section, part: t, no: 5 * L.step + t, ...range(BEND_AT + t, 12) }] : []),
      kept(section, a + 9, { shift: 4, bits: 4 }), kept(section, a + 10, { shift: 5, bits: 3 }),
    ];
  }).flat();
}
export const COMBI_PARAMS = [...nameKeys('t0'), kept('t0', 10), ...partParams('combi'), ...A.fxParams(COMBI_FX, 112, false)];
export const MULTI_PARAMS = [...partParams('multi'), ...A.fxParams(0, 112, false)];

// ------------------------------------------------------------------ drum kits
export const ASSIGNS = ['---', ...list(9, (i) => `EX${i + 1}`), 'SLF'];
/** [label, item of message 53, place, help] */
const KIT_ROWS = [
  ['Drum Sound', 1, { off: 0, min: 0, max: 213, message: (v) => (v > ORCH_HIT ? v + 1 : v), received: (v) => (v > ORCH_HIT ? v - 1 : v) }], ['Key', 2, { off: 1, min: 12, max: 115 }, 'Each key plays one drum'],
  ['Tune', 3, { off: 3, signed: true, min: -120, max: 120, format: signed }], ['Level', 4, { off: 4, signed: true, min: -99, max: 99, format: signed }], ['Decay', 5, { off: 5, signed: true, min: -99, max: 99, format: signed }],
  ['Pan', 6, { off: 2, bits: 4, options: PAN }, PAN_HELP], ['Assign', 7, { off: 2, shift: 4, bits: 4, options: named(...ASSIGNS) }, 'EX1-EX9: drums of one group cut each other off; SLF: a drum cuts itself off'],
];
export const KIT_COLUMNS = KIT_ROWS.map(([label, , , help]) => ({ key: label, label, ...(label === 'Drum Sound' ? { dims: true } : {}), ...(help ? { help } : {}) }));
export const drumName = (v) => (!v ? 'No Assign' : v <= ORCH_HIT ? DRUM_SOUNDS[v - 1] : `PCM card C${String(v - ORCH_HIT).padStart(2, '0')}`);
function keyOptions(d, i) {
  const taken = new Set(d ? list(KIT_COUNT, (k) => (k === i ? -1 : d[kitAt(k) + 1])) : []);
  return list(KIT_KEYS[1] - KIT_KEYS[0] + 1, (k) => KIT_KEYS[0] + k).filter((k) => !taken.has(k)).map((k) => [k, noteName(k)]);
}
// Orch Hit and the first sound of a PCM card have one number in a kit: it is offered as Orch Hit
const DRUMS = [[0, 'No Assign'], ...DRUM_SOUNDS.map((x, i) => [i + 1, `${three(i)} ${x}`]), ...list(99, (i) => [ORCH_HIT + 1 + i, `C${String(i + 1).padStart(2, '0')} PCM card`])];
export const KIT_PARAMS = list(KIT_COUNT, (i) => [
  ...KIT_ROWS.map(([label, item, { off, ...how }]) => ({
    key: `k${i}i${item}`, label, group: `#${String(i).padStart(2, '0')}`, section: 'keys', index: i, item, column: label, offset: kitAt(i) + off, ...how,
    ...(item === 1 ? { options: DRUMS, relayout: true } : {}),
    ...(item === 2 ? { control: 'list', relayout: true, options: keyOptions(null, i), dynamic: (d) => ({ options: keyOptions(d, i) }) } : {}),
  })),
  { ...kept('keys', kitAt(i) + 6), key: `k${i}kept` },
]).flat();

// ------------------------------------------------------------------ global
export const SCALES = ['Equal Temp', 'Equal Temp2', 'Pure Major', 'Pure Minor', 'User Scale'];
const CURVE = list(8, (i) => [i, String(i + 1)]);
export const GLOBAL_PARAMS = [
  { key: 'tune', label: 'Master Tune', group: 'Pitch', offset: 0, min: -50, max: 50, signed: true, format: A.tuneText }, { key: 'transpose', label: 'Transpose', group: 'Pitch', ...range(1, 12) },
  ...[2, 3, 4].map((o) => kept('global', o)),
  { key: 'velcurve', label: 'Velocity Curve', group: 'Curves', offset: 19, options: CURVE }, { key: 'aftcurve', label: 'Aftertouch Curve', group: 'Curves', offset: 20, options: CURVE },
  { key: 'scale', label: 'Scale Type', group: 'Scale', offset: 5, options: named(...SCALES) }, { key: 'scalekey', label: 'Scale Key', group: 'Scale', offset: 6, options: named(...A.NOTES12), help: 'Used by Pure Major and Pure Minor' },
  ...A.NOTES12.map((n, i) => ({ key: `user${i}`, label: n, group: 'User Scale', ...range(7 + i, 50) })),
].map((p) => ({ section: 'global', ...p }));

export const FULL = { sounds: MULTISOUNDS.length, drums: DRUM_SOUNDS.length };
export function series(have = FULL) {
  return { V: { ...have }, tracks: false, PROGRAM_PARAMS: programParams(), COMBI_PARAMS, MULTI_PARAMS, KIT_PARAMS, GLOBAL_PARAMS };
}
export { SIZE };
