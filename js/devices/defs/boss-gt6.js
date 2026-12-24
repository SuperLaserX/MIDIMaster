// Boss GT-6 guitar effects processor: patches, the unit's quick settings, auto riff phrases, system settings with the custom amps,
// overdrives and wahs, and the program map, from its OS 1.04 (docs/devices/boss-gt6.md). Changes of the patch are heard on every page
// of the unit; it answers and stores only while it shows Bulk Load. The pages are in boss-gt-kit.js, the parameters in boss-gt6-params.js.

import { gtEditor } from './boss-gt-kit.js';
import { gtTranslator } from './boss-gt-kit-translate.js';
import { P, QK, SY, PRESETS, QUICK_NAMES, patchLabel, USERS } from './boss-gt6-params.js';

const load = 'MIDI:Bulk Load', where = 'UTILITY until MIDI:, then PARAMETER > until MIDI:Bulk Load';
export const T = gtTranslator(P, { family: 'boss-gt6', model: 'GT-6' });
const { def, _test } = gtEditor({
  name: 'GT-6', P, QK, SY, T, PRESETS, patchLabel, users: USERS, load, where, quickUsers: 0, quickNames: QUICK_NAMES,
  tops: { user: 6, preset: 8, temp: 10, live: 11, quick: [-1, 4, -1, 5] }, phrases: (2 << 21) + (5 << 14),
  demo: [
    ['INIT', () => {}], ['CLEAN CHORUS', (put, on) => on('fx1', 'ce', 'rv')], ['BIG LEAD', (put, on) => { on('od', 'pre', 'dd', 'rv'); put('od_type', 3); put('pre_type', 27); }], ['CRUNCHY', (put, on) => { on('pre', 'ns'); put('pre_type', 18); }],
    ['WIDE ECHO', (put, on) => { on('dd', 'rv'); put('dd_type', 1); }], ['PHASE IT', (put, on) => { on('fx2', 'pre'); put('fx2_kind', 0); }], ['HARMONY', (put, on) => { on('fx2', 'od'); put('fx2_kind', 2); }],
  ],
  more: {
    keyboard: false, // it ignores note messages (OS 1.04)
    unitSetup: [
      { name: load, value: 'on the display', where, need: 'reading, storing and the system settings.', required: true, more: 'The GT-6 answers and stores only while it shows this page. Changes of the patch are heard on every page. EXIT leaves it.' },
      { name: 'MIDI:Device ID', value: 'ID = 1', where: 'UTILITY until MIDI:, then PARAMETER > to MIDI:Device ID', need: 'every message of this editor.', required: true, more: 'SysEx device ID 0 on this page. For another number, set one less here.' },
    ],
    coverage: 'Edits every stored setting: the effects and their order, pedals, eight assigns, auto riff phrases, harmonist scales, custom amps, overdrives and wahs, system settings, program map. Opens the presets and the quick settings, which the unit keeps read only. Checked with its own OS in an emulator, not on hardware.',
  },
});
export default def;
export { _test };
