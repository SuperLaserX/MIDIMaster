// The EOS editor's own messages through EOS 4.70 in an emulator (tools/emu/e4/): needs the image under re/ (git-ignored); skipped without it.
// Here the shorter steps; all of them: node tools/emu/e4/check_editor.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const tool = new URL('../tools/emu/e4/check_editor.mjs', import.meta.url);
const T = existsSync(tool) && existsSync(new URL('../re/emu-samplers/img/e470.bin', import.meta.url)) ? await import(tool) : null;

for (const step of ['identity', 'choosing presets', 'copy preset', 'demo unit']) test(`EOS 4.70: ${step}`, { skip: !T && 'no firmware here' }, async () => {
  const all = await T.run(step); assert.equal(all.length, 1); assert.deepEqual(all.filter((x) => x.r), []);
});
