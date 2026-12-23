// The Little Phatty editor against the units' own OS 3.12, Stage and Tribute, run in an emulator (tools/moog/lp/check_lp.mjs
// quick: three values of each control, the bulk dump; run it by hand for everything). It stands in for a hardware check.
// Skipped when the decoded OS images (re/moog/lp, not in git) are absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const HAVE = existsSync('re/moog/lp/stage.bin') && existsSync('re/moog/lp/tribute.bin');
test('Little Phatty: the editor against its own OS 3.12 run in an emulator (skipped without the OS image)', { timeout: 900000 }, async (t) => {
  if (!HAVE) { t.skip('re/moog/lp not present'); return; }
  const { check } = await import('../tools/moog/lp/check_lp.mjs');
  const report = await check({ quick: true });
  assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
  assert.equal(report.length, 23, 'every step ran');
});
