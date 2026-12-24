// Moog's file of Minitaur factory presets, taken apart by the editor and stored in firmware 2.2.1 run in an emulator
// (tools/moog/mini/check_mini.mjs quick 3 2.2). The file is Moog's and stays out of git.
// It stands in for a hardware check. Skipped when the unpacked firmware (re/moog/row5, not in git) is absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

test('Minitaur: the file of factory presets on its firmware 2.2.1 (skipped without the image)', { timeout: 900000 }, async (t) => {
  if (!existsSync('re/moog/row5/mini221/fw.img') || !existsSync('re/moog/row5/mini221/all_presets_100_v2.syx')) { t.skip('re/moog/row5 not present'); return; }
  const { check } = await import('../tools/moog/mini/check_mini.mjs');
  const report = await check({ quick: true, part: 3, version: '2.2' });
  assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
  assert.equal(report.length, 4, 'every step ran');
});
