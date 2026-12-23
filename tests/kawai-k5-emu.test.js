// The K5 / K5m editor against the units' own programs run in an emulator (tools/kawai/check_k5.mjs): every message the
// editor sends goes through the code the unit runs. Skipped when the emulator (tools/) or the firmware (re/) is absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const TOOL = new URL('../tools/kawai/check_k5.mjs', import.meta.url);
test('Kawai K5 1.3, 1.0 and K5m 1.2: the editor against their own programs run in an emulator (skipped without the firmware)', { timeout: 400000 }, async (t) => {
  if (!existsSync(TOOL) || !['k5_13', 'k5_10', 'k5m_12'].every((n) => existsSync(new URL(`../re/tmp/erica-linn/k5/${n}.bin`, import.meta.url)))) { t.skip('firmware or tools not present'); return; }
  const { checkK5 } = await import(TOOL.href);
  const r = await checkK5();
  assert.deepEqual(r.bad, []);
  assert.ok(r.total >= 24850, `${r.total} checks`);
});
