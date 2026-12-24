// The Fizmo editor's own messages through the unit's own software 1.10 in an emulator (tools/ensoniq/fizmo/): needs the firmware image
// under re/ (git-ignored); skipped without it. The full run: node tools/ensoniq/fizmo/check_editor.mjs bytes effects places sound arp
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const path = (x) => fileURLToPath(new URL(`../${x}`, import.meta.url)), tool = path('tools/ensoniq/fizmo/check_editor.mjs');
const skip = !(existsSync(path('re/ensoniq/fz/fw/fz110.bin')) && existsSync(tool)) && 'no firmware here';

for (const [name, part, least] of [
  ['every byte of a preset, a sound and the system comes back as the editor sent it', 'bytes', 7000],
  ['every effect and variation is taken and holds the values the editor shows', 'effects', 2400],
  ['stored presets and sounds, program changes, the factory\'s', 'places', 16],
  ['the voice chip follows every setting of a layer', 'sound', 300],
  ['the arpeggiator follows every one of its settings', 'arp', 36],
]) test(name, { skip }, () => {
  const { stdout, stderr } = spawnSync(process.execPath, [tool, part], { encoding: 'utf8' }), m = /(\d+) checks, (\d+) differ/.exec(stdout);
  assert.ok(m, stderr);
  assert.ok(+m[1] >= least && +m[2] === 0, stdout);
  const left = /(?:not followed in this sound|without effect here): (.*)/.exec(stdout);
  if (left) assert.equal(left[1].trim(), 'none');
});
