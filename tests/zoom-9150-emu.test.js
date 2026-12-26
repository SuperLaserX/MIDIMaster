// The Zoom 9150 editor against the unit's own software 0002 and 0000 in the Z180 emulator (tools/zoom/9150).
// Skipped without the emulator or the firmware (tools/ and re/ are not in git).
import { test } from 'node:test';
import assert from 'node:assert/strict';

const tool = await import('../tools/zoom/9150/check_9150.mjs').catch(() => null);
for (const v of ['v2', 'v0']) test(`Zoom 9150 ${v}: the editor against its own software`, { timeout: 900000, skip: !tool || !tool.present(v) }, async () => {
  const report = await tool.check(v, { quick: true });
  assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
  assert.ok(report.length >= 23, `every step ran (${report.length})`);
});
