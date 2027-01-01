// Roland FP-9 digital piano (1998): roland-small-piano.js, docs/devices/roland-small-piano.md.
import { smallPiano, steps } from './roland-small-piano.js';

const TONES = ['Full Grand 1', 'Full Grand 2', 'Honky-Tonk', 'Pop Piano', 'Classic Piano', 'Rock Piano', 'Stage Rhodes', 'SA Rhodes', 'FM E.Piano', 'Harpsichord', 'Clav 1', 'Clav 2', 'Vibraphone', 'Marimba', 'Glockenspiel', 'Ac.Bass', 'Finger Bass', 'Voice Bass', 'Orch. Strings', 'Synth Strings 1', 'Synth Strings 2', 'Jazz Scat', 'Choir 1', 'Choir 2'].map((n, i) => [i, n]);
const DEPTH = ['1', '2', '3', '4', '5', '6', '7', '8'];
const FP9 = smallPiano({
  id: 'roland-fp9', name: 'FP-9', tones: TONES, reply: [0x1a, 0, 0, 4, 0, 1, 0, 0], identity: { family: [0x1a, 0], model: [0, 4] },
  fields: [
    ['volume', 'MIDI volume', 'Tone', { cc: 7 }, 127, 'Only for notes that come in by MIDI.'],
    ['reverbOn', 'Reverb', 'Effects', { cc: 91, onOff: true }, 1], ['reverb', 'Reverb depth', 'Effects', { at: [1, 3], steps: steps(DEPTH) }, 3],
    ['chorusOn', 'Chorus', 'Effects', { cc: 93, onOff: true }, 0], ['chorus', 'Chorus depth', 'Effects', { at: [1, 1], steps: steps(DEPTH) }, 3],
    ['resonance', 'Pedal resonance', 'Effects', { at: [1, 6], steps: steps(['Off', ...DEPTH.slice(1)]) }, 3, 'Resonance of the strings while the damper pedal is down. For the six tones of Piano 1 and Piano 2.'],
    ['tune', 'Master tuning', 'Tuning', { tune: true }, 0],
  ],
  coverage: 'Edits the tone, reverb, chorus, pedal resonance and master tuning of the FP-9. Not covered: brilliance, transpose, key touch, balance, octave shift and split, for which it has no messages. Built from its manuals, not checked on a unit.',
  unitSetup: [
    { name: 'Computer switch', value: 'MIDI', where: 'On the rear panel. Move it only while the piano is off.', need: 'the MIDI connectors.', required: true },
    { name: 'MIDI channel', value: 'The channel on this page', where: 'Hold [Function] and press one of the lowest 16 keys, then [Function]', need: 'everything this editor sends.', required: true, more: 'It counts for the upper tone. In dual and split play the lower tone has the next channel.' },
    { name: 'MIDI mode', value: '1', where: 'Hold [Function] and press the key B7, then [Function]', need: 'the page to follow reverb and chorus.', more: 'Mode 1 is on when the piano is switched on. In mode 2 (C8) only the tone goes out.' },
  ],
  follows: 'The page follows the panel of the piano.', midiNotes: ['Each tone brings its own depth of reverb and chorus when it is selected.', 'Volume changes only notes that come in by MIDI.'],
});
export const _test = FP9._test;
export default FP9.def;
