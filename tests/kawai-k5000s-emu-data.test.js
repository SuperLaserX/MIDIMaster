// The K5000S / K5000R editor against the units' own OS 4.04 run in an emulator (tools/kawai/check_k5000.mjs): stored sounds, bank dumps, the values of the parameters.
// One of six files, so that they run side by side; the tool's full run (node tools/kawai/check_k5000.mjs s) tries every
// value. Skipped when the emulator (tools/) or the firmware (re/) is absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const TOOL = new URL('../tools/kawai/check_k5000.mjs', import.meta.url);
test('Kawai K5000S 4.04, stored sounds, bank dumps, the values of the parameters: the editor against its own program run in an emulator (skipped without the firmware)', { timeout: 900000 }, async (t) => {
  if (!existsSync(TOOL)) { t.skip('tools not present'); return; }
  const { checkK5000, present } = await import(TOOL.href);
  if (!present()) { t.skip('firmware not present'); return; }
  const r = await checkK5000({ quick: true, models: ['s'], parts: ['data'] });
  assert.deepEqual(r.bad, []);
  assert.ok(r.total >= 1190, `${r.total} checks`);
});
