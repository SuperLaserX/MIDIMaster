// A 16-bit WAV file must come back word for word: the user stores disk and sampler sounds as WAV.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseWav, writeWav, floatToInt16 } from '../js/core/wav.js';

test('every 16-bit word survives WAV -> float -> 16-bit', () => {
  const all = Int16Array.from({ length: 65536 }, (_, i) => i - 32768);
  assert.deepEqual(floatToInt16(parseWav(writeWav([all], 44100)).channels[0]), all);
  assert.deepEqual([...floatToInt16([1, -1, 2, -2])], [32767, -32768, 32767, -32768]);
});
