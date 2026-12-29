// The OB-X8 editor against the unit's own Main OS 2.0.0.1, run in unicorn: the short form of tools/oberheim/check_obx8.mjs
// (dumps, stored programs, every parameter and global by NRPN, identity, tunings, splits and doubles, the published sounds). Skipped without the OS, the
// V2 sound banks, the tool or python with unicorn (re/ and tools/ are not in git).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const at = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const NEEDS = ['tools/oberheim/check_obx8.mjs', 'tools/oberheim/obx8_emu.py', 'tools/sequential/p5r4_emu.py', 're/ob/x8b/OBX8_Main_2.0.0.1.syx',
  're/ob/doc/z_OB-X8-V2-User-Groups-1-2', 're/ob/doc/z_OB-X8-V2-Split-Double-Binaural'];

test('OB-X8 editor: all as the OS', { timeout: 900000 }, (t) => {
  const missing = NEEDS.find((p) => !existsSync(at(p)));
  if (missing) return t.skip(`${missing} is not here`);
  if (spawnSync('python', ['-I', '-c', 'import unicorn']).status !== 0) return t.skip('python with unicorn is not here');
  const r = spawnSync(process.execPath, [at(NEEDS[0]), '--quick'], { encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
  const out = `${r.stdout}${r.stderr}`;
  assert.equal(r.status, 0, out.slice(-2000));
  assert.match(out, /all as the OS/);
  assert.match(out, /"splits":12,"globals":28,"shared":28/);
});
