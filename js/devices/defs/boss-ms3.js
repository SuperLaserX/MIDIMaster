// Boss MS-3 multi effects switcher: patches with FX1, FX2, MOD1, MOD2, delay, reverb and three loops, the chain, the switches, eight
// assigns, the MIDI messages, the system settings and the program map, from its OS 1.21 (docs/devices/boss-ms3.md). The pages are in
// boss-gt100-kit.js.

import * as D from './boss-ms3-data.js';
import { gtxParams } from './boss-gtx-params.js';
import { gt100Translator } from './boss-gt100-translate.js';
import { gt100Editor } from './boss-gt100-kit.js';

const TOP = 128 ** 3, USERS = 200, SYSTEM_SIZE = 0xc4;
/** The unit counts 50 banks of four. */
export const patchName = (v) => `${String((v >> 2) + 1).padStart(2, '0')}-${(v & 3) + 1}`;
const system = [{ address: 0, size: SYSTEM_SIZE, offset: 0 }, { address: 2 * 128 * 128, size: 0x480, offset: SYSTEM_SIZE }];
export const P = gtxParams(D, {
  model: [0, 0, 0, 0x3b], live: 0x60 * TOP, size: 0x5ad, system, users: USERS, presets: 0, patchName, chainAt: 0x370, nameSize: 16,
  assigns: { at: [0, 1, 2, 3, 4, 5, 6, 7].map((n) => 0x490 + 32 * n), sources: { continuous: [6, 7, 12, 13], internal: 12, wave: 13 } },
  systemPairs: [['bank_from', 'bank_to']],
  sections: [['main', 'Patch'], ['chain', 'Chain'], ['fx1', 'FX1'], ['fx2', 'FX2'], ['mod1', 'MOD1'], ['mod2', 'MOD2'], ['space', 'Delay, reverb, volume'], ['switches', 'Switches'], ['midi', 'MIDI messages'], ['assign1', 'Assign 1-4'], ['assign2', 'Assign 5-8']],
  systemSections: [['play', 'Play'], ['out', 'Output'], ['switches', 'Switches'], ['midi', 'MIDI']],
});
export const T = gt100Translator(P, D, { family: 'boss-ms3', model: 'MS-3' });
const { def, _test } = gt100Editor({
  id: 'ms3', name: 'MS-3', D, P, T, users: USERS, presets: 0, patchName, live: 0x60 * TOP, userAt: 0x10 * TOP, presetAt: 0x20 * TOP, system, identity: { family: [0x3b, 3], model: [0, 0] },
  on: { MOD1: 'mod1_on', MOD2: 'mod2_on', NS: 'ns1_on' }, kind: { MOD1: 'mod1_type', MOD2: 'mod2_type' }, chainNote: 'What comes before what, from the input. The three loops keep together.', noAnswer: 'Check the USB cable and the driver.',
  systemInfo: { 'Global EQ': { eq: { range: 20, bands: [{ type: 'lowshelf', freq: 100, gain: 'eq_low_gain', label: 'Low' }, { type: 'peak', freq: 'eq_mid_freq', q: 'eq_mid_q', gain: 'eq_mid_gain', label: 'Mid' }, { type: 'highshelf', freq: 10000, gain: 'eq_high_gain', label: 'High' }] } } },
  groupInfo: { Loops: { note: 'The pedals connected to LOOP 1 to 3.' } },
  demo: [
    ['INIT PATCH', () => {}], ['CLEAN CHORUS', (put, on) => { on('mod1', 'rev'); }], ['BIG LEAD', (put, on) => { on('fx1', 'dly', 'rev'); put('fx1_type', 7); }], ['PHASE IT', (put, on) => { on('mod2'); put('mod2_type', 2); }],
    ['HARMONY', (put, on) => { on('fx2'); put('fx2_type', 20); put('loop_loop_1', 1); }], ['TERA PAD', (put, on) => { on('dly', 'rev'); put('dly_type', 10); }], ['ECHO ROOM', (put, on) => { on('rev'); put('rev_type', 7); }],
  ],
  more: {
    keyboard: false,
    unitSetup: [{ name: 'USB', value: 'The MS-3 on the computer with its driver', where: 'USB port', need: 'every message of this editor: the unit has no MIDI input socket.', required: true }],
    coverage: 'Edits every setting the MS-3 (OS 1.21) uses: patches with the types of FX1, FX2, MOD1 and MOD2, delay, reverb, noise suppressor, loops and their chain, switches, MIDI messages and assigns, the system settings and the program map. Checked with its own OS in an emulator, not on hardware.',
  },
});
export default def;
export { _test };
