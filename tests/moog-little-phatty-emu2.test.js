// The Little Phatty's own knobs, turned in its OS 3.12 run in an emulator (tools/moog/lp/check_lp.mjs, knobs): the editor follows
// what the unit sends. Skipped when the decoded OS image (re/moog/lp, not in git) is absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

test('Little Phatty: its knobs turned in an emulator are followed (skipped without the OS image)', { timeout: 900000 }, async (t) => {
  if (!existsSync('re/moog/lp/stage.bin')) { t.skip('re/moog/lp not present'); return; }
  const { knobs } = await import('../tools/moog/lp/check_lp.mjs');
  const report = await knobs({ quick: true });
  assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
  assert.equal(report.length, 2, 'every step ran');
});
