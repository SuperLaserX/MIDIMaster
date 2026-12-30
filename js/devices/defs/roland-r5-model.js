// Roland R-5 Human Rhythm Composer (1989): its addresses, settings and first values, from the MIDI implementation of its owner's manual (p. 199-205). Its map is
// that of the R-8 without ROM cards and names. Messages: roland-td-early-model.js; docs/devices/roland-r-5.md. No DOM.
//   00 rr hh ll   settings, region rr     01 00 00 00  the songs     02 00 00 00  the patterns (both in a form the manual does not describe)
import { tdModel, upTo, centre, one, options, ONOFF, NOTES, noteText } from './roland-td-early-model.js';
import { OUTPUTS, PANS, ASSIGNS, STEPS, ROLLS, SYNCS, PFM_PARAMS, CTRL_PARAMS, FEEL_KINDS } from './roland-r8-data.js';

/** [name on the display, the drum it is as a General MIDI note or null, true where NUANCE changes it]; p. 185-186. */
const K = 36, S = 38;
export const INSTS = [
  ['DRY_K1', K, 1], ['DRY_K2', K, 1], ['WOOD_K', K, 1], ['DBL_K1', K, 1], ['DBL_K2', K, 1], ['SOLID', K, 1], ['ROOMK1', K, 1], ['ROOMK2', K, 1], ['MONDO', K, 1], ['ELE_K', K, 1],
  ['WOOD_S', S, 1], ['OPEN_S', S, 1], ['TIGHT', S, 1], ['FAT_S', S, 1], ['IMPC_S', S, 1], ['JAZZ_S', S, 1], ['OUCH_S', S, 1], ['RVB_S', S, 1], ['RIM_S1', S, 1], ['RIM_S2', S, 1], ['RIM_S3', S, 1], ['ELE_S', S, 1], ['BR_HIT', S, 1], ['BR_ROL', S, 0], ['SIDSTK', 37, 0],
  ['DRY_T1', 48, 1], ['DRY_T2', 45, 1], ['DRY_T3', 41, 1], ['ROOMT1', 48, 1], ['ROOMT2', 45, 1], ['ROOMT3', 41, 1], ['ELE_T1', 48, 1], ['ELE_T2', 45, 1], ['ELE_T3', 41, 1], ['JAZZT1', 48, 1], ['JAZZT2', 45, 1], ['JAZZT3', 41, 1], ['FX_T', 43, 1],
  ['CLSD_H', 42, 1], ['OPEN_H', 46, 1], ['PDAL_H', 44, 0], ['CRSH_C', 49, 0], ['MLLT_C', 57, 1], ['RIDE_C', 51, 1], ['RDBL_C', 53, 1], ['BELL_C', 53, 0],
  ['808CLP', 39, 0], ['TIMBAL', 65, 0], ['CLAVES', 75, 0], ['CABASA', 69, 0], ['COWBEL', 56, 0], ['TAMBRN', 54, 0], ['SHAKER', 70, 0], ['MUT_CG', 62, 0], ['SLP_CG', 63, 0], ['OPN_CG', 64, 0], ['AGOGO', 67, 0], ['WHISTL', 71, 0], ['BONGO', 60, 0],
  ['CAN', null, 1], ['SURDO', 87, 1], ['BLAST', null, 1], ['BACK_S', null, 1], ['BACK_C', null, 0], ['FING_B', null, 1], ['SLAP_B', null, 1], ['ACO_B', null, 1], ['REST', null, 0],
];
export const INTERNAL = INSTS.length, COPIES = 26, N = INTERNAL + COPIES, PADS = 16, BANKS = ['A', 'B', 'C', 'D', 'E', 'M'];
const two = (n) => String(n).padStart(2, '0');
export const instName = (n) => (n < INTERNAL ? `${two(n + 1)} ${INSTS[n][0]}` : `COPY ${two(n - INTERNAL + 1)}`);
export const INST_OPTIONS = upTo(N).map((n) => [n, instName(n)]);
const KINDS = [['Kicks', 0], ['Snares', 10], ['Toms', 25], ['Hi-hats and cymbals', 38], ['Percussion and bass', 46], ['Copies', INTERNAL]], kindOf = (n) => KINDS.findLastIndex(([, first]) => n >= first);

// ---------------------------------------------------------------- objects: the regions, in blocks of 128 bytes
const blocks = (...regions) => () => regions.flatMap(([r, size]) => upTo(Math.ceil(size / 128)).map((k) => [[0, r, k], Math.min(128, size - 128 * k)]));
const SOUND = 10, COPY_AT = SOUND * N, LEVEL_AT = COPY_AT + COPIES, PAD_AT = 84, FEEL = 0x5c;
export const NOTE_AT = 124, FN = 0x16c, CTL = FN + 1, PFM = 0x17f, MIDI_SIZE = 407;
const pitches = (first, n, step) => upTo(n).map((i) => [first + i * step, 4]), pairs = (first, n, step = 2) => upTo(n).map((i) => [first + i * step, 2]);
export const M = tdModel({
  name: 'R-5', model: [0x2c],
  objects: {
    sounds: { count: 1, word: 'instruments', runs: pitches(0, N, SOUND), blocks: blocks([0, SOUND * N], [1, COPIES], [6, N]) },
    pads: { count: 1, word: 'pads', runs: pitches(PAD_AT, 6 * PADS, 8), blocks: blocks([5, PAD_AT], [3, 8 * 6 * PADS]) },
    feel: { count: 1, word: 'Feel patches', runs: upTo(8).flatMap((n) => pairs(FEEL * n + 0x1c, 32)), blocks: blocks([4, 8 * FEEL]) },
    midi: { count: 1, word: 'MIDI settings', runs: pairs(NOTE_AT, N), blocks: blocks([7, MIDI_SIZE]) },
    system: { count: 1, word: 'system', blocks: blocks([8, 6]) },
  },
});
/** The unit's own dumps may have more than 128 bytes in a message: cut at the blocks, for parse and gather; also a PITCH that lies across two blocks. */
export function split(raw) {
  const body = M.bodyOf(raw);
  if (!body || body[0] !== 0 || (body[3] & 127) + body.length - 4 <= 128) return [Uint8Array.from(raw)];
  const at = (body[2] << 7) | body[3], data = body.slice(4), out = [];
  for (let i = 0; i < data.length;) { const a = at + i, n = Math.min(128 - (a & 127), data.length - i); out.push(M.message(raw[2], 0x12, [0, body[1], a >> 7, a & 127, ...data.subarray(i, i + n)])); i += n; }
  return out;
}
{ const { parse, gather, changes } = M; M.changes = (...a) => changes(...a).flatMap(split); M.parse = (raw) => (raw ? parse(split(raw)[0]) : null); M.gather = (msgs) => gather((msgs ?? []).flatMap((m) => split(m.raw ?? m))); }

// ---------------------------------------------------------------- values
const lim = (v, a, b) => Math.max(a, Math.min(b, Math.round(v))), plus = (v) => (v > 0 ? `+${v}` : String(v));
export const getPitch = (d, o) => { const v = lim((d[o] & 15) | ((d[o + 1] & 15) << 4) | ((d[o + 2] & 1) << 8), 0, 480); return d[o + 3] & 1 ? -v : v; };
export const setPitch = (d, o, v) => { const a = lim(Math.abs(v), 0, 480); d.set([a & 15, a >> 4 & 15, a >> 8, v < 0 && a ? 1 : 0], o); };
const pitch = (o) => ({ size: 4, min: -480, max: 480, get: (d) => getPitch(d, o), set: (d, v) => setPitch(d, o, v), format: (v) => plus(v * 10), parse: (t) => Math.round(Number(t) / 10), control: 'text', help: 'Cents, in steps of 10: -4800 to +4800' });
const two7 = (o, max) => ({ min: -max, max, get: (d) => ((d[o] & 127) ^ 64) - 64, set: (d, v) => { d[o] = v & 127; }, format: plus, parse: Number, control: 'text' });
const two4 = (o) => ({ min: -7, max: 7, get: (d) => ((d[o] & 15) ^ 8) - 8, set: (d, v) => { d[o] = v & 15; }, format: plus, parse: Number, control: 'text' });
const sign = (o, max) => ({ size: 2, min: -max, max, get: (d) => (d[o + 1] & 1 ? -1 : 1) * Math.min(max, d[o]), set: (d, v) => { d[o] = Math.abs(v); d[o + 1] = v < 0 ? 1 : 0; }, format: plus, parse: Number, control: 'text' });
const num = (min, max, more) => ({ min, max, ...more }), list = (l, first = 0) => ({ options: l.map((t, i) => [first + i, t]) }), inst = { options: INST_OPTIONS, control: 'list' }, bit = (n) => ({ shift: n, bits: 1, options: ONOFF });
const OUT = OUTPUTS.slice(0, 11), CHANNELS = upTo(16).map((i) => String(i + 1));

export const SOUND_PARAMS = upTo(N).flatMap((n) => {
  const o = SOUND * n, group = instName(n), section = `k${kindOf(n)}`, add = (key, label, at, more) => one(`i${n}.${key}`, label, at, group, section, more), nuance = n >= INTERNAL || INSTS[n][2];
  return [
    ...(n >= INTERNAL ? [add('src', 'Source', COPY_AT + n - INTERNAL, { options: INST_OPTIONS.slice(0, INTERNAL), control: 'list', help: 'The instrument this copy plays' })] : []),
    add('pitch', 'PITCH', o, pitch(o)), add('decay', 'DECAY', o + 4, num(0, 127, { help: 'The first number of DECAY on the display' })),
    ...(nuance ? [add('decay2', 'DECAY 2', o + 5, num(0, 127, { help: 'The second number of DECAY on the display: only instruments with NUANCE have it' })), add('nuance', 'NUANCE', o + 6, num(0, 15))] : []),
    add('out', 'OUTPUT', o + 7, list(OUT)), add('assign', 'ASSIGN', o + 8, { ...list(ASSIGNS), help: 'EXC 1-8: instruments of one group stop each other' }), add('curve', 'CURVE', o + 9, list(upTo(8).map((i) => String(i + 1)))), add('level', 'LEVEL', LEVEL_AT + n, num(0, 15)),
  ];
});
export const SOUND_SECTIONS = KINDS.map(([label], i) => ({ key: `k${i}`, label })), LEVEL = LEVEL_AT;
const finder = (params) => { const m = new Map(params.map((p) => [p.key, p])); return (key) => m.get(key) ?? null; };
const sounds = finder(SOUND_PARAMS); export const soundParam = (n, key) => sounds(`i${n}.${key}`);

export const padName = (i) => `${BANKS[i >> 4]}-${(i & 15) + 1}`, padInst = (d, i) => (i < 80 ? d[i] : d[83]);
export const PAD_PARAMS = [
  ...upTo(96).flatMap((i) => {
    const o = PAD_AT + 8 * i, group = padName(i), section = `b${i >> 4}`, add = (key, label, at, more) => one(`p${i}.${key}`, label, at, group, section, more);
    return [...(i < 80 ? [add('inst', 'INST', i, inst)] : []), add('pitch', 'PITCH', o, pitch(o)), add('decay', 'DECAY', o + 4, two7(o + 4, 63)), add('nuance', 'NUANCE', o + 5, two4(o + 5)), add('pan', 'PAN', o + 6, { ...list(PANS), help: "OFF: the instrument's own OUTPUT" })];
  }),
  one('multi', 'INST', 83, 'MULTI ASSIGN', 'b5', { ...inst, help: 'The instrument that all 16 pads play while MULTI is on' }),
];
const pads = finder(PAD_PARAMS); export const padParam = (i, key) => pads(`p${i}.${key}`);

const FEEL_NAMES = { VELO: 'VELOCITY', DECAY: 'DECAY', PITCH: 'PITCH', NUANCE: 'NUANCE' };
export const FEEL_PARAMS = upTo(8).flatMap((n) => {
  const b = FEEL * n, add = (key, label, group, at, more) => one(`f${n}.${key}`, label, b + at, group, `f${n}`, more);
  return [
    ...FEEL_KINDS.flatMap((k, i) => [['GRV', 0x19, bit(i)], ['RND', 0x10, bit(i)], ['PROB', 0x11 + i, num(1, 8, { help: 'How often the random change comes' })], ['DEPTH', 0x15 + i, num(1, 4)]].map(([l, at, more]) => add(`${l}${i}`, l, `${FEEL_NAMES[k]} FEEL`, at, more))),
    add('type', 'TYPE', 'GROOVE', 0x1a, num(1, 8, { help: 'The number of steps in the groove' })), add('step', 'STEP', 'GROOVE', 0x1b, list(STEPS, 1)),
    ...FEEL_KINDS.flatMap((k, i) => upTo(8).map((s) => add(`g${i}.${s}`, `${k} step ${s + 1}`, 'GROOVE', 0x1c + 16 * i + 2 * s, sign(b + 0x1c + 16 * i + 2 * s, k === 'NUANCE' ? 7 : 99)))),
    ...upTo(8).flatMap((i) => [add(`i${i}`, 'INST', `INST${i + 1}`, i, inst), ...FEEL_KINDS.map((k, j) => add(`i${i}.${j}`, k, `INST${i + 1}`, 8 + i, bit(j)))]),
  ];
});
export const FEEL_SECTIONS = upTo(8).map((n) => ({ key: `f${n}`, label: `FEEL ${n}` }));

const CONTROLS = ['MODUL', ...upTo(8).map((i) => `CTRL-${i + 1}`)];
export const MIDI_PARAMS = [
  ...['CH MESS', 'NOTE OFF', 'PANPOT', 'PROG CHG'].map((l, i) => one(`fn${i}`, l, FN, 'FUNCTION SWITCH', 'm', bit(i))),
  ...CONTROLS.flatMap((l, i) => [one(`c${i}.inst`, 'INST', CTL + 2 * i, `CONTROL CHANGE ${l}`, 'm', inst), one(`c${i}.param`, 'PARAM', CTL + 2 * i + 1, `CONTROL CHANGE ${l}`, 'm', { options: options(CTRL_PARAMS.join('|')).slice(i < 5 ? 0 : 1) })]),
  ...upTo(4).flatMap((s) => {
    const o = PFM + 6 * s, add = (key, label, at, more) => one(`s${s}.${key}`, label, at, `PFM SECTION ${s + 1}`, `s${s}`, more);
    return [add('rx', 'RECEIVE CHANNEL', 120 + s, list([...CHANNELS, 'OFF'])), add('inst', 'INST', o, inst), add('param', 'PARAM', o + 1, { ...list(PFM_PARAMS), help: 'What changes from key to key' }), add('center', 'CENTER', o + 2, { options: NOTES, help: 'The key that plays the instrument as it is' }),
      add('kybd', 'KYBD FL', o + 3, num(0, 99, { help: 'How much the keys change PARAM' })), add('mod', 'MODUL PARAM', o + 5, { ...list(CTRL_PARAMS), help: 'What the modulation wheel changes' })];
  }),
  ...upTo(N).flatMap((n) => [
    one(`n${n}.tx`, 'TRANSMIT CHANNEL', n, instName(n), 'n', list(CHANNELS)),
    one(`n${n}.note`, 'NOTE NUMBER', NOTE_AT + 2 * n, instName(n), 'n', { size: 2, get: (d) => (d[NOTE_AT + 2 * n + 1] & 1 ? d[NOTE_AT + 2 * n] : -1), set: (d, v) => { d[NOTE_AT + 2 * n] = Math.max(0, v); d[NOTE_AT + 2 * n + 1] = v < 0 ? 0 : 1; }, options: [[-1, 'OFF'], ...NOTES], control: 'list' }),
  ]),
];
const midis = finder(MIDI_PARAMS); export const midiParam = (n, key) => midis(`n${n}.${key}`);
export { noteText };
export const SYSTEM_PARAMS = [
  one('sync', 'SYNC MODE', 0, 'System', 'x', list(SYNCS)), one('roll', 'ROLL RESOLUTION', 1, 'System', 'x', list(ROLLS.slice(0, 9), 1)),
  one('interval', 'INTERVAL', 2, 'METRONOME', 'x', list(STEPS, 1)), one('mode', 'MODE', 3, 'METRONOME', 'x', list(['OFF', 'EMPTY', 'REC ON'])), one('mlevel', 'LEVEL', 4, 'METRONOME', 'x', num(0, 15)), one('mout', 'OUTPUT', 5, 'METRONOME', 'x', list(OUT)),
];

// ---------------------------------------------------------------- first values: our own, not the unit's
const FIRST_NOTE = (n) => (n < INTERNAL - 1 ? 24 + n : n >= INTERNAL && n < INTERNAL + 24 ? 91 + n - INTERNAL : -1);
export function firstSounds() { const d = new Uint8Array(M.objects.sounds.size); for (const n of upTo(N)) { d.set([0, 0, 0, 0, 20, 20, 8, 3, 9, 1], SOUND * n); d[LEVEL_AT + n] = 12; } return d; }
export function firstPads() {
  const d = new Uint8Array(M.objects.pads.size), first = [0, 10, 12, 24, 25, 26, 27, 38, 39, 40, 41, 43, 44, 46, 50, 51];
  for (const i of upTo(80)) d[i] = (first[i % 16] + 5 * (i >> 4)) % (INTERNAL - 1); for (const i of upTo(96)) d[PAD_AT + 8 * i + 6] = 7; return d;
}
export function firstFeel() { const d = new Uint8Array(M.objects.feel.size); for (const n of upTo(8)) d.set([1, 1, 1, 1, 1, 1, 1, 1, 0, 4, 3], FEEL * n + 0x11); return d; }
export function firstMidi() {
  const d = new Uint8Array(MIDI_SIZE); for (const n of upTo(N)) { const v = FIRST_NOTE(n); d[n] = 9; if (v >= 0) d.set([v, 1], NOTE_AT + 2 * n); }
  d[FN] = 13; for (const i of upTo(9)) d[CTL + 2 * i + 1] = 4; for (const s of upTo(4)) { d[120 + s] = 16; d.set([0, 0, 60, 10, 0, 4], PFM + 6 * s); } return d;
}
export const firstSystem = () => Uint8Array.from([0, 5, 1, 1, 8, 3]);
