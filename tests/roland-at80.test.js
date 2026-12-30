// Roland Atelier AT-80 / AT-90: the GS sound source behind MIDI IN, send only, from its manual (p. 69-87).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
installFakeDom();
const { default: def, GS, startMessages } = await import('../js/devices/defs/roland-at80.js'), { SC: SC50 } = await import('../js/devices/defs/roland-sc50.js');
const { writeParam } = await import('../js/core/model/memmap.js');
const ctx = { deviceId: 0x10 }, u8 = (x) => Uint8Array.from(x), hex = (x) => Buffer.from(x).toString('hex'), list = (x) => (typeof x[0] === 'number' ? [x] : x), obj = (key) => def.objects.find((o) => o.key === key);
const part = (block, a) => GS.PARTS.find((p) => p.mid === 0x10 && p.block === block && p.a === a).wire;
const AREAS = [['gsParts', 'parts'], ['gsDrums', 'drums'], ['gsSystem', 'system']];

test('AT-80: the example of the manual: reverb macro Room 3', () => {
  const o = obj('gsSystem'), macro = GS.SYSTEM.find((p) => p.key === 'revMacro'), d = o.init(); writeParam(d, macro, 2);
  assert.ok(list(o.sendParam(macro, 2, d, ctx)).some((m) => hex(m) === 'f04110421240013002' + '0df7'));
});

test('AT-80: starting values of the address map', () => {
  const parts = obj('gsParts').init(), system = obj('gsSystem').init();
  assert.deepEqual([part(0, 0x15).get(parts)[0], part(9, 0x15).get(parts)[0], part(1, 0x15).get(parts)[0]], [1, 2, 0]);
  assert.deepEqual([part(0, 0x22).get(parts)[0], part(9, 0x22).get(parts)[0], part(9, 0x14).get(parts)[0], part(0, 0x14).get(parts)[0]], [40, 41, 1, 0]);
  const at = (key) => system[GS.SYSTEM.find((p) => p.key === key).offset];
  assert.equal(String.fromCharCode(...system.slice(8, 24)).trim(), '', 'no name of another unit');
  assert.deepEqual([at('revMacro'), at('revLevel'), at('choMacro'), at('reserve1')], [4, 43, 2, 6]);
});

test('AT-80: whole sends arrive in the demo unit; the lists are the SC-50\'s; nothing is ever asked', () => {
  let s = 5; const rnd = (n) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return (s >> 8) % n; };
  for (const [key, area] of AREAS) {
    const sim = def.simulate(), o = obj(key), d = o.init();
    for (const p of o.params) if (!p.readOnly && !p.hidden && p.group !== 'Voice reserve' && !['Tone', 'Drum part'].includes(p.label) && !/Macro/.test(p.key)) writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1));
    const msgs = list(o.sendAll.build(d, ctx)); for (const m of msgs) { assert.ok(m.length <= 138); sim.handle(u8(m)); }
    assert.equal(hex(sim.state.gs[area]), hex(d), key); assert.equal(hex(o.fromSyx(msgs.map(u8))), hex(d), key);
  }
  assert.deepEqual(GS.TONE_OPTIONS, SC50.GS.TONE_OPTIONS); assert.deepEqual(GS.KIT_OPTIONS, SC50.GS.KIT_OPTIONS);
  assert.ok(def.objects.every((o) => !o.fetch && !o.request && !o.autoLoad)); assert.deepEqual([def.fullDump, def.requests, def.fromDocs], [[], [], true]);
});

test('AT-80: after the GS reset button the unit and the pages agree', async () => {
  const { GenericContext } = await import('../js/devices/generic/module.js'), { objectApi } = await import('../js/devices/generic/objects.js'), errors = [], settle = (ms) => new Promise((r) => setTimeout(r, ms));
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; }, settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 3000 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } }, library: { put: async () => {} }, setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: 'roland-at80', maker: 'Roland', model: 'Atelier AT-80 / AT-90', sysex: '41' }, def); g.client.setSettings({ minGap: 1 }); await g.connect(); await settle(150); def.status(g);
  const api = objectApi(g, obj('gsParts'), { confirm: async () => true, toast() {} }), sim = g.transport.sim;
  await obj('gsParts').actions.find((a) => a.label === 'GS reset').run(api); await settle(400);
  for (const [key, area] of AREAS) { assert.equal(hex(g.objectData[key]), hex(obj(key).init()), `page ${key}`); assert.equal(hex(sim.state.gs[area]), hex(obj(key).init()), `unit ${key}`); }
  assert.equal(startMessages(ctx).length, 3); assert.deepEqual(errors, []); g.disconnect?.();
});
