// The Studio Quad / Studio 400 editors against each unit's own OS run in a Z180 emulator (tools/digitech/studio): the check that
// stands in for a hardware check (no unit is connected). Quick plan; skipped without the tools and images (not in git).
import { test } from 'node:test';
import assert from 'node:assert/strict';

const tool = await import('../tools/digitech/studio/check_editor.mjs').catch(() => null);
for (const [key, name] of [['quad', 'Studio Quad OS 1.01'], ['s400', 'Studio 400 OS 2.01']]) {
  test(`${name}: the editor against its own OS run in an emulator`, { timeout: 900000, skip: !tool?.present(key) && 'emulator or image not present' }, async () => {
    const report = await tool.check(key, { quick: true });
    assert.ok(report.length >= 12, `every step ran (${report.length})`);
    assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
  });
}
