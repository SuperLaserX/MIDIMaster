// The Proteus/1 and /2 editors' own messages through the units' own OS in an emulator (tools/emu/proteus/): needs the firmware
// images and value tables under re/ (git-ignored); skipped without them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const tool = new URL('../tools/emu/proteus/check_editor.mjs', import.meta.url);
const T = existsSync(tool) ? await import(tool) : null;

for (const [m, name] of [['p1', 'Proteus/1 2.05'], ['p1xr', 'Proteus/1 XR 2.05'], ['p2', 'Proteus/2 2.20'], ['p2xr', 'Proteus/2 XR 2.20'],
  ['p1xr230', 'Proteus/1+I XR 2.30'], ['p1xr203', 'Proteus/1 XR 2.03'], ['p1xr200', 'Proteus/1 XR 2.00']]) {
  test(`${name}: texts, live edits, stores, dumps, master settings and tables`, { skip: !T?.ready() && 'no firmware here' }, async () => {
    const all = await T.check(m, { quick: true });
    assert.deepEqual(all.flatMap((x) => x.bad), []);
    assert.ok(all.every((x) => x.n > 0));
  });
}
