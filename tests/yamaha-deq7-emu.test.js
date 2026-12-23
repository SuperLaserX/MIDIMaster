// The Yamaha DEQ7 editor against the unit's own v1.6 firmware run in an emulator (tools/yamaha/deq7): the check that
// stands in for a hardware check (no unit is connected). The tables the editor shows are generated from the same run
// (deq7_fw.mjs) and must match js/devices/defs/yamaha-deq7-fw.js. Skipped when the tools or the EPROM image
// (re/fx/yamaha-deq7/fw/, not in git) are absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const TOOLS = new URL('../tools/yamaha/deq7/board.mjs', import.meta.url);
const tools = () => existsSync(TOOLS);

test('DEQ7: the editor against its own firmware run in an emulator (skipped without the image)', { timeout: 600000 }, async (t) => {
  if (!tools() || !(await import(TOOLS.href)).present()) { t.skip('firmware or tools not present'); return; }
  const { check } = await import('../tools/yamaha/deq7/check_editor.mjs');
  const report = await check({ quick: true });
  assert.ok(report.length >= 150, `every step ran (${report.length})`);
  assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
});

test('DEQ7: the firmware tables are those the emulator gives (skipped without the image)', { timeout: 600000 }, async (t) => {
  if (!tools() || !(await import(TOOLS.href)).present()) { t.skip('firmware or tools not present'); return; }
  const { generate, render } = await import('../tools/yamaha/deq7/deq7_fw.mjs');
  const file = readFileSync(new URL('../js/devices/defs/yamaha-deq7-fw.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.equal(render(generate({ quick: true })), file);
});
