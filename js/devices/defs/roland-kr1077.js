// Roland KR-1077, KR-977 and KR-577 digital pianos: roland-kr17.js with their identity. The names of the tones are those of the GS list.
import { krPiano, EFFECTS, STANDARD_TONES } from './roland-kr17.js';

const { def, _test } = krPiano({
  id: 'roland-kr1077', name: 'KR-1077', effects: EFFECTS, tones: STANDARD_TONES, models: [[0, 8]], 
  coverage: 'Edits the sound source of the KR-1077, KR-977 and KR-577 behind MIDI IN: 16 GS parts, drum maps, reverb, chorus, 54 insertion effects, organ footage. Not covered: the piano\'s own keys, styles, songs and panel settings, for which it has no messages. The unit cannot send its settings. Built from the MIDI Implementation, not checked on a unit.',
  midiNotes: ['Tone names are those of the GS list. The names on the panel can differ.'],
});
export { _test };
export default def;
