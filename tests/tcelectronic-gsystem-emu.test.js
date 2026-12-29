// The G-System editor against the unit's own OS in emulation (tools/tcelectronic/gsystem): the check that stands in for a unit.
// Skipped without the image (re/ and tools/ are not in git).
import test from 'node:test';
import assert from 'node:assert/strict';

const tool = await import('../tools/tcelectronic/gsystem/check_editor.mjs').catch(() => null);
test('G-System: presets, every control, note lengths, storing, the settings and a switch, against the OS', { skip: !tool?.ready() && 'the image is not here', timeout: 1200000 }, async () => {
  const lines = []; const r = await tool.check((t) => lines.push(t), true); assert.deepEqual(lines.filter((l) => l.startsWith('FAIL')), []); assert.ok(r.good > 12);
});
