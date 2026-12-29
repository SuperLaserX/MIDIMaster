// Roland R-70: addresses of the manual, every byte has a setting, reading, storing with a copy, dump, translator.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { INSTRUMENTS, NUANCE } from '../js/devices/defs/roland-r70.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { installFakeDom } from './helpers/fakedom.js';

installFakeDom();

const T = def._test, ctx = { deviceId: 0x10 }, all = (n) => Array.from({ length: n }, (_, i) => i), obj = (k) => def.objects.find((o) => o.key === k);
function apiFor(sim, put = []) {
  const subs = [], transport = { output: { name: 'MIDI' }, input: { name: 'MIDI' }, connected: true, on: (ev, f) => { const x = { ev, f }; subs.push(x); return () => subs.splice(subs.indexOf(x), 1); },
    send: (raw) => { for (const r of sim.handle(Uint8Array.from(raw))) setImmediate(() => subs.forEach((x) => { if (x.ev === 'midi' || x.ev === 'sysex') x.f(Uint8Array.from(r)); })); } };
  const client = new DeviceClient(transport, { deviceId: 0x10, minGap: 0, timeout: 300, bytesPerSecond: 1e7, replyBps: 1e7 }, { deviceName: 'R-70' }), c = { ...ctx, data: {}, loaded: new Set() };
  const g = { client, transport, ctx: c, entry: { id: 'roland-r70', model: 'R-70' }, job: null, toast() {}, emit() {}, on: () => () => {}, setBusy() {}, error: (e) => { throw e; }, host: { library: { put: async (x) => put.push(x) } } };
  return { g, ctx: c, toast() {}, confirm: async (t) => { assert.notEqual(t, 'Store without a copy?'); return true; }, request: async (b, ok, get) => { for (const r of sim.handle(Uint8Array.from(b))) if (ok(r)) return get(r); throw new Error('No reply'); } };
}

test('addresses and lists as in the manual', () => {
  assert.equal(INSTRUMENTS.length, 210); assert.equal(new Set(INSTRUMENTS).size, 210);
  for (const [i, n] of [[0, 'Deep K'], [27, 'TR909K'], [50, 'DanceS'], [67, 'BrSwiS'], [77, 'Click'], [78, 'Dry T1'], [100, 'Rim T3'], [113, 'BrshT4'], [114, 'PopCHH'], [126, 'CrshC1'], [141, 'Tambrn'], [156, 'Casta'], [176, '55Clav'], [191, 'HiQ'], [209, 'Syn Bs']]) assert.equal(INSTRUMENTS[i], n);
  assert.deepEqual([50, 51, 67, 71, 73, 116, 119, 136, 165, 205].filter(NUANCE), []); assert.ok([0, 49, 52, 72, 115, 117, 153, 184, 209].every(NUANCE));
  assert.deepEqual(T.ask(ctx, 241 * 18, 18).slice(2, 13), [0x10, 0x50, 0x11, 0, 0, 0x21, 0x72, 0, 0, 0, 0x12]);
  const at = (a) => [...T.ask(ctx, a, 1)].slice(5, 9); assert.deepEqual(T.GROUPS[2].blocks.map((b) => at(b.at)), [[1, 0, 4, 0], [1, 0, 5, 0], [1, 1, 2, 0], [1, 2, 2, 0]]);
  assert.deepEqual(T.MIDI.blocks.map((b) => at(b.at)), [[2, 0, 0, 0], [2, 0, 1, 0], [2, 0, 2, 0]]);
  assert.deepEqual(T.ask(ctx, T.AT.system, 1).slice(-6, -2), [0, 0, 0, 1]);
});
test('every byte has a setting, each value comes back, and each change reaches the unit', () => {
  for (const o of def.objects) {
    const seen = new Set(), d0 = o.init(), wide = { instrument: 2, pads: 1, drumset: 1 }[o.key] ?? 0; for (const p of o.params) for (let i = 0; i < (p.size ?? 1); i++) seen.add(p.offset + i);
    assert.deepEqual(all(o.size - wide).filter((i) => !seen.has(i)), [], o.key); assert.equal(d0.length, o.size);
    const unit = def.simulate(); for (const m of o.sendAll.build(d0, ctx)) unit.handle(Uint8Array.from(m));
    for (const p of o.params) { assert.ok(readParam(d0, p) >= p.min && readParam(d0, p) <= p.max, `${o.key} ${p.key}`);
      for (const v of [p.max, p.min]) { const d = Uint8Array.from(d0); writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key); assert.ok(d.every((x, i) => x < 128 || i >= o.size - wide), p.key); for (const m of p.send(v, ctx, d)) { assert.ok(def.recognise(Uint8Array.from(m)), p.key); unit.handle(Uint8Array.from(m)); } } }
  }
  const pitch = obj('instrument').params[0], d = obj('instrument').init(); writeParam(d, pitch, -480); assert.deepEqual([...d.slice(1, 5)], [0, 2, 14, 15]); // FE20
});
test('reading and storing one of many, with a copy first', async () => {
  const unit = def.simulate(), put = [], api = apiFor(unit, put);
  for (const [k, b, i] of [['instrument', 1, 31], ['pads', 0, 2], ['drumset', 0, 3]]) {
    const o = obj(k), old = await o.slots.fetch(api, b, i), d = Uint8Array.from(old); d[k === 'instrument' ? 14 : 0] ^= 1; const msgs = o.slots.store(b, i, ctx, d).map((m) => Uint8Array.from(m)); assert.ok(msgs.every((m) => m.length <= 140));
    assert.equal(await def.beforeWrite(api, msgs, {}), true); for (const m of msgs) unit.handle(m); assert.deepEqual(await o.slots.fetch(api, b, i), d); assert.deepEqual(o.fromSyx(msgs), d);
    await o.actions.find((a) => a.label === 'Put back').run(api); assert.deepEqual(await o.slots.fetch(api, b, i), old);
  }
  assert.equal(put.length, 3); assert.match(put[0].name, /instrument 241/);
  const one = obj('instrument').params[1], x = obj('instrument').init(); assert.equal(await def.beforeWrite(api, one.send(3, ctx, x), {}), true); assert.equal(put.length, 3);
  const c = { ...api.ctx, data: { drumset: await obj('drumset').slots.fetch(api, 0, 2) }, loaded: new Set(['drumset']) }; assert.equal(obj('drumset').name(await obj('drumset').fetch({ ...api, ctx: c })), 'User drum set 3');
});
test('complete dump, its parts, and back', () => {
  const unit = def.simulate(), got = [];
  for (const s of def.fullDump) { const r = unit.handle(Uint8Array.from(s.bytes(ctx))); assert.ok(r.length && r.every(s.accept), s.label); if (s.expect) assert.equal(s.expect(r), true, s.label); got.push(...r); }
  assert.ok(got.every((m) => def.recognise(m) && !def.skipOnSend(m) && def.describe(m))); assert.equal(def.libraryItems(got).length, 4 + 3 + 4 + 1 + 2);
  const other = def.simulate(); for (const k of other.mem.keys()) other.mem.set(k, 0); for (const m of got) other.handle(m); assert.deepEqual(other.mem, unit.mem);
  const bad = Uint8Array.from(got[0]); bad[12] ^= 1; assert.equal(def.recognise(bad), false); assert.match(def.skipOnSend(T.set(ctx, 0x7f * 2097152, [0])), /manual/);
});
test('drum set translator', () => {
  const o = obj('drumset'), d = o.init(), c = o.toCommon(d); assert.deepEqual(o.fromCommon(c, d).data, d); const back = o.fromCommon({ ...c, extra: undefined }, d); assert.deepEqual(o.toCommon(back.data).notes.map((n) => n.name), c.notes.map((n) => n.name));
});
