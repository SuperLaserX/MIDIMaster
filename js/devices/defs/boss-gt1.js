// Boss GT-1 guitar effects processor: patches with OD/DS, preamp, FX1, FX2, delay, reverb and pedal FX, the chain, eight assigns, the
// system settings and the program map, from its OS 1.09 (docs/devices/boss-gt1.md). The pages are in boss-gt100-kit.js.

import * as D from './boss-gt1-data.js';
import { gtxParams } from './boss-gtx-params.js';
import { gt100Translator } from './boss-gt100-translate.js';
import { gt100Editor } from './boss-gt100-kit.js';

const TOP = 128 ** 3, USERS = 99, PRESETS = 99, SYSTEM_SIZE = 0x1c2;
export const patchName = (v) => `${v < USERS ? 'U' : 'P'}${String((v % USERS) + 1).padStart(2, '0')}`;
const system = [{ address: 0, size: SYSTEM_SIZE, offset: 0 }, { address: 2 * 128 * 128, size: 0x480, offset: SYSTEM_SIZE }];
const SHOWN = ['FX1', 'OD/DS', 'PREAMP', 'FX2', 'DELAY', 'REVERB', 'PEDAL FX', 'FOOT VOLUME', 'NS'];
export const P = gtxParams(D, {
  model: [0, 0, 0, 0x30], live: 0x60 * TOP, size: 0x89a, system, users: USERS, presets: PRESETS, patchName, chainAt: 0x3a0, nameSize: 16,
  chainShown: SHOWN.map((l) => D.CHAIN.indexOf(l)), chainRule: (c) => c.indexOf(17) < c.indexOf(18) && c.indexOf(18) < c.indexOf(19), // divider, channel B, mixer: unused here, but checked
  assigns: { at: [0, 1, 2, 3, 4, 5, 6, 7].map((n) => 0x430 + 32 * n), sources: { continuous: [0, 2, 5, 6], internal: 5, wave: 6 } },
  patchNumbers: /^fav_|^range_/,
  sections: [['main', 'Patch'], ['chain', 'Chain'], ['drive', 'Drive'], ['fx1', 'FX1'], ['fx2', 'FX2'], ['space', 'Delay, reverb'], ['pedal', 'Pedal FX'], ['pedals', 'Pedals'], ['assign1', 'Assign 1-4'], ['assign2', 'Assign 5-8']],
  systemSections: [['out', 'Output'], ['play', 'Play'], ['pedals', 'Pedals'], ['midi', 'MIDI']],
});
export const T = gt100Translator(P, D, { family: 'boss-gt1', model: 'GT-1' });
const { def, _test } = gt100Editor({
  id: 'gt1', name: 'GT-1', D, P, T, users: USERS, presets: PRESETS, patchName, live: 0x60 * TOP, userAt: 0x10 * TOP, presetAt: 0x20 * TOP, system, identity: { family: [0x30, 3], model: [0, 0] },
  on: { PREAMP: 'pre_a_on' }, kind: { PREAMP: 'pre_a_type', 'PEDAL FX': 'pfx_type' }, chainNote: 'What comes before what, from the input.', noAnswer: 'Check the USB cable and the driver.',
  demo: [
    ['INIT PATCH', () => {}], ['CLEAN CHORUS', (put, on) => { on('fx2', 'rev'); put('pre_a_type', 8); }], ['BIG LEAD', (put, on) => { on('od', 'dly', 'rev'); put('pre_a_type', 16); }], ['PHASE IT', (put, on) => { on('fx1'); put('fx1_type', 15); }],
    ['HARMONY', (put, on) => { on('fx2', 'od'); put('fx2_type', 11); }], ['TERA PAD', (put, on) => { on('dly', 'rev'); put('dly_type', 6); }], ['ECHO ROOM', (put, on) => { on('rev'); put('rev_type', 7); }],
  ],
  more: {
    keyboard: false,
    unitSetup: [{ name: 'USB', value: 'The GT-1 on the computer with its driver', where: 'USB port', need: 'every message of this editor: the unit has no MIDI sockets.', required: true }],
    coverage: 'Edits every setting the GT-1 (OS 1.09) uses: patches with OD/DS, preamp, the types of FX1 and FX2, delay, reverb, pedal FX and their chain, pedals and assigns, the system settings and the program map. Reads the presets. Checked with its own OS in an emulator, not on hardware.',
  },
});
export default def;
export { _test };
