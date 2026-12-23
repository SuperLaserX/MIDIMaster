// The Yamaha SPX990 editor against the unit's own V1.4 OS run in an emulator (tools/yamaha/spx990): the check that
// stands in for a hardware check (no unit is connected). The tables the editor shows are generated from the same run
// (spx990_fw.mjs) and must match js/devices/defs/yamaha-spx990-fw.js. Skipped when the tools or the EPROM image
// (re/fx/yamaha-spx990/fw/, not in git) are absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const TOOLS = new URL('../tools/yamaha/spx990/board.mjs', import.meta.url);
const tools = () => existsSync(TOOLS);

test('SPX990: the editor against its own firmware run in an emulator (skipped without the image)', { timeout: 600000 }, async (t) => {
  if (!tools() || !(await import(TOOLS.href)).present()) { t.skip('firmware or tools not present'); return; }
  const { check } = await import('../tools/yamaha/spx990/check_editor.mjs');
  const report = await check({ quick: true });
  assert.ok(report.length === 18, `every step ran (${report.length})`);
  assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
});

test('SPX990: the firmware tables are those the emulator gives (skipped without the image)', { timeout: 600000 }, async (t) => {
  if (!tools() || !(await import(TOOLS.href)).present()) { t.skip('firmware or tools not present'); return; }
  const { generate, render } = await import('../tools/yamaha/spx990/spx990_fw.mjs');
  const file = readFileSync(new URL('../js/devices/defs/yamaha-spx990-fw.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.equal(render(generate()), file);
});
