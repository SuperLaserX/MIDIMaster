// Boss GT-3 guitar effects processor: patches, quick settings, auto riff phrases, system settings and the program map, from its
// OS 1.01 (docs/devices/boss-gt3.md). Changes of the patch are heard on every page of the unit; it answers and stores only while it
// shows MIDI Bulk Load. The pages are in boss-gt-kit.js, the parameters in boss-gt3-params.js.

import { gtEditor } from './boss-gt-kit.js';
import { gtTranslator } from './boss-gt-kit-translate.js';
import { P, QK, SY, PRESETS, patchLabel, USERS } from './boss-gt3-params.js';

const load = 'MIDI Bulk Load', where = 'UTILITY until 4.MIDI, then PARAMETER > until MIDI Bulk Load';
export const T = gtTranslator(P, { family: 'boss-gt3', model: 'GT-3' });
const { def, _test } = gtEditor({
  name: 'GT-3', P, QK, SY, T, PRESETS, patchLabel, users: USERS, load, where, quickUsers: 4,
  tops: { user: 7, preset: 9, temp: 11, live: 12, quick: [3, 4, 5, 6] }, phrases: (1 << 21) + (5 << 14),
  demo: [
    ['INIT', () => {}], ['CLEAN CHO', (put, on) => on('comp', 'ce', 'rv')], ['BIG LEAD', (put, on) => { on('od', 'pre', 'dd', 'rv'); put('od_type', 2); put('pre_type', 10); }], ['CRUNCHY', (put, on) => { on('pre', 'ns'); put('pre_type', 7); }],
    ['WIDE ECHO', (put, on) => { on('dd', 'rv'); put('dd_type', 1); }], ['PHASE IT', (put, on) => { on('mod', 'pre'); put('mod_kind', 2); }], ['HARMONY', (put, on) => { on('mod', 'od'); put('mod_kind', 0); put('hr_hr1_mode', 4); }],
  ],
  more: {
    keyboard: false, // it ignores note messages (OS 1.01)
    unitSetup: [
      { name: load, value: 'on the display', where, need: 'reading, storing and the system settings.', required: true, more: 'The GT-3 answers and stores only while it shows this page. Changes of the patch are heard on every page. EXIT leaves it.' },
      { name: 'MIDI Device ID', value: 'ID = 1', where: 'UTILITY until 4.MIDI, then PARAMETER > to MIDI Device ID', need: 'every message of this editor.', required: true, more: 'SysEx device ID 0 on this page. For another number, set one less here.' },
    ],
    coverage: 'Edits every stored setting: the effects and their order, pedals, eight assigns, quick settings, auto riff phrases, harmonist scales, system settings, program map. Opens the presets. Checked with its own OS in an emulator, not on hardware.',
  },
});
export default def;
export { _test };
