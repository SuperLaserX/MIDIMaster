// The Alesis SR-16 editor against the unit's own OS v1.04 run in the 8031 emulator (tools/alesis/emu/check_sr16.mjs,
// the quick plan). Skipped without the firmware image (re/alesis/sr16, not in git).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
test('Alesis SR-16 v1.04: the editor against its own OS', { timeout: 300000 }, async (t) => {
  if (!existsSync(here('../tools/alesis/emu/check_sr16.mjs')) || !existsSync(here('../re/alesis/sr16/sr16.bin'))) { t.skip('firmware not present'); return; }
  const { check } = await import('../tools/alesis/emu/check_sr16.mjs');
  const report = await check({ quick: true });
  assert.equal(report.length, 13, 'every step ran');
  assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
});
