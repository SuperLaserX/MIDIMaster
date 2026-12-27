import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readParam } from '../js/core/model/memmap.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { LoopbackTransport } from '../js/core/midi/loopback.js';
import * as F from '../js/devices/defs/behringer-dsp-format.js';
import * as d1124 from '../js/devices/defs/behringer-dsp1124.js';
import * as d1224 from '../js/devices/defs/behringer-dsp1224p.js';
import * as d1424 from '../js/devices/defs/behringer-dsp1424p.js';
import * as d2024 from '../js/devices/defs/behringer-dsp2024p.js';

const ALL = { 'behringer-dsp1124': d1124, 'behringer-dsp1224p': d1224, 'behringer-dsp1424p': d1424, 'behringer-dsp2024p': d2024 }, ctx = { channel: 0 };
const view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p);

test('Behringer DSP family: tables and the packed memory', () => {
  assert.deepEqual([F.MODELS[1224].algs.length, F.MODELS[2024].algs.length], [24, 71]);
  for (const k of [1224, 2024]) F.MODELS[k].algs.forEach((a) => { assert.deepEqual([a.max.length, a.init.length, a.params.length], Array(3).fill(F.MODELS[k].edits + 1), a.name); a.init.forEach((v, i) => assert.ok(!a.max[i] || v <= a.max[i], `${a.name} ${i}`)); });
  const bytes = Array.from({ length: 1024 }, (_, i) => (i * 73) & 255); assert.deepEqual(F.unpack7(F.pack7(bytes)).slice(0, 1024), bytes);
  assert.deepEqual([F.withUnit(1500, 'Hz'), F.withUnit(250, 'ms')], ['1.50 kHz', '250 ms']);
  for (let v = 0; v <= 600; v++) { const [k, f] = F.split1124(v); assert.ok(k >= 0 && k <= 30 && f >= 0 && f < 20 && k * 20 + f - 9 === v, String(v)); }
});

for (const [id, X] of Object.entries(ALL)) {
  const def = X.default, T = X._test, { M, S, msg } = T, [pre, unit] = def.objects, P = (key) => T.params.find((p) => p.key === key);
  test(`${id}: messages`, () => {
    const mem = new Uint8Array(1024); for (let n = 0; n < M.count; n++) M.put(mem, n, S.demo(n)); const all = Uint8Array.from(msg.memoryTo(mem, 0));
    assert.equal(all.length, M.requests ? 1184 : 1183); assert.ok(msg.isDump(all) && def.recognise(all) && def.neverSend(all)); assert.deepEqual(msg.memoryFrom(all), mem);
    const out = def.rewriteOnSend(all, ctx); assert.ok(out.every((m) => m[0] === 0xb0 && !def.neverSend(m))); const st = T.storesOf(out); assert.equal(st.size, M.count); for (const [n, d] of st) assert.ok(M.same(S.demo(n), d), String(n));
    assert.match(def.sendQuestion([all]).text, /Replace all/); const x = T.mark(3, S.demo(2)); assert.ok(def.neverSend(x)); assert.ok(M.same(S.demo(2), T.storesOf(def.rewriteOnSend(x, ctx)).get(3)));
    for (const m of [msg.identify(), msg.status(), msg.dump()]) assert.equal(!def.neverSend(m), M.requests); assert.ok(def.neverSend([0xf0, 0, 0x20, 0x32, 0x40, M.product, 0x0f, 1, 2, 0xf7])); assert.match(def.describe(all), /whole memory/);
    assert.ok(!def.isOwn([0xf0, 0, 0x20, 0x32, 0, M.product ^ 1, 0x40, 0xf7]) && !msg.is([0xf0, 0, 0x20, 0x33, 0, M.product, 0x40, 0xf7]));
  });
  test(`${id}: presets as controllers and back`, () => {
    for (let n = 0; n < (M.algs ? M.algs.length : 24); n++) {
      const d = M.algs ? M.select(S.start(), n) : S.demo(n); M.fit(d); for (const p of T.params) { const v = view(p, d); if (v.options && !v.hidden) assert.ok(v.options.some(([o]) => o === readParam(d, v)), `${n} ${p.key}`); else if (!v.hidden && v.format) assert.ok(String(v.format(readParam(d, v))).length < 24, `${n} ${p.key}`); }
      const f = T.follower(S.start()); for (const [, c, v] of pre.sendAll.build(d, ctx)) f.take(c, v); assert.ok(M.same(d, f.d), String(n));
      const c = pre.toCommon(d), back = pre.fromCommon(c, null).data; assert.ok(M.same(d, back), `${n} through the common model`);
    }
    for (const msgs of [pre.sendAll.build(S.demo(1), ctx), pre.slots.store(1, 2, { channel: 4 }, S.demo(1))]) assert.ok(msgs.every((m) => m.length === 3 && m.every((v, i) => (i ? v < 128 : v >> 4 === 11))));
  });
  test(`${id} with its simulator: edits, stores, Put back, settings`, async () => {
    const t = new LoopbackTransport({ id, model: M.key, sysex: '00 20 32' }, def), c = new DeviceClient(t, { minGap: 1, timeout: 1500 }), sim = t.sim.state;
    const send = async (o) => { for (const m of typeof o[0] === 'number' ? [o] : o) await c.send(Uint8Array.from(m)); await c.drain(); };
    const api = { ctx, wait: 1, transport: t, send, request: async (b, match, decode) => decode((await c.request(Uint8Array.from(b), { match: (_m, r) => match(r) })).raw, ctx), confirm: async () => true, toast() {} };
    const at = (n) => M.get(sim.mem, n); assert.ok(M.same(await pre.fetch(api), at(0)));
    const d = S.demo(5), p = M.algs ? P('p1') : M.key === '1424' ? T.params.find((q) => q.offset === 12) : T.params.find((q) => q.offset === 4); await send(pre.sendAll.build(d, ctx)); assert.ok(M.same(d, sim.edit.d));
    if (M.key !== '1124') { const v = view(p, d), w = v.options ? v.options[0][0] : v.min ?? 0; d[p.offset] = w; await send(p.send(w, ctx, d)); assert.equal(sim.edit.d[p.offset], w); }
    const x = S.demo(7), st = pre.slots.store(1, 4, ctx, x).map((m) => Uint8Array.from(m)), old = at(4); assert.match(def.sendQuestion(st).text, /Replace 1 preset on/);
    await def.beforeWrite(api, st); await send(st); assert.deepEqual(await def.afterSend(api, st), { lost: [], unread: [] }); assert.ok(M.same(x, await pre.slots.fetch(api, 1, 4)));
    M.put(sim.mem, 4, S.demo(8)); assert.deepEqual((await def.afterSend(api, st)).lost, ['5']); assert.ok(await pre.actions[0].run(api)); assert.ok(M.same(old, at(4)));
    const u = await unit.fetch(api), n = T.unitParams.filter((q) => !q.readOnly).length, w = u.slice(); for (let i = 0; i < n; i++) w[i] = (u[i] + 1) % T.unitParams[i].options.length; await send(unit.sendAll.build(w, ctx)); assert.deepEqual(await unit.fetch(api), w);
    if (M.requests) { sim.store = false; let asked = 0; assert.equal(await def.beforeWrite({ ...api, confirm: async (q) => { assert.equal(q, 'Switch on Store enable'); return ++asked < 2; } }, st), false); assert.equal(asked, 2); const names = []; await pre.slots.scanBank(api, 1, (i, s) => { names[i] = s; }); assert.equal(names.length, M.count); assert.ok(names.every(Boolean)); }
    T.link.off?.(); c.dispose();
  });
  test(`${id}: complete dump`, async () => {
    const sim = def.simulate(), files = [];
    if (M.requests) files.push(...def.requests.flatMap((r) => { const out = r.bytes(ctx).flatMap((b) => sim.handle(Uint8Array.from(b))).map((m) => Uint8Array.from(m)); assert.ok(r.expect(out)); return out; }));
    else for (let n = 0; n < M.count; n++) files.push(Uint8Array.from(T.mark(n, S.demo(n))));
    assert.ok(files.every(def.recognise)); const items = def.libraryItems(files).filter((i) => i.object === 'preset'); assert.equal(items.length, M.count); assert.ok(items.every((i, n) => M.same(S.demo(n), i.data) && def.rewriteOnSend(Uint8Array.from(i.msgs[0]), ctx).length > 5));
  });
}

test('Behringer DSP family: sounds of other units', () => {
  const fx = { model: 1, kind: 'effect', effects: { delay: { type: 'Delay', time: 0.3, feedback: 0.4, level: 0.4 }, reverb: { type: 'Hall', time: 2, level: 0.4 }, eq: { type: 'Parametric EQ', bands: [{ hz: 1000, gain: -6, q: 2 }], level: 1 } } };
  for (const X of Object.values(ALL)) { const { M, S } = X._test, r = X.default.objects[0].fromCommon(fx, S.start()); assert.equal(M.fit(Uint8Array.from(r.data)), 0); assert.ok(r.report); }
  const T = d1124._test, eq = d1124.default.objects[0].toCommon(d1124.default.objects[0].fromCommon(fx, null).data).effects.eq.bands; assert.equal(eq.length, 1); assert.ok(Math.abs(eq[0].hz / 1000 - 1) < 0.02 && eq[0].gain === -6 && Math.abs(eq[0].q - 2) < 0.2, JSON.stringify(eq)); assert.ok(T);
});

test('Behringer DSP2024P: ROM presets only from the firmware file', async () => {
  const M = F.MODELS[2024], image = new Uint8Array(0x20000), want = Array.from({ length: 100 }, (_, n) => d2024._test.S.demo(n)), cross = (v) => (v & 0xe7) | ((v & 8) << 1) | ((v & 16) >> 1);
  image[0] = image[0x10000] = 2; want.forEach((d, n) => image.set(d.map(cross), 0x10400 + n * M.size));
  const api = { g: { entry: { id: 'behringer-dsp2024p' }, host: { library: { list: async () => [], put: async () => {}, remove: async () => {} } }, emit() {}, ctx, objects: new Map() }, confirm: async () => true, toast() {}, refresh() {}, pickFiles: async () => [{ name: '2024.bin', bytes: image }] };
  assert.equal(await d2024.firmware.load(api), true); assert.ok(want.every((d, n) => M.same(d, d2024.firmware.whole().slice(n * M.size, (n + 1) * M.size)))); d2024.firmware.clear?.();
});

test('Behringer DSP family: registry and docs', () => {
  const reg = fs.readFileSync(new URL('../js/devices/registry.js', import.meta.url), 'utf8');
  for (const id of Object.keys(ALL)) { assert.ok(reg.includes(`'${id}'`), id); const doc = new URL(`../docs/devices/${id}.md`, import.meta.url); if (fs.existsSync(doc)) assert.match(fs.readFileSync(doc, 'utf8'), /No hardware check yet/); }
});
