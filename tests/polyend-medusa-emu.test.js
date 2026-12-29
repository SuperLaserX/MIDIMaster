// The Medusa editor against the unit's own OS 4.0.1, run in unicorn: the short form of tools/polyend/check_medusa.mjs (Polyend's
// files, every controller, sounds and sequences stored and loaded, every setting that a step can change). Skipped without the
// package, the tool or python with unicorn (re/ and tools/ are not in git).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const at = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const NEEDS = ['tools/polyend/check_medusa.mjs', 'tools/polyend/medusa_emu.py', 're/polyend/medusa/Medusa_Firmware_4.0.1/Medusa_4.0.1_20210422_1142.hex'];

test('Medusa editor: all as the OS', { timeout: 600000 }, (t) => {
  const missing = NEEDS.find((p) => !existsSync(at(p)));
  if (missing) return t.skip(`${missing} is not here`);
  if (spawnSync('python', ['-I', '-c', 'import unicorn']).status !== 0) return t.skip('python with unicorn is not here');
  const r = spawnSync(process.execPath, [at(NEEDS[0]), '--quick'], { encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
  const out = `${r.stdout}${r.stderr}`;
  assert.equal(r.status, 0, out.slice(-2000));
  assert.match(out, /all as the OS/);
  assert.match(out, /"step setting":123/);
});
