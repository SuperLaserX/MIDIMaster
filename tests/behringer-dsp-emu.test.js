// The editors of the DSP1124P, DSP1224P, DSP1424P and DSP2024P against the units' own software in the 8052 emulator
// (tools/behringer/dsp). Skipped without the emulator or the firmware (tools/ and re/ are not in git).
import { test } from 'node:test';
import assert from 'node:assert/strict';

const tool = await import('../tools/behringer/dsp/check_dsp.mjs').catch(() => null);
for (const key of ['1124', '1224', '1424', '2024']) test(`DSP${key}P: the editor against its own software`, { timeout: 900000, skip: !tool || !tool.present(key) }, async () => {
  const report = await tool.check(key, { quick: true });
  assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
  assert.ok(report.length >= 14, `every step ran (${report.length})`);
});
