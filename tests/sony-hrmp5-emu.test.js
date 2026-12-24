// The Sony HR-MP5 editor against the unit's own OS (1.10E) run in an emulator (tools/sony/hrmp5): the check that stands in for a
// hardware check (no unit is connected), and the tables of js/devices/defs/sony-hrmp5-fw.js against the same run. Skipped when the
// tools or the EPROM image (re/fx/sony-dps/fw/, not in git) are absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const TOOLS = new URL('../tools/sony/hrmp5/board.mjs', import.meta.url);
const have = async () => existsSync(TOOLS) && (await import(TOOLS.href)).haveRom('mp5');

test('HR-MP5: the firmware tables are those the emulator gives (skipped without the image)', { timeout: 600000 }, async (t) => {
  if (!(await have())) { t.skip('firmware or tools not present'); return; }
  const { build } = await import('../tools/sony/hrmp5/mp5_fw.mjs');
  assert.equal(build(), readFileSync(new URL('../js/devices/defs/sony-hrmp5-fw.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n'));
});

test('HR-MP5: the editor against its own firmware run in an emulator (skipped without the image)', { timeout: 900000 }, async (t) => {
  if (!(await have())) { t.skip('firmware or tools not present'); return; }
  const { check } = await import('../tools/sony/hrmp5/check_mp5.mjs');
  const report = await check({ quick: true });
  assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
  assert.equal(report.length, 24, 'every step ran');
});
