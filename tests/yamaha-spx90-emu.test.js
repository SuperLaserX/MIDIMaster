// The Yamaha SPX90 / SPX90II editor against the units' own programs run in an emulator (tools/yamaha/spx90): the check that
// stands in for a hardware check (no unit is connected). The tables the editor shows are generated from the same EPROMs
// (spx90_fw.mjs) and must match js/devices/defs/yamaha-spx90-fw.js. Skipped when the tools or the images
// (re/fx/yamaha-spx90/, not in git) are absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const TOOLS = new URL('../tools/yamaha/spx90/board.mjs', import.meta.url);
const ready = async (id) => existsSync(TOOLS) && (await import(TOOLS.href)).present(id);

for (const id of ['ii', 'v12', 'v11']) {
  test(`SPX90: the editor against the program ${id} run in an emulator (skipped without the image)`, { timeout: 300000 }, async (t) => {
    if (!(await ready(id))) { t.skip('firmware or tools not present'); return; }
    const { check } = await import('../tools/yamaha/spx90/check_editor.mjs');
    const report = await check(id, { quick: true });
    assert.equal(report.length, 16, 'every step ran');
    assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
  });
}

test('SPX90: the tables are those of the EPROMs (skipped without the images)', async (t) => {
  if (!(await ready('ii')) || !(await ready('v12')) || !(await ready('v11'))) { t.skip('firmware or tools not present'); return; }
  const { generate, render } = await import('../tools/yamaha/spx90/spx90_fw.mjs');
  const file = readFileSync(new URL('../js/devices/defs/yamaha-spx90-fw.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.equal(render(generate()), file);
});
