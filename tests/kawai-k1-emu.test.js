// The K1 / K1m / K1r and K1rII editors against the units' own OS run in an emulator (tools/kawai/check_k1.mjs): every message the
// editor sends goes through the code the units run. Skipped when the emulator (tools/) or the firmware (re/) is absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const TOOL = new URL('../tools/kawai/check_k1.mjs', import.meta.url);
for (const [key, name, least] of [['k1', 'Kawai K1 1.04', 12500], ['k1m', 'Kawai K1m 1.5', 12500], ['k1r', 'Kawai K1r 1.4', 12500], ['k1rii', 'Kawai K1rII 1.0', 12500]]) {
  test(`${name}: the editor against its own OS run in an emulator (skipped without the firmware)`, { timeout: 300000 }, async (t) => {
    const need = [TOOL, new URL(`../re/kawai/fw/${key}.bin`, import.meta.url), new URL('../re/kawai/k1/pages.json', import.meta.url)];
    if (!need.every((u) => existsSync(u))) { t.skip('firmware or tools not present'); return; }
    const { checkK1 } = await import(TOOL.href);
    const r = await checkK1(key);
    assert.deepEqual(r.bad, []);
    assert.ok(r.total >= least, `${r.total} checks`);
  });
}
