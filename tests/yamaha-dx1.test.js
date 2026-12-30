// Yamaha DX1: the performance with the after touch of single keys, the memories, the voices, the demo unit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { perfParams, initPerf } from '../js/devices/defs/yamaha-dx1.js';
import { bulk, parseBulk } from '../js/devices/defs/yamaha-dx-sysex.js';
import { packFn94, unpackFn94, FMEM_KEY } from '../js/devices/defs/yamaha-dx-fn94.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';

const [voice, perf] = def.objects, u8 = (m) => Uint8Array.from(m), ctx = { channel: 0, data: {}, loaded: new Set() };

test('DX1: every byte of the performance has a setting, and every value a text', () => {
  const ps = perfParams(), bytes = new Set(ps.map((p) => p.offset)); assert.equal(bytes.size, 94); assert.ok(ps.every((p) => !p.readOnly && p.label && !/DX5|DX1 byte|undefined/.test(`${p.label} ${p.help ?? ''}`)));
  const at = (l) => ps.filter((p) => p.label === l).map((p) => [p.offset, p.max]);
  assert.deepEqual([at('Total sensitivity'), at('Operator 1 depth'), at('Operator 6 depth'), at('Decay rate'), at('Release rate')], [[[17, 15], [47, 15]], [[18, 15], [48, 15]], [[23, 15], [53, 15]], [[24, 99], [54, 99]], [[25, 99], [55, 99]]]);
  for (const p of ps.filter((x) => !x.hidden)) for (const v of p.options ? p.options.map(([x]) => x) : [p.min, p.max]) { const d = initPerf(); writeParam(d, p, v); assert.equal(readParam(d, p), v, p.label); assert.ok(!/undefined|NaN/.test(formatParam({ ...p, ...p.dynamic?.(d) }, v))); }
});

test('DX1: performances and memories out and back', () => {
  const d = perf.setName(initPerf(), 'PIANO AND STRINGS'); for (const [o, v] of [[17, 15], [18, 1], [19, 9], [20, 3], [21, 12], [22, 5], [23, 14], [24, 50], [25, 98]]) d[o] = d[o + 30] = v;
  assert.deepEqual(unpackFn94(packFn94(d)), d, 'the packed form holds them all');
  const m = u8(perf.sendAll.build(d, ctx)); assert.deepEqual([...m.slice(0, 6)], [0xf0, 0x43, 0, 1, 0, 94]); assert.deepEqual(perf.receive(m, initPerf(), ctx), d); assert.deepEqual(perf.fromSyx([m]), d); assert.equal(perf.name(d), 'PIANO AND STRINGS');
  const mem = new Uint8Array(4096); for (let i = 0; i < 64; i++) mem.set(packFn94(d), 64 * i); const b = u8(bulk(0, 2, mem));
  assert.deepEqual(perf.receive(b, d, ctx), d); assert.ok(ctx.data[FMEM_KEY]); assert.ok(perf.slots.writable(0, ctx)); assert.equal(perf.slots.names(0, ctx)[63], 'PIANO AND STRINGS');
  const e = perf.setName(d, 'NEW'), out = perf.slots.store(0, 5, ctx, e); assert.equal(out.length, 1); assert.equal(perf.name(unpackFn94(parseBulk(u8(out[0])).data.subarray(320, 384))), 'NEW');
  assert.equal(def.libraryItems([b, m]).length, 65); assert.deepEqual(def.requests, []);
});

test('DX1: voices, the wait for a dump, the translator, the demo unit', async () => {
  const v = voice.init(), m = voice.sendAll.build(v, ctx).flat(Infinity); assert.deepEqual(m.slice(0, 6), [0xf0, 0x43, 0, 0, 1, 27]);
  const c = perf.toCommon(initPerf()); assert.equal(c.extra.model, 'DX1'); assert.equal(c.parts[0].level, 1); assert.deepEqual(perf.fromCommon(JSON.parse(JSON.stringify(c))).data, initPerf());
  const mem = u8(bulk(0, 2, new Uint8Array(4096))); let hear; const g = { objectData: {}, loadedKeys: new Set(), entry: { model: 'DX1' }, client: { on: (_e, f) => { hear = f; return () => {}; } } }, api = { g, ctx, data: initPerf(), toast() {}, setData() {} };
  const run = perf.actions.find((a) => /Get 64/.test(a.label)).run(api); hear(null, mem); await run; assert.equal(g.objectData[FMEM_KEY].length, 4096);
  assert.ok(voice.actions.some((a) => a.label === 'Get 32 voices')); assert.ok(!/button 8/.test(JSON.stringify(voice.actions)));
  const sim = def.simulate(); assert.deepEqual(sim.handle(u8([0xf0, 0x43, 0x20, 1, 0xf7])), []);
});
