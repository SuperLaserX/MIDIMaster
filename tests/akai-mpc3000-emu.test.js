// The editor of the Akai MPC3000 against the unit's own OS 3.08 and 3.12 in an emulator (tools/akai/check_mpc3000.mjs).
// Needs the firmware under re/, else it is skipped. OS 3.11 runs by hand: node tools/akai/check_mpc3000.mjs v311
import test from 'node:test';
import assert from 'node:assert/strict';
let C = null; try { C = await import('../tools/akai/check_mpc3000.mjs'); } catch { /* no tools here */ }

for (const v of ['v308', 'v312']) test(`MPC3000 OS ${v[1]}.${v.slice(2)}: files, page texts, live mixer, sounds`, { skip: !C?.have(v) && 'firmware not here' }, async () => { assert.deepEqual(await C.check(v), []); });
