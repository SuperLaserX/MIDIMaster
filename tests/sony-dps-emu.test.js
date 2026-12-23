// The Sony DPS-D7 editor against the unit's own OS (V1.50 and V1.40) run in an emulator (tools/sony/dps): the check that stands
// in for a hardware check (no unit is connected). The tables the editor shows are generated from the same run (d7_fw.mjs) and
// must match js/devices/defs/sony-dpsd7-fw.js. Skipped when the tools or the EPROM images (re/fx/sony-dps/fw/, not in git)
// are absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const TOOLS = new URL('../tools/sony/dps/board.mjs', import.meta.url);
const have = async (model) => existsSync(TOOLS) && (await import(TOOLS.href)).haveRom(model);

for (const [model, steps] of [['d7', 28], ['d7_140', 25]]) {
  test(`DPS-D7: the editor against its own firmware run in an emulator: ${model} (skipped without the image)`, { timeout: 600000 }, async (t) => {
    if (!(await have(model))) { t.skip('firmware or tools not present'); return; }
    const { check } = await import('../tools/sony/dps/check_d7.mjs');
    const report = await check(model, { quick: true });
    assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
    assert.equal(report.length, steps, 'every step ran');
  });
}

test('DPS-D7: the firmware tables are those the emulator gives (skipped without the image)', { timeout: 600000 }, async (t) => {
  if (!(await have('d7'))) { t.skip('firmware or tools not present'); return; }
  const { build } = await import('../tools/sony/dps/d7_fw.mjs');
  assert.equal(build(), readFileSync(new URL('../js/devices/defs/sony-dpsd7-fw.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n'));
});
