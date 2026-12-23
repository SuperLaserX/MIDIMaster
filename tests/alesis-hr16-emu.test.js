// The Alesis HR-16 and HR-16:B editors against the units' own OS (HR-16 v1.09 and v1.07, HR-16:B v2.00) run in the
// 8031 emulator (tools/alesis/emu/check_hr16.mjs, the quick plan). Skipped without the firmware images (re/alesis/hr16,
// not in git).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
for (const [key, name, steps] of [['hr16', 'HR-16 v1.09 and v1.07', 7], ['hr16b', 'HR-16:B v2.00', 8]]) {
  test(`Alesis ${name}: the editor against its own OS`, { timeout: 300000 }, async (t) => {
    if (![`../tools/alesis/emu/check_hr16.mjs`, '../re/alesis/hr16/hr16.bin', '../re/alesis/hr16/hr16b.bin', '../re/alesis/hr16/hr16v107.bin'].every((p) => existsSync(here(p)))) { t.skip('firmware not present'); return; }
    const { check } = await import('../tools/alesis/emu/check_hr16.mjs');
    const report = await check({ quick: true, models: [key] });
    assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
    assert.equal(report.length, steps, 'every step ran');
  });
}
