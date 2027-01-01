// GEM Genesys without its firmware: stores, reading the preset being played, names, dumps and the Head Library. Against its OS:
// gem-genesys-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';

const restore = installFakeDom(); test.after(() => restore());
const X = await import('../js/devices/defs/gem-equinox-protocol.js'), P = await import('../js/devices/defs/gem-wk-params.js'), G = await import('../js/devices/defs/gem-genesys-params.js');
const { readParam, writeParam } = await import('../js/core/model/memmap.js');
const def = (await import('../js/devices/defs/gem-genesys.js')).default, [preset, global] = def.objects, wk = (await import('../js/devices/defs/gem-wk8.js')).default;
const by = (k) => preset.params.find((p) => p.key === k);
const bench = () => {
  const unit = def.simulate(), ctx = { deviceId: 3, data: {}, names: {} }, send = (b) => (unit.handle(Uint8Array.from(b)) ?? []).map((m) => Uint8Array.from(m));
  return { ctx, send, api: { ctx, request: async (b, match, decode) => { const r = send(b).find((x) => match(x)); assert.ok(r); return decode(r); } } };
};

test('a store takes the presets sent before to the same bank along, and says what is lost', () => {
  const { ctx } = bench(), d = preset.init(), files = (m) => X.readDumps(m)[0].files.map((f) => [f.bank, f.program]);
  assert.match(preset.slots.storeQuestion(2, 0, ctx), /deletes all 8 presets of this bank.*cannot send them/); assert.deepEqual(files(preset.slots.store(2, 5, ctx, d)), [[2, 5]]);
  assert.match(preset.slots.storeQuestion(2, 0, ctx), /The 1 .* goes along/); assert.deepEqual(files(preset.slots.store(2, 0, ctx, d)), [[2, 0], [2, 5]]); assert.deepEqual(files(preset.slots.store(3, 0, ctx, d)), [[3, 0]]);
  const style = preset.slots.store(G.BANKS, 127, ctx, d); assert.equal(X.readDumps(style)[0].type, 3); assert.deepEqual(files(style), [[127, 0]]); assert.ok(style.every((m) => (m[2] & 15) === 3 && m[4] === 0));
  assert.equal(preset.slots.count(G.BANKS), 128); assert.ok(!preset.slots.fetch && !preset.slots.scanBank, 'the unit cannot send them');
});

test('the preset being played: read keeps what the unit does not send, Send puts it back', async () => {
  const { api, ctx, send } = bench(), mine = preset.init(); P.namePerformance(mine, 'Kept'); writeParam(mine, by('play'), 6); writeParam(mine, by('t2.velLow'), 40);
  const d = await preset.fetch({ ...api, data: mine }); assert.equal(P.performanceName(d), 'Kept'); assert.equal(readParam(d, by('play')), 6); assert.equal(readParam(d, by('t2.velLow')), 40); assert.equal(readParam(d, by('t2.program')), 32);
  for (const [k, v] of [['t2.program', 9], ['t3.fin2', 7], ['t4.keys', 1], ['fxA.type1', 5], ['t5.bend', 7]]) writeParam(d, by(k), v);
  preset.sendAll.build(d, ctx).forEach(send); const e = await preset.fetch({ ...api, data: mine }); for (const p of preset.params) if (!/^(style|pad|ped|play)|touch|mod$|vel/.test(p.key)) assert.equal(readParam(e, p), readParam(d, p), p.key);
});

test('pads and pedals: only the settings of the chosen function show', () => {
  const d = preset.init(), seen = (n) => preset.params.filter((p) => p.key.startsWith(`pad${n}.`) && !p.dynamic?.(d, {}).hidden).map((p) => p.label);
  assert.deepEqual(seen(1), ['Function']); writeParam(d, by('pad1.does'), 0xbd00); assert.deepEqual(seen(1), ['Function', 'Track']); writeParam(d, by('pad1.does'), 0xbc00); assert.deepEqual(seen(1), ['Function', 'User']);
  writeParam(d, by('pad1.does'), 0xc000); assert.deepEqual(seen(1), ['Function', 'P.CH.', 'c#0', 'c#32', 'Note', 'Dyn']);
  writeParam(d, by('ped2.kind'), 1); writeParam(d, by('ped2.does'), 0x4000); assert.equal(readParam(d, by('ped2.does')), 0x4000);
});

test('styles by family; keyboard modes; no sound names but those of the unit', () => {
  const d = preset.init(), s = by('style.number'); assert.ok(s.dynamic(d).hidden); d[0xcf] = 1; assert.equal(s.dynamic(d).options.length, 256); assert.deepEqual(s.dynamic(d).options[33], [33, 'Rock 2']); d[0xcf] = 2; assert.deepEqual(s.dynamic(d).options.at(-1), [63, 'User 4 16']);
  assert.equal(by('play').options.length, 8); assert.equal(by('t1.program').dynamic(d, {}).options[0][1], '001'); assert.equal(by('t1.program').dynamic(d, { names: { unit: new Map([['0:0', 'Piano']]) } }).options[0][1], '001 Piano');
});

test('global settings: read and set; no System Exclusive switch, number, or setting that no page shows', async () => {
  const { api, ctx, send } = bench(), d = await global.fetch(api);
  for (const p of global.params) { const o = P.globalPlace(p.offset); assert.ok(o, p.label); assert.ok(!(o.object === 10 && (o.field === 8 || p.offset === 0x225)), p.label); }
  const key = global.params.find((p) => p.label === 'Key Memory'); writeParam(d, key, 1); send(global.sendParam(key, 1, d, ctx)[0]?.length ? global.sendParam(key, 1, d, ctx)[0] : global.sendParam(key, 1, d, ctx)); assert.equal(readParam(await global.fetch(api), key), 1);
  assert.deepEqual([...new Set(global.params.filter((p) => p.section === 'inputs').map((p) => p.label))], ['Volume', 'Pan']); assert.ok(!global.params.some((p) => p.label === 'Help language'));
});

test('dumps: the complete dump asks for the setup only; presets in a file go to the Head Library, sounds stay whole', () => {
  assert.deepEqual(def.fullDump.map((s) => s.label), ['Setup']); assert.equal(def.requests.length, 1); const { ctx, send } = bench(); assert.deepEqual(send(X.requestDump(2, { channel: 3 })), []); assert.ok(send(X.requestDump(0, { channel: 3 })).length);
  const d = preset.init(); P.namePerformance(d, 'Filed'); const [item] = def.libraryItems(preset.slots.store(4, 2, ctx, d), ctx); assert.deepEqual([item.object, item.name, item.label], ['preset', 'Filed', 'Bank 5-3']);
  const s = P.initSound(); P.nameSound(s, 'Lead'); const [sound] = def.libraryItems(X.buildDump(1, [P.placeSound(s, 1, 2)], 'S', { version: 0 }), ctx); assert.equal(sound.object, undefined); assert.ok(sound.msgs.length);
});

test('Head Library: whole to itself, by meaning from and to the WK8', () => {
  const d = preset.init(); P.namePerformance(d, 'Mine'); writeParam(d, by('t2.volume'), 50); writeParam(d, by('t2.inCh'), 9); const c = preset.toCommon(d); assert.deepEqual(preset.fromCommon(c).data, d);
  const there = wk.objects[1].fromCommon(c).data; assert.equal(there[P.TRACK + P.TRACK_SIZE + 0x20], 50); assert.equal(there[P.TRACK + P.TRACK_SIZE + 0x1b], 9);
  const back = preset.fromCommon(wk.objects[1].toCommon(there)); assert.equal(back.data[P.TRACK + P.TRACK_SIZE + 0x20], 50); assert.equal(G.nameOnPart(back.data, 0), '');
});
