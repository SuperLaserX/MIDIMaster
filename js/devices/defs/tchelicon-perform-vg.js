// TC-Helicon Perform-VG (OS 1.0.01), an effects unit for voice and acoustic guitar; see docs/devices/tchelicon-perform-vg.md.
// Messages, memory and simulator: tchelicon-vl2-common.js; ranges and texts: tchelicon-perform-vg-table.js; controls and translator: tchelicon-perform-vg-setup.js; the editor: tchelicon-vl2-editor.js.
import { makeUnit } from './tchelicon-vl2-common.js';
import { makeEditor } from './tchelicon-vl2-editor.js';
import { makeVgControls } from './tchelicon-perform-vg-setup.js';
import { PLAY_CHARS } from './tchelicon-play-preset.js';
import { PRESET, SETUP, TEXTS } from './tchelicon-perform-vg-table.js';

export const unit = makeUnit({ name: 'Perform-VG', model: 0x7e, PRESET, SETUP, TEXTS, presets: 3, steps: 1, packets: 1, version: 100, ids: { own: 'own', now: 'now' }, chars: PLAY_CHARS, demo: { presets: [['Preset', {}]] } });
const made = makeEditor(unit, {
  controls: makeVgControls(unit), reach: 0, usb: true, minutes: 1, scanTime: 5,
  setupNote: 'This setup is the whole sound of the unit. Its three presets hold nothing that it uses, so they have no page here.',
  unitSetup: [
    { name: 'USB', value: 'One USB cable', where: 'On the back', need: 'reading.', required: true, more: 'The unit has no MIDI sockets. By its program it reports itself as a MIDI device. We have not seen it on a computer yet.' },
  ],
  coverage: 'Edits the setup, which is the whole sound: harmony, reverb and echo for the voice, chorus, echo, reverb and BodyRez for the guitar, tone, levels, and the switches and microphone buttons. Also settings that no button reaches. A change plays at once. The three presets hold nothing that the unit uses, so there is no page for them; a complete dump has them. The unit has no display: the names come from its manual and from what each value does in its program. OS 1.0.01. Checked with the unit\'s own program in an emulator, not on hardware.',
});
export const { M } = made;
/** The setup is the sound: it goes to the Head Library and to other units, and the presets have no page. */
Object.assign(M.setupObject, { page: 'Sound and setup', mainlib: undefined, namesFrom: [], name: M.P.nameOf, category: () => 'none', patchKinds: ['effect'], toCommon: M.P.toCommon, fromCommon: M.P.fromCommon });
export const def = { ...made.def, objects: [M.setupObject], libraryItems: (msgs) => M.libraryItems(msgs).map((q) => (q.object === 'setup' ? q : { ...q, label: `${q.label}, not used by the unit`, object: undefined })) };
export default def;
