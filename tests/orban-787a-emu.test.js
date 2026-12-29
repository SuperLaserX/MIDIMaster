// The 787A editor against the unit's own program run in a Z80 emulator (tools/orban/787a): the check that stands in for a unit.
// Skipped without the image (re/ and tools/ are not in git).
import test from 'node:test';
import assert from 'node:assert/strict';

const tool = await import('../tools/orban/787a/check_editor.mjs').catch(() => null);
test('the editor against the program: controls, the display, loading, stores, both channels', { skip: !tool?.present() && 'the image is not here', timeout: 600000 }, async () => {
  const lines = await tool.check({ quick: true }); assert.ok(lines.length > 30); assert.deepEqual(lines.filter((l) => l.startsWith('FAIL')), []);
});
