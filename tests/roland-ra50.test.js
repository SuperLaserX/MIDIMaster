// The RA-50 editor with its demo unit: the sounds receive only, the arranger's MIDI settings and maps are read and written. What the unit's OS
// does: roland-ra50-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
installFakeDom();
const { default: def, initSetup, initMap } = await import('../js/devices/defs/roland-ra50.js');
const { readParam, writeParam } = await import('../js/core/model/memmap.js');
const obj = (k) => def.objects.find((o) => o.key === k), settle = (ms = 150) => new Promise((r) => setTimeout(r, ms));
const hex = (m) => Array.from(m, (b) => b.toString(16).padStart(2, '0')).join(' ');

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
  const g = new GenericContext(host, { id: 'roland-ra50', maker: 'Roland', model: 'RA-50', sysex: '41' }, def);
  g.client.setSettings({ minGap: 1 }); g.renderStatus = () => {};
  const done = new Promise((r) => g.on('standard-loaded', r));
  await g.connect(); const failed = await done;
  assert.deepEqual([errors.map(String), failed || []], [[], []]);
  return { g, api: (key) => objectApi(g, obj(key), { confirm: async () => true, toast() {} }), sim: g.transport.sim };
}

test('the arranger settings are read and written; the sound pages follow what was sent', async () => {
  const { g, api, sim } = await connect(), st = sim.arranger;
  st.setup[18] = 0x4c; st.map[130] = 9;
  const d = await obj('midi').fetch(api('midi')), m = await obj('map').fetch(api('map'));
  assert.equal(d[18], 0x4c); assert.equal(m[130], 9); assert.deepEqual(Array.from(d.slice(33)), Array.from(initSetup().slice(33)));
  const p = (l) => obj('midi').params.find((x) => x.section === 'g6' && x.label === l);
  assert.deepEqual(['Receive Channel', 'Receive Switch', 'Receive Program Change', 'Receive Control Change'].map((l) => readParam(d, p(l))), [12, 1, 0, 0]);
  writeParam(d, p('Receive Program Change'), 1); writeParam(d, p('Receive Channel'), 1);
  api('midi').send(p('Receive Channel').send(1, g.ctx, d)); await settle(); assert.equal(st.setup[18], 0x61);
  api('midi').send(obj('midi').sendAll.build(initSetup(), g.ctx)); api('map').send(obj('map').sendAll.build(m, g.ctx)); await settle(900);
  assert.deepEqual(st.setup, initSetup()); assert.deepEqual(st.map, m);
  g.client.sendNow([0xc3, 3]); await settle();
  assert.deepEqual([24, 25, 28].map((o) => g.objectData.performance[31 + o]), [0, 3, 2], 'tone, and the bender range that the arranger sets for Upper');
});

test('messages: the manual\'s examples, one program per message, files both ways, no reset', () => {
  assert.match(hex(obj('map').params[0].send(5)), /^f0 41 1f 2d 12 60 00 00 05 00 1b f7$/);
  assert.equal(hex(def.requests[1].bytes()), 'f0 41 1f 2d 11 60 00 00 00 01 00 1f f7');
  assert.equal(def.requests.filter((r) => hex(r.bytes()).startsWith('f0 41 10 16')).length, 0, 'model 16h requests are swallowed');
  const map = initMap().map((v, i) => (v * 7 + i) & 127), setup = initSetup().map((v, i) => v ^ (i & 15));
  const split = (b) => { const out = []; let c = null; for (const x of b) { if (x === 0xf0) c = []; c.push(x); if (x === 0xf7) out.push(Uint8Array.from(c)); } return out; };
  const files = [...split(obj('midi').toSyx(setup)), ...split(obj('map').toSyx(map)), ...obj('map').sendAll.build(map).slice(0, 3)];
  assert.ok(files.every(def.recognise)); assert.ok(files.every(def.isOwn)); assert.ok(files.every((f) => def.describe(f)));
  const items = def.libraryItems(files);
  assert.deepEqual(items.map((i) => i.object), ['midi', 'map']); assert.deepEqual(items[0].data, setup); assert.deepEqual(items[1].data, map);
  assert.deepEqual(obj('map').fromSyx(obj('map').sendAll.build(map)), map);
  assert.ok(!obj('system').actions.some((a) => /Reset/.test(a.label))); assert.ok(obj('system').actions.some((a) => a.label === 'Send everything'));
});
