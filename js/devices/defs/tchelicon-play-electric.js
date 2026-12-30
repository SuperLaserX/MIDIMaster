// TC-Helicon Play Electric (OS 1.2.00), a vocal and electric guitar effects unit and looper; see docs/devices/tchelicon-play.md.
// Messages, memory and simulator: tchelicon-vl2-common.js; ranges and texts: tchelicon-play-electric-table.js; controls and translator: tchelicon-play-preset.js; the editor: tchelicon-vl2-editor.js.
import { makeUnit } from './tchelicon-vl2-common.js';
import { makeEditor } from './tchelicon-vl2-editor.js';
import { DEMO, makePlayControls, PLAY_CHARS } from './tchelicon-play-preset.js';
import { PRESET, SETUP, TEXTS } from './tchelicon-play-electric-table.js';

export const unit = makeUnit({ name: 'Play Electric', model: 0x71, PRESET, SETUP, TEXTS, presets: 500, steps: 1, packets: 4, version: 131, setupVersion: 132, ids: { own: 'own', now: 'now' }, fresh: { 232: 0, 334: 1000, 335: 333, 337: 1000, 338: 333 }, chars: PLAY_CHARS, demo: { presets: DEMO } });
export const { def, M } = makeEditor(unit, {
  controls: makePlayControls(unit), usb: true, minutes: 1, scanTime: 15, storeNote: 'Store keeps all values, the name and the genres.', setupNote: 'The editor keeps the SysEx ID as it is.',
  unitSetup: [
    { name: 'USB', value: 'One USB cable', where: 'On the back', need: 'reading.', required: true, more: 'The unit has no MIDI sockets.' },
    { name: 'MIDI channel and controller channel', value: 'The MIDI channel of this page', where: 'In this editor: Setup, MIDI', need: 'Play and program changes.', more: 'The unit has these settings, but no page for them. They are off when it is new.' },
  ],
  coverage: 'Edits presets with seven effects for the voice and amp, compressor, mod, delay and reverb for the guitar, and the setup. A change plays at once. Reads, stores and loads the 500 presets. The loops stay in the unit. OS 1.2.00. Checked with the unit\'s own program in an emulator, not on hardware.',
});
export default def;
