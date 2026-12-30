// Jomox AirBase 99: bytes and pages, messages, live edits, storing with shared sounds, following the panel, files,
// simulator, translator. The unit's own OS is run in tests/jomox-airbase99-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { firmware, NO_FIRMWARE } from './helpers/firmware.js';
import def, { _test } from '../js/devices/defs/jomox-airbase99.js';
import * as P from '../js/devices/defs/jomox-airbase99-params.js';
import { demoMemory, DEMO_KITS } from '../js/devices/defs/jomox-airbase99-sim.js';
import { ROM_NAMES } from '../js/devices/defs/jomox-airbase99-rom.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { step } from './helpers/random.js';

const { kit, global, stateOf, storePlan } = _test;
const newCtx = (o = {}) => ({ channel: 0, data: {}, names: {}, ...o });
const withMemory = (mem = demoMemory(), o) => { const ctx = newCtx(o); _test.take(stateOf(ctx), P.dumpOf(ctx, mem)); return ctx; };
const demo = (n) => P.kitFrom(demoMemory(), 0, n);
const key = (k) => kit.params.find((p) => p.key === k);
let seed = 3; const rnd = (n) => { seed = step(seed); return (seed >> 8) % n; };

test('every byte of a kit has its parameter and its place on a page', () => {
  const bits = new Uint8Array(P.SIZE);
  for (const p of P.PARAMS) bits[p.offset] |= p.key === 'hh.source' ? 0x18 : p.key === 'lf.wave1' ? 0x07 : p.key === 'lf.wave2' ? 0x70 : ((1 << (p.bits ?? 8)) - 1) << (p.shift ?? 0);
  for (let i = 8; i < P.SIZE; i++) {
    // the record's last byte is unused; spare bits: what the OS neither reads nor shows
    const packed = { 26: 0xe7, 31: 0xcf, 47: 0xdf, 56: 0xc7, 62: 0xc7, 68: 0xc7, 74: 0xc7 }[i];
    if (i !== 18) assert.equal(bits[i], packed ?? 0xff, `byte ${i}`);
  }
  const groups = new Set(P.LAYOUT.map((l) => l.group)), sections = new Set(P.SECTIONS.map((s) => s.key));
  for (const p of kit.params) assert.ok(groups.has(p.group) && sections.has(p.section), p.key);
  assert.equal(new Set(kit.params.map((p) => p.key)).size, kit.params.length);
  assert.equal(P.PARTS.reduce((n, p) => n + p.size, P.RECORD), P.SIZE);
  for (const m of kit.kit.maps(kit.init())[0].kit.notes) for (const c of kit.kit.columns) kit.kit.param('kit', c.key, m.note);
  assert.equal(kit.kit.param('kit', 'decay', 46).key, 'hh.ohdecay'); assert.equal(kit.kit.param('kit', 'level', 46), null);
});

test('messages: form, addresses, damage', () => {
  assert.deepEqual(P.ask({ channel: 4 }), [0xf0, 0x31, 0x0e, 0x56, 4, 0xf7]);
  assert.deepEqual([...P.write({ channel: 2 }, 9 * 200, [255, 1])], [0xf0, 0x31, 0x3e, 0x56, 2, 1800 >> 7, 1800 & 127, 1, 127, 0, 1, 0xf7]);
  assert.deepEqual([...P.write({}, P.KIT_AREA + 19, [65])], [0xf0, 0x31, 0x3f, 0x56, 0, 0, 19, 0, 65, 0xf7]);
  const w = P.parse(P.write({}, P.KIT_AREA + 19, [65])); assert.deepEqual([w.op, w.at, [...w.data]], [0x3f, P.KIT_AREA + 19, [65]]);
  const dump = P.dumpOf({}, demoMemory()); assert.equal(dump.length, 65478); assert.ok(P.isDump(dump)); assert.ok(!P.isDump(dump.slice(2)));
  assert.equal(P.parse([0xf0, 0x31, 0x3e, 0x56, 0, 0, 0, 1, 0xf7]), null);
  assert.equal(P.parse([0xf0, 0x41, 0x3e, 0x56, 0, 0, 0, 1, 1, 0xf7]), null);
  assert.deepEqual(P.select({ channel: 3 }, 2, 200), [[0xb3, 32, 5], [0xc3, 72]]); assert.deepEqual(P.select({}, P.ROM, 99), [[0xb0, 32, 6], [0xc0, 99]]);
  assert.equal(def.gapAfter([0xc0, 1]), 300); assert.equal(def.gapAfter(P.write({}, P.KIT_AREA, [1])), 300); assert.equal(def.gapAfter(P.write({}, 0, [1])), 0);
  assert.ok(def.isRequest(P.ask({}))); assert.ok(!def.recognise(P.ask({}))); assert.ok(def.recognise(dump));
  assert.match(def.describe(P.write({}, 0x900 + 6 * 7, new Uint8Array(6))), /Snare 007/); assert.match(def.describe(P.write({}, P.KIT_AREA + 19 * 300, new Uint8Array(19))), /Bank001 KitNo044/);
});

test('live edits: each controller sets on the simulator what the page shows', () => {
  const sim = def.simulate(), ctx = newCtx(), d = Uint8Array.from(sim.state.edit);
  for (const p of kit.params) {
    if (!p.cc) continue;
    const { min, max } = paramRange(p);
    for (let n = 0; n < 5; n++) {
      const v = p.options ? p.options[rnd(p.options.length)][0] : min + rnd(max - min + 1);
      writeParam(d, p, v);
      const m = p.send(v, ctx, d); assert.ok(m[2] < 128 && m[1] === p.cc); sim.handle(m);
      assert.ok(Math.abs(readParam(sim.state.edit, p) - v) <= (p.max > 63 ? 1 : 0), `${p.key} ${v}`);
    }
  }
  assert.equal(key('bd.velocity').send(1, ctx, d), null);
  // Send: the whole kit, each controller once
  const all = P.controllers(ctx, d); assert.equal(new Set(all.filter((m) => m[1] !== 62).map((m) => m[1])).size, all.length - 11);
  assert.equal(formatParam(key('sd.detune'), 15), '240'); assert.equal(formatParam(key('lt.decay'), 63), '252'); assert.equal(key('lt.decay').parse('252'), 63);
  // a destination past the last one stays and says so
  d[80] = 0x77; assert.match(key('lf.dest2').dynamic(d).options.at(-1)[1], /none/); assert.deepEqual(key('lf.dest1').dynamic(d), {});
});

test('a stored sound chosen by number comes into the kit and to the unit', () => {
  const ctx = withMemory(), st = stateOf(ctx), d = demo(3), p = key('bd.no');
  const other = P.soundFrom(st.mem, P.partOf('bd'), 9);
  writeParam(d, p, 9);
  const out = p.send(9, ctx, d); assert.equal(out.length, 9); assert.deepEqual([...d.slice(19, 28)], [...other]);
  assert.match(p.dynamic(d, ctx).options[9][1], /^009 Demo 009/); assert.equal(p.after(d, 9, ctx), null);
  assert.equal(p.send(9, newCtx(), d), null); assert.match(p.after(d, 9, newCtx()), /not read/);
});

test('Store: unchanged sounds keep their number, changed ones go where the place has them, the question names who shares them', () => {
  const ctx = withMemory(), st = stateOf(ctx), sim = def.simulate();
  const d = P.kitFrom(st.mem, 1, 2); // numbers of its own
  ctx.data.kit = d; P.setName(d, 'Mine'); writeParam(d, key('sd.tune'), 123);
  const plan = storePlan(st, 0, 5, d); assert.deepEqual(plan.writes.map((w) => [w.p.key, w.to]), [['sd', 5]]);
  const q = kit.slots.storeQuestion(0, 6, ctx, d); assert.match(q, /Bank000 KitNo006 "Demo 006" with "Mine"/);
  const msgs = kit.slots.store(0, 5, ctx, Uint8Array.from(d));
  assert.equal(msgs.length, 13); for (const m of msgs) sim.handle(m);
  const back = P.kitFrom(sim.state.mem, 0, 5); assert.equal(P.nameOf(back), 'Mine'); assert.deepEqual([...back.slice(19)], [...d.slice(19)]);
  assert.deepEqual([...sim.state.edit], [...back]); assert.equal(back[9], 5); assert.equal(d[9], 5, 'the page has the number too');
  assert.equal(kit.slots.names(0, ctx)[5], 'Mine'); assert.deepEqual(P.kitFrom(st.mem, 0, 5), back);
  // another kit with the same sound is named
  const e = P.kitFrom(st.mem, 1, 0); writeParam(e, key('bd.tune'), 77);
  assert.match(kit.slots.storeQuestion(1, 0, ctx, e), /Kick 000 \(Demo 000\)/);
  // nothing read yet: the kit's own number, said so
  const bare = newCtx(); assert.match(kit.slots.storeQuestion(0, 8, bare, d), /number 008/); assert.deepEqual([...storePlan(stateOf(bare), 0, 8, d).data.slice(8, 18)], Array(10).fill(8));
});

test('reading: one request for both pages, the kit playing now', async () => {
  const sim = def.simulate(); let asked = 0;
  for (const m of P.select({}, 1, 2)) sim.handle(m);
  const g = { ctx: null, objectData: {}, loadedKeys: new Set(), slots: 0, setSlotName() { this.slots++; }, setObjectData(k, d) { this.objectData[k] = d; this.loadedKeys.add(k); }, emit() {},
    client: { request: async (b, o) => { asked++; const [raw] = sim.handle(b); assert.ok(o.match(null, raw)); return { raw }; } } };
  g.ctx = newCtx({ data: g.objectData }); const sent = []; const api = { g, ctx: g.ctx, send: (x) => sent.push(...x) };
  const [d, s] = await Promise.all([kit.fetch(api), global.fetch(api)]);
  assert.equal(asked, 1); assert.equal(P.nameOf(d), 'Deep'); assert.equal(g.slots, 768); assert.equal(s.length, 16);
  assert.equal(formatParam(global.params.find((p) => p.key === 'bpm'), s[4]), '100'); assert.equal(readParam(s, global.params.find((p) => p.key === 'ctr')), 1);
  assert.equal(P.nameOf(await kit.slots.fetch(api, 0, 3)), 'Demo 003'); assert.equal(asked, 1); assert.deepEqual(sent, P.select({}, 0, 3));
  assert.equal(kit.slots.writable(3), false); assert.equal(kit.slots.names(3, g.ctx).length, 100); assert.equal(ROM_NAMES.length, P.ROM_COUNT);
});

test('ROM kits: chosen by name, never shown with values the unit did not send', async () => {
  const ctx = withMemory(), st = stateOf(ctx), g = { ctx, objectData: ctx.data }, api = { g, ctx, data: demo(4), send: () => assert.fail('nothing to send') };
  assert.equal(kit.warning(ctx), null);
  assert.deepEqual(kit.slots.recall(P.ROM, 7, ctx), P.select({}, P.ROM, 7)); assert.match(kit.warning(ctx), /BankROM 007 Energize\. It does not send/);
  await assert.rejects(kit.slots.fetch(api, P.ROM, 7), /CpyTo/); assert.equal(kit.slots.readable(P.ROM), false); assert.match(kit.slots.note(P.ROM), /^Play only/);
  const mem = demoMemory(); mem[P.SYSTEM + 6] = P.ROM; mem[P.SYSTEM + 5] = 9;
  assert.deepEqual(kit.receive(P.dumpOf({}, mem), demo(4), ctx), demo(4)); assert.match(kit.warning(ctx), /ConeGran/);
  kit.sendAll.build(demo(4), ctx); assert.equal(kit.warning(ctx), null);
  kit.slots.recall(P.ROM, 1, ctx); kit.slots.store(1, 9, ctx, demo(4)); assert.equal(kit.warning(ctx), null); assert.deepEqual(st.slot, { bank: 1, i: 9 });
});

test('the panel: one knob, a kit with all its controllers, a dump', () => {
  const ctx = withMemory(), st = stateOf(ctx); let d = demo(0);
  d = kit.receive([0xb0, 108, 50], d, ctx); assert.equal(d[28], 100);
  assert.equal(kit.receive([0xb0, 108, 50], d, ctx), null); assert.equal(kit.receive([0xb1, 108, 5], d, ctx), null); assert.equal(kit.receive([0xb0, 62, 64], d, ctx), null);
  d = kit.receive([0xb0, 62, 25], d, ctx); assert.equal(readParam(d, key('cp.reverse')), 1);
  const run = (k) => { let out = null; P.snapshotOf(k).forEach((v, i) => { out = kit.receive([0xb0, P.SNAPSHOT[i].cc, v], d, ctx) ?? out; }); return out; };
  const want = P.kitFrom(st.mem, 0, 7); assert.deepEqual(run(want), want); assert.deepEqual(st.slot, { bank: 0, i: 7 });
  const odd = Uint8Array.from(want); odd[19] ^= 0x40; const got = run(odd); assert.equal(got[19] >> 1, odd[19] >> 1); assert.deepEqual(P.snapshotOf(got), P.snapshotOf(odd));
  const mem = demoMemory(); mem[P.SYSTEM + 5] = 4; assert.equal(P.nameOf(kit.receive(P.dumpOf({}, mem), d, ctx)), 'Demo 004');
});

test('a saved memory goes back as writes and leaves the settings; files hold kits', () => {
  const mem = demoMemory(); for (let i = 0; i < P.KIT_AREA; i++) mem[i] = rnd(256); mem[P.SYSTEM + 3] = 99;
  const sim = def.simulate(), out = def.rewriteOnSend(P.dumpOf({ channel: 5 }, mem), newCtx());
  for (const m of out) { assert.ok(m.length < 5000 && m[4] === 0); sim.handle(m); }
  assert.deepEqual(sim.state.mem.slice(0, 0x3f00), mem.slice(0, 0x3f00)); assert.deepEqual(sim.state.mem.slice(P.KIT_AREA, P.KIT_AREA + 768 * 19), mem.slice(P.KIT_AREA, P.KIT_AREA + 768 * 19)); assert.equal(sim.state.mem[P.SYSTEM + 3], 70);
  assert.match(def.sendQuestion(out).text, /all 768/); assert.equal(def.sendQuestion([P.ask({})]), null);
  const one = kit.toSyx(demo(12)); assert.equal(one.length, 11); assert.deepEqual(kit.fromSyx(one), demo(12)); assert.match(def.sendQuestion(one).text, /Bank000 KitNo012 and its sounds/);
  assert.equal(def.rewriteOnSend(one[0], newCtx()), null); assert.equal(def.rewriteOnSend(one[0], newCtx({ channel: 9 }))[0][4], 9); assert.equal(def.rewriteOnSend(P.ask({}), newCtx()), null);
  const items = def.libraryItems([P.dumpOf({}, demoMemory())]); assert.equal(items.length, 1 + DEMO_KITS + 8); assert.equal(items[1].name, 'Demo 000'); assert.equal(items[1].object, 'kit');
  assert.equal(def.libraryItems(one).length, 1); assert.equal(def.libraryItems([one[0]])[0].object, null);
  assert.ok(def.fullDump[0].accept(P.dumpOf({}, mem)));
});

test('names: 8 characters, an empty place as the unit writes it stays', () => {
  const d = P.initKit(); P.setName(d, 'Seven77'); d[7] = 0x80; assert.equal(P.nameOf(d), 'Seven77'); const was = d.slice(0, 8); P.setName(d, P.nameOf(d)); assert.deepEqual(d.slice(0, 8), was);
  P.setName(d, 'Ab'); assert.deepEqual([...d.slice(0, 8)], [65, 98, 32, 32, 32, 32, 32, 32]);
});

test('translator: every byte back on the same unit, other drums by their kind', () => {
  const d = demo(23); d[P.partOf('cr').at + 4] = 3; const c = kit.toCommon(d); assert.equal(c.kind, 'rhythm'); assert.equal(c.notes.length, 10);
  assert.deepEqual(kit.fromCommon(c, null).data, d);
  const plain = { ...c, extra: null }, r = kit.fromCommon(plain, P.initKit());
  for (const p of P.PARTS.slice(0, 9)) assert.ok(Math.abs(r.data[p.at + p.level] - d[p.at + p.level]) <= 1, p.key);
  assert.equal(r.data[21], d[21]); assert.equal(r.data[P.partOf('cr').at + 4] & 3, d[P.partOf('cr').at + 4] & 3); assert.equal(P.nameOf(r.data), P.nameOf(d)); assert.ok(r.report.approximated.length);
  const gm = kit.fromCommon({ kind: 'rhythm', name: 'GM', notes: [{ note: 36, name: 'Kick', level: 0.5 }, { note: 42, name: '808 Closed Hat', level: 1 }, { note: 56, name: 'Cowbell', level: 1 }] }, null);
  assert.equal(gm.data[27], 128); assert.equal(gm.data[P.partOf('hh').at + 7] & 3, 1); assert.match(gm.report.dropped.join(), /1 drum/);
  assert.match(kit.fromCommon({ kind: 'synth', osc: [{ on: true, wave: 'sine', coarse: -20 }], amp: { level: 1 } }, null).report.approximated.join(), /Kick/);
});

const files = firmware('Jomox/AirBase 99/AirBase99_HexBinaries.zip'), older = firmware('Jomox/AirBase 99/JoMoX_AirBase99.zip');
test('ROM kits from the user\'s own firmware: read, shown, followed, stored', { skip: !(files && older) && NO_FIRMWARE }, async () => {
  const { fw, romKit } = _test, t = await fw.read(files); assert.deepEqual(await fw.read(older), t); assert.equal(fw.tables(), null);
  await assert.rejects(fw.read([{ name: 'other.bin', bytes: new Uint8Array(4096) }]), /no AirBase 99 ROM kits/);
  fw.use(t);
  try {
    const ctx = withMemory(), st = stateOf(ctx), sent = [], g = { ctx, objectData: ctx.data }, api = { g, ctx, data: demo(4), send: (x) => sent.push(...x) };
    for (let i = 0; i < P.ROM_COUNT; i++) assert.equal(P.nameOf(romKit(st, i)), ROM_NAMES[i]);
    const d = await kit.slots.fetch(api, P.ROM, 7); assert.deepEqual(d, romKit(st, 7)); assert.deepEqual(sent, P.select({}, P.ROM, 7));
    assert.equal(kit.warning(ctx), null); assert.equal(kit.slots.readable(P.ROM), true); assert.match(kit.slots.note(P.ROM), /your firmware/);
    kit.slots.recall(P.ROM, 8, ctx); assert.match(kit.warning(ctx), /AihrBase/); // played from the list: the page still shows the old one
    let got = null; P.snapshotOf(romKit(st, 12)).forEach((v, i) => { got = kit.receive([0xb0, P.SNAPSHOT[i].cc, v], d, ctx) ?? got; });
    assert.deepEqual(got, romKit(st, 12)); assert.equal(kit.warning(ctx), null);
    for (const m of kit.slots.store(1, 9, ctx, d)) assert.ok(m.length);
    const back = P.kitFrom(st.mem, 1, 9); assert.deepEqual([...back.slice(P.RECORD)], [...d.slice(P.RECORD)]); assert.equal(P.nameOf(back), ROM_NAMES[7]);
  } finally { fw.use(null); }
});
