// The editor of the VoiceTone C1 against the pedal's own program in emulation (tools/tchelicon/singles/check_singles.mjs; the tool does the other thirteen, about
// half an hour). Skipped without the programs (re/ and tools/ are not in git).
import test from 'node:test';
import assert from 'node:assert/strict';

const tool = await import('../tools/tchelicon/singles/check_singles.mjs').catch(() => null), U = 'VoiceToneC1';
test('VoiceTone C1: every value read, whole sounds sent and read back, against its own program', { skip: !tool?.ready(U) && 'the program is not here' }, async () => {
  const lines = [], r = await tool.check(U, (t) => lines.push(t), { sounds: 1 }); assert.deepEqual(lines.filter((l) => l.startsWith('FAIL')), []); assert.ok(r.good >= 7);
});
