// The Viscount EFX-10 editor against the unit's own v1.02 firmware run in the 8031 emulator
// (tools/viscount/check_efx10.mjs through tools/alesis/emu/check_editor.mjs): the check that stands in for a hardware
// check (no unit is connected). MIDI BULK DUMP is started on the emulated front panel (MIDI key, data wheel, value key,
// WRITE) and heard by the editor's own listeners; every message the editor makes goes through the unit's receiver with
// MIDI EDIT EXC. ON (set on the panel) and is read back from its RAM and a second dump. Quick plan (the lowest, middle
// and highest value of every page as live edits, one seed a configuration, one end of the settings). Skipped when the
// firmware file (re/fx/viscount-efx10/fw/viscount_efx10_v1_02.bin, not in git) is absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { present } from '../tools/alesis/emu/emu.mjs';

test('EFX-10 v1.02: the editor against its own firmware run in an emulator (skipped without the image)', { timeout: 600000 }, async (t) => {
  if (!present('efx10')) { t.skip('firmware not present'); return; }
  const { check } = await import('../tools/alesis/emu/check_editor.mjs');
  const report = await check('efx10', { quick: true });
  assert.ok(report.length >= 16, `every step ran (${report.length})`);
  assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
});
