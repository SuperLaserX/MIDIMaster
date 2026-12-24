// The Akai MPC2000XL and MPC2000 editors against the units' own OS 1.20 and 1.72 (tools/akai/check_mpc2000.mjs, its quick steps;
// the tool runs all); skipped without the tool or the firmware.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const tool = new URL('../tools/akai/check_mpc2000.mjs', import.meta.url), m = fs.existsSync(tool) ? await import(tool.href) : null;
for (const w of ['xl', 'm2']) test(`${w === 'xl' ? 'MPC2000XL' : 'MPC2000'} editor against its OS in the emulator`, { skip: !m?.have(w) }, async () => { assert.deepEqual(await m.check(w, { quick: true }), []); });
