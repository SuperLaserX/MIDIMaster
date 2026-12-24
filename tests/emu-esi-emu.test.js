// The ESI editor's own messages through the unit's own OS 3.02 in an emulator (tools/emu/esi/): needs the images under re/ (git-ignored);
// skipped without them. All four versions: node tools/emu/esi/check_editor.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const tool = new URL('../tools/emu/esi/check_editor.mjs', import.meta.url);
const T = existsSync(tool) ? await import(tool) : null;

test('ESI 3.02: names, MIDI Mix, display, samples, disk lists, demo unit', { skip: !(T && existsSync(new URL('../re/emu-samplers/img/esi32_302.bin', import.meta.url))) && 'no firmware here' }, async () => {
  const all = await T.run('esi32_302');
  assert.deepEqual(all.filter((x) => x.r), []); assert.equal(all.length, 6);
});
