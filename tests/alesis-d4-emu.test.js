// The Alesis D4 (OS v1.04) and DM5 (v1.02) editors against the units' own OS run in the 8031 emulator
// (tools/alesis/emu/check_d4.mjs, the quick plan). Skipped without the firmware images (re/alesis/d4, not in git).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
for (const [key, name] of [['d4', 'D4 v1.04'], ['dm5', 'DM5 v1.02']]) {
  test(`Alesis ${name}: the editor against its own OS`, { timeout: 300000 }, async (t) => {
    if (!existsSync(here('../tools/alesis/emu/d4_units.mjs')) || !existsSync(here(`../re/alesis/d4/${key}.bin`))) { t.skip('firmware not present'); return; }
    const { check } = await import('../tools/alesis/emu/check_d4.mjs');
    const report = await check(key, { quick: true });
    assert.equal(report.length, 17, 'every step ran');
    assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
  });
}
