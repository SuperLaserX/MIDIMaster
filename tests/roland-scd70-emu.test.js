// Roland SC-D70: the editor against the unit's own OS 1.03 (complete, from its update), run in tools/roland/sc8820/machine.mjs. The 64 KB
// inside its CPU are not dumped: the SC-8850's, relinked, stand in. The chips make no sound; the USB controller is a stand-in too.
// The checks: tests/helpers/roland-sc8850-os.js. Skipped when the images or the tools are not here.
//   node --test tests/roland-scd70-emu.test.js      some parts and notes (about three minutes)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dt1 } from '../js/core/midi/roland.js';
import def, { SC } from '../js/devices/defs/roland-scd70.js';
import * as T from '../js/devices/defs/roland-scd70-data.js';
import { osTests } from './helpers/roland-sc8850-os.js';

const TOOL = new URL('../tools/roland/sc8820/machine.mjs', import.meta.url), HERE = ['rom', 'run'].every((n) => existsSync(new URL(`../re/roland/scd70/${n}.bin`, import.meta.url)));
const opts = existsSync(TOOL) && HERE ? {} : { skip: 'the SC-D70 images or tools/ are not here' };
const ctx = { deviceId: 0x10 }, dt = (a, d) => dt1([0x42], 0x10, a, d);

test('scd70', opts, async (t) => {
  const { SC8820 } = await import(TOOL), u = new SC8820({ unit: 'scd70' });
  u.ms(4000);
  await osTests(t, { def, SC, u, T, at: { ports: [0x52007], master: 0x52792, texts: 0x580, parts: 0x44494, drums: 0x4d8a0, tones: 0x36ca0, kits: 0x36078 } });

  await t.test('groups by input: 40 is the input\'s own group, 50 the other one (USB port 2: put into the OS\'s own queue)', () => {
    const level = (m) => u.ram[0x44494 + m * 0x4500 + 0x450 + 8], put = (port, hh, v) => { u.midi(dt([hh, 0x11, 0x19], [v]), { port, after: 60 }); return [0, 1].map(level); };
    u.midi(Array.from(SC.reset(ctx)), { after: 400 });
    assert.deepEqual([put(0, 0x40, 1), put(1, 0x40, 2), put(0, 0x50, 3), put(1, 0x50, 4)].map((x) => x.join()), ['1,100', '1,2', '1,3', '4,3']);
  });
});
