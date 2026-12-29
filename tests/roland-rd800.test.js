// Roland RD-800, RD-2000 and RD-2000 EX: one editor (roland-rd800-stage.js) with its simulator. What the units' own OS does with the messages: roland-rd800-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { connect, tools } from './helpers/roland-ckp.js';
import rd800 from '../js/devices/defs/roland-rd800.js';
import rd2000 from '../js/devices/defs/roland-rd2000.js';
import ex from '../js/devices/defs/roland-rd2000ex.js';
import nx from '../js/devices/defs/roland-rd700nx.js';
import vr760 from '../js/devices/defs/roland-vr760.js';

const UNITS = [['roland-rd800', 'RD-800', rd800], ['roland-rd2000', 'RD-2000', rd2000], ['roland-rd2000ex', 'RD-2000 EX', ex]], list = (m) => (!m.length ? [] : Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]);

for (const [uid, model, def] of UNITS) {
  const T = def._test, { ctx, obj, split, parse, hex, par, shown, fits } = tools(def), S = obj('setup'), Y = obj('system'), big = def !== rd800, zones = big ? 8 : 4, count = big ? 300 : 200;

  test(`${model}: connecting loads the sound that plays and the system; stored sounds are read by selecting them`, async () => {
    const { g, errors, api } = await connect(def, uid, model), a = api('setup');
    assert.deepEqual(errors, []); assert.deepEqual([...g.loadedKeys].sort(), ['setup', 'system']); assert.equal(S.name(g.ctx.data.setup), 'Demo Grand');
    assert.deepEqual([...await S.slots.fetch(a, 7, 11)], [...T.demo(151)]); assert.equal(await S.slots.fetchName(a, 9, 19), S.name(T.demo(199)));
    const names = []; await S.slots.scanBank(a, 1, (i, s) => { names[i] = s; }); assert.equal(names.length, 20); assert.equal(names[13], S.name(T.demo(33)));
    assert.equal(S.slots.slotLabel(0, 0), 'A-01'); assert.equal(S.slots.banks.length, count / 20); assert.equal(S.slots.writable(), false);
    assert.deepEqual(T.recall({ deviceId: 16, loaded: new Set(['system']), data: { system: Y.init().fill(0) } }, 6, 9).map((m) => (m[0] === 0xf0 ? hex(m) : m.join())), ['00 00 00 04', '191,0,84', '191,32,65', '207,1']);
    g.destroy();
  });

  test(`${model}: every byte has one parameter, in range and in its list, with a text of its own`, () => {
    for (const o of [S, Y]) {
      const d = o.init(), seen = new Uint8Array(o.size);
      for (const p of o.params) {
        if (p.section !== 'voicing') for (let i = 0; i < (p.nibbles || p.size || 1); i++) seen[p.offset + i]++;
        const q = shown(p, d); assert.ok(p.label && p.group && p.section && !/undefined|null/.test(p.label + q.label), p.key); assert.ok(fits(p, d), `${p.key} ${p.group} ${p.label} ${readParam(d, p)}`);
        if (q.options) assert.ok(q.options.every(([, s]) => s && !/undefined|null/.test(s)), p.key);
        if (q.format && !q.hidden) for (const x of [q.min, readParam(d, p), q.max]) assert.doesNotMatch(String(q.format(x)), /undefined|NaN/, `${p.key} ${x}`);
      }
      // the notes of the 128 keys are on one page for all layers; the last two bytes are what that page shows
      const free = new Set(o === S ? [S.size - 2, S.size - 1, ...T.BUILT.setup.parts.filter((b) => b.row === 'internal').flatMap((b) => T.tables.internal.filter((r) => /^Micro/.test(r[5])).flatMap((r) => Array.from({ length: r[1] }, (_, i) => b.offset + r[0] + i)))] : []);
      assert.deepEqual([...seen].flatMap((n, i) => (n === (free.has(i) ? 0 : 1) ? [] : [i])).slice(0, 8), [], o.key);
    }
  });

  test(`${model}: nothing goes outside the sound that plays and the system blocks`, () => {
    for (const o of [S, Y]) {
      const d = o.init(), places = T.BUILT[o.key].parts;
      for (const p of o.params) if (!p.hidden) for (const m of list(p.send(readParam(d, p), ctx, d))) {
        const a = (m[7] << 21) | (m[8] << 14) | (m[9] << 7) | m[10], n = m[6] === 0x12 ? m.length - 13 : (m[13] << 7) | m[14];
        assert.ok(places.some((x) => a >= x.address && a + n <= x.address + x.size), `${p.key} ${m[6]}`);
      }
      assert.equal(o.sendAll.memory, false);
      for (const m of T.write(o.key, d, 16)) { assert.ok(m.length <= 128 + 13); assert.ok([...m].slice(1, -1).every((v) => v < 128)); }
    }
  });

  test(`${model}: tones have the numbers of the unit; a new tone is followed by a request for what came with it`, () => {
    const d = S.init(), g = par(S, 'Tone', 'Group', 'p1'), t = par(S, 'Tone', 'Tone', 'p1'), names = () => shown(t, d).options.map(([, s]) => s), at = T.blockOf('internal', 1);
    assert.match(names()[0], /^0001 /);
    for (let i = 0; i < T.GROUPS.length; i++) { writeParam(d, g, i); assert.equal(names().length, T.GROUPS[i][1].length); assert.ok(fits(t, d) && fits(g, d)); }
    assert.equal(new Set(T.GROUPS.flatMap(([, l]) => l.map(([v]) => v))).size, T.GROUPS.flatMap(([, l]) => l).length);
    writeParam(d, t, 300); const l = list(t.send(300, ctx, d)); assert.deepEqual([...parse(l[0]).data], [84, 2, 44]); assert.ok(l.length > 3 && l.slice(1).every((m) => m[6] === 0x11));
    d[at.offset + T.nameIn('internal', big ? 'Program Tone Bank Select MSB' : 'Live Set Tone Bank Select MSB')] = 3; assert.ok(fits(g, d) && fits(t, d)); assert.match(names()[0], /Unknown/);
  });

  test(`${model}: every effect type has its own settings and first values, and goes out with them`, () => {
    for (const [type, types] of [[S.params.find((p) => p.fxKind === 'mfx'), T.MFX], [S.params.find((p) => p.fxKind === 'delay'), T.DELAY], [S.params.find((p) => p.fxKind === 'reverb'), T.REVERB]]) {
      const base = T.blockOf(type.fxKind).offset;
      for (const [t] of type.options) {
        const d = S.init(); writeParam(d, type, t); type.after(d, t);
        const open = S.params.filter((p) => p.fxParam !== undefined && p.fx === type.fxKind && p.fxBase === base).map((p) => shown(p, d)).filter((p) => !p.hidden);
        assert.equal(new Set(open.map((p) => p.label)).size, open.length, `${types[t][0]}: ${open.map((p) => p.label)}`);
        for (const p of S.params) if (p.section === type.section) assert.ok(fits(p, d), `${types[t][0]} ${p.label}`);
        assert.deepEqual([...T.safe('setup', d)], [...d], types[t][0]); assert.equal(parse(list(type.send(t, ctx, d))[0]).addr[2], T.blockOf(type.fxKind).address >> 7 & 127);
      }
    }
    // the second effect of a layer has only the tremolo and amplifier types; the resonance has settings of its own
    const [a, b] = S.params.filter((p) => p.fxKind === 'mfx'); assert.ok(!a.options.some(([t]) => t === T.RESONANCE)); assert.deepEqual(b.options.map(([t]) => t), T.AMPS);
  });

  test(`${model}: the tone designer shows what the unit offers for the kind of tone`, () => {
    const d = S.init(), t = par(S, 'Tone', 'Tone', 'p0'), open = () => S.params.filter((p) => p.section === 'p0' && ['Tone designer', 'Tone wheel', 'Percussion'].includes(p.group) && !p.hidden && !shown(p, d).hidden).map((p) => p.label);
    writeParam(d, t, 0); assert.ok(open().includes('Nuance') && !open().includes("16'")); writeParam(d, t, T.WHEELS[0]);
    assert.equal(open().slice(0, 9).join(' ').replace(/^.*?(?=16')/, '').length > 0, true);
    const bars = S.params.filter((p) => p.control === 'drawbar' && p.section === 'p0'); assert.equal(bars.map((p) => p.label).join(' '), "16' 5-1/3' 8' 4' 2-2/3' 2' 1-3/5' 1-1/3' 1'"); for (const p of bars) { assert.deepEqual([p.min, p.max], [0, 8]); assert.ok(!shown(p, d).hidden); }
    writeParam(d, bars[2], 5); assert.deepEqual([...parse(bars[2].send(5, ctx, d)).data], [69]);
    if (big) { writeParam(d, t, 2048); assert.ok(open().includes('Lid') && open().includes('Soundboard resonator') && !open().includes('Nuance')); assert.ok(shown(t, d).options.some(([, s]) => /^S01 /.test(s))); writeParam(d, t, 2064); assert.ok(open().includes('Lid')); assert.match(shown(t, d).options.at(-1)[1], /^S17 /); }
  });

  test(`${model}: programs sent to other instruments are a list with Off`, () => {
    const p = par(S, 'Channel and program', 'Program Change Sent', 'x1'), d = S.init(); assert.equal(p.options.length, 129); assert.equal(readParam(d, p), 128);
    writeParam(d, p, 41); assert.deepEqual([...d.slice(p.offset, p.offset + 2)], [1, 41]); writeParam(d, p, 128); assert.equal(d[p.offset], 0);
  });

  test(`${model}: note voicing works on the keys of the layer and the setting that it shows`, () => {
    const d = S.init(), key = S.params.find((p) => p.key === 'note_60'), use = par(S, 'Keys of', 'Use'), at = T.blockOf('internal', 1); writeParam(d, S.params.find((p) => p.key === 'note_zone'), 1); writeParam(d, key, 600);
    const o = T.nameIn('internal', 'MicroTune') + 240; assert.deepEqual([...d.slice(at.offset + o, at.offset + o + 4)], [0, 2, 5, 8]); assert.equal(readParam(d, use), 2);
    const l = list(key.send(600, ctx, d)); assert.equal(l.length, 2); assert.deepEqual([...parse(l[1]).data], [0, 2, 5, 8]);
    writeParam(d, S.params.find((p) => p.key === 'note_what'), 1); writeParam(d, key, 50); assert.equal(d[at.offset + T.nameIn('internal', 'MicroAmp') + 60], 50); assert.equal(readParam(d, use), 1);
  });

  test(`${model}: dumps ask for every stored sound once; files go there and back`, () => {
    assert.equal(def.fullDump.length, 2 + count); assert.equal(new Set(def.fullDump.map((s) => s.entry).filter(Boolean)).size, count / 20);
    const d = T.demo(6), y = Y.init(); y[7] = 1; S.nameField.set(d, 'Second'); const one = split(S.toSyx(d, ctx)), sys = split(Y.toSyx(y, ctx)); // (the bytes that the unit fills from the tone are not in a file: they stay at their first values)
    assert.deepEqual([...S.fromSyx(one)], [...d]); assert.deepEqual([...Y.fromSyx(sys)], [...y]);
    for (const m of [...one, ...sys]) { assert.ok(def.recognise(m)); assert.match(def.describe(m), new RegExp(model)); }
    assert.equal(nx.recognise(one[0]), false);
    const sim = def.simulate(), dump = [4, 5].flatMap((i) => list(def.fullDump[2 + i].bytes(ctx)).flatMap((m) => sim.handle(Uint8Array.from(m)) ?? [])).map((m) => Uint8Array.from(m));
    assert.equal(dump.length, 2 * T.expect('setup')); assert.equal(def.fullDump[6].expect, T.expect('setup'));
    const items = def.libraryItems([...dump, ...sys]); assert.deepEqual(items.map((x) => x.object), ['setup', 'setup', 'system']); assert.deepEqual([...S.fromSyx(items[1].msgs)], [...T.demo(5)]);
    const two = def.libraryItems([...one, ...split(S.toSyx(T.demo(3), ctx))]); assert.deepEqual(two.map((x) => x.name), ['Second', S.name(T.demo(3))]); assert.deepEqual([...S.fromSyx(two[1].msgs)], [...T.demo(3)]);
    // one Model ID for both units: the wider map decides whose file it is
    for (const [, , other] of UNITS) { assert.equal(def.prefer(other.objects[0].toSyx(other._test.demo(1), ctx).length ? split(other.objects[0].toSyx(other._test.demo(1), ctx)) : []), (other === rd800) !== (def === rd800) ? 1 : def === ex ? 1.5 : 2); assert.equal(other.identity([0xf0, 0x7e, 0x10, 6, 2, 0x41, ...T.ID, 0xf7]), other === def); }
  });

  if (big) test(`${model}: the memo is set in a box of its own`, async () => {
    const { g, api } = await connect(def, uid, model), a = api('setup'); a.form = async () => ({ text: 'Intro soft' }); const memo = S.actions[0]; assert.equal(memo.sends, true); assert.equal(await memo.run(a), true);
    const d = await S.fetch(a), o = T.nameIn('common', 'Memo'); assert.equal(String.fromCharCode(...d.slice(o, o + 12)), 'Intro soft  '); g.destroy();
  });

  test(`${model}: values outside the ranges of the unit never leave the editor`, () => {
    for (const [o, k] of [[S, 'setup'], [Y, 'system']]) for (const v of [0, 1, 127]) { const d = T.safe(k, o.init().map(() => v)); for (const p of o.params) assert.ok(fits(p, d), `${v} ${p.key} ${p.label}`); }
  });

  test(`${model}: translators: exact between two units, sensible to and from other instruments`, () => {
    const d = T.demo(1), c = S.toCommon(d); assert.deepEqual([...S.fromCommon(c, S.init()).data], [...d]);
    for (const y of [vr760.objects[0].toCommon(vr760.objects[0].init()), nx.objects[0].toCommon(nx._test.demo(1)), { kind: 'patch', osc: [] }, ...UNITS.map(([, , o]) => o.objects[0].toCommon(o._test.demo(2)))]) { const z = S.fromCommon(y, S.init()).data; for (const p of S.params) assert.ok(fits(p, z), `${p.key} ${p.label}`); }
    const other = UNITS.find((x) => x[2] !== def)[2], organ = S.fromCommon(other.objects[0].toCommon(other._test.demo(10))); assert.ok(organ.report.mapped.includes('Drawbars')); assert.ok(T.WHEELS.includes(T.toneAt(organ.data, T.blockOf('internal').offset)));
    for (const [type, k] of [['Phaser', 0], ['Tremolo', 0], ['Rotary', 1], ['Ring modulator', 0], ['Auto wah', 0]]) { const z = S.fromCommon({ kind: 'patch', name: 'x', osc: [{ wave: 'saw' }], effects: { modulation: { type, level: 1 } } }).data, b = T.blockOf('mfx', k).offset; assert.equal(z[b], 1, type); assert.match(T.FX_NAMES[z[b + 1] * 16 + z[b + 2]], new RegExp(type, 'i')); }
    assert.equal(S.params.filter((p) => p.label === `${big ? 'Zone' : 'Layer'}` && p.group === 'Layer').length, zones);
  });
}

test('RD-2000 EX: its tones, its own files, and sounds of the RD-2000 as they are', () => {
  const S = ex.objects[0], R = rd2000.objects[0], X = ex._test, Q = rd2000._test, { split, ctx } = tools(ex), text = (T, v) => T.TONE_AT.get(v)?.text;
  assert.equal(text(X, 2304), 'SB01 Recital Upright'); assert.equal(text(X, 2317), 'SB14 Resonant Closet'); assert.equal(text(X, 2192), 'SA17 Low Lifted Cncrt'); assert.equal(text(Q, 2192), 'SA17 Low Lifted Cncrt'); assert.equal(text(X, 2058), 'S11 Aco Grand 5'); assert.match(text(Q, 1112), /^1113 /); assert.equal(text(Q, 1113), '2001 1975 Tine EP.'); assert.match(text(Q, 1137), /^2025 /); assert.equal(text(Q, 2304), undefined);
  for (const o of [S, R, rd800.objects[0]]) { const { options } = o.params.find((p) => p.label === 'Pattern'); assert.equal(options.length, 201); assert.equal(options[1][1], '001 8-Beat Pop1'); assert.equal(options[200][1], '200 Metro (12/8)'); } // the numbers of the Sound List
  assert.equal(X.TONES.length, Q.TONES.length + 14); assert.equal(rd800._test.TONES.some((t) => t.v >= 2048), false);
  const d = X.demo(1); X.tonePut(d, X.blockOf('internal', 5).offset, 2310); const file = split(S.toSyx(d, ctx)); assert.equal(ex.prefer(file), 2); assert.equal(rd2000.prefer(file), 1.5); assert.equal(rd800.prefer(file), 1);
  // the same map: a sound goes over whole when the other unit has its tones, else tone by tone
  assert.deepEqual([...S.fromCommon(R.toCommon(Q.demo(9)), S.init()).data], [...Q.demo(9), ...Array(8).fill(0)]); assert.deepEqual([...R.fromCommon(S.toCommon(X.demo(9)), R.init()).data], [...X.demo(9)].slice(0, R.size));
  // the tone wheels of a zone (06 78, from its MIDI document) are asked for, sent and shown for tone wheel organs only; the RD-2000 has no such value
  const w = S.params.find((p) => p.key === 'w1_0'), o = X.demo(1); assert.deepEqual([...w.send(2, ctx, Object.assign(Uint8Array.from(o), { [w.offset]: 2 })).slice(7, 12)], [0x10, 0, 0x2e, 0x78, 2]); assert.ok(w.dynamic(o).hidden); X.tonePut(o, X.blockOf('internal', 1).offset, X.WHEELS[0]); assert.ok(!w.dynamic(o).hidden); assert.ok(!R.params.some((p) => p.label === 'Wheels'));
  X.tonePut(d, X.blockOf('internal', 0).offset, 2310); const over = R.fromCommon(S.toCommon(d), R.init()).data; assert.ok(Q.TONE_AT.has(Q.toneAt(over, Q.blockOf('internal', 0).offset)));
});
