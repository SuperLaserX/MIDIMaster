// Roland E-500 Intelligent Keyboard (1997) and, with e500Family, the E-500 OR, E-300 and KR-75: one MIDI Implementation for the four (April 1998).
// Their sound source is that of roland-kr17.js with 64 voices, 40 effects of its own and more tones: docs/devices/roland-e500.md. Send only.
import { krPiano } from './roland-kr17.js';
import { ALL_TONES, E500_EFFECTS, TONES } from './roland-e500-data.js';

const KITS = ['STANDARD', 'ROOM', 'POWER', 'ELECTRONIC', 'TR-808', 'BRUSH', 'ORCHESTRA', 'SFX'];
const COMPOSER = { name: 'Composer', value: 'Stopped', where: 'Stop playback and recording.', need: 'everything this editor sends.', required: true, more: 'The unit takes no SysEx while the Composer is in use.' };
export const COMPUTER = { name: 'COMPUTER switch', value: 'MIDI', where: 'On the rear panel, beside the COMPUTER connector', need: 'the MIDI connectors.', required: true };
/** `setup`: more settings of the panel; `allTones`: the tones for the button All tones; `midiNotes`: more notes. */
export function e500Family({ id, name, setup = [], allTones = ALL_TONES, midiNotes = [], source = 'its manuals' }) {
  return krPiano({
    id, name, effects: E500_EFFECTS, tones: TONES, models: [[1, 3]], voices: 64, allTones, kits: KITS, remainOnly: true, controlDepth: 0x40,
    coverage: `Edits the sound source of the ${name} behind MIDI IN: 16 GS parts, drum maps, reverb, chorus and 40 insertion effects. Not covered: the keyboard's own parts, styles, songs and User Programs, for which it has no messages. The unit cannot send its settings. Made from ${source}, not checked on a unit.`,
    unitSetup: [...setup, COMPOSER],
    midiNotes: ['The button All tones has every tone of the manual. The Tone list of a part has only the GS list.', 'Tones with * need Receive bank LSB On in their part.', ...midiNotes],
  });
}
const E500 = e500Family({ id: 'roland-e500', name: 'E-500' });
export const _test = E500._test;
export default E500.def;
