// The Synth editor against the unit's own OS 2.0.1, run in unicorn: the short form of tools/polyend/check_synth.mjs (every list text, every
// controller of every engine with its 128 values, what its knobs send, patches read and saved). Skipped without the package, the tool or
// python with unicorn (re/ and tools/ are not in git).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const at = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const NEEDS = ['tools/polyend/check_synth.mjs', 'tools/polyend/synth_emu.py', 're/polyend/synth/Synth-2.0.1-Update/firmware/Synth_v2.0.1.psf'];

test('Synth editor: all as the unit', { timeout: 600000 }, (t) => {
  const missing = NEEDS.find((p) => !existsSync(at(p)));
  if (missing) return t.skip(`${missing} is not here`);
  if (spawnSync('python', ['-I', '-c', 'import unicorn']).status !== 0) return t.skip('python with unicorn is not here');
  const r = spawnSync(process.execPath, [at(NEEDS[0]), at(NEEDS[2]), '3'], { encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
  const out = `${r.stdout}${r.stderr}`;
  assert.equal(r.status, 0, out.slice(-2000));
  assert.match(out, /all as the unit/);
  assert.match(out, /"controllers":32512/);
});
