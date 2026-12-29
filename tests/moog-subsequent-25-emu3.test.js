// The Subsequent 25 editor against firmware 1.1.0 run in an emulator (tools/moog/sp/check_sp.mjs quick 3 25.110): older formats, Sub Phatty presets, duo mode, wrong headers.
// It stands in for a hardware check. Skipped when the unpacked firmware (re/other/pop/sub25, not in git) is absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

test('Subsequent 25: older formats, Sub Phatty presets, duo mode, wrong headers against its own firmware run in an emulator (skipped without the image)', { timeout: 900000 }, async (t) => {
  if (!existsSync('re/other/pop/sub25/fw/v110.img')) { t.skip('re/other/pop/sub25 not present'); return; }
  const { check } = await import('../tools/moog/sp/check_sp.mjs');
  const report = await check({ quick: true, part: 3, version: '25.110' });
  assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
  assert.equal(report.length, 5, 'every step ran');
});
