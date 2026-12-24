// The Alesis Ion, Alesis Micron and Akai Miniak editors against the units' own OS in the ColdFire emulator
// (tools/alesis/emu/check_ion.mjs; run by hand it checks every setting with more values). Skipped without the OS files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const tool = new URL('../tools/alesis/emu/check_ion.mjs', import.meta.url);
async function load(t, which) {
  if (!existsSync(fileURLToPath(tool))) { t.skip('emulator not present'); return null; }
  const { have } = await import('../tools/alesis/emu/ion_unit.mjs');
  if (!have(which)) { t.skip('firmware not present'); return null; }
  return import(tool.href);
}

test("Ion: a part of the settings, their texts, setups and storing on the unit's own OS", { timeout: 300000 }, async (t) => {
  const m = await load(t, 'ion'); if (!m) return;
  const c = new m.IonCheck(), live = c.live(2, 12), texts = c.texts(5), setups = c.setups(2);
  assert.deepEqual([live.differ, texts.differ, setups.differ], [[], [], []]); assert.ok(live.settings >= 15 && texts.settings > 200, `${live.settings} ${texts.settings}`);
});
for (const [which, name] of [['micron', 'Micron'], ['miniak', 'Miniak']]) test(`${name}: every setting, its texts, and the other objects on the unit's own OS`, { timeout: 300000 }, async (t) => {
  const m = await load(t, which); if (!m) return;
  const { _test: T } = await import(which === 'micron' ? '../js/devices/defs/alesis-micron.js' : '../js/devices/defs/akai-miniak.js');
  const c = new m.MicronCheck(which, T), live = c.live(2), texts = c.texts(6), words = c.words(6), objects = c.objects(3);
  assert.deepEqual([live.differ, texts.differ, words.differ, objects.differ], [[], [], [], []]);
  assert.ok(live.settings > 220 && texts.settings > 270 && words.settings === 25 && objects.stored === 9, `${live.settings} ${texts.settings} ${words.settings} ${objects.stored}`);
});
