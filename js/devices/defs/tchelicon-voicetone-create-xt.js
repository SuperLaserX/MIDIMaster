// TC-Helicon VoiceTone Create XT (OS 1.1.02), a vocal effects pedal; see docs/devices/tchelicon-voicetone-create-xt.md.
// Messages, memory and simulator: tchelicon-vl2-common.js; ranges and texts: tchelicon-voicetone-create-xt-table.js; controls and translator: tchelicon-create-xt-preset.js; the editor: tchelicon-vl2-editor.js.
import { makeUnit } from './tchelicon-vl2-common.js';
import { makeEditor } from './tchelicon-vl2-editor.js';
import { DEMO, makeXtControls } from './tchelicon-create-xt-preset.js';
import { PRESET, SETUP, TEXTS } from './tchelicon-voicetone-create-xt-table.js';

export const unit = makeUnit({ name: 'VoiceTone Create XT', model: 0x5a, PRESET, SETUP, TEXTS, presets: 20, steps: 1, packets: 5, version: 10, ids: { own: 'own', now: 'now' }, sides: { side: 'side', per: 10, alone: 'factory' }, demo: { presets: DEMO } });
export const { def, M } = makeEditor(unit, {
  controls: makeXtControls(unit), usb: true, minutes: 1, scanTime: 5, storeNote: 'Store keeps all values and the name. The unit has no display: only the editor shows the name.', setupNote: 'The editor keeps the preset in use as it is.',
  unitSetup: [
    { name: 'USB', value: 'One USB cable', where: 'On the back', need: 'reading.', required: true, more: 'The unit has no MIDI sockets. By its program it reports itself as a MIDI device. We have not seen it on a computer yet.' },
  ],
  coverage: 'Edits the 20 presets (1A to 10B) with all values of mod, delay, reverb, HardTune and transducer, far more than the knobs reach, and the setup. A change plays at once. The unit has no display: the texts come from the VoiceLive 2, matched by the order and range of the values, and from what the program does with them. OS 1.1.02. Checked with the unit\'s own program in an emulator, not on hardware.',
});
export default def;
