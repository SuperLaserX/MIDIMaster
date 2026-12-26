// The FB-01 editor's messages through the FB-01's own program (tools/yamaha/check_fb01.mjs; about 8 s). Needs its ROM in
// re/yamaha/fb01.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const ROM = new URL('../re/yamaha/fb01/fb01.bin', import.meta.url);
const CHECK = new URL('../tools/yamaha/check_fb01.mjs', import.meta.url);

test('FB-01: every parameter, the display texts, stores and the complete dump, run by its own OS', { skip: !(existsSync(ROM) && existsSync(CHECK)) && 'no FB-01 ROM in re/yamaha/fb01' }, async () => {
  const { check } = await import(CHECK);
  const n = check();
  assert.ok(n.params > 300 && n.values > 3000 && n.registers > 70 && n.texts > 350 && n.stores === 6 && n.dumps === 12 && n.micro === 6, JSON.stringify(n));
});
