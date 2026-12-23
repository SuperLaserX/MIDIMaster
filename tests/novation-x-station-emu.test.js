// The X-Station editor against the unit's own operating system run in the H8S emulator (tools/novation/h8/check_xs.mjs
// quick: 3 of the 200 places, 2 of the 40 templates; run it by hand for everything). It stands in for a hardware check.
// Skipped when the decoded OS image and Novation's synth layout (re/novation, not in git) are absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const HAVE = existsSync('re/novation/img/xs.bin') && existsSync('re/novation/fw/x-station-os2/X_Station_OS_3_0_03');
test('X-Station: the editor against its own OS 3.0.03 run in an emulator (skipped without the OS image)', { timeout: 900000 }, async (t) => {
  if (!HAVE) { t.skip('re/novation not present'); return; }
  const { check } = await import('../tools/novation/h8/check_xs.mjs');
  const report = await check({ quick: true });
  assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
  assert.equal(report.length, 23, 'every step ran');
});
