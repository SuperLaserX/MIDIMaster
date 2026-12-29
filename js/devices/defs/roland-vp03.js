// Roland VP-03 (operating system 1.07): the panel as controllers, chords and patterns as backup files. docs/devices/roland-vp03.md.
import { table, controlObject, wholeTranslator, fileObject, filesOf, airDef, transport, linesOf, line, put, get, upTo, list, onOff, signed } from './roland-air-control.js';
import { notePattern } from './roland-air-notes.js';

const UNIT = 'VP-03', G = { bal: 'BALANCE', voc: 'VOCODER', human: 'HUMAN VOICE', str: 'STRINGS', pitch: 'PITCH SHIFT', vib: 'VIBRATO', play: 'Play' };
const sw = (cc) => ({ cc, how: 'switch' });
const SOUND = table([
  ['mic', 'DIRECT MIC', G.bal, 127, 0, 'The microphone without the effect.', { cc: 16 }], ['human', 'HUMAN', G.bal, 127, 100, 'The level of the choir.', { cc: 17 }], ['strings', 'STRINGS', G.bal, 127, 0, 'The level of the strings.', { cc: 18 }],
  ['vocOn', 'VOCODER', G.voc, onOff, 1, 'The voice of the microphone shapes the sound.', sw(80)], ['vocEns', 'ENSEMBLE', G.voc, onOff, 0, 'A wide chorus on the vocoder.', sw(91)], ['vocHold', 'HOLD', G.voc, onOff, 0, 'Holds the sound of the voice as it is now.', sw(66)],
  ['vocLevel', 'LEVEL', G.voc, 127, 100, 'The level of the vocoder.', { cc: 70 }], ['vocTone', 'TONE', G.voc, 127, 64, 'The brightness of the vocoder.', { cc: 71 }],
  ['formant', 'FORMANT', G.voc, 63, 0, 'Moves the sound of the voice up or down.', { min: -64, cc: 19, how: 'centre', format: signed }],
  ['male', 'MALE 8\'', G.human, onOff, 1, 'The low choir.', sw(81)], ['female', 'FEMALE 4\'', G.human, onOff, 0, 'The high choir. Keys below the split point play a male voice.', sw(82)], ['humanEns', 'ENSEMBLE', G.human, onOff, 1, 'A wide chorus on the choir.', sw(92)], ['humanAttack', 'ATTACK', G.human, 127, 0, 'How slowly the choir starts.', { cc: 75 }],
  ['strOn', 'STRINGS', G.str, onOff, 1, 'The strings play.', sw(83)], ['strAttack', 'ATTACK', G.str, 127, 0, 'How slowly the strings start.', { cc: 73 }], ['strTone', 'TONE', G.str, 127, 64, 'The brightness of the strings.', { cc: 74 }],
  ['shiftTime', 'TIME', G.pitch, 127, 0, 'How long the pitch takes to its place.', { cc: 12 }], ['shiftSet', 'SET', G.pitch, 127, 64, 'Where the pitch starts.', { cc: 13 }],
  ['shift', 'PITCH SHIFT', G.pitch, 127, 0, 'The amount of the pitch shift.', { cc: 14 }], ['shiftMode', 'MODE', G.pitch, { options: [[0, '1'], [1, '2'], [2, '3']] }, 0, 'The switch has AUTO, OFF and MANUAL. Which position has which number is not known.', { cc: 15 }],
  ['vibRate', 'RATE', G.vib, 127, 64, 'The speed of the vibrato.', { cc: 76 }], ['vibDepth', 'DEPTH', G.vib, 127, 0, 'The amount of the vibrato.', { cc: 77 }], ['vibDelay', 'DELAY TIME', G.vib, 127, 0, 'How long a note sounds before the vibrato starts.', { cc: 78 }],
  ['release', 'RELEASE', G.play, 127, 40, 'How long a note sounds after you let go.', { cc: 72 }], ['tune', 'TUNE', G.play, 63, 0, 'The pitch of the whole unit. 0 is the middle.', { min: -64, cc: 79, how: 'centre', format: signed }],
  ['porta', 'PORTAMENTO', G.play, onOff, 0, 'Notes glide.', sw(65)], ['portaTime', 'PORTAMENTO TIME', G.play, 127, 0, 'How long a glide takes.', { cc: 5 }],
  ['bend', 'Bend range', G.play, list('OFF', ...upTo(12).map((i) => `${i + 1} semitone${i ? 's' : ''}`), '2 octaves'), 2, 'How far the pitch bend goes.', { cc: 20 }],
]);

// ------------------------------------------------------------------ the 16 chords
const CHORDS = 16, NOTES = 6, LIST = 'Chords';
const CHORD = table(upTo(CHORDS).map((i) => i + 1).flatMap((n) => [
  [`count${n}`, 'Notes', LIST, NOTES, 1, 'How many notes the chord has.', { min: 1, control: 'number' }],
  ...upTo(NOTES).map((k) => [`c${n}_${k + 1}`, `Note ${k + 1}`, LIST, 127, 0, 'Semitones from the key you play.', { min: -128, format: signed, control: 'number', dynamic: (d) => ({ hidden: get(CHORD, d, `count${n}`) <= k }) }]),
]));
const readChords = (text) => {
  const d = CHORD.init();
  for (const [name, value] of linesOf(text)) {
    const n = /^CHORD (\d+)$/.exec(name)?.[1]; if (!CHORD.by.has(`count${n}`)) continue;
    const v = value.split(/\s+/).filter(Boolean).slice(0, NOTES); if (!v.length) v.push('0'); /* as the unit reads it */ put(CHORD, d, `count${n}`, String(v.length)); v.forEach((x, k) => put(CHORD, d, `c${n}_${k + 1}`, x));
  }
  return d;
};
const writeChords = (d) => upTo(CHORDS).map((i) => line(`CHORD ${i + 1}`, upTo(get(CHORD, d, `count${i + 1}`)).map((k) => get(CHORD, d, `c${i + 1}_${k + 1}`)).join(' '))).join('');
const PATTERN = notePattern({ steps: 16, voices: NOTES, scales: ['1/8 triplet', '1/16', '1/16 triplet', '1/32'], scale: 1, last: 16, gate: true });

// ------------------------------------------------------------------ the pages
const KINDS = {
  chord: { what: 'chord list', is: (t) => /^\s*CHORD 1\s*=/m.test(t), read: readChords, write: writeChords, numbers: [], file: () => 'TVP03_CHORD.PRM' },
  pattern: { what: 'pattern', is: (t) => /^STEP 1\s*=\s*REST=.*GATE=/m.test(t), read: PATTERN.read, write: PATTERN.write, numbers: [], file: () => 'TVP03_PATTERN.PRM' },
};
const PAGE = { sound: 'Panel', chord: 'Chords', pattern: 'Pattern' }, GROUPS = [G.voc, G.human, G.str, G.bal, G.pitch, G.vib, G.play];
const pages = [
  controlObject(UNIT, SOUND, {
    key: 'sound', page: PAGE.sound, icon: '◆', label: 'Panel', layout: GROUPS.map((group) => ({ group })), actions: transport(UNIT),
    note: 'The panel of the unit moves this page too. The unit cannot send the positions it has now.',
    generator: { exclude: [G.play], parts: GROUPS.slice(0, -1).map((g) => ({ key: g, label: g, groups: [g] })) }, ...wholeTranslator('roland-vp03', 'patch', () => SOUND.init(), 'VP-03 panel'),
  }),
  fileObject(UNIT, KINDS.chord, { key: 'chord', page: PAGE.chord, icon: '◇', label: 'Chords', size: CHORD.size, params: CHORD.params, init: () => CHORD.init(), layout: [{ group: LIST, wide: true, rows: upTo(CHORDS).map((i) => ({ label: String(i + 1), keys: [`count${i + 1}`, ...upTo(NOTES).map((k) => `c${i + 1}_${k + 1}`)] })) }], groupInfo: { [LIST]: { note: 'The 16 chords for one key. Each number is a distance in semitones from that key.' } }, note: 'A backup file only: the unit has no message for its chords. Open the file of your unit first: a saved file replaces all 16 chords. Disk mode: hold [MEMORY] at power on. Put the file into RESTORE, eject the drive, then press [PLAY/STOP].' }),
  fileObject(UNIT, KINDS.pattern, { key: 'pattern', page: PAGE.pattern, icon: '▦', label: 'Pattern', ...PATTERN.page, note: 'A backup file only: each pattern has a folder TVP03_PTN01 to TVP03_PTN16. This page keeps the notes. The recorded voice of a pattern is in the other files of its folder and stays as it is.' }),
];

export default airDef({
  unit: UNIT, pages, defaultChannel: 1, extra: { 1: 'Modulation', 4: 'Pitch pedal', 64: 'Hold' },
  coverage: 'Plays 28 controllers of the panel, both ways. Opens and saves the 16 chords and the notes of a pattern as backup files. Recorded voices: not edited. Checked with its own OS 1.07 in an emulator, not on hardware.',
  ports: { input: /VP-?03/i, output: /VP-?03/i },
  unitSetup: [{ name: 'CH', value: 'the channel chosen here', where: '[MEMORY] so that it lights. Hold [MEMORY] and press [2], then [1] to [16]', need: 'notes and controllers in both directions.', more: 'A new unit has channel 2. [MEMORY] and [3], then [1]: clock AUTO, right for Play and Stop. [2]: its own tempo only.' }],
  files: filesOf(UNIT, KINDS, (k) => PAGE[k]),
  midiNotes: ['Controllers 1 modulation, 4 pitch pedal, 64 hold, and pitch bend.', 'Switches are on from 64. Knobs have 0-127 here and 0-255 in the unit.'],
  _test: { SOUND, CHORD, PATTERN, KINDS },
});
