// Roland TB-03 (operating system 1.07): the knobs as controllers, patterns and tracks as backup files. docs/devices/roland-tb03.md.
import { table, controlObject, fileObject, filesOf, airDef, transport, linesOf, partsOf, line, put, get, limit, upTo, list, onOff, signed, lane, switchLane, windowField, nowOf } from './roland-air-control.js';
import { tb03Translator } from './roland-tb03-translate.js';

const UNIT = 'TB-03', G = { sound: 'Sound', acc: 'Accent and slide', fx: 'Overdrive and delay', play: 'Pattern', steps: 'Steps', track: 'Track', bars: 'Bars' };
const STEPS = 16, BARS = 256, PART = 32;

// ------------------------------------------------------------------ the knobs. [key, label, group, range, first, help, more]
const SOUND = table([
  ['tuning', 'TUNING', G.sound, 63, 0, 'The pitch of the whole unit. 0 is the middle.', { min: -64, cc: 104, how: 'centre', format: signed }],
  ['cutoff', 'CUT OFF FREQ', G.sound, 127, 64, 'The brightness of the filter.', { cc: 74 }],
  ['reso', 'RESONANCE', G.sound, 127, 0, 'The peak at the cut off frequency.', { cc: 71 }],
  ['envMod', 'ENV MOD', G.sound, 127, 64, 'How far the envelope moves the filter.', { cc: 12 }],
  ['decay', 'DECAY', G.sound, 127, 64, 'How long the envelope falls.', { cc: 75 }],
  ['accent', 'ACCENT', G.acc, 127, 64, 'How strong the accents are.', { cc: 16 }],
  ['slide', 'SLIDE', G.acc, onOff, 0, 'The next note glides from the last one.', { cc: 102, how: 'switch' }],
  ['overdrive', 'OVERDRIVE', G.fx, 100, 0, 'The amount of overdrive. 0 is off.', { cc: 17, how: 'part' }],
  ['delayTime', 'DELAY TIME', G.fx, 127, 64, 'The time between the repeats, or the length of the reverb when d.tyP is rEv.', { cc: 18 }],
  ['delayFb', 'DELAY FEEDBACK', G.fx, 127, 0, 'How many repeats you hear, or the amount of reverb. 0 is off.', { cc: 19 }],
]);

// ------------------------------------------------------------------ the pattern
const STATE = ['Rest', 'Note', 'Tie'];
const PATTERN = table([
  ['length', 'Last step', G.play, STEPS, STEPS, 'The step after which the pattern starts again.', { min: 1, control: 'number' }],
  ['triplet', 'TRIPLET', G.play, onOff, 0, 'Three steps in the time of two.'],
  ...upTo(STEPS).flatMap((i) => [
    [`state${i + 1}`, `Step ${i + 1} Time`, G.steps, list(...STATE), 0, 'Rest, a note, or a tie that holds the note before.'],
    [`note${i + 1}`, `Step ${i + 1} Pitch`, G.steps, 127, 48, 'The note. 48 is C3.'],
    [`accent${i + 1}`, `Step ${i + 1} ACCENT`, G.steps, onOff, 0, 'The step plays louder and brighter.'],
    [`slide${i + 1}`, `Step ${i + 1} SLIDE`, G.steps, onOff, 0, 'The step glides to the next one.'],
  ]),
]);
const readPattern = (text) => {
  const d = PATTERN.init();
  for (const [name, value] of linesOf(text)) {
    if (name === 'END_STEP') put(PATTERN, d, 'length', value, 1); else if (name === 'TRIPLET') put(PATTERN, d, 'triplet', value);
    const n = /^STEP (\d+)$/.exec(name)?.[1]; if (!n || !PATTERN.by.has(`state${n}`)) continue;
    const s = partsOf(value); for (const k of ['STATE', 'NOTE', 'ACCENT', 'SLIDE']) put(PATTERN, d, `${k.toLowerCase()}${n}`, s[k]?.[0]);
  }
  return d;
};
const writePattern = (d) => {
  const g = (k) => get(PATTERN, d, k);
  return line('END_STEP', g('length') - 1) + line('TRIPLET', g('triplet')) + upTo(STEPS).map((i) => line(`STEP ${i + 1}`, ['state', 'note', 'accent', 'slide'].map((k) => `${k.toUpperCase()}=${g(`${k}${i + 1}`)}`).join(' '))).join('');
};
const stepGrid = ({ data }) => {
  const now = nowOf(data), rest = (i) => get(PATTERN, now(), `state${i + 1}`) !== 1;
  return { length: STEPS, end: () => get(PATTERN, now(), 'length'), lanes: [
    lane(PATTERN, 'state', 'Time', 0, STEPS, { height: 40, names: STATE }), lane(PATTERN, 'note', 'Pitch', 0, STEPS, { input: 'note', blank: rest }),
    lane(PATTERN, 'accent', 'ACCENT', 0, STEPS, switchLane), lane(PATTERN, 'slide', 'SLIDE', 0, STEPS, switchLane),
  ] };
};

// ------------------------------------------------------------------ the track
const TRACK = table([
  windowField(G.track, 'Bar', BARS, PART),
  ['bars', 'Last bar', G.track, BARS, 32, 'The bar with D.C.: after it the track starts again at bar 1.', { min: 1, control: 'number' }],
  ['ds', 'D.S. bar', G.track, BARS, 1, 'The bar at which the track goes on when you press [D.S.].', { min: 1, control: 'number' }],
  ...upTo(BARS).flatMap((i) => [
    [`pattern${i + 1}`, `Bar ${i + 1} Pattern`, G.bars, 24, 1, 'The pattern the bar plays, 1 to 24.', { min: 1 }],
    [`transpose${i + 1}`, `Bar ${i + 1} Transpose`, G.bars, 48, 0, 'Semitones up or down.', { min: -48, format: signed }],
  ]),
]);
const readTrack = (text) => {
  const d = TRACK.init();
  for (const [name, value] of linesOf(text)) {
    if (name === 'BARS') put(TRACK, d, 'bars', value, 1); else if (name === 'DS_BAR') put(TRACK, d, 'ds', value, 1);
    const n = /^BAR (\d+)$/.exec(name)?.[1]; if (!n || !TRACK.by.has(`pattern${n}`)) continue;
    const s = partsOf(value), p = Number(s.PATTERN?.[0]); put(TRACK, d, `pattern${n}`, p >= 0 && p < 24 ? String(p) : '0', 1); put(TRACK, d, `transpose${n}`, s.TRANSPOSE?.[0]);
  }
  return d;
};
const writeTrack = (d) => line('BARS', get(TRACK, d, 'bars') - 1) + line('DS_BAR', get(TRACK, d, 'ds') - 1) + upTo(BARS).map((i) => line(`BAR ${i + 1}`, `PATTERN=${get(TRACK, d, `pattern${i + 1}`) - 1} TRANSPOSE=${get(TRACK, d, `transpose${i + 1}`)}`)).join('');
const barGrid = ({ data }) => {
  const now = nowOf(data), first = PART * get(TRACK, now(), 'view'), opt = { height: 72, width: 5 };
  return { length: PART, stepLabel: (i) => String(first + i + 1), end: () => limit(get(TRACK, now(), 'bars') - first, 0, PART), lanes: [lane(TRACK, 'pattern', 'Pattern', first, PART, { ...opt, names: upTo(24).map((i) => String(i + 1)) }), lane(TRACK, 'transpose', 'Transpose', first, PART, { ...opt, zero: 0 })] };
};

// ------------------------------------------------------------------ the pages
const KINDS = {
  pattern: { what: 'pattern', is: (t) => /^\s*TRIPLET\s*=/m.test(t) && /^STEP 1\s*=\s*STATE/m.test(t), read: readPattern, write: writePattern, numbers: [['Pattern group', 1, 4], ['Pattern', 1, 24]], file: (g, n) => `TB03_PTN${g}_${String(n).padStart(2, '0')}.PRM` },
  track: { what: 'track', is: (t) => /^\s*DS_BAR\s*=/m.test(t), read: readTrack, write: writeTrack, numbers: [['Track', 1, 7]], file: (n) => `TB03_TRACK${n}.PRM` },
};
const PAGE = { sound: 'Knobs', pattern: 'Pattern', track: 'Track' };
const fileNote = 'Backup files only: the unit has no message for its patterns and tracks. Disk mode: hold [RUN/STOP] at power on. Put a saved file into RESTORE, eject the drive, then press [TAP].';
const translator = tb03Translator(SOUND);
const pages = [
  controlObject(UNIT, SOUND, {
    key: 'sound', page: PAGE.sound, icon: '◆', label: 'Knobs', layout: [G.sound, G.acc, G.fx].map((group) => ({ group })), actions: transport(UNIT),
    note: 'The knobs of the unit move this page too. The unit cannot send the positions it has now. The waveform switch has no controller.',
    generator: { exclude: ['tuning', 'slide'], parts: [G.sound, G.acc, G.fx].map((g) => ({ key: g, label: g, groups: [g] })) }, ...translator,
  }),
  fileObject(UNIT, KINDS.pattern, { key: 'pattern', page: PAGE.pattern, icon: '▦', label: 'Pattern', size: PATTERN.size, params: PATTERN.params, init: () => PATTERN.init(), layout: [{ group: G.play }, { group: G.steps, wide: true }], groupInfo: { [G.steps]: { pattern: stepGrid, note: 'Time: a rest, a note, or a tie. Pitch: the MIDI note, 48 is C3.' } }, note: fileNote }),
  fileObject(UNIT, KINDS.track, { key: 'track', page: PAGE.track, icon: '♫', label: 'Track', size: TRACK.size, params: TRACK.params, init: () => TRACK.init(), layout: [{ group: G.track }, { group: G.bars, wide: true }], groupInfo: { [G.bars]: { pattern: barGrid, note: 'Pattern: the number 1 to 24 of the group of the track. Transpose: semitones.' } }, note: fileNote }),
];

export default airDef({
  unit: UNIT, pages, defaultChannel: 1, extra: { 64: 'Hold', 123: 'All notes off' },
  coverage: 'Plays all 10 controllers of the knobs, both ways. Opens and saves patterns and tracks as backup files: the unit has no message for them. Checked with its own OS 1.07 in an emulator, not on hardware.',
  ports: { input: /TB-?03/i, output: /TB-?03/i },
  unitSetup: [{ name: 'CH', value: 'the channel chosen here', where: 'Hold [FUNCTION], turn [VALUE] to CH, let go. Turn [VALUE], press [FUNCTION]', need: 'notes and controllers in both directions.', more: 'A new unit has channel 2. "SYnC" must be AutO, or this connection, for Play and Stop.' }],
  files: filesOf(UNIT, KINDS, (k) => PAGE[k]),
  midiNotes: [
    'Notes 12 to 108. Velocity 100 to 127 is an accent. The unit sends its own accents as 127 and other notes as 64.',
    'TUNING 104, CUT OFF FREQ 74, RESONANCE 71, ENV MOD 12, DECAY 75, ACCENT 16, OVERDRIVE 17, DELAY TIME 18, DELAY FEEDBACK 19, slide 102, hold 64.',
  ],
  _test: { SOUND, PATTERN, TRACK, KINDS },
});
