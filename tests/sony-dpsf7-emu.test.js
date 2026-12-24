// The Sony DPS-F7 editor against the unit's own OS (V1.03) run in an emulator (tools/sony/dps): the check that stands in for a
// hardware check (no unit is connected), and the tables of js/devices/defs/sony-dpsf7-fw.js against the same run. Skipped when
// the tools or the EPROM image (re/fx/sony-dps/fw/, not in git) are absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const TOOLS = new URL('../tools/sony/dps/board.mjs', import.meta.url);
const have = async () => existsSync(TOOLS) && (await import(TOOLS.href)).haveRom('f7');

test('DPS-F7: the firmware tables are those the emulator gives (skipped without the image)', { timeout: 600000 }, async (t) => {
  if (!(await have())) { t.skip('firmware or tools not present'); return; }
  const { build } = await import('../tools/sony/dps/f7_fw.mjs');
  assert.equal(build(), readFileSync(new URL('../js/devices/defs/sony-dpsf7-fw.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n'));
});

test('DPS-F7: the editor against its own firmware run in an emulator (skipped without the image)', { timeout: 900000 }, async (t) => {
  if (!(await have())) { t.skip('firmware or tools not present'); return; }
  const { check } = await import('../tools/sony/dps/check_f7.mjs');
  const report = await check('f7', { quick: true });
  assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
  assert.equal(report.length, 42, 'every step ran');
});
