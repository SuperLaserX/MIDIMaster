// The Alesis Andromeda A6 editor against the unit's own OS 1.40.12 in the ColdFire emulator (tools/alesis/emu/check_a6.mjs;
// its full plan checks every parameter). Following the panel, reading the settings. Skipped without the firmware image.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const tool = new URL('../tools/alesis/emu/check_a6.mjs', import.meta.url);
async function load(t) {
  if (!existsSync(fileURLToPath(tool))) { t.skip('emulator not present'); return null; }
  const { haveA6 } = await import('../tools/alesis/emu/a6_unit.mjs');
  if (!haveA6()) { t.skip('firmware not present'); return null; }
  return import(tool.href);
}

test("Andromeda: what each knob position means, and following four knobs of the unit's own OS", { timeout: 300000 }, async (t) => {
  const m = await load(t); if (!m) return;
  const s = await m.check(['scales']); assert.deepEqual(s.bad, []);
  const r = await m.check(['panel'], { only: /^17,[0-3]$/ }); assert.deepEqual(r.bad, []); assert.ok(r.values >= 6, `${r.values} moves`);
});
test("Andromeda: reading the settings of the unit's own OS", { timeout: 300000 }, async (t) => {
  const m = await load(t); if (!m) return;
  const r = await m.check(['read']); assert.deepEqual(r.bad, []); assert.ok(r.values >= 50, `${r.values}`);
});
