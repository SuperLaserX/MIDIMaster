// Roland EM-10 Creative Keyboard (1999), from its MIDI Implementation and manual: roland-e96-common.js, docs/devices/roland-em15.md.
import { intelligentSynth } from './roland-e96-common.js';
import { EM10_STYLES, EM10_TONES } from './roland-em15-data.js';

export default intelligentSynth({
  id: 'roland-em10', name: 'EM-10', tones: EM10_TONES, styles: EM10_STYLES, options: { voices: 24, receiveBank: true },
  coverage: 'Edits the GS sound module of the EM-10: 16 parts, both drum maps, reverb, chorus and master settings. Chooses styles and their sections. Made from the manuals, not checked on a unit.',
  unitSetup: [{ name: 'Local', value: 'On', where: 'Hold [METRONOME], then TEMPO [-] / [+]', need: 'its own keys and Recorder to play its sounds.', more: 'All parts always receive MIDI. The unit returns to On when you switch it off.' }],
  midiNotes: ['Parts of the arranger: 1 Acc. 1, 2 A. Bass, 3 Acc. 2, 4 Upper, 5 Acc. 3, 7 Acc. 4, 8 Acc. 5, 9 Acc. 6, 10 A. Drums, 11 Lower, 16 M. Drums.', 'User Programs do not go over MIDI.'],
});
