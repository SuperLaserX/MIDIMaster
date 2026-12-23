// The Vintage Keys editor's own messages through the units' own OS in an emulator (tools/emu/proteus/): needs the firmware
// images and value tables under re/ (git-ignored); skipped without them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const tool = new URL('../tools/emu/proteus/check_editor.mjs', import.meta.url);
const T = existsSync(tool) ? await import(tool) : null;

for (const [m, name] of [['vk', 'Vintage Keys 1.03'], ['vkp', 'Vintage Keys Plus 2.00']]) {
  test(`${name}: texts, live edits, stores, dumps, master settings and tables`, { skip: !T?.ready() && 'no firmware here' }, async () => {
    const all = await T.check(m, { quick: true });
    assert.deepEqual(all.flatMap((x) => x.bad), []);
    assert.ok(all.every((x) => x.n > 0));
  });
}
