// The VFX family editors' own messages through the units' own OS in an emulator (tools/ensoniq/vfx/): needs the firmware images
// and the display sweeps under re/ (git-ignored); skipped without them. The full run: node tools/ensoniq/vfx/check_editor.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const tool = new URL('../tools/ensoniq/vfx/check_editor.mjs', import.meta.url);
const T = existsSync(tool) ? await import(tool) : null;

for (const [m, name] of [['vfx', 'VFX 2.30'], ['vfx210', 'VFX 2.10b'], ['vfxsd', 'VFX-SD 2.00'], ['sd1', 'SD-1 4.10']]) {
  test(`${name}: values as the unit shows them; the unit holds what the editor says`, { skip: !T?.ready() && 'no firmware here' }, () => {
    const quick = T.check(m, { quick: true, only: ['texts', 'live', 'tables', ...(m === 'vfx' || m === 'sd1' ? ['store', 'tracks'] : []), ...((m === 'sd1' || m === 'vfxsd') && T.disk(m) ? ['sequences'] : [])] });
    assert.deepEqual(quick.flatMap((x) => x.bad), []);
    assert.ok(quick.every((x) => x.n > 0));
  });
}
