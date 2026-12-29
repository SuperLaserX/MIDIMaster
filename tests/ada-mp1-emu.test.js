// The MP-1 editor against the unit's own OS run in a Z80 emulator (tools/ada/mp1): the check that stands in for a unit.
// Skipped without the image (re/ and tools/ are not in git).
import test from 'node:test';
import assert from 'node:assert/strict';

const tool = await import('../tools/ada/mp1/check_editor.mjs').catch(() => null);
test('the editor against the OS: PROTECT, programs, controls, stores, the MIDI map, the display', { skip: !tool?.present() && 'the image is not here', timeout: 900000 }, async () => {
  const lines = await tool.check({ quick: true }); assert.ok(lines.length > 28); assert.deepEqual(lines.filter((l) => l.startsWith('FAIL')), []);
});
