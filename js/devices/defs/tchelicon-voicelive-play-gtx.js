// TC-Helicon VoiceLive Play GTX (OS 1.2.11), a vocal and guitar effects unit and looper; see docs/devices/tchelicon-play.md.
// Messages, memory and simulator: tchelicon-vl2-common.js; ranges and texts: tchelicon-voicelive-play-gtx-table.js; controls and translator: tchelicon-play-preset.js; the editor: tchelicon-vl2-editor.js.
import { makeUnit } from './tchelicon-vl2-common.js';
import { makeEditor } from './tchelicon-vl2-editor.js';
import { DEMO, makePlayControls, PLAY_CHARS } from './tchelicon-play-preset.js';
import { PRESET, SETUP, TEXTS } from './tchelicon-voicelive-play-gtx-table.js';

export const unit = makeUnit({ name: 'VoiceLive Play GTX', model: 0x6a, PRESET, SETUP, TEXTS, presets: 500, steps: 1, packets: 4, version: 130, ids: { own: 'own', now: 'now' }, fresh: { 314: 500, 315: 500, 317: 500, 318: 500 }, chars: PLAY_CHARS, demo: { presets: DEMO } });
export const { def, M } = makeEditor(unit, {
  controls: makePlayControls(unit), usb: true, minutes: 1, scanTime: 15, storeNote: 'Store keeps all values, the name and the genres.', setupNote: 'The editor keeps the SysEx ID as it is.',
  unitSetup: [
    { name: 'USB', value: 'One USB cable', where: 'On the back', need: 'reading.', required: true, more: 'The unit has a MIDI input, but no MIDI output: over a MIDI cable the editor can send, but not read.' },
    { name: 'SYSEXID', value: 'The device ID of this page', where: 'Setup, MIDI', need: 'everything.', required: true, more: 'It is 0 when the unit is new.' },
    { name: 'MIDI CTRL', value: 'MERGE or USB', where: 'Setup, MIDI', need: 'the connection over USB.', required: true },
    { name: 'MIDI CHAN and CC CHAN', value: 'The MIDI channel of this page', where: 'Setup, MIDI', need: 'Play and program changes.' },
    { name: 'FILTER', value: 'NONE', where: 'Setup, MIDI', need: 'everything.', required: true },
  ],
  coverage: 'Edits presets with seven effects for the voice and amp, compressor, mod, delay and reverb for the guitar, and the setup. A change plays at once. Reads, stores and loads the 500 presets. The loops stay in the unit. OS 1.2.11. Checked with the unit\'s own program in an emulator, not on hardware.',
});
export default def;
