// The Mirage editor's own messages through the Mirage's own OS 3.2 and 3.1 in an emulator (tools/ensoniq/mirage/): needs the boot ROM
// and the disk images under re/ (git-ignored); skipped without them. The full run: node tools/ensoniq/mirage/check_editor.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const tool = new URL('../tools/ensoniq/mirage/check_editor.mjs', import.meta.url);
const T = existsSync(tool) ? await import(tool) : null;

for (const [os, name] of [['os32', 'OS 3.2'], ['os31', 'OS 3.1']]) {
  test(`Mirage ${name}: SysEx is thrown away; program changes load and select as the editor says`, { skip: !T?.present(os) && 'no disk image here' }, () => {
    assert.deepEqual(T.checkSysex(os).bad, []);
    const s = T.checkSounds(os, { quick: os !== 'os32' });
    assert.ok(s.n >= 20); assert.deepEqual(s.bad, []);
    assert.deepEqual(T.checkFunction(os).bad, []);
    assert.deepEqual(T.checkOmni(os).bad, []);
    assert.deepEqual(T.checkWhileLoading(os).bad, []);
  });
}
