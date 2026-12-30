// TC-Helicon SingThing (OS 1.0.00), a vocal effects unit; see docs/devices/tchelicon-singthing.md.
// Messages, memory and simulator: tchelicon-vl2-common.js; ranges and texts: tchelicon-singthing-table.js; controls and translator: tchelicon-play-preset.js; the editor: tchelicon-vl2-editor.js.
import { makeUnit } from './tchelicon-vl2-common.js';
import { makeEditor } from './tchelicon-vl2-editor.js';
import { DEMO, makePlayControls, PLAY_CHARS } from './tchelicon-play-preset.js';
import { PRESET, SETUP, TEXTS } from './tchelicon-singthing-table.js';

export const unit = makeUnit({ name: 'SingThing', model: 0x77, own: ['tr.drive', 'tr.filter', 'tr.gain'], PRESET, SETUP, TEXTS, presets: 500, steps: 1, packets: 2, version: 170, setupVersion: 170, ids: { own: 'own', now: 'now' }, fresh: { 297: 500, 298: 500, 684: 0 }, chars: PLAY_CHARS, demo: { presets: DEMO.map((q) => (q[0] === 'Slow chorus' ? ['Fast rotor', { 'on.tr': 1, 'tr.style': 4 }] : q[0] === 'Phone line' ? ['Old radio', { 'on.tr': 1, 'tr.style': 1 }] : q)) } });
/** The unit draws its display after each change and loses messages that come meanwhile; after these it needs most time (seen in emulation: 80 ms and 10 ms lost nothing). */
const SLOW = new Set([524, 574, ...['harm.style', 'key', 'scale', 'dbl.style', 'delay.style', 'tempo', 'rev.style', 'tr.style', 'ht.style'].map((r) => PRESET[unit.at(r)][0])]);
export const { def, M } = makeEditor(unit, {
  valueGap: (n) => (SLOW.has(n) ? 80 : 20), editGap: 200,
  controls: makePlayControls(unit), reach: 0, usb: true, minutes: 1, scanTime: 15, storeNote: 'Store keeps all values, the name and the genres.', setupNote: 'The values that the unit does not use stay as they are.',
  unitSetup: [
    { name: 'USB', value: 'One USB cable', where: 'On the back', need: 'reading.', required: true, more: 'By its program the unit reports itself as a MIDI device. We have not seen it on a computer yet.' },
  ],
  coverage: 'Edits presets with harmony, double, delay, reverb, SFX and pitch, and the setup with mix, input, output, loop and the function of each switch. A change plays at once. Reads and stores the 500 presets. The loops stay in the unit. OS 1.0.00. Checked with the unit\'s own program in an emulator, not on hardware.',
});
export default def;
