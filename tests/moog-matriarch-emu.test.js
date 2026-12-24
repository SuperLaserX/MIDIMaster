// The Matriarch editor against firmware 1.3.0 run in an emulator (tools/moog/mat/check_mat.mjs 1): settings.
// It stands in for a hardware check. Skipped when the unpacked firmware (re/moog/row5, not in git) is absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

test('Matriarch: settings against its own firmware run in an emulator (skipped without the image)', { timeout: 900000 }, async (t) => {
  if (!existsSync('re/moog/row5/mat/fw.img')) { t.skip('re/moog/row5 not present'); return; }
  const { check } = await import('../tools/moog/mat/check_mat.mjs');
  const report = await check({ part: 1 });
  assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
  assert.equal(report.length, 6, 'every step ran');
});
