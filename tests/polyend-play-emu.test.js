// The Play and Play+ editors against the units' own programs (Play 1.6.0, Play+ 1.3.0), run in unicorn: tools/polyend/check_play.mjs and check_play_patch.mjs. Skipped
// without the packages, the tool or python with unicorn (re/ and tools/ are not in git).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const at = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url)), TOOLS = ['tools/polyend/check_play.mjs', 'tools/polyend/play_emu.py'];
for (const [unit, file] of [['Play', 're/polyend/play/PolyendPlay_v1.6.0.ppf'], ['Play+', 're/polyend/play/PlayPlus_v1.3.0/PlayPlus_v1.3.0.ppf']]) {
  test(`${unit} editor: all as the unit`, { timeout: 600000 }, (t) => {
    const missing = [...TOOLS, file].find((p) => !existsSync(at(p))); if (missing) return t.skip(`${missing} is not here`);
    if (spawnSync('python', ['-I', '-c', 'import unicorn']).status !== 0) return t.skip('python with unicorn is not here');
    const r = spawnSync(process.execPath, [at(TOOLS[0]), at(file), '3'], { encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } }), out = `${r.stdout}${r.stderr}`;
    assert.equal(r.status, 0, out.slice(-2000)); assert.match(out, /all as the unit/);
  });
}
test('Play+ patches: all as the unit', { timeout: 600000 }, (t) => {
  const file = 're/polyend/play/PlayPlus_v1.3.0/PlayPlus_v1.3.0.ppf', missing = ['tools/polyend/check_play_patch.mjs', 'tools/polyend/play_patch_emu.py', file].find((p) => !existsSync(at(p))); if (missing) return t.skip(`${missing} is not here`);
  if (spawnSync('python', ['-I', '-c', 'import unicorn']).status !== 0) return t.skip('python with unicorn is not here');
  const r = spawnSync(process.execPath, [at('tools/polyend/check_play_patch.mjs'), at(file), '4'], { encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } }), out = `${r.stdout}${r.stderr}`;
  assert.equal(r.status, 0, out.slice(-2000)); assert.match(out, /all as the unit/);
});
