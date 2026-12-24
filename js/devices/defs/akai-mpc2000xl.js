// Akai MPC2000XL (1999): sampling groovebox, V53. OS 1.20. See akai-mpc2k-common.js.
import { makeEditor } from './akai-mpc2k-common.js';

export default makeEditor({
  id: 'akai-mpc2000xl', model: 'MPC2000XL', decay: 5, numbered: true, end: false, names: 'MIDI_1, MIDI_2 ...', newName: 'NewPgm-A', nameHelp: 'Up to 16 characters',
  dumpPage: 'SHIFT + 9, then DUMP', midiPage: 'SHIFT + 6, F1-F4 for the drum, then DRUM',
  coverage: 'Reads and sends sounds, WAV files too. Edits programs in .PGM and .APS files and floppy images. Volume, program selection and transport over MIDI. Not covered: sequences, songs, settings (disk only). Checked with its own OS 1.20 in an emulator, not on hardware.',
});
