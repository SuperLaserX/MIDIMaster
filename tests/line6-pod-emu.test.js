// The POD editors against the units' own OS run in an 8051 emulator (tools/line6/pod): the check that stands in for a unit.
// Skipped without the images (re/ and tools/ are not in git).
import test from 'node:test';
import assert from 'node:assert/strict';

const tool = await import('../tools/line6/pod/check_editor.mjs').catch(() => null);
for (const key of ['pod10', 'pod22', 'pod23', 'podpro12', 'bass10']) {
  test(`${key}: programs, every control, storing, loading, against the OS`, { skip: !tool?.romOf(key) && 'the image is not here', timeout: 900000 }, async () => {
    const lines = []; const r = await tool.check(key, (t) => lines.push(t), true); assert.deepEqual(lines.filter((l) => l.startsWith('FAIL')), []); assert.ok(r.good > 14);
  });
}
