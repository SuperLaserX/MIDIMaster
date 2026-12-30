// The VoiceLive 3 editor against the unit's own program in emulation (tools/tchelicon/voicelive3): the check that stands in for a unit.
// Skipped without the program or Python's unicorn (re/ and tools/ are not in git).
import test from 'node:test';
import assert from 'node:assert/strict';

const tool = await import('../tools/tchelicon/voicelive3/check_editor.mjs').catch(() => null);
test('VoiceLive 3: value texts, presets, setup, every control and storing, against its own program', { skip: !tool?.ready() && 'the program is not here', timeout: 900000 }, async () => {
  const lines = []; const r = await tool.check((t) => lines.push(t), true); assert.deepEqual(lines.filter((l) => l.startsWith('FAIL')), []); assert.ok(r.good > 12);
});
