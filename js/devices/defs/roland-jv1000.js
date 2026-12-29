// Roland JV-1000 (1993 music workstation), its synthesizer section: the JV-90's data without master volume and extra rhythm keys.
// From its manuals only (MIDI Implementation v1.00): docs/devices/roland-jv80.md. The sequencer has no SysEx data of its own.

import { JV1000_BLOCKS, JV90_WAVES, jv90Banks } from './roland-jv80-docs.js';
import { jv80Family } from './roland-jv80-family.js';

const { def, _test } = jv80Family({
  name: 'JV-1000', modelId: 'roland-jv1000', deviceIds: ['roland-jv90', 'roland-jv1000'], fromDocs: true, printed: true, keyboard: true, numbers8: true, extras: true, boardPatches: true,
  blocks: JV1000_BLOCKS, waves: JV90_WAVES, banks: jv90Banks(),
  protect: ' Exclusive protect must be OFF on the unit.',
  unitSetup: [
    { name: 'Exclusive Receive', value: 'ON', where: 'MIDI, SYS-EX MIDI page', need: 'everything this editor reads and sends.', required: true },
    { name: 'Unit-No', value: '17', where: 'MIDI, SYS-EX MIDI page', need: 'every SysEx message: it must match the device ID.', required: true, more: 'Unit number 17 is device ID 10 (hex). For another number set the device ID on this page to it.' },
    { name: 'Write Protect, Exclusive', value: 'OFF', where: 'WRITE, Protect, WRITE PROTECT page', need: 'storing in the internal memory.', when: 'you store', more: 'OFF at each power on. SysEx then writes to the memory even when Internal is ON.' },
  ],
  coverage: 'Edits the synthesizer of the JV-1000: patches, performances, rhythm set and system settings. Reads and writes the internal memory and a data card; presets and expansion board patches load into the editor. The sequencer and a Voice Expansion board are not edited. Built from Roland\'s manuals, not checked on a JV-1000.',
  systemNote: 'Unit number, exclusive receive, LCD contrast and Write Protect are only on the unit.',
});

export default def;
export { _test };
