// Roland MT-120 (send only) and SD-35 (read and written): the GS sound part of two song players (roland-sc-players.js). What their main
// programs do with the messages: tests/roland-players-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
installFakeDom();
const MT = await import('../js/devices/defs/roland-mt120.js'), SD = await import('../js/devices/defs/roland-sd35.js'), { SC: SC50 } = await import('../js/devices/defs/roland-sc50.js');
const { writeParam } = await import('../js/core/model/memmap.js'), { parseDt1 } = await import('../js/core/midi/roland.js');

const ctx = { deviceId: 0x10 }, u8 = (x) => Uint8Array.from(x), hex = (x) => Buffer.from(x).toString('hex'), list = (x) => (typeof x[0] === 'number' ? [x] : x);
const obj = (def, key) => def.objects.find((o) => o.key === key), settle = (ms = 150) => new Promise((r) => setTimeout(r, ms));
const connect = async (id, model, def) => {
  const { GenericContext } = await import('../js/devices/generic/module.js'), { objectApi } = await import('../js/devices/generic/objects.js'), errors = [];
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; }, settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 3000 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } }, library: { put: async () => {} }, setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id, maker: 'Roland', model, sysex: '41' }, def); g.client.setSettings({ minGap: 1 }); await g.connect(); await settle();
  return { g, errors, api: (key) => objectApi(g, obj(def, key), { confirm: async () => true, toast() {} }) };
};

for (const [name, { default: def }] of [['MT-120', MT], ['SD-35', SD]]) {
  test(`${name}: whole sends arrive in the demo unit, and files come back`, () => {
    let s = 7; const rnd = (n) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return (s >> 8) % n; };
    for (const [key, area] of [['gsParts', 'parts'], ['gsDrums', 'drums'], ['gsSystem', 'system']]) {
      const sim = def.simulate(), o = obj(def, key), d = o.init();
      for (const p of o.params) if (!p.readOnly && !p.hidden && p.group !== 'Voice reserve' && !['Tone', 'Drum part'].includes(p.label) && !/Macro/.test(p.key)) writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1));
      const msgs = list(o.sendAll.build(d, ctx)); for (const m of msgs) { assert.ok(m.length <= 138); sim.handle(u8(m)); }
      assert.equal(hex(sim.state.gs[area]), hex(d), key); assert.equal(hex(o.fromSyx(msgs.map(u8))), hex(d), key);
      assert.ok(!msgs.some((m) => { const { addr } = parseDt1(u8(m), [0x42], 3); return addr[0] === 0x40 && addr[1] === 1 && (addr[2] === 0 || addr[2] === 0x20); }), 'only settings its documents have');
    }
  });

  test(`${name}: limits of its sound part`, () => {
    const { GS } = name === 'MT-120' ? MT : SD, d = obj(def, 'gsSystem').init(), r = GS.SYSTEM.find((p) => p.key === 'reserve1'); for (let b = 0; b < 16; b++) d[0x18 + b] = 0;
    assert.equal(r.dynamic(d).max, 24); d[0x18] = 20; assert.equal(r.dynamic(d).max, 8);
    assert.equal(GS.PARTS.find((p) => p.label === 'CC1 controller').max, 95); assert.equal(GS.PARTS.find((p) => p.label === 'Pitch bend: Pitch').min, 64);
    assert.equal(def.probe, undefined); assert.match(def.coverage, /Not checked on hardware/);
  });
}

test('MT-120: the lists are the SC-50\'s; the editor never asks', () => {
  const { default: def, GS } = MT; assert.deepEqual(GS.TONE_OPTIONS, SC50.GS.TONE_OPTIONS); assert.deepEqual(GS.KIT_OPTIONS, SC50.GS.KIT_OPTIONS);
  assert.ok(def.objects.every((o) => !o.fetch && !o.request && !o.autoLoad)); assert.deepEqual([def.fullDump, def.requests], [[], []]);
  assert.equal(def.simulate().handle(u8([0xf0, 0x41, 0x10, 0x42, 0x11, 0x40, 0, 4, 0, 0, 1, 0x3b, 0xf7])), null);
});

test('MT-120: the pages follow a kit choice and a GS reset; Send everything sends all three', async () => {
  const { default: def, GS } = MT, { g, errors, api } = await connect('roland-mt120', 'MT-120', def); def.status(g); await settle();
  assert.deepEqual(errors, []); for (const o of def.objects) assert.equal(hex(g.objectData[o.key]), hex(o.init()), o.key);
  const sim = g.transport.sim, tone = GS.PARTS.find((p) => p.block === 0 && !p.a && p.mid === 0x10), d = u8(g.objectData.gsParts);
  api('gsParts').send(obj(def, 'gsParts').sendParam(tone, 25, d, ctx)); writeParam(d, tone, 25); g.setObjectData('gsParts', d); await settle();
  assert.equal(hex(g.objectData.gsDrums.subarray(0, 908)), hex(GS.kitValues(25))); assert.equal(hex(sim.state.gs.drums), hex(g.objectData.gsDrums));
  const { actions } = obj(def, 'gsParts'); sim.state.gs.reset(); await actions.find((a) => a.label === 'Send everything').run(api('gsParts')); await settle(600); assert.equal(hex(sim.state.gs.parts), hex(d));
  await actions.find((a) => a.label === 'GS reset').run(api('gsParts')); await settle(); for (const o of def.objects) assert.equal(hex(g.objectData[o.key]), hex(o.init()), o.key);
  g.disconnect?.();
});

test('SD-35: the lists are those of its manual', () => {
  const { GS } = SD, names = GS.TONE_OPTIONS.map(([, t]) => t).join('\n'), was = SC50.GS.TONE_OPTIONS.length;
  assert.equal(GS.TONE_OPTIONS.length, was - 3); for (const n of ['Stream', 'Windchime', 'Laughing']) assert.ok(!names.includes(n), n);
  assert.equal(GS.toneName(16, 118), 'Elec Perc.'); assert.equal(GS.toneName(9, 118), null); assert.equal(GS.toneName(5, 122), 'Bubble');
  const sfx = GS.kitOf(56); assert.ok(!sfx.notes.some(([n]) => [52, 62, 83].includes(n))); assert.equal(sfx.notes.length, 43);
});

test('SD-35: reads its settings; the requests have the addresses and sizes of the manual', async () => {
  const { default: def } = SD;
  assert.equal(hex(def.requests[0].bytes(ctx)), 'f041104211480000001d100bf7');
  for (const r of def.requests.slice(1)) { const b = r.bytes(ctx); assert.equal(b[5], 0x49); assert.deepEqual([...b.slice(8, 11)], (b[6] & 15) === 14 ? [0, 0, 0x18] : [0, 2, 0], r.label); }
  const { g, errors, api } = await connect('roland-sd35', 'SD-35', def), sim = g.transport.sim;
  for (const [key, area] of [['gsParts', 'parts'], ['gsDrums', 'drums'], ['gsSystem', 'system']]) { sim.state.gs[area][5] ^= 1; const d = await obj(def, key).fetch(api(key)); assert.equal(hex(d), hex(sim.state.gs[area]), key); }
  assert.deepEqual(errors, []); g.disconnect?.();
});
