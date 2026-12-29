// Moog Subsequent 25: a Sub Phatty with a duo mode and 16 presets. The definition: moog-sp-device.js; words, parameters and
// settings: moog-sp-format.js; where every value comes from and what was checked: docs/devices/moog-subsequent-25.md.

import { spFormat } from './moog-sp-format.js';
import { spDevice } from './moog-sp-device.js';

export const F = spFormat({ id: 'moog-subsequent-25', name: 'Subsequent 25', model: 0x1a, presets: 16, now: 0, duo: true });
const { def, channelOf } = spDevice(F, {
  coverage: 'Edits every value of a Subsequent 25 preset (also the shift-mode ones), the settings and the controller numbers. Sends tuning scales. Reads and stores the 16 presets. Checked with its own firmware in an emulator, not on hardware.',
  build: 110, keeps: true,
  presets: 'In the order of the panel: 1-4 are bank 1, 5-8 bank 2, 9-12 bank 3, 13-16 bank 4.',
  unitSetup: [
    { name: 'MIDI INPUT SELECT / MIDI OUTPUT SELECT', value: 'Both', where: 'Shift mode (Bank 4 + Activate Panel)', need: 'knob changes and Play, and to follow the unit\'s knobs.', more: 'Both are on as delivered. Dumps work always. Also on the Settings page.' },
    { name: 'MIDI IN CHANNEL', value: '1-16', where: 'Shift mode (Bank 4 + Activate Panel)', need: 'knob changes and Play.', more: 'Read from the unit when it connects. Dumps work on any channel.' },
  ],
});
export default def;
export { channelOf };
