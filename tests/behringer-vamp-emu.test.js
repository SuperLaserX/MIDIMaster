// The V-Amp editors against the units' own software in the 8052 emulator (tools/behringer/vamp).
// Skipped without the emulator or the firmware (tools/ and re/ are not in git).
import { test } from 'node:test';
import assert from 'node:assert/strict';

const tool = await import('../tools/behringer/vamp/check_vamp.mjs').catch(() => null);
for (const key of ['vamp2', 'vamppro', 'bass', 'basspro']) test(`V-Amp family (${key}): the editor against its own software`, { timeout: 900000, skip: !tool || !tool.present(key) }, async () => {
  const report = await tool.check(key, { quick: true });
  assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
  assert.ok(report.length >= 19, `every step ran (${report.length})`);
});
