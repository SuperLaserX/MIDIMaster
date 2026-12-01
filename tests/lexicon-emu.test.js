// The Lexicon LXP-15, LXP-1 and LXP-5 editors against their own firmware (v2.00, v1.06, v1.12) run in a Z80 emulator (tools/lexicon/emu/check_editor.mjs;
// the LXP-5 plan is check_lxp5.mjs): the check that stands in for a hardware check (no unit is connected). Every request, dump, store and live edit the editor
// sends goes through the unit's own interrupt-driven receiver and main loop, every answer is the one its own transmitter makes. The LXP-1 and LXP-5 texts come
// from the Lexicon MRC v4.00 firmware run beside them. Quick plans (fewer values). The images (re/fx/lexicon-lxp15/fw/, lexicon-lxp1/fw/, lexicon-lxp5/fw/,
// re/fx/lexicon-mrc/, not in git) are skipped when absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { present } from '../tools/lexicon/emu/board.mjs';

const UNITS = [
  ['lxp15', 'LXP-15 v2.00', 17],
  ['lxp1', 'LXP-1 v1.06', 14],
  ['lxp5', 'LXP-5 v1.12', 12],
];

for (const [key, name, steps] of UNITS) {
  test(`${name}: the editor against its own firmware run in an emulator (skipped without the image)`, { timeout: 900000 }, async (t) => {
    if (!present(key)) { t.skip('firmware not present'); return; }
    const { check } = await import('../tools/lexicon/emu/check_editor.mjs');
    const report = await check(key, { quick: true });
    assert.ok(report.length >= steps, `every step ran (${report.length})`);
    assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
  });
}
