// The editors of the VoiceLive Touch, Touch 2, Play, Play GTX, Play Acoustic and Play Electric against the units' own programs in emulation
// (tools/tchelicon/voicelive2/check_touch.mjs): the check that stands in for a unit. Skipped without the programs (re/ and tools/ are not in git).
import test from 'node:test';
import assert from 'node:assert/strict';

const tool = await import('../tools/tchelicon/voicelive2/check_touch.mjs').catch(() => null);
for (const [key, unit] of Object.entries(tool?.UNITS ?? { none: { name: 'VoiceLive Touch 2' } })) test(`${unit.name}: value texts, presets, setup, every control and storing, against its own program`, { skip: !tool?.ready(key) && 'the program is not here', timeout: 1800000 }, async () => {
  const lines = [], r = await tool.check(key, (t) => lines.push(t), true); assert.deepEqual(lines.filter((l) => l.startsWith('FAIL')), []); assert.ok(r.good > 8);
});
