// TC-Helicon VoiceLive Play (OS 1.4.00), a vocal effects unit and looper; see docs/devices/tchelicon-play.md.
// Messages, memory and simulator: tchelicon-vl2-common.js; ranges and texts: tchelicon-voicelive-play-table.js; controls and translator: tchelicon-play-preset.js; the editor: tchelicon-vl2-editor.js.
import { makeUnit } from './tchelicon-vl2-common.js';
import { makeEditor } from './tchelicon-vl2-editor.js';
import { DEMO, makePlayControls, PLAY_CHARS } from './tchelicon-play-preset.js';
import { PRESET, SETUP, TEXTS } from './tchelicon-voicelive-play-table.js';

export const unit = makeUnit({ name: 'VoiceLive Play', model: 0x69, PRESET, SETUP, TEXTS, presets: 500, steps: 1, packets: 2, version: 170, setupVersion: 180, ids: { own: 'own', now: 'now' }, fresh: { 242: 500, 243: 500 }, chars: PLAY_CHARS, demo: { presets: DEMO } });
export const { def, M } = makeEditor(unit, {
  controls: makePlayControls(unit), reach: 0, usb: true, minutes: 1, scanTime: 15, storeNote: 'Store keeps all values, the name and the genres.', setupNote: 'Values that no page of the unit has stay as they are.',
  unitSetup: [
    { name: 'USB', value: 'One USB cable', where: 'On the back', need: 'reading.', required: true, more: 'The unit has no MIDI sockets.' },
  ],
  coverage: 'Edits presets with their seven effects, and the setup with mix, input, output, loop and switches. A change plays at once. Reads and stores the 500 presets. The loops stay in the unit. OS 1.4.00. Checked with the unit\'s own program in an emulator, not on hardware.',
});
export default def;
