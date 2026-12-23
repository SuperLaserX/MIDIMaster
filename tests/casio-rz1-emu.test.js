// The Casio RZ-1 editor against the unit's own OS in the uPD7811 emulator (tools/casio/check_rz1.mjs, the quick plan).
// Skipped without the OS image (re/casio/rz1, not in git).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (p) => existsSync(fileURLToPath(new URL(p, import.meta.url)));
test('Casio RZ-1: the editor against its own OS', { timeout: 300000 }, async (t) => {
  if (!here('../tools/casio/check_rz1.mjs') || !here('../re/casio/rz1/os.bin')) { t.skip('firmware not present'); return; }
  const { check, stepCount } = await import('../tools/casio/check_rz1.mjs');
  const report = await check({ quick: true });
  assert.deepEqual(report.filter((l) => !l.startsWith('ok ')), []);
  assert.equal(report.length, stepCount, 'every step reported');
});
