// The YS200 and TQ5 editors' messages through the units' own operating systems (tools/yamaha/check_ys200.mjs; about a
// minute). The TQ5 runs the parts where its OS differs; `node tools/yamaha/check_ys200.mjs tq5` runs them all. Needs
// their ROMs in re/yamaha.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const CHECK = new URL('../tools/yamaha/check_ys200.mjs', import.meta.url);
const skip = (rom) => !(existsSync(new URL(`../re/yamaha/${rom}`, import.meta.url)) && existsSync(CHECK)) && 'no ROM in re/yamaha';

test('YS200: every parameter, effect texts, stores, MULTI, songs and the complete dump, run by its own OS', { skip: skip('ys200/xf499A_YS200V10.BIN') }, async () => {
  const n = await (await import(CHECK)).check('ys200');
  assert.ok(n.params === 213 && n.values > 2000 && n.texts === 508 && n.stores === 9 && n.voices === 105 && n.multis === 10 && n.songs === 6 && n.dump === 27, JSON.stringify(n));
});

test('TQ5: stores, songs and the complete dump, run by its own OS', { skip: skip('tq5/Yamaha-TQ5-ROM-V1.00.BIN') }, async () => {
  const n = await (await import(CHECK)).check('tq5', { parts: ['slots', 'card', 'song', 'dump'] });
  assert.ok(n.stores === 9 && n.voices === 105 && n.songs === 6 && n.dump === 26, JSON.stringify(n));
});
