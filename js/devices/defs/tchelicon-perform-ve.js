// TC-Helicon Perform-VE (OS 1.1.01), a vocal effects unit with a vocoder synth, a sampler and a looper; see docs/devices/tchelicon-perform-ve.md.
// Messages, memory and simulator: tchelicon-vl2-common.js; ranges and texts: tchelicon-perform-ve-table.js; controls and translator: tchelicon-perform-ve-preset.js; the editor: tchelicon-vl2-editor.js.
import { makeUnit } from './tchelicon-vl2-common.js';
import { makeEditor } from './tchelicon-vl2-editor.js';
import { DEMO, makeVeControls } from './tchelicon-perform-ve-preset.js';
import { PRESET, SETUP, TEXTS } from './tchelicon-perform-ve-table.js';

/** The unit keeps every character of a name. It has no display. */
const CHARS = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('');
export const unit = makeUnit({ name: 'Perform-VE', model: 0x75, PRESET, SETUP, TEXTS, presets: 3, steps: 1, packets: 3, version: 4, setupVersion: 1, programs: 0, ids: { own: 'own', now: 'now' }, chars: CHARS, demo: { presets: DEMO } });
export const { def, M } = makeEditor(unit, {
  controls: makeVeControls(unit), usb: true, minutes: 1, scanTime: 15, storeNote: 'Store keeps all values and the name. The unit has no display: only the editor shows the name. On the unit, hold a preset button for one second to store.', setupNote: 'The values that the unit does not use stay as they are.',
  unitSetup: [
    { name: 'USB', value: 'One USB cable', where: 'On the back', need: 'reading.', required: true, more: 'On a PC, install the USB driver of TC-Helicon first. The MIDI IN socket takes the same messages, but the unit has no MIDI OUT. Not seen on a computer yet.' },
    { name: 'MIDI channel', value: 'The same as on this page', where: 'Page Setup, MIDI', need: 'choosing presets and Morph styles.', more: 'Reading, storing and the other changes work on any channel.' },
  ],
  coverage: 'Edits the three presets with their six effects and the synth of the vocoder, also the synth values that no button of the unit reaches, and the setup with MIDI, the drum sounds, the switches and the microphone buttons. A change plays at once. Samples and loops stay in the unit: no message for them is known. OS 1.1.01. Checked with the unit\'s own program in an emulator, not on hardware.',
});
export default def;
