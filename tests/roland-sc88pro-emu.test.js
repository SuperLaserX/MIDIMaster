// Roland SC-88Pro: the editor against the unit's own OS 1.04, run whole in tools/roland/gs88/pro.mjs (program ROM, buttons,
// display; the sub CPU, whose ROM is not dumped, is a stand-in, and the effect chip makes no sound). Every message the editor
// sends goes in at MIDI IN and the unit's memory is compared with the demo unit's and with the editor's data; names, effect
// parameters and values are read from its display. Skipped when the ROM or the tools are not here.
//   node --test tests/roland-sc88pro-emu.test.js      some parts, notes and texts (about three minutes)
//   SC88_FULL=1: every tone name and the text of every effect parameter

import { test } from 'node:test';
import { existsSync } from 'node:fs';
import def, { SC } from '../js/devices/defs/roland-sc88pro.js';
import { TONES } from '../js/devices/defs/roland-sc88pro-data.js';
import { checkPro } from './helpers/roland-sc88pro-unit.js';

const TOOL = new URL('../tools/roland/gs88/pro.mjs', import.meta.url), ROM = new URL('../re/roland/gs88pro/rom/sc88pro_104.bin', import.meta.url);
const opts = existsSync(TOOL) && existsSync(ROM) ? {} : { skip: 'the SC-88Pro ROM or tools/ is not here' };
const P = ['PART_L', 'PART_R'];
const panel = (_u, press) => ({
  next: 'EQ', previous: 'MAP', partEdit: () => press(P), allEdit: () => { press(P); press('ALL'); press(P); }, done: () => { press(P); press('ALL'); },
  effects: () => { press('PART_R'); press('USER'); }, firstParameter: () => { for (let n = 0; n < 22; n++) press('E2_L'); }, nextParameter: () => press('E2_R'),
});

test('sc88pro_104', opts, async (t) => {
  const { poweredPro } = await import(TOOL);
  await checkPro(t, { u: poweredPro(), def, SC, TONES, pointers: 0xc9e0, panel });
});
