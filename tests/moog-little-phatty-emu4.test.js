// The Little / Slim Phatty editor against the OS image slim321, run in an emulator (tools/moog/lp/check_lp.mjs quick noknobs slim321).
// It stands in for a hardware check. Skipped when the unpacked firmware (re/moog/lp, not in git) is absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

test('Little Phatty: the editor against the Slim Phatty OS 3.21 run in an emulator (skipped without the image)', { timeout: 900000 }, async (t) => {
  if (!existsSync('re/moog/lp/slim321.bin')) { t.skip('re/moog/lp not present'); return; }
  const { check } = await import('../tools/moog/lp/check_lp.mjs');
  const report = await check({ quick: true, units: ['slim321'] });
  assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
  assert.equal(report.length, 14, 'every step ran');
});
