// Jomox JazBase: what it has beyond the AirBase 99 (tests/jomox-airbase99.test.js covers the shared code): the sample
// starts, telling the two apart, kits going from one to the other. The OS itself runs in tests/jomox-jazbase-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { _test } from '../js/devices/defs/jomox-jazbase.js';
import air from '../js/devices/defs/jomox-airbase99.js';
import * as P from '../js/devices/defs/jomox-jazbase-params.js';
import * as A from '../js/devices/defs/jomox-airbase99-params.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { step } from './helpers/random.js';

const { kit, stateOf } = _test;
const newCtx = (o = {}) => ({ channel: 0, data: {}, names: {}, ...o });
const memory = () => def.simulate().state.mem.slice();
const withMemory = () => { const ctx = newCtx(); _test.take(stateOf(ctx), P.dumpOf(ctx, memory())); return ctx; };
const key = (k) => kit.params.find((p) => p.key === k);
let seed = 5; const rnd = (n) => { seed = step(seed); return (seed >> 8) % n; };

test('every byte of a kit has its parameter and its place on a page', () => {
  assert.equal(P.SIZE, 87); assert.equal(kit.params.length, air.objects[0].params.length + 5);
  for (let i = 82; i < 87; i++) assert.equal(kit.params.filter((p) => p.offset === i).length, 1);
  const groups = new Set(P.LAYOUT.map((l) => l.group)); for (const p of kit.params) assert.ok(groups.has(p.group), p.key);
  assert.equal(new Set(kit.params.map((p) => p.key)).size, kit.params.length);
  assert.deepEqual(key('cp.sample').options.map(([, l]) => l), ['SP0', 'SP1', 'SP2', 'SP3']);
});

test('live edits: each controller sets on the simulator what the page shows', () => {
  const sim = def.simulate(), ctx = newCtx(), d = Uint8Array.from(sim.state.edit);
  for (const p of kit.params) {
    if (!p.cc) continue;
    const { min, max } = paramRange(p), v = p.options ? p.options[rnd(p.options.length)][0] : min + rnd(max - min + 1);
    writeParam(d, p, v); sim.handle(p.send(v, ctx, d)); assert.ok(Math.abs(readParam(sim.state.edit, p) - v) <= (p.max > 63 ? 1 : 0), `${p.key} ${v}`);
  }
  assert.deepEqual(key('rd.start').send(200, ctx, d), [0xb0, 39, 100]); assert.equal(formatParam(key('hh.start'), 200), '200');
});

test('Store: sample starts go with their sounds, those stored already are left out', () => {
  const ctx = withMemory(), st = stateOf(ctx), sim = def.simulate(), d = P.kitFrom(st.mem, 0, 3);
  ctx.data.kit = d; writeParam(d, key('rm.start'), 77);
  const out = kit.slots.store(0, 5, ctx, Uint8Array.from(d)); assert.equal(out.length, 14); for (const m of out) sim.handle(m);
  assert.deepEqual([...P.kitFrom(sim.state.mem, 0, 5).slice(19)], [...d.slice(19)]); assert.deepEqual([...sim.state.edit], [...P.kitFrom(st.mem, 0, 5)]);
  assert.equal(sim.state.mem[0x78e0 + 512 + 5], 77);
  const bare = kit.slots.store(0, 6, newCtx(), Uint8Array.from(d)); assert.equal(bare.length, 18, 'nothing read yet: all of them');
  assert.match(def.describe(bare.find((m) => P.parse(m).at === 0x78e0 + 512 + 6)), /JazBase write: Rims 006 sample start/);
  assert.match(def.sendQuestion(kit.toSyx(d)).text, /^This replaces Bank000 KitNo\d+ and its sounds in the JazBase/);
  assert.deepEqual(kit.fromSyx(kit.toSyx(d)), d);
});

test('a stored sound chosen by number brings its sample start', () => {
  const ctx = withMemory(), st = stateOf(ctx), d = P.kitFrom(st.mem, 0, 1), p = key('hh.no');
  writeParam(d, p, 8); const out = p.send(8, ctx, d); assert.equal(d[82], 64); assert.ok(out.some((m) => m[1] === 35 && m[2] === 32));
});

test('a saved memory goes back with its sample starts', () => {
  const mem = memory(); for (let i = 0; i < P.START_AREA + 1280; i++) mem[i] = rnd(256);
  const sim = def.simulate(); for (const m of def.rewriteOnSend(P.dumpOf({}, mem), newCtx())) { assert.ok(m.length < 5000); sim.handle(m); }
  assert.deepEqual(sim.state.mem.slice(P.KIT_AREA, P.START_AREA + 1280), mem.slice(P.KIT_AREA, P.START_AREA + 1280));
});

test('the two units: their messages are alike, only sample starts tell them apart', () => {
  const dump = P.dumpOf({}, memory()), plain = memory(); plain.fill(0, P.START_AREA, P.START_AREA + 1280);
  assert.ok(def.recognise(dump) && air.recognise(dump)); assert.equal(def.prefer([dump]), 2); assert.equal(def.prefer([P.dumpOf({}, plain)]), 1);
  plain.fill(9, P.START_AREA, P.START_AREA + 1280); assert.equal(def.prefer([P.dumpOf({}, plain)]), 1); assert.equal(air.prefer, undefined);
  // a kit from one to the other and back
  const d = P.kitFrom(memory(), 0, 4); assert.ok(d[82]);
  const same = kit.fromCommon(kit.toCommon(d), null); assert.deepEqual(same.data, d);
  const there = air.objects[0].fromCommon(kit.toCommon(d), null); assert.equal(there.data.length, A.SIZE); assert.deepEqual(there.data, d.slice(0, 82)); assert.match(there.report.dropped.join(), /Sample start/);
  const back = kit.fromCommon(air.objects[0].toCommon(there.data), null); assert.deepEqual(back.data.slice(0, 82), d.slice(0, 82)); assert.deepEqual([...back.data.slice(82)], [0, 0, 0, 0, 0]);
});
