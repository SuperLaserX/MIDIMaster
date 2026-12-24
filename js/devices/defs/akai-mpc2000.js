// Akai MPC2000 (1997): sampling groovebox, V53. OS 1.72. See akai-mpc2k-common.js.
import { makeEditor } from './akai-mpc2k-common.js';

export default makeEditor({
  id: 'akai-mpc2000', model: 'MPC2000', decay: 0, numbered: false, end: true, names: 'sound000, sound001 ...', newName: 'NEW_PROGRAM_01', nameHelp: 'Up to 16 characters. The MPC2000 shows the name of the file: capitals, "_" for a space',
  dumpPage: 'SHIFT + 9, then DUMP', midiPage: 'SHIFT + 6, then MIDI',
  coverage: 'Reads and sends its sounds, WAV files too; edits its programs (pads, mixer, effects) in .PGM and .APS files and floppy images; volume, program choice and transport over MIDI. Sequences, songs and settings go by its disk only. Checked against its own OS 1.72 running in an emulator, not yet on a real MPC2000.',
});
