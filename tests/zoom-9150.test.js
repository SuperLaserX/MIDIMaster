import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { LoopbackTransport } from '../js/core/midi/loopback.js';
import def, { demoPatch, startPatch, storeMessage } from '../js/devices/defs/zoom-9150.js';
import * as F from '../js/devices/defs/zoom-9150-format.js';

const [eff, sys] = def.objects, ctx = { channel: 0 };
const view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p);
const param = (key) => [...eff.params, ...sys.params].find((p) => p.key === key);

test('Zoom 9150: tables', () => {
  assert.deepEqual(F.MODULES.map((M) => M.types.length), [8, 4, 8, 2, 5]);
  assert.deepEqual([F.CATEGORIES.length, F.CHARS.length], [64, 96]);
  F.MODULES.forEach((M, m) => M.types.forEach((T, t) => {
    T.params.forEach(([n, kind, d], i) => { assert.ok(d < F.TEXTS[kind].length, `${T.name} ${n}`); assert.ok(F.TEXTS[kind].length <= 1 << T.bits[i], `${T.name} ${n} fits its bits`); });
    assert.equal(T.bits.length, T.params.length + F.extras(m, t).length, `${M.key} ${T.name}`);
  }));
});

test('Zoom 9150: a patch packs and unpacks with every type', () => {
  F.MODULES.forEach((M, m) => M.types.forEach((T, t) => {
    const d = startPatch('Types', { on: ['eq', 'mod', 'dly', 'rev'] }); F.setType(d, m, t);
    const top = Uint8Array.from(d);
    T.params.forEach(([, kind], i) => F.setWord(top, F.paramAt(m, i + 1), F.TEXTS[kind].length - 1));
    for (const e of F.extras(m, t)) F.setWord(top, e[0], F.extraMax(top, m, t, e));
    for (const x of [d, top]) { assert.equal(F.fit(Uint8Array.from(x)), 0); assert.deepEqual(F.unpack(F.pack(x)), x, `${M.key} ${T.name}`); }
  }));
  for (let n = 0; n < 99; n++) {
    const d = demoPatch(n); assert.deepEqual(F.unpack(F.pack(d)), d);
    for (const p of eff.params) { const v = view(p, d); if (v.options && !v.hidden && !p.hidden) assert.ok(v.options.some(([o]) => o === readParam(d, v)), `${n + 1} ${p.key}`); }
  }
  const wild = new Uint8Array(F.SIZE).fill(255); assert.ok(F.fit(wild) > 20); assert.equal(F.fit(wild), 0);
});

test('Zoom 9150: messages', () => {
  const d = demoPatch(3), m = F.msg.edit(d, { channel: 4 });
  assert.deepEqual([m.slice(0, 5), m.length], [[0xf0, 0x52, 4, 8, 0x21], 181]);
  assert.ok(m.slice(1, -1).every((v) => v < 128)); assert.deepEqual(F.editFrom(m), d);
  assert.deepEqual(F.msg.store(98, ctx), [0xf0, 0x52, 0, 8, 0x12, 99, 0xf7]);
  const all = F.msg.all(Array.from({ length: 99 }, (_, n) => F.pack(demoPatch(n))), ctx); assert.equal(all.length, 5437);
  assert.deepEqual(F.unpack(F.patchesFrom(all)[98]), demoPatch(98));
  const s = F.initSystem(); s[F.SYS.map + 9] = 129; assert.deepEqual(F.systemFrom(F.msg.system(s, ctx)), s); assert.equal(F.msg.system(s, ctx).length, 174);
  // all patches in one message can cost the unit all of them: they go one by one
  assert.match(def.neverSend(all), /factory patches/); assert.ok(def.neverSend([0xf0, 0x52, 0, 8, 0x22, 0xf7])); assert.ok(def.neverSend(m.slice(0, 90).concat(0xf7))); assert.ok(!def.neverSend(m));
  const out = def.rewriteOnSend(Uint8Array.from(all), ctx); assert.equal(out.length, 198); assert.ok(out.every((x) => !def.neverSend(x)));
  assert.deepEqual(out.slice(4, 6), storeMessage(2, demoPatch(2), ctx));
  assert.ok(def.gapAfter(m) >= 440 && def.gapAfter(F.msg.store(0, ctx)) >= 400);
  assert.match(def.describe(Uint8Array.from(m)), /ch 5\) edit buffer "Demo 4"/);
});

test('Zoom 9150: types, real-time control, EXT 2, name', () => {
  const d = startPatch('Edit', { on: ['mod'] }), shown = () => eff.params.filter((p) => !(p.hidden || view(p, d).hidden)).map((p) => p.key);
  writeParam(d, param('modType'), 6);
  assert.equal(F.typeOf(d, 2), 6); assert.deepEqual(F.MODULES[2].types[6].params.map((_, i) => F.word(d, F.paramAt(2, i + 1))), F.MODULES[2].types[6].params.map((p) => p[2]), 'a new type starts with the unit\'s values');
  const n = String(shown()); writeParam(d, param('modType'), 5); assert.notEqual(String(shown()), n, 'only the settings of the type are shown');
  const cfg = eff.params.find((p) => p.offset === F.TOTAL + 4); writeParam(d, cfg, 3); assert.equal(F.word(d, F.TOTAL + 12), 11); assert.ok(shown().includes('subMix')); writeParam(d, cfg, 0); assert.ok(!shown().includes('subMix'));
  assert.equal(eff.name(F.setName(d, 'My patch and more')), 'My patch');
});

test('Zoom 9150 with its simulator: edits, store, slots, set-up, Put back', async () => {
  const t = new LoopbackTransport({ id: 'zoom-9150', model: '9150', sysex: '52' }, def), c = new DeviceClient(t, { minGap: 1, timeout: 800 }), sim = t.sim.state;
  const send = async (o) => { for (const m of typeof o[0] === 'number' ? [o] : o) await c.send(Uint8Array.from(m)); await c.drain(); };
  const api = { ctx, data: null, send, request: async (b, match, decode) => decode((await c.request(Uint8Array.from(b), { match: (_m, r) => match(r) })).raw, ctx) };
  const d = await api.request(eff.request(ctx), eff.match, eff.decode); assert.equal(eff.name(d), 'Demo 1');
  const p = param('parallel') && eff.params.find((q) => q.offset === F.paramAt(0, 1)); writeParam(d, p, 3); await send(p.send(3, ctx, d)); assert.equal(F.word(sim.edit, F.paramAt(0, 1)), 3);
  const x = startPatch('STORED', { on: ['rev'] }), st = eff.slots.store(0, 60, ctx, x).map((m) => Uint8Array.from(m));
  assert.match(def.sendQuestion(st).text, /Replace 1 patch on/);
  await def.beforeWrite(api, st); await send(st); assert.deepEqual(await def.afterSend(api, st), { lost: [], unread: [] });
  assert.deepEqual(await eff.slots.fetch(api, 0, 60), F.prepare(x));
  sim.patches[60] = F.pack(demoPatch(1)); assert.deepEqual(await def.afterSend(api, st), { lost: ['Patch 61'], unread: [] });
  const names = []; await eff.slots.scanBank(api, 0, (i, s) => { names[i] = s; }); assert.deepEqual([names.length, names[98]], [99, 'Demo 99']);
  api.data = d; api.confirm = async () => true; api.toast = () => {};
  assert.ok(await eff.actions.find((a) => a.label === 'Put back').run(api)); assert.deepEqual(sim.patches[60], F.pack(demoPatch(60))); assert.deepEqual(sim.edit, F.prepare(d));
  const s = await api.request(sys.request(ctx), sys.match, sys.decode); s[F.SYS.mode] = 0; s[F.SYS.map + 127] = 130; await send(sys.sendAll.build(s, ctx)); assert.deepEqual(sim.sys, s);
  c.dispose();
});

test('Zoom 9150: complete dump, library items, common model', () => {
  const sim = def.simulate(), out = def.requests.flatMap((r) => sim.handle(Uint8Array.from(r.bytes(ctx)))).map((m) => Uint8Array.from(m));
  assert.ok(out.every(def.recognise));
  const items = def.libraryItems(out); assert.equal(items.length, 101); assert.ok(items.flatMap((i) => i.msgs).every((m) => !def.neverSend(m)));
  assert.deepEqual([items.find((i) => i.key === 'p98').name, items.at(-1).object], ['Demo 99', 'system']);
  for (let n = 0; n < 99; n += 7) assert.deepEqual(eff.fromCommon(eff.toCommon(demoPatch(n)), null).data, demoPatch(n));
  const r = eff.fromCommon({ model: 1, kind: 'effect', effects: { distortion: { type: 'Overdrive', drive: 0.5 }, eq: { bands: [{ kind: 'peak', hz: 800, gain: 6 }] }, chorus: { rate: 0.3, depth: 0.5, level: 0.5 }, delay: { type: 'Ping Pong', time: 0.2, feedback: 0.4, level: 0.5 }, reverb: { time: 0.2, level: 0.5 } } }, null).data;
  assert.deepEqual(F.MODULES.map((_, m) => [F.typeOf(r, m), F.isOff(r, m)]), [[4, false], [0, false], [3, false], [1, false], [0, false]]);
  const c = eff.toCommon(r).effects; assert.ok(Math.abs(c.delay.time - 0.2) < 0.01); assert.equal(c.eq.bands[1].gain, 6); assert.equal(F.fit(Uint8Array.from(r)), 0);
});

test('Zoom 9150: registry and doc', () => {
  assert.ok(fs.readFileSync(new URL('../js/devices/registry.js', import.meta.url), 'utf8').includes("'zoom-9150'"));
  const doc = new URL('../docs/devices/zoom-9150.md', import.meta.url);
  if (fs.existsSync(doc)) assert.match(fs.readFileSync(doc, 'utf8'), /No hardware check yet/);
});
