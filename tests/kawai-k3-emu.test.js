// The K3 / K3m editor against the unit's own program run in an emulator (tools/kawai/check_k3.mjs): every message the editor
// sends goes through the code the unit runs. Skipped when the emulator (tools/) or the firmware (re/) is absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const TOOL = new URL('../tools/kawai/check_k3.mjs', import.meta.url);
test('Kawai K3m: the editor against its own program run in an emulator (skipped without the firmware)', { timeout: 300000 }, async (t) => {
  if (!existsSync(TOOL) || !existsSync(new URL('../re/tmp/erica-linn/k3/6p16.bin', import.meta.url))) { t.skip('firmware or tools not present'); return; }
  const { checkK3 } = await import(TOOL.href);
  const r = await checkK3();
  assert.deepEqual(r.bad, []);
  assert.ok(r.total >= 3440, `${r.total} checks`);
});
