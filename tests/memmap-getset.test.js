// js/core/model/memmap.js writeParam with a parameter's own get / set: a change is a change of the value read back,
// wherever its bits are (bit-packed programs keep offset 0). Before 2026-12-08 the editor compared the bytes at
// p.offset only, so most controls of the Sequential programs (and the Quadraverb 2 / Multiverb Alpha 2 effect
// parameters, M1 combination, microKORG 2) changed the data without sending or redrawing.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeParam, readParam, writeShown } from '../js/core/model/memmap.js';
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

const cleared = { key: 'type', offset: 0, min: 0, max: 8, get: (d) => d[0], set: (d, v) => { d[0] = v; d[2] = 0; } };
const dynamic = (p) => [p, { ...p, dynamic: () => ({ max: p.max }) }];

test('writeShown: the value it has, chosen again, does not clear something else', () => {
  for (const q of dynamic(cleared)) {
    const d = Uint8Array.from([8, 0, 77]);
    assert.equal(writeShown(d, q, 8), null); assert.equal(writeShown(d, q, 99), null, 'pushed on at the end of its range'); assert.deepEqual([...d], [8, 0, 77]);
    assert.ok(writeShown(d, q, 2)); assert.deepEqual([...d], [2, 0, 0]);
  }
});
test('writeShown: a stored value that is shown in another form is written and sent when the shown one is chosen', () => {
  const clamped = { key: 'c', offset: 0, min: 0, max: 15, get: (d) => Math.min(15, d[0]), set: (d, v) => { d[0] = v; } };
  const rounded = { key: 'r', offset: 0, min: 0, max: 10, get: (d) => d[0] / 10 | 0, set: (d, v) => { d[0] = v * 10; } };
  for (const q of dynamic(clamped)) { const d = Uint8Array.from([200, 1]); assert.ok(writeShown(d, q, 15)); assert.deepEqual([...d], [15, 1]); assert.equal(writeShown(d, q, 15), null); }
  for (const q of dynamic(rounded)) { const d = Uint8Array.from([36, 1]); assert.ok(writeShown(d, q, 3)); assert.deepEqual([...d], [30, 1]); assert.equal(writeShown(d, q, 3), null); }
  const plain = { key: 'p', offset: 0, options: [[0, 'a'], [1, 'b']] }, d = Uint8Array.from([9]); assert.ok(writeShown(d, plain, 1)); assert.deepEqual([...d], [1]);
});
test('writeShown: a partner value that follows the chosen one is a change, so it goes out too', () => {
  const p = { key: 'div', offset: 0, min: 0, max: 8, get: (d) => d[0], set: (d, v) => { d[0] = v; d[1] = v * 14; } };
  for (const q of dynamic(p)) { const d = Uint8Array.from([8, 29]); assert.ok(writeShown(d, q, 8)); assert.deepEqual([...d], [8, 112]); assert.equal(writeShown(d, q, 8), null); }
});
test('writeShown: a control that does something each time (load this, initialise) keeps working, and is a change', () => {
  const load = { key: 'load', offset: 0, options: [[0, 'Choose'], [1, 'Bright'], [2, 'Dark']], get: () => 0, set: (d, v) => { if (v) d.fill(v * 10); } };
  const d = Uint8Array.from([1, 2, 3]); assert.ok(writeShown(d, load, 2)); assert.deepEqual([...d], [20, 20, 20]); assert.equal(writeShown(d, load, 0), null);
  const preset = { key: 'preset', offset: 0, options: [[1, 'A'], [2, 'B']], get: (x) => x[0], set: (x, v) => { x[0] = v; x[1] = v * 3; x[2] = v * 5; } }, e = Uint8Array.from([2, 9, 9]);
  assert.ok(writeShown(e, preset, 2), 'the same preset again puts its values back'); assert.deepEqual([...e], [2, 6, 10]);
});
test('writeShown: a set() that also keeps something for the page hears the chosen value last', () => {
  let page = null; const p = { key: 'x', offset: 0, min: 0, max: 8, get: (d) => d[0], set: (d, v) => { page = v; d[0] = v; d[1] = 0; } };
  const d = Uint8Array.from([5, 1]); assert.equal(writeShown(d, p, 5), null); assert.equal(page, 5); assert.deepEqual([...d], [5, 1]);
});
test('writeShown: a value that was not known or not stored yet is a change when the shown one is chosen; a stamp alone is none', () => {
  const known = { key: 'k', offset: 0, min: 0, max: 127, get: (d) => d[0], set: (d, v) => { d[0] = v; d[1] |= 4; } };
  for (const q of dynamic(known)) { const d = Uint8Array.from([64, 1]); assert.ok(writeShown(d, q, 64)); assert.deepEqual([...d], [64, 5]); assert.equal(writeShown(d, q, 64), null); }
  let n = 7; const stamped = { key: 's', offset: 0, min: 0, max: 127, get: (d) => d[0], set: (d, v) => { d[0] = v; d[1] = n = (n * 5 + 3) & 255; } };
  for (const q of dynamic(stamped)) { const d = Uint8Array.from([64, 1]); assert.equal(writeShown(d, q, 64), null); assert.deepEqual([...d], [64, 1]); assert.ok(writeShown(d, q, 65)); }
  const off = { key: 'o', offset: 0, min: 0, max: 15, anew: true, get: (d) => d[0], set: (d, v) => { d[0] = v; d[1] = 0; } }, d = Uint8Array.from([0, 255]);
  assert.ok(writeShown(d, off, 0), 'anew: its mark is a bit switched off'); assert.deepEqual([...d], [0, 0]); assert.equal(writeShown(d, off, 0), null);
});
