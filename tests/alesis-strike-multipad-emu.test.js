// The Strike MultiPad editor against routines of the unit's own OS 1.3 in an emulator (tools/alesis/emu/check_multipad.py): 60 kits
// through the OS's kit reader, its value and text routines, its effect loaders and its kit writer.
// Skipped without the firmware image (re/alesis/multipad, not in git) or without Python's unicorn.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
for (const [script, least, title] of [['check_multipad.py', 35000, 'kits of the editor, read, shown and written by the unit\'s own OS'], ['check_multipad_live.py', 700, 'live effects: the messages of its own menus, taken by each MIDI input']]) test(`Strike MultiPad: ${title}`, { timeout: 300000 }, (t) => {
  if (!existsSync(here('re/alesis/multipad/v13_prt1.bin'))) return t.skip('firmware image not here');
  if (spawnSync('python', ['-c', 'import unicorn']).status !== 0) return t.skip('Python with unicorn not here');
  const cases = spawnSync(process.execPath, [here('tools/alesis/emu/check_multipad_cases.mjs')], { maxBuffer: 1e9 }); assert.equal(cases.status, 0, String(cases.stderr));
  mkdirSync(here('re/tmp/alesis'), { recursive: true }); const file = here(`re/tmp/alesis/multipad-${process.pid}-${least}.json`); writeFileSync(file, cases.stdout);
  try {
    const r = spawnSync('python', [here(`tools/alesis/emu/${script}`), file], { maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'pipe'] }); assert.equal(r.status, 0, String(r.stderr).slice(-2000));
    const out = JSON.parse(String(r.stdout).trim().split('\n').pop()); assert.ok(out.checked > least); assert.deepEqual(out.bad, []);
  } finally { rmSync(file, { force: true }); }
});
