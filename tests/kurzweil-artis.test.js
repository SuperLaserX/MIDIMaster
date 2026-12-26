// Kurzweil Artis and Artis SE: the editors' parameters, messages and live editing against their own demo units, where they are not the SP4-7's
// (tests/kurzweil-sp4-7.test.js). tests/kurzweil-artis-emu.test.js puts the same messages into the units' own operating systems.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { unit } from '../js/devices/defs/kurzweil-artis.js';
import se, { unit as SE } from '../js/devices/defs/kurzweil-artis-se.js';
import sp4 from '../js/devices/defs/kurzweil-sp4-7.js';
import pc3 from '../js/devices/defs/kurzweil-pc3.js';
import { ARTIS as M, ARTIS_SE } from '../js/devices/defs/kurzweil-sp4-model.js';

const { T, HEAD } = M, { newKb3 } = unit, flat = (x) => (Array.isArray(x) && Array.isArray(x[0]) || ArrayBuffer.isView(x?.[0]) ? x : x?.length ? [x] : []);
const of = (d, key) => d.objects.find((o) => o.key === key), obj = (key) => of(def, key), same = (a, b, why = 'the unit holds the same') => assert.deepEqual(Array.from(a), Array.from(b), why);
/** An editor page connected to a demo unit. */
function page(key, d = def, U = unit) {
  const box = d.simulate(), o = of(d, key), ctx = { deviceId: 127, channel: 0, names: {} }, sent = [];
  const to = (msgs) => flat(msgs).flatMap((m) => { sent.push(m); return (box.handle(Uint8Array.from(m)) || []).map((r) => Uint8Array.from(r)); });
  const client = { request: async (b, opt) => { const hit = to([b]).find((r) => !opt.match || opt.match(null, r)); if (!hit) throw new Error('no reply'); return { raw: hit }; } };
  const api = { ctx, data: o.init(), g: { client, objectData: {}, emit() {} }, send: (m) => to(m), setData(x) { this.data = x; this.g.objectData[key] = x; }, confirm: async () => true };
  Object.assign(U.X.view, { layer: 0, zone: 0, box: 0 });
  return {
    box, o, api, ctx, sent, to, open: async (b, i) => api.setData(await o.slots.fetch(api, b, i)), badge: () => o.badge(api.g)?.text,
    set: (k, v) => { const p = o.params.find((x) => x.key === k); assert.ok(p && !p.dynamic?.(api.data, ctx)?.hidden, k); p.set(api.data, v); to(o.sendParam(p, v, api.data, ctx)); },
  };
}

test('every parameter of both shows a value it offers, writes it back unchanged, and has a home section', () => {
  for (const [d, U] of [[def, unit], [se, SE]]) for (const [o, x] of [...d.objects.map((q) => [q, q.init()]), [of(d, 'program'), U.newKb3()]]) {
    const keys = new Set(), sections = new Set(o.sections.map((s) => s.key));
    for (const p of o.params) {
      assert.ok(!keys.has(p.key), `${o.key} ${p.key} twice`); keys.add(p.key);
      assert.ok(sections.has(p.section), `${o.key} ${p.key}: section ${p.section}`);
      const now = p.dynamic?.(x, { names: {} }) ?? {};
      if (now.hidden || p.readOnly) continue;
      const v = p.get(x), list = 'options' in now ? now.options : p.options, before = Uint8Array.from(x), ui = { ...p, ...now };
      if (list) assert.ok(list.some((e) => e[0] === v) && list.every((e) => e[1] !== undefined && !/^\(-?\d+\)$/.test(e[1])), `${d.unitId} ${o.key} ${p.key} ${p.label}: ${v}`);
      else { assert.ok(v >= ui.min && v <= ui.max, `${o.key} ${p.key} ${p.label}: ${v}`); if (ui.format) for (const e of [ui.min, ui.max]) assert.doesNotMatch(String(ui.format(e)), /undefined|NaN|^\(-?\d+\)$/, `${o.key} ${p.key} ${e}`); }
      p.set(x, v); assert.deepEqual(x, before, `${o.key} ${p.key}: set to its own value`);
    }
  }
});

test('the words are the unit\'s: multis, its switches in the order of the panel, the algorithms after 138, KB3 Trigger', () => {
  const s = obj('setup'), groups = (sec) => [...new Set(s.params.filter((p) => p.section === sec && !p.view).map((p) => p.group))];
  assert.equal(s.label, 'Multi'); assert.deepEqual(groups('switches'), ['Pedal SW1a', 'Pedal SW1b', 'Pedal SW2a', 'Pedal SW2b', 'Variation button', 'Switch 1', 'Switch 2', 'Switch 3', 'Switch 4', 'Switch 5']);
  assert.deepEqual(groups('sliders'), [...'ABCDEFGHI'].map((x) => `Slider ${x}`)); assert.deepEqual(groups('pedals'), ['CC Pedal']); assert.ok(s.params.find((p) => p.section === 'switches').view, 'the zone is chosen first');
  for (const d of [def, se]) { const all = JSON.stringify(d.objects.map((o) => [o.label, o.note, o.sections, o.params.map((p) => [p.label, p.group, p.help, p.options?.length < 9 ? p.options : 0])])); assert.doesNotMatch(all, /[Ss]etups?\b/); assert.doesNotMatch(JSON.stringify([d.coverage, d.unitSetup]), /SP4|PC3|[Ss]etup /); }
  const at = (key, zone) => { const d = s.init(); s.params.find((p) => p.key === key).set(d, 5); const z = s.init(); return [...d].findIndex((v, i) => v !== z[i]) - M.zoneAt(zone); };
  assert.equal(at('Programmable Switch 9.onv', 0), 0x3e4 + 0x14); assert.equal(at('Foot Switch 1.onv', 0), 0x2bb + 0x14);
  const alg = obj('program').params.find((p) => p.options?.some(([v, t]) => v === 3201 && /^3201/.test(t))), d = obj('program').init(); assert.ok(alg); alg.set(d, 3201); assert.equal(alg.get(d), 3201);
  assert.deepEqual(obj('master').params.filter((p) => ['kb3trig', 'fxmode', 'velmap'].includes(p.key)).map((p) => [p.label, p.options.map(([, t]) => t)]).filter(([, o]) => o.length), [['FX Select', ['Performance', 'Multi']], ['KB3 Trigger', ['Low', 'High']]]);
});

test('numbers, banks and notes on storing: own programs and multis are 257-512', async () => {
  for (const key of ['program', 'setup']) {
    const p = page(key), sl = p.o.slots; assert.deepEqual(sl.banks.map(([b]) => b), [2, 3, 0, 1, 8]); assert.equal(M.parse(Uint8Array.from(p.o.toSyx(p.o.init(), {})[0])).id, 257);
    assert.doesNotMatch(sl.storeQuestion(2, 0, p.ctx), /buttons/); assert.doesNotMatch(sl.storeQuestion(3, 127, p.ctx), /buttons/); assert.match(sl.storeQuestion(8, 0, p.ctx), /257-512/); assert.equal(sl.slotLabel(3, 127), '512');
    if (key === 'program') assert.deepEqual(sl.recall(2, 1, { channel: 2 }), [[0xb2, 0, 0], [0xb2, 32, 2], [0xc2, 1]], 'program change 1 is ID 258');
    await p.open(2, 0); assert.equal(p.badge(), 'Live: 257'); p.to(sl.store(2, 60, p.ctx, p.api.data)); same(p.box.state.mem.get(`${key === 'program' ? T.PROGRAM : T.SETUP}:317`).data, M.objectForm(key === 'program' ? T.PROGRAM : T.SETUP, p.api.data));
  }
});

test('what plays is found by its name while a multi plays: the channel\'s number is another program\'s then', async () => {
  const p = page('program'); p.box.state.program = { id: 6, d: M.setName(p.o.init(), unit.X.FACTORY[T.PROGRAM].get(6)) }; M.put16(p.box.state.master, unit.X.channelAt(0), 1);
  await p.o.actions.find((a) => a.label === 'Read what plays').run(p.api); assert.equal(p.badge(), 'Live: 6');
});

test('live editing: a program, a multi\'s ninth switch, the KB3 trigger', async () => {
  for (const [d, U, no] of [[def, unit, 0x13], [se, SE, 0x17]]) {
    const s = page('setup', d, U); await s.open(2, 0); s.set('Programmable Switch 9.onv', 5); s.set('z2.transpose', -12); same(M.objectForm(T.SETUP, s.box.state.setup), M.objectForm(T.SETUP, s.api.data));
    const p = page('program', d, U); await p.open(2, 0); p.set('ctl' in p ? '' : p.o.params.find((x) => x.label === 'Coarse').key, 7); assert.deepEqual([...p.sent.at(-1).slice(0, 5)], [0xf0, 7, no, 127, 2]);
    const m = page('master', d, U); m.api.setData(await m.o.fetch(m.api)); m.set('kb3trig', 1); assert.equal(m.box.state.master[HEAD + 0x41], 1); m.set('bank', 2); assert.equal(m.box.state.master[HEAD + 0x3d], 2);
  }
});

test('a zone\'s volume and pan are one value with the controls assigned to them; None stays alone; not on the SP4-7', () => {
  const o = obj('setup'), d = o.init(), P = (k) => o.params.find((p) => p.key === k), get = (k) => P(k).get(d), set = (k, v) => P(k).set(d, v); unit.X.view.zone = 0;
  set('Slider A.to', 7); set('Slider B.to', 10); set('Slider C.to', 7); set('Slider D.to', 1); set('Slider D.entry', 5); set('z1.vol', 50); set('z1.pan', 20);
  assert.deepEqual(['A', 'B', 'C', 'D'].map((x) => get(`Slider ${x}.entry`)), [50, 20, 50, 5]); set('Slider C.entry', 60); assert.deepEqual([get('z1.vol'), get('Slider A.entry'), get('z1.pan')], [60, 60, 20]);
  set('z1.vol', -1); assert.equal(get('Slider A.entry'), 60); set('Slider A.entry', -1); assert.equal(get('Slider C.entry'), 60); assert.equal(get('z1.volx'), o.init()[M.zoneAt(0) + 0x1c]);
  const s = of(sp4, 'setup'), x = s.init(), S = (k) => s.params.find((p) => p.key === k); S('Slider A.to').set(x, 7); S('Slider A.entry').set(x, 9); S('z1.vol').set(x, 50); assert.equal(S('Slider A.entry').get(x), 9);
});

test('the complete dump goes back as it was', () => {
  for (const d of [def, se]) {
    const box = d.simulate(), at = (m) => (box.handle(Uint8Array.from(m)) || []).map((r) => Uint8Array.from(r)), all = [];
    for (const x of d.fullDump) {
      const mine = []; let over = false;
      for (const r of flat(x.bytes({ deviceId: 127 })).flatMap(at)) { if (over) continue; if (x.end?.(r)) { over = true; continue; } if (x.accept(r)) mine.push(r); if (mine.length && typeof x.expect === 'function' && x.expect(mine)) over = true; }
      assert.ok(over || x.expect === 5, `${x.label} ends`); all.push(...mine);
    }
    const other = d.simulate(); other.state.mem.clear();
    for (const m of all) for (const x of d.rewriteOnSend(m, { deviceId: 0 }) ?? [m]) other.handle(Uint8Array.from(x));
    assert.deepEqual([...other.state.mem.keys()].sort(), [...box.state.mem.keys()].sort()); for (const [k, v] of box.state.mem) same(other.state.mem.get(k).data, v.data, k);
  }
});

test('Artis, Artis SE, SP4-7 and PC3 are told apart; programs go whole between them', () => {
  const inquiry = Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]), all = [def, se, sp4, pc3], id = (d) => Uint8Array.from(d.simulate().handle(inquiry)[0]);
  assert.equal(def.describeIdentity(id(def)), 'Artis (OS 2.50)'); assert.equal(se.describeIdentity(id(se)), 'Artis SE (OS 2.50)');
  for (const a of all) for (const b of all) if (a !== b) { assert.equal(a.describeIdentity(id(b)), null); assert.equal(a.recognise(Uint8Array.from(of(b, 'program').toSyx(of(b, 'program').init(), {})[1])), false); }
  for (const a of [def, se]) for (const b of all) if (a !== b) for (const key of ['program', 'chain', 'preset']) for (const [x, y] of [[a, b], [b, a]]) {
    const from = of(x, key), d = from.setName(from.init(), 'Traveller'), there = of(y, key).fromCommon(from.toCommon(d));
    assert.deepEqual(from.fromCommon(of(y, key).toCommon(there.data)).data.subarray(HEAD), d.subarray(HEAD), `${key} ${x.unitId} ${y.unitId}`); assert.deepEqual(there.report.dropped ?? [], []);
  }
  // an algorithm only the newer ones have is told
  const o = obj('program'), d = o.init(); o.params.find((p) => p.options?.some(([v]) => v === 3201)).set(d, 3201); assert.match(of(pc3, 'program').fromCommon(o.toCommon(d)).report.dropped.join(), /Algorithm 3201/); assert.deepEqual(of(se, 'program').fromCommon(o.toCommon(d)).report.dropped ?? [], []);
});

test('a multi goes whole between the two, its zones\' programs by name', () => {
  const A = obj('setup'), B = of(se, 'setup'), fa = unit.X.FACTORY[T.PROGRAM], fb = SE.X.FACTORY[T.PROGRAM], [ia, name] = [...fa].find(([i, n]) => i > 128 && fb.get(i) !== n && [...fb.values()].includes(n)), ib = [...fb].find(([, n]) => n === name)[0];
  const d = A.setName(A.init(), 'Traveller'); A.params.find((p) => p.key === 'z1.program').set(d, ia);
  const r = B.fromCommon(A.toCommon(d)), prog = B.params.find((p) => p.key === 'z1.program'); assert.equal(prog.get(r.data), ib); const z = M.zoneAt(0); assert.deepEqual([r.data[z + 0x0c], r.data[z + 0x0d]], [ib - 1 >> 7, ib - 1 & 127]); assert.match(r.report.mapped.join(), /by name/);
  assert.deepEqual(A.fromCommon(B.toCommon(r.data)).data.subarray(HEAD), d.subarray(HEAD));
  prog.set(r.data, 300); assert.equal(prog.get(A.fromCommon(B.toCommon(r.data)).data), 300, 'an own program keeps its number');
  const only = [...fb].find(([, n]) => ![...fa.values()].includes(n)); if (only) { prog.set(r.data, only[0]); assert.match(A.fromCommon(B.toCommon(r.data)).report.dropped.join(), /choose one here/); }
  assert.equal(of(sp4, 'setup').fromCommon(A.toCommon(d)).data.length, ARTIS_SE.SIZE[T.SETUP]);
});

test('two connected units do not mix', () => {
  assert.notEqual(unit.X.view, SE.X.view); const o = obj('program'), d = o.setName(o.init(), 'Only here'), g = { objectData: { program: d } };
  o.slots.store(2, 40, { deviceId: 127, channel: 0, names: {} }, d); assert.match(o.badge(g).text, /^Live/); assert.doesNotMatch(of(se, 'program').badge(g).text, /^Live/);
  assert.ok(M.isKb3(newKb3()));
});
