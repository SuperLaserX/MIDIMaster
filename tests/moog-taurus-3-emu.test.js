// The Taurus 3 editor against the unit's own system 2.0.2 run in an emulator (tools/moog/tau/check_tau.mjs quick; run it by
// hand for everything). It stands in for a hardware check. Skipped when the unpacked system (re/moog/row5/tau, not in git)
// is absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const HAVE = ['fw.img', 'fac0.syx'].every((f) => existsSync(`re/moog/row5/tau/${f}`));
test('Taurus 3: the editor against its own OS 2.0.2 run in an emulator (skipped without the OS image)', { timeout: 1800000 }, async (t) => {
  if (!HAVE) { t.skip('re/moog/row5/tau not present'); return; }
  const { check } = await import('../tools/moog/tau/check_tau.mjs');
  const report = await check({ quick: true });
  assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
  assert.equal(report.length, 18, 'every step ran');
});
