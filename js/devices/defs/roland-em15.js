// Roland EM-15 OR Oriental Creative Keyboard (2001), from its manual and the MIDI Implementation of the EM-50 / 30 / 20 / 10:
// roland-e96-common.js, docs/devices/roland-em15.md.
import { intelligentSynth } from './roland-e96-common.js';
import { EM15_STYLES, EM15_TONES, ORIENT_NOTES } from './roland-em15-data.js';

export default intelligentSynth({
  id: 'roland-em15', name: 'EM-15', tones: EM15_TONES, extraKits: [[116, 'ORIENT', ORIENT_NOTES]], styles: EM15_STYLES, options: { voices: 24, receiveBank: true },
  coverage: 'Edits the GS sound module of the EM-15 OR: 16 parts, both drum maps, reverb, chorus and master settings. Chooses styles and their sections. Made from the manuals, not checked on a unit.',
  unitSetup: [
    { name: 'MIDI TxRx', value: 'ALL', where: 'Function menu', need: 'every part.' },
    { name: 'Style PC', value: '10', where: 'Function menu', need: 'the choice of styles here.' },
    { name: 'Sync Rx', value: 'On', where: 'Function menu', need: 'Start and Stop.' },
  ],
  midiNotes: ['Parts of the arranger: 1 Accomp. 1, 2 A. Bass, 3 Accomp. 2, 4 Upper 1, 5 Accomp. 3, 6 Upper 2, 7 Accomp. 4, 8 Accomp. 5, 9 Accomp. 6, 10 A. Drums, 11 Lower, 12 M. Bass, 16 M. Drums.', 'User Programs and the oriental scale memories do not go over MIDI.'],
});
