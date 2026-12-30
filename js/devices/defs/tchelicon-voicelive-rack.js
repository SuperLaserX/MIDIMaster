// TC-Helicon VoiceLive Rack (OS 1.0.09), a vocal effects unit for a rack, near to the VoiceLive 2; see docs/devices/tchelicon-voicelive2.md.
// Messages, memory and simulator: tchelicon-vl2-common.js; ranges and texts: tchelicon-voicelive-rack-table.js; controls and translator: tchelicon-vl2-preset.js; the editor: tchelicon-vl2-editor.js.
import { makeUnit } from './tchelicon-vl2-common.js';
import { makeEditor } from './tchelicon-vl2-editor.js';
import { PRESET, SETUP, TEXTS } from './tchelicon-voicelive-rack-table.js';

export const unit = makeUnit({ name: 'VoiceLive Rack', model: 0x65, own: [105, 895], PRESET, SETUP, TEXTS });
export const { def, M } = makeEditor(unit, {
  rack: true,
  unitSetup: [
    { name: 'MIDI cables or USB', value: 'Both cables, IN and OUT, or one USB cable', where: 'On the back', need: 'reading.', required: true },
    { name: 'SYSEX ID', value: 'The device ID of this page', where: 'Setup', need: 'everything.', required: true, more: 'It is 0 when the unit is new.' },
    { name: 'USB CONTROL', value: 'ON', where: 'Setup', need: 'the connection over USB.' },
    { name: 'MIDI CHANNEL', value: 'The MIDI channel of this page', where: 'Setup', need: 'Play and program changes.' },
    { name: 'MIDI FILTER', value: 'NONE', where: 'Setup', need: 'everything.', required: true },
  ],
  coverage: 'Edits presets with up to 10 steps: harmony, double, choir, uMod, delay, reverb, HardTune, transducer, rhythmic, the switches, and the setup with tone, gate, guitar effects and the global reverb. A change plays at once. Reads, stores and loads the 400 presets. OS 1.0.09. Checked with the unit\'s own program in an emulator, not on hardware.',
});
export default def;
