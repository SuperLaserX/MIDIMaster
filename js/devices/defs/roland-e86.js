// Roland E-86 Intelligent Synthesizer (1993), from its manual: roland-e96-common.js, docs/devices/roland-e96.md.
import { intelligentSynth } from './roland-e96-common.js';
import { E86_STYLES, TONES } from './roland-e96-data.js';

const PLACE = (i) => `${'AB'[i >> 6]}${((i >> 3) & 7) + 1}${(i & 7) + 1}`;
export default intelligentSynth({
  id: 'roland-e86', name: 'E-86', sameAs: ['roland-e96'], tones: TONES, styles: E86_STYLES,
  programs: { label: 'User program', options: [[0, '#00'], ...Array.from({ length: 128 }, (_, i) => [i + 1, PLACE(i)])] },
  coverage: 'Edits the GS sound module of the E-86: 16 parts, both drum maps, reverb, chorus and master settings. Chooses styles, their sections and the user programs. Made from the manual, not checked on a unit.',
  unitSetup: [
    { name: 'GM/GS mode', value: 'On', where: 'the panel', need: 'the GS pages.', more: 'GS reset on these pages switches it on too.' },
    { name: 'BASIC MIDI CHANNEL', value: 'ON, 14', where: 'RX MIDI: BASIC MIDI CHANNEL', need: 'the choice of user programs here.' },
    { name: 'STYLE PROGRAM CHANGE MIDI CHANNEL', value: 'ON, 10', where: 'RX MIDI: STYLE PROGRAM CHANGE', need: 'the choice of styles here.' },
    { name: 'CLOCK MODE', value: 'AUTO 1', where: 'RX MIDI: CLOCK MODE', need: 'Start and Stop.' },
  ],
  midiNotes: ['Parts of the arranger: 1 Acc. 1, 2 Acc. Bass, 3 Acc. 2, 4 Upper 1, 5 Acc. 3, 6 Upper 2, 7 Acc. 4, 8 Acc. 5, 9 Acc. 6, 10 Acc. Drums, 11 Lower, 12 Man. Bass, 16 Man. Drums.', 'User programs and user styles do not go over MIDI.'],
});
