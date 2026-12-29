// Roland TR-09 (operating system 1.07): the knobs as controllers, patterns and tracks as backup files. docs/devices/roland-tr09.md.
import { table, controlObject, wholeTranslator, fileObject, filesOf, airDef, transport, chooser, tempoActions, linesOf, partsOf, line, put, get, limit, upTo, list, onOff, signed, lane, switchLane, windowField, nowOf } from './roland-air-control.js';

const UNIT = 'TR-09', MAIN = 'Unit', PLAY = 'Pattern', GRID = 'Steps', TRACKS = 'Track', BARLIST = 'Bars', STEPS = 32, BARS = 1000, PART = 32;
/** The instruments: [key in a file, name on the panel, controllers {name: number}, dynamic (weak, strong, flam) or not]. */
const PARTS = [
  ['BD', 'BASS DRUM', { TUNE: 20, ATTACK: 21, COMP: 22, DECAY: 23, LEVEL: 24 }, 1], ['SD', 'SNARE DRUM', { TUNE: 25, SNAPPY: 26, COMP: 27, TONE: 28, LEVEL: 29 }, 1],
  ['LT', 'LOW TOM', { TUNE: 46, DECAY: 47, LEVEL: 48 }, 1], ['MT', 'MID TOM', { TUNE: 49, DECAY: 50, LEVEL: 51 }, 1], ['HT', 'HI TOM', { TUNE: 52, DECAY: 53, LEVEL: 54 }, 1],
  ['RS', 'RIM SHOT', { TUNE: 55, DECAY: 56, LEVEL: 57 }], ['HC', 'HAND CLAP', { TUNE: 58, DECAY: 59, LEVEL: 60 }],
  ['CH', 'CLOSED HI-HAT', { TUNE: 61, DECAY: 62, LEVEL: 63 }, 1], ['OH', 'OPEN HI-HAT', { TUNE: 80, DECAY: 81, LEVEL: 82 }],
  ['CC', 'CRASH CYMBAL', { TUNE: 83, DECAY: 84, LEVEL: 85 }], ['RC', 'RIDE CYMBAL', { TUNE: 86, DECAY: 87, LEVEL: 88 }],
];
const HELP = { TUNE: 'The pitch of the instrument.', ATTACK: 'The click at the start.', COMP: 'The amount of compression.', DECAY: 'How long it sounds.', LEVEL: 'How loud it is.', SNAPPY: 'The noise of the snares.', TONE: 'How long the snare rattles.' };

// ------------------------------------------------------------------ the knobs
const KIT = table([
  ['accent', 'TOTAL ACCENT', MAIN, 127, 64, 'How strong the accented steps are.', { cc: 71 }],
  ...PARTS.flatMap(([k, name, ccs]) => Object.entries(ccs).map(([label, cc]) => [`${k.toLowerCase()}${label[0]}${label.slice(1).toLowerCase()}`, label, name, label === 'COMP' ? 100 : 127, label === 'COMP' ? 0 : label === 'LEVEL' ? 100 : 64, HELP[label], { cc, ...(label === 'COMP' ? { how: 'part' } : {}) }])),
]);

// ------------------------------------------------------------------ the pattern
const HITS = ['-', 'weak', 'strong', 'flam'], SCALES = ['1/8 triplet', '1/16', '1/16 triplet', '1/32'];
const LANES = [...PARTS.map(([k, name, , dynamic]) => [k, name, dynamic ? list('off', ...HITS.slice(1)) : onOff, dynamic ? 'Off, weak, strong, or two hits close together.' : 'The instrument plays at this step.']), ['TR', 'TRIGGER OUT', onOff, 'The step sends a pulse to the trigger output.'], ['TA', 'TOTAL ACCENT', onOff, 'All instruments play louder at this step.']];
const PATTERN = table([
  ['length', 'Last step', PLAY, STEPS, STEPS, 'The step after which the pattern starts again. A pattern has 32 steps in two parts.', { min: 1, control: 'number' }],
  ['scale', 'SCALE', PLAY, list(...SCALES), 1, 'The note value of one step.'], ['shuffle', 'SHUFFLE', PLAY, 501, 0, 'Moves every second step. 0 is even.', { min: -500, format: signed }],
  ['flam', 'FLAM', PLAY, 50, 36, 'The time between the two hits of a flam.'], ['chain', 'CHAIN', PLAY, onOff, 0, 'The pattern is chained: it plays on with the next one.'],
  ...upTo(STEPS).flatMap((i) => LANES.map(([k, name, what, help]) => [`${k}${i + 1}`, `Step ${i + 1} ${name}`, GRID, what, 0, help])),
]);
const PTN_KEYS = [['END_STEP', 'length', 1], ['SCALE', 'scale'], ['SHUFFLE', 'shuffle'], ['FLAM', 'flam'], ['CHAIN', 'chain']];
const readPattern = (text) => {
  const d = PATTERN.init();
  for (const [name, value] of linesOf(text)) {
    const own = PTN_KEYS.find(([f]) => f === name); if (own) put(PATTERN, d, own[1], value, own[2]);
    const n = /^STEP (\d+)$/.exec(name)?.[1]; if (!n || !PATTERN.by.has(`BD${n}`)) continue;
    const s = partsOf(value); for (const [k] of LANES) put(PATTERN, d, `${k}${n}`, s[k]?.[0]);
  }
  return d;
};
const writePattern = (d) => PTN_KEYS.map(([f, k, more = 0]) => line(f, get(PATTERN, d, k) - more)).join('') + upTo(STEPS).map((i) => line(`STEP ${i + 1}`, LANES.map(([k]) => `${k}=${get(PATTERN, d, `${k}${i + 1}`)}`).join(' '))).join('');
const stepGrid = ({ data }) => {
  const now = nowOf(data);
  return { length: STEPS, end: () => get(PATTERN, now(), 'length'), lanes: LANES.map(([k, name, what]) => lane(PATTERN, k, name, 0, STEPS, what === onOff ? { ...switchLane, height: 22 } : { height: 30, names: HITS, shortNames: ['-', 'w', 'S', 'F'] })) };
};

// ------------------------------------------------------------------ the track
const PER_GROUP = 16, patternName = (v) => `${Math.floor(v / PER_GROUP) + 1}-${(v % PER_GROUP) + 1}`;
const TRACK = table([
  windowField(TRACKS, 'Bar', BARS, PART),
  ['bars', 'Bars', TRACKS, BARS, 0, 'How many bars the track has.', { control: 'number' }],
  ['tempo', 'TEMPO', TRACKS, 30000, 12000, 'Beats in a minute.', { min: 4000, format: (v) => (v / 100).toFixed(2), parse: (t) => { const v = Math.round(100 * parseFloat(t)); return Number.isFinite(v) ? v : null; } }],
  ...upTo(BARS).map((i) => [`bar${i + 1}`, `Bar ${i + 1} Pattern`, BARLIST, 47, 0, 'The pattern of the bar: group 1 to 3, pattern 1 to 16.', { format: patternName }]),
]);
const readTrack = (text) => {
  const d = TRACK.init();
  for (const [name, value] of linesOf(text)) {
    if (name === 'BARS') put(TRACK, d, 'bars', value); else if (name === 'TEMPO') put(TRACK, d, 'tempo', value);
    const n = /^BAR (\d+)$/.exec(name)?.[1], v = Number(value); if (n) put(TRACK, d, `bar${n}`, v >= 0 && v < 48 ? value : '0');
  }
  return d;
};
const writeTrack = (d) => line('BARS', get(TRACK, d, 'bars')) + line('TEMPO', get(TRACK, d, 'tempo')) + upTo(get(TRACK, d, 'bars')).map((i) => line(`BAR ${i + 1}`, get(TRACK, d, `bar${i + 1}`))).join('');
const barGrid = ({ data }) => {
  const now = nowOf(data), first = PART * get(TRACK, now(), 'view'), length = Math.min(PART, BARS - first);
  return { length, stepLabel: (i) => String(first + i + 1), end: () => limit(get(TRACK, now(), 'bars') - first, 0, length), lanes: [lane(TRACK, 'bar', 'Pattern', first, length, { width: 6, names: upTo(48).map(patternName), show: patternName, parse: (t) => { const m = /^\s*([1-3])\D+(\d+)\s*$/.exec(t); return m && m[2] > 0 && m[2] <= PER_GROUP ? (m[1] - 1) * PER_GROUP + Number(m[2]) - 1 : null; }, hint: 'Type the group and the number of the pattern, for example 2-5.' })] };
};

// ------------------------------------------------------------------ the pages
const KINDS = {
  pattern: { what: 'pattern', is: (t) => /^\s*FLAM\s*=/m.test(t) && /^STEP 1\s*=\s*BD=/m.test(t), read: readPattern, write: writePattern, numbers: [['Bank', 1, 2], ['Pattern group', 1, 3], ['Pattern', 1, 16]], file: (a, g, n) => `TR09_PTN${a}_${g}_${String(n).padStart(2, '0')}.PRM` },
  track: { what: 'track', is: (t) => /^\s*BARS\s*=/m.test(t) && /^\s*TEMPO\s*=/m.test(t), read: readTrack, write: writeTrack, numbers: [['Bank', 1, 2], ['Track', 1, 4]], file: (a, n) => `TR09_TRACK${a}_${n}.PRM` },
};
const PAGE = { kit: 'Knobs', pattern: 'Pattern', track: 'Track' };
const fileNote = 'Backup files only: the unit has no message for its patterns and tracks. Disk mode: hold [START] at power on. Put a saved file into RESTORE, eject the drive, then press [ENTER].';
const pages = [
  controlObject(UNIT, KIT, {
    key: 'kit', page: PAGE.kit, icon: '◆', label: 'Knobs', groupInfo: { 'BASS DRUM': { envelope: false } }, layout: [MAIN, ...PARTS.map(([, name]) => name)].map((group) => ({ group })), actions: [...transport(UNIT), chooser(UNIT, 'Track', upTo(8).map((i) => [i, `Bank ${i < 4 ? 'I' : 'II'}, track ${(i & 3) + 1}`]), (_ctx, n) => [0xf3, n]), ...tempoActions(UNIT)],
    note: 'The knobs of the unit move this page too. The unit cannot send the positions it has now.',
    generator: { exclude: [MAIN], parts: PARTS.map(([k, name]) => ({ key: k, label: name, groups: [name] })) }, ...wholeTranslator('roland-tr09', 'kit', () => KIT.init(), 'TR-09 kit'),
  }),
  fileObject(UNIT, KINDS.pattern, { key: 'pattern', page: PAGE.pattern, icon: '▦', label: 'Pattern', size: PATTERN.size, params: PATTERN.params, init: () => PATTERN.init(), layout: [{ group: PLAY }, { group: GRID, wide: true }], groupInfo: { [GRID]: { pattern: stepGrid, note: 'A tall bar is a stronger hit: weak (w), strong (S), then flam (F), which is two hits.' } }, note: fileNote }),
  fileObject(UNIT, KINDS.track, { key: 'track', page: PAGE.track, icon: '♫', label: 'Track', size: TRACK.size, params: TRACK.params, init: () => TRACK.init(), layout: [{ group: TRACKS }, { group: BARLIST, wide: true }], groupInfo: { [BARLIST]: { pattern: barGrid, note: 'Each bar plays one pattern: the group, then its number.' } }, note: fileNote }),
];
const NOTES = 'Notes: 36 bass drum, 38 snare drum, 43 low tom, 47 mid tom, 50 hi tom, 37 rim shot, 39 hand clap, 42 closed hi-hat, 46 open hi-hat, 49 crash cymbal, 51 ride cymbal.';

export default airDef({
  unit: UNIT, tempo: true, pages, defaultChannel: 9, extra: { 123: 'All notes off' },
  coverage: 'Plays all 38 controllers of the knobs, both ways. Selects a track. Reads and sets the tempo over USB. Opens and saves patterns and tracks as backup files. Controllers and files are checked with its own OS 1.07 in an emulator. Not checked on hardware.',
  ports: { input: /TR-?09/i, output: /TR-?09/i },
  unitSetup: [{ name: 'CH', value: 'the channel chosen here', where: '[MENU]. Turn [TEMPO] to CH, press [ENTER], turn [TEMPO], press [ENTER]', need: 'notes and controllers in both directions.', more: 'A new unit has channel 10. [MENU] leaves the menu. "SYnC" must be AUtO, or this connection, for Play and Stop.' }],
  files: filesOf(UNIT, KINDS, (k) => PAGE[k]),
  midiNotes: [NOTES, 'Also 35 bass drum, 40 snare drum, 41 low tom, 45 mid tom, 48 hi tom, 44 closed hi-hat.', 'The unit sends its weak hits with velocity 50 and its strong hits with 80, more with total accent.'],
  _test: { KIT, PATTERN, TRACK, KINDS, PARTS, LANES },
});
