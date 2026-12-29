// The GNX3 editor against the unit's own OS run in an 8051 emulator (tools/digitech/gnx3): the check that stands in for a
// hardware check (no unit is connected). Quick plan; skipped without the tools and the images (not in git).
import { test } from 'node:test';
import assert from 'node:assert/strict';

const tool = await import('../tools/digitech/gnx3/check.mjs').catch(() => null);
test('GNX3 OS 1.5: the editor against its own OS run in an emulator', { timeout: 1500000, skip: !tool?.present() && 'emulator or images not present' }, async () => {
  const report = await tool.check({ quick: true });
  assert.ok(report.length >= 16, `every step ran (${report.length})`);
  assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
});
