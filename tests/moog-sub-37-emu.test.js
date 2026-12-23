// The Sub 37 / Subsequent 37 editor against the unit's own firmware 1.2.0 run in an emulator (tools/moog/sub37/check_sub37.mjs
// quick, part 1 of 5). It stands in for a hardware check. Skipped when the unpacked firmware (re/moog/row5, not in git) is absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

test('Sub 37: part 1 of the editor against its own firmware run in an emulator (skipped without the image)', { timeout: 900000 }, async (t) => {
  if (!existsSync('re/moog/row5/s12/fw.img') || !existsSync('re/moog/row5/s12ee.bin')) { t.skip('re/moog/row5 not present'); return; }
  const { check } = await import('../tools/moog/sub37/check_sub37.mjs');
  const report = await check({ quick: true, part: 1 });
  assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
  assert.equal(report.length, 6, 'every step ran');
});
