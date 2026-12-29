// The Triple-C editor against the unit's own program run in an emulator (tools/tcelectronic/triplec): the check that stands in for a unit.
// Skipped without the image (re/ and tools/ are not in git).
import test from 'node:test';
import assert from 'node:assert/strict';

const tool = await import('../tools/tcelectronic/triplec/check_editor.mjs').catch(() => null);
test('the editor against the program: controls, the display, presets, stores, controllers, settings, dump', { skip: !tool?.present() && 'the image is not here', timeout: 900000 }, async () => {
  const lines = await tool.check({ quick: true }); assert.ok(lines.length > 13); assert.deepEqual(lines.filter((l) => l.startsWith('FAIL')), []);
});
