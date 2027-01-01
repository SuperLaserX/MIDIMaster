// Roland KR-375 digital piano (1998): its sound source behind MIDI IN, that of roland-e500.js with an effect depth for each part. Send only.
// From its MIDI Implementation (March 1998) and owner's manual, not checked on a unit: docs/devices/roland-kr375.md.
import { krPiano } from './roland-kr17.js';
import { KR_ALL, KR_TONES, KR375_EFFECTS } from './roland-kr375-data.js';

const NAME = 'KR-375';
/** 1: the computer switch; 2: nothing may play. Both pianos have them. */
export const setupOf = () => [
  { name: 'Computer switch', value: 'MIDI', where: 'On the bottom of the unit. Move it only while the unit is off.', need: 'everything this editor sends.', required: true },
  { name: 'Songs and accompaniment', value: 'Stopped', where: 'Stop playback and recording.', need: 'the pages here to match the unit.' },
];
export const KITS = ['STANDARD', 'ROOM', 'POWER', 'ELECTRONIC', 'TR-808', 'JAZZ', 'BRUSH', 'ORCHESTRA', [56, 'SOUND EFFECT']];
export const NOTES = ['The button All tones has every tone and drum set of the manual. The Tone list of a part has only the GS list.', 'Tones with * need Receive bank LSB On in their part.', 'Use one MIDI In connector only: the rear one or the one on the bottom.'];

const UNIT = krPiano({
  id: 'roland-kr375', name: NAME, effects: KR375_EFFECTS, tones: KR_TONES, models: [[2, 3], [1, 3]], voices: 64, allTones: KR_ALL, kits: KITS, footage: false,
  coverage: `Edits the sound source of the ${NAME} behind MIDI IN: 16 GS parts, drum maps, reverb, chorus and 40 insertion effects. Not covered: the piano's own keys, styles, songs and panel settings, for which it has no messages. The unit cannot send its settings. Made from its manuals, not checked on a unit.`,
  unitSetup: setupOf(),
  midiNotes: [...NOTES, 'The manual gives the two pitch shifters exchanged numbers. If one sounds like the other, take the other.'],
});
export const _test = UNIT._test;
export default UNIT.def;
