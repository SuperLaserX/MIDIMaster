// The Alesis Andromeda A6 editor against the unit's own OS 1.40.12 in the ColdFire emulator (tools/alesis/emu/check_a6.mjs;
// its full plan checks every parameter). Mixes, effects, whole sends. Skipped without the firmware image.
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

test("Andromeda: a sixth of a mix channel's program and of the mix on the unit's own OS", { timeout: 300000 }, async (t) => {
  const m = await load(t); if (!m) return;
  for (const [kinds, plan, least] of [[['chan'], { part: 4, parts: 6 }, 100], [['mix'], { part: 1, parts: 6 }, 50]]) { const r = await m.check(kinds, plan); assert.deepEqual(r.bad, []); assert.ok(r.params >= least, `${kinds}: ${r.params}`); }
});
test("Andromeda: effect types and whole programs and mixes on the unit's own OS", { timeout: 300000 }, async (t) => {
  const m = await load(t); if (!m) return;
  assert.deepEqual((await m.check(['fx'], { part: 2, parts: 6 })).bad, []);
  assert.deepEqual((await m.check(['whole'], { wholes: 1 })).bad, []);
});
