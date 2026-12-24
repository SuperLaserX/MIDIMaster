// E-mu SP-12: the MidiDisk stand-in against the unit's own program (SP-12 Turbo OS 2.6) in the emulator, with the
// bytes passed as a browser passes them: tools/emu/mididisk/check_mididisk.mjs. Skipped where the program
// (re/emu/mididisk) or the tools are not at hand. The SP-1200's ROM: tests/emu-sp1200-emu.test.js.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const TOOL = new URL('../tools/emu/mididisk/check_mididisk.mjs', import.meta.url);
const check = existsSync(fileURLToPath(TOOL)) ? await import(TOOL.href) : null;
const skip = !check ? 'the emulator tools are not here' : !check.haveSp12() ? 'the SP-12\'s program is not in re/emu/mididisk' : false;

for (const name of ['panel', 'format', 'sequences', 'far', 'sounds', 'onesound', 'aborted', 'standin']) {
  test(`SP-12 OS 2.6 with the app as its MidiDisk: ${name}`, { skip }, () => {
    const t = check.runPart(name);
    assert.deepEqual(t.bad, [], `${name}: ${t.bad.join(' | ')}`);
    assert.ok(t.good.length >= 5, `${name}: ${t.good.length} checks`);
  });
}
test('the parts of the check are all run by a test', { skip: !check && 'the emulator tools are not here' }, () => {
  assert.deepEqual([...check.PARTS].sort(), ['panel', 'format', 'sequences', 'far', 'sounds', 'onesound', 'aborted', 'standin', 'sp1200'].sort());
});
