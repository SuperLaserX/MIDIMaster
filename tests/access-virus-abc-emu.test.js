// The Virus A / B / C editors against each model's own host OS run in the 8051 emulator (tools/virus/abc/check_editor.mjs):
// the check that stands in for a hardware check (no unit of these models is connected). The SysEx receiver is the host
// OS's (B 4.9: serial interrupt 60FC, parser 1AE1, commands 1F62), so every request, dump and parameter change the
// editor sends goes through the code the unit runs. Quick plan (every 7th parameter as a live edit, the ROM banks left
// out of the complete dump). Each model is skipped when its firmware (re/, not in git) is absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { present } from '../tools/virus/abc/emu.mjs';

const MODELS = [
  ['a28', 'Virus A OS 2.8', 40],
  ['b49', 'Virus B OS 4.9 (b, kb, Indigo)', 45],
  ['classic', 'Virus Classic OS 4.9', 45],
  ['c66', 'Virus C OS 6.6 (C, KC, Indigo 2)', 45],
  ['rxl', 'Virus Rack XL OS 6.5', 45],
  ['rackc', 'Virus Rack Classic OS 2.1 (Rack)', 45],
];

for (const [key, name, steps] of MODELS) {
  test(`${name}: the editor against its own OS run in an emulator (skipped without the firmware)`, { timeout: 1800000 }, async (t) => {
    if (!present(key)) { t.skip('firmware not present'); return; }
    const { check } = await import('../tools/virus/abc/check_editor.mjs');
    const report = await check(key, { quick: true });
    assert.ok(report.length >= steps, `every step ran (${report.length})`);
    assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
  });
}
