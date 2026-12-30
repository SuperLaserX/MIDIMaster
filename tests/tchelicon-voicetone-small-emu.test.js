// The editors of the VoiceTone Harmony-G XT, Synth and Correct XT against the units' own programs in emulation (tools/tchelicon/voicelive2/check_small.mjs):
// the check that stands in for a unit. Skipped without the programs (re/ and tools/ are not in git).
import test from 'node:test';
import assert from 'node:assert/strict';

const tool = await import('../tools/tchelicon/voicelive2/check_small.mjs').catch(() => null);
for (const [key, unit] of Object.entries(tool?.UNITS ?? { none: { name: 'VoiceTone Synth' } })) test(`${unit.name}: presets, setup and every control, against its own program`, { skip: !tool?.ready(key) && 'the program is not here', timeout: 1800000 }, async () => {
  const lines = [], r = await tool.check(key, (t) => lines.push(t)); assert.deepEqual(lines.filter((l) => l.startsWith('FAIL')), []); assert.ok(r.good > 8);
});
