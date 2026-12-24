// The TSR-24S / TSR-24 / TSR-12 / RP-10 editors against each unit's own OS run in a Z180 emulator (tools/digitech/tsr): the check
// that stands in for a hardware check (no unit is connected). Quick plan; skipped without the tools and images (not in git).
import { test } from 'node:test';
import assert from 'node:assert/strict';

const tool = await import('../tools/digitech/tsr/check_editor.mjs').catch(() => null);
for (const [key, name] of [['230', 'TSR-24S OS 2.30'], ['202', 'TSR-24 OS 2.02'], ['122', 'TSR-24 OS 1.22'], ['152', 'TSR-12 OS 1.52'], ['rp10', 'RP-10 OS 1.8']]) {
  test(`${name}: the editor against its own OS run in an emulator`, { timeout: 900000, skip: !tool?.present(key) && 'emulator or image not present' }, async () => {
    const report = await tool.check(key, { quick: true });
    assert.ok(report.length >= 16, `every step ran (${report.length})`);
    assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
  });
}
