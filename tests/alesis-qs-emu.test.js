// The Alesis QS editors against the units' own OS, run in the H8/510 emulator (tools/alesis/emu/check_qs.mjs; its full plan
// checks every parameter of every model). Skipped without the firmware images.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const tool = new URL('../tools/alesis/emu/check_qs.mjs', import.meta.url);
async function load(t) {
  if (!existsSync(fileURLToPath(tool))) { t.skip('emulator not present'); return null; }
  const { romOf } = await import('../tools/alesis/emu/qs_units.mjs');
  if (!['qs6', 'qs8', 'qsr', 'qs62'].every((u) => romOf(u))) { t.skip('firmware not present'); return null; }
  return import(tool.href);
}

test('Alesis QS: presets, storing and playing on the units\' own OS', { timeout: 300000 }, async (t) => {
  const m = await load(t); if (!m) return;
  for (const u of ['qs6', 'qs8', 'qsr', 'qs62']) assert.equal((await m.behaviour(u)).length, 13, u);
});
test('Alesis QS: parameters, values and display texts on the units\' own OS (a part of the plan)', { timeout: 300000 }, async (t) => {
  const m = await load(t); if (!m) return;
  for (const [u, kinds] of [['qs6', ['glob']], ['qsr', ['fx1']]]) { const r = await m.check(u, kinds); assert.deepEqual(r.bad, []); assert.ok(r.params > 13); }
});
