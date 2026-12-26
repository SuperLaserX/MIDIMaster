// The ART SGE Mach II editor against the unit's own software 1.24 and 1.22 in the Z80 emulator (tools/art/emu/mach2.mjs, check_mach2.mjs).
// Skipped without the emulator or the firmware (tools/ and re/ are not in git).
import { test } from 'node:test';
import assert from 'node:assert/strict';

const tool = await import('../tools/art/emu/check_mach2.mjs').catch(() => null), board = tool && await import('../tools/art/emu/mach2.mjs');
for (const v of ['124', '122']) test(`SGE Mach II ${v}: the editor against its own software`, { timeout: 900000, skip: !board || !board.present(v) }, async () => {
  const report = await tool.check(v, { quick: true });
  assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
  assert.ok(report.length >= 16, `every step ran (${report.length})`);
});
