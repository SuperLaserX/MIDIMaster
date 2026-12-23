// The Roland SRV-2000 editor against the unit's own v1.5 firmware run in an emulator (tools/roland/srv2000): the check
// that stands in for a hardware check (no unit is connected; the SRV-2000 has no MIDI OUT). The tables the editor shows
// are generated from the same run (srv2000_fw.mjs) and must match js/devices/defs/roland-srv2000-fw.js. Skipped when
// the tools or the EPROM image (re/fx/roland-srv2000/fw/, not in git) are absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const TOOLS = new URL('../tools/roland/srv2000/board.mjs', import.meta.url);
const tools = () => existsSync(TOOLS);

test('SRV-2000: the editor against its own firmware run in an emulator (skipped without the image)', { timeout: 600000 }, async (t) => {
  if (!tools() || !(await import(TOOLS.href)).present()) { t.skip('firmware or tools not present'); return; }
  const { check } = await import('../tools/roland/srv2000/check_editor.mjs');
  const report = await check({ quick: true });
  assert.ok(report.length >= 80, `every step ran (${report.length})`);
  assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
});

test('SRV-2000: the firmware tables are those the emulator gives (skipped without the image)', { timeout: 600000 }, async (t) => {
  if (!tools() || !(await import(TOOLS.href)).present()) { t.skip('firmware or tools not present'); return; }
  const { generate, render } = await import('../tools/roland/srv2000/srv2000_fw.mjs');
  const file = readFileSync(new URL('../js/devices/defs/roland-srv2000-fw.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.equal(render(generate()), file);
});
