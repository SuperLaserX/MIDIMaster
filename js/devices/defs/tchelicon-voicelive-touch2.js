// TC-Helicon VoiceLive Touch 2 (OS 1.2.00), a vocal effects unit and looper with touch buttons; see docs/devices/tchelicon-voicelive-touch.md.
// Messages, memory and simulator: tchelicon-vl2-common.js; ranges and texts: tchelicon-voicelive-touch2-table.js; controls and translator: tchelicon-touch-preset.js; the editor: tchelicon-vl2-editor.js.
import { makeUnit } from './tchelicon-vl2-common.js';
import { makeEditor } from './tchelicon-vl2-editor.js';
import { makeTouchControls, TOUCH_CHARS } from './tchelicon-touch-preset.js';
import { PRESET, SETUP, TEXTS } from './tchelicon-voicelive-touch2-table.js';

/** Presets of our own for the demo: one effect after the other. */
export const DEMO = [['Two up', { 804: 1, 75: 3, 933: 1, 934: 1 }], ['Lower group', { 804: 1, 808: 1, 75: 9, 929: 1, 930: 1 }], ['Slap', { 802: 1, 305: 17, 309: 120, 310: 120 }], ['Long hall', { 803: 1, 325: 8 }], ['Doubled', { 805: 1, 138: 2 }], ['Tuned', { 807: 1, 673: 0 }], ['Phone line', { 806: 1, 644: 2 }], ['Slow chorus', { 801: 1, 267: 4 }], ['Chop on Hit', { 809: 2, 689: 0 }], ['Bright chamber', { 803: 1, 325: 18 }]];
export const unit = makeUnit({ name: 'VoiceLive Touch 2', model: 0x6c, PRESET, SETUP, TEXTS, presets: 300, steps: 1, packets: 8, version: 100, setupVersion: 300, ids: { own: 740, now: 778 }, chars: TOUCH_CHARS, fresh: { 309: 333, 310: 333 }, demo: { presets: DEMO } });
export const { def, M } = makeEditor(unit, {
  controls: makeTouchControls(unit), usb: true, minutes: 1, scanTime: 10, storeNote: 'Store keeps all values, the name and the genres.', setupNote: 'The editor keeps the SysEx ID as it is.',
  unitSetup: [
    { name: 'USB', value: 'One USB cable', where: 'On the back', need: 'reading.', required: true, more: 'The unit has a MIDI input, but no MIDI output: over a MIDI cable the editor can send, but not read.' },
    { name: 'SYSEX ID', value: 'The device ID of this page', where: 'Setup, MIDI', need: 'everything.', required: true, more: 'It is 0 when the unit is new.' },
    { name: 'MIDI CONTROL', value: 'MERGE', where: 'Setup, MIDI', need: 'the connection over USB and MIDI.' },
    { name: 'MIDI CHANNEL', value: 'The MIDI channel of this page', where: 'Setup, MIDI', need: 'Play and program changes.' },
    { name: 'FILTER', value: 'NONE', where: 'Setup, MIDI', need: 'everything.', required: true },
  ],
  coverage: 'Edits presets with their nine effects and nine harmony voices, and the setup with mix, guitar, loop, metronome, favorites and pedals. A change plays at once. Reads, stores and loads the 300 presets. The loops stay in the unit. OS 1.2.00. Checked with the unit\'s own program in an emulator, not on hardware.',
});
export default def;
