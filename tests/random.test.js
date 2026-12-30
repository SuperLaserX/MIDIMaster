// The random numbers of the tests (tests/helpers/random.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { step } from './helpers/random.js';

test('step: every state once, by the rule for such generators', () => {
  // full period modulo 2^31: the constant is odd, and the factor less 1 divides by 4 (Hull and Dobell)
  assert.equal(12345 % 2, 1); assert.equal((1103515245 - 1) % 4, 0);
  // the fold is its own inverse, so step has the period of the generator inside it
  const fold = (x) => x ^ (x >>> 16);
  for (let i = 0; i < 31; i++) for (const x of [2 ** i, 0x7fffffff - 2 ** i, (i * 71234567) & 0x7fffffff]) assert.equal(fold(fold(x)), x);
  // and the step is exact
  let s = 7;
  for (let i = 0; i < 2000; i++) { const want = fold(Number((BigInt(fold(s)) * 1103515245n + 12345n) & 0x7fffffffn)); s = step(s); assert.equal(s, want); assert.ok(s >= 0 && s < 2 ** 31); }
});

test('step: no short cycle from the seeds the tests use, and every part of the number is even', () => {
  for (const seed of [...Array(100).keys(), 12345]) {
    let s = seed; const seen = new Set();
    for (let i = 0; i < 3000; i++) { s = step(s); seen.add(s); }
    assert.equal(seen.size, 3000, `seed ${seed}`);
  }
  for (const [shift, n] of [[0, 2], [0, 7], [8, 2], [8, 3], [8, 128], [12, 256], [16, 256]]) {
    const count = new Array(n).fill(0); let s = 7, same = 0, last = -1; const N = 200 * n + 40000;
    for (let i = 0; i < N; i++) { s = step(s); const v = (s >> shift) % n; count[v]++; if (v === last) same++; last = v; }
    for (const c of count) assert.ok(Math.abs(c - N / n) < 6 * Math.sqrt(N / n), `${shift} ${n}: ${c}`);
    assert.ok(Math.abs(same - N / n) < 6 * Math.sqrt(N / n), `${shift} ${n}: ${same} times the same again`);
  }
});
