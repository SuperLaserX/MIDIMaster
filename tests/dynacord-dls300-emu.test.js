// The DLS 300 editor against the unit's own program run in an emulator (tools/dynacord/dls300): the check that stands in for a unit.
// Skipped without the image (re/ and tools/ are not in git).
import test from 'node:test';
import assert from 'node:assert/strict';

const tool = await import('../tools/dynacord/dls300/check_editor.mjs').catch(() => null);
test('the editor against the program: controls, the display, the panel, stores, assignments, settings, files', { skip: !tool?.present() && 'the image is not here', timeout: 600000 }, async () => {
  const lines = await tool.check({ quick: true }); assert.ok(lines.length > 15); assert.deepEqual(lines.filter((l) => l.startsWith('FAIL')), []);
});
