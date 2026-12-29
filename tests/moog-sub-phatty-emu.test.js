// The Sub Phatty editor against the unit's own firmware 2.0.1 run in an emulator (tools/moog/sp/check_sp.mjs quick, stored
// presets; the live edits and settings are in moog-sub-phatty-emu2.test.js). It stands in for a hardware check. Skipped when
// the unpacked firmware (re/moog/row5, not in git) is absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

test('Sub Phatty: stored presets against its own firmware run in an emulator (skipped without the image)', { timeout: 900000 }, async (t) => {
  if (!existsSync('re/moog/row5/subp/fw.img')) { t.skip('re/moog/row5 not present'); return; }
  const { check } = await import('../tools/moog/sp/check_sp.mjs');
  const report = [...await check({ quick: true, part: 1 }), ...await check({ quick: true, part: 3 })]; // presets; older formats and wrong headers
  assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
  assert.equal(report.length, 9, 'every step ran');
});
