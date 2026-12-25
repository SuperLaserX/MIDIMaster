// The RP-20 editor against the unit's own OS run in a Z180 emulator (tools/digitech/rp20): the check that stands in for a
// hardware check (no unit is connected). Quick plan; skipped without the tools and the image (not in git).
import { test } from 'node:test';
import assert from 'node:assert/strict';

const tool = await import('../tools/digitech/rp20/check_editor.mjs').catch(() => null);
test('RP-20 OS 1.50: the editor against its own OS run in an emulator', { timeout: 1500000, skip: !tool?.present() && 'emulator or image not present' }, async () => {
  const report = await tool.check({ quick: true });
  assert.ok(report.length >= 14, `every step ran (${report.length})`);
  assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
});
