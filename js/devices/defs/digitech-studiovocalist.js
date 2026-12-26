// DigiTech Studio Vocalist (OS 1.02), a vocal harmony processor: the editor from its own OS; see docs/devices/digitech-studiovocalist.md.
// Messages, memory and simulator: digitech-vocalist-core.js; the controls of a program: digitech-vocalist-program.js; the pages:
// digitech-vocalist-editor.js. The Vocalist Workstations use the same modules.
import * as X from './digitech-studiovocalist-common.js';
import * as P from './digitech-studiovocalist-program.js';
import { makeEditor } from './digitech-vocalist-editor.js';

export const M = makeEditor(X, P, { family: 'digitech-studiovocalist', relatives: ['digitech-vocalist-ws'], def: {
  unitSetup: [
    { name: 'MIDI channel, System', value: 'The editor\'s channel, or omni', where: 'Utilities, MIDI, Chan', need: 'everything: SysEx and program changes use it.', required: true, more: 'New units use 1. Do not share this channel with another DigiTech unit: SysEx for that unit makes this one ignore MIDI until you press Exit.' },
    { name: 'MIDI Prog Select', value: 'receive', where: 'Utilities, MIDI, Prog', need: 'Play, and hearing a program after Store.', more: 'It is on when the unit is new.' },
  ],
  coverage: 'Edits programs with their styles, mix, eight harmonies and custom notes, songs, settings, controllers and maps, and stores programs and songs. The unit sends its memory only from its own Dump pages: the editor says how. OS 1.02. Checked with the unit\'s own OS in an emulator, not on hardware.',
  identity: false,
  panelDump: { text: 'press Utilities, MIDI and Dump. Go through the pages "dump all programs", "dump all songs" and "dump utility settings" and press Store on each', quiet: 20000 },
  midiNotes: [
    'SysEx F0 00 00 10 <channel - 1> 24 <command> <data> F7. Seven bytes travel as eight: the first holds their high bits.',
    'The unit answers no request. It sends its memory when Store is pressed on its Dump pages: 41h the program memory, 42h one program with everything it uses, 44h and 45h songs, 46h controllers and maps, 43h settings.',
    'The editor writes records into exact places with 41h. It leaves out messages that would write past the end of a table, because the unit does not check that.',
    'Notes on the key and harmony channel set the key, chords and CC 16 the harmony. CC 17 and 18 step through a song. A program change loads a program through the program map, a song select a song.',
  ],
} });
export const { def } = M;
export default def;
