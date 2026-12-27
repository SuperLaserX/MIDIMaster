// Lexicon PCM 81: effects processor. The editor is in lexicon-pcm80-common.js.
import { makeDefinition } from './lexicon-pcm80-common.js';

const { def, _test } = makeDefinition({
  model: '81', id: 'lexicon-pcm81',
  coverage: 'Edits the program live: all 17 algorithms with all parameters, tempo delays, ten patches, soft row. Reads the 300 factory programs. Reads and writes the 50 registers, the setups, the settings, the program maps and the chains. Checked with its own software (1.00) in an emulator, not on hardware.',
  unitSetup: [
    { name: 'SysEx Rcv', value: 'On', where: 'Control button, the MIDI row', need: 'everything this editor reads and sends.', required: true, more: 'It is On on a unit started fresh.' },
    { name: 'DeviceID', value: 'The device ID chosen here', where: 'Control button, the MIDI row', need: 'everything this editor reads and sends.', required: true, more: 'It is 0 on a unit started fresh.' },
    { name: 'Automation', value: 'On', where: 'Control button, the MIDI row', need: 'the editor to follow the panel.', more: 'It can also be set from the Settings page here.' },
  ],
  midiNotes: [
    'SysEx F0 06 10 <device> <type> ... F7. Type 02: a program (706 bytes as nibbles, the low one first, then a 7-bit sum); 0B: one value; 13: a patch; 18: a setup; 03 to 07: program maps and chains.',
    'A request is 7F <type> <a> <b> 00 00 00. The unit answers 7C when it has nothing there. 7F 7F is the program that plays.',
    'Mem Protect stops only the Store button of the panel: a program for a register is stored all the same.',
    'Types 0C and 14 press buttons and turn knobs of the panel, 0D to 0F belong to a service monitor. The editor never sends them.',
    'Messages of a PCM 80 have another product number (07). The PCM 81 takes them too, but P4 is a factory bank here and not the registers. The Head Library changes a PCM 80 program into one for the PCM 81.',
  ],
});
export default def;
export { _test };
