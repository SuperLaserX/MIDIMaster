// Roland SD-90 Studio Canvas: the SD editor (roland-sd-common.js) with this unit's sounds and identity. docs/devices/roland-sd90.md

import { sd } from './roland-sd-common.js';

const { def, _test } = sd({
  id: 'roland-sd90', name: 'SD-90', sounds: 'sd90', identity: [0x48, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00],
  outputs: 4, keyInputs: true, audio: true,
  unitSetup: [
    { name: 'MIDI StartUp', value: 'MIDI (USB on the USB port)', where: 'SYSTEM page, then save and switch off and on', need: 'the input you are connected to.', required: true, more: 'Set to USB, as shipped, MIDI IN goes to the computer and not to the sounds.' },
    { name: 'SysEx.DevID', value: '17', where: 'SYSTEM page', need: 'an answer. The Connect page counts from 0: 17 is 16 there.', required: true },
    { name: 'INST StartUp', value: 'Native', where: 'SYSTEM page, then save', need: 'starting in the mode this editor works in.', more: 'Otherwise the editor switches the unit to Native mode when it connects.' },
  ],
  coverage: 'Edits the SD-90\'s Native mode: the 32 parts, their patches and rhythm sets, all effects, the system settings and the audio mixer with its effect (AFX). Checked with the unit\'s own OS 1.03 in an emulator, not on hardware. GS and XG settings are not covered.',
});

export default def;
export { _test };
