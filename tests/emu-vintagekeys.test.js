// E-mu Vintage Keys: what differs from the Proteus/1 (longer presets, filters, portamento), and the translator between them.
// The checks through the unit's own OS are in emu-vintagekeys-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import keys from '../js/devices/defs/emu-vintagekeys.js';
import one from '../js/devices/defs/emu-proteus1.js';
import { pairsOf, readLayout, CMD } from '../js/devices/defs/emu-proteus-common.js';
import * as P from '../js/devices/defs/emu-proteus-params.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const { isPreset, presetMessage, presetData, message } = keys._codec;
const obj = (def, key) => def.objects.find((o) => o.key === key);
const param = (o, num) => o.params.find((p) => p.num === num);
const ctx = (more) => ({ channel: 0, deviceId: 0, settings: {}, names: {}, data: {}, loaded: new Set(), ...more });

test('presets of 136 values under product number 0A', () => {
  const o = obj(keys, 'preset'), d = o.init(), m = presetMessage(0, 9, d);
  assert.equal(o.size, 272); assert.equal(m.length, 281); assert.equal(m[2], 0x0a); assert.ok(isPreset(m)); assert.deepEqual(presetData(m), d);
  assert.equal(o.sendAll.build(d, ctx()).flatMap(pairsOf).length, 136); assert.ok(!one.recognise(m)); assert.ok(keys.recognise(m));
  writeParam(d, param(o, P.P.pri), 0); P.setWord(d, P.P.pri, 11 * 256 + 4); assert.ok(!keys.recognise(presetMessage(0, 9, d)), 'an Orbit\'s instrument');
  assert.ok(!keys.recognise(message(0, CMD.version, 2, 50, 48, 48)));
});

test('only what counts is shown: filter values, both instruments swapped', () => {
  const o = obj(keys, 'preset'), d = o.init(), hidden = (n) => !!param(o, n).dynamic?.(d, ctx()).hidden;
  assert.ok(!hidden(130) && hidden(131) && hidden(133)); writeParam(d, param(o, 130), 2); assert.ok(!hidden(131) && !hidden(132));
  writeParam(d, param(o, 131), 99); writeParam(d, param(o, 128), 5); let got;
  o.actions[1].run({ data: d, setData: (x) => { got = x; } });
  assert.deepEqual([133, 134, 129, 130, 128].map((n) => P.word(got, n)), [2, 99, 5, 0, 0]); assert.equal(P.word(got, P.P.sec), P.word(d, P.P.pri));
  assert.deepEqual(param(o, 107).options.at(-1), [42, 'PortRtS']); assert.equal(param(o, 38).options[2][1], 'Synth');
});

test('the demo unit; another unit of the same product number is named', async () => {
  const sim = keys.simulate(), l = readLayout(sim.handle(message(0, CMD.askLayout))[0], sim.handle(message(0, CMD.askInstruments))[0]);
  assert.deepEqual(l, keys._model.layout); assert.equal(sim.handle(message(0, CMD.askPreset, 7, 8)).length, 64);
  const api = { ctx: ctx(), g: { client: { request: async () => message(0, CMD.version, 3, 49, 48, 49) } } };
  await assert.rejects(keys.connectTasks[0].run(api), /Planet Phatt/);
});

const SAW = 6 * 256 + keys._model.names[6].indexOf('Sawtooth') + 1;
test('the translator: filter, portamento, and presets of the Proteus/1 both ways', () => {
  const o = obj(keys, 'preset'), q = obj(one, 'preset'), d = o.init(), put = (n, v) => writeParam(d, param(o, n), v);
  P.setPresetName(d, 'Bass'); P.setWord(d, 23, SAW); put(130, 2); put(131, 100); put(132, 6); put(128, 20); put(38, 2); put(80, 64); put(99, 9); put(107, 34); put(81, 0); put(87, 34); put(93, 64);
  const c = o.toCommon(d);
  assert.equal(c.osc[0].wave, 'saw'); assert.equal(c.filter.type, 'lpf'); assert.equal(c.filter.slope, 24); assert.ok(Math.abs(c.filter.cutoff - 100 / 255) < 1e-6 && c.filter.envDepth > 0.4 && c.filter.keyTrack > 0.4); assert.ok(c.voice.portamento.on);
  assert.deepEqual(o.fromCommon(c, o.init()).data, d, 'the same unit: every value');
  const back = o.fromCommon({ ...c, extra: undefined }, o.init()); assert.deepEqual([23, 130, 131, 132, 128].map((n) => P.word(back.data, n)), [SAW, 2, 100, 6, 20]);
  const to1 = q.fromCommon(c, q.init()), w = (n) => P.word(to1.data, n); assert.equal(to1.data.length, 256); assert.equal(w(38), 1); assert.equal(w(107), 0); assert.ok(w(23) > 0 && w(23) < 256);
  assert.ok(to1.report.dropped.some((x) => /Filter/.test(x)) && to1.report.dropped.some((x) => /Portamento/.test(x)));
  for (const p of q.params) { const v = readParam(to1.data, p); assert.ok(p.options ? p.options.some(([x]) => x === v) : v >= p.min && v <= p.max, p.key); }
  const from1 = o.fromCommon(q.toCommon(to1.data), o.init()).data; assert.equal(P.word(from1, 130), 0); assert.ok(P.word(from1, 23) >> 8 === 6); assert.equal(P.presetName(from1), 'Bass');
  const kit = o.fromCommon({ model: 1, kind: 'rhythm', name: 'Kit', notes: [] }, o.init()); assert.equal(P.instrumentName(keys._model.layout, P.word(kit.data, 23)), 'Drum Kit 1');
});
