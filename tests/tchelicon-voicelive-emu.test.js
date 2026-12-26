// The VoiceLive editor against the unit's own OS in emulation (tools/tchelicon/voicelive): the check that stands in for a unit.
// Skipped without the image (re/ and tools/ are not in git).
import test from 'node:test';
import assert from 'node:assert/strict';

const tool = await import('../tools/tchelicon/voicelive/check_editor.mjs').catch(() => null);
test('VoiceLive: presets, songs, setup, every control and storing, against the OS', { skip: !tool?.ready() && 'the image is not here', timeout: 900000 }, async () => {
  const lines = []; const r = await tool.check((t) => lines.push(t), true); assert.deepEqual(lines.filter((l) => l.startsWith('FAIL')), []); assert.ok(r.good > 12);
});
