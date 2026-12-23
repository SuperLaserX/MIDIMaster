// The Xpander and Matrix-12 editors against the units' own OS in the 6809 emulator (tools/xpander/check_editor.mjs); skipped
// when the OS images are not present (re/oberheim: not in git).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../re/oberheim/m12/', import.meta.url));
for (const [model, file, name, count] of [['x', 'xp_12.bin', 'Xpander 1.2', 21], ['m', 'm12_11.bin', 'Matrix-12 1.1', 23]]) {
  test(name, { skip: !existsSync(ROOT + file) && 'OS image not present' }, async () => {
    const { check } = await import('../tools/xpander/check_editor.mjs');
    const r = await check({ model });
    assert.equal(r.fails, 0, r.report.filter((l) => l.startsWith('FAIL')).join('\n'));
    assert.equal(r.report.length, count);
  });
}
