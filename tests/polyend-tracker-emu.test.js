// The editors of the Tracker, Tracker Mini and Tracker+ against the units' own programs (1.9.2, 2.2.1, 1.2.0), run in unicorn:
// tools/polyend/check_tracker.mjs and, for the patches of the last two, check_play_patch.mjs. Skipped without the packages, the tools or python
// with unicorn (re/ and tools/ are not in git).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const at = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url)), DIR = 're/polyend/tracker/', MINI = `${DIR}TrackerMini_2.2.1.ptf`, PLUS = `${DIR}TrackerPlus_1.2.0.ptf`, TOOL = 'tools/polyend/check_tracker.mjs', PATCHES = 'tools/polyend/check_play_patch.mjs';
for (const [name, tool, emu, file] of [['Tracker', TOOL, 'tracker_emu.py', `${DIR}PolyendTracker_1.9.2.ptf`], ['Tracker Mini', TOOL, 'tracker_m7_emu.py', MINI], ['Tracker+', TOOL, 'tracker_m7_emu.py', PLUS], ['Tracker Mini patches', PATCHES, 'play_patch_emu.py', MINI], ['Tracker+ patches', PATCHES, 'play_patch_emu.py', PLUS]]) {
  test(`${name}: all as the unit`, { timeout: 600000 }, (t) => {
    const missing = [tool, `tools/polyend/${emu}`, file].find((p) => !existsSync(at(p))); if (missing) return t.skip(`${missing} is not here`);
    if (spawnSync('python', ['-I', '-c', 'import unicorn']).status !== 0) return t.skip('python with unicorn is not here');
    const r = spawnSync(process.execPath, [at(tool), at(file), '5'], { encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } }), out = `${r.stdout}${r.stderr}`;
    assert.equal(r.status, 0, out.slice(-2000)); assert.match(out, /all as the unit/);
  });
}
