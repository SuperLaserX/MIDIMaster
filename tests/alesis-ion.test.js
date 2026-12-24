// Alesis Ion editor (js/devices/defs/alesis-ion.js): messages, every setting's bytes, the demo unit, slots, the library and
// the translators. The check against the unit's own OS is in alesis-ion-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import def, { _test as T } from '../js/devices/defs/alesis-ion.js';

const [PROGRAM, SETUP] = def.objects, CTX = { channel: 0, data: {}, loaded: new Set(), names: {} };
const eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), m);
const at = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, CTX) } : p), list = (o) => (!o?.length ? [] : typeof o[0] === 'number' ? [o] : [...o]);
const ends = (q) => { if (q.options) return [q.options[0][0], q.options.at(-1)[0]]; const { min, max } = paramRange(q); return [min, max]; };
const param = (o, key) => o.params.find((p) => p.key === key);
function apiOf(sim) {
  const handle = (m) => (sim.handle(Uint8Array.from(m)) || []).map((x) => Uint8Array.from(x));
  const request = async (b, match) => { const r = handle(b).find(match); if (!r) throw new Error('no reply'); return r; };
  return { ctx: CTX, request: async (b, match, dec) => { const r = await request(b, match); return dec ? dec(r) : r; }, send: (o) => { for (const m of list(o)) handle(m); }, setData(d) { this.data = d; } };
}

test('Ion: messages', () => {
  eq(T.msg.program(4, 2), [0xf0, 0, 0, 0x0e, 0x22, 0x41, 4, 0, 2, 0xf7]); eq(T.msg.bank(1), [0xf0, 0, 0, 0x0e, 0x22, 0x41, 1, 1, 0, 0xf7]);
  for (const o of def.objects) { const d = o.init(), raw = Uint8Array.from(o.toSyx(d)); assert.ok(def.recognise(raw)); eq(o.fromSyx([raw]), d); const bad = Uint8Array.from(raw); bad[80] ^= 1; assert.ok(!def.recognise(bad), 'a damaged dump'); }
  assert.match(def.neverSend([0xf0, 0, 0, 0x0e, 0x22, 0x10, 1, 2, 3, 0xf7]), /OS/); assert.equal(def.neverSend(T.msg.program(0, 0)), null);
  assert.equal(def.neverSend(Uint8Array.from(PROGRAM.toSyx(PROGRAM.init()))), null);
  assert.equal(def.fullDump.length, 5); assert.ok(def.fullDump.every((s) => s.entry));
  assert.equal(def.gapAfter(T.msg.program(0, 0)), 0); assert.equal(def.gapAfter(Uint8Array.from(PROGRAM.toSyx(PROGRAM.init()))), 1200);
});

for (const [name, obj] of [['program', PROGRAM], ['setup', SETUP]]) test(`Ion: every ${name} setting reads back what is written, has a text, and the demo unit takes it`, () => {
  const keys = new Set(), sim = def.simulate(), st = sim.state, d = obj.init(), api = apiOf(sim); T.unit.part = 0;
  api.send(T.msg.setupDump(0x41, T.initSetup())); api.send(obj.sendAll.build(d));
  for (const p of obj.params) {
    assert.ok(!keys.has(p.key) && p.label && p.group, p.key); keys.add(p.key);
    const q = at(p, d); if (q.hidden) continue;
    for (const v of ends(q)) {
      writeParam(d, q, v); assert.equal(readParam(d, q), v, `${p.key} = ${v}`); assert.ok(formatParam(q, v) !== '', p.key);
      api.send(p.send(v, CTX, d)); const held = name === 'program' ? st.parts[0] : st.setup, i = d.findIndex((x, k) => x !== held[k]);
      assert.equal(i, -1, `${p.key} = ${v}: byte ${i} ${d[i]} unit ${held[i]}`);
    }
    if (/^o\d\.semi$/.test(p.key)) { p.set(d, 0); api.send(p.send(0, CTX, d)); } // Fine stands on the side of the semitone
  }
  assert.ok(keys.size >= (name === 'program' ? 220 : 70), `${keys.size}`);
});

test('Ion: what another setting decides shows and hides', () => {
  const d = PROGRAM.init(), shown = (k) => !at(param(PROGRAM, k), d).hidden, set = (k, v) => param(PROGRAM, k).set(d, v);
  set('l1.sync', 1); assert.ok(shown('l1.rate') && !shown('l1.beat')); set('l1.sync', 0); assert.ok(!shown('l1.rate') && shown('l1.beat'));
  set('f2.mode', 1); assert.ok(shown('f2.off') && !shown('f2.freq')); set('f2.mode', 0); assert.ok(!shown('f2.off') && shown('f2.freq'));
  set('t.points', 0); assert.ok(!shown('t.0') && shown('t.4')); set('t.points', 1); assert.ok(shown('t.0'));
  for (const [t] of param(PROGRAM, 'fx.type').options) { set('fx.type', t); const l = PROGRAM.params.filter((p) => /^fx\.\d$/.test(p.key)).map((p) => at(p, d)).filter((q) => !q.hidden).map((q) => q.label); assert.equal(new Set(l).size, l.length); assert.equal(l.length > 0, t > 0, `type ${t}`); }
  set('f1.type', 5); assert.equal(at(param(PROGRAM, 'f1.freq'), d).max, 920); set('f1.type', 1); assert.equal(at(param(PROGRAM, 'f1.freq'), d).max, 1023);
});

test('Ion: changes go by number on the part\'s channel, or as a whole program when the number would reach more', () => {
  const setup = T.initSetup(), d = PROGRAM.init(), p = param(PROGRAM, 'f1.freq'), ctx = { channel: 0, data: { setup }, loaded: new Set(['setup']), names: {} };
  T.unit.part = 2; const l = list(p.send(300, ctx, d)); assert.equal(l.length, 4); assert.equal(l[0][0], 0xb2);
  setup[T.partAt(0) + 3] = setup[T.partAt(2) + 3]; setup[T.partAt(0) + 5] = 1; const one = list(p.send(300, ctx, d)); assert.equal(one.length, 1); eq(one[0].slice(5, 9), [1, 4, 0, 2]);
  T.unit.part = 0;
});

test('Ion: slots, storing and whole banks in the demo unit', { timeout: 20000 }, async () => {
  const sim = def.simulate(), api = apiOf(sim), s = PROGRAM.slots, names = [];
  await s.scanBank(api, 1, (i, n) => { names[i] = n; }); assert.equal(names.length, 128); assert.equal(names[5], PROGRAM.name(sim.state.banks[1][5]));
  const d = PROGRAM.init(); PROGRAM.setName(d, 'Mine'); api.send(s.store(3, 7, CTX, d)); eq(sim.state.banks[3][7], d); assert.ok(await s.stored(api, 3, 7, d)); assert.ok(!(await s.stored(api, 3, 8, d)));
  await s.play(api, 3, 7); assert.equal(PROGRAM.name(api.data), 'Mine');
  const g = SETUP.slots, e = SETUP.init(); SETUP.setName(e, 'Four'); api.send(g.store(0, 9, CTX, e)); assert.ok(await g.stored(api, 0, 9, e));
  const raw = sim.handle(T.msg.bank(3)); assert.equal(def.libraryItems(raw).length, 128); assert.equal(def.libraryItems(raw)[7].name, 'Mine');
});

test('Ion: translators', () => {
  const d = PROGRAM.init(), c = PROGRAM.toCommon(d); delete c.extra;
  const { data } = PROGRAM.fromCommon(c), again = PROGRAM.toCommon(data); delete again.extra; assert.deepEqual(again, c);
  const own = PROGRAM.toCommon(d); eq(PROGRAM.fromCommon(own).data, d, 'its own sound comes back as it was');
  const s = SETUP.init(), k = SETUP.toCommon(s); delete k.extra; eq(SETUP.fromCommon(k).data, s);
});
