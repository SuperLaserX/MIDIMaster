// Nord Modular, Rack and Micro Modular: the patch codec, files, the live edits and stores through the simulator, the
// translator, the complete dump. The unit's own OS runs in tests/clavia-nordmodular-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/clavia-nordmodular.js';
import micro from '../js/devices/defs/clavia-micromodular.js';
import * as D from '../js/devices/defs/clavia-nordmodular-data.js';
import { MODULES } from '../js/devices/defs/clavia-nordmodular-modules.js';
import { fieldsOf, kitFor, lightOf, textOf, PALETTE } from '../js/devices/defs/clavia-nordmodular-kit.js';
import { assign, storeBank } from '../js/devices/defs/clavia-nordmodular-page.js';
import * as G from '../js/core/ui/patchbay/graph.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import { loadObject, readBankNames } from '../js/devices/generic/objects.js';
import { runFullDump } from '../js/devices/generic/fulldump.js';
import { openUnit, rest } from './helpers/nordmodular.mjs';

const same = (a, b) => assert.deepEqual(D.sections(a), D.sections(b));
const open = async (d = def) => { const sim = d.simulate(), o = await openUnit(d, (b) => sim.handle(b)); return { ...o, sim }; };
const P = def.objects[0], S = def.objects[1];

/** A patch that uses everything: modules in both areas, cables, knobs, controllers, morphs, notes. */
function full() {
  const p = D.emptyPatch('Everything'); p.text = 'A note\nin two lines'; p.head.voices = 5; p.head.split = 60;
  p.areas[1].modules = [D.newModule(1, 1, 0, 0, 'Keys'), D.newModule(7, 2, 0, 3, 'Osc'), D.newModule(51, 4, 1, 0, 'Filter')]; p.areas[0].modules = [D.newModule(4, 1, 0, 0, 'Out')]; p.areas[1].modules[1].values[0] = 12;
  G.connect(p.areas[1], { module: 2, out: 1, pin: 0 }, { module: 4, out: 0, pin: 0 }, kitFor(() => p));
  const t = { area: 1, module: 4, param: 3 }; assign.knob(p, t, 5); assign.control(p, t, 74); assign.morph(p, t, 2, -20); assign.knob(p, { area: 2, module: 1, param: 2 }, 0); p.morphKeys[1] = 1; p.morphs[2] = 90; return p;
}

test('lights: whose light is where in the messages', async () => {
  const { u, transport } = await open(), p = D.emptyPatch('Lights'); p.areas[1].modules = [[20, 7], [2, 3], [24, 1], [15, 9], [7, 2]].map(([t, i], n) => D.newModule(t, i, n, 0)); p.areas[0].modules = [[103, 2], [21, 5]].map(([t, i], n) => D.newModule(t, i, n, 0)); await u.load(p);
  assert.deepEqual(D.lightOrder(p, 'lamps'), [[1, 1], [1, 7], [0, 2]]); assert.deepEqual(D.lightOrder(p, 'meters'), [[1, 3], [1, 9], [0, 5]]); assert.equal(u.lights()(1, 1), null); let told = 0; u.on('lights', () => { told++; });
  const say = (body, id = u.slot.id) => transport.emit('sysex', Uint8Array.from([0xf0, 0x33, 0x50, 6, id, ...body, 0, 0xf7]));
  say([0x39, 0, 1 | (3 << 2) | (2 << 4), 0, 0, 0, 0, 0, 0]); say([0x3a, 0, 0x10, 0x20, 5, 0, 0x43, 0, 0, 0, 0, 0]); assert.equal(told, 2);
  assert.deepEqual([[1, 1], [1, 7], [0, 2], [1, 9]].map(([a, i]) => u.lights()(a, i)), [1, 3, 2, 5]); assert.equal(u.lights()(1, 2), null);
  assert.deepEqual(lightOf(103, 2), { lamp: 'warn' }); assert.deepEqual(lightOf(2, u.lights()(1, 3)), { bars: [16 / 127, 32 / 127] }); assert.deepEqual(lightOf(21, u.lights()(0, 5)), { bars: [0.3], lamp: 'warn' }); assert.deepEqual(lightOf(15, 5), { step: 5 }); assert.deepEqual(lightOf(15, 16), { step: -1 }); assert.equal(lightOf(7, 1), null); say([0x39, 0, 0, 0, 0, 0, 0, 0, 0], (u.slot.id + 1) & 63); assert.equal(u.lights()(1, 1), null);
});
test('the list of a saved bank', async () => {
  assert.deepEqual(D.bankList('1 \r\nBass.pch\r\nPad 2.pch\r\n\r\n10 \r\nLead.pch\r\n'), [[0, 'Bass.pch'], [1, 'Pad 2.pch'], [9, 'Lead.pch']]); assert.throws(() => D.bankList('5\r\nA.pch\r\n3\r\n')); assert.throws(() => D.bankList('hello'));
  const { u, sim, errors } = await open(), file = (name, text) => ({ name, arrayBuffer: async () => new TextEncoder().encode(text).buffer }); assert.deepEqual(await storeBank(u, 1, [[9, file('Lead.pch', D.toFile(full()))], [10, file('x.pch', 'nothing')]]), ['x.pch']);
  const got = await u.stored(1, 9); assert.equal(got.name, 'Lead'); got.name = 'Everything'; got.head.voices = 5; assert.deepEqual(got.areas, full().areas); assert.deepEqual(errors, []);
});
test('every module: values fit their bits, connectors and a control for each value', () => {
  assert.equal(Object.keys(MODULES).length, 109); assert.equal(PALETTE.flatMap(([, t]) => t).length, 109);
  for (const t of Object.keys(MODULES).map(Number)) {
    const m = D.newModule(t, 1), shown = fieldsOf(t).flatMap((f) => f.params).sort((a, b) => a - b); assert.deepEqual(shown, m.values.map((_, i) => i), D.typeName(t));
    D.paramsOf(t).forEach(([label, max, , start], n) => { assert.ok(label && start <= max, `${D.typeName(t)} ${label}`); for (const v of [0, start, max]) assert.ok(textOf(m, n, v).length, `${D.typeName(t)} ${label} ${v}`); });
  }
});

test('a patch survives messages, the library form and a file', () => {
  const p = full(); same(D.patchesIn(D.upload(2, p))[0].patch, p); const q = D.unpack(D.pack(p)); same(q, p); assert.equal(q.text, p.text);
  const f = D.fromFile(D.toFile(p)); f.name = p.name; same(f, p); assert.equal(f.text.trim(), p.text);
  for (const m of D.upload(2, p)) assert.ok(m.slice(1, -1).every((x) => x < 128) && m.length <= 200);
  assert.deepEqual(P.fromSyx(P.toSyx(D.pack(p))), P.fromSyx(D.upload(0, p)));
});

test('patch settings and unit settings: each value has its own place', () => {
  for (const o of [P, S]) for (const p of o.params) { const { min, max } = paramRange(p); for (const v of [min, max]) { const d = o.init(); writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key); const e = o.fromSyx([].concat(o === S ? [o.toSyx(d)] : o.toSyx(d))); assert.equal(readParam(e, p), v, `${p.key} ${v} through its messages`); } }
  const named = S.nameField.set(S.init(), 'My unit'); assert.equal(S.name(S.fromSyx([S.toSyx(named)])), 'My unit');
});

test('live edits reach the slot as short messages, undo too', async () => {
  const { g, u, sim, sent, errors } = await open(); await loadObject(g, P); assert.equal(u.patch.name, 'Warm Bass'); same(u.patch, sim.state.slots[0].patch);
  sent.length = 0; const kit = kitFor(() => u.patch), old = structuredClone(u.patch);
  u.change(null, (p) => G.add(p.areas[0], D.newModule(4, 1, 0, 0, 'New'), kit)); u.value('k', 1, u.patch.areas[1].modules[0].index, 0, 0); u.value('v', 1, 7, 1, 99); await u.slot.tail; await rest();
  same(u.patch, sim.state.slots[0].patch); assert.ok(sent.length < 6, `${sent.length} messages`); assert.equal(sim.state.slots[0].patch.areas[1].modules.find((m) => m.index === 7).values[1], 99);
  // the settings page writes into the same patch
  const d = Uint8Array.from(g.objectData.patch); d[D.PLACES.bend] = 7; g.objectData.patch = d; P.sendParam(null, 7, d, g.ctx); await u.slot.tail; await rest(); assert.equal(sim.state.slots[0].patch.head.bend, 7);
  g.objectData.patch = P.nameField.set(d, 'Renamed'); P.nameField.send(g.objectData.patch, g.ctx); await u.slot.tail; await rest(); assert.equal(sim.state.slots[0].patch.name, 'Renamed');
  while (u.slot.history.past.length) u.step(true); await u.slot.tail; await rest(); same(old, sim.state.slots[0].patch); assert.deepEqual(errors, []); g.destroy();
});

test('a knob turned on the unit moves here; another patch chosen there is read', async () => {
  const { g, u, sim, transport } = await open(); await loadObject(g, P); const t = u.patch.areas[1].modules[1];
  transport.emit('sysex', Uint8Array.from(D.edit.param(0, sim.state.slots[0].id, 1, t.index, 0, 1))); assert.equal(u.patch.areas[1].modules[1].values[0], 1);
  sim.handle(Uint8Array.from(D.ask.load(0, 0, 4))); transport.emit('sysex', Uint8Array.from(D.message(0x14, 0, [sim.state.slots[0].id, 0x38, 0]))); for (let k = 0; k < 100 && u.patch.name !== 'Hollow Keys'; k++) await rest(20); assert.equal(u.patch.name, 'Hollow Keys'); g.destroy();
});

test('memories: names, play, store from the slot, a library sound into a memory with the last slot given back', async () => {
  const { g, u, sim, errors } = await open(); await loadObject(g, P); await readBankNames(g, P, 0); assert.equal(g.slotNames.patch.get('0:2'), 'Bright Lead'); assert.equal(g.slotNames.patch.get('0:50'), '(empty)');
  const api = { g, toast() {} }; await P.slots.play(api, 0, 3); assert.equal(u.patch.name, 'Pluck'); u.change(null, (p) => { p.name = 'Kept'; }); await u.store(4, 9); assert.equal(sim.state.store.get(4 * 99 + 9).name, 'Kept');
  assert.equal((D.unpack(await P.slots.fetch(api, 0, 1))).name, 'Slow Pad'); await assert.rejects(P.slots.fetch(api, 8, 98), /9:99 is empty/);
  P.slots.store(8, 98, g.ctx, D.pack(full())); await rest(1500); same(sim.state.store.get(8 * 99 + 98), full()); assert.equal(sim.state.slots[3].patch.name, 'Pluck', 'slot D holds its own patch again'); assert.deepEqual(errors, []); g.destroy();
});

test('settings go as a whole and come back', async () => {
  const { g, sim, errors } = await open(); const d = Uint8Array.from(await loadObject(g, S)); d[4] = 99; d[33] = 16; S.sendParam(null, 0, d, g.ctx); await rest(220); assert.equal(sim.state.settings[4], 99); assert.equal(sim.state.settings[33], 16); assert.deepEqual(errors, []); g.destroy();
});

test('a complete dump can go back: every memory as an upload and a store, loose parts are kept out', async () => {
  for (const d of [def, micro]) {
    const { g, u, sim } = await open(d); await loadObject(g, d.objects[0]); const steps = d.fullDump.slice(0, 16), run = await runFullDump({ transport: g.transport, client: g.client, ctx: g.ctx }, steps);
    assert.equal(run.results.filter((r) => r.count).length, 13); assert.ok(d.skipOnSend(run.results[1].messages[2])); await d.afterFullDump({ g, ctx: g.ctx, results: run.results });
    const msgs = run.results.flatMap((r) => r.messages), items = d.libraryItems(msgs); assert.equal(items.length, 13); assert.equal(items[3].name, 'Bright Lead'); assert.match(items[3].label, /3$/); assert.ok(d.fullDump.every((s) => s.label === 'Settings' || s.entry));
    const was = structuredClone(sim.state.store); sim.state.store.clear(); assert.match(d.sendQuestion(msgs).text, /12 patches/); for (const m of msgs) { assert.equal(d.skipOnSend(m), null); const w = d.awaitOnSend(m, g.ctx); assert.ok((sim.handle(Uint8Array.from(m)) || []).some((r) => w.answer(r) && w.ok(r)) || !(m[2] & 8)); }
    for (const [k, p] of was) same(sim.state.store.get(k), p); clearTimeout(u.slots.at(-1).later); clearTimeout(u.slots[0].later); g.destroy();
  }
});

test('sounds translate both ways', () => {
  const base = P.init(), c = P.toCommon(P.fromCommon({ name: 'Trans', voice: { mode: 'poly', bendUp: 2 }, osc: [{ wave: 'saw', level: 1, coarse: 0 }], filter: { type: 'lpf', slope: 24, cutoff: 0.5, resonance: 0.3, envDepth: 0.2 }, amp: { level: 0.8, env: { attack: 0.01, decay: 0.3, sustain: 0.5, release: 0.2 } } }, base).data);
  assert.equal(c.name, 'Trans'); assert.equal(c.osc[0].wave, 'saw'); assert.equal(c.filter.type, 'lpf'); assert.ok(Math.abs(c.filter.cutoff - 0.5) < 0.05, `cutoff ${c.filter.cutoff}`); assert.ok(Math.abs(c.amp.env.sustain - 0.5) < 0.05);
});

test('the Micro Modular has one slot and one bank and no settings it lacks', () => {
  const p = micro.objects[0]; assert.equal(p.slots.banks.length, 1); assert.equal(p.target, undefined); const keys = micro.objects[1].params.map((x) => x.key); for (const k of ['keyboard', 'local', 'pedal', 'channel1']) assert.ok(!keys.includes(k)); assert.ok(keys.includes('channel0')); assert.equal(micro.fullDump.length, 100);
});
