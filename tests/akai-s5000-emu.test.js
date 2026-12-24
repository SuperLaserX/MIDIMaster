// The Akai S5000 / S6000 editor against the unit's own OS (tools/akai/check_s5000.mjs, its quick steps; the tool runs all);
// skipped without the firmware, the snapshots of the booted unit or Python.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const tool = new URL('../tools/akai/check_s5000.mjs', import.meta.url), m = fs.existsSync(tool) ? await import(tool.href) : null;
test('S5000 / S6000 editor against OS 2.14 in the emulator', { skip: !m?.have() }, async () => { for (const s of m.QUICK) for (const r of await m.run(s)) assert.ok(!r.bad, `${r.name}: ${r.bad}`); });
