// The first Prophet-5's programs to a Prophet-5 Rev4 and back (seq-prophet5-convert.js), against what the importer in the
// Rev4's OS 2.1.0 (0x2003464C, run by itself in an emulator) makes of five made-up programs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toRev4, fromRev4 } from '../js/devices/defs/seq-prophet5-convert.js';
import rev4, { initProgram } from '../js/devices/defs/seq-prophet5rev4.js';
import first from '../js/devices/defs/sequential-prophet-5.js';

const CASES = [
  ['000000000000000000000000000000000000000000000000',
    '000000000000000000000000000000000000000001000000000000000000000000000000002a00000000000000000000000000000000007f7f7f7f7f7f7f7f7f7f42617369632050726f6772616d000000000000000006007f0000000400003c7f7f7f'],
  ['ffffffffffffffffffffffffffffffffffffffffffffffff',
    '7f7f7f01010101017f7f0101017f7f7f7f7f7f02017f000101017f01010101017f7f0101012a00007f00007f7f7f7f7f7f7f7f010104007f7f7f7f7f7f7f7f7f7f42617369632050726f6772616d000000000000000006007f0000000400003c7f7f7f'],
  ['b70eee7f1a5039bef07ec2347f066ed08f5dc7512447e340',
    '476340000100000006340100000f7f426e705000015d0000000047010001000024510100012a00007e0000371a0e506e397f3e010104007f7f7f7f7f7f7f7f7f7f42617369632050726f6772616d000000000000000006007f0000000400003c7f7f7f'],
  ['00026b6e545594a065685d64c4980bb8d4544a8721a99a01',
    '291a010000000000186400010154445d0b6538000154000001014a010000010021070000002a0000680000005402556b146e20010104007f7f7f7f7f7f7f7f7f7f42617369632050726f6772616d000000000000000006007f0000000400003c7f7f7f'],
  ['ad219eb59cf6a15ef6f15a1d830bb7ce09d6bbc004e7175c',
    '67175c00010101010b1d01010100035a37764e020156000001003b000101010004400101002a00007100002d1c21761e21355e010000007f7f7f7f7f7f7f7f7f7f42617369632050726f6772616d000000000000000006007f0000000400003c7f7f7f'],
];
const bytes = (h) => Uint8Array.from(Buffer.from(h, 'hex')), hex = (b) => Buffer.from(b).toString('hex');

test('to the Rev4: the same 99 values as its own importer', () => {
  for (const [a, b] of CASES) assert.equal(hex(toRev4(bytes(a), initProgram())), b);
});

test('and back: the same 24 bytes, but for the glide outside unison and two switches nothing uses', () => {
  for (const [a, b] of CASES) {
    const want = bytes(a); want[22] &= 0x7f; want[23] &= 0x7f; if (!(want[7] & 0x80)) want[16] &= 0x80;
    const r = fromRev4(bytes(b));
    assert.equal(hex(r.data), hex(want)); assert.deepEqual(r.dropped, []);
  }
  const d = initProgram(); d[19] = 1; d[89] = 2; d[41] = 1;
  assert.equal(fromRev4(d).dropped.length, 3);
});

test('the two editors use it when they translate each other\'s programs', () => {
  const A = first.objects.find((o) => o.toCommon && o.size === 24), B = rev4.objects.find((o) => o.key === 'program');
  const src = bytes(CASES[3][0]), c = { ...A.toCommon(src), name: 'Old one' }, r = B.fromCommon(c, B.init());
  const want = bytes(CASES[3][1]); want.set(r.data.subarray(65, 85), 65);
  assert.equal(hex(r.data), hex(want));
  assert.equal(B.nameField ? String.fromCharCode(...r.data.subarray(65, 72)) : '', 'Old one');
  const back = A.fromCommon(B.toCommon(r.data), A.init());
  assert.equal(hex(back.data), hex(fromRev4(want).data));
});
