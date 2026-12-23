// The Yamaha V50 editor's messages through the unit's own operating system V1.03 (tools/yamaha/check_v50.mjs; about a
// minute and a half). Needs its ROMs in re/yamaha/v50.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const CHECK = new URL('../tools/yamaha/check_v50.mjs', import.meta.url);
const have = [CHECK, ...['IC712_XF805_C0.BIN', 'IC723_XF810_C0.BIN'].map((f) => new URL(`../re/yamaha/v50/${f}`, import.meta.url))].every((f) => existsSync(f));

test('V50: every parameter, effect texts, stores, settings, songs, rhythm and the complete dump, run by its own OS', { skip: !have && 'no ROMs in re/yamaha/v50' }, async () => {
  const n = await (await import(CHECK)).check();
  console.log(JSON.stringify(n));
  assert.ok(n.params > 490 && n.values > 1900 && n.texts === 1844 && n.stores === 13 && n.voices === 105 && n.perfs === 105 && n.songs === 9 && n.events === 8240 && n.patterns === 12 && n.dump === 46, JSON.stringify(n));
});
