// Roland HP-330, HP-530 and HP-245 digital pianos, one MIDI Implementation for the three: roland-small-piano.js, docs/devices/roland-small-piano.md.
import { smallPiano, steps } from './roland-small-piano.js';

const ONE = ['Piano 1', 'Piano 2', 'Harpsichord', 'Vibraphone', 'Electric Piano 1', 'Electric Piano 2', 'Pipe Organ', 'Strings'];
const PAIRS = ONE.flatMap((a, i) => ONE.slice(i + 1).map((b) => `${a} + ${b}`)), SPLIT = ['Acoustic Bass / Piano 1', 'Acoustic Bass / Piano 2', 'Strings / Harpsichord', 'Acoustic Bass / Vibraphone', 'Acoustic Bass / Electric Piano 1', 'Acoustic Bass / Electric Piano 2', 'Pipe Organ / Harpsichord', 'Strings / Piano 1'];
/** Program number from 0; 2 is not used. */
export const TONES = [[0, ONE[0]], [1, ONE[1]], ...ONE.slice(2).map((n, i) => [3 + i, n]), ...PAIRS.map((n, i) => [9 + i, n]), ...SPLIT.map((n, i) => [37 + i, n])];
const DEPTH = ['1', '2', '3', '4', '5', '6', '7'];
const FIELDS = [
  ['balance', 'Dual balance', 'Tone', { at: [1, 0x0b], steps: ['9-1', '8-2', '7-3', '6-4', '5-5', '4-6', '3-7', '2-8', '1-9'].map((l, i) => [i ? 0x20 + i * 8 : 0, l, 0x20 + i * 8]) }, 4, 'Volume of the left and the right tone, for tones with +.'],
  ['volume', 'MIDI volume', 'Tone', { cc: 7 }, 127, 'Only for notes that come in by MIDI.'],
  ['reverbOn', 'Reverb', 'Effects', { cc: 91, onOff: true }, 1], ['reverb', 'Reverb depth', 'Effects', { at: [1, 3], steps: steps(DEPTH) }, 3],
  ['chorusOn', 'Chorus', 'Effects', { cc: 93, onOff: true }, 0], ['chorus', 'Chorus depth', 'Effects', { at: [1, 1], steps: steps(DEPTH) }, 3],
  ['resonance', 'Pedal resonance', 'Effects', { at: [1, 6], steps: steps(['Off', ...DEPTH.slice(1)]) }, 3, 'Resonance of the strings while the damper pedal is down.'],
  ['temperament', 'Temperament', 'Tuning', { temper: ['Equal', 'Just major', 'Just minor', 'Mean tone', 'Werckmeister', 'Kirnberger', 'Pythagorean'] }, 0],
  ['stretch', 'Tuning curve', 'Tuning', { at: [1, 0x0a], steps: [[0, '1: standard', 0], [1, '2: stretched', 1]] }, 1, 'For Piano 1 and Piano 2.'], ['tune', 'Master tuning', 'Tuning', { tune: true }, 0],
  ['rx', 'Receive', 'Receive channels', { rx: true }, 0, 'Channels that play the piano. The switches go out together.'],
];
export const hp = ({ id, name, revision }) => smallPiano({
  id, name, tones: TONES, fields: FIELDS, reply: [0x1a, 0, 0, 2, revision, 1, 0, 0],
  identity: (raw) => raw?.[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 0x41 && raw[6] === 0x1a && !raw[7] && !raw[8] && raw[9] === 2 && raw[10] === revision,
  coverage: `Edits the tone and its dual balance, reverb, chorus and pedal resonance, temperament, tuning curve, master tuning and the receive channels of the ${name}. Not covered: brilliance, transpose, key touch, split point, metronome and songs, for which it has no messages. Built from its manuals, not checked on a unit.`,
  unitSetup: [
    { name: 'Computer switch', value: 'MIDI', where: 'On the rear of the piano. Move it only while the piano is off.', need: 'the MIDI connectors.', required: true },
    { name: 'Receive channel', value: 'The channel on this page', where: 'Hold [Transpose] and press [Pipe Organ], then [+] or [-]', need: 'everything this editor sends.', required: true, more: 'With ALL the transmit channel counts: hold [Transpose] and press [Electric Piano 2].' },
    { name: 'Transmit mode', value: '2', where: 'Hold [Transpose] and press [Chorus], then [+] or [-]', need: 'the page to follow the panel.', more: 'The piano goes back to mode 1 when it is switched on.' },
  ],
  follows: 'The page follows the panel of the piano in transmit mode 2.', midiNotes: ['Reverb set over MIDI is not kept with the tone: the next tone brings its own.', 'Volume changes only notes that come in by MIDI.'],
});
const HP330 = hp({ id: 'roland-hp330', name: 'HP-330', revision: 0 });
export const _test = HP330._test;
export default HP330.def;
