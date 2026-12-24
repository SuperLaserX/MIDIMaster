// Runs the tests of the helper in helpers/zenology (Windows PowerShell 5.1, its own practice window, no window on the
// screen, the real pointer is not used). Used by tests/zenology-helper.test.js and tests/zenology-helper-emu.test.js.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const here = (p) => fileURLToPath(new URL(`../../${p}`, import.meta.url));

/** Runs helpers/zenology/test/run.ps1 with these arguments. Returns the number of tests that passed, or skips. */
export function helperTests(t, args) {
  if (process.platform !== 'win32') { t.skip('Windows only'); return -1; }
  const env = { ...process.env };
  if (existsSync(here('re'))) {             // in the work tree: the compiler's files stay in re/
    const tmp = here('re/tmp/zenology/tmp');
    mkdirSync(tmp, { recursive: true });
    env.TEMP = tmp; env.TMP = tmp;
  }
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', here('helpers/zenology/test/run.ps1'), ...args],
    { env, encoding: 'utf8', maxBuffer: 1e8, windowsHide: true });
  if (r.error) { t.skip('Windows PowerShell not here'); return -1; }
  const out = String(r.stdout), tail = out.slice(-3000) + String(r.stderr).slice(-2000);
  assert.deepEqual(out.split(/\r?\n/).filter((l) => l.startsWith('not ok')), [], tail);
  assert.equal(r.status, 0, tail);
  const m = /# passed (\d+), failed 0/.exec(out);
  assert.ok(m && Number(m[1]) > 0, tail);
  return Number(m[1]);
}
