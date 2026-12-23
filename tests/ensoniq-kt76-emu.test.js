// The KT-76 editor's own messages through the unit's own OS 1.62 in an emulator (tools/ensoniq/kt76/): needs the firmware
// images under re/ (git-ignored); skipped without them. The full run: node tools/ensoniq/kt76/check_editor.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const tool = new URL('../tools/ensoniq/kt76/check_editor.mjs', import.meta.url);
const T = existsSync(tool) ? await import(tool) : null;

test('KT-76 1.62: values as the unit shows them, effects, sounds, Store, the bank, presets and sequences: the unit holds what the editor says', { skip: !T?.present() && 'no firmware here' }, async () => {
  assert.deepEqual((await T.checkPages('kt76', { count: 5 })).bad, []);
  assert.deepEqual((await T.checkEffects('kt76')).bad, []);
  assert.deepEqual((await T.checkPrograms('kt76', { count: 4 })).bad, []);
  assert.deepEqual((await T.checkBank('kt76')).bad, []);
  assert.deepEqual((await T.checkStore('kt76', { every: 11 })).bad, []);
  assert.deepEqual((await T.checkMemory('kt76')).bad, []);
});
