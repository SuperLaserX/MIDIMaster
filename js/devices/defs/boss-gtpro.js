// Boss GT-PRO guitar effects processor (rack): patches, the unit's quick settings, auto riff phrases, system settings with the system
// preamp and the custom types, and the program map, from its OS 1.01 (docs/devices/boss-gtpro.md). It answers and stores on every page.
// The pages are in boss-gt-kit.js, the parameters in boss-gtpro-params.js.

import { gtEditor } from './boss-gt-kit.js';
import { gtTranslator } from './boss-gt-kit-translate.js';
import { P, QK, SY, PRESETS, QUICK_NAMES, patchLabel, USERS } from './boss-gtpro-params.js';

export const T = gtTranslator(P, { family: 'boss-gtpro', model: 'GT-PRO' });
const { def, _test } = gtEditor({
  name: 'GT-PRO', P, QK, SY, T, PRESETS, patchLabel, users: USERS, quickUsers: 10, quickNames: QUICK_NAMES,
  pause: [900, 350, 700], identity: { family: [11, 2], model: [0, 0] }, tops: { user: 8, preset: 10, temp: 12, live: 13, quick: [4, 5, 6, 7] }, phrases: (3 << 21) + (1 << 14),
  demo: [
    ['INIT', () => {}], ['CLEAN CHORUS', (put, on) => on('cs', 'ce', 'rv')], ['BIG LEAD', (put, on) => { on('od', 'pre', 'dd', 'rv'); put('od_type', 9); put('pre_a_type', 43); }], ['TWO LOOPS', (put, on) => { on('lp', 'pre'); put('lp_type', 2); put('plp_on', 1); }],
    ['TWO AMPS', (put, on) => { on('pre', 'rv'); put('pre_mode', 2); put('pre_a_type', 13); put('pre_b_type', 27); }], ['PHASE IT', (put, on) => { on('fx1', 'pre'); put('fx1_kind', 7); }], ['HARMONY', (put, on) => { on('fx2', 'od'); put('fx2_kind', 22); }], ['TWO DELAYS', (put, on) => { on('dd', 'fx2'); put('dd_type', 5); put('fx2_kind', 8); }],
  ],
  more: {
    keyboard: false,
    unitSetup: [
      { name: 'USB:Driver Mode', value: 'Standard for the MIDI jacks, Advanced for USB', where: 'SYSTEM until USB:, then PARAMETER > to USB:Driver Mode', need: 'every message of this editor.', required: true, more: 'In Advanced, as it leaves the factory, the MIDI jacks are dead and MIDI goes through USB. Switch the unit off and on after a change.' },
      { name: 'MIDI:Device ID', value: 'ID = 1', where: 'SYSTEM until MIDI:, then PARAMETER > to MIDI:Device ID', need: 'every message of this editor.', required: true, more: 'SysEx device ID 0 on this page. For another number, set one less here.' },
    ],
    coverage: 'Edits every setting stored: both FX, the two preamp channels, both loops and all other effects with their order, pedals and twelve assigns, quick settings, auto riff phrases, harmonist scales, the system preamp, custom amps, speakers, overdrives and wahs, system settings and the program map. Opens the presets, which the unit keeps read only.',
  },
});
export default def;
export { _test };
