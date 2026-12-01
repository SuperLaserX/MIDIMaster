// The Virus TI Snow editor against the Snow's own host OS (vti_snow.bin, Software Suite 5.1.7) run in the uPSD3212
// emulator (tools/virus/snow): the check that stands in for a hardware check (no Snow is connected). The SysEx receiver
// is the host OS's (the MIDI byte handler, the request kinds at 3B8D, the stores 366D / 3696), so every request, dump and
// parameter change the editor sends goes through the code the unit runs. Quick plan: every 7th parameter as a live edit,
// RAM 1, RAM 2 and ROM 1 as the bank checks, the routing of the USB MIDI mode; the full plan (every request, all 16 banks,
// the complete dump sent back) is `node tools/virus/snow/check_editor.mjs` (about 20 minutes). Skipped when the Snow image
// sections (re/virusti/fw/snow, not in git) are absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { present } from '../tools/virus/snow/emu.mjs';

test('Virus TI Snow: the editor against its own OS run in an emulator (skipped without the firmware)', { timeout: 1800000 }, async (t) => {
  if (!present()) { t.skip('firmware not present'); return; }
  const { check } = await import('../tools/virus/snow/check_editor.mjs');
  const report = await check({ quick: true, only: ['single', 'banks', 'multi', 'global', 'templates', 'routing'] });
  assert.ok(report.length >= 25, `every step ran (${report.length})`);
  assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
});
