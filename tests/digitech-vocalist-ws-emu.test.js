// The Vocalist Workstation editors against the units' own OS (1.02 and EX 2.02) in an 8052 emulator (tools/digitech/vocalist/check_ws.mjs); the
// ROM inside the processor is a model there. Skipped without the images (re/ and tools/ are not in git).
import test from 'node:test';
import assert from 'node:assert/strict';

const tool = await import('../tools/digitech/vocalist/check_ws.mjs').catch(() => null);
for (const v of ['V102', 'V202']) test(`${v}: edit buffer, places, songs and settings against the OS`, { skip: !tool?.present(v) && 'the image is not here', timeout: 600000 }, async () => {
  const lines = await tool.check(v, { quick: true }); assert.ok(lines.length > 20); assert.deepEqual(lines.filter((l) => l.startsWith('FAIL')), []);
});
