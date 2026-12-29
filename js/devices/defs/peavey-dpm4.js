// Peavey DPM 4 (OS 1.02).
import { MODELS } from './peavey-dpm-data.js';
import { definition } from './peavey-dpm-common.js';

const made = definition(MODELS.dpm4, {
  coverage: 'Edits every value of a program, reads and stores the 100 programs, the 10 drum kits and the settings, and moves samples as WAV files both ways. A change is heard after a store: the unit takes whole stored programs only. Checked with its own OS 1.02 in an emulator, not yet on hardware.',
  unitSetup: [
    { name: 'SysX', value: 'RECV', where: 'MIDI menu, on the unit', need: 'everything in this editor.' },
    { name: 'InCh', value: 'the one you choose above', where: 'MIDI menu, on the unit', need: 'everything in this editor.' },
    { name: 'Prog', value: 'RECV or BOTH', where: 'MIDI menu, on the unit', need: 'selecting programs from here.' },
  ],
  midiNotes: [
    'A program: F0 00 00 1B 02 0B ch 01 nn F7 asks, 00 nn with 456 nibbles answers. Sent back, it is stored at once.',
    'The unit does not take the last byte of a dump: of a program, the fourth value of the second effect of FX2.',
  ],
});
export default made.def;
export const _test = made.test;
