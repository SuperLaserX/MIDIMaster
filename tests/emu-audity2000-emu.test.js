// The Audity 2000 editor's own messages through the unit's own OS 2.01 in an emulator (tools/emu/p2k/): needs the OS image and the texts
// taken from its display under re/ (git-ignored); skipped without them. One check a test, as each starts the unit anew.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const tool = new URL('../tools/emu/p2k/check_editor.mjs', import.meta.url), T = existsSync(tool) ? await import(tool) : null;
for (const only of ['texts', 'live', 'setup', 'names']) {
  test(`Audity 2000: ${only}`, { skip: !T?.ready('a2k201') && 'no firmware here' }, async () => {
    const [x] = await T.check('emu-audity2000', { quick: true, only: [only] }); assert.deepEqual(x.bad, []); assert.ok(x.n > 0);
  });
}
