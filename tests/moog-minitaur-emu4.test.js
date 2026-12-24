// The Minitaur editor against firmware 2.2.1 run in an emulator (tools/moog/mini/check_mini.mjs quick 2 2.2): live edits and controllers.
// It stands in for a hardware check. Skipped when the unpacked firmware (re/moog/row5, not in git) is absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

test('Minitaur 2.2.1: live edits and controllers against its own firmware run in an emulator (skipped without the image)', { timeout: 900000 }, async (t) => {
  if (!existsSync('re/moog/row5/mini221/fw.img')) { t.skip('re/moog/row5 not present'); return; }
  const { check } = await import('../tools/moog/mini/check_mini.mjs');
  const report = await check({ quick: true, part: 2, version: '2.2' });
  assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
  assert.equal(report.length, 8, 'every step ran');
});
