// The Sony DPS-V77 editor against the unit's own OS (1.10) run in an emulator (tools/sony/dpsv77): the check that stands in for a
// hardware check (no unit is connected), and the tables of js/devices/defs/sony-dpsv77-fw.js against the same run. Skipped when the
// tools or the image (re/fx/sony-dps/fw/, not in git) are absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const TOOLS = new URL('../tools/sony/dpsv77/board.mjs', import.meta.url);
const have = async () => existsSync(TOOLS) && (await import(TOOLS.href)).haveImage();

test('DPS-V77: the firmware tables are those the OS holds (skipped without the image)', { timeout: 600000 }, async (t) => {
  if (!(await have())) { t.skip('firmware or tools not present'); return; }
  const { build } = await import('../tools/sony/dpsv77/v77_fw.mjs');
  assert.equal(build(), readFileSync(new URL('../js/devices/defs/sony-dpsv77-fw.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n'));
});

test('DPS-V77: the editor against its own firmware run in an emulator (skipped without the image)', { timeout: 1800000 }, async (t) => {
  if (!(await have())) { t.skip('firmware or tools not present'); return; }
  const { check } = await import('../tools/sony/dpsv77/check_v77.mjs');
  const report = await check({ quick: true });
  assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
  assert.equal(report.length, 20, 'every step ran');
});
