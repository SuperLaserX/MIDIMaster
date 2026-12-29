// The DX7 with the Response E! board: from the board's MIDI implementation and manual, never on hardware.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import dx7 from '../js/devices/defs/yamaha-dx7.js';
import * as R from '../js/devices/defs/yamaha-dx7-response-e.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';

const e = dx7.variant({ [R.RESPONSE]: true }), T = e._test, ctx = (o = {}) => ({ channel: 0, deviceId: 0, data: {}, loaded: new Set(), ...o });
const obj = (k) => e.objects.find((o) => o.key === k), hex = (t) => t.split(' ').map((x) => parseInt(x, 16)), par = (o, k) => o.params.find((p) => p.key === k);
const rig = (sim, c = ctx()) => ({ ctx: c, sent: [], request: async (m, ok, map) => { const a = sim.handle(Uint8Array.from(m)).map((x) => Uint8Array.from(x)).find(ok); if (!a) throw new Error('No reply'); return map(a); } });

test('Response E!: a switch, off at first; the DX7 editor without it stays as it was', () => {
  assert.equal(R.OPTION.default, false); assert.equal(dx7.variant({}), null);
  assert.deepEqual(dx7.objects.map((o) => o.key), ['voice', 'system']); assert.equal(dx7.requests.length, 0); assert.equal(dx7.beforeWrite, undefined);
  assert.equal(dx7.objects[1].params.find((p) => p.num === 70).max, 99);
  assert.equal(e.objects[1].params.find((p) => p.num === 70).max, 15);
  assert.deepEqual(e.objects.map((o) => o.key), ['voice', 'system', 'efunction', 'emap', 'ekeys', 'escale', 'ebank']);
});

test('Response E!: the messages as the maker prints them', () => {
  assert.deepEqual(R.request(ctx(), 1), hex('f0 12 00 00 00 00 11 f7'));
  const f = obj('efunction'), d = f.init();
  assert.equal(d.length, 20); assert.deepEqual(f.sendAll.build(d, ctx()).map((m) => m.length - 10), [2, 2, 8, 2, 2, 4]);
  d[5] = 3; assert.deepEqual(Array.from(par(f, 'e2_1').send(3, ctx({ channel: 2 }), d)[0]), [0xf0, 0x12, 2, 0, 0, 0, 0x40, 0, 2, 0, 3, 0, 127, 0, 127, 0, 0, 0xf7]);
  const m = obj('emap'), x = m.init(); x[30] = 16; x[31] = 21;
  assert.deepEqual(par(m, 'v15').send(21, ctx(), x)[0], [0xf0, 0x12, 0, 0, 0, 0, 0x41, 0, 3, 15, 16, 21, 0xf7]); // PGM 15=INT7-22, manual p. 29
  assert.equal(R.BANK_NAMES[16], 'Internal 7');
  const b = R.bulk(ctx(), 4, new Array(512).fill(1)); assert.equal(b.length, 521); assert.equal((b.slice(7, -1).reduce((a, v) => a + v, 0)) & 127, 0);
});

test('Response E!: scales as the unit shows them', () => {
  const s = obj('escale'), d = s.init(), p = par(s, 'n45');
  assert.equal(T.pitchText(p.get(d)), '03.3072', 'the example of the manual, p. 40'); assert.equal(T.pitchValue('03.3072'), p.get(d)); assert.equal(T.pitchValue('16.0000'), null);
  assert.deepEqual(p.send(0, ctx(), d)[0], [0xf0, 0x12, 0, 0, 0, 0, 0x42, 45, 3, 12, 0, 0, 0xf7]);
  assert.deepEqual(T.joined(T.nibbles(d)), d);
  const c = s.toCommon(d); assert.equal(c.cents[69], 6900); delete c.extra; assert.deepEqual(s.fromCommon(c).data, d);
  assert.equal(s.sendAll.build(d, ctx()).length, 521);
  assert.deepEqual(s.fromSyx([s.toSyx(d, ctx())]), d);
});

test('Response E!: reads and stores presets, scales and banks as the unit takes them', async () => {
  const sim = e.simulate(), c = ctx(), api = rig(sim, c), put = (ms) => ms.forEach((m) => sim.handle(Uint8Array.from(m)));
  const map = await obj('emap').fetch(api); assert.equal(map.length, 256);
  const k = obj('ekeys').slots; assert.equal(k.writable(0, ctx()), false); const v = Uint8Array.from([0xff, 0x12, 3, 4, 5, 6, 7, 8]);
  c.loaded.add('emap'); c.data.emap = Uint8Array.from(map); c.data.emap[1] = 9; put(k.store(0, 4, c, v));
  assert.deepEqual(sim.state.status.slice(256 + 64, 256 + 68), [15, 15, 2, 1], 'low nibble first'); assert.equal(sim.state.status[1], 9, 'with the patch map of its page');
  assert.deepEqual(await k.fetch(api, 0, 4), v); assert.ok(await k.stored(api, 0, 4, v)); put(k.recall(0, 4, c)); assert.equal(sim.state.preset, 4);
  const s = obj('escale').slots, one = await s.fetch(api, 0, 2); one[0] = 5; put(s.store(0, 2, c, one)); assert.ok(await s.stored(api, 0, 2, one)); assert.deepEqual(await s.fetch(api, 0, 3), T.equal());
  sim.state.scaleMode = false; await assert.rejects(s.fetch(api, 0, 2), /Voice Mode/);
  const b = obj('ebank').slots, d = await b.fetch(api, 1, 0); assert.equal(obj('ebank').name(d), 'Cartridge');
  assert.deepEqual(b.store(0, 0, c, obj('ebank').init()), []); put(b.store(0, 3, c, d)); assert.ok(await b.stored(api, 0, 3, d)); assert.match(b.storeQuestion(0, 3, c, d), /all 32 voices of Internal 3 with Cartridge.*Bank Enable/);
  const bad = R.bulk(ctx(), 4, new Array(512).fill(1)); bad[20] = 2; await assert.rejects(rig({ handle: () => [bad] }).request([], () => true, (r) => { if (!R.parse(r).ok) throw new Error('damaged'); }), /damaged/);
});

test('Response E!: what a store replaces is read first; a dump holds all of it', async () => {
  const steps = fullDumpSteps(e); assert.equal(steps.length, 13);
  const sim = e.simulate(), all = steps.map((s) => { const r = Uint8Array.from(sim.handle(Uint8Array.from(s.bytes(ctx())))[0]); assert.ok(s.accept(r), s.label); return r; });
  const items = e.libraryItems(all); assert.equal(items.length, 13); assert.equal(items[3].label, 'Internal 3'); assert.ok(e.recognise(all[0])); assert.match(e.describe(all[2]), /32 voices, Internal 2/);
  assert.match(e.sendQuestion(all).text, /voice banks and all 16 scales and the patch map/); assert.equal(e.sendQuestion([]), null);
  const api = { ...rig(sim), g: {} }; assert.equal(await e.beforeWrite(api, [Array.from(all[1])]), true);
  assert.equal(e.gapAfter(all[0], ctx()), 300);
});
