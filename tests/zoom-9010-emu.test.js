// The Zoom 9010 editor against the unit's own software A00 in the V25 emulator (tools/zoom/9010).
// Skipped without the emulator or the firmware (tools/ and re/ are not in git).
import { test } from 'node:test';
import assert from 'node:assert/strict';

const tool = await import('../tools/zoom/9010/check_9010.mjs').catch(() => null);
test('Zoom 9010: the editor against its own software', { timeout: 900000, skip: !tool || !tool.present() }, async () => {
  const report = await tool.check({ quick: true });
  assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
  assert.ok(report.length >= 29, `every step ran (${report.length})`);
});
