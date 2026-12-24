// Roland SC-8850: the editor against the unit's own OS 1.01, run whole in tools/roland/sc8850/machine.mjs (program, buttons,
// display; the sound chips make no sound and the USB controller, whose ROM is not dumped, only answers its handshake).
// The checks: tests/helpers/roland-sc8850-os.js. Skipped when the ROMs or the tools are not here.
//   node --test tests/roland-sc8850-emu.test.js      some parts and notes (about three minutes)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dt1 } from '../js/core/midi/roland.js';
import def, { SC } from '../js/devices/defs/roland-sc8850.js';
import * as T from '../js/devices/defs/roland-sc8850-data.js';
import { osTests } from './helpers/roland-sc8850-os.js';

const TOOL = new URL('../tools/roland/sc8850/machine.mjs', import.meta.url), ROM = new URL('../re/roland/sc8850/R01678145.bin', import.meta.url);
const opts = existsSync(TOOL) && existsSync(ROM) ? {} : { skip: 'the SC-8850 ROMs or tools/ are not here' };
const ctx = { deviceId: 0x10 }, dt = (a, d) => dt1([0x42], 0x10, a, d), GROUPS = [0, 1, 2, 3];

test('sc8850 1.01', opts, async (t) => {
  const { SC8850 } = await import(TOOL), u = new SC8850();
  u.ms(4000);
  await osTests(t, {
    def, SC, u, T, at: { ports: [0x52007, 0x52027], master: 0x527b2, texts: 0x604, parts: 0x3ba10, drums: 0x4d89c, tones: 0x2151c, kits: 0x208f4 },
    fx: { rom: u.prog, base: 0x200000, table: 0x27f71c, steps: 0x2a0810 },
  });

  await t.test('groups by input: 40 is the input\'s own group, 50 the other of A and B, 48-78 all four', () => {
    const level = (m) => u.ram[0x3ba10 + m * 0x4500 + 0x450 + 8], put = (port, hh, v) => { u.midi(dt([hh, 0x11, 0x19], [v]), { port, after: 60 }); return GROUPS.map(level); };
    u.midi(Array.from(SC.reset(ctx)), { after: 400 });
    assert.deepEqual([put(0, 0x40, 1), put(1, 0x40, 2), put(2, 0x40, 3), put(3, 0x40, 4)].map((x) => x.join()), ['1,100,100,100', '1,2,100,100', '1,2,3,100', '1,2,3,4']);
    assert.deepEqual([put(0, 0x50, 5), put(1, 0x50, 6), put(2, 0x50, 7), put(0, 0x60, 8), put(0, 0x70, 9)].map((x) => x.join()), ['1,5,3,4', '6,5,3,4', '6,5,3,4', '6,5,3,4', '6,5,3,4']);
  });
});
