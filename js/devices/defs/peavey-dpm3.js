// Peavey DPM V3, the rack version of the DPM 3 (OS 1.40). The DPM 3 keyboard has other messages (device 02 01) that this editor does not know.
import { MODELS } from './peavey-dpm-data.js';
import { definition } from './peavey-dpm-common.js';

const made = definition(MODELS.v3, {
  coverage: 'Edits every value of a program, live. Reads and stores the 200 programs, the 10 drum kits and the settings, and moves samples as WAV files both ways. For the rack model DPM V3; the DPM 3 keyboard uses other messages. Checked with its own OS 1.40 in an emulator, not yet on hardware.',
  unitSetup: [
    { name: 'SYSTEMX', value: 'RECEV', where: 'MIDI receive filters, on the unit', need: 'everything in this editor.' },
    { name: 'MIDI channel', value: 'the one you choose above', where: 'MIDI menu, on the unit', need: 'everything in this editor.' },
    { name: 'PROGRAMS', value: 'RECEV', where: 'MIDI receive filters, on the unit', need: 'selecting programs from here.' },
    { name: 'Model', value: 'DPM V3, OS 1.40', where: 'The display at power on', need: 'everything in this editor.', more: 'The DPM 3 keyboard has another format.' },
  ],
  midiNotes: [
    'A program: F0 00 00 1B 02 02 ch 01 nn F7 asks for program nn of the bank selected, 00 nn with 476 nibbles answers. Sent back, it goes to the edit buffer; 06 nn stores that.',
    'One value: F0 00 00 1B 02 02 ch 0B pp pp vv vv F7, the place in the program as two 7-bit numbers, the value as two nibbles.',
    'CC 32 (0 or 1) selects the bank, then a program change 0 to 99.',
  ],
});
export default made.def;
export const _test = made.test;
