// WAV files of the Sample files page on a disk in the emulated S5000 and Z8: their OS loads them and saves the same again.
// Skipped without re/akai (the OS files are not in the repository). The MPC4000 takes over a minute: tools/akai/check_wav_disk.mjs mpc171.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const url = new URL('../tools/akai/check_wav_disk.mjs', import.meta.url); const T = fs.existsSync(url) ? await import(url.href) : null;

for (const unit of ['s5000', 'z48']) test(`${unit}: WAV files on its disk, there and back in its own OS`, { skip: !T?.ready(unit) && 'no OS file here' }, async () => { const r = await T.checkWavDisk(unit); assert.deepEqual(r.bad, []); assert.equal(r.files, 10); });
for (const unit of ['s5000', 'z48']) test(`${unit}: a program takes a WAV file that replaced its own, with the new length and loop`, { skip: !T?.ready(unit) && 'no OS file here' }, async () => { assert.deepEqual((await T.checkReplace(unit, unit === 'z48')).bad, []); });
