import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { LoopbackTransport } from '../js/core/midi/loopback.js';
import def, * as A from '../js/devices/defs/art-sge-mach2.js';
import * as F from '../js/devices/defs/art-sge-mach2-format.js';
import { TYPES, CONFIGS, CTRL, FACTORY_TITLES } from '../js/devices/defs/art-sge-mach2-fw.js';

const [eff, sys] = def.objects, ctx = { channel: 0 };
const view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p);
const param = (key) => [...eff.params, ...sys.params].find((p) => p.key === key);
const visible = (d) => eff.params.filter((p) => !(p.hidden || view(p, d).hidden));
const idOfType = (name) => TYPES.findIndex((t) => t.name === name);

test('SGE Mach II: tables of the software', () => {
  assert.deepEqual([TYPES.length, CONFIGS.length, CTRL.length, FACTORY_TITLES.length], [28, 36, 129, 110]);
  assert.deepEqual(CONFIGS[32].map((t) => TYPES[t].name)[1], 'SAMPLER-S');
  for (const c of CONFIGS.keys()) assert.ok(F.paramList(c).at(-1).offset < F.E.title, `chain ${c} fits`);
  TYPES.forEach((t, k) => t.params.forEach((p, i) => { assert.equal(F.textsOf(k, i).length, p.max - p.min + 1, `${t.name} ${p.name}`); assert.ok(p.def >= p.min && p.def <= p.max); }));
});

test('SGE Mach II: a preset packs and unpacks, the editor sends what the unit keeps', () => {
  for (let n = 0; n < 110; n++) {
    const d = A.demoRom(n), p = F.pack(d);
    assert.deepEqual(F.unpack(p), d, `preset ${n + 1}`);
    assert.equal(F.packedLength(p), p.length);
    assert.ok(p.length >= 19 && p.length <= 74);
    for (const q of visible(d)) { const v = view(q, d); if (v.options && !v.readOnly) assert.ok(v.options.some(([o]) => o === readParam(d, v)), `${n + 1} ${q.key}`); }
  }
  assert.ok(F.isEmpty(F.emptyEdit()));
  // the state of a sampler belongs to the unit
  const s = F.initEdit(32); s[F.E.present] = 3; s[F.offsetOf(32, CONFIGS[32][1], 0)] = 1;
  assert.equal(F.prepare(s)[F.offsetOf(32, CONFIGS[32][1], 0)], 0);
  // an effect that is not in use gets the value the unit gives it
  const d = F.initEdit(4); d[F.E.present] = 0;
  const x = F.prepare(d);
  for (const { t, i, offset } of F.paramList(4)) assert.equal(x[offset], TYPES[t].params[i].unused);
});

test('SGE Mach II: messages', () => {
  const d = A.startPreset(['reverb'], 'Hall 1'), m = F.msg.edit(d, { channel: 4 });
  assert.deepEqual([m.slice(0, 5), m.length], [[0xf0, 0x1a, 4, 0x0c, 5], 155]);
  assert.ok(m.slice(1, -1).every((v) => v < 128));
  assert.deepEqual(F.editFrom(m), d);
  assert.deepEqual(F.msg.recall(150, ctx), [0xf0, 0x1a, 0, 0x0c, 9, 0x16, 1, 0xf7]);
  assert.deepEqual(F.msg.recallFactory(5, ctx), [0xf0, 0x1a, 0, 0x0c, 9, 5, 0x40, 0xf7]);
  // stored through the edit buffer: a 06 that does not fit damages other presets
  assert.deepEqual(A.storeMessage(3, d, ctx).map((x) => x[4]), [5, 0x0a]);
  assert.deepEqual(def.rewriteOnSend(Uint8Array.from(F.msg.preset(3, F.pack(d), ctx)), ctx), A.storeMessage(3, d, ctx));
  assert.deepEqual(def.rewriteOnSend(Uint8Array.from(F.msg.presetRom(130, ctx)), ctx), A.factoryState(130, ctx));
  const all = F.presetsFrom(F.msg.all(Array.from({ length: 200 }, (_, n) => (n === 120 ? F.pack(d) : null)), ctx));
  assert.deepEqual([all.length, all[0].rom, Array.from(all[120].packed)], [200, true, Array.from(F.pack(d))]);
  assert.match(def.describe(Uint8Array.from(m)), /edit buffer "Hall 1"/);
  // the unit sends the editor's messages back (MERGER): they are not taken as the unit's
  assert.equal(eff.receive(Uint8Array.from(m)), null);
  assert.ok(eff.match(Uint8Array.from(m)));
  // messages that could stop the unit never go out
  for (const bad of [[0x0c, 0x0d, 0x5e, 1], [0x0c, 0x0e, 0, 0], [0x0c, 0x4e, 0, 0], [0x08, 0x05, 0]]) assert.ok(def.neverSend([0xf0, 0x1a, 0, ...bad, 0xf7]));
  assert.ok(def.neverSend(F.msg.preset(3, F.pack(d), ctx)) && !def.neverSend(m));
});

test('SGE Mach II: chain, effects in the preset and PERFORMANCE MIDI', () => {
  const d = F.initEdit(0);
  writeParam(d, param('use0'), 1); writeParam(d, param('an3'), 1);
  const names = () => [...new Set(visible(d).map((p) => p.group))].filter((g) => !/PERF|Chain/.test(g));
  assert.deepEqual(names().sort(), [TYPES[CONFIGS[0][0]].name, TYPES[25].name].sort());
  const t = CONFIGS[0].find((x) => x !== CONFIGS[0][0]), k = CONFIGS[0].indexOf(t);
  writeParam(d, param(`use${k}`), 1); writeParam(d, param(`t${t}p0`), TYPES[t].params[0].max);
  writeParam(d, param('pm2'), 1); writeParam(d, param('pm2p'), F.paramList(0).find((p) => p.t === t).n);
  const to = CONFIGS.findIndex((c, i) => i && c.includes(t) && F.offsetOf(i, t, 0) !== F.offsetOf(0, t, 0));
  if (to > 0) {
    writeParam(d, param('config'), to);
    assert.equal(readParam(d, param(`t${t}p0`)), TYPES[t].params[0].max, 'the value moves with its effect');
    assert.equal(d[F.E.pm + 14], F.paramList(to).find((p) => p.t === t).n, 'and so does the assignment');
  }
  writeParam(d, param(`use${CONFIGS[F.cfgOf(d)].indexOf(t)}`), 0);
  assert.equal((d[F.E.pmUsed] >> 2) & 1, 0, 'a deleted effect takes its assignments along');
  F.setName(d, 'My Mach II preset'); assert.equal(eff.name(d), 'My Mach II prese');
});

test('SGE Mach II with its simulator: edits, store, slots, settings', async () => {
  const t = new LoopbackTransport({ id: 'art-sge-mach2', model: 'SGE Mach II', sysex: '1A' }, def), c = new DeviceClient(t, { minGap: 1, timeout: 800 }), sim = t.sim.state;
  const send = async (o) => { for (const m of typeof o[0] === 'number' ? [o] : o) await c.send(Uint8Array.from(m)); await c.drain(); };
  const api = { ctx, data: null, send, request: async (b, match, decode) => decode((await c.request(Uint8Array.from(b), { match: (_m, r) => match(r) })).raw, ctx) };
  const d = eff.decode((await c.request(Uint8Array.from(eff.request(ctx)), { match: (_m, r) => eff.match(r) })).raw);
  assert.equal(F.titleOf(d), FACTORY_TITLES[0]);
  writeParam(d, param('dry'), 0); await send(param('dry').send(0, ctx, d));
  assert.equal(sim.edit[0], 0);
  await send(A.storeMessage(149, d, ctx));
  assert.deepEqual(F.unpack(sim.presets[149]), F.prepare(d));
  const f = A.startPreset(['gate', 'delay'], 'GATE AND DELAY');
  const st = eff.slots.store(0, 160, ctx, f).map((m) => Uint8Array.from(m));
  assert.match(def.sendQuestion(st).text, /Replace 1 preset on/);
  await def.beforeWrite(api, st); await send(st); assert.deepEqual(await def.afterSend(api, st), { lost: [], unread: [] });
  assert.deepEqual(await eff.slots.fetch(api, 0, 160), f);
  assert.deepEqual(await eff.slots.fetch(api, 0, 7), A.demoRom(7));
  assert.deepEqual(sim.edit, f, 'the edit buffer is put back');
  const names = []; await eff.slots.scanBank(api, 0, (i, s) => { names[i] = s; });
  assert.deepEqual([names[0], names[160], names[199]], [FACTORY_TITLES[0].trim(), 'GATE AND DELAY', '']);
  await send(eff.slots.recall(0, 160, ctx)); assert.equal(sim.sys[F.SYS.current], 160);
  const s = await sys.fetch(api); assert.equal(s[F.SYS.map + 5], 5);
  s[F.S.merge] = 0; s[F.SYS.map + 5] = 199; await send(sys.sendAll.build(s, ctx));
  assert.deepEqual([sim.sys[F.S.merge], sim.sys[F.SYS.map + 5]], [0, 199]);
  // Put back: preset 161 is empty again, the edit buffer is the editor's
  api.data = d; api.confirm = async () => true; api.toast = () => {};
  assert.ok(await eff.actions.find((a) => a.label === 'Put back').run(api));
  assert.deepEqual([sim.presets[160], sim.edit], [null, F.prepare(d)]);
  c.dispose();
});

test('SGE Mach II: complete dump, library items, common model', () => {
  const sim = def.simulate(); sim.state.presets[130] = F.pack(A.startPreset(['delay'], 'MY DELAY')); sim.state.sys[F.S.merge] = 0;
  const out = def.requests.flatMap((r) => { const b = r.bytes(ctx); return (typeof b[0] === 'number' ? [b] : b).flatMap((m) => sim.handle(Uint8Array.from(m))); }).map((m) => Uint8Array.from(m));
  assert.ok(out.every(def.recognise));
  A.factory.clear();
  const items = def.libraryItems(out);
  assert.equal(items.length, 202);
  const p = items.find((x) => x.key === 'p130'); assert.deepEqual([p.name, p.object, items.find((x) => x.key === 'p0').object], ['MY DELAY', 'effect', null]);
  assert.equal(items.at(-1).msgs.length, F.SETTINGS.length);
  for (let n = 0; n < 110; n += 7) assert.deepEqual(eff.fromCommon(eff.toCommon(A.demoRom(n)), null).data, A.demoRom(n));
  const r = eff.fromCommon({ model: 1, kind: 'effect', effects: { distortion: { type: 'Overdrive', drive: 0.6 }, reverb: { type: 'Plate', time: 0.1, level: 1 }, delay: { time: 0.2, feedback: 0.5, level: 0.5 } } }, null).data;
  const c = eff.toCommon(r).effects; assert.ok(c.distortion && c.reverb && c.delay && !c.modulation); assert.match(c.reverb.type, /PLATE/); assert.ok(Math.abs(c.delay.time - 0.2) < 0.02);
  assert.equal(F.fit(Uint8Array.from(r)), 0);
  assert.ok(idOfType('EQUALIZER') >= 22);
});

test('SGE Mach II: registry and doc', () => {
  assert.ok(fs.readFileSync(new URL('../js/devices/registry.js', import.meta.url), 'utf8').includes("'art-sge-mach2'"));
  if (fs.existsSync(new URL('../docs/devices/art-sge-mach2.md', import.meta.url))) assert.match(fs.readFileSync(new URL('../docs/devices/art-sge-mach2.md', import.meta.url), 'utf8'), /No hardware check yet/);
});
