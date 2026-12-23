// Kurzweil K1000 family (one definition for seven units): the editor's parameters, messages and live editing, against their own
// demo units. The check against the units' operating systems is kurzweil-k1000-emu.test.js and kurzweil-k1000-os-emu.test.js.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../js/devices/defs/kurzweil-k1000-model.js';
import * as C from '../js/devices/defs/kurzweil-k1000-codec.js';
import { view, numbersOf, slotId, slotOf, slotsIn } from '../js/devices/defs/kurzweil-k1000-params.js';
import { requestAndRecord } from '../js/devices/generic/fulldump.js';

const IDS = ['kurzweil-k1000', 'kurzweil-k1200', 'kurzweil-1000px', 'kurzweil-1000sx', 'kurzweil-1000hx', 'kurzweil-1000gx', 'kurzweil-k1000-os2'];
const DEFS = await Promise.all(IDS.map(async (id) => [id, (await import(`../js/devices/defs/${id}.js`)).default]));
const px = DEFS.find(([id]) => id === 'kurzweil-1000px')[1], hx = DEFS.find(([id]) => id === 'kurzweil-1000hx')[1], old = DEFS.at(-1)[1];
const flat = (x) => (Array.isArray(x?.[0]) || ArrayBuffer.isView(x?.[0]) ? Array.from(x) : x?.length ? [x] : []);

/** An editor page connected to a demo unit. */
function page(def, key) {
  const unit = def.simulate(), o = def.objects.find((x) => x.key === key), ctx = { deviceId: 0, channel: 0, names: {} }, sent = [], heard = [];
  const deliver = (raw) => { const r = Uint8Array.from(raw); heard.push(r); const a = def.answer(r, ctx); if (a) to([a]); };
  const to = (msgs) => { for (const m of flat(msgs)) { sent.push(Array.from(m)); for (const r of unit.handle(Uint8Array.from(m)) || []) deliver(r); } };
  const client = { send: async (m) => { to([m]); }, request: async (m, opt) => { const from = heard.length; to([m]); const raw = heard.slice(from).find((r) => opt.match(null, r)); if (!raw) throw new Error('no reply'); return { raw }; } };
  const api = { ctx, data: o.init(), g: { client, objectData: {}, emit() {} }, send: to, setData(d) { this.data = d; this.g.objectData[key] = d; }, confirm: async () => true, form: async (_t, f) => Object.fromEntries(f.map((x) => [x.key, x.value])) };
  const param = (k) => o.params.find((p) => p.key === k);
  return {
    unit, o, ctx, sent, api, to, param, badge: () => o.badge(api.g)?.text,
    set(k, v) { const p = param(k), d = Uint8Array.from(api.data); p.set(d, v); api.setData(d); to(o.sendParam(p, v, d, ctx)); return p; },
    async open(id) { api.setData(await o.slots.fetch(api, ...slotOf(M.T.PROGRAM, id))); sent.length = 0; },
    held: (type, id) => unit.state.ram.get(`${type}:${id}`),
  };
}

for (const [id, def] of DEFS) {
  test(`${id}: every parameter shows a value it offers, writes it back unchanged, and has a home section`, () => {
    const unit = def.simulate(), bytes = [...unit.state.ram.values(), ...unit.state.rom.values()];
    for (const o of def.objects) {
      const type = o.init()[0], samples = [o.init(), ...bytes.filter((b) => b[0] === type).slice(0, 12).map((b) => M.readObject(type, b))], sections = new Set(o.sections.map((s) => s.key)), keys = new Set();
      for (const p of o.params) { assert.ok(!keys.has(p.key), `${o.key} ${p.key} twice`); keys.add(p.key); assert.ok(sections.has(p.section), `${o.key} ${p.key}: section ${p.section}`); assert.ok(p.label, `${o.key} ${p.key}: label`); }
      for (const d of samples) for (const l of type === M.T.PROGRAM ? M.layerIds(d) : [1]) {
        view.layer = l;
        for (const p of o.params) {
          const now = p.dynamic?.(d, { names: {} }) ?? {}; if (now.hidden) continue;
          const v = p.get(d), list = now.options ?? p.options, before = Uint8Array.from(d);
          if (list) assert.ok(list.some(([x]) => x === v), `${o.key} ${p.key} ${p.label}: ${v}`); else assert.ok(v >= (now.min ?? p.min) && v <= (now.max ?? p.max), `${o.key} ${p.key} ${p.label}: ${v}`);
          p.set(d, v); assert.deepEqual(d, before, `${o.key} ${p.key} ${p.label}: set to its own value`);
        }
      }
    }
    view.layer = 1;
  });
  test(`${id}: objects travel as messages, are recognised and come back the same`, () => {
    for (const o of def.objects) {
      const d = o.init(), msgs = o.toSyx(d, { deviceId: 5 });
      assert.ok(msgs.every((m) => m[2] === 5));
      assert.ok(msgs.filter((m) => m[3] !== C.MODEL).every((m) => def.recognise(Uint8Array.from(m)) && !def.skipOnSend(Uint8Array.from(m))), o.key);
      assert.deepEqual(Array.from(o.fromSyx(msgs)).slice(2), Array.from(d).slice(2), o.key);
      const items = def.libraryItems(msgs); assert.equal(items.length, 1); assert.equal(items[0].object, o.key);
      assert.ok(msgs.every((m) => (def.rewriteOnSend(m, { deviceId: 9 }) ?? [m])[0][2] === 9));
      const bad = msgs.map((m) => Uint8Array.from(m)); bad[5][20] ^= 1; assert.equal(def.recognise(bad[5]), false, 'a damaged one is not taken');
    }
  });
  test(`${id}: the complete dump holds the unit's own objects, and sending it back restores them`, async () => {
    const unit = def.simulate(), subs = new Set(), ctx = { deviceId: 0, channel: 0 };
    const emit = (raw) => { const r = Uint8Array.from(raw), a = def.answer(r, ctx); for (const f of [...subs]) f(r); if (a) queueMicrotask(() => client.send(a)); };
    const client = { send: async (m) => { for (const r of unit.handle(Uint8Array.from(m)) || []) queueMicrotask(() => emit(r)); } }, transport = { on: (_n, f) => { subs.add(f); return () => subs.delete(f); } };
    const steps = def.fullDump.filter((s) => !s.optional), results = [];
    for (const step of steps) results.push({ step, label: step.label, messages: await requestAndRecord({ transport, client, ctx }, { ...step, timeout: 300, quiet: 300 }) });
    def.afterFullDump({ results });
    const items = def.libraryItems(results.flatMap((r) => r.messages)), want = [...unit.state.ram].map(([k, v]) => [k, Array.from(v)]).sort();
    const back = def.simulate(); back.state.ram.clear(); for (const r of results) for (const m of r.messages) back.handle(m);
    assert.deepEqual([...back.state.ram].map(([k, v]) => [k, Array.from(v)]).sort(), want);
    assert.equal(items.length, want.length); assert.ok(items.every((x) => x.data));
  });
}

test('IDs, places and program numbers', () => {
  for (const id of [1, 99, 100, 199, 200, 255]) assert.equal(slotId(M.T.PROGRAM, ...slotOf(M.T.PROGRAM, id)), id);
  for (const id of [0, 99, 100, 255]) assert.equal(slotId(M.T.SETUP, ...slotOf(M.T.SETUP, id)), id);
  assert.equal([0, 1, 2].reduce((n, b) => n + slotsIn(M.T.PROGRAM, b), 0), 255);
  const n = numbersOf('pro1_8'); assert.equal(n.numberOf(1), 201); assert.equal(n.idAt(201), 1); assert.equal(n.numberOf(255, true), 401); assert.equal(n.idAt(401), 255);
});

test('live editing: the whole object after a change, nothing for a sound from elsewhere', async () => {
  const p = page(px, 'program'); await p.open(200);
  assert.equal(p.badge(), 'Live: 200');
  const same = (why) => assert.deepEqual(Array.from(p.held(M.T.PROGRAM, p.liveId ?? 200)).slice(2), Array.from(M.objectBytes(p.api.data)).slice(2), why);
  p.set('1001', -12); same('a layer value'); p.set('6100', 40); same('a value of the compiled effect');
  p.set('1008', 0); same('modular'); p.set('on.39', 1); same('a module added'); p.set('att.39', 4); same('segments'); p.set('390e', 2); same('loop');
  assert.equal(p.param('3910').dynamic(p.api.data, p.ctx).hidden, undefined);
  for (const a of p.o.actions.filter((x) => /layer/i.test(x.label))) { await a.run(p.api); same(a.label); }
  const d = M.setName(Uint8Array.from(p.api.data), 'Renamed'); p.api.setData(d); p.to(p.o.nameField.send(d, p.ctx)); same('name');
  assert.equal(p.badge(), 'Live: 200');
  p.api.setData(p.o.init()); p.sent.length = 0; p.set('1001', -3);
  assert.equal(p.sent.length, 0); assert.equal(p.badge(), 'Only here');
  p.to(p.o.slots.store(2, 50, p.ctx, Uint8Array.from(p.api.data))); p.liveId = 250; same('stored'); assert.equal(p.badge(), 'Live: 250');
  p.set('1001', -9); same('live from then on');
  await p.o.actions.find((a) => /Delete on/.test(a.label)).run(p.api);
  assert.equal(p.held(M.T.PROGRAM, 250), undefined); assert.equal(p.badge(), 'Only here');
});

test('a program in ROM is not written; full memory ends live editing', async () => {
  const p = page(px, 'program'); await p.open(1);
  p.set('1001', -12); assert.equal(p.sent.length, 0); assert.equal(p.badge(), 'Only here');
  await p.open(201); p.o.receive(Uint8Array.from(C.packet(0x7e, 3, C.op(C.OP.WRITTEN, M.T.PROGRAM, 201, 0), 0)));
  assert.equal(p.badge(), 'Only here');
});

test('names are read as one list; a program is chosen by its number', async () => {
  const p = page(px, 'program'), got = {};
  await p.o.slots.scanBank(p.api, 2, (i, n) => { got[slotId(M.T.PROGRAM, 2, i)] = n; });
  assert.equal(got[200], 'Demo Vibrato'); assert.equal(got[210], '(empty)');
  assert.deepEqual(p.o.slots.recall(0, 0, p.ctx), [[0xc0, 102], [0xc0, 1]]); assert.deepEqual(p.o.slots.recall(2, 55, p.ctx), [[0xc0, 104], [0xc0, 1]]);
  assert.deepEqual(old.objects[0].slots.recall(0, 5, p.ctx), [[0xc0, 5]]);
});

test('Master: read, changed live, and channels switched by their own message', async () => {
  const p = page(px, 'master'); p.api.setData(await p.o.fetch(p.api)); assert.equal(p.badge(), 'Live');
  p.set('c5.on', 0); assert.equal(p.sent.at(-1)[3], C.MODEL); assert.equal(p.held(M.T.MASTER, 16)[68] & 128, 128);
  p.set('c5.program', 201); assert.equal(M.u16(p.held(M.T.MASTER, 16), 168), 201);
  const q = page(old, 'master'); q.api.setData(await q.o.fetch(q.api)); q.set('c5.program', 129); assert.equal(q.held(M.T.MASTER, 16)[36], 129);
  assert.equal(px.objects.at(-1).fromSyx(old.objects.at(-1).toSyx(old.objects.at(-1).init(), {})), null, 'the other operating system\'s Master is not taken');
  assert.ok(old.prefer(old.objects.at(-1).toSyx(old.objects.at(-1).init(), {})) > px.prefer(old.objects.at(-1).toSyx(old.objects.at(-1).init(), {})));
});

test('names of lists keep their entries', () => {
  for (const key of ['list', 'bins']) { const o = px.objects.find((x) => x.key === key), d = o.init(), p = o.params[key === 'list' ? 99 : 29]; p.set(d, 77); for (const n of ['A', 'Sixteen letters!', 'Ab', '']) { M.setName(d, n); assert.equal(M.nameOf(d), n); assert.equal(p.get(d), 77, `${key} ${n}`); assert.ok(M.readObject(d[0], M.objectBytes(d)), n); } }
});

test('translator: a program comes back whole, on another model with the nearest sounds, and a foreign sound is built', () => {
  const o = px.objects[0], unit = px.simulate(), d = M.readObject(M.T.PROGRAM, unit.state.ram.get('80:201')), c = o.toCommon(d);
  assert.equal(c.osc.length, 2); assert.ok(c.osc[0].wave.startsWith('rom:'));
  assert.deepEqual(M.objectBytes(o.fromCommon(c).data), M.objectBytes(d));
  const r = hx.objects[0].fromCommon(c); assert.ok(r.choices.length); r.choices[0].apply(r.data, r.choices[0].options[3][0]); assert.equal(M.get(r.data, 0x1000, 1), r.choices[0].options[3][0]);
  const f = o.fromCommon({ model: 1, kind: 'patch', name: 'Foreign', osc: [{ wave: 'supersaw', level: 1 }, { wave: 'square', coarse: 12, level: 0.5 }], filter: { cutoff: 0.4 }, pitch: { lfo1: 0.3 }, lfo: [{ wave: 'sine', rate: 0.5 }], amp: { level: 1, env: { attack: 0.2, decay: 0.4, sustain: 0.5, release: 0.3 } } });
  assert.ok(M.parse(f.data)); assert.equal(M.nameOf(f.data), 'Foreign'); assert.equal(M.get(f.data, 0x1005, 2), 12); assert.equal(M.get(f.data, 0x3e03, 1), 30); assert.equal(M.get(f.data, 0x3803, 1), 50);
  const again = o.toCommon(f.data); assert.ok(Math.abs(again.amp.env.sustain - 0.5) < 0.01); assert.ok(Math.abs(again.pitch.lfo1 - 0.3) < 0.01);
  for (const [, def] of DEFS) assert.ok(M.parse(def.objects[0].fromCommon({ model: 1, osc: [{ wave: 'noise' }], effects: { modulation: { type: 'Chorus', level: 1 } } }).data));
});
