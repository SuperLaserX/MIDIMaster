import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { LoopbackTransport } from '../js/core/midi/loopback.js';
import * as V from '../js/devices/defs/behringer-vamp-format.js';
import * as v2 from '../js/devices/defs/behringer-vamp2.js';
import * as pro from '../js/devices/defs/behringer-lx1pro.js';
import * as bass from '../js/devices/defs/behringer-lx1b.js';
import * as basspro from '../js/devices/defs/behringer-lx1bpro.js';

const ALL = { 'behringer-vamp2': v2, 'behringer-lx1pro': pro, 'behringer-lx1b': bass, 'behringer-lx1bpro': basspro }, ctx = { channel: 0 };
const view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p), P = (M, key) => M._test.params.find((p) => p.key === key);

test('V-Amp family: tables', () => {
  for (const F of [V.GTR, V.BASS]) {
    assert.deepEqual([F.amps.length, F.ampCabs.length, F.fxs.length, F.fxSets.length, F.bytes.length, F.cabs.length], [33, 33, 16, 16, F.values, F.maxOf(F.cab) + 1]);
    F.fxSets.forEach((s, t) => s.forEach((v, i) => assert.ok(v <= F.maxOf(F.fxAt + i), `${F.fxs[t]} ${i}`)));
    const cc = F.bytes.filter(Boolean).map((b) => b[0]); assert.equal(new Set(cc).size, cc.length);
  }
  assert.deepEqual([V.GTR_PRE.length, V.GTR_POST.length, V.BASS_PRE.length, V.BASS_POST.length, V.XOVER.length, V.XOVER[49], V.GTR.delayMax * 0.128], [3, 7, 3, 16, 50, 990, 1933.184]);
});

for (const [id, M] of Object.entries(ALL)) {
  const def = M.default, T = M._test, { F, msg } = T, [pre, unit] = def.objects;
  test(`${id}: messages`, () => {
    const d = T.demoPreset(3), m = msg.put(0x7f, d); assert.deepEqual([m.slice(0, 9), m.length], [[0xf0, 0, 0x20, 0x32, 0x7f, F.model, 0x20, 0x7f, F.size], F.size + 10]); assert.deepEqual(msg.presetFrom(m), d); assert.ok(msg.isEdit(m));
    const all = msg.all(Array.from({ length: 125 }, (_, n) => T.demoPreset(n))); assert.equal(all.length, 10 + 125 * F.size); assert.ok(msg.isAll(all) && def.neverSend(all));
    const out = def.rewriteOnSend(all, ctx); assert.equal(out.length, 125); assert.ok(out.every((x) => !def.neverSend(x))); assert.deepEqual(out[124], msg.put(124, T.demoPreset(124)));
    const raw = (...b) => [0xf0, 0, 0x20, 0x32, 0x7f, F.model, ...b, 0xf7];
    for (const bad of [raw(0x3e, 1, 2, 3, 4, 5, 6), raw(0x7e, 1, 2, 3), raw(0x20, 125, F.size, ...d), raw(0x20, 3, F.size, ...d.slice(1)), raw(0x22, 16), raw(0x55), [0xf0, 0, 0x20, 0x32, 0x7f, 0x0d, 1, 0xf7]]) assert.ok(def.neverSend(bad), String(bad.slice(0, 9)));
    for (const good of [msg.hello(), msg.get(3), msg.getAll(), msg.text(), msg.setText('A'), msg.channel(15), m, [0xf0, 0x7e, 0x7f, 6, 1, 0xf7]]) assert.ok(!def.neverSend(good));
    const wild = msg.put(5, new Uint8Array(F.size).fill(127)); assert.ok(def.neverSend(wild)); assert.ok(!def.neverSend(def.rewriteOnSend(wild, ctx)[0]));
    assert.match(def.describe(m), /edit buffer "DEMO 4"/); assert.match(def.describe(msg.put(5, d)), /preset 2A/); assert.match(def.describe(raw(0x3e, 1)), /sound processor/);
  });
  test(`${id}: presets, effects, names`, () => {
    for (let n = 0; n < 125; n++) { const d = T.demoPreset(n); assert.equal(V.fit(F, Uint8Array.from(d)), 0); for (const p of pre.params) { const v = view(p, d); if (v.options && !v.hidden) assert.ok(v.options.some(([o]) => o === readParam(d, v)), `${n} ${p.key}`); } }
    const d = T.startPreset('A'), shown = () => pre.params.filter((p) => !(p.hidden || view(p, d).hidden)).map((p) => p.key).join(); let last = '';
    writeParam(d, P(M, 'amp'), 7); assert.equal(d[F.cab], F.ampCabs[7]); writeParam(d, P(M, 'cab'), 3); writeParam(d, P(M, 'amp'), 7); assert.equal(d[F.cab], 3, 'the same amp again keeps the speaker');
    for (let t = 1; t < 16; t++) { writeParam(d, P(M, 'fx'), t); assert.deepEqual([...d.slice(F.fxAt, F.fxAt + F.fxSets[t].length)], F.fxSets[t]); assert.equal(d[F.fxOn], 1); }
    for (const t of F === V.BASS ? [0, 1] : [0, 1, 2]) { writeParam(d, P(M, 'pre'), t); const s = shown(); assert.notEqual(s, last); last = s; }
    writeParam(d, P(M, 'fx'), 1); const time = P(M, 'delayTime'); writeParam(d, time, 4000); assert.equal(readParam(d, time), 4000); assert.equal(time.format(1000), '128.0 ms');
    assert.equal(pre.name(pre.setName(d, 'A name of more than 16')), 'A name of more t'); assert.ok(pre.params.filter((p) => !p.hidden && p.group === 'Reverb').length === (F === V.BASS ? 0 : 3));
    for (const [cc, v, i, w] of [[12, 99, 0, 99], [21, 127, F.fxOn, 1], [61, 9, F.amp, 9]]) { assert.ok(T.applyCc(d, cc, v)); assert.equal(d[i], w); } assert.ok(!T.applyCc(d, 80, 80)); T.applyCc(d, 19, 4); assert.equal(d[F.cab], F.ampCabs[4]);
  });
  test(`${id} with its simulator: edits, stores, Put back, settings`, async () => {
    const t = new LoopbackTransport({ id, model: 'V-Amp', sysex: '00 20 32' }, def), c = new DeviceClient(t, { minGap: 1, timeout: 800 }), sim = t.sim.state; T.link.channel = null;
    const send = async (o) => { for (const m of typeof o[0] === 'number' ? [o] : o) await c.send(Uint8Array.from(m)); await c.drain(); };
    const api = { ctx, transport: t, send, request: async (b, match, decode) => decode((await c.request(Uint8Array.from(b), { match: (_m, r) => match(r) })).raw, ctx), confirm: async () => true, toast() {} };
    const d = await pre.fetch(api); assert.equal(pre.name(d), 'DEMO 1'); assert.equal(T.link.channel, 2, 'the channel comes from the answers');
    writeParam(d, P(M, 'gain'), 33); await send(P(M, 'gain').send(33, ctx, d)); assert.equal(sim.edit[0], 33);
    const x = T.startPreset('STORED', { fx: 5 }), st = pre.slots.store(0, 60, ctx, x).map((m) => Uint8Array.from(m)); assert.match(def.sendQuestion(st).text, /Replace 1 preset on/);
    await def.beforeWrite(api, st); await send(st); assert.deepEqual(await def.afterSend(api, st), { lost: [], unread: [] }); assert.deepEqual(await pre.slots.fetch(api, 0, 60), x);
    sim.presets[60] = T.demoPreset(1); assert.deepEqual(await def.afterSend(api, st), { lost: ['13A'], unread: [] }); assert.ok(await pre.actions[0].run(api)); assert.deepEqual(sim.presets[60], T.demoPreset(60));
    const names = []; await pre.slots.scanBank(api, 0, (i, s) => { names[i] = s; }); assert.deepEqual([names.length, names[124]], [125, 'DEMO 125']); await send(pre.slots.recall(0, 7, ctx)); assert.deepEqual(sim.edit, T.demoPreset(7));
    const s = await unit.fetch(api); assert.equal(unit.name(s), 'MY RIG'); const e = unit.nameField.set(s, 'New text'); e[2] = 3; await send(unit.sendAll.build(e, ctx)); assert.deepEqual(await unit.fetch(api), e);
    await send(T.unitParams.find((p) => p.key === 'channel').send(9, ctx, e)); assert.equal(sim.channel, 9); assert.equal((await unit.fetch(api))[9], 9); T.link.channel = null; c.dispose();
    assert.equal(T.unitParams.some((p) => p.key === 'cc88'), /pro/.test(id)); assert.equal(T.unitParams.some((p) => p.key === 'cc90'), F === V.GTR);
  });
  test(`${id}: complete dump, common model`, () => {
    const sim = def.simulate(), out = def.requests.flatMap((r) => r.bytes(ctx)).flatMap((b) => sim.handle(Uint8Array.from(b))).map((m) => Uint8Array.from(m));
    assert.ok(out.every(def.recognise)); assert.ok(def.requests.every((r) => r.expect(out))); const items = def.libraryItems(out); assert.equal(items.filter((i) => i.object === 'preset').length, 126); assert.ok(items.flatMap((i) => i.msgs).every((m) => !def.neverSend(m)));
    for (let n = 0; n < 125; n += 6) assert.deepEqual(pre.fromCommon(pre.toCommon(T.demoPreset(n)), null).data, T.demoPreset(n));
    const fx = { distortion: { type: 'Overdrive', drive: 0.5 }, chorus: { type: 'Chorus', rate: 0.3, depth: 0.5, level: 0.5 }, delay: { type: 'Delay', time: 0.3, feedback: 0.4, level: 0.4 } }, back = pre.toCommon(pre.fromCommon({ model: 1, kind: 'effect', effects: fx }, null).data).effects;
    assert.ok(Math.abs(back.delay.time - 0.3) < 0.01 && Math.abs(back.delay.feedback - 0.4) < 0.01 && Math.abs(back.modulation.rate - 0.3) < 0.01); assert.ok(back.distortion.drive > 0.45);
    const r = pre.fromCommon({ model: 1, kind: 'effect', effects: { reverb: { type: 'Hall', time: 0.12, level: 0.4 }, compressor: { threshold: 0.3 }, wah: { type: 'Pedal wah' } } }, null), b = pre.toCommon(r.data).effects; assert.ok(b.reverb && b.compressor && b.wah); assert.equal(V.fit(F, r.data), 0);
  });
}

test('V-Amp family: the unit of the other name gives a hint', async () => {
  const said = [], T = v2._test, api = { ctx, g: { transport: null }, toast: (s) => said.push(s), request: async (q, match, dec) => dec(Uint8Array.from(q[6] === 1 ? [0xf0, 0, 0x20, 0x32, 1, 0x11, 2, ...Buffer.from('BEHRINGER V-AMP-PRO 2.2.3'), 0xf7] : T.msg.put(0x7f, T.demoPreset(0)))) };
  await v2.default.objects[0].fetch(api); assert.match(said[0], /V-AMP-PRO/); await v2.default.objects[0].fetch(api); assert.equal(said.length, 1); T.link.g = null; T.link.channel = null;
});

test('V-Amp family: registry and doc', () => {
  const reg = fs.readFileSync(new URL('../js/devices/registry.js', import.meta.url), 'utf8'); for (const id of Object.keys(ALL)) assert.ok(reg.includes(`'${id}'`), id);
  for (const id of Object.keys(ALL)) { const doc = new URL(`../docs/devices/${id}.md`, import.meta.url); if (fs.existsSync(doc)) assert.match(fs.readFileSync(doc, 'utf8'), /No hardware check yet/); }
});
