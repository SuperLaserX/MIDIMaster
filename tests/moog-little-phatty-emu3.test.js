// The Little / Slim Phatty editor against the OS image stage321, run in an emulator (tools/moog/lp/check_lp.mjs quick noknobs stage321).
// It stands in for a hardware check. Skipped when the unpacked firmware (re/moog/lp, not in git) is absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

test('Little Phatty: the editor against OS 3.21 (Stage) run in an emulator (skipped without the image)', { timeout: 900000 }, async (t) => {
  if (!existsSync('re/moog/lp/stage321.bin')) { t.skip('re/moog/lp not present'); return; }
  const { check } = await import('../tools/moog/lp/check_lp.mjs');
  const report = await check({ quick: true, units: ['stage321'] });
  assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
  assert.equal(report.length, 14, 'every step ran');
});
