// The Command Station editors' own messages through the units' own OS 2.00 in an emulator (tools/emu/p2k/): needs the OS image and the
// texts taken from its display under re/ (git-ignored); skipped without them. One check a test, as each starts the unit anew.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const tool = new URL('../tools/emu/p2k/check_editor.mjs', import.meta.url), T = existsSync(tool) ? await import(tool) : null;
const run = (id, name, only) => test(`${name}: ${only}`, { skip: !T?.ready('cs200') && 'no firmware here' }, async () => {
  const [x] = await T.check(id, { quick: true, only: [only] }); assert.deepEqual(x.bad, []); assert.ok(x.n > 0);
});
for (const only of ['live', 'stores', 'setup']) run('emu-xl7', 'XL-7', only);
run('emu-xl7', 'XL-7', 'names');
run('emu-mp7', 'MP-7', 'ranges');
run('emu-px7', 'PX-7', 'seq');
run('emu-proteus2500', 'Proteus 2500', 'ranges');
