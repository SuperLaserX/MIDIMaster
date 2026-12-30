// Boss GT-6B bass effects processor: patches, the unit's quick settings, auto slap phrases, system settings with the custom overdrives
// and wahs, and the program map, from Roland's MIDI implementation and the owner's manual (docs/devices/boss-gt6b.md): no operating
// system was at hand. It is a relative of the GT-6: the pages are in boss-gt-kit.js, the parameters in boss-gt6b-params.js.

import { gtEditor } from './boss-gt-kit.js';
import { gtTranslator } from './boss-gt-kit-translate.js';
import { P, QK, SY, PRESETS, QUICK_NAMES, patchLabel, USERS, SLAP } from './boss-gt6b-params.js';

const load = 'Bulk Load', where = 'UTILITY, then PARAMETER > until Bulk Load';
export const T = gtTranslator(P, { family: 'boss-gt6b', model: 'GT-6B' });
const { def, _test } = gtEditor({
  name: 'GT-6B', instrument: 'bass', P, QK, SY, T, PRESETS, patchLabel, users: USERS, load, where, quickUsers: 0, quickNames: QUICK_NAMES,
  tops: { user: 6, preset: 8, temp: 10, live: 11, quick: [-1, 4, -1, 5] }, phrases: (2 << 21) + (5 << 14), phraseShape: SLAP,
  demo: [
    ['INIT', () => {}], ['CLEAN CHORUS', (put, on) => on('cs', 'ce', 'eq')], ['BASS DRIVE', (put, on) => { on('od', 'pre', 'spk'); put('pre_type', 5); }], ['OCTAVES', (put, on) => { on('fx1', 'pre'); put('fx1_kind', 0); }],
    ['WIDE ECHO', (put, on) => { on('rds'); put('rds_kind', 2); put('dd_type', 1); }], ['SLAP LINE', (put, on) => { on('fx2', 'cs'); put('fx2_kind', 6); put('cs_type', 3); }], ['SYNTH BASS', (put, on) => { on('fx2'); put('fx2_kind', 11); }],
  ],
  more: {
    keyboard: false,
    unitSetup: [
      { name: load, value: 'on the display', where, need: 'reading, storing and the system settings.', required: true, more: 'The GT-6B answers and stores only while it shows this page. Changes of the patch are heard on every page. EXIT leaves it.' },
      { name: 'MIDI Device ID', value: '1', where: 'UTILITY, then PARAMETER > until Device ID', need: 'every message of this editor.', required: true, more: 'SysEx device ID 0 on this page. For another number, set one less here.' },
    ],
    coverage: 'Edits every stored setting: the effects and their order, pedals, eight assigns, auto slap phrases, harmonist scales, custom overdrives and wahs, system settings, program map. The presets and quick settings can be opened only. Made from the manuals, not checked with a unit.',
  },
});
def.objects.find((o) => o.key === 'patch').sendAll.memory = false; // the playing patch only
export default def;
export { _test };
