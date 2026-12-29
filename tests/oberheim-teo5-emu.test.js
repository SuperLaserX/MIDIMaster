// The TEO-5 editor against the unit's own Main OS 1.1.0.4, run in unicorn: the short form of tools/oberheim/check_teo5.mjs
// (dumps, stored programs, every parameter and global by NRPN, identity, tunings, the sequencer). Skipped without the OS, the
// factory programs, the tool or python with unicorn (re/ and tools/ are not in git).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const at = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const NEEDS = ['tools/oberheim/check_teo5.mjs', 'tools/oberheim/teo5_emu.py', 'tools/sequential/take5_emu.py', 're/ob/teo/TEO-5_Main_v1.1.0.4.syx',
  're/ob/doc/z_TEO-5-Factory-Programs-Categorized-ReadMe/TEO-5-Factory-Programs-Categorized-ReadMe/TEO5_Factory_Programs_Categorized_v1.00.syx'];

test('TEO-5 editor: all as the OS', { timeout: 900000 }, (t) => {
  const missing = NEEDS.find((p) => !existsSync(at(p)));
  if (missing) return t.skip(`${missing} is not here`);
  if (spawnSync('python', ['-I', '-c', 'import unicorn']).status !== 0) return t.skip('python with unicorn is not here');
  const r = spawnSync(process.execPath, [at(NEEDS[0]), '--quick'], { encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
  const out = `${r.stdout}${r.stderr}`;
  assert.equal(r.status, 0, out.slice(-2000));
  assert.match(out, /all as the OS/);
  assert.match(out, /"nrpnParameters":800,"globals":22/);
});
