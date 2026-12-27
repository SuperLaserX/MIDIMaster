// The Eventide H7600, H8000 and Orville editors against the units' own programs run in an emulator (tools/eventide/h7600): the check that
// stands in for a hardware check. Skipped when the tools or the unpacked programs (re/, not in git) are absent.
// Everything: node tools/eventide/h7600/check_editor.mjs h7600 | h7600old | h8000 | orville
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const TOOLS = new URL('../tools/eventide/h7600/check_editor.mjs', import.meta.url);
for (const [key, programs] of [['h7600', [14, 6413]], ['h8000', [14, 312]], ['orville', [[7, 11], [19, 2]]]]) {
  test(`Eventide ${key}: the editor against its own program run in an emulator (skipped without it)`, { timeout: 900000 }, async (t) => {
    if (!existsSync(TOOLS)) { t.skip('tools not present'); return; }
    const C = await import(TOOLS.href);
    if (!C.present(key)) { t.skip('firmware not present'); return; }
    const { steps, res } = C.check(await C.unit(key));
    await steps.edit(programs); await steps.wrong(); await steps.map();
    assert.deepEqual(res.bad.slice(0, 20), []);
    assert.ok(res.ok > 200, `${res.ok} checks`);
  });
}
