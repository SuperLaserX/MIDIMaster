// The Rocktron Intellifex LTD editor against the unit's own v1.0 firmware run in the 8031 emulator
// (tools/rocktron/check_intellifex.mjs through tools/alesis/emu/check_editor.mjs): the check that stands in for a hardware
// check (no unit is connected). The unit answers no request, so its dumps are started on the emulated front panel (MIDI
// DUMP/LOAD, preset knob, STORE) and heard by the editor's own listeners; every message the editor makes goes through the
// unit's receiver while it shows PRESET LOAD / LOAD USER DATA, and is read back from the EEPROM, a second dump and the
// unit's display. Quick plan (three presets dumped, two seeds a configuration, one end of the globals). Skipped when the
// firmware file (re/fx/rocktron-intellifex/ltd10.bin, not in git) is absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { present } from '../tools/alesis/emu/emu.mjs';

test('Intellifex LTD v1.0: the editor against its own firmware run in an emulator (skipped without the image)', { timeout: 600000 }, async (t) => {
  if (!present('intellifex')) { t.skip('firmware not present'); return; }
  const { check } = await import('../tools/alesis/emu/check_editor.mjs');
  const report = await check('intellifex', { quick: true });
  assert.ok(report.length >= 18, `every step ran (${report.length})`);
  assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
});
