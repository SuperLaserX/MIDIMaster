// TC-Helicon Perform-V (OS 1.0.07), a vocal effects unit for the microphone stand; see docs/devices/tchelicon-perform-v.md.
// Messages, memory and simulator: tchelicon-vl2-common.js; ranges and texts: tchelicon-perform-v-table.js; controls and translator: tchelicon-play-preset.js; the editor: tchelicon-vl2-editor.js.
import { makeUnit } from './tchelicon-vl2-common.js';
import { makeEditor } from './tchelicon-vl2-editor.js';
import { DEMO, makePlayControls, PLAY_CHARS } from './tchelicon-play-preset.js';
import { PRESET, SETUP, TEXTS } from './tchelicon-perform-v-table.js';

export const unit = makeUnit({ name: 'Perform-V', model: 0x73, PRESET, SETUP, TEXTS, presets: 3, steps: 1, packets: 3, version: 193, setupVersion: 194, ids: { own: 'own', now: 'now' }, fresh: { 212: 500, 213: 500, 476: 0, 477: 0 }, chars: PLAY_CHARS, demo: { presets: DEMO } });
export const { def, M } = makeEditor(unit, {
  controls: makePlayControls(unit), reach: 0, usb: true, minutes: 1, scanTime: 15, storeNote: 'Store keeps all values and the name. The unit has no display: only the editor shows the name.', setupNote: 'The values that the unit does not use stay as they are.',
  unitSetup: [
    { name: 'USB', value: 'One USB cable', where: 'On the back', need: 'reading.', required: true, more: 'The unit has no MIDI sockets. By its program it reports itself as a MIDI device. We have not seen it on a computer yet.' },
  ],
  coverage: 'Edits the three presets with their seven effects, also the four that the unit gets only from a preset, the styles of its effect buttons, and the setup with the switches and microphone buttons. A change plays at once. The unit has no display: the names come from the Play Acoustic, from the manual and from what each value does in its program. OS 1.0.07. Checked with the unit\'s own program in an emulator, not on hardware.',
});
export default def;
