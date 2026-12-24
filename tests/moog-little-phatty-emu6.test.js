// The knobs of the Little Phatty and the Slim Phatty, turned in OS 3.21 run in an emulator (tools/moog/lp/check_lp.mjs, knobs).
// It stands in for a hardware check. Skipped when the unpacked firmware (re/moog/lp, not in git) is absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

test('Little and Slim Phatty: their knobs turned in OS 3.21 are followed (skipped without the image)', { timeout: 900000 }, async (t) => {
  if (!existsSync('re/moog/lp/stage321.bin') || !existsSync('re/moog/lp/slim321.bin')) { t.skip('re/moog/lp not present'); return; }
  const { knobs } = await import('../tools/moog/lp/check_lp.mjs');
  for (const unit of ['stage321', 'slim321']) {
    const report = await knobs({ quick: true, unit });
    assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), [], unit);
    assert.equal(report.length, 2, 'every step ran');
  }
});
