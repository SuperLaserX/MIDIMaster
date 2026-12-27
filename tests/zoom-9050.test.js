import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { LoopbackTransport } from '../js/core/midi/loopback.js';
import def, { _test, demoPatch, startPatch, storeMessage } from '../js/devices/defs/zoom-9050.js';
import * as F from '../js/devices/defs/zoom-9050-format.js';

const [eff, sys] = def.objects, ctx = { channel: 0 };
const view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p);
const param = (key) => [...eff.params, ...sys.params].find((p) => p.key === key);

test('Zoom 9050: tables', () => {
  assert.deepEqual(F.MODULES.map((M) => M.types.length), [2, 5, 1, 4, 2, 13, 12, 10, 6]);
  assert.equal(F.CONTROLLERS.length, 33);
  F.MODULES.forEach((M, m) => M.types.forEach((T) => {
    const room = (F.MODULES[m + 1]?.at ?? F.CTL) - M.at; assert.ok(T.params.length < room, T.name);
    T.params.forEach(([n, kind, d]) => assert.ok(d < F.TEXTS[kind].length, `${T.name} ${n}`));
    assert.ok(!T.dest.length || T.dest0 < T.dest.length, T.name);
  }));
  assert.deepEqual([F.TEXTS.time1s[125], F.TEXTS.man900[115], F.TEXTS.lfo20[55], F.TEXTS.rev[95], F.TEXTS.time1s[21], F.TEXTS.time1s[36]], ['1000 ms', '900 ms', '20.0', '10.0 s', '30 ms', '110 ms']);
});

test('Zoom 9050: patches', () => {
  for (let n = 0; n < 198; n++) {
    const d = demoPatch(n); assert.equal(F.fit(Uint8Array.from(d)), 0); assert.equal(d.reduce((a, v) => a + v, 0) & 255, 0, 'checksum');
    for (const p of eff.params) { const v = view(p, d); if (v.options && !v.hidden && !p.hidden) assert.ok(v.options.some(([o]) => o === readParam(d, v)), `${n + 1} ${p.key}`); }
  }
  const wild = new Uint8Array(F.SIZE).fill(255); assert.ok(F.fit(wild) > 20); assert.equal(F.fit(wild), 0);
  assert.equal(eff.name(F.setName(startPatch('x'), 'A name of twenty chars')), 'A name of twent');
});

test('Zoom 9050: messages', () => {
  const d = demoPatch(3), m = F.msg.edit(d, { channel: 4 });
  assert.deepEqual([m.slice(0, 5), m.length], [[0xf0, 0x52, 4, 6, 0x21], 122]); assert.ok(m.slice(1, -1).every((v) => v < 128)); assert.deepEqual(F.editFrom(m), d);
  assert.deepEqual([F.msg.store(0, ctx).slice(4, 7), F.msg.store(98, ctx).slice(4, 7), F.msg.store(99, ctx).slice(4, 7), F.msg.store(197, ctx).slice(4, 7)], [[0x12, 0, 1], [0x12, 0, 99], [0x12, 1, 1], [0x12, 1, 99]]);
  const all = F.msg.all(Array.from({ length: 199 }, (_, n) => demoPatch(n)), ctx); assert.equal(all.length, 22977); assert.deepEqual(F.patchesFrom(all)[197], demoPatch(198));
  const s = F.initSystem(); s[F.SYS.map + 9] = 198; assert.deepEqual(F.systemFrom(F.msg.system(s, ctx)), s); assert.equal(F.msg.system(s, ctx).length, 157);
  assert.ok(def.neverSend(all)); assert.ok(def.neverSend(m.slice(0, 90).concat(0xf7))); assert.ok(!def.neverSend(m));
  const wild = F.msg.edit(new Uint8Array(101).fill(200), ctx); assert.ok(def.neverSend(wild)); const fixed = def.rewriteOnSend(wild, ctx); assert.deepEqual(fixed[0], F.msg.open(ctx)); assert.ok(!def.neverSend(fixed[1]));
  const out = def.rewriteOnSend(all, ctx); assert.equal(out.length, 397); assert.ok(out.every((x) => !def.neverSend(x))); assert.deepEqual(out.slice(1, 3), storeMessage(0, demoPatch(1), ctx));
  assert.equal(def.rewriteOnSend(F.msg.system(s, { channel: 9 }), ctx)[1][5 + F.SYS.channel], 0, 'a file does not change the channel of the unit');
  assert.match(def.describe(m), /ch 5\) edit buffer "DEMO 4"/); assert.match(def.describe(F.msg.store(100, ctx)), /B 02/);
});

test('Zoom 9050: types, control targets, long delay', () => {
  const d = startPatch('EDIT', { fx2: 'DEL' }), shown = () => eff.params.filter((p) => !(p.hidden || view(p, d).hidden)).map((p) => p.key);
  writeParam(d, param('fx1Type'), 7); assert.equal(F.typeOf(d, 5), 7); assert.deepEqual([...d.slice(44, 49)], [64, 37, 99, 26, 100]); assert.equal(d[F.ctlAt(5)], 2);
  const n = String(shown()); writeParam(d, param('fx1Type'), 0); assert.notEqual(String(shown()), n, 'only the settings of the type are shown');
  assert.ok(shown().includes('fx210p2')); d[F.paramAt(6, 2)] = 5; writeParam(d, param('fx210p1'), 100); assert.equal(d[F.paramAt(6, 2)], 0); assert.ok(!shown().includes('fx210p2'));
  assert.ok(shown().includes('fx2Depth')); writeParam(d, param('fx210des'), 2); assert.ok(!shown().includes('fx2Depth'), 'the delay time takes no depth');
  assert.ok(!eff.params.some((p) => p.key === 'znrCtl'));
});

test('Zoom 9050 with its simulator: edits, store, slots, set-up, Put back', async () => {
  const t = new LoopbackTransport({ id: 'zoom-9050', model: '9050', sysex: '52' }, def), c = new DeviceClient(t, { minGap: 1, timeout: 800 }), sim = t.sim.state;
  const send = async (o) => { for (const m of typeof o[0] === 'number' ? [o] : o) await c.send(Uint8Array.from(m)); await c.drain(); };
  const api = { ctx, data: null, send, request: async (b, match, decode) => decode((await c.request(Uint8Array.from(b), { match: (_m, r) => match(r) })).raw, ctx) };
  assert.equal(sim.open, false); const d = await eff.fetch(api); assert.equal(sim.open, true); assert.equal(eff.name(d), 'DEMO 1');
  const p = param('level'); writeParam(d, p, 33); await send(p.send(33, ctx, d)); assert.equal(sim.edit[F.LEVEL], 33);
  const x = startPatch('STORED', { rev: 'RV2' }), st = eff.slots.store(1, 60, ctx, x).map((m) => Uint8Array.from(m));
  assert.match(def.sendQuestion(st).text, /Replace 1 patch on/);
  await def.beforeWrite(api, st); await send(st); assert.deepEqual(await def.afterSend(api, st), { lost: [], unread: [] }); assert.deepEqual(await eff.slots.fetch(api, 1, 60), x);
  sim.patches[159] = demoPatch(1); assert.deepEqual(await def.afterSend(api, st), { lost: ['B 61'], unread: [] });
  const names = []; await eff.slots.scanBank(api, 1, (i, s) => { names[i] = s; }); assert.deepEqual([names.length, names[98]], [99, 'DEMO 198']);
  api.data = d; api.confirm = async () => true; api.toast = () => {};
  assert.ok(await eff.actions[0].run(api)); assert.deepEqual(sim.patches[159], demoPatch(159)); assert.deepEqual(sim.edit, F.prepare(d)); assert.equal(_test.undo.length, 0);
  const s = await sys.fetch(api); s[F.SYS.out] = 1; s[F.SYS.map + 127] = 198; await send(sys.sendAll.build(s, ctx)); assert.deepEqual(sim.sys, s);
  c.dispose();
});

test('Zoom 9050: complete dump, library items, common model', () => {
  const sim = def.simulate(), out = def.requests.flatMap((r) => r.bytes(ctx)).flatMap((b) => sim.handle(Uint8Array.from(b))).map((m) => Uint8Array.from(m));
  assert.ok(out.every(def.recognise)); assert.ok(def.requests.every((r) => r.expect(out)));
  const items = def.libraryItems(out.filter((m) => m[4] > 0x20)); assert.equal(items.length, 200); assert.ok(items.flatMap((i) => i.msgs).every((m) => !def.neverSend(m)));
  assert.deepEqual([items.find((i) => i.key === 'p197').name, items.at(-1).object], ['DEMO 198', 'system']);
  for (let n = 0; n < 198; n += 7) assert.deepEqual(eff.fromCommon(eff.toCommon(demoPatch(n)), null).data, demoPatch(n));
  const r = eff.fromCommon({ model: 1, kind: 'effect', effects: { distortion: { type: 'Overdrive', drive: 0.5 }, eq: { bands: [{ kind: 'peak', hz: 800, gain: 6 }] }, chorus: { rate: 0.3, depth: 0.5, level: 0.5 }, delay: { type: 'Delay', time: 0.2, feedback: 0.4, level: 0.5 }, reverb: { time: 0.2, level: 0.5 } } }, null).data;
  const on = F.MODULES.map((M, m) => (F.isOff(r, m) ? '' : M.types[F.typeOf(r, m)].name)); assert.deepEqual(on, ['', 'OD', '', '3EQ', '', 'CHO', 'DEL', '', 'RV1']);
  const c = eff.toCommon(r).effects; assert.ok(Math.abs(c.delay.time - 0.2) < 0.01); assert.equal(c.eq.bands[1].gain, 6); assert.equal(c.eq.bands[1].hz, 800); assert.ok(Math.abs(c.reverb.time - 0.2) < 0.01); assert.equal(F.fit(Uint8Array.from(r)), 0);
});

test('Zoom 9050: registry and doc', () => {
  assert.ok(fs.readFileSync(new URL('../js/devices/registry.js', import.meta.url), 'utf8').includes("'zoom-9050'"));
  const doc = new URL('../docs/devices/zoom-9050.md', import.meta.url);
  if (fs.existsSync(doc)) assert.match(fs.readFileSync(doc, 'utf8'), /No hardware check yet/);
});
