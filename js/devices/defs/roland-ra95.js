// Roland RA-95 Realtime Arranger (1995), from its MIDI Implementation and manual: roland-e96-common.js, docs/devices/roland-e96.md.
import { intelligentSynth } from './roland-e96-common.js';
import { E86_STYLES, RA95_TONES } from './roland-e96-data.js';

export default intelligentSynth({
  id: 'roland-ra95', name: 'RA-95', tones: RA95_TONES, styles: E86_STYLES, options: { receiveBank: true },
  coverage: 'Edits the GS sound module of the RA-95: 16 parts, both drum maps, reverb, chorus and master settings. Chooses styles and their sections. Made from the manuals, not checked on a unit.',
  unitSetup: [
    { name: 'SONG GM/GS', value: 'On', where: '[MODE SONG GM/GS] button', need: 'the GS pages.', more: 'GS reset on these pages switches it on too. In Arranger mode the unit takes fewer of these settings.' },
    { name: 'RSYN', value: 'Midi 1', where: '[PARAMETER], then [TRANSPOSE/SELECT]', need: 'Start and Stop of the styles.' },
  ],
  midiNotes: ['Parts of the arranger: 1 Acc. 1, 2 Acc. Bass, 3 Acc. 2, 4 Upper 1, 5 Acc. 3, 6 Upper 2, 7 Acc. 4, 8 Acc. 5, 9 Acc. 6, 10 Acc. Drums, 11 Lower, 12 Man. Bass, 16 Man. Drums.', 'User styles and songs are stored on disk by the unit; they do not go over MIDI.'],
});
