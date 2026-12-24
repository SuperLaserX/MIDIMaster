// Alesis Micron and Akai Miniak editors (js/devices/defs/alesis-micron-common.js): messages, every setting, the notes, the demo
// unit, storing by name, the library and the translators. The check against the units' own OS: alesis-micron-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import micron, { _test as N } from '../js/devices/defs/alesis-micron.js';
import miniak, { _test as K } from '../js/devices/defs/akai-miniak.js';
import { setupAt, rhythmAt, patternAt, fromImage, toImage } from '../js/devices/defs/alesis-micron-objects.js';
import { word } from '../js/devices/defs/alesis-ion-common.js';

const CTX = { channel: 0, data: {}, loaded: new Set(), names: {} };
const eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), m);
const at = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, CTX) } : p), list = (o) => (!o?.length ? [] : typeof o[0] === 'number' ? [o] : [...o]);
const ends = (q) => { if (q.options) return [q.options[0][0], q.options.at(-1)[0]]; const { min, max } = paramRange(q); return [min, max]; };
function apiOf(sim) {
  const handle = (m) => (sim.handle(Uint8Array.from(m)) || []).map((x) => Uint8Array.from(x));
  const request = async (b, { match }) => { const r = handle(b).find((x) => match(null, x)); if (!r) throw new Error('No answer: timeout'); return { raw: r }; };
  return { ctx: CTX, g: { client: { request } }, send: (o) => { for (const m of list(o)) handle(m); }, setData(d) { this.data = d; } };
}

for (const [def, T, name] of [[micron, N, 'Micron'], [miniak, K, 'Miniak']]) {
  const [PROGRAM, SETUP, PATTERN, RHYTHM] = def.objects;

  test(`${name}: messages`, () => {
    eq(T.msg.ask(3, 300), [0xf0, 0, 0, 0x0e, 0x26, 0x43, 2, 0, 44, 0xf7]);
    def.objects.forEach((o, i) => { const d = o.init(), raw = Uint8Array.from(o.toSyx(d)); assert.ok(def.recognise(raw), o.key); assert.ok(T.same(i + 1, o.fromSyx([raw]), d)); eq(fromImage(i + 1, toImage(i + 1, fromImage(i + 1, d))), fromImage(i + 1, d)); assert.equal(def.neverSend(raw), null); });
    assert.match(def.neverSend([0xf0, 0, 0, 0x0e, 0x26, 0x10, 1, 2, 3, 0xf7]), /OS/); assert.ok(def.fullDump.every((s) => s.entry)); assert.equal(def.fullDump.length, 80);
  });

  test(`${name}: every setting reads back what is written and has a text`, () => {
    def.objects.forEach((o) => {
      const d = o.init(), keys = new Set(); if (o === SETUP) { o.params[0].set(d, 3); o.params[1].set(d, 2); } if (o === RHYTHM) o.params.find((p) => p.key === 'drums').set(d, 3);
      for (const p of o.params) {
        assert.ok(!keys.has(p.key) && p.label && p.group, p.key); keys.add(p.key);
        const q = at(p, d); if (q.hidden || /^(s\.parts|s\.beats|drums)$/.test(p.key)) continue;
        for (const v of ends(q)) { writeParam(d, q, v); assert.equal(readParam(d, q), v, `${o.key} ${p.key} = ${v}`); assert.ok(formatParam(q, v) !== '', p.key); }
      }
    });
  });

  test(`${name}: a program changes live, by number, once it was chosen`, { timeout: 20000 }, async () => {
    const sim = def.simulate(), st = sim.state, api = apiOf(sim); T.live.number = 0; const d0 = PROGRAM.init();
    assert.ok(!PROGRAM.params[0].send(1, CTX, d0));
    const d = await PROGRAM.slots.fetch(api, 0, 4); assert.equal(st.number, 5); assert.equal(PROGRAM.name(d), 'Program 005');
    let sent = 0;
    for (const p of PROGRAM.params) {
      const q = at(p, d); if (q.hidden) continue;
      for (const v of ends(q)) { writeParam(d, q, v); const m = list(p.send(readParam(d, q), CTX, d)); api.send(m); sent += m.length > 0; if (m.length) { const h = st.all[1].get(5), i = d.findIndex((x, k) => x !== h[k] && k !== 0x112); assert.equal(i, -1, `${p.key} = ${v}: byte ${i}`); } else d.set(st.all[1].get(5)); }
    }
    assert.ok(sent > 300, `${sent}`); T.live.number = 0;
  });

  test(`${name}: new parts, rhythms and effects carry the marks without which the unit starts them anew`, () => {
    const d = SETUP.init(); SETUP.params[0].set(d, 2); SETUP.params[1].set(d, 1);
    for (const i of [0, 1]) assert.equal(word(d, setupAt.part(i) + 8) & 255, 0x94); assert.equal(word(d, setupAt.beat(0) + 4) & 255, 0x52);
    assert.equal(d[setupAt.fx + 3], 0x60); assert.equal(d[setupAt.fx + 15], 0x68); assert.equal(d[19], 0x18);
    assert.equal(PATTERN.init()[23], 0x40); assert.equal(RHYTHM.init()[19], 0x17);
    assert.equal(at(SETUP.params[1], d).options.length, 6); // no more than five rhythms
    const type = SETUP.params.find((p) => p.key === 'fx.type'), a6 = SETUP.params.find((p) => p.key === 'fx.a6'), a1 = SETUP.params.find((p) => p.key === 'fx.a1');
    type.set(d, 4); assert.equal(at(a6, d).options.length, 2); type.set(d, 2); assert.equal(at(a1, d).min, 0);
  });

  test(`${name}: storing keeps the name of the slot, or adds an object`, { timeout: 20000 }, async () => {
    const sim = def.simulate(), st = sim.state, api = apiOf(sim), s = PROGRAM.slots; await s.fetch(api, 0, 2);
    const d = PROGRAM.init(); PROGRAM.setName(d, 'Mine'); const copy = Uint8Array.from(d);
    assert.match(s.storeQuestion(0, 2, CTX, copy), /Program 003/); api.send(s.store(0, 2, CTX, copy)); assert.equal(st.all[1].size, 40); assert.equal(PROGRAM.name(st.all[1].get(3)), 'Program 003'); assert.ok(await s.stored(api, 0, 2, copy));
    api.send(s.store(T.NEW, 0, CTX, d)); assert.equal(st.all[1].size, 41); assert.equal(PROGRAM.name(st.all[1].get(41)), 'Mine');
    PROGRAM.setName(d, 'A name of more than fourteen'); assert.equal(PROGRAM.name(d).length, 14);
  });

  test(`${name}: notes of patterns and rhythms come back as they were`, () => {
    const sim = def.simulate();
    for (const t of [3, 4]) for (const d of sim.state.all[t].values()) eq(T.groove.toImage(T.groove.toPattern(t, d, 1)), d);
    assert.ok(word([...sim.state.all[3].values()][0], patternAt.notes) > 0 && word([...sim.state.all[4].values()][0], rhythmAt.count) > 0);
  });

  test(`${name}: translators`, () => {
    const d = PROGRAM.init(), c = PROGRAM.toCommon(d); eq(PROGRAM.fromCommon(c).data, d); delete c.extra;
    const again = PROGRAM.toCommon(PROGRAM.fromCommon(c).data); delete again.extra; assert.deepEqual(again, c);
    const s = SETUP.init(), k = SETUP.toCommon(s); delete k.extra; const b = SETUP.fromCommon(k).data; assert.ok(T.same(2, b, s));
  });
}

test('A sound goes between the Ion, the Micron and the Miniak with every setting they share', async () => {
  const ion = (await import('../js/devices/defs/alesis-ion.js')).default.objects[0], M = micron.objects[0], A = miniak.objects[0];
  const d = ion.init(), set = (o, x, k, v) => o.params.find((p) => p.key === k).set(x, v), get = (o, x, k) => o.params.find((p) => p.key === k).get(x);
  for (const [k, v] of [['f1.freq', 512], ['f1.type', 7], ['o2.shape', -30], ['e2.d', 77], ['m1.src', 5], ['m1.dst', 9], ['m1.lvl', -250]]) set(ion, d, k, v);
  const m = M.fromCommon(ion.toCommon(d)).data, a = A.fromCommon(M.toCommon(m)).data, back = ion.fromCommon(A.toCommon(a)).data;
  for (const k of ['f1.freq', 'f1.type', 'o2.shape', 'e2.d', 'm1.src', 'm1.dst', 'm1.lvl']) { assert.equal(get(M, m, k), get(ion, d, k), k); assert.equal(get(ion, back, k), get(ion, d, k), k); }
});
