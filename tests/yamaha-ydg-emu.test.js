// The Yamaha YDG2030 and YDP2006 editors against the units' own V1.1 OS run in an emulator (tools/yamaha/ydg): the check that
// stands in for a hardware check (no unit is connected). The tables the editor shows are generated from the same run
// (ydg_fw.mjs) and must match js/devices/defs/yamaha-ydg-fw.js. Skipped when the tools or the EPROM image
// (re/fx/yamaha-ydg/fw/, not in git) are absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const TOOLS = new URL('../tools/yamaha/ydg/board.mjs', import.meta.url);
const tools = () => existsSync(TOOLS);

test('YDG: the editor against its own firmware run in an emulator (skipped without the image)', { timeout: 600000 }, async (t) => {
  if (!tools() || !(await import(TOOLS.href)).haveRom()) { t.skip('firmware or tools not present'); return; }
  const { check } = await import('../tools/yamaha/ydg/check_editor.mjs');
  const report = (await Promise.all(['ydg2030', 'ydp2006'].map((model) => check(model, { quick: true })))).flat();
  assert.ok(report.length === 48, `every step ran (${report.length})`);
  assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
});

test('YDG: the firmware tables are those the emulator gives (skipped without the image)', { timeout: 600000 }, async (t) => {
  if (!tools() || !(await import(TOOLS.href)).haveRom()) { t.skip('firmware or tools not present'); return; }
  const { generate, render } = await import('../tools/yamaha/ydg/ydg_fw.mjs');
  const file = readFileSync(new URL('../js/devices/defs/yamaha-ydg-fw.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.equal(render(generate()), file);
});
