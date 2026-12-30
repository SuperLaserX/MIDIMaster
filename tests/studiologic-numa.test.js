// The Numa Compact editors: files, messages, a store through the whole file, the dump, the library and the translators.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../js/devices/defs/studiologic-numa-format.js';
import { SOUNDS } from '../js/devices/defs/studiologic-numa-data.js';
import x2 from '../js/devices/defs/studiologic-numa-compact-2x.js';
import n2 from '../js/devices/defs/studiologic-numa-compact-2.js';
import se from '../js/devices/defs/studiologic-numa-compact-se.js';

const DEFS = { '2x': x2, 2: n2, se };
/** A device with the simulated unit behind it. */
function rig(def) {
  const sim = def.simulate(), hear = new Set(), told = [], g = {
    loadedKeys: new Set(), emit() {}, on: () => () => {}, setBusy() {}, sent: [],
    transport: { on: (k, f) => { hear.add(f); return () => hear.delete(f); }, send: (b) => { g.sent.push(Array.from(b)); for (const r of sim.handle(b)) setTimeout(() => { for (const f of [...hear]) f(Uint8Array.from(r)); }, 0); } },
  };
  g.ctx = { loadedKeys: g.loadedKeys };
  return { g, sim, told, api: { g, send: (l) => l.forEach((m) => g.transport.send(m)), toast: (t) => told.push(t) } };
}
const put = (g, l) => l.forEach((m) => g.transport.send(m));

for (const [model, def] of Object.entries(DEFS)) {
  const { L, P } = def._test, obj = def.objects[0], by = (k) => obj.params.find((p) => p.key === k), init = () => obj.init();
  test(`${model}: a file goes through its messages and back`, () => {
    const file = Uint8Array.from({ length: M.fileSize(L) }, (_, i) => (i * 7) & 127), msgs = M.fileMessages(L, file);
    assert.equal(msgs.length, Math.ceil(file.length / 64) + 2);
    const [f] = M.filesIn(msgs); assert.equal(f.model, model); assert.deepEqual([...f.file], [...file]);
    assert.equal(M.filesIn(msgs.filter((_, i) => i !== 5)).length, 0, 'a packet missing');
    const bad = msgs.map((m) => [...m]); bad[4][20] ^= 1; assert.equal(M.filesIn(bad).length, 0, 'a damaged packet');
  });
  test(`${model}: one program as a file`, () => {
    const d = init(); d[L.size - 1] = 0xff; const m = M.programSyx(model, d);
    assert.ok(m.slice(1, -1).every((b) => b < 128)); assert.deepEqual([...obj.fromSyx([m])], [...d]);
    assert.equal(def.skipOnSend(m) !== null, true); assert.ok(def.recognise(m));
    for (const [k, other] of Object.entries(DEFS)) if (k !== model) assert.ok(!other.recognise(m));
  });
  test(`${model}: a store asks for RECEIVE and changes one program only`, async () => {
    const { api, g, sim, told } = rig(def), before = sim.state.file.slice(), d = await obj.slots.fetch(api, 'u', 4);
    M.setName(d, 'Mine'); assert.ok(sim.state.send, 'a read sets SEND');
    const q = obj.slots.storeQuestion('u', 8, g.ctx, d); assert.match(q, /over "/); assert.match(q, new RegExp(`all ${L.count} programs`));
    const msgs = obj.slots.store('u', 8, g.ctx, d); assert.equal(await def.beforeWrite(api, msgs), true); assert.match(told.join(' '), /RECEIVE/); put(g, msgs);
    const want = M.withProgram(L, before, 8, d); assert.deepEqual([...sim.state.file], [...want]); assert.equal(want[L.head + 8 * L.size + 10], 8);
    assert.equal(sim.state.program, 8); assert.equal(obj.slots.names('u', g.ctx)[8], 'Mine');
  });
  test(`${model}: after a store the check reads the programs back and names what differs`, async () => {
    const { api, g, sim } = rig(def), shown = []; api.toast = (text, kind, _ms, o) => shown.push([text, kind, o?.actions?.[0]]);
    const d = await obj.slots.fetch(api, 'u', 4); M.setName(d, 'Mine');
    const msgs = obj.slots.store('u', 8, g.ctx, d); assert.equal(await def.beforeWrite(api, msgs), true); put(g, msgs);
    await new Promise((r) => { setTimeout(r, 800); });
    const offer = shown.find((x) => x[2]); assert.equal(offer[2].label, 'Check');
    shown.length = 0; assert.deepEqual(await offer[2].run(), []); assert.equal(shown[0][1], 'good');
    sim.state.file[L.head + 5 * L.size + 40] ^= 1; shown.length = 0;
    await obj.actions.find((a) => a.label === 'Check programs').run(api); assert.equal(shown[0][1], 'bad'); assert.match(shown[0][0], /program 6\./);
    assert.deepEqual(def.afterSend(api, [[0xc0, 1]]), { lost: [], unread: [] });
  });
  test(`${model}: a store without a copy reads the programs first`, async () => {
    const { api, g, sim } = rig(def), before = sim.state.file.slice(), d = init();
    const e = init(); M.setName(e, 'Two');
    assert.equal(await def.beforeWrite(api, def.tidySend([...obj.slots.store('u', 2, g.ctx, d), ...obj.slots.store('u', 5, g.ctx, e)])), true);
    assert.deepEqual([...sim.state.file], [...M.withProgram(L, M.withProgram(L, before, 2, d), 5, e)], 'two stores, one file');
    assert.equal(g.sent.filter((m) => M.parse(m)?.kind === 'eof').length, 1);
  });
  test(`${model}: a transfer that the unit stops is no store`, async () => {
    const { api, g, sim } = rig(def), was = sim.state.file.slice(), handle = sim.handle.bind(sim); await obj.slots.fetch(api, 'u', 0);
    sim.handle = (b) => (M.parse(b)?.num === 9 && M.parse(b).kind === 'packet' ? [M.hand('cancel', 9)] : handle(b));
    await assert.rejects(def.beforeWrite(api, obj.slots.store('u', 2, g.ctx, init())), /Nothing was stored/);
    assert.deepEqual([...sim.state.file], [...was]); assert.equal(obj.slots.names('u', g.ctx), null, 'the copy is not trusted');
  });
  test(`${model}: files of another model or damaged files are not sent`, async () => {
    const { api, g } = rig(def), other = M.MODELS[model === '2' ? 'se' : 2];
    await assert.rejects(def.beforeWrite(api, M.fileMessages(other, new Uint8Array(M.fileSize(other)))), /another model/);
    await assert.rejects(def.beforeWrite(api, M.fileMessages(L, new Uint8Array(M.fileSize(L))).slice(0, 9)), /damaged/);
    assert.equal(g.sent.length, 0);
  });
  test(`${model}: the complete dump holds the file and can be filed as programs`, async () => {
    const { g, sim } = rig(def), msgs = await def.fullDump[0].run(def._test.line(g));
    assert.deepEqual([...M.filesIn(msgs)[0].file], [...sim.state.file]);
    const items = def.libraryItems(msgs); assert.equal(items.length, L.count); assert.deepEqual([...items[5].data], [...M.programOf(L, sim.state.file, 5)]);
    assert.ok(msgs.every((m) => def.describe(m))); assert.ok(def.sendQuestion(msgs));
  });
  test(`${model}: split settings move the key ranges`, () => {
    const d = init(), set = (k, v) => by(k).set(d, v);
    set('split', 1); set('point', 60); set('p0.assign', 1); set('p1.assign', 0); set('z0.assign', 1);
    assert.deepEqual([d[by('p0.keyLow').offset], d[by('p0.keyHigh').offset], d[by('p1.keyLow').offset], d[by('p1.keyHigh').offset], d[by('z0.keyLow').offset]], [60, 108, 21, 59, 60]);
    set('split', 0); assert.equal(d[by('p1.keyHigh').offset], 108);
    assert.equal(by('point').format(60), 'C4');
  });
  test(`${model}: programs of the three models translate into each other`, () => {
    const d = init(); M.setName(d, 'Both'); d[by('p0.volume').offset] = 88; by('p1.assign').set(d, 0); d[by('z1.channel').offset] = 9;
    const same = obj.fromCommon(obj.toCommon(d)); assert.deepEqual([...same.data], [...d]);
    for (const [k, other] of Object.entries(DEFS)) {
      if (k === model) continue;
      const o = other.objects[0], r = o.fromCommon(obj.toCommon(d)), q = (key) => { const p = o.params.find((x) => x.key === key); return (p.get ?? ((x) => x[p.offset]))(r.data); };
      assert.equal(M.nameOf(r.data), 'Both'); assert.equal(q('p0.volume'), 88); assert.equal(q('p1.assign'), 0); assert.equal(q('z1.channel'), 9);
      if (k !== 'se' && model !== 'se') assert.equal(SOUNDS[k][q('p0.sound')].name, 'Concert');
    }
  });
  test(`${model}: every setting of a program is on the page once`, () => {
    const used = new Map(); for (const p of obj.params) { const k = p.get && !p.sound && p.offset === undefined ? null : p.offset; if (k !== null) used.set(k, (used.get(k) ?? 0) + 1); }
    assert.equal(new Set(obj.params.map((p) => p.key)).size, obj.params.length);
    for (const p of obj.params) assert.ok(p.offset > 10 && p.offset < L.size, p.key);
    assert.ok(used.get(M.partAt(L, 0) + P.volume) === 1);
  });
}
test('SE: names and kinds of the sounds come from the unit', async () => {
  const { api, g } = rig(se), obj = se.objects[0], p = obj.params.find((x) => x.key === 'p0.sound'), d = obj.init(), bar = obj.params.find((x) => x.key === 'p0.bar0');
  assert.equal(obj.sendParam(p, 1, d, g.ctx), null, 'no list: nothing is sent');
  await obj.slots.fetch(api, 'u', 0);
  assert.deepEqual(p.dynamic(d, g.ctx).options.map((o) => o[1]), ['1 Demo Piano', '2 Demo Organ', '3 Demo Synth']);
  assert.ok(bar.dynamic(d, g.ctx).hidden); p.set(d, 1); assert.ok(!bar.dynamic(d, g.ctx).hidden); assert.equal(d[bar.offset], 8);
  assert.deepEqual(obj.sendParam(p, 1, d, g.ctx).slice(0, 2), [[0xb0, 0, 0], [0xc0, 1]]);
});
test('the unit stops a transfer: the copy is no longer trusted', async () => {
  const { api, g } = rig(x2); await x2.objects[0].slots.fetch(api, 'u', 0);
  assert.equal(x2.refusal(Uint8Array.from(M.hand('ack', 3)), g.ctx), null); assert.match(x2.refusal(Uint8Array.from(M.hand('cancel', 3)), g.ctx), /RECEIVE/);
  assert.equal(x2.objects[0].slots.names('u', g.ctx), null);
});
