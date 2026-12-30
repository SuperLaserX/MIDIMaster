// The editor reads a stored pattern while the D-10 or D-20 plays one (Pattern page: patterns are read by themselves). Their own OS in the
// emulator: the answer comes whole, the pattern goes on in time. The notes at MIDI OUT wait for the answer, 0.1 s at most.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { have, unit, connect, press, D10_KEY } from './helpers/roland-la-unit.js';

const skip = (id) => ({ skip: !have(id) && 're/roland/la is missing' });
for (const id of ['roland-d10', 'roland-d20']) test(`${id}: a pattern is read while another plays`, skip(id), async () => {
  const def = (await import(`../js/devices/defs/${id}.js`)).default, G = def.groove.patterns, seen = {};
  for (const ask of [false, true]) {
    const m = await unit(id), { api, sent } = connect(m, def);
    await G.write(api, 'U', 0, { ...G.empty(), length: 48, events: [[0, 36], [12, 38], [24, 36], [36, 38]].map(([tick, note]) => ({ part: 'R', tick, note, vel: 100, gate: 1 })) });
    sent.length = 0; await G.read(api, 'U', 5); const request = sent.find((x) => x[4] === 0x11);
    press(m, D10_KEY.rhythm); if (id === 'roland-d10') press(m, D10_KEY.pageUp); press(m, 12); m.out = []; press(m, D10_KEY.start, 20); // pattern P-51
    const now = () => m.cpu.states / m.perMs, t0 = now(), hits = [], syx = []; let n = 0, open = false, st = 0, d = [];
    for (let k = 0; k < 2400; k++) {
      if (ask && k === 400) { m.nextIn = m.cpu.states; m.inQ.push(...request); }
      m.ms(1);
      for (; n < m.out.length; n++) for (const x of [].concat(m.out[n])) {
        if (x >= 0xf8) continue; if (x === 0xf0) { open = true; d = []; } if (open) { syx.push(x); if (x === 0xf7) open = false; continue; }
        if (x & 0x80) { st = x; d = []; } else if (d.push(x) === 2) { if (st === 0x99 && d[1]) hits.push([now() - t0, d[0]]); d = []; }
      }
    }
    seen[ask] = { hits, syx };
  }
  const { hits, syx } = seen.true, was = seen.false.hits;
  assert.equal(seen.false.syx.length, 0); assert.equal(syx.length, 266); assert.equal(syx.at(-1), 0xf7);
  assert.ok(hits.length > 6); assert.deepEqual(hits.map((x) => x[1]), was.map((x) => x[1]), 'the same hits');
  const late = hits.map((x, i) => Math.abs(x[0] - was[i][0])); assert.ok(Math.max(...late) < 110, late.join(' ')); assert.ok(Math.max(...late.slice(-3)) < 4, 'in time again');
});
