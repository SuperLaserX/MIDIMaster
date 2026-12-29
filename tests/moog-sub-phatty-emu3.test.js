// The Sub Phatty editor against firmware 2.2.0 run in an emulator (tools/moog/sp/check_sp.mjs quick 1 2.2): stored presets.
// It stands in for a hardware check. Skipped when the unpacked firmware (re/moog/row5, not in git) is absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

test('Sub Phatty 2.2.0: stored presets against its own firmware run in an emulator (skipped without the image)', { timeout: 900000 }, async (t) => {
  if (!existsSync('re/moog/row5/subp220/fw.img')) { t.skip('re/moog/row5 not present'); return; }
  const { check } = await import('../tools/moog/sp/check_sp.mjs');
  const report = [...await check({ quick: true, part: 1, version: '2.2' }), ...await check({ quick: true, part: 3, version: '2.2' })]; // presets; older formats and wrong headers
  assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
  assert.equal(report.length, 9, 'every step ran');
});
