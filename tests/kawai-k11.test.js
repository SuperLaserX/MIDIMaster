// The Kawai K11 / GMega definitions without the firmware: messages, pages, the demo unit, dumps, the library, translators.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import k11 from '../js/devices/defs/kawai-k11.js';
import gmega from '../js/devices/defs/kawai-gmega.js';
import * as C from '../js/devices/defs/kawai-k11-common.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const obj = (def, key) => def.objects.find((o) => o.key === key);
const values = (p) => (p.options ? p.options.map(([v]) => v) : [p.min, p.max]);
const list = (m) => (!m ? [] : typeof m[0] === 'number' ? [m] : m);
const bytes = (m) => list(m).map((x) => Uint8Array.from(x));
const { cur, swapWith, missing } = k11._test;
/** An editor that has read the demo unit. */
function pair(def, keyboard) {
  const sim = def.simulate(), ctx = { deviceId: 0, loaded: new Set(), data: {} };
  def._test.keep(C.stateOf(ctx), C.everything(sim.state, keyboard).map((b) => C.decode(b, keyboard)).filter((x) => x.kind !== 13));
  for (const k of Object.keys(def._test.cur)) def._test.cur[k] = 0;
  return { sim, ctx, st: C.stateOf(ctx) };
}
const place = (st, sources) => Array.from({ length: 128 }, (_, i) => i).find((i) => C.sourcesAt(st, i) === sources);
const play = (sim, m) => { for (const b of bytes(m)) sim.handle(b); };
const odd = (o, d, seed) => { let i = seed; for (const p of o.params) { const r = values(p); writeParam(d, p, r[i++ % r.length]); } return d; };

test('K11: one parameter per value, none shares a byte with another', () => {
  for (const def of [k11, gmega]) for (const o of def.objects) {
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, o.key);
    const at = new Map();
    for (const p of o.params) {
      at.set(p.offset, [...(at.get(p.offset) || []), p.key]);
      for (const v of values(p)) { const d = o.init(); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${o.key} ${p.label} = ${v}`); }
    }
    assert.deepEqual([...at.values()].filter((k) => k.length > 1), [], o.key);
    const named = o.key === 'single' ? 81 - 9 - 2 : o.key === 'pc' ? 22 : o.key === 'perf' ? 76 : o.key === 'system' ? (def === k11 ? 16 : 13) : o.size;
    assert.equal(at.size, named, `${o.key}: every byte has a parameter (AM and DCF link are one for both sources)`);
  }
});

test('K11: messages as the unit takes them; nothing else is one', () => {
  assert.deepEqual(C.request({ deviceId: 5 }), [0xf0, 0x40, 5, 1, 0, 8, 0xf7]);
  assert.deepEqual(C.one({ deviceId: 5 }, 1, 2, 9, 100), [0xf0, 0x40, 5, 0x10, 0, 8, 1, 2, 9, 6, 4, 0xf7]);
  const d = odd(obj(k11, 'single'), C.initSingle(), 2); C.tidySingle(d);
  const x = C.decode(C.singleMsg({}, 9, d));
  assert.deepEqual([x.kind, x.i], [9, 9]); assert.deepEqual(x.data, d);
  const bad = C.singleMsg({}, 9, d); bad[20] = 0x20;
  assert.equal(C.decode(bad), null); assert.equal(C.decode(bad.slice(0, 50)), null);
  assert.equal(C.decode([0xf0, 0x40, 0, 0x20, 0, 4, 0, 0, 0xf7]), null, 'a K4 message');
  assert.equal(gmega.recognise(Uint8Array.from(C.keyboardMsg({}, C.initSystem()))), false, 'the GMega has no keyboard');
  assert.equal(k11.recognise(Uint8Array.from(C.keyboardMsg({}, C.initSystem()))), true);
  assert.deepEqual([C.gapAfter(C.one({}, 0, 1, 0, 2)), C.gapAfter(C.systemMsg({}, C.initSystem())), C.gapAfter(C.one({}, 1, 2, 0, 5))], [2300, 2600, 0]);
});

test('K11: a single has the sources of its place, and the dump tells them apart', () => {
  const both = odd(obj(k11, 'single'), C.initSingle(2), 1); C.tidySingle(both);
  const one = C.fitSingle(both, 1), back = C.fitSingle(one, 2);
  assert.deepEqual([one[C.TWO], back[C.TWO], back[C.SRC]], [0, 1, 0], 'a source added is muted');
  assert.deepEqual(C.decode(C.singleMsg({}, 70, one)).data, one);
  const o = obj(k11, 'single');
  for (const p of o.params.filter((q) => q.section === 's2' || q.key === 'am')) assert.equal(p.dynamic(one).hidden, true, p.key);
  // of key and semitones only the one that applies shows
  for (const track of [0, 1]) { const d = C.initSingle(); d[2] = track; C.tidySingle(d); const hid = (k) => !!o.params.find((p) => p.key === k).dynamic(d).hidden; assert.deepEqual([hid('s1_3'), hid('s1_4')], [!!track, !track]); }
});

for (const [def, keyboard] of [[k11, true], [gmega, false]]) test(`${def === k11 ? 'K11' : 'GMega'}: every change of a page that shows what the unit holds reaches it`, () => {
  const { sim, ctx, st } = pair(def, keyboard);
  for (const key of ['single', 'pc', ...(keyboard ? ['perf'] : []), 'kit']) for (const i of key === 'kit' ? [3] : [0, 40]) {
    const o = obj(def, key); def._test.cur[key] = i;
    const d = Uint8Array.from(st[key][i]);
    assert.equal(o.warning({ ...ctx, data: { [key]: d } }), null);
    for (const p of o.params) for (const v of values(p).slice(-3)) {
      const view = p.dynamic ? p.dynamic(d, ctx) : {}; if (view.hidden) continue;
      writeParam(d, p, v); const m = list(o.sendParam(p, v, d, ctx));
      assert.ok(m.length, `${key} ${p.key} = ${v}`); play(sim, m);
      assert.equal(readParam(d, p), v); assert.deepEqual(sim.state[key][i], d, `${key} ${i} ${p.key} = ${v}`);
    }
    if (o.nameField) { o.nameField.set(d, 'New name'); play(sim, o.nameField.send(d, ctx)); assert.deepEqual(sim.state[key][i], d, 'the name'); }
  }
  ctx.data = { system: Uint8Array.from(st.system), section: Uint8Array.from(st.sections) };
  for (const [key, at] of [['system', 'system'], ['section', 'sections']]) for (const p of obj(def, key).params) {
    if (p.sec > 3 || p.key === 'y0') continue;
    for (const v of values(p)) { const d = ctx.data[key]; writeParam(d, p, v); play(sim, obj(def, key).sendParam(p, v, d, ctx)); assert.deepEqual(sim.state[at], d, `${p.key} = ${v}`); }
  }
});

test('K11: a page with something else stays in the editor until Send stores it', () => {
  const { sim, ctx, st } = pair(k11, true), o = obj(k11, 'single'), level = o.params.find((p) => p.key === 's1_27');
  cur.single = 3; const other = odd(o, C.initSingle(), 5); C.tidySingle(other); ctx.data = { single: other };
  writeParam(other, level, 11);
  assert.deepEqual(o.sendParam(level, 11, other, ctx), []); assert.match(o.warning(ctx), /not what single 004 holds/);
  assert.match(o.sendAll.question(other, ctx), /replaces single 004.* in the K11/);
  play(sim, o.sendAll.build(other, ctx));
  assert.equal(o.warning(ctx), null); assert.deepEqual(sim.state.single[3], other); assert.deepEqual(st.single[3], other);
  writeParam(other, level, 12); assert.equal(list(o.sendParam(level, 12, other, ctx)).length, 1);
  // nothing read yet
  const fresh = { deviceId: 0, loaded: new Set(), data: { single: other } };
  assert.deepEqual(o.sendParam(level, 12, other, fresh), []); assert.match(o.warning(fresh), /Not read yet/);
  // a place with one source loses the second, and the question says so
  const single1 = place(st, 1); cur.single = single1;
  assert.match(o.sendAll.question(other, ctx), /one source, so S2 is left out/);
  play(sim, o.sendAll.build(other, ctx)); assert.equal(other[C.TWO], 0); assert.deepEqual(sim.state.single[single1], other);
});

test('K11: Swap places gives a sound two sources and moves the names along', () => {
  const { sim, ctx, st } = pair(k11, true), x = place(st, 1), y = place(st, 2), a = Uint8Array.from(st.single[x]), b = Uint8Array.from(st.single[y]);
  play(sim, swapWith(ctx, x, y));
  assert.deepEqual([st.single[x], st.single[y]], [b, a]); assert.deepEqual(sim.state.single, st.single); assert.deepEqual(sim.state.places, st.places);
  assert.deepEqual([C.sourcesAt(st, x), C.sourcesAt(st, y)], [2, 1]);
});

for (const [def, keyboard, count] of [[k11, true, 620], [gmega, false, 298]]) test(`${def === k11 ? 'K11' : 'GMega'}: one complete dump becomes one entry per bank and goes back whole`, () => {
  const { sim, ctx } = pair(def, keyboard), step = def.fullDump[0], got = [];
  for (const m of step.bytes(ctx)) for (const r of sim.handle(Uint8Array.from(m)) || []) if (step.accept(r)) got.push(r);
  assert.equal(got.length, count - (keyboard ? 1 : 0)); assert.equal(step.expect(got), true); assert.equal(step.expect(got.slice(0, -1)), false);
  assert.equal(missing(got.map((m) => C.decode(m)), keyboard), 0); assert.ok(missing(got.slice(5).map((m) => C.decode(m)), keyboard) > 0);
  const results = [{ label: step.label, count: got.length, bytes: 1, messages: got, step }], seen = {}, names = [];
  def.afterFullDump({ ctx, g: { setObjectData: (k, d) => { seen[k] = d; }, setSlotName: (...a) => names.push(a) }, results });
  assert.deepEqual(results.map((r) => r.label), ['Singles', ...(keyboard ? ['Performances'] : []), 'Drum sounds', 'Drum kits', 'Sections', 'System settings']);
  assert.deepEqual(Object.keys(seen).sort(), def.objects.map((o) => o.key).sort());
  const back = def.simulate(); for (const k of ['single', 'pc', 'kit', 'perf']) back.state[k].forEach((d) => { d.fill(0, 0, 20); });
  for (const r of results) { const items = def.libraryItems(r.messages); assert.ok(items.length); for (const it of items) { play(back, it.msgs); if (it.object) assert.equal(it.data.length, obj(def, it.object).size, it.label); } }
  for (const k of ['single', 'pc', 'kit', 'perf', 'system', 'sections', 'places']) assert.deepEqual(back.state[k], sim.state[k], k);
  assert.match(def.sendQuestion(got).text, /128 singles/); assert.equal(def.sendQuestion([C.request(ctx)]), null);
  assert.ok(def.skipOnSend(got.find((m) => m[6] === 6))); assert.equal(def.skipOnSend(got[3]), null);
  assert.deepEqual(def.simulate().handle(Uint8Array.from([...C.request(ctx).slice(0, -1), 0, 0xf7])), [], 'a longer request is none');
});

test('K11: the unit answers the request only in bank USER, and values out of range change nothing', () => {
  const sim = k11.simulate(), before = JSON.stringify(sim.state);
  for (const m of [C.one({}, 1, 4, 0, 129), C.one({}, 3, 14, 0, 4, 1), C.one({}, 4, 17, 0, 0), C.one({}, 0, 1, 0, 6), C.one({}, 13, 1, 0, 68)]) sim.handle(Uint8Array.from(m));
  assert.equal(JSON.stringify(sim.state), before);
  sim.handle(Uint8Array.from(C.one({}, 0, 0, 0, 1))); assert.deepEqual(sim.handle(Uint8Array.from(C.request({}))), []);
});

test('K11: one section at a time has SOLO', () => {
  const { sim, ctx, st } = pair(k11, true), o = obj(k11, 'section'), d = ctx.data.section = Uint8Array.from(st.sections);
  for (const s of [2, 7]) { const p = o.params.find((q) => q.key === `x${s}_3`); writeParam(d, p, 2); play(sim, o.sendParam(p, 2, d, ctx)); }
  assert.deepEqual([d[2 * C.SEC + 3], d[7 * C.SEC + 3]], [1, 2]); assert.deepEqual(sim.state.sections, d);
});

test('K11: changes made on the unit show on the page they are of', () => {
  const { ctx } = pair(k11, true), o = obj(k11, 'single'); cur.single = 4;
  assert.equal(o.receive(Uint8Array.from(C.one(ctx, 3, 13, 5, 7, 8)), null, ctx), null, 'another single');
  const d = o.receive(Uint8Array.from(C.one(ctx, 3, 13, 4, 7, 8)), null, ctx); assert.deepEqual([d[13], d[C.SRC + 13]], [7, 8]);
  assert.equal(obj(k11, 'section').receive(Uint8Array.from(C.one(ctx, 1, 2, 3, 77)), null, ctx)[3 * C.SEC + 2], 77);
});

test('K11 and GMega: sounds go to the shared model and back, whole; from other sounds in range', () => {
  for (const o of k11.objects.filter((x) => x.toCommon)) for (const seed of [0, 1, 4]) {
    const d = odd(o, o.init(), seed); if (o.key === 'single') C.tidySingle(d);
    const c = JSON.parse(JSON.stringify(o.toCommon(d, {}))), g = obj(gmega, o.key);
    assert.deepEqual(o.fromCommon(c).data, d, o.key); if (g) assert.deepEqual(g.fromCommon(c).data, d, `${o.key} on the GMega`);
    delete c.extra; const other = o.fromCommon(c);
    for (const p of o.params) { const v = readParam(other.data, p); assert.ok(p.options ? p.options.some(([x]) => x === v) : v >= p.min && v <= p.max, `${o.key} ${p.key} = ${v}`); }
  }
  const c = { kind: 'patch', name: 'Two', osc: [{ wave: 'saw', on: true, level: 1, coarse: 0 }, { wave: 'square', on: true, level: 1, coarse: 7 }], filter: { type: 'lpf', cutoff: 0.5 }, amp: { env: { attack: 0, decay: 1, sustain: 1, release: 0 } } };
  const s = obj(k11, 'single').fromCommon(c); assert.equal(s.data[C.TWO], 1); assert.ok(s.report.approximated.some((t) => /Waves/.test(t)));
  assert.equal(obj(k11, 'single').fromCommon(c, C.initSingle(1)).data[C.TWO], 1, 'two oscillators need a place with two sources');
});

test('K11 and GMega: setup texts fit', () => {
  for (const def of [k11, gmega]) for (const x of def.unitSetup) assert.ok(x.name.length <= 50 && x.value.length <= 45 && x.where.length <= 90 && x.need.length <= 80 && x.need.endsWith('.') && (x.more || '').length <= 170, x.name);
});
