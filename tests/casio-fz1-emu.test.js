// The Casio FZ-1 / FZ-10M / FZ-20M editors against the units' own code (tools/casio/check_fz1.mjs, its quick steps; the tool runs
// all); skipped without the firmware.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const tool = new URL('../tools/casio/check_fz1.mjs', import.meta.url), m = fs.existsSync(tool) ? await import(tool.href) : null;
for (const v of ['fz1', 'fz10m', 'fz20m']) test(`Casio FZ editor against ${v} in the emulator`, { skip: !m?.haveRom() }, async () => {
  for (const s of await m.run([v], m.QUICK)) assert.ok(s.ok, s.text);
});
