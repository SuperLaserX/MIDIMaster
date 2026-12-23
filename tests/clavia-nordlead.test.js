// Nord Lead, Nord Lead 2, Nord Lead 2X: program form, messages, stores through the simulator, translators. The units' own
// OSes are run in tests/clavia-nordlead-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import nl1 from '../js/devices/defs/clavia-nordlead1.js';
import nl2 from '../js/devices/defs/clavia-nordlead2.js';
import nl2x from '../js/devices/defs/clavia-nordlead2x.js';
import { simulator, storedForm, frame, cleanPatch, PATCH, KIT } from '../js/devices/defs/clavia-nordlead-common.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';

const DEFS = [nl1, nl2, nl2x];
const obj = (def, k) => def.objects.find((o) => o.key === k);
/** An open device over the simulator: { api, ctx, sim, log }. */
export function open(def, sim = def.simulate()) {
  const ctx = { deviceId: 15, channel: 0, data: {}, loaded: new Set() };
  let inbox = [];
  const log = [];
  const errors = [];
  const put = (m) => { log.push(m); inbox.push(...(sim.handle(m) || [])); };
  const api = {
    ctx, toast: (t) => errors.push(t),
    send: (out) => { for (const m of Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]) put(Array.from(m)); },
    request: async (bytes, match, decode) => { inbox = []; put(Array.from(bytes)); const r = inbox.find(match); if (!r) throw new Error('no reply'); return decode(r); },
  };
  return { api, ctx, sim, log, errors, def };
}
async function connect(def, sim) {
  const u = open(def, sim);
  await def.connectTasks[0].run(u.api);
  const p = obj(def, 'performance');
  u.ctx.data.performance = await u.api.request(p.request(u.ctx), p.match, p.decode);
  u.ctx.loaded.add('performance');
  u.log.length = 0;
  return u;
}
const idle = () => new Promise((r) => setTimeout(r, 5));
const sound = (def, n) => { const d = obj(def, 'program').init(); d[3] = n; d[8] = 41; d[16] = 77; d[28] = 251; return d; };

test('every byte of a program, kit and performance has a parameter, and every group is laid out', () => {
  for (const def of DEFS) for (const o of def.objects) {
    const seen = new Set(o.params.map((p) => p.offset));
    const top = o.key === 'program' ? PATCH : o.key === 'kit' ? KIT : o.size;
    for (let i = 0; i < top; i++) assert.ok(seen.has(i), `${def._test.M.name} ${o.key} byte ${i}`);
    assert.equal(o.init().length, o.size);
    const groups = new Set(o.layout.map((l) => l.group));
    const sections = new Set(o.sections.map((s) => s.key));
    for (const p of o.params) { assert.ok(groups.has(p.group), p.group); assert.ok(sections.has(p.section), p.section); assert.ok(readParam(o.init(), p) >= paramRange(p).min && readParam(o.init(), p) <= paramRange(p).max, `${o.key} ${p.key} starts in range`); }
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, 'keys are unique');
  }
});

test('messages: edit buffers, live edits by controller where the slot has a channel of its own', async () => {
  const u = await connect(nl2x);
  const o = obj(nl2x, 'program');
  const d = o.init();
  assert.deepEqual(o.request(u.ctx), [0xf0, 0x33, 15, 4, 0x28, 0, 0xf7]);
  assert.equal(o.sendAll.build(d, u.ctx).length, 139);
  const set = (k, v) => { const p = o.params.find((x) => x.key === k); writeParam(d, p, v); return o.sendParam(p, v, d, u.ctx); };
  assert.deepEqual(set('cutoff', 33), [0xb0, 74, 33]);
  assert.deepEqual(set('distortion', 1), [0xb0, 80, 1]);
  assert.deepEqual(set('ring', 1), [0xb0, 35, 2]);
  assert.equal(set('lfo2Dest', 8).length, 139, 'no controller for Off');
  assert.equal(set('cutoffVel', -5).length, 139, 'no controller for the amounts');
  u.ctx.data.performance[265] = 0; // slot B on slot A's channel
  assert.equal(set('cutoff', 34).length, 139, 'a shared channel would change both slots');
  u.ctx.data.performance[265] = 1; u.ctx.data.performance[317] = 0;
  assert.equal(set('cutoff', 35).length, 139, 'Controllers off');
  assert.equal(u.ctx.data.performance[3], 35, 'the Performance page follows');
});

test('2X: stores name their place; the manual\'s edit request 0A is never sent', async () => {
  const u = await connect(nl2x);
  const o = obj(nl2x, 'program');
  const d = sound(nl2x, 55);
  const m = o.slots.store(2, 98, u.ctx, d);
  assert.deepEqual(m.slice(0, 6), [0xf0, 0x33, 15, 4, 0x35, 98]);
  u.api.send(m);
  assert.deepEqual(await o.slots.fetch(u.api, 2, 98), storedForm(nl2x._test.M, d));
  assert.deepEqual([0, 3, 4, 9].map((b) => o.slots.writable(b, u.ctx)), [true, true, false, false]);
  const p = obj(nl2x, 'performance');
  assert.equal(p.slots.store(0, 12, u.ctx, p.init())[4], 0x3d);
  for (const b of nl2x.fullDump) for (const x of [].concat(b.bytes(u.ctx)).length ? [b.bytes(u.ctx)] : []) assert.notEqual(Array.isArray(x[0]) ? x[0][4] : x[4], 0x0a);
});

test('kits are read through slot A and the slots are put back', async () => {
  for (const def of DEFS) {
    const u = await connect(def);
    const o = obj(def, 'kit');
    u.api.send([0xc1, 101]); // slot B holds a kit, edited
    u.sim.state.perf[322] = 1; // and is selected
    const mine = o.init(); mine[3] = 11;
    u.api.send(frame(15, 0, 0x11, mine));
    const before = Uint8Array.from(u.sim.state.perf);
    const want = u.sim.handle(frame(15, 0x28, 0))[0];
    const k = await o.slots.fetch(u.api, 1, 4);
    assert.equal(k.length, KIT);
    assert.deepEqual(u.sim.state.perf, before);
    assert.deepEqual(u.sim.handle(frame(15, 0x28, 0))[0], want);
    assert.equal(u.sim.state.kits[1][3], 11, 'the edited kit of slot B is back');
  }
  // a kit slot that is not selected: its edits cannot be read, so the user is asked once
  const u = await connect(nl2);
  const o = obj(nl2, 'kit');
  u.api.send([0xc1, 101]);
  nl2._test.unit.slot = 1;
  await assert.rejects(o.fetch(u.api), /slot B button/);
  nl2._test.unit.slot = 2;
  await assert.rejects(o.fetch(u.api), /holds no kit/);
  nl2._test.unit.slot = 0;
  let asked = 0;
  u.api.confirm = async () => { asked++; return asked > 1; };
  await assert.rejects(o.slots.fetch(u.api, 1, 4), /nothing was changed/);
  await o.slots.fetch(u.api, 1, 4); await o.slots.fetch(u.api, 1, 5);
  assert.equal(asked, 2);
});

test('Nord Lead, Nord Lead 2: the bank is chosen and checked, the sound read back, the slots put back', async () => {
  for (const def of [nl1, nl2]) {
    const u = await connect(def);
    const o = obj(def, 'program');
    const before = Uint8Array.from(u.sim.state.perf);
    const d = sound(def, 61);
    for (const [b, i] of [[0, 39], [2, 70]]) {
      u.api.send(o.slots.store(b, i, u.ctx, d)); await idle(); await idle();
      assert.deepEqual(u.errors, []);
      assert.deepEqual(await o.slots.fetch(u.api, b, i), storedForm(def._test.M, d));
      assert.deepEqual(u.sim.state.perf, before);
    }
    assert.notEqual((await o.slots.fetch(u.api, 1, 70))[3], 61, 'only the chosen bank');
    const kit = obj(def, 'kit'); const kd = kit.init(); kd[3] = 9;
    u.api.send(kit.slots.store(3, 2, u.ctx, kd)); await idle(); await idle();
    assert.deepEqual(await kit.slots.fetch(u.api, 3, 2), storedForm(def._test.M, kd));
    assert.equal(kit.slots.writable(0, u.ctx), false); assert.equal(o.slots.writable(10, u.ctx), false);
    // no card: nothing kept, and said so
    const dry = await connect(def, simulator(def._test.M, { card: false }));
    dry.api.send(o.slots.store(1, 5, dry.ctx, d)); await idle(); await idle();
    assert.match(dry.errors.join(), /card/);
    // the settings were never read: no store without its bank
    const cold = open(def);
    assert.equal(o.slots.writable(1, cold.ctx), false); assert.equal(o.slots.store(1, 5, cold.ctx, d), null);
  }
});

test('a complete dump goes back to its own places', async () => {
  for (const def of DEFS) {
    const u = await connect(def);
    const o = obj(def, 'program'), k = obj(def, 'kit'), f = obj(def, 'performance');
    // something of its own in several banks
    const marks = [[0, 3], [1, 3], [2, 50]];
    for (const [n, [b, i]] of marks.entries()) { u.api.send(o.slots.store(b, i, u.ctx, sound(def, 20 + n))); await idle(); }
    const kd = k.init(); kd[3] = 77; u.api.send(k.slots.store(1, 6, u.ctx, kd)); await idle();
    const pd = f.init(); pd[312] = 6; u.api.send(f.slots.store(0, 42, u.ctx, pd));
    const before = Uint8Array.from(u.sim.state.perf);
    const results = [];
    for (const s of fullDumpSteps(def)) {
      const out = s.bytes(u.ctx); const got = [];
      for (const m of Array.isArray(out[0]) ? out : [out]) for (const r of u.sim.handle(m) || []) if (s.accept(r)) got.push(Uint8Array.from(r));
      assert.equal(got.length, s.expect, s.label);
      results.push({ label: s.label, messages: got, count: got.length });
    }
    def.afterFullDump({ ctx: u.ctx, results, send: (m) => u.sim.handle(m) });
    assert.deepEqual(u.sim.state.perf, before, 'the slots are put back');
    // to another unit, bank by bank in the reverse order, each entry on its own
    const w = await connect(def);
    const steps = fullDumpSteps(def); const entries = new Map();
    results.forEach((r, i) => { const e = steps[i].entry || steps[i].label; entries.set(e, [...(entries.get(e) || []), ...r.messages]); });
    for (const msgs of [...entries.values()].reverse()) for (const m of msgs) if (!def.skipOnSend(m)) w.sim.handle(Array.from(m));
    for (const [b, i] of marks) assert.deepEqual(await o.slots.fetch(w.api, b, i), await o.slots.fetch(u.api, b, i), `${def._test.M.name} ${b}.${i}`);
    assert.equal((await k.slots.fetch(w.api, 1, 6))[3], 77);
    assert.equal((await f.slots.fetch(w.api, 0, 42))[312], 6);
    const items = def.libraryItems(results.flatMap((r) => r.messages));
    assert.ok(items.every((x) => x.data.length === obj(def, x.object).size));
    assert.ok(items.length > 300);
  }
});

test('files: what the unit would put in the wrong place is left out or asked about', () => {
  const p = obj(nl2x, 'program').init();
  assert.equal(nl2x.skipOnSend(frame(15, 7, 3, p)), 'ROM programs');
  assert.equal(nl2x.skipOnSend(frame(15, 0x34, 3, p)), null);
  assert.match(nl2x.sendQuestion([frame(15, 2, 3, p)]).text, /selected slot/);
  assert.equal(nl2x.sendQuestion([frame(15, 0x34, 3, p)]), null);
  assert.equal(nl2.skipOnSend(frame(15, 1, 60, p)), 'ROM programs (41-99)');
  assert.equal(nl2.skipOnSend(frame(15, 1, 39, p)), null);
  assert.match(nl1.describe(frame(15, 2, 3, p)), /program 1\.4/);
  const odd = Uint8Array.from(p).fill(255); const c = cleanPatch(nl1._test.M, odd);
  for (const q of obj(nl1, 'program').params) assert.ok(readParam(c, q) <= paramRange(q).max && readParam(c, q) >= paramRange(q).min, q.key);
});

test('translators: exact within the family, the lists of another model fitted, a sound from the shared model', () => {
  const o1 = obj(nl1, 'program'), o2 = obj(nl2x, 'program');
  const d = sound(nl2x, 44); d[50] = 3; d[61] = 3; d[65] = 7; d[24] = 90; d[52] = 0x13; d[55] = 3;
  assert.deepEqual(o2.fromCommon(o2.toCommon(d), o2.init()).data, d);
  const r = o1.fromCommon(o2.toCommon(d), o1.init());
  assert.deepEqual([50, 52, 55, 61, 65, 24].map((i) => r.data[i]), [2, 1, 1, 2, 3, 0]);
  assert.ok(r.report.dropped.length >= 3);
  const back = o2.fromCommon(o1.toCommon(r.data), o2.init()).data;
  assert.equal(back[61], 3, 'the modulation envelope stays off'); assert.equal(back[55], 3);
  for (const k of ['kit', 'performance']) { const a = obj(nl1, k), b = obj(nl2x, k); const x = a.init(); x[3] = 5; assert.equal(b.fromCommon(a.toCommon(x), b.init()).data[3], 5); assert.deepEqual(a.fromCommon(a.toCommon(x), a.init()).data, x); }
  const c = o2.toCommon(d); delete c.extra;
  const t = o2.fromCommon(c, o2.init()).data;
  for (const i of [0, 1, 3, 4, 5, 8, 12, 14, 15, 17, 21, 50, 51, 53, 55, 58, 65]) assert.ok(Math.abs(t[i] - d[i]) <= 1, `byte ${i}: ${d[i]} -> ${t[i]}`);
  const foreign = { model: 1, kind: 'patch', osc: [{ wave: 'saw' }, { wave: 'square', fine: 7, pulseWidth: 1 }], filter: { type: 'lpf', slope: 24, cutoff: 0.5, resonance: 0.2, env: { attack: 0, decay: 0.5, sustain: 0.3, release: 0.4 } }, effects: { delay: { level: 0.5 } } };
  const f = o1.fromCommon(foreign, o1.init());
  assert.deepEqual([f.data[50], f.data[51], f.data[1], f.data[53], f.data[3]], [1, 0, 73, 1, 64]);
  assert.match(f.report.dropped.join(), /delay/);
});


test('Nord Lead 2: the card memory that programs 1.1-1.11 and performances F4-F6 share is told about', () => {
  const slots = (def, key) => def.objects.find((o) => o.key === key).slots;
  assert.match(slots(nl2, 'program').storeQuestion(1, 10), /F4-F6/);
  assert.doesNotMatch(slots(nl2, 'program').storeQuestion(1, 11), /F4-F6/);
  assert.match(slots(nl2, 'performance').storeQuestion(0, 54), /1\.1-1\.11/);
  assert.doesNotMatch(slots(nl2, 'performance').storeQuestion(0, 57), /1\.1-1\.11/);
  assert.doesNotMatch(slots(nl1, 'program').storeQuestion(1, 0), /F4-F6/);
  const at = (label) => nl2.fullDump.findIndex((s) => s.label === label);
  assert.ok(at('Performance F4') < at('Program 1.1')); // sent back, the programs come last
});
