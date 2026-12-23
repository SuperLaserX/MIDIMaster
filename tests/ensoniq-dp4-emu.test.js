// The Ensoniq DP/4 editor against the unit's own OS v1.15 run in an emulator (tools/ensoniq/dp4): the check that
// stands in for a hardware check (no unit is connected). The parameter tables the editor shows are generated from the
// same EPROMs (dp4_fw.mjs) and must match js/devices/defs/ensoniq-dp4-fw.js; the editor's page drawing must match the
// OS's for every page. Skipped when the tools or the EPROM images (re/fx/ensoniq-dp4/fw/, not in git) are absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const TOOLS = new URL('../tools/ensoniq/dp4/board.mjs', import.meta.url);
const ready = async () => existsSync(TOOLS) && (await import(TOOLS.href)).present();

test('DP/4: the editor against its own OS run in an emulator (skipped without the images)', { timeout: 600000 }, async (t) => {
  if (!(await ready())) { t.skip('firmware or tools not present'); return; }
  const { check } = await import('../tools/ensoniq/dp4/check_editor.mjs');
  const { report, fails } = await check({ quick: true });
  assert.ok(report.length >= 30, `every step ran (${report.length})`);
  assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
  assert.equal(fails, 0);
});

test('DP/4: the editor draws each page as the OS does (skipped without the images)', { timeout: 600000 }, async (t) => {
  if (!(await ready())) { t.skip('firmware or tools not present'); return; }
  const { check } = await import('../tools/ensoniq/dp4/check_render.mjs');
  const r = check({ quick: true });
  assert.ok(r.pages > 1000 && r.values > 10000, `${r.pages} pages, ${r.values} values`);
  assert.equal(r.bad, 0);
});

test('DP/4: the firmware tables are those the EPROMs give (skipped without the images)', { timeout: 600000 }, async (t) => {
  if (!(await ready())) { t.skip('firmware or tools not present'); return; }
  const tool = fileURLToPath(new URL('../tools/ensoniq/dp4/dp4_fw.mjs', import.meta.url));
  const out = execFileSync(process.execPath, [tool, '--check'], { encoding: 'utf8' });
  assert.match(out, /is up to date/);
});
