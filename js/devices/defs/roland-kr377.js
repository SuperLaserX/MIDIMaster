// Roland KR-377, KR-277 and HP-557R digital pianos: roland-kr17.js with 40 insertion effects and their identities. The names of the tones are those of the GS list.
import { krPiano, smallEffects, STANDARD_TONES } from './roland-kr17.js';

const { def, _test } = krPiano({
  id: 'roland-kr377', name: 'KR-377', effects: smallEffects, tones: STANDARD_TONES, models: [[2, 9], [1, 9], [6, 3]], 
  footageOf: 'KR-377 only, for parts that play a drawbar organ tone. The KR-277 and HP-557R have no footage.',
  coverage: 'Edits the sound source of the KR-377, KR-277 and HP-557R behind MIDI IN: 16 GS parts, drum maps, reverb, chorus, 40 insertion effects, organ footage (KR-377). Not covered: the piano\'s own keys, styles, songs and panel settings, for which it has no messages. The unit cannot send its settings. Built from the MIDI Implementation, not checked on a unit.',
  midiNotes: ['Tone names are those of the GS list. The names on the panel can differ.'],
});
export { _test };
export default def;
