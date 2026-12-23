// The Matrix-6 / 6R editor against the unit's own OS in the 6809 emulator (tools/matrix6/check_editor.mjs); skipped when
// the OS images are not present (re/oberheim: not in git).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../re/oberheim/', import.meta.url));
for (const [file, rack] of [['v2.13/Matrix-6_V2.13.bin', true], ['v2.13/Matrix-6_V2.13A.bin', false], ['v2.11/m6r_211.bin', true]]) {
  test(`${file}, ${rack ? 'Matrix-6R' : 'Matrix-6'}`, { skip: !existsSync(ROOT + file) && 'Matrix-6 OS image not present' }, async () => {
    const { check } = await import('../tools/matrix6/check_editor.mjs');
    const r = await check({ os: ROOT + file, rack });
    assert.equal(r.fails, 0, r.report.filter((l) => l.startsWith('FAIL')).join('\n'));
    assert.equal(r.report.length, 29);
  });
}
