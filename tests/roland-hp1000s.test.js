// Roland HP-1000S and HP-3500S (docs/devices/roland-hp1000s.md) against the MIDI pages of their manuals.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import small from '../js/devices/defs/roland-hp1000s.js';
import big from '../js/devices/defs/roland-hp3500s.js';
import { data, parse } from '../js/devices/defs/roland-hp1000s-common.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const obj = (def, k) => def.objects.find((o) => o.key === k), par = (o, k) => { const p = o.params.find((x) => x.key === k); assert.ok(p, k); return p; };

test('HP-1000S: messages of the manual', () => {
  const p = obj(small, 'piano'), m = obj(small, 'multi'), cx = { channel: 2 };
  assert.deepEqual(par(p, 'tone').send(0, cx), [[0xc2, 0]]); assert.equal(par(p, 'tone').options.length, 5); assert.deepEqual(par(p, 'chorus').send(64, cx), [[0xb2, 93, 64]]);
  assert.deepEqual(par(m, 'mode').send(127, cx), [[0xf0, 0x41, 0, 0x1a, 0x12, 0, 0, 127, 1, 0xf7]]); assert.deepEqual(par(m, 'p1.reserve').send(8, cx), [data(0x10, 8)]); assert.deepEqual(par(m, 'p2.reserve').send(8, cx), [data(0x1a, 8)]); assert.deepEqual(par(m, 'p5.reserve').send(8, cx), [data(0x1d, 8)]); assert.deepEqual(par(m, 'p5.tone').send(6, cx), [[0xcd, 6]]);
  let d = p.init(); d = p.receive([0xc0, 4], d, {}); assert.equal(readParam(d, par(p, 'tone')), 1); d = p.receive([0xb0, 93, 83], d, {}); assert.equal(readParam(d, par(p, 'chorus')), 64); assert.equal(p.receive([0xc1, 4], d, {}), null);
});

test('HP-1000S: the reserves never go over 32 on the way', () => {
  const m = obj(small, 'multi'), now = { 0x10: 8, 0x1a: 8, 0x1b: 4, 0x1c: 4, 0x1d: 8 }; let d = m.init(); assert.deepEqual(m.sendAll.build(d, {}), []);
  const want = [2, 2, 2, 2, 24]; want.forEach((v, i) => writeParam(d, par(m, `p${i + 1}.reserve`), v)); writeParam(d, par(m, 'mode'), 127);
  const out = m.sendAll.build(d, {}); assert.equal(parse(out[0]).at, 0);
  for (const x of out.map(parse).filter((y) => y?.at)) { now[x.at] = x.v; assert.ok(Object.values(now).reduce((a, b) => a + b) <= 32); } assert.deepEqual(Object.values(now), want);
});

test('HP-3500S: reverb, and what a tone or a reverb type changes', () => {
  const p = obj(big, 'piano'); assert.deepEqual(par(p, 'reverb').send(0x6a, {}), [data(1, 0x6a)]); assert.deepEqual(par(p, 'time').send(0x78, {}), [data(2, 0x78)]); assert.deepEqual(par(p, 'tremolo').send(127, {}), [[0xb0, 92, 127]]);
  let d = p.init(); d = p.receive(data(1, 0x54), d, {}); assert.equal(readParam(d, par(p, 'reverb')), 0x40); d = p.receive(data(2, 0x1f), d, {}); assert.equal(readParam(d, par(p, 'time')), 0x18); assert.equal(p.sendAll.build(d, {}).length, 2);
  d = p.receive(data(1, 0), d, {}); assert.deepEqual(p.sendAll.build(d, {}), [data(1, 0)]); assert.equal(big.recognise(data(1, 0)), true); assert.equal(big.recognise(data(0x1a, 0)), false); assert.equal(parse(data(1, 0).map((v, i) => (i === 7 ? 1 : v))), null);
});
