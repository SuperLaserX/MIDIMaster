// Roland KR-370 (roland-kr370.js): send only. What its OS does with the messages: tests/roland-kr370-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
installFakeDom();
const { default: def, GS, _test: T } = await import('../js/devices/defs/roland-kr370.js');
const { readParam, writeParam } = await import('../js/core/model/memmap.js');

const ctx = { deviceId: 0x10 }, u8 = (x) => Uint8Array.from(x), hex = (x) => Buffer.from(x).toString('hex'), list = (x) => (typeof x[0] === 'number' ? [x] : x);
const obj = (key) => def.objects.find((o) => o.key === key), settle = (ms = 150) => new Promise((r) => setTimeout(r, ms));

test('nothing in the editor asks the unit for data: it takes a request for a write', () => {
  assert.ok(def.objects.every((o) => !o.fetch && !o.request && !o.autoLoad)); assert.deepEqual([def.fullDump, def.requests, def.probe, def.identity], [[], [], undefined, false]);
  const d = Object.fromEntries(def.objects.map((o) => [o.key, o.init()]));
  for (const m of T.everything({ objectData: d, ctx })) assert.equal(m[4], 0x12);
  const sim = def.simulate(); assert.equal(sim.handle(u8([0xf0, 0x41, 0x10, 0x42, 0x11, 0x40, 0, 4, 0, 0, 1, 0x3b, 0xf7])), null); assert.equal(sim.state.gs.system[2], 0);
});

test('whole sends arrive in the demo unit, and files come back', () => {
  let s = 7; const rnd = (n) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return (s >> 8) % n; };
  for (const [key, area] of [['gsParts', 'parts'], ['gsDrums', 'drums'], ['gsSystem', 'system']]) {
    const sim = def.simulate(), o = obj(key), d = o.init();
    for (const p of o.params) if (!p.readOnly && p.group !== 'Voice reserve' && !['Tone', 'Drum part'].includes(p.label) && !/Macro/.test(p.key)) writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1));
    const msgs = list(o.sendAll.build(d, ctx)); for (const m of msgs) sim.handle(u8(m));
    assert.equal(hex(sim.state.gs[area]), hex(d), key); assert.equal(hex(o.fromSyx(msgs.map(u8))), hex(d), key);
  }
});

test('limits and lists of this unit', () => {
  const d = obj('gsSystem').init(), r = GS.SYSTEM.find((p) => p.key === 'reserve1'); for (let b = 0; b < 16; b++) d[0x18 + b] = 0;
  assert.equal(r.dynamic(d).max, 24); d[0x18] = 20; assert.equal(r.dynamic(d).max, 8);
  assert.equal(GS.toneName(112, 0), 'SPIANO1'); assert.equal(GS.toneName(3, 4), null); assert.deepEqual(GS.KIT_OPTIONS.slice(-2), [[96, '097 DRUM D'], [104, '105 DRUM V']]);
  assert.equal(GS.PARTS.find((p) => p.label === 'CC1 controller').max, 95); assert.equal(GS.PARTS.find((p) => p.label === 'Pitch bend: Pitch').min, 64);
});

test('the pages follow a kit choice and a GS reset; Send everything sends all three', async () => {
  const { GenericContext } = await import('../js/devices/generic/module.js'), { objectApi } = await import('../js/devices/generic/objects.js'), errors = [];
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; }, settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 3000 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } }, library: { put: async () => {} }, setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: 'roland-kr370', maker: 'Roland', model: 'KR-370', sysex: '41' }, def);
  g.client.setSettings({ minGap: 1 }); await g.connect(); await settle(); def.status(g); await settle();
  const api = (key) => objectApi(g, obj(key), { confirm: async () => true, toast() {} }), sim = g.transport.sim;
  assert.deepEqual(errors, []); for (const o of def.objects) assert.equal(hex(g.objectData[o.key]), hex(o.init()), o.key);
  const tone = GS.PARTS.find((p) => p.block === 0 && !p.a && p.mid === 0x10), d = u8(g.objectData.gsParts); api('gsParts').send(obj('gsParts').sendParam(tone, 104, d, ctx)); writeParam(d, tone, 104); g.setObjectData('gsParts', d); await settle();
  assert.equal(hex(g.objectData.gsDrums.subarray(0, 908)), hex(GS.kitValues(104))); assert.equal(hex(sim.state.gs.drums), hex(g.objectData.gsDrums));
  const level = GS.DRUMS.find((p) => p.note === 40 && p.k === 1), x = u8(g.objectData.gsDrums); writeParam(x, level, 5); g.setObjectData('gsDrums', x);
  const actions = obj('gsParts').actions; sim.state.gs.reset(); await actions.find((a) => a.label === 'Send everything').run(api('gsParts')); await settle(600);
  assert.equal(hex(sim.state.gs.parts), hex(d)); assert.equal(readParam(sim.state.gs.drums, level), 5); assert.equal(hex(sim.state.gs.drums), hex(x));
  // a bare GS reset leaves map 2, which no part plays; the button sets it back too
  const y = u8(g.objectData.gsDrums); y[908 + 40] ^= 1; g.setObjectData('gsDrums', y); api('gsDrums').send(obj('gsDrums').sendAll.build(y, ctx)); await settle(400); api('gsParts').send(GS.reset(ctx)); await settle();
  for (const now of [g.objectData.gsDrums, sim.state.gs.drums]) assert.equal(hex(now.subarray(908)), hex(y.subarray(908))); assert.notEqual(hex(y), hex(obj('gsDrums').init()));
  await actions.find((a) => a.label === 'GS reset').run(api('gsParts')); await settle(); for (const o of def.objects) assert.equal(hex(g.objectData[o.key]), hex(o.init()), o.key); assert.equal(hex(sim.state.gs.drums), hex(obj('gsDrums').init()));
  g.disconnect?.();
});
