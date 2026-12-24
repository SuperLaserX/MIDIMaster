// Akai MPC2000 (1997): sampling groovebox, V53. OS 1.72. See akai-mpc2k-common.js.
import { makeEditor } from './akai-mpc2k-common.js';

export default makeEditor({
  id: 'akai-mpc2000', model: 'MPC2000', decay: 0, numbered: false, end: true, names: 'sound000, sound001 ...', newName: 'NEW_PROGRAM_01', nameHelp: 'Up to 16 characters. The MPC2000 shows the name of the file: capitals, "_" for a space',
  dumpPage: 'SHIFT + 9, then DUMP', midiPage: 'SHIFT + 6, then MIDI',
  coverage: 'Reads and sends sounds, WAV files too. Edits programs in .PGM and .APS files and floppy images. Volume, program selection and transport over MIDI. Not covered: sequences, songs, settings (disk only). Checked with its own OS 1.72 in an emulator, not on hardware.',
});
