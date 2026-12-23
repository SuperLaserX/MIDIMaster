// The Sony DPS-V55 editor against the unit's own OS (1.02) run in an emulator (tools/sony/dpsv55): the check that stands in for a
// hardware check (no unit is connected). Skipped when the tools or the image (not in git) are absent. The whole comparison:
// node tools/sony/dpsv55/check_v55.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const TOOLS = new URL('../tools/sony/dpsv55/board.mjs', import.meta.url);

test('DPS-V55: the editor against its own firmware run in an emulator (skipped without the image)', { timeout: 900000 }, async (t) => {
  if (!existsSync(TOOLS) || !(await import(TOOLS.href)).haveImage()) { t.skip('firmware or tools not present'); return; }
  const { check } = await import('../tools/sony/dpsv55/check_v55.mjs');
  const report = await check({ quick: true });
  assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
  assert.equal(report.length, 15, 'every step ran');
});
