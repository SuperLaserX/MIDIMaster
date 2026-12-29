// Roland E-96 Intelligent Synthesizer (1995), from its MIDI Implementation and manuals: roland-e96-common.js, docs/devices/roland-e96.md.
import { intelligentSynth } from './roland-e96-common.js';
import { E96_STYLES, TONES } from './roland-e96-data.js';
import { PART_SWITCHES } from './roland-e96-arranger.js';

export default intelligentSynth({
  id: 'roland-e96', name: 'E-96', sameAs: ['roland-e86'], tones: TONES, kitNames: ['STANDARD', 'ROOM', 'POWER', 'ELECTRONIC', 'TR-808', 'BRUSH', 'ORCHESTRA', 'SFX'], styles: E96_STYLES, switches: PART_SWITCHES,
  coverage: 'Edits the GS sound module of the E-96: 16 parts, both drum maps, reverb, chorus and master settings. Chooses styles and their sections, and switches the parts of the arranger. Made from the manuals, not checked on a unit.',
  unitSetup: [
    { name: 'GM/GS MODE', value: 'On', where: '[GM/GS MODE] button', need: 'the GS pages.', more: 'GS reset on these pages switches it on too. Bank select and NRPN work after a GS reset.' },
    { name: 'Basic Channel RX', value: 'On, 14', where: 'Master page: [F3] (Midi), hold [SHIFT] and press [F1] (Basic)', need: 'the part switches of the Arranger page.', more: 'It is off from the factory. Its filter PartSwtc must let the switches in. Another channel works too: choose it on the Arranger page.' },
    { name: 'Style channel RX', value: '10', where: 'Master page: [F3] (Midi), hold [SHIFT] and press [F2] (Style)', need: 'the choice of styles here.' },
    { name: 'Style Sync RX', value: 'Auto', where: 'Master page: [F3] (Midi), hold [SHIFT] and press [F4] (Sync)', need: 'Start and Stop.' },
  ],
  midiNotes: ['Parts of the arranger: 1 Acc. 1, 2 Acc. Bass, 3 Acc. 2, 4 Upper 1, 5 Acc. 3, 6 Upper 2, 7 Acc. 4, 8 Acc. 5, 9 Acc. 6, 10 Acc. Drums, 11 Lower, 12 Man. Bass, 16 Man. Drums.', 'Performance Memories, user styles and chord sequences are stored on disk by the unit; they do not go over MIDI.'],
});
