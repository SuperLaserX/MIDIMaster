// Roland VK-8 and VK-8M: the editors with their simulators. What the units' own OS do with the messages: roland-vk8-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vk8 from '../js/devices/defs/roland-vk8.js';
import vk8m from '../js/devices/defs/roland-vk8m.js';
import vk88 from '../js/devices/defs/roland-vk88.js';
import { connect, tools } from './helpers/roland-ckp.js';

const UNITS = [['VK-8', vk8, 'roland-vk8'], ['VK-8M', vk8m, 'roland-vk8m']];
for (const [N, def, id] of UNITS) {
  const T = def._test, { ctx, obj, split, hex, par, shown, everyByte, ownPlaces } = tools(def), R = obj('registration'), S = obj('system'), word = T.big ? 'Preset' : 'Registration';

  test(`${N}: connecting loads the sound that plays and the system; stored sounds are read and written by address`, async () => {
    const { g, errors, api } = await connect(def, id, N);
    assert.deepEqual(errors, []); assert.deepEqual([...g.loadedKeys].sort(), ['registration', 'system']);
    const a = api('registration'), d = await R.slots.fetch(a, 2, 5); d[T.organ] = 3;
    await a.send(R.slots.store(4, 1, g.ctx, d)); assert.deepEqual([...await R.slots.fetch(a, 4, 1)], [...d]);
    assert.equal(hex(R.slots.store(2, 5, ctx, d)[0]), '20 15 00 00'); assert.equal(R.slots.slotLabel(2, 5), '36'); assert.equal(R.slots.banks().length * R.slots.count(), T.big ? 64 : 36);
    const P = obj('patch'); T.T.target.patch = T.big ? 1 : 0; assert.equal(P.name(await P.fetch(api('patch'))), 'SpringRev'); T.T.target.patch = 0;
    if (T.big) { // a tone without a patch says so
      const f = api('patch'), tone = async (n) => { const x = R.init(); x[9] = n; await f.send(T.write('registration', x, 0x10)); };
      await tone(5); assert.equal(P.name(await P.fetch(f)), 'Choir'); await tone(0); await assert.rejects(P.fetch(f), /Piano and Brass/);
    }
    g.destroy();
  });
  test(`${N}: a stored sound is selected on the control channel, eight numbers to a bank`, () => {
    assert.deepEqual(R.slots.recall(1, 2, ctx), [[0xb0, 0, 85], [0xb0, 32, 0], [0xc0, 10]]);
    const system = S.init(); system[T.midi] = 6; assert.equal(R.slots.recall(0, 0, { ...ctx, loaded: new Set(['system']), data: { system } })[2][0], 0xc6);
  });
  test(`${N}: every byte has one parameter, in range and in its list; what only the other unit has is hidden`, () => {
    everyByte(); assert.equal([...R.params, ...S.params].filter((p) => p.hidden).length, T.big ? 0 : 18); assert.ok([...R.params, ...S.params].every((p) => p.hidden === (p.group === 'Not used' || undefined)));
  });
  test(`${N}: nothing goes outside the sound that plays and the system blocks`, () => { ownPlaces(); });
  test(`${N}: drawbars in the order of the unit`, () => { assert.deepEqual(R.layout[0].rows.map((r) => r.keys.length), [9, 9, 2]); for (const k of R.layout[0].rows.flatMap((r) => r.keys)) { const p = R.params.find((x) => x.key === k); assert.deepEqual([p.control, p.min, p.max], ['drawbar', 0, 8]); } });
  test(`${N}: dumps ask for every stored sound once; files go there and back`, () => {
    assert.equal(def.fullDump.length, 2 + (T.big ? 64 : 36)); assert.equal(def.fullDump[2].entry, `${word}s, bank 1`); assert.equal(new Set(def.fullDump.slice(2).map((s) => String(s.bytes(ctx)))).size, def.fullDump.length - 2);
    const d = R.init(); d[T.organ + 4] = 6; const items = def.libraryItems(split([...R.toSyx(d, ctx), 0xf0, 0x41, 0x10, 0, 0x4d, 0x12, 127, 127, 127, 127, 127, 5, 0xf7])); assert.equal(items.length, 1); assert.deepEqual([...R.fromSyx(items[0].msgs)], [...d]);
    const P = obj('patch'), file = split(P.toSyx(P.init(), ctx)); assert.equal(hex(file[0]), T.big ? '11 60 00 00' : '13 00 00 00'); assert.equal(def.libraryItems(file)[0].object, 'patch'); assert.equal(!!obj('rhythm'), T.big);
  });
  test(`${N}: values outside the ranges of the unit never leave the editor`, () => { const d = R.init(); d.fill(127); const out = R.fromSyx(split(R.toSyx(d, ctx))); for (const p of R.params) { const q = shown(p, out); assert.ok(out[p.offset] >= q.min && out[p.offset] <= q.max, p.label); } });
  test(`${N}: the OS keeps four wheel types; the D Beam has ${T.big ? 'five' : 'six'} functions`, () => { assert.equal(par(R, 'Tone wheels', 'Wheel type').options.length, 4); assert.equal(par(R, 'D Beam', 'Function').options.length, T.big ? 5 : 6); });
}
test('the identity tells the two units apart', () => {
  const id = (n) => Uint8Array.from([0xf0, 0x7e, 0x10, 6, 2, 0x41, 0x4d, 1, 0, n, 0, 0, 0, 0, 0xf7]); assert.deepEqual([vk8.identity(id(0)), vk8.identity(id(1)), vk8m.identity(id(0)), vk8m.identity(id(1))], [true, false, false, true]);
});
test('translators: exact within a unit; drawbars, tones and effects go to and from other organs', () => {
  const R = (d) => d.objects[0], T = vk8._test, d = R(vk8).init(); d[8] = 1; d[9] = 4; d[T.organ + 3] = 5; d[T.fx + 5] = 0; d[T.fx + 3] = 127;
  const c = R(vk8).toCommon(d); assert.deepEqual([...R(vk8).fromCommon(c, R(vk8).init()).data], [...d]); assert.ok(c.osc.some((o) => o.wave === 'rom:Jazz Scat')); assert.equal(c.voice.bendUp, undefined);
  const m = R(vk8m).fromCommon(c, R(vk8m).init()); assert.deepEqual([...m.data.slice(vk8m._test.organ, vk8m._test.organ + 9)], [...d.slice(T.organ, T.organ + 9)]); assert.match(m.report.dropped.join(), /beyond the drawbars/); assert.equal(m.data[vk8m._test.fx + 3], 127);
  const k = R(vk88).fromCommon(c, R(vk88).init()).data; assert.deepEqual([...k.slice(vk88._test.organ, vk88._test.organ + 9)], [...d.slice(T.organ, T.organ + 9)]); assert.equal(k[8], 6);
  // a sound without drawbars still sounds on the module
  const saw = R(vk8m).fromCommon({ model: c.model, kind: 'patch', name: 'Lead', osc: [{ on: true, wave: 'saw', level: 1 }] }, R(vk8m).init()).data; assert.deepEqual([...saw.slice(vk8m._test.organ, vk8m._test.organ + 4)], [8, 8, 8, 0]);
});
