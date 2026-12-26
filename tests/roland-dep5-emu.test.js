// The Roland DEP-5 editor against the unit's own v1.6 program run in an emulator (tools/roland/dep5): it stands in for a
// hardware check, as the DEP-5 has no MIDI OUT. Skipped without the tools or the EPROM images (not in git).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const TOOLS = new URL('../tools/roland/dep5/board.mjs', import.meta.url);
const skip = !(existsSync(TOOLS) && (await import(TOOLS.href)).present()) && 'firmware or tools not present';
test('DEP-5: the editor against its own program, whole messages', { skip, timeout: 300000 }, async () => {
  const { check } = await import('../tools/roland/dep5/check_editor.mjs'), log = check();
  assert.ok(log.length > 300, String(log.length)); assert.deepEqual(log.filter((l) => l.startsWith('FAIL')), []);
});
test('DEP-5: the texts of the editor are those of its display, value by value', { skip, timeout: 600000 }, async () => {
  const { generate, render } = await import('../tools/roland/dep5/dep5_fw.mjs');
  assert.equal(render(generate()), readFileSync(new URL('../js/devices/defs/roland-dep5-fw.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n'));
});
