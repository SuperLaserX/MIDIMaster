// Roland Classic C-20 and C-50 digital harpsichords (1988), one MIDI Implementation for the two: roland-small-piano.js, docs/devices/roland-small-piano.md.
import { smallPiano, steps } from './roland-small-piano.js';

const HARPSI = ["8' I", "8' II", "8' + 8'", "8' + 4'", 'Lute'], plus = (n, from) => HARPSI.map((h, i) => [from + i, `${h}, ${n}`]);
export const TONES = [...HARPSI.map((h, i) => [i, h]), [5, 'Strings'], [6, 'Pipe Organ I'], [7, 'Pipe Organ II'], ...plus('Strings', 8), ...plus('Pipe Organ I', 16), ...plus('Pipe Organ II', 28)];
const ONOFF = [[0, 'Off', 0], [1, 'On', 0x7f]];
export const harpsichord = ({ id, name }) => smallPiano({
  id, name, tones: TONES, fixedDevice: true,
  fields: [
    ['volume', 'MIDI volume', 'Tone', { cc: 7 }, 127, 'Only for notes that come in by MIDI, and only for Strings and Pipe Organ.'],
    ['touch', 'Touch, harpsichord', 'Touch', { at: [0, 3], steps: ONOFF }, 0, 'How hard you play changes the volume of the harpsichord tones.'], ['touchHold', 'Touch, strings and organ', 'Touch', { at: [0, 4], steps: ONOFF }, 0, 'How hard you play changes the volume of the sustained tones.'],
    ['reverb', 'Reverb', 'Reverb', { at: [0, 1], steps: [[0, 'Off', 0], [1, 'Room', 0x30], [0x40, 'Hall', 0x70]] }, 1], ['decay', 'Reverb time', 'Reverb', { at: [0, 2], steps: steps(['1', '2', '3', '4', '5', '6', '7', '8']) }, 3],
    ['temperament', 'Temperament', 'Tuning', { temper: ['Equal', 'Just major', 'Just minor', 'Mean tone', 'Werckmeister', 'Kirnberger'] }, 0],
    ['multi', 'Multi timbre mode', 'MIDI', { at: [0, 0], steps: [[1, 'Off', 0x7f], [0, 'On', 0]] }, 0, 'On: channel 11 plays the harpsichord, channel 14 strings or organ, each with its own program change. The Tone list of this page does nothing then.'],
  ],
  coverage: `Edits the tone, touch, reverb and its time, temperament, root note and the multi timbre mode of the ${name}. Not covered: tuning, brilliance, detune, transpose and the level of the reverb, for which it has no messages. Built from its manuals, not checked on a unit.`,
  unitSetup: [{ name: 'MIDI channel', value: 'The channel on this page', where: 'Hold the MIDI button and press a key: the lowest F is 1, F# is 2', need: 'the tone and the volume.', required: true, more: 'It is 1 when the unit is switched on.' }],
  follows: 'The page follows the reverb time, touch and temperament of the panel. Tone and reverb go out when the unit was switched on with the MIDI button held.', midiNotes: ['Reverb set over MIDI is not kept with the tone.', 'Program changes do nothing when the unit was switched on with 8\' I held.'],
});
const C20 = harpsichord({ id: 'roland-c20', name: 'C-20' });
export const _test = C20._test;
export default C20.def;
