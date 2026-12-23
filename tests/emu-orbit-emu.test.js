// The Orbit, Planet Phatt and Carnaval editors' own messages through the units' own OS in an emulator (tools/emu/proteus/): needs the firmware
// images and value tables under re/ (git-ignored); skipped without them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const tool = new URL('../tools/emu/proteus/check_editor.mjs', import.meta.url);
const T = existsSync(tool) ? await import(tool) : null;

for (const [m, name] of [['orbit', 'Orbit 9090 2.00'], ['orbit1', 'Orbit 9090 1.00'], ['phatt', 'Planet Phatt 1.01'], ['carnaval', 'Carnaval 1.00']]) {
  test(`${name}: texts, live edits, stores, dumps, master settings and tables`, { skip: !T?.ready() && 'no firmware here' }, async () => {
    const all = await T.check(m, { quick: true });
    assert.deepEqual(all.flatMap((x) => x.bad), []);
    assert.ok(all.every((x) => x.n > 0 || m === 'orbit1'));
  });
}
