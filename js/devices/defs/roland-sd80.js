// Roland SD-80 Studio Canvas: the SD editor (roland-sd-common.js) with this unit's sounds, identity and user memories.
// docs/devices/roland-sd80.md

import { sd } from './roland-sd-common.js';

const { def, _test } = sd({
  id: 'roland-sd80', name: 'SD-80', sounds: 'sd80', identity: [0x48, 0x01, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00],
  outputs: 2, keyInputs: false, eqs: 2, audio: false, user: { patch: 128, rhythm: 16 },
  unitSetup: [
    { name: 'Sys.EX Device ID', value: '17', where: 'SYSTEM page', need: 'an answer. The Connect page counts from 0: 17 is 16 there.', required: true },
    { name: 'Inst Startup', value: 'NATIVE', where: 'SYSTEM page', need: 'starting in the mode this editor works in.', more: 'Otherwise the editor switches the unit to Native mode when it connects.' },
  ],
  coverage: 'Edits the SD-80\'s Native mode: the 32 parts, their patches and rhythm sets, 128 user patches, 16 user rhythm sets, all effects and the system settings. Checked with the unit\'s own OS 1.01 in an emulator, not on hardware. GS and XG settings are not covered.',
});

export default def;
export { _test };
