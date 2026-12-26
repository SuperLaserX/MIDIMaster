// The demo transport hands over replies in the order the simulated unit sent them, also on a busy computer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LoopbackTransport } from '../js/core/midi/loopback.js';

test('20 demo units with 375 replies each: every reply in its place', async () => {
  const bad = await Promise.all(Array.from({ length: 20 }, (_, u) => new Promise((resolve) => {
    const t = new LoopbackTransport({ model: 'x' }, { simulate: () => ({ handle: () => Array.from({ length: 375 }, (_q, i) => [0xf0, 1, i >> 7, i & 127, 0xf7]) }) });
    let next = 0, wrong = 0;
    t.on('sysex', (d) => { if ((d[2] << 7 | d[3]) !== next) wrong++; for (const end = performance.now() + 0.3; performance.now() < end;); if (++next === 375) resolve(wrong); });
    setTimeout(() => t.send([0xf0, 1, 0xf7]), u * 7);
  })));
  assert.deepEqual(bad, Array(20).fill(0));
});
