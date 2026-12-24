// The Akai Z4 / Z8 and MPC4000 editors against the units' own OSes (tools/akai/check_z48.mjs, its quick steps; the tool runs all);
// skipped without the firmware, the snapshots of the booted units or Python.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const tool = new URL('../tools/akai/check_z48.mjs', import.meta.url), m = fs.existsSync(tool) ? await import(tool.href) : null;
for (const v of ['z48', 'mpc171', 'mpc151']) test(`Z8 / MPC4000 editor against ${v} in the emulator`, { skip: !m?.have(v) }, async () => {
  for (const s of m.QUICK) for (const r of await m.run(v, s)) assert.ok(!r.bad, `${r.name}: ${r.bad}`);
});
