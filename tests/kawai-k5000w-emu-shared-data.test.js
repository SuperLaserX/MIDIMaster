// What the K5000W shares with the K5000S against its own OS 4.03 run in an emulator (tools/kawai/check_k5000.mjs): stored sounds, bank dumps, the values of the parameters.
// One of nine files, so that they run side by side; the tool's full run (node tools/kawai/check_k5000.mjs w) tries every
// value. Skipped when the emulator (tools/) or the firmware (re/) is absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const TOOL = new URL('../tools/kawai/check_k5000.mjs', import.meta.url);
test('Kawai K5000W 4.03, stored sounds, bank dumps, the values of the parameters: the editor against its own program run in an emulator (skipped without the firmware)', { timeout: 900000 }, async (t) => {
  if (!existsSync(TOOL)) { t.skip('tools not present'); return; }
  const { checkK5000, present } = await import(TOOL.href);
  if (!present()) { t.skip('firmware not present'); return; }
  const r = await checkK5000({ quick: true, models: ['w'], parts: ['data'] });
  assert.deepEqual(r.bad, []);
  assert.ok(r.total >= 1100, `${r.total} checks`);
});
