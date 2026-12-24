// Creative MB-10 editor (js/devices/defs/creative-mb10.js): messages, demo unit, translators. The checks against the unit's own program:
// creative-mb10-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, * as D from '../js/devices/defs/creative-mb10.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const { F, at } = D, mix = def.objects[0], P = Object.fromEntries(D.PARAMS.map((p) => [p.key, p]));

test('MB-10: messages', () => {
  const d = D.init(); writeParam(d, P.sound3, (8 << 7) | 4);
  assert.deepEqual(mix.sendParam(P.sound3, 0, d, {}), [[0xb2, 0, 8], [0xc2, 4]]);
  writeParam(d, P.bend3, 12); assert.deepEqual(mix.sendParam(P.bend3, 12, d, {}), [[0xb2, 101, 0], [0xb2, 100, 0], [0xb2, 6, 12], [0xb2, 101, 127], [0xb2, 100, 127]]);
  d[at(2, F.play)] = 2; d[at(2, F.time)] = 40; assert.deepEqual(mix.sendParam(P.play3, 2, d, {}), [[0xb2, 5, 40], [0xb2, 65, 127]]);
  d[at(2)] = 2; d[at(2, F.kit)] = 16; assert.deepEqual(mix.sendParam(P.mode3, 2, d, {}).at(-1), [0xc2, 16], 'the kit after the change to drums');
  assert.equal(readParam(d, P.sound3), 16); assert.equal(P.sound3.dynamic(d).options.length, 7);
});

test('MB-10: Send all sets the demo unit as the page', () => {
  const d = D.init(), sim = D.simulate();
  D.PARAMS.forEach((p, i) => { if (p.what !== 'play' && p.what !== 'time') writeParam(d, p, p.options ? ((l) => l[(i * 7) % l.length][0])(p.dynamic?.(d).options ?? p.options) : p.min + ((i * 13) % (p.max - p.min + 1))); });
  for (const m of mix.sendAll.build(d, {})) sim.handle(m);
  for (const p of D.PARAMS) if (p.what !== 'time' && !p.dynamic?.(d).hidden && !(p.what === 'sound' && d[at(p.ch)] === 0)) // (an off channel gets its sound when it is switched on)
    assert.equal(readParam(sim.state.data, p), readParam(d, p), p.key);
});

test('MB-10: translators', () => {
  const d = D.init(); writeParam(d, P.sound1, (8 << 7) | 24); writeParam(d, P.sound10, 40); writeParam(d, P.mode16, 0); writeParam(d, P.pan1, -20);
  const c = mix.toCommon(d); assert.deepEqual(Array.from(mix.fromCommon(c, D.init()).data), Array.from(d));
  assert.equal(c.parts[0].name, 'Ukulele'); assert.equal(c.parts[9].name, 'Brush');
  delete c.extra; const r = mix.fromCommon(c, D.init());
  for (const k of ['sound1', 'sound10', 'mode16', 'pan1', 'volume1']) assert.equal(readParam(r.data, P[k]), readParam(d, P[k]), k);
  c.parts[0].name = 'My Own Sound'; assert.ok(mix.fromCommon(c, D.init()).report.dropped.length);
});
