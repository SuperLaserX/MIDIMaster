// Roland RD-700: the editor with its simulator. What the unit's own OS does with the messages: roland-rd700-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import def from '../js/devices/defs/roland-rd700.js';
import { connect, tools } from './helpers/roland-ckp.js';
import vr760 from '../js/devices/defs/roland-vr760.js';
import junod from '../js/devices/defs/roland-junod.js';
import { step } from './helpers/random.js';

const T = def._test, { ctx, obj, split, parse, hex, par, shown, fits, everyByte, ownPlaces } = tools(def), S = obj('setup'), Y = obj('system'), P = T.PLACE;
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

test('connecting loads the setup that plays with one request, and the system; setups are read, stored and named', async () => {
  const { g, errors, api } = await connect(def, 'roland-rd700', 'RD-700');
  assert.deepEqual(errors, []); assert.deepEqual([...g.loadedKeys].sort(), ['setup', 'system']);
  assert.equal(S.name(g.ctx.data.setup), 'Demo Grand');
  const a = api('setup'), d = await S.slots.fetch(a, 0, 41);
  assert.deepEqual([...d], [...T.demo(41)]); assert.equal(await S.slots.fetchName(a, 0, 99), S.name(T.demo(99))); assert.equal(S.slots.slotLabel(0, 41), '042');
  S.nameField.set(d, 'My stage'); await a.send(S.slots.store(0, 49, g.ctx, d));
  assert.deepEqual([...await S.slots.fetch(a, 0, 49)], [...d]); assert.deepEqual([...await S.slots.fetch(a, 0, 50)], [...T.demo(50)]);
  await a.send(S.slots.recall(0, 49, g.ctx)); assert.deepEqual([...await S.fetch(a)], [...d]);
  g.destroy();
});

test('storing: seven parts of the packed setup with its checksum, then the message that writes one setup', () => {
  const m = S.slots.store(0, 49, ctx, S.init()), b = m.slice(0, 7).flatMap((x) => [...parse(x).data]);
  assert.deepEqual(m.slice(0, 7).map(hex), ['10 32 00 00', '10 32 01 60', '10 32 03 40', '10 32 05 20', '10 32 07 00', '10 32 08 60', '10 32 0a 40']);
  assert.equal(b.length, 1388); assert.deepEqual([...m[7]].slice(6, 11), [0x7f, 0x7f, 0x7e, 50, 1]);
  let s = 0; for (let i = 0; i < 1388; i += 4) s += b[i] * 4096 + b[i + 1] * 256 + b[i + 2] * 16 + b[i + 3];
  assert.equal(s & 0xffff, 0x2633);
  assert.equal(def.gapAfter(m[7]), 3100); assert.equal(def.gapAfter(m[0]), 0);
  assert.equal(def.sendQuestion(m), 'This overwrites setup 050 in the memory of the RD-700.'); assert.equal(def.sendQuestion(T.write('setup', S.init(), 16)), null);
});

test('a setup is selected on the control channel of the unit', () => {
  assert.deepEqual(S.slots.recall(0, 11, ctx), [[0xbf, 0, 85], [0xbf, 32, 0], [0xcf, 11]]);
  const system = Y.init(); system[5] = 2;
  assert.deepEqual(S.slots.recall(0, 0, { ...ctx, loaded: new Set(['system']), data: { system } })[2], [0xc2, 0]);
});

test('every byte has one parameter, in range and in its list, with a text of its own', () => { everyByte(); });
test('nothing goes outside the setup that plays and the system blocks', () => {
  for (const o of [S, Y]) {
    const d = o.init(), own = T.BUILT[o.key].parts;
    for (const p of o.params) if (!p.hidden) for (const m of [p.send(readParam(d, p), ctx, d)].flat(1).filter(Array.isArray).concat(Array.isArray(p.send(readParam(d, p), ctx, d)[0]) ? [] : [p.send(readParam(d, p), ctx, d)])) {
      const a = (m[6] << 21) | (m[7] << 14) | (m[8] << 7) | m[9], n = m[5] === 0x12 ? m.length - 12 : (m[12] << 7) | m[13];
      assert.ok(own.some((x) => a >= x.address && a + n <= x.address + x.size), `${p.key} ${m[5]}`);
    }
  }
  assert.equal(S.sendAll.memory, false); assert.ok(ownPlaces);
});

test('stored form: random valid setups go there and back in 981 fields', () => {
  let seed = 5; const rnd = (n) => { seed = step(seed); return (seed >> 8) % n; };
  assert.equal(T.LAY.length, 981);
  for (let k = 0; k < 20; k++) {
    const d = S.init();
    for (const f of T.LAY) { const v = f.min + rnd(f.max - f.min + 1); if (f.bytes > 1) for (let i = 0; i < f.bytes; i++) d[f.offset + i] = (v >> (4 * (f.bytes - 1 - i))) & 15; else d[f.offset] = v; }
    assert.deepEqual([...T.unpackSetup(T.packSetup(d))], [...d]);
  }
});

test('drawbars: ten tone wheel tones, nine bars each in the order of the unit', () => {
  const rows = S.layout.filter((l) => l.rows).map((l) => l.rows[0].keys.map((k) => S.params.find((p) => p.key === k)));
  assert.equal(rows.length, 10);
  for (const bars of rows) { assert.equal(bars.map((p) => p.label).join(' '), "16' 5-1/3' 8' 4' 2-2/3' 2' 1-3/5' 1-1/3' 1'"); for (const p of bars) assert.deepEqual([p.control, p.min, p.max], ['drawbar', 0, 8]); }
  assert.equal(hex(rows[9][8].send(8, ctx, S.init())), '10 00 69 0a');
});

test('tones: the lists of the buttons with the numbers of the unit; a new tone is followed by a read of what it brings', () => {
  const d = S.init(), [b, t] = ['Tone button', 'Tone'].map((l) => par(S, 'Tone', l, 'p0')), names = (p) => shown(p, d).options.map(([, s]) => s);
  assert.equal(names(t)[0], '001 St.Concert 1'); assert.equal(names(t).length, 19);
  writeParam(d, b, 3); assert.equal(names(t)[20], '080 Tone Wheel 1'); assert.equal(names(t).length, 30);
  writeParam(d, b, 9); assert.deepEqual([names(t)[0], names(t)[12]], ['200 RD Pop Kit', '212 GM2 SFX']);
  writeParam(d, b, 10); assert.equal(names(t).length, 256); assert.deepEqual([names(t)[0], names(t)[255]], ['213 Piano 1', '468 Explosion']);
  writeParam(d, b, 15); assert.match(names(b)[15], /^SRX-05 /); assert.deepEqual([...d.slice(P.part + 1, P.part + 4)], [93, 4, 0]);
  const m = t.send(0, ctx, d); assert.deepEqual(m.map((x) => [x[5], ...x.slice(6, 10)]), [[0x12, 16, 0, 0x20, 1], [0x11, 16, 0, 0x40, 0], [0x11, 16, 0, 2, 0]]);
  const whole = t.send(0, ctx, d, S.init()); assert.deepEqual(whole.map((x) => x[5]), [0x12, 0x12, 0x12]);
  d.set([5, 6, 7], P.part + 1); assert.equal(names(t)[0], 'Bank 5/6, program 8'); assert.ok(fits(b, d));
});

test('a tone chosen on the page: the settings that the unit loads with it arrive on the page', async () => {
  const { g, api } = await connect(def, 'roland-rd700', 'RD-700'), t = par(S, 'Tone', 'Tone', 'p0'), d = g.ctx.data.setup.slice(), a = api('setup');
  d[P.tone] = 70; await a.send(par(S, 'Tuning', 'Coarse tune', 'p0').send(70, ctx, d)); assert.equal((await S.fetch(a))[P.tone], 70);
  writeParam(d, t, T.TONE_AT.keys().next().value + 1);
  const seen = []; const off = g.client.on?.('sysex', (m) => seen.push(m)); await a.send(t.send(0, ctx, d)); await wait(80); off?.();
  assert.equal((await S.fetch(a))[P.tone], 64);
  const reply = def.simulate().handle(Uint8Array.from(t.send(0, ctx, d)[1])); assert.equal(S.receive(Uint8Array.from(reply[0]), d, ctx)[P.tone], 64);
  g.destroy();
});

test('every effect type has its own settings and first values, and goes out with them', () => {
  for (const [group, kind, n, size] of [['Multi-effect', 'mfx', 66, 133], ['Chorus and delay', 'chorus', 3, 51], ['Reverb', 'reverb', 5, 82]]) {
    const type = par(S, group, 'Type'); assert.equal(type.options.length, n);
    for (let t = 0; t < n; t++) {
      const d = S.init(); writeParam(d, type, t); type.after(d, t);
      const open = S.params.filter((p) => p.fxParam !== undefined && p.group === group).map((p) => shown(p, d)).filter((p) => !p.hidden);
      assert.equal(new Set(open.map((p) => p.label)).size, open.length, `${kind} ${t}: ${open.map((p) => p.label)}`);
      for (const p of S.params) if (p.section === 'fx') assert.ok(fits(p, d), `${kind} ${t} ${p.label}`);
      const m = type.send(t, ctx, d); assert.equal(m.reduce((s, x) => s + parse(x).data.length, 0), size); assert.equal(parse(m[0]).data[0], t);
      assert.deepEqual([...T.safe('setup', d)], [...d]);
    }
  }
  const d = S.init(); d[P.mfx] = 77; assert.equal(T.safe('setup', d)[P.mfx], 0);
  assert.equal(shown(S.params.find((p) => p.fxParam === 10 && p.group === 'Multi-effect'), Object.assign(S.init(), { [P.mfx]: 64 })).help, 'Not in the manual.');
});

test('the source of the multi-effect sets what it works on, as the unit does', () => {
  const p = par(S, 'Multi-effect', 'Source'), d = S.init(); writeParam(d, p, 0); p.after(d, 0); assert.equal(d[0x6a], 2); p.after(d, 2); assert.equal(d[0x6a], 1);
});

test('stretch tune shows only for the tones that have it; the receive switches go with the MIDI channel', () => {
  const p = par(S, 'Tuning', 'Stretch tune', 'p1'), d = S.init(), at = P.part + 17; assert.ok(!shown(p, d).hidden);
  for (const [t, hidden] of [[[87, 67, 19], false], [[87, 67, 20], true], [[86, 64, 0], true], [[121, 0, 48], true], [[87, 72, 19], false]]) { d.set(t, at); assert.equal(shown(p, d).hidden, hidden, t); }
  const q = par(S, 'MIDI', 'Receive volume', 'p1'); d[P.part + 16 * 7] = d[P.part + 16]; writeParam(d, q, 0); q.after(d, 0); assert.deepEqual(q.offset && [0, 1, 7].map((i) => d[P.part + 16 * i + 13]), [1, 0, 0]);
});

test('programs sent to other instruments are a list with Off', () => {
  const p = par(S, 'Channel and program', 'Program Change Sent', 'x1'), d = S.init(), o = P.tx + 46 + 16;
  assert.equal(p.options.length, 129); assert.equal(readParam(d, p), 128); writeParam(d, p, 41); assert.deepEqual([...d.slice(o, o + 2)], [1, 41]); assert.equal(hex(p.send(41, ctx, d)), '10 00 14 10');
  writeParam(d, p, 128); assert.deepEqual([...d.slice(o, o + 2)], [0, 41]);
});

test('dumps ask for every setup once and get the message that writes it; files go there and back', async () => {
  assert.equal(def.fullDump.length, 102); assert.equal(new Set(def.fullDump.map((s) => s.entry).filter(Boolean)).size, 1);
  const d = T.demo(6), y = Y.init(); y[10] = 1; S.nameField.set(d, 'Second');
  const one = split(S.toSyx(d, ctx)), sys = split(Y.toSyx(y, ctx));
  assert.deepEqual([...S.fromSyx(one)], [...d]); assert.deepEqual([...Y.fromSyx(sys)], [...y]);
  for (const m of [...one, ...sys]) { assert.ok(def.recognise(m)); assert.match(def.describe(m), /RD-700 DT1/); }
  // the dump of the unit: replies of 224 bytes, one message at the end that writes them all
  const sim = def.simulate(), dump = [4, 5].flatMap((i) => sim.handle(Uint8Array.from(def.fullDump[2 + i].bytes(ctx)))), end = Uint8Array.from(T.commit(16, 4, 2));
  assert.equal(dump.length, 2 * def.fullDump[6].expect); assert.match(def.describe(end), /writes setups 005-006/);
  const items = def.libraryItems([...one, ...dump, end, ...sys]);
  assert.deepEqual(items.map((x) => [x.label, x.object, x.name, x.msgs.length]), [['Setup that plays', 'setup', 'Second', 53], ['Setup 005', 'setup', S.name(T.demo(4)), 8], ['Setup 006', 'setup', S.name(T.demo(5)), 8], ['System', 'system', '', 2]]);
  assert.deepEqual([...S.fromSyx(items[1].msgs)], [...T.demo(4)]); assert.deepEqual(T.writes(items[2].msgs.at(-1)), { from: 5, n: 1 });
  const results = [{ label: 'Setup 005', messages: dump.slice(0, 7), count: 7 }, { label: 'System', messages: sys, count: 2 }]; def.afterFullDump({ results, ctx });
  assert.deepEqual([results[0].count, results[1].count], [8, 2]); assert.deepEqual(T.writes(results[0].messages[7]), { from: 4, n: 1 });
});

test('values outside the ranges of the unit never leave the editor', () => {
  const d = T.safe('setup', S.init().map(() => 127)); for (const p of S.params) assert.ok(fits(p, d), `${p.key} ${p.label}`);
  const y = T.safe('system', Y.init().map(() => 127)); for (const p of Y.params) assert.ok(fits(p, y), `${p.key} ${p.label}`);
});

test('translators: exact between two units, sensible to and from other instruments', () => {
  const d = T.demo(2); d[0x4f] = 0; d[P.tone + 14] = 60; const c = S.toCommon(d);
  assert.deepEqual([...S.fromCommon(c, S.init()).data], [...d]); assert.equal(c.osc.filter((x) => x.wave === 'sine').length, 9);
  delete c.extra; const back = S.fromCommon(c, S.init()).data;
  assert.ok(T.WHEELS.includes((back[P.part + 1] << 14) + (back[P.part + 2] << 7) + back[P.part + 3])); assert.deepEqual([...back.slice(P.wheel + 2, P.wheel + 11)], [...d.slice(P.wheel + 2, P.wheel + 11)]);
  const F = vr760.objects[0], J = junod.objects.find((o) => o.key === 'patch'), there = F.fromCommon(S.toCommon(T.demo(2)), F.init()); assert.ok(there.report.mapped.includes('Drawbars'));
  const x = S.fromCommon({ kind: 'patch', name: 'Stage', osc: [{ wave: 'rom:Rhodes 1' }, { wave: 'rom:Film Strings', coarse: 7, level: 0.5 }], voice: { bendUp: 5 }, effects: { reverb: { type: 'Room 1', level: 0.5 }, modulation: { type: 'Phaser', level: 1 }, chorus: { type: 'chorus', level: 0.4 } } }, S.init());
  assert.deepEqual([S.name(x.data), x.data[0x4f], ...x.data.slice(P.part + 1, P.part + 4), x.data[P.local + 13 + 4], x.data[P.part + 16 + 4], x.data[P.mfx], x.data[P.chorus], x.data[P.reverb], x.data[P.tone + 10]], ['Stage', 1, 87, 65, 0, 71, 64, 4, 1, 2, 5]);
  assert.ok(x.report.mapped.includes('Tone Film Strings'));
  for (const y of [c, F.toCommon(F.init()), J.toCommon(J.init()), { kind: 'patch', osc: [] }]) { const z = S.fromCommon(y, S.init()).data; for (const p of S.params) assert.ok(fits(p, z), `${p.key} ${p.label}`); }
});
