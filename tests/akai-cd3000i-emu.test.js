// The Akai S3000 family editors against the units' own code (tools/akai/check_s1000.mjs, its quick steps; the tool runs all);
// skipped without the firmware.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const tool = new URL('../tools/akai/check_s1000.mjs', import.meta.url), m = fs.existsSync(tool) ? await import(tool.href) : null;
for (const v of ['cd3000i_16']) test(`S1000 family editor against ${v} in the emulator`, { skip: !m?.haveRom() }, async () => {
  for (const s of await m.run([v], m.QUICK)) assert.ok(s.ok, s.text);
});
