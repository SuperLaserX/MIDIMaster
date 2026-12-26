// The Reflex editor against the unit's own OS v1.00 in an emulator (tools/lexicon/emu/check_reflex.mjs): the check that stands in for a unit.
// Skipped without the image (re/ and tools/ are not in git).
import test from 'node:test';
import assert from 'node:assert/strict';

const tool = await import('../tools/lexicon/emu/check_reflex.mjs').catch(() => null);
test('the editor against the OS: presets, loads, display numbers, registers, wrong headers', { skip: !tool?.present() && 'the image is not here', timeout: 900000 }, () => {
  const r = tool.check(); assert.ok(r.length >= 9); assert.deepEqual(r.filter((x) => x.bad.length), []);
});
