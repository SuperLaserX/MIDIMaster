// Roland GR-50 editor with its simulator: patches, tones chosen for a string, parts, rhythm setup, moves between the LA units.
// What the GR-50's own OS does: roland-gr50-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
installFakeDom();
const def = (await import('../js/devices/defs/roland-gr50.js')).default;
const { PATCH, PLACES } = await import('../js/devices/defs/roland-gr50.js');
const d110 = (await import('../js/devices/defs/roland-d110.js')).default;
const d10 = (await import('../js/devices/defs/roland-d10.js')).default;
const { readParam, writeParam } = await import('../js/core/model/memmap.js');
const { splitSysex } = await import('../js/core/midi/describe.js');
const obj = (k, d = def) => d.objects.find((o) => o.key === k);
const ext = def._test.ext;
const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
const settle = (ms = 80) => new Promise((r) => setTimeout(r, ms));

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
  const g = new GenericContext(host, { id: 'roland-gr50', maker: 'Roland', model: 'GR-50', sysex: '41' }, def);
  g.client.setSettings({ minGap: 1 }); g.renderStatus = () => {};
  const done = new Promise((r) => g.on('standard-loaded', r));
  await g.connect(); const failed = await done;
  return { g, errors, failed, api: (key, more) => objectApi(g, obj(key), { confirm: async () => true, toast() {}, ...more }), sim: g.transport.sim };
}

test('parameters: one for every byte the GR-50 uses, start values inside the ranges', () => {
  for (const o of def.objects) {
    const d = o.init();
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, o.key);
    for (const p of o.params) { const v = readParam(d, p); assert.ok(p.options ? p.options.some(([x]) => x === v) : v >= p.min && v <= p.max, `${o.key} ${p.label}: ${v}`); }
  }
  const o = obj('gr50patch'), used = new Set(o.params.flatMap((p) => Array.from({ length: p.size || 1 }, (_, i) => p.offset + i)));
  const unused = Array.from({ length: PATCH - 16 }, (_, i) => i + 16).filter((i) => !used.has(i));
  assert.deepEqual(unused, [29, 38, 49, 58, 69, 78, 89, 98, 109, 118, 129, 138, 144, 145, 168, 169], 'always 0 in the OS');
  assert.equal(PLACES.length, 14);
  // the rhythm sounds are tone group 2 here, the internal tones group 3
  const tone = o.params.find((p) => p.key === 's1t1tone');
  assert.equal(tone.options[128][1], 'r01 ClsdHiHat1'); assert.match(tone.options[192][1], /^i01/);
  // Mono takes six channels
  const chan = o.params.find((p) => p.key === 'eachan'), mode = o.params.find((p) => p.key === 'eamode'), d = o.init();
  d[140] = 13; d[141] = 1; assert.match(mode.after(d, 1), /1 to 11/);
  d[140] = 2; assert.deepEqual(chan.dynamic(d).options.map(([v]) => v), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 16]); assert.equal(mode.after(d, 1), null);
});

test('connect, read, choose tones, store and read back; whole dump', async () => {
  const { g, errors, failed, api, sim } = await connect();
  assert.deepEqual([errors.map(String), failed], [[], []]);
  assert.equal(g.slotNames.gr50patch.get('0:0'), 'Demo Patch 1');
  const o = obj('gr50patch'), tone = obj('patch');
  const d = await o.slots.fetch(api('gr50patch'), 0, 3); g.setObjectData('gr50patch', d);
  assert.equal(o.name(d), 'Demo Patch 4'); assert.equal(o.slots.slotLabel(0, 63), 'I-88');
  tone.target.set('0'); assert.equal(tone.name(await tone.fetch(api('patch'))), tone.slots.names(1)[3], 'the tone came with the patch');
  // a number chosen on the Patch page brings its tone, what is borrowed for it comes back
  const before = new Map(sim.mem);
  const p = o.params.find((x) => x.key === 's1t1tone');
  assert.ok(g.setParam(o, p, 64 + 30)); await ext.settle(); await settle();
  assert.equal(tone.name(await tone.fetch(api('patch'))), tone.slots.names(2)[30]);
  const moved = [...sim.mem].filter(([a, v]) => before.get(a) !== v).map(([a]) => a);
  assert.ok(moved.length && moved.every((a) => (a >= 0x50 << 14 && a < (0x50 << 14) + PATCH) || (a >= 4 << 14 && a < (4 << 14) + 246)), 'nothing else changed');
  // a tone chosen on the Tone page writes its number into the patch
  tone.target.set('3'); await tone.slots.play(api('patch'), 3, 4);
  assert.equal(readParam(await o.fetch(api('gr50patch')), o.params.find((x) => x.key === 's2t2tone')), 128 + 4);
  tone.target.set('0');
  // a part's timbre brings its bytes and its tone
  const parts = obj('performance'); g.setObjectData('performance', await parts.fetch(api('performance')));
  g.setParam(parts, parts.params.find((x) => x.key === 'p1timbre'), 70); await ext.live.run; await settle();
  tone.target.set('13'); assert.equal(tone.name(await tone.fetch(api('patch'))), tone.slots.names(2)[6]); tone.target.set('0');
  // one string for all
  await o.actions[0].run(api('gr50patch', { form: async () => ({ q: '1' }) })); await ext.settle(); await settle();
  const all = await o.fetch(api('gr50patch')); for (const q of [0, 2, 3, 4, 5]) assert.deepEqual(all.slice(20 + q * 20, 40 + q * 20), all.slice(40, 60));
  // names and stores
  o.nameField.set(d, 'Sixteen letters!!'); assert.equal(o.name(d), 'Sixteen letters!');
  api('gr50patch').send(o.slots.store(0, 9, g.ctx, d)); await settle();
  assert.equal(await o.slots.fetchName(api('gr50patch'), 0, 9), 'Sixteen letters!');
  // dump
  const dump = def.requests.flatMap((r) => { const got = sim.handle(Uint8Array.from(r.bytes(g.ctx))); assert.ok(r.expect(got), r.label); return got; });
  const items = def.libraryItems(dump);
  assert.ok(!items.some((x) => x.key === 'other')); assert.equal(items.filter((x) => x.object === 'gr50patch').length, 65);
  assert.ok(def.prefer(dump) > d110.prefer(dump) && def.prefer(dump) > d10.prefer(dump));
  g.disconnect?.();
});

test('sounds between the LA units: tones exact, rhythm setups by the sounds both have', () => {
  const tone = obj('patch'), t = tone.init(); tone.nameField.set(t, 'Mine'); t[partial(1)] = 90;
  for (const other of [d110, d10]) {
    assert.deepEqual(obj('patch', other).fromCommon(tone.toCommon(t), obj('patch', other).init()).data, t);
    assert.deepEqual(tone.fromCommon(obj('patch', other).toCommon(t), tone.init()).data, t);
    const r = obj('rhythm', other), d = r.init(); d.set([64 + 14, 90, 3, 1, 12, 80, 7, 1], 12 * 4);
    const got = obj('rhythm').fromCommon(r.toCommon(d), obj('rhythm').init());
    assert.deepEqual(Array.from(got.data.slice(48, 56)), [78, 90, 3, 1, 127, 80, 7, 1]); assert.match(got.report.dropped.join(), /1 key/);
    assert.deepEqual(r.fromCommon(obj('rhythm').toCommon(got.data), r.init()).data, got.data);
  }
  const rh = obj('rhythm'), d = rh.init(); d[0] = 64 + 14;
  const [m] = rh.sendAll.build(d, ctx); assert.deepEqual(Array.from(m.slice(5, 14)), [3, 1, 16, 14, 100, 7, 1, 63, 100], 'numbered 0-62 on the wire, 63 is OFF');
  assert.equal(rh.fromSyx(splitSysex(Uint8Array.from(rh.toSyx(d, ctx))))[0], 78);
});
const partial = (k) => 14 + 58 * k;

test('a patch in the shared model: exact back, and two parts of another maker for every string', () => {
  const o = obj('gr50patch'), d = o.init(); o.nameField.set(d, 'Mine'); d[20] = 2; d[33] = 60;
  assert.deepEqual(o.fromCommon(o.toCommon(d), o.init()).data, d);
  assert.equal(o.toCommon(d).parts.length, 2);
  const r = o.fromCommon({ kind: 'performance', name: 'Layer', parts: [{ on: true, level: 0.5, transpose: 12 }, { on: true, level: 1, pan: 1 }, { on: true }] }, o.init());
  assert.equal(o.name(r.data), 'Layer');
  for (let q = 0; q < 6; q++) assert.deepEqual([r.data[20 + q * 20], r.data[24 + q * 20], r.data[26 + q * 20], r.data[34 + q * 20]], [2, 50, 36, 0]);
  assert.match(r.report.dropped.join(), /Part 3/);
});
