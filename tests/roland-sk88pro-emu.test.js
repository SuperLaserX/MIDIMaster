// Roland SK-88Pro: the editor against the unit's own OS 1.01, run whole in tools/roland/gs88/sk.mjs, with the SC-88Pro's
// checks (tests/helpers/roland-sc88pro-unit.js). The ROM with its tones and kits is not dumped: the SC-88Pro's stands in.
//   node --test tests/roland-sk88pro-emu.test.js      about four minutes; SC88_FULL=1: every tone name and effect parameter
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import def, { SC, PATCHES } from '../js/devices/defs/roland-sk88pro.js';
import { TONES } from '../js/devices/defs/roland-sc88pro-data.js';
import { rq1 } from '../js/core/midi/roland.js';
import { checkPro } from './helpers/roland-sc88pro-unit.js';

const TOOL = new URL('../tools/roland/gs88/sk.mjs', import.meta.url), ROM = new URL('../re/roland/sk88pro/img.bin', import.meta.url);
const opts = existsSync(TOOL) && existsSync(ROM) ? {} : { skip: 'the SK-88Pro ROM or tools/ is not here' };
const panel = (u, press) => ({
  next: 'MAP88', previous: 'MAP55', partEdit: () => press('EDIT'), allEdit: () => { press('EDIT'); press('ALL'); press('EDIT'); }, done: () => { press('EDIT'); press('ALL'); },
  effects: () => { press('PART_R'); press('EFX'); }, firstParameter: () => { u.knob('EFX_PARAM', 0.5); u.knob('EFX_PARAM', 0); }, nextParameter: () => press('INST_R'),
});

test('sk88pro_101', opts, async (t) => {
  const { poweredSK } = await import(TOOL), u = poweredSK();
  await t.test('preset patch names', () => {
    u.out = []; u.midi(Array.from(rq1([0x42], 0x10, [0x0c, 0, 5], 0)), { after: 8e6 });
    const all = []; for (let i = 0; i < u.out.length; i++) if (u.out[i] === 0xf0) { const e = u.out.indexOf(0xf7, i); all.push(...u.out.slice(i + 8, e - 1)); i = e; }
    const names = Array.from({ length: all.length / 20 }, (_, i) => String.fromCharCode(...all.slice(20 * i + 4, 20 * i + 20)).trimEnd());
    assert.deepEqual(PATCHES, names);
  });
  await checkPro(t, { u, def, SC, TONES, pointers: 0xd2c4, panel });
});
