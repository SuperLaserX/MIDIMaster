// Lexicon 300 (1990), software 3.00. The editor is in lexicon-300-common.js.
import { makeDefinition } from './lexicon-300-common.js';

const { def, _test } = makeDefinition({
  model: '300', id: 'lexicon-m300',
  coverage: 'Edits the setup and both effects live: every setting of the eleven algorithms that the unit shows, the levels, LFO, meters and MIDI patches. Reads and writes the 50 user setups, the 50 user effects, the program map and the settings. Reads the factory programs and the event list. Checked with its own software (3.00) in an emulator, not on hardware.',
  unitSetup: [
    { name: 'SysEx channel (Sys)', value: 'The channel chosen here', where: 'CONTROL, page 2, CHNL', need: 'everything this editor reads and sends.', required: true, more: '"Find the channel" on the Effect A page tries all 16. MachA and MachB are other channels: for program changes and patches.' },
    { name: 'Copy Tools', value: 'ENABLE', where: 'CONTROL, page 8', need: 'loads and stores over MIDI.', required: true, more: 'On DISABLE the unit ignores whole setups and effects without a message. The editor switches it on before it stores.' },
    { name: 'Auto Mode', value: 'SYSEX', where: 'CONTROL, page 2, AUTO', need: 'the editor to follow the panel.' },
  ],
  midiNotes: [
    'SysEx F0 06 03 <class and channel> ... F7. Class 0: what plays, the program map; 1: a register; 2: one value; 4: a request; 6: the remote display.',
    'A record is sent as nibbles, the low one first, then 9B D6 6B D9 and a 7-bit sum of the nibbles.',
    'Load a whole setup in this order: the setup, its effects, then the levels one by one. A setup load leaves the mix levels at 0.',
    'The unit refuses a cascade from B to A.',
    'The answer to a request for the playing effect does not hold patches that were changed after the load. Ask for them as single values.',
  ],
});
export default def;
export { _test };
