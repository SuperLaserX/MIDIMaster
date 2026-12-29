// Roland TR-08 (operating system 1.08): the knobs as controllers, patterns and tracks as backup files. docs/devices/roland-tr08.md.
import { table, controlObject, wholeTranslator, fileObject, filesOf, airDef, transport, tempoActions, linesOf, line, put, get, limit, upTo, list, onOff, signed, lane, switchLane, windowField, nowOf } from './roland-air-control.js';

const UNIT = 'TR-08', MAIN = 'Unit', PLAY = 'Pattern', GRID = 'Steps', TRACKS = 'Track', BARLIST = 'Bars', SLOTS = 32, BARS = 1000, PART = 32;
/** The instruments in the order of the bits of a step: [key, name, controllers {name: number}]. */
const PARTS = [
  ['BD', 'BASS DRUM', { TUNE: 20, TONE: 21, COMP: 22, DECAY: 23, LEVEL: 24 }], ['SD', 'SNARE DRUM', { TONE: 25, SNAPPY: 26, COMP: 27, DECAY: 28, LEVEL: 29 }],
  ['LT', 'LOW TOM / CONGA', { TUNING: 46, DECAY: 47, LEVEL: 48 }], ['MT', 'MID TOM / CONGA', { TUNING: 49, DECAY: 50, LEVEL: 51 }], ['HT', 'HI TOM / CONGA', { TUNING: 52, DECAY: 53, LEVEL: 54 }],
  ['RS', 'RIM SHOT / CLAVES', { TUNE: 55, DECAY: 56, LEVEL: 57 }], ['CP', 'HAND CLAP / MARACAS', { TUNE: 58, DECAY: 59, LEVEL: 60 }],
  ['CH', 'CLOSED HIHAT', { TUNE: 61, DECAY: 62, LEVEL: 63 }], ['OH', 'OPEN HIHAT', { TUNE: 80, DECAY: 81, LEVEL: 82 }],
  ['CY', 'CYMBAL', { TONE: 83, DECAY: 84, LEVEL: 85 }], ['CB', 'COWBELL', { TUNE: 86, DECAY: 87, LEVEL: 88 }],
];
const HELP = { TUNE: 'The pitch of the instrument.', TUNING: 'The pitch of the instrument.', TONE: 'How bright it is.', COMP: 'The amount of compression.', DECAY: 'How long it sounds.', LEVEL: 'How loud it is.', SNAPPY: 'The noise of the snares.' };

// ------------------------------------------------------------------ the knobs
/** The menu of the unit counts TUNE and most of the DECAY values from -128 to +127; a controller has half of the steps. */
const tuneText = (v) => signed(v === 63 ? 127 : v === -1 ? -1 : 2 * v), decayText = (v) => signed(v === 127 ? 127 : 2 * v - 128);
const half = (at, top) => (t) => { const v = parseInt(t, 10); return Number.isFinite(v) ? limit(Math.round(v / 2) + at, at - 64, top) : null; };
const PANEL_DECAY = new Set([23, 81, 84]); // knobs of the panel, not in the menu: no number on the unit
const kindOf = (label, cc) => {
  if (label === 'TUNE' || label === 'TUNING') return [63, 0, { min: -64, how: 'centre', ...(label === 'TUNE' ? { format: tuneText, parse: half(0, 63) } : { format: signed }) }];
  if (label === 'COMP') return [100, 0, {}];
  if (label === 'DECAY' && !PANEL_DECAY.has(cc)) return [127, 64, { format: decayText, parse: half(64, 127) }];
  return [127, label === 'LEVEL' ? 100 : 64, {}];
};
const KIT = table([
  ['accent', 'ACCENT', MAIN, 127, 64, 'How strong the accented steps are.', { cc: 71 }],
  ...PARTS.flatMap(([k, name, ccs]) => Object.entries(ccs).map(([label, cc]) => { const [max, first, more] = kindOf(label, cc); return [`${k.toLowerCase()}${label[0]}${label.slice(1).toLowerCase()}`, label, name, max, first, HELP[label], { cc, ...more }]; })),
]);

// ------------------------------------------------------------------ the pattern
const SCALES = ['1/8 triplet', '1/16', '1/16 triplet', '1/32'], VIEWS = [['0A', '1st part, A'], ['0B', '1st part, B'], ['1A', '2nd part, A'], ['1B', '2nd part, B']];
/** The bits of a step, in the order of the file. */
const LANES = [['TR', 'TRIGGER OUT', 'The step sends a pulse to the trigger output.'], ['AC', 'ACCENT', 'All instruments play louder at this step.'], ...PARTS.map(([k, name]) => [k, name, 'The instrument plays at this step.'])];
const key = (view, lane2, slot) => `${view}${lane2}${slot}`, slotName = (i) => `${(i >> 1) + 1}${i & 1 ? '+' : ''}`;
const steps = (v) => (v ? `${Math.floor(v / 2)}${v & 1 ? '+' : ''}` : 'off');
const stepsIn = (min) => (t) => { const m = /^\s*(\d+)\s*(\+?)/.exec(t); return m ? limit(2 * m[1] + (m[2] ? 1 : 0), min, SLOTS) : /off/i.test(t) ? min : null; };
const PATTERN = table([
  ['view', 'Steps shown', PLAY, list(...VIEWS.map(([, name]) => name)), 0, 'The part and the variation in the grid below. This does not change the file.', { relayout: true, generator: false, control: 'select' }],
  ['length0', '1st part length', PLAY, SLOTS, SLOTS, 'The number of steps of the 1st part, 16 at most.', { min: 1, format: steps, parse: stepsIn(1) }],
  ['length1', '2nd part length', PLAY, SLOTS, 0, 'The number of steps of the 2nd part, which plays after the 1st one. With off, the pattern has one part.', { format: steps, parse: stepsIn(0) }],
  ['scale', 'SCALE', PLAY, list(...SCALES), 1, 'The note value of one step.'],
  ...VIEWS.flatMap(([v, shown]) => upTo(SLOTS).flatMap((i) => LANES.map(([k, name, help]) => [key(v, k, i + 1), `Step ${slotName(i)} ${name}, ${shown}`, GRID, onOff, k === 'TR' && i % 2 === 0 ? 1 : 0, help]))),
]);
const readPattern = (text) => {
  const empty = Object.fromEntries(PATTERN.params.filter((p) => p.group === GRID).map((p) => [p.key, 0])), d = PATTERN.init(empty); let part = null;
  for (const [name, value] of linesOf(text)) {
    if (name === 'SCALE') put(PATTERN, d, 'scale', value); else if (name === 'PART') part = { 0: 0, 1: 1 }[parseInt(value, 10)] ?? null; else if (part !== null && name === 'LENGTH') put(PATTERN, d, `length${part}`, value);
    const n = part === null ? 0 : Number(/^STEP (\d+)$/.exec(name)?.[1] ?? 0); if (n < 1 || n > SLOTS) continue;
    value.split(/\s+/).slice(0, 2).forEach((bits, k) => LANES.forEach(([l], i) => put(PATTERN, d, key(`${part}${'AB'[k]}`, l, n), bits[i] === '1' ? '1' : '0')));
  }
  return d;
};
const writePattern = (d) => line('SCALE', get(PATTERN, d, 'scale')) + [0, 1].map((part) => line('PART', part) + line('LENGTH', get(PATTERN, d, `length${part}`))
  + upTo(SLOTS).map((i) => line(`STEP ${i + 1}`, ['A', 'B'].map((v) => LANES.map(([l]) => get(PATTERN, d, key(`${part}${v}`, l, i + 1))).join('')).join(' '))).join('')).join('');
const stepGrid = ({ data }) => {
  const now = nowOf(data), [v] = VIEWS[get(PATTERN, now(), 'view')];
  return { length: SLOTS, stepLabel: (i) => (i & 1 ? '+' : String((i >> 1) + 1)), end: () => get(PATTERN, now(), `length${v[0]}`), lanes: LANES.map(([k, name]) => lane(PATTERN, v + k, name, 0, SLOTS, { ...switchLane, height: 22 })) };
};

// ------------------------------------------------------------------ the track
const PER_BANK = 16, BANKS = 16, patternName = (v) => `${Math.floor(v / PER_BANK) + 1}-${(v % PER_BANK) + 1}`;
const TRACK = table([
  windowField(TRACKS, 'Bar', BARS, PART),
  ['bars', 'Bars', TRACKS, BARS, 0, 'How many bars the track has.', { control: 'number' }],
  ['tempo', 'TEMPO', TRACKS, 30000, 13000, 'Beats in a minute.', { min: 4000, format: (v) => (v / 100).toFixed(2), parse: (t) => { const v = Math.round(100 * parseFloat(t)); return Number.isFinite(v) ? v : null; } }],
  ['shuffle', 'SHUFFLE', TRACKS, 900, 0, 'Moves every second step. 0 is even.', { min: -900, format: signed }],
  ...upTo(BARS).map((i) => [`bar${i + 1}`, `Bar ${i + 1} Pattern`, BARLIST, PER_BANK * BANKS - 1, 0, 'The pattern of the bar: bank 1 to 16, pattern 1 to 16.', { format: patternName }]),
]);
const readTrack = (text) => {
  const d = TRACK.init();
  for (const [name, value] of linesOf(text)) {
    if (['BARS', 'TEMPO', 'SHUFFLE'].includes(name)) put(TRACK, d, name.toLowerCase(), value);
    const n = /^BAR (\d+)$/.exec(name)?.[1], v = Number(value); if (n) put(TRACK, d, `bar${n}`, v >= 0 && v < PER_BANK * BANKS ? value : '0');
  }
  return d;
};
const writeTrack = (d) => ['bars', 'tempo', 'shuffle'].map((k) => line(k.toUpperCase(), get(TRACK, d, k))).join('') + upTo(get(TRACK, d, 'bars')).map((i) => line(`BAR ${i + 1}`, get(TRACK, d, `bar${i + 1}`))).join('');
const barGrid = ({ data }) => {
  const now = nowOf(data), first = PART * get(TRACK, now(), 'view'), length = Math.min(PART, BARS - first);
  const parse = (t) => { const [, b, n] = /^\s*(\d+)\D+(\d+)\s*$/.exec(t) ?? []; return b > 0 && b <= BANKS && n > 0 && n <= PER_BANK ? (b - 1) * PER_BANK + Number(n) - 1 : null; };
  return { length, stepLabel: (i) => String(first + i + 1), end: () => limit(get(TRACK, now(), 'bars') - first, 0, length), lanes: [lane(TRACK, 'bar', 'Pattern', first, length, { width: 6, names: upTo(PER_BANK * BANKS).map(patternName), show: patternName, parse, hint: 'Type the bank and the number of the pattern, for example 2-5.' })] };
};

// ------------------------------------------------------------------ the pages
const two = (n) => String(n).padStart(2, '0');
const KINDS = {
  pattern: { what: 'pattern', is: (t) => /^\s*PART\s*=/m.test(t) && /^STEP 1\s*=\s*[01]{13}/m.test(t), read: readPattern, write: writePattern, numbers: [['Bank', 1, BANKS], ['Pattern', 1, PER_BANK]], file: (b, n) => `TR08_PTN${two(b)}_${two(n)}.PRM` },
  track: { what: 'track', is: (t) => ['BARS', 'TEMPO', 'SHUFFLE'].every((k) => new RegExp(`^\\s*${k}\\s*=`, 'm').test(t)), read: readTrack, write: writeTrack, numbers: [['Track', 1, 12]], file: (n) => `TR08_TRACK${two(n)}.PRM` },
};
const PAGE = { kit: 'Knobs', pattern: 'Pattern', track: 'Track' };
const pages = [
  controlObject(UNIT, KIT, {
    key: 'kit', page: PAGE.kit, icon: '◆', label: 'Knobs', layout: [MAIN, ...PARTS.map(([, name]) => name)].map((group) => ({ group })), actions: [...transport(UNIT), ...tempoActions(UNIT)],
    note: 'The knobs of the unit move this page too. The unit cannot send the positions it has now. The switches between tom and conga, rim shot and claves, hand clap and maracas have no controller: use the unit.',
    generator: { exclude: [MAIN], parts: PARTS.map(([k, name]) => ({ key: k, label: name, groups: [name] })) }, ...wholeTranslator('roland-tr08', 'kit', () => KIT.init(), 'TR-08 kit'),
  }),
  fileObject(UNIT, KINDS.pattern, { key: 'pattern', page: PAGE.pattern, icon: '▦', label: 'Pattern', size: PATTERN.size, params: PATTERN.params, init: () => PATTERN.init(), layout: [{ group: PLAY }, { group: GRID, wide: true }], groupInfo: { [GRID]: { pattern: stepGrid, note: 'Each step has two halves: the column + is the second half, for a roll.' } }, note: 'Backup files only: the unit has no message for its patterns and tracks. Put a saved file into RESTORE, folder PTN_BANK and the two digits of the bank. Disk mode: hold [START/STOP] at power on. Eject the drive, then press [TAP].' }),
  fileObject(UNIT, KINDS.track, { key: 'track', page: PAGE.track, icon: '♫', label: 'Track', size: TRACK.size, params: TRACK.params, init: () => TRACK.init(), layout: [{ group: TRACKS }, { group: BARLIST, wide: true }], groupInfo: { [BARLIST]: { pattern: barGrid, note: 'Each bar plays one pattern: the bank, then its number.' } }, note: 'Backup files only: put a saved file into RESTORE, folder TRACK. Disk mode: hold [START/STOP] at power on. Eject the drive, then press [TAP].' }),
];

export default airDef({
  unit: UNIT, tempo: true, pages, defaultChannel: 9, extra: { 123: 'All notes off' },
  coverage: 'Plays all 38 controllers of the knobs, both ways. Reads and sets the tempo over USB. Opens and saves patterns and tracks as backup files. Controllers, notes and files are checked with its own OS 1.08 in an emulator. Not checked on hardware.',
  ports: { input: /TR-?08/i, output: /TR-?08/i },
  unitSetup: [
    { name: 'CH', value: 'the channel chosen here', where: '[MENU]. Turn [FINE] to CH, press [TAP], turn [FINE], press [TAP]', need: 'notes and controllers in both directions.', more: 'A new unit has channel 10. [MENU] leaves the menu.' },
    { name: 'SynC', value: 'AUtO, or this connection', where: 'the same menu as CH', need: 'Play and Stop.', more: 'The other values are "Int" (its own tempo only), "Midi" (MIDI IN) and "USb".' },
  ],
  files: filesOf(UNIT, KINDS, (k) => PAGE[k]),
  midiNotes: ['Notes: 36 bass drum, 38 snare drum, 43 low tom, 47 mid tom, 50 hi tom, 37 rim shot, 39 hand clap, 42 closed hihat, 46 open hihat, 49 cymbal, 56 cowbell.', 'Also 64 low conga, 63 mid conga, 62 hi conga, 75 claves, 70 maracas; 35 bass drum, 40 snare drum, 41 low tom, 45 mid tom, 48 hi tom, 44 closed hihat, 51 cowbell.'],
  _test: { KIT, PATTERN, TRACK, KINDS, PARTS, LANES },
});
