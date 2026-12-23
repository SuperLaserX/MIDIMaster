// The Akai XR10 editor against the unit's own OS (v1.1, v2.1, v2.2) in the uPD7810 emulator (tools/akai/check_xr10.mjs,
// the quick plan). Skipped without the firmware images (re/akai/xr10, not in git).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (p) => existsSync(fileURLToPath(new URL(p, import.meta.url)));
for (const v of ['11', '21', '22']) {
  test(`Akai XR10 v${v[0]}.${v[1]}: the editor against its own OS`, { timeout: 300000 }, async (t) => {
    if (!here('../tools/akai/check_xr10.mjs') || !here(`../re/akai/xr10/v${v}.bin`)) { t.skip('firmware not present'); return; }
    const { check, stepCount } = await import('../tools/akai/check_xr10.mjs');
    const report = await check({ quick: true, versions: [v] });
    assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
    assert.equal(report.length, stepCount, 'every step reported');
    const untested = report.filter((l) => l.startsWith('not tested'));
    assert.equal(untested.length, v === '11' ? 2 : 0); // v1.1 sends no notes: song order and timing
    for (const l of untested) t.diagnostic(l);
  });
}
