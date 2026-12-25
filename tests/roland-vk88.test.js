// Roland VK-88: the editor with its simulator. What the unit's own OS does with the messages: roland-vk88-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeParam } from '../js/core/model/memmap.js';
import def from '../js/devices/defs/roland-vk88.js';
import vr760 from '../js/devices/defs/roland-vr760.js';
import { connect, tools } from './helpers/roland-ckp.js';

const T = def._test, { ctx, obj, split, hex, par, shown, everyByte, ownPlaces } = tools(def), R = obj('registration'), S = obj('system');

test('connecting loads the registration that plays and the system; registrations are read and stored by address', async () => {
  const { g, errors, api } = await connect(def, 'roland-vk88', 'VK-88');
  assert.deepEqual(errors, []); assert.deepEqual([...g.loadedKeys].sort(), ['registration', 'system']);
  const a = api('registration'), d = await R.slots.fetch(a, 2, 5); d[T.organ] = 3;
  await a.send(R.slots.store(4, 1, g.ctx, d)); assert.deepEqual([...await R.slots.fetch(a, 4, 1)], [...d]);
  assert.deepEqual(R.slots.store(7, 7, ctx, d).map((m) => hex(m)), ['20 3f 00 00', '20 3f 10 00', '20 3f 20 00']); assert.equal(R.slots.slotLabel(2, 5), '36');
  const P = obj('patch'); T.T.target.patch = 1; assert.equal(P.name(await P.fetch(api('patch'))), T.TONES.Lower[g.ctx.data.registration[13]]); T.T.target.patch = 0;
  g.destroy();
});
test('a registration is selected on the control channel of the unit', () => {
  assert.deepEqual(R.slots.recall(1, 2, ctx), [[0xb0, 0, 85], [0xb0, 32, 0], [0xc0, 10]]);
  const system = S.init(); system[35] = 6; assert.equal(R.slots.recall(0, 0, { ...ctx, loaded: new Set(['system']), data: { system } })[2][0], 0xc6);
});
test('every byte has one parameter, in range and in its list, with a text of its own', () => { everyByte(); assert.ok([...R.params, ...S.params].every((p) => !p.hidden)); });
test('nothing goes outside the registration that plays and the system blocks', () => { ownPlaces(); });
test('the drawbars stand in the order of the unit: two manuals and the pedals', () => {
  const rows = R.layout[0].rows; assert.deepEqual(rows.map((r) => r.keys.length), [9, 9, 2]);
  for (const p of rows.flatMap((r) => r.keys).map((k) => R.params.find((x) => x.key === k))) assert.deepEqual([p.control, p.min, p.max], ['drawbar', 0, 8]);
  assert.equal(hex(R.params.find((p) => p.key === 'o_19').send(8, ctx, R.init())), '10 00 10 13');
});
test('dumps ask for every registration once; files go there and back', () => {
  assert.equal(def.fullDump.length, 2 + 64); const d = R.init(); d[T.organ + 4] = 6;
  const items = def.libraryItems(split([...R.toSyx(d, ctx), 0xf0, 0x41, 0x10, 0, 0x65, 0x12, 127, 127, 127, 127, 127, 5, 0xf7])); assert.equal(items.length, 1); assert.deepEqual([...R.fromSyx(items[0].msgs)], [...d]);
  const P = obj('patch'), t = P.init(), file = split(P.toSyx(t, ctx)); assert.equal(hex(file[0]), '11 60 00 00'); assert.equal(def.libraryItems(file)[0].object, 'patch');
  assert.ok(P.params.filter((p) => /^p(Mfx|Chorus|Reverb)$/.test(p.block)).every((p) => p.hidden));
});
test('values outside the ranges of the unit never leave the editor', () => {
  const d = R.init(); d.fill(127); const out = R.fromSyx(split(R.toSyx(d, ctx))); for (const p of R.params) { const q = shown(p, out), v = p.nibbles ? out[p.offset] * 16 + out[p.offset + 1] : out[p.offset]; assert.ok(v >= q.min && v <= q.max, p.label); }
});
test('translators: exact between two units, sensible to and from other instruments', () => {
  const d = R.init(); d[7] = 1; d[8] = 6; d[T.organ + 3] = 5; d[T.fx + 6] = 0; d[T.fx + 4] = 127;
  const c = R.toCommon(d); assert.deepEqual([...R.fromCommon(c, R.init()).data], [...d]); assert.ok(c.osc.some((o) => o.wave === 'rom:Jazz Scat')); assert.equal(c.effects.rotary.rate, 1);
  const there = vr760.objects[0].fromCommon(c, vr760.objects[0].init()); assert.deepEqual([...there.data.slice(vr760._test.organ, vr760._test.organ + 9)], [...d.slice(T.organ, T.organ + 9)]);
  const back = R.fromCommon({ ...vr760.objects[0].toCommon(there.data) }, R.init()).data; assert.deepEqual([...back.slice(T.organ, T.organ + 9)], [...d.slice(T.organ, T.organ + 9)]); assert.equal(back[7], 1); assert.equal(back[8], 6);
  // the tones of the two units: the same blocks, the waves by name
  const P = obj('patch'), w = P.params.find((p) => p.section === 't0' && p.wave === 'number'), t = P.init(); writeParam(t, { ...w, options: undefined, dynamic: undefined }, 133);
  const V = vr760.objects.find((o) => o.key === 'patch'), v = V.fromCommon(P.toCommon(t), V.init()).data, vw = V.params.find((p) => p.key === w.key); assert.equal(shown(vw, v).options.find(([x]) => x === vw.read(v))[1], '058 Real Choir (1)');
});
test('the unit has five wheel types and five D Beam functions, as its OS', () => { assert.equal(par(R, 'Tone wheels', 'Wheel type').options.length, 5); assert.equal(par(R, 'D Beam', 'Function').options.length, 5); });
