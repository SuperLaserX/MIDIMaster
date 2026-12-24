// E-mu SP-12 / SP-1200: the sounds of a MidiDisk sound disk as WAV files, both ways, against the units' own programs
// in the emulator (tools/emu/mididisk/check_wav.mjs). The SP-12's program (OS 2.6) samples made-up signals, truncates
// and loops them, and saves them; that disk goes to WAV files and back to the same bytes, which the unit verifies; a
// disk made from other WAV files is loaded by the SP-12's program and by the SP-1200's ROM. Skipped where the
// programs (re/emu/mididisk) or the tools are not at hand. No hardware is used.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const TOOL = new URL('../tools/emu/mididisk/check_wav.mjs', import.meta.url);
const check = existsSync(fileURLToPath(TOOL)) ? await import(TOOL.href) : null;
const skip = !check ? 'the emulator tools are not here' : !check.haveSp12() ? 'the SP-12\'s program is not in re/emu/mididisk' : false;
// the checks each part makes: none may go missing
const CHECKS = { unit: 13, roundtrip: 19, poked: 7, fresh: 19, likeunit: 8, standard: 5, sp1200: 9 };

for (const name of ['unit', 'roundtrip', 'poked', 'fresh', 'likeunit', 'standard']) {
  test(`SP-12 OS 2.6, sounds as WAV files: ${name}`, { skip }, async () => {
    const t = await check.runPart(name);
    assert.deepEqual(t.bad, [], `${name}: ${t.bad.join(' | ')}`);
    assert.ok(t.good.length >= CHECKS[name], `${name}: ${t.good.length} checks of ${CHECKS[name]}`);
  });
}
test('SP-1200 ROM: it loads a disk made from WAV files, and the SP-12\'s disk made again from its WAV files', { skip: skip || (!check.haveSp1200() && 'the SP-1200\'s ROM is not in re/emu/mididisk') }, async () => {
  const t = await check.runPart('sp1200');
  assert.deepEqual(t.bad, [], t.bad.join(' | '));
  assert.ok(t.good.length >= CHECKS.sp1200, `${t.good.length} checks of ${CHECKS.sp1200}`);
});
test('the parts of the check are all run by a test', { skip: !check && 'the emulator tools are not here' }, () => {
  assert.deepEqual([...check.PARTS].sort(), Object.keys(CHECKS).sort());
});
