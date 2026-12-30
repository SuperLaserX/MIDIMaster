// TC-Helicon VoiceLive Touch, the first one (OS 1.2.00), a vocal effects unit and looper with touch buttons; see docs/devices/tchelicon-voicelive-touch.md.
// Its values are nearly those of the VoiceLive 2, under other numbers. Messages, memory and simulator: tchelicon-vl2-common.js; ranges and texts:
// tchelicon-voicelive-touch-table.js; controls and translator: tchelicon-vl2-preset.js; the editor: tchelicon-vl2-editor.js.
import { makeUnit } from './tchelicon-vl2-common.js';
import { makeEditor } from './tchelicon-vl2-editor.js';
import { makeControls } from './tchelicon-vl2-preset.js';
import { PRESET, SETUP, TEXTS } from './tchelicon-voicelive-touch-table.js';

/** Presets of our own for the demo: one effect after the other, by the numbers of the VoiceLive 2. */
export const DEMO = [['Two up', { 893: 1, 77: 3 }], ['Low choir', { 893: 1, 897: 1, 77: 4 }], ['Slap', { 891: 1, 274: 17 }], ['Long hall', { 892: 1, 289: 3 }], ['Doubled', { 894: 1, 160: 2 }], ['Tuned', { 895: 1, 898: 1, 827: 90 }], ['Phone line', { 895: 1, 896: 1, 801: 4 }], ['Slow chorus', { 890: 1, 236: 5 }], ['Megaphone', { 895: 1, 896: 1, 801: 14 }], ['Bright hall', { 892: 1, 289: 16 }]];
export const unit = makeUnit({ name: 'VoiceLive Touch', model: 0x5b, PRESET, SETUP, TEXTS, presets: 300, steps: 1, packets: 10, version: 260, fresh: { 829: 0, 908: 1, 910: 1 }, demo: { presets: DEMO } });
export const { def, M } = makeEditor(unit, {
  controls: makeControls(unit, false, true), reach: 256, usb: true, minutes: 1, scanTime: 10, storeNote: 'Store keeps all values, the name and the tags.', setupNote: 'The editor keeps the SysEx ID as it is.',
  unitSetup: [
    { name: 'USB', value: 'One USB cable', where: 'On the back', need: 'reading.', required: true, more: 'The unit has a MIDI input, but no MIDI output: over a MIDI cable the editor can send, but not read.' },
    { name: 'SYSEXID', value: 'The device ID of this page', where: 'Hold Mix', need: 'everything.', required: true, more: 'It is 0 when the unit is new.' },
    { name: 'MIDI CTRL', value: 'MERGE', where: 'Hold Mix', need: 'the connection over USB and MIDI.' },
    { name: 'MIDI CHAN', value: 'The MIDI channel of this page', where: 'Hold Mix', need: 'Play and program changes.' },
    { name: 'FILTER', value: 'NONE', where: 'Hold Mix', need: 'everything.', required: true },
  ],
  coverage: 'Edits presets: harmony, double, choir, Mod, delay, reverb, HardTune and transducer, and the setup with mix, tone, gate, guitar effects, loop and pedal. A change plays at once. Reads, stores and loads the 300 presets. The loops stay in the unit. OS 1.2.00. Checked with the unit\'s own program in an emulator, not on hardware.',
});
export default def;
