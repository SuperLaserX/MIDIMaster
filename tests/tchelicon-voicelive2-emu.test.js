// The VoiceLive 2 and VoiceLive Rack editors against the units' own programs in emulation (tools/tchelicon/voicelive2): the check that stands in for
// a unit. Skipped without the programs (re/ and tools/ are not in git).
import test from 'node:test';
import assert from 'node:assert/strict';

const tool = await import('../tools/tchelicon/voicelive2/check_editor.mjs').catch(() => null);
for (const [key, name] of [['2', 'VoiceLive 2'], ['rack', 'VoiceLive Rack']]) test(`${name}: value texts, presets, setup, every control and storing, against its own program`, { skip: !tool?.ready() && 'the program is not here', timeout: 1800000 }, async () => {
  const lines = []; const r = await tool.check(key, (t) => lines.push(t), true); assert.deepEqual(lines.filter((l) => l.startsWith('FAIL')), []); assert.ok(r.good > 9);
});
