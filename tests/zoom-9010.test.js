// Zoom 9010 (js/devices/defs/zoom-9010.js): effects, patches, messages, simulator, translator. The unit's own software: zoom-9010-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { LoopbackTransport } from '../js/core/midi/loopback.js';
import def, { _test, demoPatch, startPatch, storeMessage, labelOf } from '../js/devices/defs/zoom-9010.js';
import * as F from '../js/devices/defs/zoom-9010-format.js';

const [eff] = def.objects, ctx = { channel: 0 };
const view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p);
const param = (key) => eff.params.find((p) => p.key === key);
const shown = (d) => eff.params.map((p) => view(p, d)).filter((v) => !v.hidden);

test('Zoom 9010: tables', () => {
  assert.deepEqual(Object.values(F.CLASSES).map((c) => c.length), [16, 14, 11, 3]);
  for (const [k, list] of Object.entries(F.CLASSES)) for (const f of list) {
    assert.ok(f.params.length <= 16); const end = f.params.at(-1); assert.ok(end.at + end.bits <= F.SLOT_SIZE[k] * 8, f.name);
    for (const p of f.params) { assert.ok(p.def >= p.min && p.def <= p.max, `${f.name} ${p.label}`); assert.ok(p.min < 0 ? p.max < 2 ** (p.bits - 1) && p.min >= -(2 ** (p.bits - 1)) : p.max < 2 ** p.bits, `${f.name} ${p.label} bits`); assert.ok(!/undefined/.test(labelOf(p.label))); }
  }
  assert.deepEqual([F.TEXTS.rt.length, F.TEXTS.rt[69], F.TEXTS.rtA.at(-1), F.TEXTS.lfo.length, F.TEXTS.lfo[114], F.TEXTS.mdly.length, F.TEXTS.mdly[238], F.TEXTS.mix.length, F.TEXTS.hz.length, F.TEXTS.hz[54], F.TEXTS.hzHi[0], F.TEXTS.hzLo[36]], [70, '30.0 s', '10.0 s', 115, '15.0 Hz', 239, '99.0 ms', 235, 55, '8000 Hz', '250 Hz', '1000 Hz']);
  assert.deepEqual(F.GROUPS.map((G) => { const r = G.routing.at(-1); return r ? r.at + r.bits : G.at[0] * 8 + 34 * 8; }), [424, 1024, 704, 920]);
  assert.equal(labelOf('L-LoEQ F'), 'L low EQ freq');
});

test('Zoom 9010: patches and their settings', () => {
  for (let n = 0; n < 60; n++) {
    const d = demoPatch(n); assert.equal(F.fit(Uint8Array.from(d)), 0);
    const all = shown(d); assert.equal(new Set(all.map((p) => p.key)).size, all.length);
    for (const p of all) { const v = readParam(d, p); if (p.options) assert.ok(p.options.some(([o]) => o === v), `${n + 1} ${p.key}`); else if (p.kind !== 'char') assert.ok(v >= p.min && v <= p.max, `${n + 1} ${p.key}`); }
  }
  // every shown setting changes only its own bits
  for (const n of [4, 1, 2, 3]) { const d = demoPatch(n), list = shown(d).filter((p) => p.key !== 'group' && !/Type$/.test(p.key));
    for (const p of list) { const x = Uint8Array.from(d), v = readParam(x, p), w = p.options ? (p.options.find(([o]) => o !== v) ?? [v])[0] : v === p.max ? p.min : v + 1; writeParam(x, p, w); assert.equal(readParam(x, p), w, p.key); for (const q of list) if (q !== p) assert.equal(readParam(x, q), readParam(d, q), `${p.key} moves ${q.key}`); } }
  const wild = new Uint8Array(F.SIZE).fill(127); assert.ok(F.fit(wild) > 0); assert.equal(F.fit(wild), 0);
  const card = demoPatch(1); card[19] = 0x83; assert.equal(F.prepare(card)[19], 0x83, 'an effect of an algorithm card stays'); assert.equal(view(param('s0Type'), card).options.at(-1)[1], 'Card effect 3');
});

test('Zoom 9010: Group and effect changes', () => {
  const d = startPatch('EDIT', 1, ['REVERB D']); writeParam(d, param('group'), 4); assert.deepEqual([F.groupOf(d), F.nameOf(d), F.fit(Uint8Array.from(d))], [4, 'EDIT', 0]);
  assert.ok(view(param('s6Type'), d).options.some(([, t]) => t === 'GATE REVERB')); assert.ok(!view(param('s5Type'), d).options.some(([, t]) => t === 'GATE REVERB'));
  writeParam(d, param('s2Type'), 3); assert.equal(F.slotOf(d, 2).fx.name, 'ECHO A'); assert.equal(readParam(d, param('s2p1')), 250); assert.equal(view(param('s2p1'), d).label, 'Delay');
  d[F.slotOf(d, 2).at + 5] = 0; writeParam(d, param('s2m2t'), 4); writeParam(d, param('s2m1t'), 2); assert.equal(d[F.slotOf(d, 2).at + 5], 0x42);
  writeParam(d, param('s2m1a'), -30); assert.equal(readParam(d, param('s2m1a')), -30);
});

test('Zoom 9010: messages', () => {
  const d = demoPatch(3), m = F.msg.edit(d, { channel: 4 });
  assert.deepEqual([m.slice(0, 5), m.length], [[0xf0, 0x52, 4, 1, 0x21], 153]); assert.ok(m.slice(1, -1).every((v) => v < 128)); assert.deepEqual(F.editFrom(m), d);
  const all = F.msg.all(Array.from({ length: 60 }, (_, n) => demoPatch(n)), { channel: 7 }); assert.equal(all.length, 8784); assert.deepEqual(F.patchesFrom(all)[59], demoPatch(59));
  assert.ok(!def.neverSend(all)); assert.ok(def.neverSend(all.slice(0, 900).concat(0xf7))); assert.ok(def.neverSend(m.slice(0, 90).concat(0xf7))); assert.ok(!def.neverSend(m));
  const wild = F.msg.edit(new Uint8Array(128).fill(100), ctx); assert.ok(def.neverSend(wild)); assert.ok(!def.neverSend(def.rewriteOnSend(wild, ctx)[0]));
  assert.deepEqual(def.rewriteOnSend(all, ctx)[0], F.msg.all(Array.from({ length: 60 }, (_, n) => demoPatch(n)), ctx));
  assert.match(def.describe(m), /ch 5\) edit buffer "DEMO 4"/); assert.match(def.describe(F.msg.store(1, ctx)), /user patch 02/);
});

test('Zoom 9010 with its simulator: edits, store, wrong Group, Put back', async () => {
  const t = new LoopbackTransport({ id: 'zoom-9010', model: '9010', sysex: '52' }, def), c = new DeviceClient(t, { minGap: 1, timeout: 800 }), sim = t.sim.state;
  const send = async (o) => { for (const m of typeof o[0] === 'number' ? [o] : o) await c.send(Uint8Array.from(m)); await c.drain(); }, said = [];
  const api = { ctx, data: null, send, toast: (s) => said.push(s), confirm: async () => true, request: async (b, match, decode) => decode((await c.request(Uint8Array.from(b), { match: (_m, r) => match(r) })).raw, ctx) };
  const d = await _test.readEdit(api); assert.equal(eff.name(d), 'DEMO 1');
  const p = param('s0p13'); writeParam(d, p, 33); await send(p.send(33, ctx, d)); assert.deepEqual(sim.edit, F.prepare(d));
  const x = startPatch('STORED', 1, ['REVERB D']), st = eff.slots.store(0, 41, ctx, x).map((m) => Uint8Array.from(m)); assert.match(def.sendQuestion(st).text, /Replace 1 user patch on/);
  assert.equal(await def.beforeWrite(api, st), true); await send(st); assert.deepEqual(await def.afterSend(api, st), { lost: [], unread: [] }); assert.deepEqual(await eff.slots.fetch(api, 0, 41), x);
  assert.equal(await def.beforeWrite(api, storeMessage(3, startPatch('G4', 4), ctx)), false); assert.match(said.at(-1), /unit is in Group 1.*for Group 4/); assert.equal(_test.undo.length, 1);
  assert.ok(await eff.actions[0].run(api)); assert.deepEqual(sim.patches[41], demoPatch(41)); assert.equal(_test.undo.length, 0);
  const names = []; await eff.slots.scanBank(api, 0, (i, s) => { names[i] = s; }); assert.deepEqual([names.length, names[59]], [60, 'DEMO 60  (Group 4)']);
  c.dispose();
});

test('Zoom 9010: complete dump, library items, common model', () => {
  const sim = def.simulate(), out = def.requests.flatMap((r) => sim.handle(Uint8Array.from(r.bytes(ctx)))).map((m) => Uint8Array.from(m));
  assert.ok(out.every(def.recognise)); assert.ok(def.requests.every((r) => r.expect(out))); assert.ok(def.identity(sim.handle([0xf0, 0x7e, 0, 6, 1, 0xf7])[0]));
  const items = def.libraryItems(out); assert.equal(items.length, 61); assert.ok(items.flatMap((i) => i.msgs).every((m) => !def.neverSend(m)));
  for (let n = 0; n < 60; n += 7) assert.deepEqual(eff.fromCommon(eff.toCommon(demoPatch(n)), null).data, demoPatch(n));
  const r = eff.fromCommon({ model: 1, kind: 'effect', effects: { distortion: { type: 'Overdrive', drive: 0.5 }, eq: { bands: [{ kind: 'peak', hz: 800, gain: 6 }] }, chorus: { rate: 0.3, depth: 0.5, level: 0.5 }, delay: { type: 'Delay', time: 0.2, feedback: 0.3, level: 0.4 }, reverb: { type: 'Reverb', time: 0.2, level: 0.3 } } }, null).data;
  assert.deepEqual([...F.groupInfo(r).slots].map((_, i) => F.slotOf(r, i).fx.name), ['DISTORTION', 'EQUALIZER A', 'CHORUS A', 'ECHO A', 'THRU', 'THRU', 'REVERB1 B']);
  const c = eff.toCommon(r).effects; assert.ok(Math.abs(c.delay.time - 0.2) < 0.01); assert.deepEqual(c.eq.bands[1], { kind: 'peak', hz: 800, gain: 6 }); assert.ok(Math.abs(c.reverb.time - 0.2) < 0.01); assert.equal(F.fit(Uint8Array.from(r)), 0);
  assert.equal(F.groupOf(eff.fromCommon({ model: 1, kind: 'effect', effects: { reverb: { time: 0.3, level: 1 } } }, null).data), 1);
});

test('Zoom 9010: registry and doc', () => {
  assert.ok(fs.readFileSync(new URL('../js/devices/registry.js', import.meta.url), 'utf8').includes("'zoom-9010'"));
  const doc = new URL('../docs/devices/zoom-9010.md', import.meta.url);
  if (fs.existsSync(doc)) assert.match(fs.readFileSync(doc, 'utf8'), /No hardware check yet/);
});
