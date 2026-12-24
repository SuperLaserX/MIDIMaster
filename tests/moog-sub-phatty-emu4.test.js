// The Sub Phatty editor against firmware 2.2.0 run in an emulator (tools/moog/sp/check_sp.mjs quick 2 2.2): live edits and settings.
// It stands in for a hardware check. Skipped when the unpacked firmware (re/moog/row5, not in git) is absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

test('Sub Phatty 2.2.0: live edits and settings against its own firmware run in an emulator (skipped without the image)', { timeout: 900000 }, async (t) => {
  if (!existsSync('re/moog/row5/subp220/fw.img')) { t.skip('re/moog/row5 not present'); return; }
  const { check } = await import('../tools/moog/sp/check_sp.mjs');
  const report = await check({ quick: true, part: 2, version: '2.2' });
  assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
  assert.equal(report.length, 10, 'every step ran');
});
