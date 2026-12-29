// Nord Modular G2 over a pretend USB port and pretend MIDI ports: slots, edits, undo, memory, performance, settings, dumps.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../js/devices/defs/clavia-g2-format.js';
import * as X from '../js/devices/defs/clavia-g2-protocol.js';
import * as D from '../js/devices/defs/clavia-g2-data.js';
import * as Lib from '../js/devices/defs/clavia-g2-library.js';
import { demoPatch } from '../js/devices/defs/clavia-g2-sim.js';
import def from '../js/devices/defs/clavia-nord-modular-g2.js';
import { openUnit, plain, held, editor, rest, unlike } from './helpers/g2.mjs';

const say = (unit) => (m) => unit.handle(m), same = (o, i = o.u.at, what = '') => assert.deepEqual(unlike(plain(held(say(o.unit), i)), plain(structuredClone(o.u.slots[i].want))).slice(0, 4), [], what);
const close = (o) => { o.g.emit('destroyed'); };

test('only the messages named here may go out', () => {
  assert.equal(X.refused(X.ask.patch(0)), ''); for (const m of [[1, 0x2c, 0x53, 0x0e], [1, 0x2c, 0x53, 0x5a], [1, 0x28, 0x53, 0x0c], [1, 0x2d, 0x53, 0x02], [2, 0x2c, 0x53, 0x02], [1, 0x2c, 0x53, 0x3d]]) assert.ok(X.refused(m), m.join());
});
test('the packets of both pipes come together in their order, a damaged one alone is lost', () => {
  const got = [], p = new X.Packets((m) => got.push(m)), f = (m) => { const c = F.crc16(m); return [...m, c >> 8, c & 255]; }, long = f([1, 8, ...Array(60).fill(7)]), short = f([1, 4, 9]);
  p.interrupt([1, 0, long.length]); p.interrupt([short.length << 4 | 2, ...short]); p.bulk([]); p.bulk(long.slice(0, 30)); assert.equal(got.length, 0); p.bulk(long.slice(30)); assert.deepEqual(got.map((m) => m.length), [62, 3]); p.interrupt([short.length << 4 | 2, ...short.slice(0, -1), 1]); assert.equal(got.at(-1), null);
});
test('connects by itself, reads what the unit holds, and 300 edits with undo arrive in the slot', async () => {
  const o = await openUnit(def), { u } = o; assert.equal(u.live, true); assert.equal(u.patch.name, demoPatch(0).name); same(o);
  for (const seed of [1, 2, 3]) { const go = editor(u, seed), did = []; for (let i = 0; i < 100; i++) { did.push(go()); if (i % 7 === 0) { await o.settled(); same(o, 0, `${seed} ${i} ${did.slice(-7)}`); } } await o.settled(); same(o); } assert.deepEqual(o.errors, []);
  const before = plain(structuredClone(u.patch)); u.value('x', F.SET, 2, 0, 5); await o.settled(); u.step(true); await o.settled(); assert.deepEqual(plain(structuredClone(u.patch)), before); same(o); close(o);
});
test('knobs turned and patches chosen on the unit show here', async () => {
  const o = await openUnit(def), { u, unit } = o, m = u.patch.areas[1].modules.find((x) => x.type === 51); unit.turn(0, { area: 1, module: m.index, param: 0 }, 99); await rest(20); assert.equal(u.patch.areas[1].modules.find((x) => x.index === m.index).values[0], 99); await o.settled(); same(o);
  unit.choose(0, 0, 4); await rest(500); await o.settled(); assert.equal(u.patch.name, demoPatch(4).name); same(o); assert.deepEqual(o.errors, []); close(o);
});
test('memory: names, store, load, straight into a place, protection', async () => {
  const o = await openUnit(def), { u, unit } = o; const names = await u.names('patch', 0); assert.equal(names.size, 9); assert.equal(names.get(1)[0], demoPatch(1).name);
  u.change(null, (p) => { p.name = 'Mine'; }); await u.store(3, 100); assert.equal((await u.names('patch', 3)).get(100)[0], 'Mine'); await u.recall(0, 2); assert.equal(u.patch.name, demoPatch(2).name); assert.deepEqual(plain((await u.stored('patch', 3, 100)).patch).name, 'Mine'); await assert.rejects(u.recall(5, 5), /empty/);
  const x = { patch: demoPatch(5) }; await u.keep('patch', x, 31, 127); assert.deepEqual(plain((await u.stored('patch', 31, 127)).patch), plain(x.patch)); assert.equal(await u.stored('patch', 9, 9), null);
  unit.settings[D.AT.protect] = 128; await assert.rejects(u.store(0, 0), /Memory Protect/); close(o);
});
test('performance: head, global knobs, whole, stored', async () => {
  const o = await openUnit(def), { u, unit, g } = o; u.changePerf((q) => { q.tempo = 133; q.slots[2].on = 1; q.slots[2].low = 36; q.name = 'Night'; q.knobs[17] = { area: 1, module: 2, param: 0, led: 0, slot: 0 }; }); await o.settled(); assert.equal(unit.perf.tempo, 133); assert.equal(unit.perf.slots[2].low, 36); assert.equal(unit.perf.name, 'Night'); assert.equal(unit.perf.knobs[17].module, 2);
  await u.wholePerf(); const d = Uint8Array.from(g.objectData.perf); assert.equal(D.unpackPerf(d).patches[3].name, demoPatch(3).name); await u.storePerf(7, 3); await u.choose(1); await u.load(F.emptyPatch('Gone')); await u.recallPerf(7, 3); await o.settled(); assert.equal(u.slots[1].want.name, demoPatch(1).name); assert.equal(u.perf.tempo, 133);
  const e = Uint8Array.from(d); e[D.PERF.tempo] = 88; g.setObjectData('perf', e); await o.settled(); assert.equal(unit.perf.tempo, 88); assert.deepEqual(o.errors, []); close(o);
});
test('settings go as a whole, the mode by its own command', async () => {
  const o = await openUnit(def), S = def.objects[2], ctx = o.g.ctx, p = S.params.find((x) => x.key === 'channel1'); const d = Uint8Array.from(o.g.objectData.settings); d[p.offset] = 9; S.sendParam(p, 9, d, ctx); await rest(200); assert.equal(o.unit.settings[p.offset], 9);
  const m = S.params.find((x) => x.key === 'mode'); S.sendParam(m, 1, d, ctx); await rest(20); assert.equal(o.unit.settings[D.AT.mode], 128); assert.deepEqual(o.errors, []); close(o);
});
test('the link opens whatever page comes first; the lists of the memory wait for it without a warning', async () => {
  const o = await openUnit(def, { usb: false }), { u, g } = o, S = def.objects[0].slots; await rest(10); assert.equal(u.live, false); assert.equal(S.scannable(0, g.ctx), false); assert.equal(S.noteLink(g.ctx).page, 'link'); assert.deepEqual(o.errors, []); let told = 0; g.on('names-job', () => { told++; });
  await u.L.connect({ ask: true }).catch(() => {}); close(o);
  const p = await openUnit(def, { usb: true }), T = def.objects[1].slots; assert.equal(p.u.live, true); assert.equal(T.scannable(0, p.g.ctx), true); assert.equal(T.noteLink(p.g.ctx), null); p.g.on('names-job', () => { told++; }); const was = told; await p.u.L.disconnect(); assert.equal(told, was + 1); assert.equal(T.noteLink(p.g.ctx).page, 'link'); await p.u.L.connect(); await p.settled(); assert.ok(told > was + 1); close(p);
});
test('over MIDI alone: a slot is read, changes stay until Send, a stored patch is read', async () => {
  const o = await openUnit(def, { usb: false, midi: true }), { u, unit } = o; assert.equal(u.way, 'midi'); await u.read(); assert.equal(u.patch.name, demoPatch(0).name); u.change(null, (p) => { p.name = 'By MIDI'; }); await rest(20); assert.notEqual(unit.slots[0].patch.name, 'By MIDI'); await u.send(); await rest(20); assert.equal(unit.slots[0].patch.name, 'By MIDI'); same(o);
  assert.equal((await u.stored('patch', 0, 3)).patch.name, demoPatch(3).name); await u.readPerf(); assert.equal(u.slots[3].want.name, demoPatch(3).name); u.perf.tempo = 77; await u.sendPerf(); await rest(20); assert.equal(unit.perf.tempo, 77); await assert.rejects(async () => u.store(0, 0), /USB link/); close(o);
});
test('a lost link comes back and the page keeps its changes', async () => {
  const o = await openUnit(def), { u, usb } = o; usb.pull(); await rest(20); assert.equal(u.L.state, 'lost'); u.change(null, (p) => { p.name = 'Kept'; }); usb.plug(); await rest(60); await o.settled(); assert.equal(u.live, true); assert.equal(u.patch.name, 'Kept'); await u.send(); same(o); close(o);
});
test('complete dump: an entry a bank, and what goes back stands there again', async () => {
  const o = await openUnit(def), { g, u, unit, saved } = o; await u.keep('patch', { patch: demoPatch(4) }, 12, 60); const j = await Lib.completeDump(g); await (j?.done ?? j?.promise ?? rest(500)); for (let i = 0; i < 100 && g.job; i++) await rest(20);
  assert.deepEqual(saved.map((e) => e.kind), ['g2bank', 'g2bank', 'g2bank', 'g2bank']); const items = saved.flatMap((e) => Lib.unpack(e.bytes)); assert.equal(items.filter((x) => x.kind === 0).length, 10); assert.equal(items.filter((x) => x.kind === 1).length, 1); assert.deepEqual([...items.find((x) => x.bank === 12).data], unit.store[0].get(12 * 128 + 60).body); assert.deepEqual(o.errors, []); close(o);
});
