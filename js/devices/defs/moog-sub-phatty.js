// Moog Sub Phatty. The definition: moog-sp-device.js, shared with the Subsequent 25; words, parameters and settings:
// moog-sp-format.js; where every value comes from and what was checked: docs/devices/moog-sub-phatty.md.

import * as F from './moog-sp-format.js';
import { spDevice } from './moog-sp-device.js';

const { def, channelOf } = spDevice(F, {
  coverage: 'Edits every value of a Sub Phatty preset (also the shift-mode ones), the settings and the controller numbers, for firmware 2.0 and 2.2. Sends tuning scales. Reads and stores the 128 presets. Checked with its own firmware in an emulator, not on hardware.',
  build: 220, keeps: true,
  presets: 'The unit\'s own buttons reach 1-16; Play and program changes reach all 128.',
  unitSetup: [
    { name: 'MIDI INPUT SEL. / MIDI OUTPUT SEL.', value: 'BOTH', where: 'Shift mode (Bank 4 + Activate Panel)', need: 'knob changes and Play, and to follow the unit\'s knobs.', more: 'Both are on as delivered. Dumps work always. Also on the Settings page.' },
    { name: 'MIDI IN CH.', value: '1-16', where: 'Shift mode (Bank 4 + Activate Panel)', need: 'knob changes and Play.', more: 'Read from the unit when it connects. Dumps work on any channel.' },
  ],
});
export default def;
export { channelOf };
export const { G } = F;
