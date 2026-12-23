// The Ensoniq DP Pro editor against the unit's own OS 1.10 run in an emulator (tools/ensoniq/dppro): the check that
// stands in for a hardware check (no unit is connected). The tables the editor shows are generated from the same EPROMs
// (dppro_fw.mjs). Skipped when the tools or the EPROM image (re/fx/ensoniq-dppro/fw/, not in git) are absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const TOOLS = new URL('../tools/ensoniq/dppro/board.mjs', import.meta.url);
const ready = async () => existsSync(TOOLS) && (await import(TOOLS.href)).present();

test('DP Pro: the editor against its own OS run in an emulator (skipped without the image)', { timeout: 600000 }, async (t) => {
  if (!(await ready())) { t.skip('firmware or tools not present'); return; }
  const { check } = await import('../tools/ensoniq/dppro/check_editor.mjs');
  const r = check({ quick: true });
  assert.deepEqual(r.wrong.slice(0, 20), []);
  assert.ok(r.right > 80000 && r.log.length === 6, `${r.right} checks`);
});

test('DP Pro: the firmware tables are those the EPROMs give (skipped without the image)', { timeout: 600000 }, async (t) => {
  if (!(await ready())) { t.skip('firmware or tools not present'); return; }
  const tool = fileURLToPath(new URL('../tools/ensoniq/dppro/dppro_fw.mjs', import.meta.url));
  assert.match(execFileSync(process.execPath, [tool, '--check'], { encoding: 'utf8' }), /up to date/);
});
