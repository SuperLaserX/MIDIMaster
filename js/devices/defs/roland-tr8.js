// Roland TR-8 (operating system 1.61): the knobs as controllers, kits and patterns as backup files. docs/devices/roland-tr8.md.
// This definition sends no System Exclusive. The backup of the whole memory (TR8_USERAREA.BIN) is not made and not opened here:
// the unit writes such a file over its flash memory without a check.
import { table, controlObject, wholeTranslator, fileObject, filesOf, airDef, transport, channelOf, linesOf, get, upTo, list, onOff, signed, switchLane, nowOf } from './roland-air-control.js';
import { writeParam } from '../../core/model/memmap.js';

const UNIT = 'TR-8', MAIN = 'Unit', FX = 'DELAY', REV = 'REVERB', EXT = 'EXTERNAL IN', SCAT = 'SCATTER', STEPS = 16;
/** The instruments: [name in a file, name on the panel, {control: controller}]. */
const PARTS = [
  ['BD', 'BASS DRUM', { TUNE: 20, ATTACK: 21, COMP: 22, DECAY: 23, LEVEL: 24 }], ['SD', 'SNARE DRUM', { TUNE: 25, SNAPPY: 26, COMP: 27, DECAY: 28, LEVEL: 29 }],
  ['LT', 'LOW TOM', { TUNE: 46, DECAY: 47, LEVEL: 48 }], ['MT', 'MID TOM', { TUNE: 49, DECAY: 50, LEVEL: 51 }], ['HT', 'HI TOM', { TUNE: 52, DECAY: 53, LEVEL: 54 }],
  ['RS', 'RIM SHOT', { TUNE: 55, DECAY: 56, LEVEL: 57 }], ['HC', 'HAND CLAP', { TUNE: 58, DECAY: 59, LEVEL: 60 }],
  ['CH', 'CLOSED HIHAT', { TUNE: 61, DECAY: 62, LEVEL: 63 }], ['OH', 'OPEN HIHAT', { TUNE: 80, DECAY: 81, LEVEL: 82 }],
  ['CC', 'CRASH CYMBAL', { TUNE: 83, DECAY: 84, LEVEL: 85 }], ['RC', 'RIDE CYMBAL', { TUNE: 86, DECAY: 87, LEVEL: 88 }],
];
const HELP = { TUNE: 'The pitch of the instrument.', ATTACK: 'The click at the start.', COMP: 'The amount of compression.', DECAY: 'How long it sounds. For some snare drums this is the tone.', LEVEL: 'How loud it is.', SNAPPY: 'The noise of the snares.' };
const PANEL = table([
  ['shuffle', 'SHUFFLE', MAIN, 50, 0, 'Moves every second step. 0 is even.', { min: -50, cc: 9, how: 'shuffle', format: signed }], ['accent', 'ACCENT', MAIN, 127, 64, 'How strong the accented steps are.', { cc: 71 }],
  ['revLevel', 'LEVEL', REV, 127, 40, 'How loud the reverb is.', { cc: 91 }], ['revTime', 'TIME', REV, 127, 64, 'How long the reverb is.', { cc: 89 }], ['revGate', 'GATE', REV, 127, 0, 'Cuts the reverb short.', { cc: 90 }],
  ['dlyLevel', 'LEVEL', FX, 127, 40, 'How loud the delay is.', { cc: 16 }], ['dlyTime', 'TIME', FX, 127, 64, 'The time between the repeats.', { cc: 17 }], ['dlyFb', 'FEEDBACK', FX, 127, 40, 'How many repeats you hear.', { cc: 18 }],
  ['extLevel', 'LEVEL', EXT, 127, 100, 'How loud the external input is.', { cc: 12 }], ['extSide', 'SIDE CHAIN', EXT, 127, 0, 'How far the marked steps turn the external input down.', { cc: 13 }],
  ['scatType', 'TYPE', SCAT, { options: upTo(10).map((i) => [i, String(i + 1)]) }, 0, 'The scatter of the dial.', { cc: 68, how: 'ten' }], ['scatDepth', 'DEPTH', SCAT, 9, 0, 'How strong the scatter is.', { cc: 69, how: 'ten' }],
  ['scatOn', 'ON', SCAT, onOff, 0, 'The scatter plays.', { cc: 70, how: 'switch' }],
  ...PARTS.flatMap(([k, name, ccs]) => Object.entries(ccs).map(([label, cc]) => [`${k.toLowerCase()}${label[0]}${label.slice(1).toLowerCase()}`, label, name, 127, label === 'COMP' ? 0 : label === 'LEVEL' ? 100 : 64, HELP[label], { cc }])),
]);

// ------------------------------------------------------------------ files: "NAME(value);" for each value, in the order of the unit
const inFile = (rows) => ({ // rows: [name in the file, how to read it from the data, how to write it]
  write: (d) => rows.map(([name, from]) => `${name}(${from(d)});\r\n`).join(''),
  read: (text, first) => { const d = first, by = new Map(rows.map((r) => [r[0], r])); for (const [name, value] of linesOf(text)) { const r = by.get(name), v = /^-?\d+$/.test(value) ? Number(value) : NaN; if (r && v >= r[3] && v <= r[4]) r[2](d, v); } return d; },
});
/** A plain value of a table: out of range or missing, the unit takes the first value. less: 1 where the page counts from 1. */
const plain = (t, name, key, less = 0) => { const p = t.by.get(key); return [name, (d) => get(t, d, key) - less, (d, v) => writeParam(d, p, v + less), p.min - less, p.max - less]; };

const KIT = table(PARTS.flatMap(([k, name]) => [
  [`${k}_NUM`, 'Tone', name, 16, 1, 'The number of the tone, 1 to 16.', { min: 1 }], [`${k}_LEV`, 'Level', name, 200, 100, 'The level in the kit. 100 is the first value.'],
  [`${k}_PAN`, 'Pan', name, 63, 0, 'L is left, R is right.', { min: -64, format: (v) => (v ? `${v < 0 ? 'L' : 'R'}${Math.abs(v)}` : 'C') }],
  [`${k}_ACC`, 'ACC', name, onOff, 1, 'The value ACC of the file. ON is the first value.'], [`${k}_GR`, 'GR', name, onOff, 1, 'The value GR of the file. ON is the first value. The unit has no text for it.'], [`${k}_SE`, 'SE', name, onOff, 1, 'The value SE of the file. ON is the first value. The unit has no text for it.'],
]));
const kitFile = inFile(['NUM', 'PAN', 'ACC', 'GR', 'SE', 'LEV'].flatMap((what) => PARTS.map(([k]) => (what === 'PAN' ? [`${k}_PAN`, (d) => get(KIT, d, `${k}_PAN`) + 64, (d, v) => writeParam(d, KIT.by.get(`${k}_PAN`), v - 64), 0, 127] : plain(KIT, `${k}_${what}`, `${k}_${what}`, what === 'NUM' ? 1 : 0)))));

const PLAY = 'Pattern', GRID = 'Steps', AB = ['A', 'B'];
/** The rows of steps: [name in a file, block of the grid, text, help]. A step is one bit of a number, step 1 the lowest. */
const ROWS = [
  ...PARTS.map(([k, name]) => [`STEP_${k}`, 'step', name, 'The instrument plays at this step.']),
  ['STEP_ACC', 'all', 'ACCENT', 'All instruments play louder at this step.'], ['STEP_REV', 'all', 'REVERB', 'The step goes to the reverb.'], ['STEP_ECHO', 'all', 'DELAY', 'The step goes to the delay.'], ['STEP_SC', 'all', 'SIDE CHAIN', 'The external input goes down at this step.'],
  ['WEAK_ACC', 'all', 'WEAK ACC', 'The value WEAK_ACC of the file.'],
  ...PARTS.map(([k, name]) => [`ACC_${k}`, 'acc', name, `The value ACC_${k} of the file: the strength of this hit.`]), ...PARTS.map(([k, name]) => [`FLAM_${k}`, 'flam', name, 'Two hits close together.']),
];
const stepKey = (name, half, i) => `${name}_${AB[half]}${i + 1}`, laneKey = (name) => upTo(2).flatMap((h) => upTo(STEPS).map((i) => stepKey(name, h, i)));
const PATTERN = table([
  ['VARI', 'VARIATION', PLAY, list('A', 'B', 'A and B'), 0, 'The half of the pattern that plays.'], ['SCALE', 'SCALE', PLAY, list('8th triplet', '16th triplet', '16th', '32nd'), 2, 'The note value of one step.'],
  ...AB.map((x) => [`LAST_${x}`, `Last step ${x}`, PLAY, STEPS, STEPS, `The step after which half ${x} starts again.`, { min: 1, control: 'number' }]),
  ...ROWS.flatMap(([name, , label, help]) => upTo(2).flatMap((h) => upTo(STEPS).map((i) => [stepKey(name, h, i), `${AB[h]}${i + 1} ${label}`, GRID, onOff, 0, help]))),
]);
const patternFile = inFile([
  ...['VARI', 'SCALE', 'LAST_A', 'LAST_B'].map((k) => plain(PATTERN, k, k, /^LAST/.test(k) ? 1 : 0)),
  ...['STEP_ACC', 'STEP_REV', 'STEP_ECHO', 'STEP_SC', ...PARTS.map(([k]) => `STEP_${k}`), ...PARTS.map(([k]) => `ACC_${k}`), 'WEAK_ACC', ...PARTS.map(([k]) => `FLAM_${k}`)].flatMap((name) => upTo(2).map((h) => {
    const keys = upTo(STEPS).map((i) => stepKey(name, h, i));
    return [`${name}${h + 1}`, (d) => keys.reduce((n, k, i) => n | get(PATTERN, d, k) << i, 0), (d, v) => keys.forEach((k, i) => writeParam(d, PATTERN.by.get(k), v >> i & 1)), 0, 65535];
  })),
]);
const stepGrid = ({ data }) => {
  const now = nowOf(data), used = (i) => (i % STEPS) < get(PATTERN, now(), i < STEPS ? 'LAST_A' : 'LAST_B');
  return {
    length: 2 * STEPS, stepLabel: (i) => `${AB[i >> 4]}${(i & 15) + 1}`,
    groups: [{ key: 'step', label: 'Instruments' }, { key: 'all', label: 'All instruments' }, { key: 'acc', label: 'Accents' }, { key: 'flam', label: 'Flams', folded: true }],
    lanes: ROWS.map(([name, group, label, hint]) => { const steps = laneKey(name).map((k) => PATTERN.by.get(k)); return { ...switchLane, height: 22, label, hint, group, kind: 'bar', steps, min: 0, max: 1, zero: 0, blank: (i) => !used(i) }; }),
  };
};

// ------------------------------------------------------------------ the pages
const KINDS = {
  kit: { what: 'kit', is: (t) => /^\s*BD_NUM\s*\(/m.test(t), read: (t) => kitFile.read(t, KIT.init()), write: kitFile.write, numbers: [['Kit', 1, 16]], file: (n) => `TR8_KIT${n}.PRM` },
  pattern: { what: 'pattern', is: (t) => /^\s*STEP_BD1\s*\(/m.test(t), read: (t) => patternFile.read(t, PATTERN.init()), write: patternFile.write, numbers: [['Pattern', 1, 16]], file: (n) => `TR8_PTN${n}.PRM` },
};
const PAGE = { panel: 'Knobs', kit: 'Kit', pattern: 'Pattern' }, NAMES = PARTS.map(([, name]) => name);
const fileNote = 'Backup files only: the unit has no message for this. Put a saved file into the folder RESTORE of the unit in its backup mode.';
const choosePattern = { label: 'Pattern…', title: 'Changes to another pattern on the unit', run: async (api) => {
  const r = await api.form('Pattern on the unit', [{ key: 'n', label: 'Pattern', type: 'select', value: '0', options: upTo(16).map((i) => ({ value: String(i), label: String(i + 1) })) }], 'Change');
  if (r) await api.send([0xc0 | channelOf(api.ctx), Number(r.n)]);
} };
const pages = [
  controlObject(UNIT, PANEL, {
    key: 'panel', page: PAGE.panel, icon: '◆', label: 'Knobs', groupInfo: { 'BASS DRUM': { envelope: false } }, layout: [MAIN, ...NAMES, REV, FX, EXT, SCAT].map((group) => ({ group })), actions: [...transport(UNIT), choosePattern],
    note: 'The knobs of the unit move this page too. The unit cannot send the positions it has now.',
    generator: { exclude: [MAIN, EXT, SCAT], parts: [...NAMES, REV, FX].map((g) => ({ key: g, label: g, groups: [g] })) }, ...wholeTranslator('roland-tr8', 'kit', () => PANEL.init(), 'TR-8 knobs'),
  }),
  fileObject(UNIT, KINDS.kit, { key: 'kit', page: PAGE.kit, icon: '▤', label: 'Kit', size: KIT.size, params: KIT.params, init: () => KIT.init(), layout: NAMES.map((group) => ({ group })), note: fileNote }),
  fileObject(UNIT, KINDS.pattern, { key: 'pattern', page: PAGE.pattern, icon: '▦', label: 'Pattern', size: PATTERN.size, params: PATTERN.params, init: () => PATTERN.init(), layout: [{ group: PLAY }, { group: GRID, wide: true }], groupInfo: { [GRID]: { pattern: stepGrid, note: 'Each cell switches one step on or off. A1 to A16 are the first half, B1 to B16 the second half.' } }, note: fileNote }),
];

export default airDef({
  unit: UNIT, pages, programs: 16, extra: { 120: 'All sounds off', 123: 'All notes off' },
  coverage: 'Plays all 50 controllers of the knobs, both ways, and changes the pattern. Opens and saves kits and patterns as backup files. The files are checked with its own OS 1.61 in an emulator, the controllers are read from its code. Not checked on hardware.',
  ports: { input: /TR-?8(?!\d|S)/i, output: /TR-?8(?!\d|S)/i },
  unitSetup: [{ name: 'MIDI channel', value: 'the channel chosen here', where: 'the MIDI channel setting of the unit', need: 'notes, controllers and pattern changes in both directions.', more: 'Play and Stop work only while the unit follows the clock of this connection.' }],
  files: filesOf(UNIT, KINDS, (k) => PAGE[k]),
  midiNotes: [
    'Notes: 36 bass drum, 38 snare drum, 43 low tom, 47 mid tom, 50 hi tom, 37 rim shot, 39 hand clap, 42 closed hi-hat, 46 open hi-hat, 49 crash cymbal, 51 ride cymbal.',
    'Program change 1 to 16 selects the pattern.',
  ],
  _test: { PANEL, KIT, PATTERN, KINDS, PARTS, ROWS, stepKey },
});
