// The editor of the first Jomox Alpha Base (js/devices/defs/jomox-alphabase.js, on the Mk II's modules): the parameters, the
// demo unit, reading what is sent from its panel, storing kits, patterns one by one, the library, and the way to and from the
// Mk II. The checks against the unit's own OS: jomox-alphabase-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/jomox-alphabase.js';
import mk2 from '../js/devices/defs/jomox-alphabase-mk2.js';
import xbase09 from '../js/devices/defs/jomox-xbase09.js';
import { M } from '../js/devices/defs/jomox-alphabase-layout.js';
import * as G from '../js/devices/defs/jomox-alphabase-mk2-groove.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';

const u8 = (x) => Uint8Array.from(x), same = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;
const obj = (key) => def.objects.find((o) => o.key === key), T = def._test;

/** g and api with the demo unit behind them. press: the panel sends what is asked by itself. */
function device({ confirm = () => true, press = true } = {}) {
  const sim = def.simulate(), sent = [], said = [], asked = [], subs = new Set(), g = { objectData: {}, loadedKeys: new Set(), ctx: {}, emit() {} };
  const give = (m) => queueMicrotask(() => [...subs].forEach((cb) => cb(m)));
  g.ctx.loaded = g.loadedKeys;
  g.client = { send: async (b) => { sent.push(b); sim.handle(b).forEach(give); } };
  g.transport = { sim, on: (_e, cb) => { subs.add(cb); return () => subs.delete(cb); }, ...(press ? { _reply: give } : {}) };
  const api = { g, ctx: g.ctx, confirm: async (...a) => { asked.push(a); return confirm(...a); }, toast: (t) => said.push(t), refresh() {} };
  return { sim, g, api, sent, said, asked, give, st: M.stateOf(g) };
}
const valuesOf = (p, d) => { if (p.options) return p.options.filter(([, t]) => t !== 'another controller').map(([v]) => v); const r = paramRange(p, d); return [r.min, r.max]; };

test('every parameter reads back what is written and touches no other', () => {
  for (const key of ['kit', 'pattern', 'parts']) {
    const o = obj(key), ps = o.params;
    assert.equal(new Set(ps.map((p) => p.key)).size, ps.length);
    assert.deepEqual([...new Set(o.layout.map((x) => x.group))].sort(), [...new Set(ps.map((p) => p.group))].sort());
    for (const p of ps.filter((q) => !q.readOnly && (key !== 'pattern' || /\D(1|64)$|scale|chain|last|shuffle|roll$/i.test(q.key)))) {
      const d = o.init(), before = ps.map((q) => readParam(d, q));
      for (const v of valuesOf(p, d)) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); assert.equal(typeof formatParam(p, v, d), 'string'); }
      ps.forEach((q, i) => { if (q !== p) assert.equal(readParam(d, q), before[i], `${p.key} changed ${q.key}`); });
    }
  }
});

test('every word of a kit and of a pattern has a setting, but for those the OS never reads', () => {
  const covered = (o) => {
    const seen = new Set();
    for (const fill of [0, 0xff]) { const was = o.init().fill(fill); for (const p of o.params) for (const v of valuesOf(p, was)) { const d = u8(was); writeParam(d, p, v); for (let i = 0; i < d.length; i += 2) if (d[i] !== was[i] || d[i + 1] !== was[i + 1]) seen.add(i / 2); } }
    return seen;
  };
  const kit = covered(obj('kit')), free = []; for (let i = 0; i < M.KIT_WORDS; i++) if (!kit.has(i) && !(0x26b1 + i >= 0x27a0 && 0x26b1 + i < 0x27a8)) free.push((0x26b1 + i).toString(16));
  assert.deepEqual(free, ['26bd', '26be', '26e4', '26f9', '270e', '2723', '2738', '274d', '275a', '275b', '2766', '2767', '2792', '27a8']);
  const pat = covered(obj('pattern')), left = []; for (let i = 0; i < M.PATTERN_WORDS; i++) if (!pat.has(i)) left.push(i.toString(16));
  assert.deepEqual(left, []);
});

test('the page sends a controller or the whole kit, and takes the unit\'s knobs', () => {
  const { sim } = device(), kit = obj('kit'), d = u8(sim.state.editKit);
  for (const p of kit.params) for (const v of valuesOf(p, d)) { writeParam(d, p, v); p.send(v, {}, d).forEach((m) => sim.handle(m)); assert.ok(same(sim.state.editKit, d), `${p.key} ${v}`); }
  const next = kit.receive([0xb0, 101, 77], M.initKit()); assert.equal(readParam(next, kit.params.find((p) => p.key === 'kd.pitch')), 77);
  assert.equal(kit.receive([0xb0, 101, 77], next), null, 'nothing new'); assert.equal(kit.receive([0x90, 60, 1], d), null);
  assert.equal(M.nameOf(kit.receive(M.kitDump(M.setName(M.initKit(), 'Sent there')), d)), 'Sent there');
});

test('a kit is read from the panel, named and stored', async () => {
  const { sim, api, sent, said, g } = device(), kit = obj('kit');
  const d = await kit.slots.fetch(api, 0, 2);
  assert.equal(M.nameOf(d), 'Demo Low'); assert.deepEqual([...sent[0]], [0xcb, 2]); assert.match(said[0], /DumpKit/);
  const names = []; await kit.slots.scanBank(api, 0, (i, n) => { names[i] = n; }); assert.equal(names.length, 16); assert.equal(names[0], 'Demo Round');
  await assert.rejects(kit.slots.scanBank(api, 1, () => {}), /000-015/);
  M.setName(d, 'Mine'); kit.slots.store(3, 4, g.ctx, d).forEach((m) => sim.handle(m));
  assert.equal(M.nameOf(sim.state.kits[52]), 'Mine'); assert.equal(sim.state.refused, 0);
  const bank = await obj('kitbank').fetch(api); assert.equal(bank.length, 16 * M.KIT);
  obj('kitbank').slots.store(0, 7, g.ctx, bank).forEach((m) => sim.handle(m)); assert.equal(M.nameOf(sim.state.kits[112]), 'Demo Round');
});

test('an incomplete or missing dump changes nothing', async () => {
  const { api, give, st, g } = device({ press: false });
  const job = T.listen(api, 1, 'DumpKit'); give(M.kitDump(M.initKit()).slice(0, 400)); await assert.rejects(job, /incomplete/);
  assert.equal(st.kits.size, 0);
  const closed = { g: { ...g, transport: null }, toast() {} }; await assert.rejects(T.listen(closed, 1, 'DumpKit'), /No MIDI input/);
});

test('a pattern: the bank is asked for, the program change goes after it; storing is done on the unit', async () => {
  const { sim, api, sent, asked, st, g } = device(), pattern = obj('pattern');
  const d = await pattern.slots.fetch(api, 0, 1); assert.ok(same(d, sim.state.patterns[1])); assert.match(asked[0][1], /Bank LED 1/);
  await pattern.slots.fetch(api, 0, 2); assert.equal(asked.length, 1, 'the same bank is not asked for twice');
  // stopped, a program change alone stays in the bank chosen on the unit
  sim.handle([0xcd, 33]); assert.equal(sim.state.pattern, 1); sim.handle([0xfa]); sim.handle([0xcd, 33]); assert.equal(sim.state.pattern, 33); sim.handle([0xfc]); sim.bank(0);
  assert.equal(pattern.slots.store(2, 5, g.ctx, d), null); assert.equal(st.kept.size, 1);
  sent.length = 0; assert.deepEqual(await T.sendPatterns(api), []);
  assert.deepEqual([...sent[0]], [0xcd, 37]); assert.ok(M.isDump(sent[1], 2)); assert.equal(sent.length, 2);
  sim.storePattern(); assert.ok(same(sim.state.patterns[37], d)); assert.equal(st.kept.size, 0);
  for (const no of [/^Send/, /^Bank/, /^Store/]) {
    const x = device({ confirm: (t) => !no.test(t) }); pattern.slots.store(1, 1, x.g.ctx, d);
    assert.match((await T.sendPatterns(x.api))[0], /kept here/); assert.equal(x.st.kept.size, 1); assert.equal(x.sent.length, String(no) === '/^Store/' ? 2 : 0);
  }
});

test('notes on the grid', () => {
  let seed = 3; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
  for (let i = 0; i < 40; i++) {
    const d = M.initPattern(); M.setWord(d, M.SCALE, i & 3); for (let t = 0; t < 11; t++) M.setLast(d, t, 1 + rnd(64));
    for (let k = 0; k < 64; k++) for (let t = 0; t < 11; t++) if (!rnd(4)) M.setWord(d, M.stepAt(k, t), rnd(65536));
    const r = G.patternBytes(G.patternModel(d), d); assert.ok(same(r.d, d), `pattern ${i}`); assert.deepEqual([r.moved, r.dropped, r.foreign, r.beyond], [0, 0, 0, 0]);
  }
  const was = M.initPattern(), p = G.patternModel(was), e = (tick, note, vel = 63) => ({ part: 'D', tick, note, vel, gate: 6 });
  p.length = 32 * 12; p.events = [e(0, 36, 127), e(1, 36), e(13, 40), e(372, 76), e(24, 20)];
  const r = G.patternBytes(p, was); assert.deepEqual([r.moved, r.dropped, r.foreign, r.beyond], [2, 1, 1, 0]);
  assert.equal(M.lastOf(r.d, 10), 32); assert.ok(M.hit(r.d, 31, 10).on && M.hit(r.d, 1, 1).on && !M.hit(r.d, 1, 1).accent);
});

test('the groove page keeps changes and sends them', async () => {
  const p2 = M.initPattern();
  const { sim, api, st, sent, said } = device(), gp = def.groove.patterns, p = await gp.read(api, 0, 0);
  gp.keep(api, 0, 0, p); assert.equal(st.kept.size, 0, 'nothing changed');
  p.events.push({ part: 'D', tick: 12, note: 40, vel: 127, gate: 6 }); assert.deepEqual(await gp.write(api, 0, 0, p), []); sim.storePattern();
  assert.ok(M.hit(sim.state.patterns[0], 1, 1).accent); assert.match(gp.slotLabel(0, 0), /^01 16: /);
  M.setLast(p2, 0, 9); obj('pattern').slots.store(0, 6, api.ctx, p2);
  sent.length = 0; await def.groove.batch.refresh(api); assert.equal(st.kept.size, 1, 'edits stay'); assert.equal(st.patterns.size, 16);
  assert.deepEqual(sent.map((m) => m[1]), Array.from({ length: 16 }, (_, i) => i), 'one pattern after the other, not DumpAllSeq');
  const names = []; await obj('pattern').slots.scanBank(api, 2, (i, n) => { names[i] = n; }); assert.equal(names.length, 16); assert.equal(st.patterns.size, 32);
  assert.ok(said.every((t) => !/DumpAllSeq/.test(t)));
});

test('mutes, channels', () => {
  const { sim } = device(), parts = obj('parts'); parts.params.find((p) => p.key === 'oh.mute').send(1).forEach((m) => sim.handle(m));
  assert.equal(sim.state.muted.indexOf(true), 3); assert.equal(parts.multi.count, 11);
  for (const c of parts.multi.columns) for (const l of c.params) assert.equal(parts.params.filter((p) => p.label === l).length, 11);
});

test('monitor text, files, the Branch Library', () => {
  const kits = Array.from({ length: 16 }, (_, i) => M.kitDump(M.setName(M.initKit(), `Kit ${i}`))), pat = M.patternDump(M.initPattern());
  assert.match(def.describe(kits[3]), /kit "Kit 3"/); assert.match(def.describe(pat), /pattern/); assert.equal(def.describe(u8([0xf0, 0x41, 1, 0xf7])), null);
  assert.ok(def.recognise(kits[0]) && def.recognise(pat)); assert.ok(!def.recognise(kits[0].slice(0, 90)));
  const os = u8([0xf0, 0x31, 0x7f, 0x5d, 1, 2, 0xf7]), sample = u8([0xf0, 0x31, 0x3f, 0x5d, 3, 0x55, 1, 2, 3, 0xf7]);
  for (const m of [os, sample]) { assert.ok(def.skipOnSend(m)); assert.ok(!def.recognise(m)); } assert.equal(def.skipOnSend(pat), null);
  const items = def.libraryItems([...kits, pat]); assert.equal(items.length, 18); assert.equal(items[0].object, 'kitbank');
  for (const o of ['kit', 'pattern', 'kitbank'].map(obj)) { const d = o.init(); assert.ok(same(o.fromSyx(o.toSyx(d)), d)); assert.ok(same(o.fromCommon(o.toCommon(d), null).data, d)); }
  assert.equal(M.nameOf(M.setName(M.initKit(), 'A name that is far too long')).length, 16);
});

test('translator: a kit of another drum machine', () => {
  const other = xbase09.objects.find((o) => o.toCommon && o.patchKinds?.includes('rhythm')) ?? xbase09.objects.find((o) => o.toCommon), c = other.toCommon(other.init());
  const { data, report } = obj('kit').fromCommon(c, M.initKit()); assert.equal(data.length, M.KIT); assert.ok(report.approximated.length);
  const mine = obj('kit').toCommon(M.initKit()); assert.equal(mine.notes.length, 11); assert.equal(new Set(mine.notes.map((n) => n.note)).size, 11);
});

test('to and from the Mk II: the messages stay apart, kits and patterns are translated', () => {
  const of2 = (key) => mk2.objects.find((o) => o.key === key), P1 = new Map(obj('kit').params.map((p) => [p.key, p])), P2 = new Map(of2('kit').params.map((p) => [p.key, p]));
  const mine = obj('kit').toSyx(M.initKit())[0], other = of2('kit').toSyx(of2('kit').init())[0];
  assert.ok(!def.recognise(other) && !mk2.recognise(mine) && !def.isOwn(other) && !mk2.isOwn(mine)); assert.equal(obj('kit').fromSyx([other]), null);
  assert.deepEqual([...P2.keys()].filter((k) => !P1.has(k)), ['ch', 'oh', 'cp', 'rm', 'cr', 'rd'].map((s) => `${s}.nzvol`)); assert.ok([...P1.keys()].every((k) => P2.has(k)));
  // every setting both have keeps its value, both ways
  let seed = 9; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
  const any = (o) => { const d = o.init(); for (const p of o.params) writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1)); return M.setName(d, 'Travels'); };
  for (let i = 0; i < 20; i++) {
    const a = any(of2('kit')), there = obj('kit').fromCommon(of2('kit').toCommon(a), null), b = any(obj('kit')), back = of2('kit').fromCommon(obj('kit').toCommon(b), null);
    for (const [k, p] of P1) { assert.equal(readParam(there.data, p), readParam(a, P2.get(k)), k); assert.equal(readParam(back.data, P2.get(k)), readParam(b, p), k); }
    assert.equal(M.nameOf(there.data), 'Travels'); assert.equal(readParam(back.data, P2.get('cp.nzvol')), 127);
  }
  const loud = of2('kit').init(); for (const [k, v] of [['cp.rout', 1], ['cp.metal', 9], ['cp.nzvol', 40]]) writeParam(loud, P2.get(k), v);
  assert.match(obj('kit').fromCommon(of2('kit').toCommon(loud), null).report.approximated.join(), /Noise Volume of Clap/);
  // a pattern: no kit number here, no Noise Volume lock
  const p = M.initPattern(); M.setWord(p, M.SCALE, 0x0702); M.setWord(p, M.stepAt(3, 4) + 1, 0x8000 | 89 << 8 | 50); M.setWord(p, M.stepAt(4, 4) + 1, 0x8000 | 112 << 8 | 50);
  const { data, report } = obj('pattern').fromCommon(of2('pattern').toCommon(p), null);
  assert.equal(M.word(data, M.SCALE), 2); assert.equal(M.word(data, M.stepAt(3, 4) + 1), 0); assert.equal(M.word(data, M.stepAt(4, 4) + 1), 0x8000 | 112 << 8 | 50);
  assert.match(report.dropped.join(), /Kit 7/); assert.match(report.dropped.join(), /Noise Volume on 1/);
  assert.ok(same(of2('pattern').fromCommon(obj('pattern').toCommon(data), null).data, data));
  const bank = obj('kitbank').fromCommon(of2('kitbank').toCommon(of2('kitbank').init()), null); assert.equal(bank.data.length, 16 * M.KIT); assert.equal(M.nameOf(bank.data.subarray(15 * M.KIT)), 'Init');
});
