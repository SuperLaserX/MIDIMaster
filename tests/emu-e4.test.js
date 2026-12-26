// Emulator IV / EOS editor (js/devices/defs/emu-e4.js): messages, preset structure, names, the demo unit, translators. The checks against
// the unit's own OS: emu-e4-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, * as D from '../js/devices/defs/emu-e4.js';
import * as P from '../js/devices/defs/emu-e4-params.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { SampleDump } from '../js/core/midi/sds.js';

const u8 = (x) => Uint8Array.from(x), eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), m), [preset, multi, master] = def.objects, { live, unit, apply } = def._test, ctx = { deviceId: 0x7f, channel: 0 };
function device() {
  const sim = D.simulate(), subs = new Set(), sent = []; live.n = live.d = null; unit.old = false; P.view.voice = P.view.link = P.view.zone = 0;
  const run = (b) => { sent.push(u8(b)); const out = []; for (const r of sim.handle(u8(b)) ?? []) { out.push(r); const a = def.answer(r); if (a) out.push(...run(a)); } return out; };
  const g = { ctx, objectData: {}, slotNames: {}, setSlotName(k, b, s, n) { (this.slotNames[k] ??= new Map()).set(`${b}:${s}`, n); }, setObjectData(k, d) { this.objectData[k] = u8(d); }, setBusy() {}, emit() {}, error(e) { throw e; } };
  g.client = { send: async (b) => { run(b); }, request: async (b, o) => { const l = run(b); if (o.collect) { const m = l.filter((x) => o.collect(null, x)).map((raw) => ({ raw })); if (!m.length) throw new Error('no reply'); return { messages: m }; } const raw = l.find((m) => o.match(null, m)); if (!raw) throw new Error('no reply'); return { raw }; } };
  g.transport = { on: (_e, f) => { subs.add(f); return () => subs.delete(f); }, send: (b) => { const r = sim.handle(u8(b)); setImmediate(() => r.forEach((m) => [...subs].forEach((f) => f(m)))); } };
  return { sim, g, sent, run, api: { g, ctx } };
}
/** Three voices (the second a multisample), two links, values all over. */
function rich() {
  let d = P.initPreset('Rich'); d = P.addVoice(P.addVoice(d)); d = P.addZone(P.addZone(d, 1), 1); d = P.addLink(P.addLink(d)); let k = 0;
  for (const p of P.PRESET_PARAMS) {
    if (p.view) continue; const each = { p: [[]], l: [[0], [1]], v: [[0], [1], [2]], z: [[1, 0], [1, 1], [1, 2]] }[p.kind];
    for (const at of each) { if (p.kind === 'v' && at[0] === 1 && (p.id === 38 || p.id === 44)) continue; k++; P.write(d, p.kind, p.id, p.options ? p.options[(k * 7) % p.options.length][0] : p.min + ((k * 13) % (p.max - p.min + 1)), ...at); }
  }
  return d;
}

test('EOS: a preset as messages, new and old, whole, damaged and with a part missing', () => {
  const d = rich(), l = D.presetMessages(3, 130, d);
  eq(l[0].subarray(0, 9), [0xf0, 0x18, 0x21, 3, 0x55, 0x0d, 3, 2, 1]); assert.ok(l.length > 5 && l.every((m) => m.length <= 256 && m.slice(1, -1).every((b) => b < 128)));
  const [x] = D.presetsOf(l); assert.equal(x.n, 130); eq(x.data, d); assert.equal(D.presetsOf([...l, ...l]).length, 2);
  assert.equal(D.presetsOf(l.filter((_, i) => i !== 2)).length, 0); const bad = l.map((m) => u8(m)); bad[2][20] ^= 1; assert.equal(D.presetsOf(bad).length, 0);
  eq(D.answer(l[2]), D.message(3, D.CMD.taken, 2, 0)); eq(D.answer(bad[2]), D.message(3, D.CMD.again, 2, 0));
  const old = D.presetsOf(D.presetMessages(3, 130, d, true))[0]; assert.equal(old.n, 130); eq(D.toOld(old.data), D.toOld(d)); assert.equal(old.data.length, d.length);
  eq(D.setMessage(0, [[223, 2], [24, -7]]), [0xf0, 0x18, 0x21, 0, 0x55, 1, 4, 0x5f, 1, 2, 0, 24, 0, 0x79, 0x7f, ~(0x5f + 1 + 2 + 24 + 0x79 + 0x7f) & 127, 0xf7]);
  eq(D.pairsOf(D.setMessage(0, [[223, 2], [24, -7]])).flat(), [223, 2, 24, -7]);
});

test('EOS: voices, zones and links keep the rest of the preset', () => {
  const d = rich(); assert.ok(P.isPreset(d)); assert.deepEqual(P.voices(d).map((v) => v.zones), [1, 3, 1]);
  eq(P.deleteVoice(P.addVoice(d), 3), d); eq(P.deleteLink(P.addLink(d), 2), d); eq(P.deleteZone(P.addZone(d, 1, 2), 1, 3), d);
  const s = P.addZone(d, 0); assert.equal(P.read(s, 'v', 38, 0), -1); assert.equal(P.read(s, 'z', 38, 0, 1), P.read(d, 'v', 38, 0)); eq(P.deleteZone(s, 0, 1), d, 'back to one sample');
  P.write(s, 'z', 44, 33, 0, 0); assert.equal(P.read(s, 'v', 44, 0), 33, 'the voice has the key of its first zone');
  assert.ok(!P.isPreset(d.slice(0, -2)));
});

test('EOS: every setting goes out alone and the demo unit holds the same preset', async () => {
  const x = device(), d0 = rich(); for (const m of preset.slots.store(0, 7, ctx, d0)) x.run(m); x.g.setObjectData('preset', d0); const d = x.g.objectData.preset; let n = 0;
  for (const [v, l, z] of [[1, 1, 2], [2, 0, 0]]) for (const p of P.PRESET_PARAMS) {
    if (p.view) continue; P.view.voice = v; P.view.link = l; P.view.zone = z; const q = p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p; if (q.hidden) continue;
    for (const val of q.options ? [q.options[0][0], q.options.at(-1)[0]] : [p.min, p.max]) { writeParam(d, p, val); assert.equal(readParam(d, p), val, p.key); const out = preset.sendParam(p, val, d, ctx); assert.equal(out.length, 1, p.key); out.forEach(x.run); n++; }
  }
  assert.ok(n > 600, String(n)); eq(x.sim.state.presets.get(7), d);
  // a change that is not the unit's preset is not sent
  const other = u8(d); other[3] ^= 1; assert.deepEqual(preset.sendParam(P.PRESET_PARAMS.find((p) => !p.view), 0, other, ctx), []);
  P.setName(d, 'New name'); preset.nameField.send(d, ctx).forEach(x.run); assert.equal(P.nameOf(x.sim.state.presets.get(7)), 'New name');
  apply(x.g, P.addVoice(x.g.objectData.preset)); eq(x.sim.state.presets.get(7), x.g.objectData.preset);
});

test('EOS: reading, names, choosing; a unit of the old protocol', async () => {
  const x = device(), l = []; await preset.slots.scanBank(x.api, 0, (i, n) => l.push(n), () => l.length > 3); assert.deepEqual(l, ['Demo Wave', 'Demo Filter', 'Demo Split', '(empty)']);
  const d = await preset.slots.fetch(x.api, 0, 2); eq(d, x.sim.state.presets.get(2)); assert.ok(preset.badge({ objectData: { preset: d } }).text.includes('P002'));
  await assert.rejects(preset.slots.fetch(x.api, 0, 50), /no preset P050/);
  eq(preset.slots.recall(3, 5, ctx).flat(), [0xb0, 0, 0, 0xb0, 32, 2, 0xc0, 49]);
  x.sim.state.presets.set(305, P.initPreset()); preset.slots.recall(3, 5, ctx).forEach(x.run); assert.equal(P.multiGet(await multi.fetch(x.api), 0, 0), 305);
  unit.old = true; eq(D.toOld(await D.readPreset(x.g, 2)), D.toOld(d)); unit.old = false;
});

test('EOS: multimode and master settings', async () => {
  const x = device(); for (const [o, params] of [[multi, P.MULTI_PARAMS.filter((p) => p.ch < 16)], [master, P.MASTER_PARAMS]]) {
    const d = await o.fetch(x.api);
    for (const p of params) { const val = p.options ? p.options.at(-1)[0] : p.max; writeParam(d, p, val); o.sendParam(p, val, d, ctx).forEach(x.run); }
    eq(await o.fetch(x.api), d, o.key); const back = o.fromSyx([o.toSyx(d, ctx)].flat()); eq(back, d);
  }
  const few = D.masterOf([D.setMessage(0, [[183, 5]])]); assert.equal(P.masterGet(few, 184), P.NONE); assert.equal(master.toSyx(few, ctx).length, 1, 'only settings the unit has are sent');
});

test('EOS: a delay above 8191 ms goes once more by its number, also from the library', () => {
  const x = device(), d = P.addVoice(P.initPreset('Long')); P.write(d, 'v', 61, 9000, 1);
  D.presetMessages(0, 4, d).forEach(x.run); assert.equal(P.read(x.sim.state.presets.get(4), 'v', 61, 1), 0, 'as the OS');
  D.storeMessages(0, 4, d).forEach(x.run); eq(x.sim.state.presets.get(4), d);
  const l = def.tidySend(D.presetMessages(0, 5, d), ctx); assert.equal(l.length, D.presetMessages(0, 5, d).length + 1); l.forEach(x.run); eq(x.sim.state.presets.get(5), d);
});

test('EOS: samples both ways with the demo unit', async () => {
  const x = device(), w = Int16Array.from({ length: 333 }, (_, i) => i * 90 - 15000);
  await new SampleDump(x.g.transport, 0x7f).send(w, { number: 9, sampleRate: 44100 }); eq((await new SampleDump(x.g.transport, 0x7f).receive(9)).samples, w); assert.ok(x.sim.state.samples.has(9));
});

test('EOS: library items, questions, requests; nothing that erases', () => {
  const d = rich(), l = [...D.presetMessages(0, 12, d), multi.toSyx(P.initMulti(16), ctx), ...master.toSyx(P.initMaster(), ctx)];
  const items = def.libraryItems(l); assert.deepEqual(items.map((i) => i.object), ['preset', 'multi', 'master']); eq(items[0].data, d); assert.equal(items[0].name, 'Rich');
  assert.match(def.sendQuestion(l).text, /P012/); assert.ok(l.filter((m) => m[5] !== D.CMD.dump && m[5] !== D.CMD.end).every((m) => def.recognise(m)));
  for (const s of def.fullDump.slice(0, 5)) assert.ok(def.isRequest(typeof s.bytes === 'function' ? s.bytes(ctx) : s.bytes)); assert.equal(def.fullDump.length, 1002);
  assert.ok(!Object.values(D.CMD).some((c) => [0x32, 0x34, 0x47, 0x4a, 0x4b, 0x4c, 0x4d].includes(c)), 'no erase, delete or defragment command');
  assert.match(def.describeIdentity(u8([0xf0, 0x7e, 0, 6, 2, 0x18, 1, 4, 8, 5, 0x34, 0x2e, 0x30, 0x30, 0xf7])), /E6400 Ultra/);
});

test('EOS: Copy preset reads both places, asks before it replaces one, and Put back undoes it', async () => {
  const x = device(), act = (l) => preset.actions.find((a) => a.label === l), asked = [], said = []; let form = null, yes = false;
  const A = rich(), B = P.initPreset('Other'); x.sim.state.presets.set(5, A); x.sim.state.presets.set(130, B); x.sim.state.presets.delete(7); unit.undo = null;
  const api = { g: x.g, ctx, form: async () => form, confirm: async (t) => { asked.push(t); return yes; }, toast: (t) => said.push(t) }, copies = () => x.sent.filter((m) => m[5] === D.CMD.copy).length;
  const copy = async (from, to) => { form = { from: String(from), to: String(to) }; await act('Copy preset').run(api); };
  await act('Copy preset').run(api); assert.equal(x.sent.length, 0, 'Cancel');
  await copy(5, 131); eq(x.sim.state.presets.get(131), A); assert.deepEqual([asked.length, unit.undo], [0, null]);
  await copy(5, 130); eq(x.sim.state.presets.get(130), B); assert.deepEqual([asked.length, copies()], [1, 1]);
  yes = true; live.n = 130; live.d = B; await copy(5, 130); eq(x.sim.state.presets.get(130), A); eq(x.g.objectData.preset, A); assert.ok(act('Put back').available());
  await act('Put back').run(api); eq(x.sim.state.presets.get(130), B); eq(x.g.objectData.preset, B); assert.ok(!act('Put back').available());
  await copy(7, 130); await copy(5, 5); eq(x.sim.state.presets.get(130), B); assert.equal(copies(), 2); assert.match(said.at(-2), /no preset P007/);
  // a copy that does not arrive: what was there stays
  const handle = x.sim.handle; x.sim.handle = (b) => (b[5] === D.CMD.copy ? [] : handle(b)); await copy(5, 130); eq(x.sim.state.presets.get(130), B); assert.match(said.at(-1), /failed; nothing changed/);
});

test('EOS: translators', () => {
  const d = rich(), c = preset.toCommon(d); eq(preset.fromCommon(c, P.initPreset()).data, d, 'to itself without loss');
  delete c.extra; const r = preset.fromCommon(JSON.parse(JSON.stringify(c)), P.initPreset()); assert.ok(P.isPreset(r.data)); assert.equal(P.nameOf(r.data), 'Rich');
  const m = P.initMulti(16); P.multiSet(m, 3, 1, 50); const k = multi.toCommon(m); eq(multi.fromCommon(k, P.initMulti(16)).data, m);
});
