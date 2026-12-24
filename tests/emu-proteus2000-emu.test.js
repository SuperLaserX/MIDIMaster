// The Proteus 2000 family editors' own messages through the units' own OS in an emulator (tools/emu/p2k/): needs the OS images and the
// texts taken from its display under re/ (git-ignored); skipped without them. One check a test, as each starts the unit anew.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const tool = new URL('../tools/emu/p2k/check_editor.mjs', import.meta.url), T = existsSync(tool) ? await import(tool) : null;
const run = (id, os, name, only) => test(`${name}: ${only}`, { skip: !T?.ready(os) && 'no firmware here' }, async () => {
  const [x] = await T.check(id, { quick: true, only: [only] }); assert.deepEqual(x.bad, []); assert.ok(x.n > 0);
});
for (const only of ['texts', 'ranges', 'live', 'stores', 'setup', 'tables', 'dump', 'names']) run('emu-proteus2000', 'p2k226', 'Proteus 2000', only);
for (const only of ['live', 'setup', 'names']) run('emu-proteus1000', 'p1k226', 'Proteus 1000 (the 64-voice OS)', only);
run('emu-orbit3', 'p2k226', 'Orbit-3 (with arpeggiator)', 'tables');
