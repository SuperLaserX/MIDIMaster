// Lexicon 300L (1994), software 3.5L: a 300 with the LARC remote control. The editor is in lexicon-300-common.js.
import { makeDefinition } from './lexicon-300-common.js';

const { def, _test } = makeDefinition({
  model: '300L', id: 'lexicon-300l',
  coverage: 'Edits the setup and both effects live: the settings of the eleven algorithms, the levels, LFO, meters and MIDI patches. Reads and writes the 50 user setups, the 50 user effects, the program map and the settings. Reads the factory programs up to 128 and the event list. Checked with its own software (3.5L) in an emulator, not on hardware.',
  unitSetup: [
    { name: 'SysEx channel (CHL)', value: 'The channel chosen here', where: 'CTRL, page 5, slider 4', need: 'everything this editor reads and sends.', required: true, more: '"Find the channel" on the Effect A page tries all 16. Sliders 5 and 6 are the channels of the machines: for program changes and patches.' },
    { name: 'COPY PROTECT', value: 'OFF', where: 'CTRL, page 3', need: 'loads and stores over MIDI.', required: true, more: 'With protection on, the unit ignores whole setups and effects without a message. The editor switches it off before it stores.' },
    { name: 'AUTO', value: 'SYSEX', where: 'CTRL, page 5', need: 'the editor to follow the LARC.' },
  ],
  midiNotes: [
    'SysEx F0 06 03 <class and channel> ... F7. Class 0: what plays, the program map; 1: a register; 2: one value; 4: a request; 6: the remote display.',
    'A record is sent as nibbles, the low one first, then 9B D6 6B D9 and a 7-bit sum of the nibbles.',
    'The 300L keeps a whole effect without loading it: value 13 (or 14) of table 2 = 212 (or 213) then loads it.',
    'The unit sends factory programs above 128 with a byte that MIDI does not allow. The editor loads such an effect and reads it back.',
    'The unit refuses a cascade from B to A.',
  ],
});
export default def;
export { _test };
