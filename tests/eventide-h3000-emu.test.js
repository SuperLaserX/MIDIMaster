// The Eventide H3000 editors against the units' own OS (2.17; H3000SE 2.16; H3500) run in an emulator (tools/eventide/h3000): the check
// that stands in for a hardware check. Skipped when the tools or the ROMs (re/fx/eventide-h3000/, not in git) are absent.
// Every algorithm and setting: node tools/eventide/h3000/check_editor.mjs h3000 | se | h3500
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const TOOLS = new URL('../tools/eventide/h3000/check_editor.mjs', import.meta.url);
for (const [key, algs] of [['h3000', [107, 111]], ['se', [105, 113]], ['h3500', [109, 122]]]) {
  test(`Eventide ${key}: the editor against its own OS run in an emulator (skipped without the ROMs)`, { timeout: 600000 }, async (t) => {
    if (!existsSync(TOOLS)) { t.skip('tools not present'); return; }
    const C = await import(TOOLS.href);
    if (!C.present(key)) { t.skip('firmware not present'); return; }
    const { steps, res } = C.check(key, algs);
    for (const [name, f] of Object.entries(steps)) if (name !== 'names' && (key === 'h3000' || name !== 'patches')) f();
    assert.deepEqual(res.bad.slice(0, 20), []);
    assert.ok(res.ok > 1000 && res.shown > 300, `${res.ok} checks, ${res.shown} texts`);
  });
}
