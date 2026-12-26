// The CEQ 28 editor against the unit's own OS run in an 8051 emulator (tools/peavey/ceq28): the check that stands in for a unit.
// Skipped without the image (re/ and tools/ are not in git).
import test from 'node:test';
import assert from 'node:assert/strict';

const tool = await import('../tools/peavey/ceq28/check_editor.mjs').catch(() => null);
test('the editor against the OS: programs, faders, switches, the display', { skip: !tool?.present() && 'the image is not here', timeout: 900000 }, async () => {
  const lines = await tool.check({ quick: true }); assert.ok(lines.length > 18); assert.deepEqual(lines.filter((l) => l.startsWith('FAIL')), []);
});
