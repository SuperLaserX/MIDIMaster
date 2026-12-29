// Yamaha PSR-6700 (docs/devices/yamaha-psr-6700.md) against the MIDI data format of its manual, printed pages 218-221.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { isDump, panel, partOf } from '../js/devices/defs/yamaha-psr-6700.js';
import { readParam } from '../js/core/model/memmap.js';

const [main, fx] = def.objects, par = (o, k) => { const p = o.params.find((x) => x.key === k); assert.ok(p, k); return p; }, set = (o, d, k, v) => { const n = Uint8Array.from(d); par(o, k).set(n, v); return n; };

test('panel messages of the tables', () => {
  const cx = { deviceId: 2, channel: 1 }, body = (k, v) => par(main, k).send(v, cx).map((m) => { assert.deepEqual([...m.slice(0, 4), m.at(-1)], [0xf0, 0x43, 0x76, 4, 0xf7]); return m.slice(4, -1); })[0];
  for (const [k, v, want] of [['style', 43, [2, 0, 43]], ['abc', 2, [2, 1, 2]], ['orch', 7, [2, 0x0b, 7]], ['velocity', 1, [2, 0x0d, 5]], ['velocity', 0, [2, 0x0d, 4]], ['panelReg', 15, [2, 0x11, 15]], ['pads', 3, [2, 0x12, 3]], ['break', 1, [2, 0x12, 7]], ['chord1', 9, [2, 0x17, 9]], ['bassVolume', 9, [2, 0x18, 9]], ['rhythmVolume', 9, [2, 0x19, 9]], ['volume2', 9, [2, 0x1c, 9]], ['chord2', 9, [2, 0x1d, 9]], ['pedal', 9, [2, 0x1e, 9]], ['harmony', 16, [2, 0x20, 16]], ['kbdPerc', 1, [2, 0x21, 1]], ['voiceReg', 9, [2, 0x23, 9]], ['ia', 1, [2, 0x24, 1]], ['part', 5, [2, 0x24, 5]], ['solo', 1, [2, 0x24, 7]], ['repeat', 1, [2, 0x26, 1]], ['track', 7, [2, 0x27, 7]], ['hold', 1, [2, 0x28, 1]],
    ['tempo', 280, [0x12, 0, 2, 24]], ['orch2', 99, [0x12, 2, 0, 99]], ['orch2', 105, [0x12, 2, 1, 5]], ['bass', 100, [0x12, 3, 1, 0]]]) assert.deepEqual(body(k, v), want, k);
  assert.deepEqual(par(main, 'orch1').send(142, cx), [[0xb1, 0, 0], [0xb1, 32, 1], [0xc1, 42]]); assert.deepEqual(par(main, 'volume1').send(5, cx), [[0xb1, 7, 5]]);
});

test('what comes in: each value finds its own row', () => {
  const cx = { channel: 0 }; let d = main.init(); const take = (raw) => { const n = main.receive(raw, d, cx); assert.ok(n); d = n; }, val = (k) => readParam(d, par(main, k));
  for (const v of [1, 4, 6]) take(panel({}, 0, 0x24, v)); assert.deepEqual([val('ia'), val('part'), val('solo')], [1, 4, 0]); take(panel({ deviceId: 5 }, 0, 0x12, 2)); take(panel({}, 0, 0x12, 7)); assert.deepEqual([val('pads'), val('break')], [2, 1]); take(panel({}, 1, 0, 1, 2)); assert.equal(val('tempo'), 130);
  assert.equal(main.receive([0xb0, 32, 1], d, cx), null); take([0xc0, 12]); assert.equal(val('orch1'), 112); assert.equal(main.receive(panel({}, 0, 0x26, 12), d, cx), null); assert.equal(main.receive(panel({}, 0, 0, 44), d, cx), null);
  take(panel({}, 0, 0x11, 3)); assert.equal(val('panelReg'), 3); assert.equal(main.sendAll.build(d, cx).length, 1);
});

test('effects: type and depth in one message', () => {
  let d = fx.init(); assert.deepEqual(par(fx, 'orchR.type').send(2, {}, d), []); d = set(fx, d, 'orchR.type', 2); const out = par(fx, 'orchR.depth').send(7, {}, d); assert.deepEqual(out, [[0xf0, 0x43, 0x76, 4, 0x20, 0, 2, 2, 7, 0xf7]]); d = set(fx, d, 'orchR.depth', 7); assert.deepEqual(fx.sendAll.build(d, {}), out);
  const n = fx.receive(panel({}, 2, 1, 1, 7, 3), fx.init()); assert.deepEqual([readParam(n, par(fx, 'orchE.type')), readParam(n, par(fx, 'orchE.depth'))], [7, 3]); assert.equal(fx.receive(panel({}, 2, 1, 1, 8, 3), n), null); assert.equal(par(fx, 'orchR.type').options[4][1], '5 Reverb: Club'); assert.equal(par(fx, 'orchR.type').options.length, 25);
});

test('dumps', () => {
  const sim = def.simulate(), s = def.fullDump[0], got = sim.handle(s.bytes({})); assert.equal(got.length, 30); assert.ok(got.every(s.accept)); assert.ok(s.expect(got)); assert.equal(s.expect(got.slice(0, 29)), false);
  assert.equal(partOf(got[4]), 'Custom voices'); assert.equal(partOf(got[5]), 'Custom accompaniment, part 1'); assert.equal(partOf(got[12]), 'Custom accompaniment, part 8'); assert.equal(partOf(got[13]), 'Sequencer, part 1'); assert.equal(partOf(got[29]), 'Sequencer, part 17');
  assert.equal(def.libraryItems(got).length, 7); assert.ok(isDump(sim.handle([0xf0, 0x43, 0x20, 0x7c, 0xf7])[0])); assert.match(def.sendQuestion(got.slice(4, 6)), /Custom voices, Custom accompaniment/);
});
