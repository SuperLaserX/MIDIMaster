// Roland JV-90 (1993 keyboard): the JV-880's data with patch groups (presets A to D, expansion board, PCM card), more waves
// and rhythm keys, and a keyboard's settings. From its owner's manual only (MIDI Implementation v1.00): docs/devices/roland-jv80.md.

import { JV90_BLOCKS, JV90_WAVES, jv90Banks } from './roland-jv80-docs.js';
import { jv80Family } from './roland-jv80-family.js';

const { def, _test } = jv80Family({
  name: 'JV-90', modelId: 'roland-jv90', deviceIds: ['roland-jv90', 'roland-jv1000'], fromDocs: true, printed: true, keyboard: true, numbers8: true, extras: true, setup2: true, masterVolume: true, boardPatches: true,
  blocks: JV90_BLOCKS, waves: JV90_WAVES, banks: jv90Banks('INITIAL DATA'),
  protect: ' Exclusive protect must be OFF on the unit.',
  unitSetup: [
    { name: 'Exclusive Receive', value: 'ON', where: 'MIDI, SYS-EX MIDI page', need: 'everything this editor reads and sends.', required: true },
    { name: 'Device ID number', value: '17', where: 'MIDI, SYS-EX MIDI page', need: 'every SysEx message: it must match the device ID.', required: true, more: 'Number 17 is device ID 10 (hex). For another number set the device ID on this page to it.' },
    { name: 'Write Protect, Exclusive', value: 'OFF', where: 'WRITE, Protect, WRITE PROTECT page', need: 'storing in the internal memory.', when: 'you store', more: 'OFF at each power on. SysEx then writes to the memory even when Internal is ON.' },
  ],
  coverage: 'Edits the JV-90\'s patches, performances, rhythm set and system settings. Reads and writes the internal memory and a data card; presets and expansion board patches load into the editor. A Voice Expansion board is not edited. Built from Roland\'s manual, not checked on a JV-90.',
  systemNote: 'Device ID number, exclusive receive, LCD contrast and Write Protect are only on the unit.',
});

export default def;
export { _test };
