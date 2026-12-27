// The Zoom 9050 editor against the unit's own software 026 in the V25 emulator (tools/zoom/9010).
// Skipped without the emulator or the firmware (tools/ and re/ are not in git).
import { test } from 'node:test';
import assert from 'node:assert/strict';

const tool = await import('../tools/zoom/9010/check_9050.mjs').catch(() => null);
test('Zoom 9050: the editor against its own software', { timeout: 900000, skip: !tool || !tool.present() }, async () => {
  const report = await tool.check({ quick: true });
  assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
  assert.ok(report.length >= 17, `every step ran (${report.length})`);
});
