// TC-Helicon Perform-VK (OS 1.2.02), a vocal effects unit for keyboard players; see docs/devices/tchelicon-perform-vk.md.
// Messages, memory and simulator: tchelicon-vl2-common.js; ranges and texts: tchelicon-perform-vk-table.js; controls and translator: tchelicon-play-preset.js; the editor: tchelicon-vl2-editor.js.
import { makeUnit } from './tchelicon-vl2-common.js';
import { makeEditor } from './tchelicon-vl2-editor.js';
import { DEMO, makePlayControls, PLAY_CHARS } from './tchelicon-play-preset.js';
import { PRESET, SETUP, TEXTS } from './tchelicon-perform-vk-table.js';

export const unit = makeUnit({ name: 'Perform-VK', model: 0x74, PRESET, SETUP, TEXTS, presets: 3, steps: 1, packets: 3, version: 201, setupVersion: 201, programs: 125, ids: { own: 'own', now: 'now' }, fresh: { 122: 500, 123: 500, 472: 0, 435: 0 }, chars: PLAY_CHARS, demo: { presets: DEMO } });
export const { def, M } = makeEditor(unit, {
  controls: makePlayControls(unit), usb: true, minutes: 1, scanTime: 15, storeNote: 'Store keeps all values and the name. The unit has no display: only the editor shows the name. The unit itself also stores what you change with its buttons and its knob.', setupNote: 'The values that the unit does not use stay as they are.',
  unitSetup: [
    { name: 'USB', value: 'One USB cable', where: 'On the back', need: 'reading.', required: true, more: 'On a PC, install the USB driver of TC-Helicon first. The MIDI IN socket takes the same messages, but the unit has no MIDI OUT. Not seen on a computer yet.' },
    { name: 'Set', value: 'Do not hold Set when you switch on', where: 'On the panel', need: 'choosing presets.', more: 'The unit then ignores program changes and controllers until you switch it off.' },
  ],
  coverage: 'Edits the three presets with their seven effects, also the four that the unit gets only from a preset, the styles of its effect buttons, and the setup with MIDI, the switches and the microphone buttons. A change plays at once. The unit has no display: the names come from the Perform-V and the Play Acoustic, from the manual and from what each value does in its program. OS 1.2.02. Checked with the unit\'s own program in an emulator, not on hardware.',
});
export default def;
