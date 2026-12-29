// The Akai MPX16 editor against routines of the unit's own OS 1.0.19 in an emulator (tools/akai/check_mpx16.py): 140 kits through the
// OS's kit reader, its display routines and its kit writer, and 668 WAV files through its check of files.
// Skipped without the firmware image (re/akai/mpx, not in git) or without Python's unicorn.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
test('MPX16: kits of the editor, read, shown and written by the unit\'s own OS; WAV files it takes', { timeout: 300000 }, (t) => {
  if (!existsSync(here('re/akai/mpx/fw.bin')) || !existsSync(here('tools/akai/check_mpx16.py'))) return t.skip('firmware image not here');
  if (spawnSync('python', ['-c', 'import unicorn']).status !== 0) return t.skip('Python with unicorn not here');
  const cases = spawnSync(process.execPath, [here('tools/akai/check_mpx16_cases.mjs')], { maxBuffer: 1e9 }); assert.equal(cases.status, 0, String(cases.stderr));
  mkdirSync(here('re/tmp/akai'), { recursive: true }); const file = here(`re/tmp/akai/mpx16-${process.pid}.json`); writeFileSync(file, cases.stdout);
  try {
    const r = spawnSync('python', [here('tools/akai/check_mpx16.py'), file], { maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'pipe'] }); assert.equal(r.status, 0, String(r.stderr).slice(-2000));
    const out = JSON.parse(String(r.stdout).trim().split('\n').pop()); assert.ok(out.checked > 30000); assert.deepEqual(out.bad, []);
  } finally { rmSync(file, { force: true }); }
});
