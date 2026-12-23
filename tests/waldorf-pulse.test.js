// Waldorf Pulse / Pulse Plus: messages, program form, simulator and translator. The units' own OS is run in
// tests/waldorf-pulse-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import pulse from '../js/devices/defs/waldorf-pulse.js';
import plus from '../js/devices/defs/waldorf-pulse-plus.js';
import { decodeProgram, sendable, kindOf, sum7, channelIn, channelOut, rxChannel, barSteps, memoryForm, initProgram, DATA, SIZE, _test } from '../js/devices/defs/waldorf-pulse-common.js';
import { writeParam, readParam, paramRange, clampParam } from '../js/core/model/memmap.js';

const ctx = (o = {}) => ({ deviceId: 0x7f, channel: 0, data: {}, loaded: new Set(), ...o });
const { at } = _test;
const program = (def) => def.objects[0];

test('every program byte belongs to one parameter; every controller to one value', () => {
  for (const def of [pulse, plus]) {
    const ps = program(def).params;
    const offs = ps.map((p) => p.offset).sort((a, b) => a - b);
    assert.deepEqual(offs, Array.from({ length: SIZE }, (_, i) => i));
    const ccs = ps.filter((p) => p.cc != null).map((p) => p.cc);
    assert.equal(new Set(ccs).size, ccs.length);
    assert.equal(ccs.length, def === plus ? 68 : 65);
    const groups = new Set(program(def).layout.map((l) => l.group));
    for (const p of ps) assert.ok(groups.has(p.group), `${p.group} is laid out`);
  }
});

test('messages: program, store, requests, live edits', () => {
  const o = program(plus);
  const d = initProgram(); d[DATA] = 4;
  const m = o.sendAll.build(d, ctx());
  assert.equal(m.length, 77);
  assert.deepEqual(m.slice(0, 6), [0xf0, 0x3e, 0x0b, 0x7f, 0x00, 4]);
  assert.equal(m[75], sum7([...d.slice(0, DATA)]));
  assert.equal(kindOf(m), 0);
  assert.deepEqual([...decodeProgram(m)], [...d]);
  m[20] ^= 1; assert.equal(kindOf(m), null, 'a damaged message is not taken');
  assert.deepEqual(o.request(ctx({ deviceId: 5 })), [0xf0, 0x3e, 0x0b, 5, 0x40, 0x7f, 0xf7]);
  assert.deepEqual(o.slots.recall(1, 2, ctx({ channel: 3 })), [0xc3, 42]);
  d[at(7)] = 65; d[at(24)] = 15;
  const s = o.slots.store(0, 39, ctx(), d);
  assert.deepEqual([s[4], s[5], s[7], s[24]], [1, 39, 64, 7], 'stored in the memory\'s form');
  assert.ok(plus.gapAfter(s) >= 1200); assert.equal(plus.gapAfter(m), 0);
  const cut = o.params.find((p) => p.key === 'b61');
  writeParam(d, cut, 33);
  assert.deepEqual(o.sendParam(cut, 33, d, ctx({ channel: 2 })), [0xb2, 50, 33]);
  const tune = o.params.find((p) => p.key === 'b11'); writeParam(d, tune, 33);
  assert.deepEqual(o.sendParam(tune, 33, d, ctx()), [0xb0, 37, 66]);
  const ext = program(pulse).params.find((p) => p.key === 'b71');
  assert.equal(program(pulse).sendParam(ext, 1, d, ctx())[4], 0, 'the Pulse has no controller for it: the whole program goes');
});

test('Hold in a memory dump: the tune\'s lowest bit decides', () => {
  const o = program(plus);
  const make = (tuneBit, arp) => { const d = initProgram(); d[at(7)] = 64 | tuneBit; d[at(56)] = arp; const x = [...d.slice(0, DATA)]; return [0xf0, 0x3e, 0x0b, 0x7f, 1, 3, ...x, sum7(x), 0xf7]; };
  for (const [bit, arp, want] of [[1, 2, 2], [1, 3, 2], [0, 2, 0], [0, 3, 1], [0, 1, 1], [0, 0, 0]]) {
    const m = make(bit, arp);
    const d = decodeProgram(m);
    assert.deepEqual([d[at(7)], d[at(56)]], [64, want]);
    const back = sendable(m);
    assert.equal(kindOf(back), 1);
    assert.deepEqual([...decodeProgramRaw(back)], [64, want]);
  }
  assert.equal(o.fromSyx([make(1, 2)])[at(56)], 2);
  function decodeProgramRaw(m) { return [m[6 + at(7)], m[6 + at(56)]]; }
});

test('channels: the arpeggio out ones travel 17 higher; the unit\'s channel is used', () => {
  for (let v = 0; v < 34; v++) assert.equal(channelIn(channelOut(v)), v);
  assert.deepEqual([0, 16, 17, 18, 33].map(channelOut), [0, 16, 34, 35, 50]);
  const g = plus.objects.find((o) => o.key === 'global');
  const m = g.toSyx(Uint8Array.of(1, 64, 4, 20, 0), ctx());
  assert.equal(m[8], 37); assert.equal(g.fromSyx([m])[3], 20);
  const c = (v) => rxChannel(ctx({ channel: 9, data: { global: Uint8Array.of(0, 64, 4, v, 0) }, loaded: new Set(['global']) }));
  assert.deepEqual([c(0), c(5), c(17), c(20)], [9, 4, 9, 2]);
  assert.equal(rxChannel(ctx({ channel: 9 })), 9);
});

test('receive: knob controllers and dumps move the editor, others do not', () => {
  const o = program(plus);
  const d = initProgram();
  assert.equal(o.receive([0xb0, 50, 12], d, ctx())[at(61)], 12);
  assert.equal(o.receive([0xb1, 50, 12], d, ctx()), null);
  assert.equal(o.receive([0xb0, 1, 12], d, ctx()), null);
  assert.equal(o.receive(o.sendAll.build(d, ctx()), d, ctx()).length, SIZE);
});

test('simulator: read, edit, store, settings and a complete dump sent back', async () => {
  for (const def of [pulse, plus]) {
    const sim = def.simulate();
    const o = program(def);
    const api = { ctx: ctx(), send: (m) => sim.handle(m), request: async (b, match, dec) => { const r = sim.handle(b).find(match); assert.ok(r); return dec(r); } };
    const d = o.decode(sim.handle(o.request(ctx()))[0]);
    for (const p of o.params.filter((x) => !x.readOnly)) {
      const { min, max } = paramRange(p);
      for (const v of [min, max, (min + max) >> 1]) { if (writeParam(d, p, v)) sim.handle(o.sendParam(p, readParam(d, p), d, ctx())); }
    }
    assert.deepEqual([...o.decode(sim.handle(o.request(ctx()))[0])], [...d]);
    sim.handle(o.slots.store(0, 12, ctx(), d));
    const back = await o.slots.fetch(api, 0, 12);
    assert.deepEqual([...back.slice(0, DATA)], [...memoryForm(d).slice(0, DATA)]);
    assert.equal(back[DATA], 12);
    const results = [];
    for (const s of def.fullDump) { const r = def.requests.find((x) => x.label === s.request); const m = sim.handle((s.bytes || r.bytes)(ctx())); assert.ok(m.every((x) => s.accept(x)) && m.length === 1, s.label || s.request); results.push({ messages: m, count: 1 }); }
    assert.equal(results.length, def === plus ? 43 : 42);
    await def.afterFullDump({ results });
    const items = def.libraryItems(results.flatMap((r) => r.messages));
    assert.equal(items.filter((i) => i.object === 'program').length, 40);
    const two = def.simulate();
    for (const i of items) for (const m of i.msgs) two.handle(m);
    assert.deepEqual(two.state.mem.slice(0, 40).map((x) => [...x.slice(0, DATA)]), sim.state.mem.slice(0, 40).map((x) => [...x.slice(0, DATA)]));
  }
});

test('translator: a family program comes back exactly; through the shared model the main values stay', () => {
  const a = program(pulse); const b = program(plus);
  let s = 7; const rnd = (n) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return (s >> 8) % n; };
  for (let i = 0; i < 50; i++) {
    const d = initProgram();
    for (const p of a.params) if (!p.readOnly) { const { min, max } = paramRange(p); writeParam(d, p, min + rnd(max - min + 1)); }
    const c = JSON.parse(JSON.stringify(a.toCommon(d)));
    assert.deepEqual([...b.fromCommon(c, b.init()).data.slice(0, DATA)], [...d.slice(0, DATA)]);
    delete c.extra;
    const r = b.fromCommon(c, b.init());
    for (const p of b.params) assert.equal(readParam(r.data, p), clampParam(p, readParam(r.data, p)), p.key);
    // oscillators that are off are left out, so the order holds only when all three sound
    if ([19, 20, 21].every((x) => d[at(x)]) && d[at(18)] !== 3 && d[at(12)] !== 3 && d[at(8)] !== 3) for (const x of [6, 8, 10, 12, 16, 18, 19, 20, 21, 9, 13]) assert.equal(r.data[at(x)], d[at(x)], `byte ${x}`);
    for (const x of [22, 23, 24, 25, 26, 27, 28, 29, 30, 33, 34, 35, 36, 41, 43, 61, 67, 68]) {
      if (x === 24 && d[at(24)] > 4) continue; // clocked shapes become free ones
      assert.equal(r.data[at(x)], d[at(x)], `byte ${x}`);
    }
  }
  const r = b.fromCommon({ model: 1, voice: { mode: 'poly' }, osc: [{ wave: 'square' }, { wave: 'supersaw', coarse: 12, fine: 25 }, { wave: 'noise', level: 0.5 }], pitch: { lfo1: 0.2, lfo2: 0.1 }, filter: { cutoff: 0.5, lfo1: 0.3 }, effects: { delay: { type: 'delay', level: 1 } } }, b.init());
  assert.deepEqual([r.data[at(8)], r.data[at(9)], r.data[at(12)], r.data[at(10)], r.data[at(11)], r.data[at(22)], r.data[at(21)]], [0, 127, 1, 76, 96, 64, 0]);
  assert.ok(r.report.approximated.some((x) => /mono/.test(x)) && r.report.dropped.some((x) => /delay/i.test(x)));
  assert.ok(r.choices.length >= 1);
});

test('rhythms: each fills one 4/4 bar', () => {
  for (let c = 0; c < 32; c++) assert.equal(barSteps(c).reduce((a, [, n]) => a + n, 0), 96, `clock ${c}`);
});
