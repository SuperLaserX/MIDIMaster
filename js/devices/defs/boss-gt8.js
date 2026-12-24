// Boss GT-8 guitar effects processor: patches, the unit's quick settings, auto riff phrases, system settings with the system preamp and
// the custom types, and the program map, from its OS 1.03 (docs/devices/boss-gt8.md). It answers and stores on every page. The pages are in boss-gt-kit.js, the parameters in boss-gt8-params.js.

import { gtEditor } from './boss-gt-kit.js';
import { gtTranslator } from './boss-gt-kit-translate.js';
import { P, QK, SY, PRESETS, QUICK_NAMES, patchLabel, USERS } from './boss-gt8-params.js';

export const T = gtTranslator(P, { family: 'boss-gt8', model: 'GT-8' });
const { def, _test } = gtEditor({
  name: 'GT-8', P, QK, SY, T, PRESETS, patchLabel, users: USERS, quickUsers: 10, quickNames: QUICK_NAMES,
  identity: { family: [6, 2], model: [0, 0] }, tops: { user: 8, preset: 10, temp: 12, live: 13, quick: [4, 5, 6, 7] }, phrases: (3 << 21) + (1 << 14),
  demo: [
    ['INIT', () => {}], ['CLEAN CHORUS', (put, on) => on('cs', 'ce', 'rv')], ['BIG LEAD', (put, on) => { on('od', 'pre', 'dd', 'rv'); put('od_type', 9); put('pre_a_type', 43); }], ['CRUNCHY', (put, on) => { on('pre', 'ns'); put('pre_a_type', 24); }],
    ['TWO AMPS', (put, on) => { on('pre', 'rv'); put('pre_mode', 2); put('pre_a_type', 13); put('pre_b_type', 27); }], ['PHASE IT', (put, on) => { on('fx1', 'pre'); put('fx1_kind', 7); }], ['HARMONY', (put, on) => { on('fx2', 'od'); put('fx2_kind', 22); }], ['TWO DELAYS', (put, on) => { on('dd', 'fx2'); put('dd_type', 5); put('fx2_kind', 8); }],
  ],
  more: {
    keyboard: false, // it ignores note messages (OS 1.03)
    unitSetup: [
      { name: 'MIDI:Device ID', value: 'ID = 1', where: 'Press SYSTEM until MIDI: shows. Press {right} PARAMETER > until this page shows.', need: 'every message of this editor.', required: true, more: 'ID = 1 is SysEx device ID 0 on this page. For another number, set one less here.' },
    ],
    coverage: 'Edits every stored setting: both FX, preamp channels, the other effects and their order, pedals, assigns, custom amps, speakers, overdrives and wahs, system settings, program map. Reads the presets; the unit does not let them be changed. Checked with its own OS in an emulator, not on hardware.',
  },
});
export default def;
export { _test };
