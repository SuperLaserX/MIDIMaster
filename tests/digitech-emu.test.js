// The DigiTech DSP-256 / DSP-256XL / DSP-128 Plus / MEQ editors against each unit's own firmware run in an HD6303
// emulator (tools/digitech/emu/check_editor.mjs): the check that stands in for a hardware check (no unit is connected).
// Every request, dump, store and live edit the editor sends goes through the unit's own receive interrupt and parser,
// every answer is the one its own transmitter makes. Quick plan (fewer configurations and values). Each image
// (re/fx/digitech-*/fw/, not in git) is skipped when absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { present } from '../tools/digitech/emu/board.mjs';

const UNITS = [
  ['dsp256', 'DSP-256 v1.05', 14],
  ['dsp256v104', 'DSP-256 v1.04', 14],
  ['dsp256xl', 'DSP-256XL (1.08 archive, version 1.04)', 14],
  ['dsp128p', 'DSP-128 Plus v2.00', 10],
  ['meq28', 'MEQ 28 v1.06', 10],
  ['meq14', 'MEQ 14 v1.06', 10],
  ['meq7', 'MEQ 7 v1.06', 10],
];

for (const [key, name, steps] of UNITS) {
  test(`${name}: the editor against its own firmware run in an emulator (skipped without the image)`, { timeout: 900000 }, async (t) => {
    if (!present(key)) { t.skip('firmware not present'); return; }
    const { check } = await import('../tools/digitech/emu/check_editor.mjs');
    const report = await check(key, { quick: true });
    assert.ok(report.length >= steps, `every step ran (${report.length})`);
    assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
  });
}
