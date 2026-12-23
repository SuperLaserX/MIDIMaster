// The KS4 / KS5 / KS Rack editors against the units' own operating system run in the H8S emulator
// (tools/novation/h8/check_ks.mjs quick: 5 of the places of each bank; run it by hand for everything). It stands in for a
// hardware check. Skipped when the decoded OS image and the factory sounds (re/novation, not in git) are absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const HAVE = existsSync('re/novation/img/ks.bin') && existsSync('re/novation/ks-factory.bin');
test('KS: the editors against their own OS 2.1 run in an emulator (skipped without the OS image)', { timeout: 900000 }, async (t) => {
  if (!HAVE) { t.skip('re/novation not present'); return; }
  const { check } = await import('../tools/novation/h8/check_ks.mjs');
  const report = await check({ quick: true });
  assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
  assert.equal(report.length, 23, 'every step ran');
});
