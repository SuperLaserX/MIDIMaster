// Mirage disk images made here (ensoniq-mirage-disk.js) in the Mirage's own OS 3.2 and 3.1 in an emulator (tools/ensoniq/mirage/): needs
// the boot ROM and the OS disks under re/ (git-ignored); skipped without them. The full run: node tools/ensoniq/mirage/check_disk.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const tool = new URL('../tools/ensoniq/mirage/check_disk.mjs', import.meta.url), T = existsSync(tool) ? await import(tool) : null, skip = (os) => !T?.present(os) && 'no disk image here';

for (const [os, name] of [['os32', 'OS 3.2'], ['os31', 'OS 3.1']]) {
  test(`${name}: new and changed disks load byte for byte, and every key plays its sound, its loop and its pitch`, { skip: skip(os) }, async () => { assert.deepEqual(await T.checkNew(os), []); assert.deepEqual(await T.checkChanged(os), []); });
  test(`${name}: pages and loops set on the panel give the same settings and samples as this program`, { skip: skip(os) }, async () => { const r = await T.checkLoops(os, 25); assert.deepEqual(r.bad, []); assert.equal(r.done, 25); });
}
