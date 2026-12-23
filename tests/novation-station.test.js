// Novation A-Station / K-Station: parameters, messages, simulator and translator. The units' own systems are run in
// tests/novation-station-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import kst from '../js/devices/defs/novation-kstation.js';
import ast from '../js/devices/defs/novation-astation.js';
import supernova2 from '../js/devices/defs/novation-supernova2.js';
import { CTL, SIZE, kindOf, sendable, decodeProgram, decodePrograms, initProgram, initGlobal, messages, rxChannel } from '../js/devices/defs/novation-station-common.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';

const ctx = (o = {}) => ({ deviceId: 0x7f, channel: 0, data: {}, loaded: new Set(), ...o });
const obj = (def, key) => def.objects.find((o) => o.key === key);
const param = (def, key, o = 'program') => obj(def, o).params.find((p) => p.key === key);
const M = messages({ model: 0x41, version: [0x11, 0x01] });

test('every bit of the 128 program bytes belongs to one parameter, every byte to one controller', () => {
  assert.equal(CTL.length, SIZE);
  assert.equal(new Set(CTL).size, SIZE);
  for (const def of [kst, ast]) {
    const seen = new Uint8Array(SIZE);
    const keys = new Set();
    for (const p of obj(def, 'program').params) {
      const m = p.bits ? ((1 << p.bits) - 1) << p.shift : 127;
      assert.equal(seen[p.offset] & m, 0, `${p.key} overlaps`);
      seen[p.offset] |= m;
      assert.ok(!keys.has(p.key)); keys.add(p.key);
      assert.ok(obj(def, 'program').layout.some((l) => l.group === p.group), p.group);
    }
    assert.ok(seen.every((v) => v === 127));
  }
  assert.ok(param(ast, 'b7e.3').readOnly, 'the A-Station has no keyboard');
  assert.ok(!param(kst, 'b7e.3').readOnly);
});

test('values as the unit shows them', () => {
  const d = initProgram();
  const shown = (key) => { const p = param(kst, key); return formatParam(p, readParam(d, p)); };
  assert.equal(shown('b05.0'), 'Sawtooth');
  assert.equal(shown('b06.0'), '0');
  assert.equal(shown('b09'), '+2 st', 'bend range');
  assert.equal(shown('b54'), '120 BPM');
  assert.equal(shown('b79.0'), 'Large hall');
  writeParam(d, param(kst, 'b7e.3'), -4);
  assert.equal(d[0x7e], 0x60);
  assert.equal(shown('b7e.3'), '-4');
  assert.deepEqual(paramRange(param(kst, 'b7e.3')), { min: -4, max: 5 });
  assert.equal(param(kst, 'b67').options.length, 20);
  assert.equal(param(kst, 'b49').options.length, 35);
});

test('messages: edit buffer, store, live edits, requests', () => {
  const o = obj(kst, 'program');
  const d = initProgram();
  const m = o.sendAll.build(d, ctx());
  assert.deepEqual(m.slice(0, 13), [0xf0, 0, 0x20, 0x29, 1, 0x41, 0x7f, 0, 0, 0x11, 1, 0, 0]);
  assert.equal(m.length, 142);
  assert.deepEqual([...decodeProgram(m)], [...d]);
  const s = o.slots.store(4, 99, ctx({ deviceId: 3 }), d);
  assert.deepEqual([s[6], s[7], s[8], s[11], s[12]], [3, 1, 1, 4, 99]);
  assert.ok(kst.gapAfter(s) > 0); assert.equal(kst.gapAfter(m), 0);
  assert.deepEqual(o.slots.recall(2, 5, ctx({ channel: 4 })), [[0xb4, 32, 2], [0xc4, 5]]);
  writeParam(d, param(kst, 'b2e'), 33);
  assert.deepEqual(o.sendParam(param(kst, 'b2e'), 33, d, ctx()), [[0xb0, 105, 33]]);
  assert.deepEqual(o.sendParam(param(kst, 'b38'), 0, d, ctx({ channel: 1 })), [[0xb1, 98, 0], [0xb1, 6, 0]]);
  assert.equal(o.sendParam(param(kst, 'b47'), 0, d, ctx()), null);
  assert.equal(kindOf(m.slice(0, -1)), null, 'cut short');
  const back = [...s]; back[8] = 0;
  assert.equal(sendable(back)[8], 1, 'the bank in the message counts');
  const old = [...m]; old[9] = 8; old[10] = 7; old[13 + 0x2b] = 50;
  assert.equal(decodeProgram(old)[0x2b], 0);
  assert.equal(kst.recognise(m), true);
  assert.equal(ast.recognise(m), false);
  assert.equal(supernova2.objects[0].match?.(m) ?? false, false);
});

test('the unit\'s knobs: controllers and NRPN pairs on its transmit channel', () => {
  const o = obj(ast, 'program');
  const g = initGlobal(); g[5] = 2;
  const c = ctx({ data: { global: g }, loaded: new Set(['global']) });
  const d = initProgram();
  assert.equal(o.receive([0xb2, 105, 20], d, c)[0x2e], 20);
  assert.equal(o.receive([0xb0, 105, 20], d, c), null);
  assert.equal(o.receive([0xb2, 98, 11], d, c), null);
  assert.equal(o.receive([0xb2, 6, 77], d, c)[0x2f], 77);
});

test('global settings: NRPN, the receive channel goes out on the old channel', () => {
  const g = initGlobal();
  const c = ctx({ data: { global: g }, loaded: new Set(['global']) });
  const ch = param(kst, 'g4', 'global');
  writeParam(g, ch, 9);
  assert.deepEqual(ch.send(9, c, g), [[0xb0, 98, 32], [0xb0, 6, 9]]);
  assert.equal(rxChannel(c), 9);
  writeParam(g, param(kst, 'g3', 'global'), 0);
  assert.deepEqual(param(kst, 'g3', 'global').send(0, c, g), [[0xb9, 122, 0]]);
  writeParam(g, param(kst, 'start', 'global'), 342);
  assert.deepEqual([g[0], g[1]], [3, 42]);
  assert.equal(param(ast, 'g20', 'global'), undefined);
  assert.ok(param(kst, 'protect', 'global').readOnly);
});

test('demo unit: read, store, pairs, recall, Memory protect', () => {
  for (const def of [kst, ast]) {
    const sim = def.simulate();
    const o = obj(def, 'program');
    const c = ctx();
    const d = initProgram(); d[0x2e] = 11;
    sim.handle(o.slots.store(2, 7, c, d));
    for (const x of o.slots.recall(2, 7, c)) sim.handle(x);
    const [m] = sim.handle(o.request(c));
    assert.ok(o.match(m)); assert.deepEqual([...o.decode(m)], [...d]);
    for (const x of o.sendParam(param(def, 'b38'), 0, Object.assign(Uint8Array.from(d), { [0x38]: 9 }), c)) sim.handle(x);
    assert.equal(sim.state.edit[0x38], 9);
    const step = def.fullDump[53];
    const [pair] = sim.handle(step.bytes(c));
    assert.ok(step.accept(pair));
    assert.equal(decodePrograms(pair)[1][0x2e], 11);
    const items = def.libraryItems([pair]);
    assert.deepEqual(items.map((x) => x.label), ['Program 206', 'Program 207']);
    sim.state.global[2] = 0;
    sim.handle(o.slots.store(1, 0, c, d));
    assert.notDeepEqual([...sim.state.mem[0]], [...d]);
    assert.equal(def.fullDump.length, 201);
    assert.ok(def.fullDump.slice(0, 200).every((x) => x.entry));
  }
});

test('translator: exact within the family, sensible elsewhere', () => {
  const k = obj(kst, 'program');
  const a = obj(ast, 'program');
  const d = initProgram().map((v, i) => (i * 37 + 5) & 127);
  const c = k.toCommon(d);
  assert.deepEqual([...a.fromCommon(c, a.init()).data], [...d]);
  const x = initProgram(); x[0x2e] = 70; x[0x25] = 90; x[0x34] = 90; x[0x3e] = 33; x[8] = 71;
  const plain = k.toCommon(x); delete plain.extra;
  const r = a.fromCommon(plain, a.init());
  for (const b of [0x2e, 0x25, 0x34, 0x3e, 8, 5, 6, 0x7d, 0x40]) assert.equal(r.data[b], x[b], b.toString(16));
  const sq = k.fromCommon({ model: 1, kind: 'patch', voice: { mode: 'mono' }, osc: [{ wave: 'square', coarse: 19, level: 1 }, { wave: 'supersaw', coarse: -12, level: 0.5, sync: true }, { wave: 'noise', level: 0.3 }], filter: { type: 'hpf', slope: 12, cutoff: 0.5, lfo1: 0.5 } }, k.init());
  assert.equal(readParam(sq.data, param(kst, 'b05.0')), 3);
  assert.equal(sq.data[7] - 64 + (readParam(sq.data, param(kst, 'b06.0')) - 1) * 12, 19);
  assert.equal(readParam(sq.data, param(kst, 'b06.6')), 1);
  assert.equal(readParam(sq.data, param(kst, 'b00.5')), 0);
  assert.ok(sq.report.approximated.some((t) => /low pass/.test(t)));
  assert.ok(sq.report.dropped.some((t) => /LFO 1 to cutoff/.test(t)));
  assert.ok([...sq.data].every((v) => v <= 127));
});
