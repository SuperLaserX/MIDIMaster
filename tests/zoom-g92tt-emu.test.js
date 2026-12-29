// The G9.2tt editor against the unit's own program run in an emulator (tools/zoom/g92tt): the check that stands in for a unit.
// Skipped without the updater (re/ and tools/ are not in git).
import test from 'node:test';
import assert from 'node:assert/strict';

const tool = await import('../tools/zoom/g92tt/check_editor.mjs').catch(() => null);
test('the editor against the program: tables, targets, every control, storing through the page of the unit', { skip: !tool?.present() && 'the updater is not here', timeout: 900000 }, async () => {
  const lines = await tool.check({ quick: true }); assert.ok(lines.length > 16); assert.deepEqual(lines.filter((l) => l.startsWith('FAIL')), []);
});
