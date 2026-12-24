// E-mu SP-1200: the MidiDisk stand-in against the program in the unit's ROM (IP362B) in the emulator: its own menu
// ("1 = Cassette 2 = MidiDisk"), and its loads of an SP-12's sequence and sound disks with the bytes passed as a
// browser passes them (tools/emu/mididisk/check_mididisk.mjs, part sp1200). The disks are made by the SP-12's own
// program first, so both programs must be in re/emu/mididisk: skipped where they are not.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const TOOL = new URL('../tools/emu/mididisk/check_mididisk.mjs', import.meta.url);
const check = existsSync(fileURLToPath(TOOL)) ? await import(TOOL.href) : null;
const skip = !check ? 'the emulator tools are not here' : !check.haveSp12() || !check.haveSp1200() ? 'the units\' programs are not in re/emu/mididisk' : false;

test('SP-1200 ROM with the app as its MidiDisk: menu, no drive, sequences, sounds (all samples compared)', { skip }, () => {
  const t = check.runPart('sp1200');
  assert.deepEqual(t.bad, [], t.bad.join(' | '));
  assert.ok(t.good.length >= 12, `${t.good.length} checks`);
});
