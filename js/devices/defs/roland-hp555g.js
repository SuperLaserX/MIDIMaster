// Roland HP-555G digital piano (1998): its sound source behind MIDI IN, that of the KR-375 without the insertion effect. Send only.
// From its MIDI Implementation (January 1998) and owner's manual, not checked on a unit: docs/devices/roland-kr375.md.
import { krPiano } from './roland-kr17.js';
import { HP_ALL, HP_TONES } from './roland-kr375-data.js';
import { KITS, NOTES, setupOf } from './roland-kr375.js';

const NAME = 'HP-555G';
const UNIT = krPiano({
  id: 'roland-hp555g', name: NAME, effects: null, tones: HP_TONES, models: [[2, 3], [1, 3]], voices: 64, allTones: HP_ALL, kits: KITS, remainOnly: true,
  coverage: `Edits the sound source of the ${NAME} behind MIDI IN: 16 GS parts, drum maps, reverb and chorus. Not covered: the piano's own keys, styles, songs and panel settings, for which it has no messages. The unit cannot send its settings. Made from its manuals, not checked on a unit.`,
  unitSetup: setupOf(), midiNotes: NOTES,
});
export const _test = UNIT._test;
export default UNIT.def;
