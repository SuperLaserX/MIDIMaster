// The A-Station and K-Station editors against their own operating systems run in the H8/300H emulator
// (tools/novation/h8/check_stations.mjs, 40 of the 400 programs; run it by hand for all): the check that stands in for a hardware check. Skipped when the decoded OS
// images (re/novation/img, not in git) are absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

for (const [name, image, steps] of [['kstation', 're/novation/img/kstn.bin', 19], ['astation', 're/novation/img/astn.bin', 17]]) {
  test(`${name}: the editor against its own OS 2.1 run in an emulator (skipped without the OS image)`, { timeout: 900000 }, async (t) => {
    if (!existsSync(image)) { t.skip(`${image} not present`); return; }
    const { check } = await import('../tools/novation/h8/check_stations.mjs');
    const report = check(name, { quick: true });
    assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
    assert.equal(report.length, steps, 'every step ran');
  });
}
