// The Drawmer M500 editor against the unit's own OS v3.27 run in an emulator (tools/drawmer/m500; the slave CPU is
// modelled on its real ROM): the check that stands in for a hardware check (no unit is connected). Skipped when the
// tools or the EPROM images (re/fx/drawmer-m500/fw/, not in git) are absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const TOOLS = new URL('../tools/drawmer/m500/board.mjs', import.meta.url);
const ready = async () => existsSync(TOOLS) && (await import(TOOLS.href)).present();

test('M500: the editor against its own firmware run in an emulator (skipped without the image)', { timeout: 600000 }, async (t) => {
  if (!(await ready())) { t.skip('firmware or tools not present'); return; }
  const { check } = await import('../tools/drawmer/m500/check_editor.mjs');
  const report = await check({ quick: true });
  assert.ok(report.length >= 250, `every step ran (${report.length})`);
  assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
});

test('M500: the texts, template and factory patches are those the emulator gives (skipped without the image)', { timeout: 600000 }, async (t) => {
  if (!(await ready())) { t.skip('firmware or tools not present'); return; }
  const { renderAll, render } = await import('../tools/drawmer/m500/m500_fw.mjs');
  const file = readFileSync(new URL('../js/devices/defs/drawmer-m500-fw.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.equal(render(renderAll()), file);
});
