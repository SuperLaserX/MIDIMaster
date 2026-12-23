// The Alesis DM Pro editor against the unit's own OS 2.00 in the H8/510 emulator (tools/alesis/emu/check_dmpro.mjs; its full
// plan checks every pad, sound and value). Skipped without the firmware image.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const tool = new URL('../tools/alesis/emu/check_dmpro.mjs', import.meta.url);
async function load(t) {
  if (!existsSync(fileURLToPath(tool))) { t.skip('emulator not present'); return null; }
  const { romOf } = await import('../tools/alesis/emu/dmpro_units.mjs');
  if (!romOf()) { t.skip('firmware not present'); return null; }
  return import(tool.href);
}

test('Alesis DM Pro: slots, presets, storing and the complete dump on the unit\'s own OS', { timeout: 300000 }, async (t) => {
  const m = await load(t); if (!m) return;
  assert.equal((await m.behaviour({ bank: true })).length, 16);
});
test('Alesis DM Pro: parameters, values and display texts on the unit\'s own OS (a part of the plan)', { timeout: 300000 }, async (t) => {
  const m = await load(t); if (!m) return;
  for (const [kinds, only, n] of [[['pads'], /^p37\./, 14], [['trig', 'glob'], null, 65], [['set'], /^s2/, 26], [['fx'], null, 30], [['drum'], /^s1\./, 51]]) { const r = await m.check(kinds, { only }); assert.deepEqual(r.bad, []); assert.equal(r.params, n, kinds.join()); }
});
