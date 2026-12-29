// Roland JV-80 (1991 keyboard): the JV-880's data without output selects and scale tunes, and with keyboard zones, pedals and
// the C1 slider. From its owner's manual only (MIDI Implementation v1.00): docs/devices/roland-jv80.md.

import { JV880_WAVES } from './roland-jv880-fw.js';
import { JV80_BLOCKS, JV80_BANKS } from './roland-jv80-docs.js';
import { jv80Family, PITCH_CENTS } from './roland-jv80-family.js';

const { def, _test } = jv80Family({
  name: 'JV-80', modelId: 'roland-jv80', fromDocs: true, printed: true, keyboard: true, numbers8: true, noOutputs: true, noScale: true, lfoPitch: PITCH_CENTS,
  blocks: JV80_BLOCKS, waves: JV880_WAVES, banks: JV80_BANKS,
  protect: ' Write Protect must be OFF on the unit.',
  unitSetup: [
    { name: 'Exclusive Receive', value: 'ON', where: 'MIDI, SYS-EX MIDI page', need: 'everything this editor reads and sends.', required: true },
    { name: 'Unit-No', value: '17', where: 'MIDI, SYS-EX MIDI page', need: 'every SysEx message: it must match the device ID.', required: true, more: 'Unit number 17 is device ID 10 (hex). For another number set the device ID on this page to it.' },
    { name: 'Write Protect', value: 'OFF', where: 'WRITE, Protect', need: 'storing in the internal memory.', when: 'you store', more: 'The unit sets it to ON at each power on. A data card has its own protect switch.' },
  ],
  coverage: 'Edits the JV-80\'s patches, performances, rhythm set and system settings. Reads and writes the internal memory and a data card; the presets load into the editor. Built from Roland\'s manual, not checked on a JV-80.',
  systemNote: 'Unit number, exclusive receive, LCD contrast and Write Protect are only on the unit.',
});

export default def;
export { _test };
