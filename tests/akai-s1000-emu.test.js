// The Akai S1000 / S1100 / CD3000 editors against the units' own code (tools/akai/check_s1000.mjs, its quick steps; the tool runs all);
// skipped without the firmware.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const tool = new URL('../tools/akai/check_s1000.mjs', import.meta.url), m = fs.existsSync(tool) ? await import(tool.href) : null;
for (const v of ['s1000_44', 's1100_43']) test(`S1000 family editor against ${v} in the emulator`, { skip: !m?.haveRom() }, async () => {
  for (const s of await m.run([v], m.QUICK)) assert.ok(s.ok, s.text);
});
