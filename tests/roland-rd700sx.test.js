// Roland RD-700SX: the editor with its simulator. What the unit's own OS does with the messages: roland-rd700sx-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1, addrToInt } from '../js/core/midi/roland.js';
import def from '../js/devices/defs/roland-rd700sx.js';
import { connect, tools } from './helpers/roland-ckp.js';
import vr760 from '../js/devices/defs/roland-vr760.js';
import gx from '../js/devices/defs/roland-rd700gx.js';
import { step } from './helpers/random.js';

const T = def._test, { ctx, obj, par, shown, fits, everyByte } = tools(def), S = obj('setup'), Y = obj('system'), IN = T.IN;
const parse = (m) => parseDt1(Uint8Array.from(m), T.MODEL), hex = (m) => Array.from(m.slice(7, 11), (b) => b.toString(16).padStart(2, '0')).join(' '), at = (row, n, name) => T.blockOf(row, n).offset + T.nameIn(row, name);
const list = (m) => (Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]), split = (b) => { const out = []; let s = 0; b.forEach((v, i) => { if (v === 0xf7) { out.push(Uint8Array.from(b.slice(s, i + 1))); s = i + 1; } }); return out; };

test('connecting loads the setup that plays with one request, and the system; setups are read, stored and named', async () => {
  const { g, errors, api } = await connect(def, 'roland-rd700sx', 'RD-700SX');
  assert.deepEqual(errors, []); assert.deepEqual([...g.loadedKeys].sort(), ['setup', 'system']);
  assert.equal(S.name(g.ctx.data.setup), 'Demo Grand');
  const a = api('setup'), d = await S.slots.fetch(a, 0, 41);
  assert.deepEqual([...d], [...T.demo(41)]); assert.equal(await S.slots.fetchName(a, 0, 99), S.name(T.demo(99))); assert.equal(S.slots.slotLabel(0, 41), '042');
  S.nameField.set(d, 'My stage'); await a.send(S.slots.store(0, 49, g.ctx, d));
  assert.deepEqual([...await S.slots.fetch(a, 0, 49)], [...d]); assert.deepEqual([...await S.slots.fetch(a, 0, 50)], [...T.demo(50)]);
  await a.send(S.slots.recall(0, 49, g.ctx)); assert.deepEqual([...await S.fetch(a)], [...d]);
  g.destroy();
});

test('storing: thirteen parts of the packed setup, then the message that writes one setup', () => {
  const m = S.slots.store(0, 49, ctx, S.init());
  assert.equal(m.length, 14); assert.deepEqual([hex(m[0]), hex(m[1]), hex(m[12])], ['10 32 00 00', '10 32 01 00', '10 32 0c 00']); assert.deepEqual([...m[13]].slice(7, 12), [0x7f, 0x7f, 0x7e, 50, 1]);
  assert.equal(m.slice(0, 13).reduce((n, x) => n + parse(x).data.length, 0), 1632);
  assert.equal(def.gapAfter(m[13]), 3100); assert.equal(def.gapAfter(m[0]), 0);
  assert.equal(def.sendQuestion(m), 'This overwrites setup 050 in the memory of the RD-700SX.'); assert.equal(def.sendQuestion(T.write('setup', S.init(), 16)), null);
});

test('a setup is selected on the control channel of the unit; when it is off, it is set first', () => {
  assert.deepEqual(S.slots.recall(0, 11, ctx).slice(1), [[0xbf, 0, 85], [0xbf, 32, 0], [0xcf, 11]]); assert.equal(hex(S.slots.recall(0, 11, ctx)[0]), '00 00 00 04');
  const system = Y.init(); system[4] = 2;
  assert.deepEqual(S.slots.recall(0, 0, { ...ctx, loaded: new Set(['system']), data: { system } }), [[0xb2, 0, 85], [0xb2, 32, 0], [0xc2, 0]]);
});

test('every byte has one parameter, in range and in its list, with a text of its own', () => { everyByte(); });

test('nothing goes outside the setup that plays and the system blocks', () => {
  for (const o of [S, Y]) {
    const d = o.init(), own = T.BUILT[o.key].parts;
    for (const p of o.params) if (!p.hidden) for (const m of list(p.send(readParam(d, p), ctx, d))) {
      const a = addrToInt(m.slice(7, 11)), n = m[6] === 0x12 ? m.length - 13 : addrToInt(m.slice(11, 15));
      assert.ok(own.some((x) => a >= x.address && a + n <= x.address + x.size), `${p.key} ${m[6]}`); assert.ok(n <= 137); if (m[6] === 0x12) assert.ok(n <= 128);
    }
    for (const m of T.write(o.key, d, 16)) assert.ok(parse(m).ok && parse(m).data.length <= 128);
  }
  // a request beyond the last block stops the MIDI of the unit
  assert.deepEqual(def.requests[0].bytes(ctx).slice(7, 15), [0x10, 0, 0, 0, 0, 0, 0x3a, 0]); assert.equal(S.sendAll.memory, false);
});

test('stored form: random valid setups go there and back in 1161 fields', () => {
  let seed = 5; const rnd = (n) => { seed = step(seed); return (seed >> 8) % n; };
  assert.equal(T.LAY.length, 1161);
  for (let k = 0; k < 20; k++) {
    const d = S.init();
    for (const p of T.BUILT.setup.parts) for (const [o, n, min, max] of T.tables[p.row]) { const v = min + rnd(max - min + 1); if (n > 1) for (let i = 0; i < n; i++) d[p.offset + o + i] = (v >> (4 * (n - 1 - i))) & 15; else d[p.offset + o] = v; }
    assert.deepEqual([...T.unpackSetup(T.packSetup(d))], [...d]);
  }
});

test('drawbars: ten tone wheel tones, nine bars each in the order of the unit', () => {
  const rows = S.layout.filter((l) => l.rows).map((l) => l.rows[0].keys.map((k) => S.params.find((p) => p.key === k)));
  assert.equal(rows.length, 10);
  for (const bars of rows) { assert.equal(bars.map((p) => p.label).join(' '), "16' 5-1/3' 8' 4' 2-2/3' 2' 1-3/5' 1-1/3' 1'"); for (const p of bars) assert.deepEqual([p.control, p.min, p.max], ['drawbar', 0, 8]); }
  assert.equal(hex(rows[9][8].send(8, ctx, S.init())), '10 00 39 0a');
});

test('tones: the lists of the buttons with the numbers of the unit', () => {
  const d = S.init(), [b, t] = ['Group', 'Tone'].map((l) => par(S, 'Tone', l, 'p0')), names = (p) => shown(p, d).options.map(([, s]) => s), o = T.toneOffset(0);
  assert.equal(names(t)[0], '001 Superior Grd'); assert.equal(names(t).length, 20);
  writeParam(d, b, 3); assert.equal(names(t)[0], '063 TW-Organ 1'); assert.deepEqual([...d.slice(o, o + 3)], [112, 0, 0]); assert.equal(names(t).length, 30); writeParam(d, t, T.TONES.find((x) => x.name === 'ParisRomance').v); assert.deepEqual([...d.slice(o, o + 3)], [87, 67, 19]);
  writeParam(d, b, 9); assert.deepEqual([names(t)[0], names(t)[13]], ['219 SX Pop Kit', '232 GM2 SFX']);
  writeParam(d, b, 10); assert.equal(names(t).length, 256); assert.deepEqual([names(t)[0], names(t)[255]], ['233 Piano 1', '488 Explosion']);
  writeParam(d, b, 15); assert.match(names(b)[15], /^SRX-05 /); assert.deepEqual([...d.slice(o, o + 3)], [93, 4, 0]);
  assert.equal(hex(t.send(0, ctx, d)), '10 00 20 02'); d.set([5, 6, 7], o); assert.equal(names(t)[0], 'Bank 5/6, program 8'); assert.ok(fits(b, d));
});

test('every effect type has its own settings and first values, and goes out with them', () => {
  for (const [group, kind, n, size, row] of [['Multi-effect 1', 'Type', 126, 137, 'mfx'], ['Chorus and delay', 'Effect', 4, 84, 'chorus'], ['Reverb', 'Effect', 8, 83, 'reverb']]) {
    const type = par(S, group, kind); assert.equal(type.options.length, n);
    for (let t = 0; t < n; t++) {
      const d = S.init(); writeParam(d, type, t); type.after(d, t);
      const open = S.params.filter((p) => p.fxParam !== undefined && p.group === group).map((p) => shown(p, d)).filter((p) => !p.hidden);
      assert.equal(new Set(open.map((p) => p.label)).size, open.length, `${row} ${t}: ${open.map((p) => p.label)}`);
      for (const p of S.params) if (p.section === 'fx' || p.section === 'mfx') assert.ok(fits(p, d), `${row} ${t} ${p.label}`);
      const m = type.send(t, ctx, d); assert.equal(m.reduce((s, x) => s + parse(x).data.length, 0), size); assert.equal(parse(m[0]).data[0], t);
      assert.deepEqual([...T.safe('setup', d)], [...d]);
    }
  }
});

test('the source part of a multi-effect notes its type; an effect or a source chosen there is read again', async () => {
  const { g, api } = await connect(def, 'roland-rd700sx', 'RD-700SX'), a = api('setup'), d = g.ctx.data.setup.slice(), type = par(S, 'Multi-effect 1', 'Type'), own = at('part', 0, 'MFX Type');
  writeParam(d, type, 21); type.after(d, 21); assert.equal(d[own], 21); await a.send(type.send(21, ctx, d)); assert.deepEqual([...await S.fetch(a)], [...d]);
  const p = par(S, 'Tone', 'Effect of the tone', 'p0'), m = p.send(5, ctx, d); assert.deepEqual(m.map((x) => [x[6], hex(x)]), [[0x12, '10 00 20 15'], [0x11, '10 00 03 00'], [0x11, '10 00 05 00']]);
  await a.send(m[0]); assert.equal((await S.fetch(a))[T.blockOf('mfx').offset], 5);
  await a.send(par(S, 'Effects', 'Source 1').send(2, ctx, d)[0]); assert.equal((await S.fetch(a))[T.blockOf('mfx').offset], 0);
  g.destroy();
});

test('programs sent to other instruments are a list with Off', () => {
  const p = par(S, 'Channel and program', 'Program Change Sent', 'x1'), d = S.init(), o = at('external', 1, 'Transmit Program Change Switch');
  assert.equal(p.options.length, 129); assert.equal(readParam(d, p), 128); writeParam(d, p, 41); assert.deepEqual([...d.slice(o, o + 2)], [1, 41]); assert.equal(hex(p.send(41, ctx, d)), '10 00 15 18');
  writeParam(d, p, 128); assert.deepEqual([...d.slice(o, o + 2)], [0, 41]);
});

test('dumps ask for every setup once and get the message that writes it; files go there and back', () => {
  assert.equal(def.fullDump.length, 102); assert.equal(new Set(def.fullDump.map((s) => s.entry).filter(Boolean)).size, 1);
  const d = T.demo(6), y = Y.init(); y[8] = 1; S.nameField.set(d, 'Second');
  const one = split(S.toSyx(d, ctx)), sys = split(Y.toSyx(y, ctx));
  assert.deepEqual([...S.fromSyx(one)], [...d]); assert.deepEqual([...Y.fromSyx(sys)], [...y]);
  for (const m of [...one, ...sys]) { assert.ok(def.recognise(m)); assert.match(def.describe(m), /RD-700SX DT1/); assert.ok(!gx.recognise(m)); }
  const sim = def.simulate(), dump = [4, 5].flatMap((i) => sim.handle(Uint8Array.from(def.fullDump[2 + i].bytes(ctx)))).map((m) => Uint8Array.from(m)), end = Uint8Array.from(T.commit(16, 4, 2));
  assert.equal(dump.length, 2 * def.fullDump[6].expect); assert.match(def.describe(end), /writes setups 005-006/);
  const items = def.libraryItems([...one, ...dump, end, ...sys]);
  assert.deepEqual(items.map((x) => [x.label, x.object, x.name, x.msgs.length]), [['Setup that plays', 'setup', 'Second', one.length], ['Setup 005', 'setup', S.name(T.demo(4)), 14], ['Setup 006', 'setup', S.name(T.demo(5)), 14], ['System', 'system', '', sys.length]]);
  assert.deepEqual([...S.fromSyx(items[1].msgs)], [...T.demo(4)]); assert.deepEqual(T.writes(items[2].msgs.at(-1)), { from: 5, n: 1 });
  const results = [{ label: 'Setup 005', messages: dump.slice(0, 13), count: 13 }, { label: 'System', messages: sys, count: 2 }]; def.afterFullDump({ results, ctx });
  assert.deepEqual([results[0].count, results[1].count], [14, 2]); assert.deepEqual(T.writes(results[0].messages[13]), { from: 4, n: 1 });
});

test('values outside the ranges of the unit never leave the editor', () => {
  for (const x of [127, 0]) for (const o of [S, Y]) { const d = T.safe(o.key, o.init().map(() => x)); for (const p of o.params) if (!/^Voice/.test(p.group)) assert.ok(fits(p, d), `${p.key} ${p.label}`); }
});

test('translators: exact between two units, sensible to and from other instruments', () => {
  const d = T.demo(2), wheel = at('wheel', 0, "Harmonic Bar 16'"), c = S.toCommon(d);
  assert.deepEqual([...S.fromCommon(c, S.init()).data], [...d]); assert.equal(c.osc.filter((x) => x.wave === 'sine').length, 9);
  delete c.extra; const back = S.fromCommon(c, d).data, from = at('wheel', 2, "Harmonic Bar 16'");
  assert.deepEqual([...back.slice(T.toneOffset(0), T.toneOffset(0) + 3)], [112, 0, 0]); assert.deepEqual([...back.slice(wheel, wheel + 9)], [...d.slice(from, from + 9)]);
  const F = vr760.objects[0], G = gx.objects[0]; assert.ok(F.fromCommon(S.toCommon(T.demo(2)), F.init()).report.mapped.includes('Drawbars'));
  const x = S.fromCommon({ kind: 'patch', name: 'Stage', osc: [{ wave: 'rom:Funky D' }, { wave: 'rom:SX Strings 1', coarse: 7, level: 0.5 }], voice: { bendUp: 5 }, effects: { reverb: { type: 'Room 1', level: 0.5 }, modulation: { type: 'Phaser', level: 1 }, chorus: { type: 'chorus', level: 0.4 } } }, S.init()), e = x.data;
  assert.deepEqual([S.name(e), ...e.slice(T.toneOffset(0), T.toneOffset(0) + 3), e[at('internal', 1, 'Zone Switch')], e[at('internal', 1, 'keyboard Transpose')], e[T.blockOf('mfx').offset], e[T.blockOf('chorus').offset], e[T.blockOf('reverb').offset], e[at('part', 0, 'Pitch Bend Range')], e[IN.source[0]], e[IN.source[0] + 1]], ['Stage', 87, 66, 0, 1, 71, 11, 1, 2, 5, 0, 2]);
  assert.ok(x.report.mapped.includes('Tone SX Strings 1'));
  for (const y of [c, F.toCommon(F.init()), G.toCommon(G.init()), { kind: 'patch', osc: [] }]) { const z = S.fromCommon(y, S.init()).data; for (const p of S.params) assert.ok(fits(p, z), `${p.key} ${p.label}`); }
});
