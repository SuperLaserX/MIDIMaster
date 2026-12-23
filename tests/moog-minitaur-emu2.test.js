// The Minitaur editor against the unit's own firmware 2.1.1 run in an emulator (tools/moog/mini/check_mini.mjs quick, live
// edits, controllers and CV inputs; the rest is in moog-minitaur-emu.test.js). It stands in for a hardware
// check. Skipped when the unpacked firmware (re/moog/row5, not in git) is absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

test('Minitaur: live edits and controllers against its own firmware run in an emulator (skipped without the image)', { timeout: 900000 }, async (t) => {
  if (!existsSync('re/moog/row5/mini/fw.img')) { t.skip('re/moog/row5 not present'); return; }
  const { check } = await import('../tools/moog/mini/check_mini.mjs');
  const report = await check({ quick: true, part: 2 });
  assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
  assert.equal(report.length, 8, 'every step ran');
});
