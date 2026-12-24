// The Kurzweil KSP8 editor against the unit's own OS 1.90 run in an emulator (tools/ksp8): the check that stands in for a hardware
// check (no unit is connected). Skipped when the tools or the OS files (re/fx/ksp8/, not in git) are absent.
// All algorithms and more rounds: node tools/ksp8/check_editor.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const TOOL = new URL('../tools/ksp8/check_editor.mjs', import.meta.url), BOARD = new URL('../tools/ksp8/board.mjs', import.meta.url);
test('KSP8: the editor against its own OS run in an emulator (skipped without the OS)', { timeout: 600000 }, async (t) => {
  if (!existsSync(TOOL)) { t.skip('tools not present'); return; }
  if (!(await import(BOARD.href)).present()) { t.skip('firmware not present'); return; }
  const r = spawnSync(process.execPath, [fileURLToPath(TOOL), 'factory', 'studios:3', 'chains:3', 'master', 'remote', 'live', 'store:6'], { encoding: 'utf8', timeout: 580000 });
  assert.equal(r.status, 0, r.stdout.split('\n').filter((l) => /WRONG|right/.test(l)).slice(0, 20).join('\n') + r.stderr.slice(0, 500));
  assert.ok(Number(/(\d+) right, 0 wrong/.exec(r.stdout)?.[1]) > 5000, r.stdout.slice(-200));
});
