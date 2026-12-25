// Roland VR-760: the editor with its simulator. What the unit's own OS does with the messages: roland-vr760-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1, addrToInt } from '../js/core/midi/roland.js';
import def from '../js/devices/defs/roland-vr760.js';
import { MFX, ROWS } from '../js/devices/defs/roland-ckp-fw.js';
import { connect, tools } from './helpers/roland-ckp.js';
import vr700 from '../js/devices/defs/roland-vr700.js';
import junod from '../js/devices/defs/roland-junod.js';

const T = def._test, { ctx, obj, split, parse, hex, par, shown, fits, everyByte, ownPlaces } = tools(def), R = obj('registration'), S = obj('system');

test('connecting loads the registration that plays and the system; registrations are read, stored and named by address', async () => {
  const { g, errors, api } = await connect(def, 'roland-vr760', 'VR-760');
  assert.deepEqual(errors, []);
  assert.deepEqual([...g.loadedKeys].sort(), ['registration', 'system']);
  assert.equal(R.name(g.ctx.data.registration), 'Demo 11');
  const a = api('registration'), d = await R.slots.fetch(a, 2, 5);
  assert.equal(R.name(d), 'Demo 36'); assert.equal(await R.slots.fetchName(a, 7, 7), 'Demo 88'); assert.equal(R.slots.slotLabel(2, 5), '36');
  R.nameField.set(d, 'My organ'); await a.send(R.slots.store(4, 1, g.ctx, d));
  assert.deepEqual([...await R.slots.fetch(a, 4, 1)], [...d]);
  assert.equal(hex(R.slots.store(4, 1, ctx, d)[1]), '20 21 02 00'); assert.equal(hex(R.slots.store(7, 7, ctx, d)[3]), '20 3f 06 00');
  g.destroy();
});

test('a registration is selected on the control channel of the unit', () => {
  assert.deepEqual(R.slots.recall(1, 2, ctx), [[0xb0, 0, 85], [0xb0, 32, 0], [0xc0, 10]]);
  const system = S.init(); system[19] = 6;
  assert.deepEqual(R.slots.recall(0, 0, { ...ctx, loaded: new Set(['system']), data: { system } }), [[0xb6, 0, 85], [0xb6, 32, 0], [0xc6, 0]]);
});

test('every byte has one parameter, in range and in its list, with a text of its own', () => { everyByte(); });
test('nothing goes outside the registration that plays and the system blocks', () => { ownPlaces(); });

test('the drawbars stand in the order of the unit, as drawbars of 0 to 8', () => {
  const [row] = R.layout[0].rows, bars = row.keys.map((k) => R.params.find((p) => p.key === k));
  assert.equal(bars.map((p) => p.label).join(' '), "16' 5-1/3' 8' 4' 2-2/3' 2' 1-3/5' 1-1/3' 1'");
  for (const p of bars) assert.deepEqual([p.control, p.min, p.max], ['drawbar', 0, 8]);
  assert.equal(hex(bars[8].send(8, ctx, R.init())), '10 00 02 08');
});

test('every effect type has its own settings and first values, and goes out with them; no other number does', () => {
  const type = par(R, 'Effect', 'Type', 'effect');
  assert.equal(type.options.length, 41); assert.equal(new Set(T.FX_NAMES).size, 41);
  let count = 0;
  for (let t = 0; t < 41; t++) {
    const d = R.init();
    writeParam(d, type, t); type.after(d, t);
    const open = R.params.filter((p) => p.fxParam !== undefined).map((p) => shown(p, d)).filter((p) => !p.hidden);
    assert.equal(open.length, MFX[t][2].length); count += open.length;
    assert.equal(new Set(open.map((p) => p.label)).size, open.length, `${t}: ${open.map((p) => p.label)}`);
    for (const p of R.params) if (p.section === 'effect') assert.ok(fits(p, d), `${t} ${p.label}`);
    const m = parse(type.send(t, ctx, d));
    assert.equal(hex(type.send(t, ctx, d)), '10 00 06 14'); assert.equal(m.data.length, 135); assert.equal(m.data[0], t); assert.deepEqual([...m.data.slice(3)], T.fxFirst(t));
  }
  assert.ok(count > 300, count);
  const d = R.init(); d[T.synth + 0x14] = 77;
  assert.equal(parse(T.write('registration', d, 0x10)[3]).data[0x14], 0);
  assert.equal(parse(type.send(77, ctx, d)).data[0], 40);
});

test('sound buttons and tones are lists of the numbers and names of the unit', () => {
  const d = R.init(), of = (s) => ['Sound button', 'Tone'].map((l) => par(R, 'Tone', l, s)), names = (p) => shown(p, d).options.map(([, s]) => s);
  const [pb, pt] = of('piano'), [sb, st] = of('synth'), at = T.synth + 1;
  assert.deepEqual(names(pt), ['1 ConcertGrand', '2 Classical Pf', '3 European Pf']);
  writeParam(d, pb, 2); assert.deepEqual(names(pt), ['1 Wurly Piano', '2 Clav', '3 Harpsichord']); assert.equal(d[T.piano + 3], 6);
  writeParam(d, sb, 5); assert.deepEqual([...d.slice(at, at + 3)], [87, 65, 15]); assert.equal(names(st)[2], '3 Hefty Bass');
  writeParam(d, sb, 8); assert.deepEqual([...d.slice(at, at + 3)], [86, 0, 0]);
  writeParam(d, sb, 13); assert.deepEqual([...d.slice(at, at + 3)], [93, 4, 0]); assert.equal(names(st).length, 384); assert.match(shown(sb, d).options[13][1], /^SRX-05 /);
  writeParam(d, st, 93 * 16384 + 6 * 128 + 3); assert.equal(names(st)[259], 'Patch 260'); assert.equal(hex(st.send(0, ctx, d)), '10 00 06 01');
  d.set([5, 6, 7], at); assert.equal(names(st)[0], 'Bank 5/6, program 8'); assert.ok(fits(sb, d));
});

test('dumps ask for every registration once; files go there and back, the message that ends a dump of the unit is left out', () => {
  assert.equal(def.fullDump.length, 2 + 64); assert.equal(new Set(def.fullDump.map((s) => s.entry).filter(Boolean)).size, 8);
  const d = R.init(); R.params.filter((p) => !p.get && !p.hidden && p.fxParam === undefined && p.label !== 'Type').forEach((p, i) => { if (i % 3 === 0) writeParam(d, p, p.max); });
  const s = S.init(); s[5] = 1;
  const files = { registration: split(R.toSyx(d, ctx)), system: split(S.toSyx(s, ctx)) }, other = R.init(); R.nameField.set(other, 'Second');
  assert.deepEqual([...R.fromSyx(files.registration)], [...T.safe('registration', d)]); assert.deepEqual([...S.fromSyx(files.system)], [...s]);
  for (const m of [...files.registration, ...files.system]) { assert.ok(def.recognise(m)); assert.match(def.describe(m), /VR-760 DT1/); }
  const end = Uint8Array.from([0xf0, 0x41, 0x10, 0, 0x5f, 0x12, 0x7f, 0x7f, 0x7f, 0x7f, 0x7f, 0x05, 0xf7]);
  const items = def.libraryItems([...files.registration, ...T.write('registration', other, 0x10, 12), ...files.system, end]);
  assert.deepEqual(items.map((x) => [x.label, x.object, x.name, x.msgs.length]), [['Registration that plays', 'registration', 'New', 4], ['Registration 25', 'registration', 'Second', 4], ['System', 'system', '', 2]]);
  assert.deepEqual([...R.fromSyx(items[1].msgs)], [...other]);
});

test('values outside the ranges of the unit never leave the editor', () => {
  const d = R.init().map(() => 127), back = Uint8Array.from(T.BUILT.registration.parts.flatMap((_, i) => [...parse(T.write('registration', d, 0x10)[i]).data]));
  for (const [row, part] of Object.entries(T.part)) if (part.offset + part.size <= back.length && !['basic', 'midi'].includes(row)) for (const [at, n, min, max] of ROWS['VR-760'][row]) { let v = 0; for (let i = 0; i < n; i++) v = n > 1 ? v * 16 + back[part.offset + at + i] : back[part.offset + at]; assert.ok(v >= min && v <= max, `${row} ${at} ${v}`); }
});

test('translators: exact between two units, sensible to and from other instruments', () => {
  const d = R.init(); d[T.piano] = 1; d[T.piano + 3] = 4;
  R.params.filter((p) => !p.get && !p.hidden && p.fxParam === undefined && !['Type', 'Control knob changes'].includes(p.label)).forEach((p, i) => { if (i % 5 === 0) writeParam(d, p, p.max); });
  const c = R.toCommon(d);
  assert.deepEqual([...R.fromCommon(c, R.init()).data], [...d]);
  delete c.extra;
  const back = R.fromCommon(c, R.init()).data;
  assert.deepEqual([...back.slice(T.organ, T.organ + 9)], [...d.slice(T.organ, T.organ + 9)]); assert.equal(back[T.piano + 3], 4);
  const F = vr700.objects[0], there = F.fromCommon(R.toCommon(R.init()), F.init());
  assert.ok(there.report.mapped.includes('Drawbars') && there.report.mapped.includes('Rotary'));
  assert.deepEqual([...R.fromCommon(F.toCommon(there.data), R.init()).data.slice(T.organ, T.organ + 9)], [8, 8, 8, 0, 0, 0, 0, 0, 0]);
  const x = R.fromCommon({ kind: 'patch', name: 'Stage', osc: [{ wave: 'rom:Orch Strings', coarse: 12 }, { wave: 'rom:Rhodes Mark2' }], effects: { reverb: { type: 'Room 1', level: 0.5 }, modulation: { type: 'Phaser', level: 1 } } }, R.init()).data;
  assert.deepEqual([R.name(x), x[T.piano], x[T.piano + 3], x[T.synth], x[T.synth + 3], x[T.synth + 8], x[33], x[T.synth + 0x14], x[T.organ]], ['Stage', 1, 4, 1, 0, 65, 0, 4, 0]);
  const J = junod.objects.find((o) => o.key === 'patch');
  for (const y of [c, F.toCommon(F.init()), J.toCommon(J.init()), { kind: 'patch', osc: [] }]) { const z = R.fromCommon(y, R.init()).data; for (const p of R.params) assert.ok(fits(p, z), `${p.key} ${p.label} ${readParam(z, p)}`); }
  assert.ok(addrToInt([0x10, 0, 0, 0]) && parseDt1);
});

test('the sounds behind the tones: a part answers for the kind of sound that it has', async () => {
  const { api, g } = await connect(def, 'roland-vr760', 'VR-760'), { T: X } = T, P = obj('patch'), K = obj('rhythm');
  const read = (o) => o.fetch(api(o.key));
  X.target.patch = 0; X.target.rhythm = 1;
  assert.equal(P.name(await read(P)), 'Orch Strings'); await assert.rejects(read(K), /no rhythm set now/);
  g.client.send(Uint8Array.from([0xf0, 0x41, 0x10, 0, 0x5f, 0x12, 16, 0, 6, 1, 86, 64, 1, 128 - ((16 + 6 + 1 + 86 + 64 + 1) & 127), 0xf7])); await new Promise((r) => setTimeout(r, 50));
  assert.equal(K.name(await read(K)), 'VR Rock Kit'); await assert.rejects(read(P), /has a rhythm set now/);
  X.target.patch = 1; assert.equal(P.name(await read(P)), 'ConcertGrand'); X.target.patch = 0; X.target.rhythm = 0;
});
test('the sounds behind the tones: messages, files, waves, effects and the shared model', () => {
  const { T: X } = T;
  for (const [k, addr0, n] of [['patch', '12 00 00 00', 14], ['rhythm', '13 30 00 00', 4 + 88 * 2 + 1]]) {
    const o = obj(k), d = o.init(); o.setName(d, 'Tested'); const msgs = o.sendAll.build(d, ctx);
    assert.equal(hex(msgs[0]), addr0); assert.ok(msgs.every((m) => m.length <= 140)); assert.equal(msgs.length, n, k);
    const back = o.fromSyx(def.libraryItems(split(o.toSyx(d, ctx)))[0].msgs); assert.deepEqual([...back], [...d]); assert.equal(o.name(back), 'Tested');
    assert.equal(def.libraryItems(split(o.toSyx(d, ctx)))[0].object, k); assert.match(def.describe(Uint8Array.from(msgs[0])), k === 'patch' ? /Patch: Synth part/ : /Rhythm set: Rhythm part/);
    const c = o.toCommon(d); assert.deepEqual([...o.fromCommon(c, o.init()).data], [...d], `${k} there and back`);
  }
  const P = obj('patch'), d = P.init(), w = P.params.find((p) => p.section === 't0' && p.wave === 'number'), names = w.dynamic(d, ctx, w).options;
  assert.equal(names.length, 198); assert.equal(new Set(names.map(([, s]) => s)).size, 198); assert.equal(names[16][1], '016 Rhodes Mark2 (1)');
  assert.equal(X.BUILT.patch.size, 948); assert.equal(X.BUILT.rhythm.parts.length, 92);
});
