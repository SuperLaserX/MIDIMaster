// js/core/model/memmap.js writeParam with a parameter's own get / set: a change is a change of the value read back,
// wherever its bits are (bit-packed programs keep offset 0). Before 2026-12-08 the editor compared the bytes at
// p.offset only, so most controls of the Sequential programs (and the Quadraverb 2 / Multiverb Alpha 2 effect
// parameters, M1 combination, microKORG 2) changed the data without sending or redrawing.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeParam, readParam } from '../js/core/model/memmap.js';
import vs, { PARAMS } from '../js/devices/defs/sequential-prophet-vs.js';

test('writeParam: a get / set parameter is changed by its value, not by the bytes at its offset', () => {
  const p = { key: 'x', offset: 0, size: 1, min: 0, max: 15, get: (d) => d[5] >> 4, set: (d, v) => { d[5] = (d[5] & 15) | (v << 4); } };
  const d = new Uint8Array(8);
  assert.ok(writeParam(d, p, 9), 'a change in byte 5');
  assert.equal(readParam(d, p), 9);
  assert.equal(writeParam(d, p, 9), null, 'the same value: no change');
  assert.ok(writeParam(d, p, 99), 'clamped to 15: still a change');
  assert.equal(readParam(d, p), 15);
});

test('writeParam: every Prophet VS program control registers its change', () => {
  const obj = vs.objects[0];
  for (const p of obj.params) {
    const d = obj.init();
    const cur = readParam(d, p);
    const range = p.options ? p.options.map(([v]) => v) : [p.min, p.max];
    const v = range.find((x) => x !== cur);
    if (v === undefined) continue;
    assert.ok(writeParam(d, p, v), p.key);
  }
  assert.ok(PARAMS.length > 100);
});
