// The MT-100 editor with its demo unit, which receives only: the pages follow what was sent. What the unit's OS does: roland-mt100-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
installFakeDom();
const def = (await import('../js/devices/defs/roland-mt100.js')).default;
const mt32 = (await import('../js/devices/defs/roland-mt32.js')).default;
const d110 = (await import('../js/devices/defs/roland-d110.js')).default;
const { readParam, writeParam } = await import('../js/core/model/memmap.js');
const { AT, TONE } = await import('../js/devices/defs/roland-la-common.js');
const obj = (k, d = def) => d.objects.find((o) => o.key === k), T = def._test;
const settle = (ms = 150) => new Promise((r) => setTimeout(r, ms));

async function connect() {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const { objectApi } = await import('../js/devices/generic/objects.js');
  const errors = [];
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 3000 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } }, library: { put: async () => {} },
    setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: 'roland-mt100', maker: 'Roland', model: 'MT-100', sysex: '41' }, def);
  g.client.setSettings({ minGap: 1 }); g.renderStatus = () => {};
  const done = new Promise((r) => g.on('standard-loaded', r));
  await g.connect(); const failed = await done;
  assert.deepEqual([errors.map(String), failed || []], [[], []]);
  const asked = []; g.transport.on('traffic', (e) => { if (e.data[0] === 0xf0 && e.data[4] !== 0x12) asked.push(e); });
  return { g, asked, api: (key) => objectApi(g, obj(key), { confirm: async () => true, toast() {} }), sim: g.transport.sim };
}

test('nothing is asked for; the pages follow tone changes, stores and program changes', async () => {
  T.target.part = 0;
  const { g, asked, api, sim } = await connect(), data = g.objectData;
  assert.ok(def.objects.every((o) => !o.fetch && !o.receive)); assert.equal(def.requests.length, 0);
  assert.deepEqual([data.system[0], data.performance[31], data.performance[32], data.rhythm[44]], [74, 1, 4, 64]);
  assert.match(obj('patch').note(g.ctx), /plays a preset tone/);
  const tone = obj('patch'), d = tone.nameField.set(tone.init(), 'Mine');
  api('patch').send(tone.slots.store(0, 9, g.ctx, d)); await settle();
  assert.equal(await tone.slots.fetchName(api('patch'), 0, 9), 'Mine');
  assert.equal(tone.name(await tone.slots.fetch(api('patch'), 0, 9)), 'Mine');
  await settle();
  assert.equal(tone.name(data.patch), 'Mine'); assert.deepEqual([data.timbre[0], data.timbre[1], data.performance[31]], [2, 9, 2]);
  // the patch page's Tone list, then a program change
  const t = obj('timbre').params[0], b = Uint8Array.from(data.timbre); writeParam(b, t, 3); g.setObjectData('timbre', b);
  api('timbre').send(t.send(3, g.ctx, b)); await settle();
  assert.equal(tone.name(data.patch), 'Init Tone'); assert.equal(data.performance[32], 3);
  g.client.sendNow([0xc1, 70]); await settle();
  assert.deepEqual([data.timbre[0], data.timbre[1], data.performance[31], data.performance[32]], [1, 6, 1, 6]);
  // the page of another part
  assert.equal(tone.target.options(g.ctx).length, 8); tone.target.set('2');
  assert.deepEqual(Array.from(data.timbre.slice(0, 2)), [1, 31]); tone.target.set('0');
  // the first change of a tone over a preset sends the page
  const level = tone.params.find((p) => p.label === 'TVA Level'), e = Uint8Array.from(data.patch); writeParam(e, level, 7); g.setObjectData('patch', e);
  api('patch').send(level.send(7, g.ctx, e)); await settle();
  assert.equal(sim.mem.get(AT.tone + level.offset), 7); assert.equal(sim.known(0), true); assert.equal(level.send(8, g.ctx, e).length, 1);
  for (const label of [/^Reset/, /^Send everything/]) {
    const a = obj('system').actions.find((x) => label.test(x.label));
    if (/Send/.test(a.label)) { writeParam(e, level, 9); api('patch').send(tone.sendAll.build(e, g.ctx)); }
    await a.run(api('system')); await settle(300);
    assert.equal(sim.mem.get(AT.tone + level.offset), /Send/.test(a.label) ? 9 : tone.init()[level.offset], a.label);
  }
  assert.deepEqual(asked, [], 'no request was sent');
  await g.disconnect?.();
});

test('sounds of an MT-32 load as they are; its files are not taken for an MT-100', () => {
  const t = obj('patch', mt32), d = t.nameField.set(t.init(), 'From MT-32');
  assert.deepEqual(Array.from(obj('patch').fromCommon(t.toCommon(d), obj('patch').init()).data), Array.from(d));
  assert.deepEqual(Array.from(obj('patch').fromSyx([Uint8Array.from(t.slots.store(0, 0, { deviceId: 0x10 }, d)[0]), ...t.slots.store(0, 0, { deviceId: 0x10 }, d).slice(1).map((x) => Uint8Array.from(x))])).slice(0, TONE), Array.from(d));
  const file = t.slots.store(0, 0, { deviceId: 0x10 }, d).map((x) => Uint8Array.from(x));
  assert.ok(def.prefer(file) < mt32.prefer(file)); assert.ok(def.recognise(file[0]));
});

test('reverb types beyond the MT-32\'s four', () => {
  const o = obj('performance'), d = o.init(), type = o.params.find((p) => p.key === 'rtype');
  assert.equal(type.options.length, 9); assert.equal(readParam(d, type), 0);
  writeParam(d, type, 6);
  const r = obj('performance', mt32).fromCommon(o.toCommon(d), obj('performance', mt32).init());
  assert.equal(r.data[10], 3); assert.match(r.report.approximated.join(), /Reverb type 7 → Tap delay/);
  writeParam(d, type, 8);
  assert.equal(obj('performance', d110).fromCommon(o.toCommon(d), obj('performance', d110).init()).data[10], 8, 'OFF stays OFF');
});
