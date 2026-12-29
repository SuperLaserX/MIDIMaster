// Kawai MP4, MP5, MP8 and MP8II (kawai-mp*.js): messages, settings, dumps from the panel, stores and the translator, without the firmware.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import mp4 from '../js/devices/defs/kawai-mp4.js';
import mp5 from '../js/devices/defs/kawai-mp5.js';
import mp8 from '../js/devices/defs/kawai-mp8.js';
import mp8ii from '../js/devices/defs/kawai-mp8ii.js';
import * as F from '../js/devices/defs/kawai-mp-data.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const DEFS = { mp4, mp5, mp8, mp8ii }, u8 = (d) => Uint8Array.from(d), by = (o, k) => o.params.find((p) => p.key === k), look = (p, d) => ({ ...p, ...p.dynamic?.(d) });
const dice = (s) => (n) => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) % n; };
const any = (o, r) => { const d = o.init(); for (const p0 of o.params) { const p = look(p0, d); if (!p.hidden) writeParam(d, p, p.options ? p.options[r(p.options.length)][0] : p.min + r(p.max - p.min + 1)); } return d; };
/** A page's calls against the demo unit. */
function bench(def) {
  const subs = new Set(), sim = def.simulate(), sent = [], ctx = { channel: 0, data: {} };
  const transport = { sim, on: (_n, f) => { subs.add(f); return () => subs.delete(f); }, emit: (_n, m) => [...subs].forEach((f) => f(m)) }, g = { transport, ctx, entry: {}, emit() {} };
  const api = { g, ctx, toast() {}, send(l) { for (const m of typeof l[0] === 'number' ? [l] : l) { sent.push(m); sim.handle(m); } }, setData(d) { api.data = d; } }; return { api, sim, sent, ctx, subs, g };
}

for (const [kind, def] of Object.entries(DEFS)) {
  const [setup, sound] = def.objects;
  test(`${kind}: every setting is written and read at its own place`, () => {
    for (const o of [setup, sound].filter(Boolean)) { const r = dice(3), keys = new Set(); for (const p0 of o.params) { assert.ok(!keys.has(p0.key), p0.key); keys.add(p0.key); const d = o.init(), p = look(p0, d); for (let i = 0; i < 5; i++) { const v = p.options ? p.options[r(p.options.length)][0] : p.min + r(p.max - p.min + 1); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} = ${v}`); assert.ok(d.every((x) => x < 128), p.key); } } }
  });
  test(`${kind}: the zone switch and its mode set which sections play, as the panel does`, () => {
    const d = setup.init(), at = (z) => [d[F.INT(z) + 6], d[F.EXT(z) + 9]], set = (k, v) => writeParam(d, by(setup, k), v);
    assert.deepEqual(at(0), [1, 0]); set('z1.mode', 0); assert.deepEqual(at(0), [1, 1]); set('z1.mode', 2); assert.deepEqual([...at(0), d[17]], [0, 1, 2]); set('z1.on', 0); assert.deepEqual(at(0), [0, 0]); set('z2.on', 1); assert.deepEqual(at(1), [1, 0]);
    const shown = (k) => !look(by(setup, k), d).hidden; assert.ok(!shown('z1.tone') && shown('z1.out.channel') && shown('z2.tone') && !shown('z2.out.channel'));
  });
  test(`${kind}: pan moves a knob set to CC 10, as the unit does`, () => { const d = setup.init(); writeParam(d, by(setup, 'z1.pan'), 20); assert.equal(readParam(d, by(setup, 'z1.ccValue0')), 20); assert.equal(readParam(d, by(setup, 'z1.ccValue1')), 64); });
  test(`${kind}: messages both ways`, () => {
    const d = any(setup, dice(9)), m = setup.sendAll.build(d, { channel: 4 })[0]; assert.deepEqual(m.slice(0, 6), [0xf0, 0x40, 4, 0x20, 0, F.MODEL[kind]]); assert.equal(m.length, 439); assert.deepEqual(setup.fromSyx([m]), d); assert.deepEqual(setup.receive(u8(m)), d);
    for (const [i, v] of [[1, 0x41], [5, 0x0b], [3, 0x24]]) { const x = m.slice(); x[i] = v; assert.equal(setup.receive(x), null); } assert.equal(setup.receive([...m.slice(0, 200), 0xf7]), null, 'a cut message');
    const list = Array.from({ length: F.COUNT[kind] }, (_, i) => F.putName(any(setup, dice(i)), `N ${i}`)), all = F.buildAll(kind, list, 2), back = F.dumpsOf(kind, all); assert.equal(back.length, 1); assert.deepEqual(back[0].list, list); assert.ok(def.sendQuestion(all)); assert.equal(def.sendQuestion([m]), null);
    if (kind !== 'mp4') { assert.ok(all.every((x) => x.length <= 128)); assert.equal(F.dumpsOf(kind, [...all.slice(0, 9), ...all.slice(10)]).length, 0, 'a part is missing'); }
    assert.equal(def.libraryItems(all).length, F.COUNT[kind]); assert.equal(def.tidySend([m], { channel: 7 })[0][2], 7); assert.ok(def.skipOnSend([0xf0, 0x40, 0, 0x21, 0, F.MODEL[kind], 1, 2, 0xf7]));
  });
  test(`${kind}: dumps from the panel, names, a store that keeps the others`, async () => {
    const { api, sim, sent, ctx } = bench(def); assert.deepEqual(await setup.fetch(api), sim.now());
    for (const [o, what] of [[setup, 'setups'], [sound, 'sounds']].filter((x) => x[0])) {
      const s = o.slots, per = s.count; assert.equal(s.writable(0, ctx), false); assert.throws(() => s.store(0, 1, ctx, o.init()), /Read all/); assert.ok(s.cannotRead(0, 0, ctx));
      await o.actions[0].run(api); assert.ok(s.writable(0, ctx)); assert.equal(s.names(0, ctx).length, per); const before = sim.mem[what].map((d) => u8(d)), d = any(o, dice(5)), bank = s.banks.length - 1, n = bank * per + 3; if (o === sound) d.set([F.PANEL.mp5[n] >> 7, F.PANEL.mp5[n] & 127], 8); // a place keeps its tone
     
      assert.match(s.storeQuestion(bank, 3, ctx), new RegExp(`all ${F.COUNT[kind]}`)); api.send(s.store(bank, 3, ctx, d)); sim.mem[what].forEach((x, i) => assert.deepEqual(x, i === n ? d : before[i], `${what} ${i}`)); sent.length = 0; assert.deepEqual(await s.fetch(api, bank, 3), d); assert.ok(sent.length);
    }
  });
  test(`${kind}: a dump nobody asked for is kept`, () => { const { g, sim, ctx, subs } = bench(def); def.status(g); assert.equal(subs.size, 1); for (const m of sim.panel('setups')) g.transport.emit('sysex', u8(m)); assert.equal(setup.slots.names(0, ctx)[0], 'Demo Piano'); });
  test(`${kind}: translator`, () => {
    for (let i = 0; i < 20; i++) for (const o of [setup, sound].filter(Boolean)) { const d = any(o, dice(i)), c = o.toCommon(d); assert.deepEqual(o.fromCommon(c).data, d); JSON.stringify(c); delete c.extra; const e = o.fromCommon(c).data; assert.equal(e.length, o.size); if (c.parts.length) assert.equal(o.toCommon(e).parts[0].name, c.parts[0].name); }
    const c = { model: 1, name: 'Other', parts: [{ on: true, name: 'Rock Organ', low: 0, high: 59, level: 0.5 }, { on: true, name: 'Zzyzx', level: 1 }], effects: { chorus: { type: 'Chorus', level: 0.4 } } }, r = setup.fromCommon(c); assert.equal(readParam(r.data, by(setup, 'z1.tone')), 81); assert.equal(r.data[26], 1); assert.ok(r.report.dropped.length);
  });
}
test('between the MP4 and the MP5: the sounds go by name', () => {
  const four = mp4.objects[0], five = mp5.objects[0], r = dice(1);
  for (let i = 0; i < 30; i++) { const d = any(four, r), e = five.fromCommon(four.toCommon(d)).data, back = four.fromCommon(five.toCommon(e)).data; for (const z of [0, 1, 2, 3]) { const [a, b, c] = [[four, d], [five, e], [four, back]].map(([o, x]) => readParam(x, by(o, `z${z + 1}.tone`))); assert.equal(F.toneName('mp5', b).replace('Acc.', 'Acc'), F.toneName('mp4', a)); assert.equal(c, a); } assert.equal(F.nameOf(e), F.nameOf(d)); assert.ok(e.every((x) => x < 128) && back.every((x) => x < 128)); }
  const d = five.init(); d[F.INT(0) + 40] = 21; assert.equal(four.fromCommon(five.toCommon(d)).data[34], 10, 'Tremolo 3 is not on the MP4'); });
