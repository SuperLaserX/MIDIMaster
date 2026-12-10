// Raw SysEx files: a message without its F7 ends at the next F0 (js/core/midi/smf.js splitRaw).
import test from 'node:test';
import assert from 'node:assert/strict';
import { sysexMessages } from '../js/core/midi/smf.js';

test('terminated messages are cut as before', () => {
  const m = sysexMessages([0xf0, 0x01, 0x02, 0xf7, 0xf0, 0x7e, 0xf7]);
  assert.deepEqual(m.map((x) => Array.from(x)), [[0xf0, 0x01, 0x02, 0xf7], [0xf0, 0x7e, 0xf7]]);
});

test('a message without F7 ends at the next F0, with an F7 added', () => {
  const m = sysexMessages([0xf0, 0x01, 0x01, 0x05, 0x0a, 0xf0, 0x01, 0x01, 0x06, 0x0b, 0xf7]);
  assert.deepEqual(m.map((x) => Array.from(x)), [[0xf0, 0x01, 0x01, 0x05, 0x0a, 0xf7], [0xf0, 0x01, 0x01, 0x06, 0x0b, 0xf7]]);
});

test('a message cut off by the end of the file is dropped; a lone F0 makes nothing', () => {
  assert.equal(sysexMessages([0xf0, 0xf0, 0x01, 0xf7, 0xf0, 0x01, 0x02]).length, 1);
});
