// Roland RD-700GX, RD-700NX and RD-300NX: one editor (roland-rdgx.js) with its simulator. What the units' own OS does with the messages: roland-rdgx-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { connect, tools } from './helpers/roland-ckp.js';
import gxDef from '../js/devices/defs/roland-rd700gx.js';
import nxDef from '../js/devices/defs/roland-rd700nx.js';
import smallDef from '../js/devices/defs/roland-rd300nx.js';
import rd700 from '../js/devices/defs/roland-rd700.js';
import vr760 from '../js/devices/defs/roland-vr760.js';

const UNITS = [['roland-rd700gx', 'RD-700GX', gxDef], ['roland-rd700nx', 'RD-700NX', nxDef], ['roland-rd300nx', 'RD-300NX', smallDef]];
const list = (m) => (Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]);

for (const [uid, model, def] of UNITS) {
  const T = def._test, { ctx, obj, split, parse, hex, par, shown, fits, everyByte } = tools(def), S = obj('setup'), Y = obj('system'), gx = def === gxDef, small = def === smallDef;
  const off = (row, n, name) => T.blockOf(row, n).offset + T.nameIn(row, name);

  test(`${model}: connecting loads the sound that plays and the system; stored sounds are read by selecting them`, async () => {
    const { g, errors, api } = await connect(def, uid, model), a = api('setup'), bank = gx ? 0 : 3;
    assert.deepEqual(errors, []); assert.deepEqual([...g.loadedKeys].sort(), ['setup', 'system']); assert.equal(S.name(g.ctx.data.setup), 'Demo Grand');
    assert.deepEqual([...await S.slots.fetch(a, bank, 41)], [...T.demo(41)]);
    assert.equal(await S.slots.fetchName(a, bank, 77), S.name(T.demo(77)));
    if (!gx) {
      const names = []; await S.slots.scanBank(a, 3, (i, s) => { names[i] = s; }); assert.equal(names.length, T.count(3)); assert.equal(names[33], S.name(T.demo(33)));
      assert.equal(S.name(await S.slots.fetch(a, 2, 12)), S.slots.names(2)[12]);
    }
    assert.equal(S.slots.slotLabel(bank, 0), '001'); assert.equal(S.slots.writable(), false);
    g.destroy();
  });

  test(`${model}: every byte has one parameter, in range and in its list, with a text of its own`, () => {
    for (const o of [S, Y]) {
      const d = o.init(), seen = new Uint8Array(o.size);
      for (const p of o.params) {
        if (p.section !== 'tuning') for (let i = 0; i < (p.nibbles || p.size || 1); i++) seen[p.offset + i]++;
        const q = shown(p, d); assert.ok(p.label && p.group && p.section && !/undefined|null/.test(p.label + q.label), p.key); assert.ok(fits(p, d), `${p.key} ${p.label} ${readParam(d, p)}`);
        if (q.options) assert.ok(q.options.every(([, s]) => s && !/undefined|null/.test(s)), p.key);
        if (q.format && !q.hidden) for (const x of [q.min, readParam(d, p), q.max]) assert.doesNotMatch(String(q.format(x)), /undefined|NaN/, `${p.key} ${x}`);
      }
      // the 128 keys of a part's own tuning are on one page for all parts; the last byte is the part that the page shows
      const free = new Set(o === S ? [S.size - 1, ...T.BUILT.setup.parts.filter((b) => b.row === 'piano').flatMap((b) => T.tables.piano.filter((r) => r[5] === 'MicroTune').flatMap((r) => [0, 1, 2, 3].map((i) => b.offset + r[0] + i)))] : []);
      assert.deepEqual([...seen].flatMap((n, i) => (n === (free.has(i) ? 0 : 1) ? [] : [i])).slice(0, 8), [], o.key);
    }
    assert.ok(everyByte);
  });

  test(`${model}: nothing goes outside the sound that plays and the system blocks`, () => {
    for (const o of [S, Y]) {
      const d = o.init(), places = T.BUILT[o.key].parts;
      for (const p of o.params) if (!p.hidden) for (const m of list(p.send(readParam(d, p), ctx, d))) {
        if (!m.length) continue;
        const a = (m[7] << 21) | (m[8] << 14) | (m[9] << 7) | m[10], n = m[6] === 0x12 ? m.length - 13 : (m[13] << 7) | m[14];
        assert.ok(places.some((x) => a >= x.address && a + n <= x.address + x.size), `${p.key} ${m[6]}`);
      }
      assert.equal(o.sendAll.memory, false);
      for (const m of T.write(o.key, d, 16)) assert.ok(m.length <= 128 + 13);
    }
    if (!gx) assert.equal(Y.actions[0].sends, true);
  });

  test(`${model}: tones have the numbers of the unit; the number of a piano goes with its tone`, () => {
    const d = S.init(), g = par(S, 'Tone', 'Group', 'p0'), t = par(S, 'Tone', 'Tone', 'p0'), names = () => shown(t, d).options.map(([, s]) => s);
    assert.match(names()[0], /^001 /); const n = T.GROUPS.length;
    for (let i = 0; i < n; i++) { writeParam(d, g, i); assert.equal(names().length, T.GROUPS[i][1].length); assert.ok(fits(t, d) && fits(g, d)); }
    assert.equal(new Set(T.GROUPS.flatMap(([, l]) => l.map(([v]) => v))).size, T.GROUPS.flatMap(([, l]) => l).length);
    const piano = T.GROUPS[0][1][2][0]; writeParam(d, t, piano);
    assert.equal(d[T.blockOf('piano', 0).offset], 2); const m = list(t.send(0, ctx, d)); assert.equal(m.length, 2); assert.equal(hex(m[1]), '10 02 00 00'); assert.deepEqual([...parse(m[1]).data], [2]);
    d.set([5, 6, 7], T.toneOffset(0)); assert.equal(names()[0], 'Bank 5/6, program 8'); assert.ok(fits(g, d));
  });

  test(`${model}: every effect type has its own settings and first values, and goes out with them`, () => {
    const mfx = S.params.find((p) => p.fxKind === 'mfx' && !p.hidden);
    for (const [type, types] of [[mfx, T.MFX], [S.params.find((p) => p.fxKind === 'chorus'), T.CHORUS], [S.params.find((p) => p.fxKind === 'reverb'), T.REVERB]]) {
      assert.equal(type.options.length, types.length);
      for (let t = 0; t < types.length; t++) {
        const d = S.init(); writeParam(d, type, t); type.after(d, t);
        const open = S.params.filter((p) => p.fxParam !== undefined && p.offset > type.offset && p.fx === type.fxKind && p.fxBase === (type.fxKind === 'mfx' ? T.blockOf('mfx').offset : type.offset)).map((p) => shown(p, d)).filter((p) => !p.hidden);
        assert.equal(new Set(open.map((p) => p.label)).size, open.length, `${types[t][0]}: ${open.map((p) => p.label)}`);
        for (const p of S.params) if (p.section === type.section || p.section === 'f0') assert.ok(fits(p, d), `${types[t][0]} ${p.label}`);
        assert.deepEqual([...T.safe('setup', d)], [...d], types[t][0]);
      }
    }
  });

  test(`${model}: what the unit does not take over MIDI is not offered or goes in the order that works`, () => {
    const tempo = par(S, 'Rhythm', 'Tempo'), d = S.init(); assert.equal(tempo.max, 255);
    d.set([1, 2, 12], tempo.offset); assert.ok([...T.safe('setup', d)].slice(tempo.offset, tempo.offset + 3).join() === '1,2,12');
    const at = T.nameIn('common', gx ? 'SETUP Tempo' : 'Live Set Tempo'), sent = T.write('setup', d, 16), common = sent.map(parse).filter((m) => m.addr.slice(0, 3).join() === '16,0,0' && m.data.length > 20 && m.addr[3] === 0)[0];
    assert.deepEqual([...common.data.slice(at, at + 3)], [0, 15, 15]);
    assert.ok(!S.params.some((p) => /^(Source|Depth|Changes) 4$/.test(p.label)));
    // the switches that let level and pan in come before them
    const row = gx ? ['part', 'Part Level (CC# 7)'] : ['internal', 'Layer Level (CC# 7)'], b = T.blockOf(row[0], 1), l = sent.map(parse).filter((m) => m.addr[1] === (gx ? 1 : 0) && m.addr[2] === (gx ? 1 : 0x31));
    assert.deepEqual([...l[0].data], [1, 1]); assert.equal(l[0].addr[3], T.nameIn(row[0], 'Receive Volume Switch')); assert.deepEqual([...l[1].data], [...S.init().slice(b.offset + T.nameIn(...row), b.offset + T.nameIn(...row) + 2)]);
    if (gx) {
      const v = [1, 2].map((i) => par(S, 'Voice reserve', `Part ${i}`)); writeParam(d, v[0], 60); assert.equal(shown(v[1], d).max, 4);
      d[v[1].offset] = 20; assert.equal(T.safe('setup', d)[v[1].offset], 4);
    } else {
      const pattern = par(S, 'Rhythm', 'Pattern'), set = par(S, 'Rhythm', 'Rhythm set'); assert.deepEqual(list(pattern.send(3, ctx, d)).map((m) => m[6]), [0x12, 0x11]); assert.equal(shown(set, d).options.length, 1); assert.deepEqual(set.send(1, ctx, d), []);
    }
  });

  test(`${model}: programs sent to other instruments are a list with Off`, () => {
    const p = par(S, 'Channel and program', 'Program Change Sent', 'x1'), d = S.init(); assert.equal(p.options.length, 129); assert.equal(readParam(d, p), 128);
    writeParam(d, p, 41); assert.deepEqual([...d.slice(p.offset, p.offset + 2)], [1, 41]); writeParam(d, p, 128); assert.equal(d[p.offset], 0);
  });

  test(`${model}: the page of the tuning works on the part that it shows`, () => {
    const d = S.init(), key = S.params.find((p) => p.key === 'tune_60'), part = S.params.find((p) => p.key === 'tune_part'); writeParam(d, part, 1); writeParam(d, key, 600);
    const at = T.blockOf('piano', 1), o = T.tables.piano.find((r) => r[5] === 'MicroTune')[0] + 240; assert.deepEqual([...d.slice(at.offset + o, at.offset + o + 4)], [0, 2, 5, 8]); assert.equal(hex(key.send(600, ctx, d)).slice(0, 5), '10 02');
  });

  test(`${model}: dumps ask for every stored sound once; files go there and back`, () => {
    const many = gx ? 100 : T.count(3); assert.equal(def.fullDump.length, 2 + many); assert.equal(new Set(def.fullDump.map((s) => s.entry).filter(Boolean)).size, 1);
    const d = T.demo(6), y = Y.init(); y[10] = 1; S.nameField.set(d, 'Second'); const one = split(S.toSyx(d, ctx)), sys = split(Y.toSyx(y, ctx));
    assert.deepEqual([...S.fromSyx(one)], [...d]); assert.deepEqual([...Y.fromSyx(sys)], [...y]);
    for (const m of [...one, ...sys]) { assert.ok(def.recognise(m)); assert.match(def.describe(m), new RegExp(model)); }
    for (const [, , other] of UNITS) assert.equal(other.recognise(one[0]), other === def);
    const sim = def.simulate(), dump = [4, 5].flatMap((i) => list(def.fullDump[2 + i].bytes(ctx)).flatMap((m) => sim.handle(Uint8Array.from(m)) ?? [])).map((m) => Uint8Array.from(m));
    assert.equal(dump.length, 2 * T.expect('setup')); const e = def.fullDump[6].expect; if (gx) { const one_ = dump.slice(0, T.expect('setup')); assert.ok(e(one_) && e(one_.slice(1)) && !e(one_.slice(2)) && !e(one_.slice(0, -1))); } else assert.equal(e, T.expect('setup'));
    const items = def.libraryItems([...dump, ...sys]); assert.deepEqual(items.map((x) => x.object), ['setup', 'setup', 'system']); assert.deepEqual([...S.fromSyx(items[1].msgs)], [...T.demo(5)]);
    const two = def.libraryItems([...one, ...split(S.toSyx(T.demo(3), ctx))]); assert.deepEqual(two.map((x) => x.name), ['Second', S.name(T.demo(3))]); assert.deepEqual([...S.fromSyx(two[1].msgs)], [...T.demo(3)]); assert.deepEqual([...S.fromSyx(two[0].msgs)], [...d]);
  });

  test(`${model}: values outside the ranges of the unit never leave the editor`, () => {
    const d = T.safe('setup', S.init().map(() => 127)); for (const p of S.params) assert.ok(fits(p, d), `${p.key} ${p.label}`);
    const y = T.safe('system', Y.init().map(() => 127)); for (const p of Y.params) assert.ok(fits(p, y), `${p.key} ${p.label}`);
  });

  test(`${model}: translators: exact between two units, sensible to and from other instruments`, () => {
    const d = T.demo(1), c = S.toCommon(d); assert.deepEqual([...S.fromCommon(c, S.init()).data], [...d]);
    const F = vr760.objects[0], R = rd700.objects[0];
    for (const y of [F.toCommon(F.init()), R.toCommon(R.init()), { kind: 'patch', osc: [] }, ...UNITS.map(([, , o]) => o.objects[0].toCommon(o._test.demo(1)))]) { const z = S.fromCommon(y, S.init()).data; for (const p of S.params) assert.ok(fits(p, z), `${p.key} ${p.label}`); }
    const x = S.fromCommon({ kind: 'patch', name: 'Stage', osc: [{ wave: 'rom:Rhodes 1' }, { wave: 'rom:Film Strings', level: 0.5 }] }, S.init()); assert.equal(S.name(x.data), 'Stage');
  });

  if (!small) test(`${model}: drawbars: nine bars for each part in the order of the unit`, () => {
    const bars = S.params.filter((p) => p.control === 'drawbar' && p.section === 'p0'); assert.equal(bars.map((p) => p.label).join(' '), "16' 5-1/3' 8' 4' 2-2/3' 2' 1-3/5' 1-1/3' 1'");
    for (const p of bars) assert.deepEqual([p.min, p.max], [0, 8]);
    const d = S.init(); assert.ok(shown(bars[0], d).hidden); writeParam(d, par(S, 'Tone', 'Tone', 'p0'), T.WHEELS[0]); assert.ok(!shown(bars[0], d).hidden);
  });
  if (gx) test(`${model}: an arpeggio style above 128 is no valid MIDI: it is shown, but never sent, and no message has a byte above 7F`, () => {
    const p = par(S, 'Arpeggio', 'Style'), d = S.init(); d[p.offset] = 145; const s = T.safe('setup', d); assert.equal(s[p.offset], 128); assert.match(shown(p, s).options.at(-1)[1], /^129-150/);
    const m = T.write('setup', s, 16); assert.equal(m.length, T.write('setup', S.init(), 16).length - 1); assert.ok(m.every((x) => [...x].slice(1, -1).every((v) => v < 128)));
    assert.equal(S.fromSyx(m)[p.offset], 128); assert.equal(p.max, 127); assert.equal(p.options.length, 128);
  });
  if (gx) test(`${model}: a setup is selected on the control channel; a multi-effect type is noted at the part that the zone plays`, () => {
    assert.deepEqual(S.slots.recall(0, 11, { ...ctx, loaded: new Set(['system']), data: { system: Object.assign(Y.init(), { 5: 2 }) } }), [[0xb2, 0, 85], [0xb2, 32, 0], [0xc2, 11]]);
    assert.equal(S.slots.recall(0, 11, ctx).length, 4);
    const d = S.init(), z = off('internal', 1, 'Part Assign'); d[z] = 5; T.setFx(d, 'mfx', T.blockOf('mfx', 2).offset, 23); T.mirror(d, 2); assert.equal(d[off('part', 5, 'MFX1 Type') + 1], 7);
  });
}
