// The XioSynth editor against the unit's own operating system run in the H8S emulator (tools/novation/h8/check_xio.mjs quick:
// 3 of the 200 places; run it by hand for everything). It stands in for a hardware check. Skipped when the decoded OS image
// and Novation's factory files (re/novation, not in git) are absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const HAVE = existsSync('re/novation/img/xio.bin') && existsSync('re/novation/fw/xio-sysex-files2/XIO Sysex Files');
test('XioSynth: the editor against its own OS 2.1.06 run in an emulator (skipped without the OS image)', { timeout: 900000 }, async (t) => {
  if (!HAVE) { t.skip('re/novation not present'); return; }
  const { check } = await import('../tools/novation/h8/check_xio.mjs');
  const report = await check({ quick: true });
  assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
  assert.equal(report.length, 24, 'every step ran');
});
