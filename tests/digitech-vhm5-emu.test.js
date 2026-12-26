// The VHM-5 editor against the unit's own OS run in an 8052 emulator (tools/digitech/vocalist): the check that stands in for a unit.
// Skipped without the image (re/ and tools/ are not in git).
import test from 'node:test';
import assert from 'node:assert/strict';

const tool = await import('../tools/digitech/vocalist/check_vhm5.mjs').catch(() => null);
test('the editor against the OS: programs, settings, the program map, live controllers', { skip: !tool?.present() && 'the image is not here', timeout: 600000 }, async () => {
  const lines = await tool.check({ quick: true }); assert.ok(lines.length > 15); assert.deepEqual(lines.filter((l) => l.startsWith('FAIL')), []);
});
