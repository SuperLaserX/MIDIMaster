// The Chordcat editor against the unit's own firmware 1.41, run in unicorn: the short form of tools/alphatheta/check_chordcat.mjs
// (projects and chordsets added, read back, renamed, loaded; stops half way; the selected pattern). Skipped without the package, the
// tool or python with unicorn (re/ and tools/ are not in git).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const at = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const NEEDS = ['tools/alphatheta/check_chordcat.mjs', 'tools/alphatheta/chordcat_emu.py', 're/triage/chordcat/x/Chordcat_v141.upd'];

test('Chordcat editor: all as the firmware', { timeout: 600000 }, (t) => {
  const missing = NEEDS.find((p) => !existsSync(at(p)));
  if (missing) return t.skip(`${missing} is not here`);
  if (spawnSync('python', ['-I', '-c', 'import unicorn']).status !== 0) return t.skip('python with unicorn is not here');
  const r = spawnSync(process.execPath, [at(NEEDS[0]), '--quick'], { encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
  const out = `${r.stdout}${r.stderr}`;
  assert.equal(r.status, 0, out.slice(-2000));
  assert.match(out, /all as the firmware/);
  assert.match(out, /"loaded":4/);
});
