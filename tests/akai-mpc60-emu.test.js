// The Akai MPC60 editor against the unit's own OS 2.12 and 2.14 (tools/akai/check_mpc60.mjs, its quick steps; the tool
// runs all); skipped without the firmware.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const tool = new URL('../tools/akai/check_mpc60.mjs', import.meta.url), m = fs.existsSync(tool) ? await import(tool.href) : null;
for (const v of ['212', '214']) test(`MPC60 editor against OS ${v[0]}.${v.slice(1)} in the emulator`, { skip: !m?.haveRom() }, async () => {
  for (const s of await m.run([v], m.QUICK)) assert.ok(s.ok, s.text);
});
