// Boss GT-100 guitar effects processor: patches with two preamps, two FX, the chain and eight assigns, the system settings and the
// program map, from its OS 2.12 (docs/devices/boss-gt100.md). The pages are in boss-gt100-kit.js, the tables in boss-gt100-data.js.

import * as D from './boss-gt100-data.js';
import { gt100Params } from './boss-gt100-params.js';
import { gt100Translator } from './boss-gt100-translate.js';
import { gt100Editor } from './boss-gt100-kit.js';

const TOP = 128 ** 3, USERS = 200, PRESETS = 200;
export const patchName = (v) => `${v < USERS ? 'U' : 'P'}${String(Math.floor((v % USERS) / 4) + 1).padStart(2, '0')}-${(v % 4) + 1}`;
const system = [{ address: 0, size: 0x1a8, offset: 0 }, { address: 2 * 128 * 128, size: 0x480, offset: 0x1a8 }];
export const P = gt100Params(D, {
  model: [0, 0, 0x60], live: 0x60 * TOP, size: 0x83c, system, users: USERS, presets: PRESETS, patchName, chainAt: 0x3a0, nameSize: 16,
  spare: [[0x321, 24], [0x813, 50], [0x822, 50]], // the lowest pitch of the pedal bend has one value; the other two are on no screen
  systemSpare: [[0x7a, 1], [0x7b, 0], [0x7c, 0], [0x7d, 0]], // microphone input: the GT-100 has none
});
export const T = gt100Translator(P, D, { family: 'boss-gt100', model: 'GT-100' });
const { def, _test } = gt100Editor({
  id: 'gt100', name: 'GT-100', D, P, T, users: USERS, presets: PRESETS, patchName, live: 0x60 * TOP, userAt: 0x10 * TOP, presetAt: 0x20 * TOP, system, identity: { family: [0x60, 2], model: [0, 0] },
  demo: [
    ['INIT PATCH', () => {}], ['CLEAN CHORUS', (put, on) => { on('comp', 'cho', 'rev'); put('pre_a_type', 8); }], ['BIG LEAD', (put, on) => { on('od', 'dly', 'rev'); put('pre_a_type', 16); }],
    ['TWO AMPS', (put, on) => { on('rev'); put('div_mode', 1); put('pre_a_type', 13); put('pre_b_type', 20); put('mix_mode', 1); }], ['PHASE IT', (put, on) => { on('fx1'); put('fx1_type', 19); }], ['HARMONY', (put, on) => { on('fx2', 'od'); put('fx2_type', 16); }], ['TERA PAD', (put, on) => { on('fx2', 'rev'); put('fx2_type', 33); }], ['TWO DELAYS', (put, on) => { on('dly'); put('dly_type', 5); }],
  ],
  more: {
    keyboard: false,
    unitSetup: [
      { name: 'MIDI IN SELECT', value: 'USB (AUTO) for USB, MIDI for DIN', where: 'SYSTEM > MIDI', need: 'every message of this editor.', required: true },
      { name: 'DEVICE ID', value: '1', where: 'SYSTEM > MIDI', need: 'every message of this editor.', required: true, more: '1 is SysEx device ID 0 on this page. For another number, set one less here.' },
    ],
    coverage: 'Edits every setting the GT-100 (OS 2.12) stores: patches with the preamps, all effects and their chain, pedals, assigns and setting names, the system settings, system preamps and the program map. Reads the presets. Checked with its own OS in an emulator, not on hardware.',
  },
});
export default def;
export { _test };
