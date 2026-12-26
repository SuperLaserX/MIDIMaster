// Roland RD-300GX: the editor from the maker's documents, with its simulator. No operating system is at hand to check it against.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { connect, tools } from './helpers/roland-ckp.js';
import def from '../js/devices/defs/roland-rd300gx.js';
import gxDef from '../js/devices/defs/roland-rd700gx.js';

const T = def._test, { ctx, obj, split, parse, hex, par, shown, fits } = tools(def), S = obj('setup'), Y = obj('system'), list = (m) => (Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]);

test('connecting loads the setup that plays and the system; stored setups are read by selecting them', async () => {
  const { g, errors, api } = await connect(def, 'roland-rd300gx', 'RD-300GX'), a = api('setup');
  assert.deepEqual(errors, []); assert.deepEqual([...g.loadedKeys].sort(), ['setup', 'system']); assert.equal(S.name(g.ctx.data.setup), 'Demo Grand');
  assert.deepEqual([...await S.slots.fetch(a, 0, 17)], [...T.demo(17)]); assert.equal(await S.slots.fetchName(a, 0, 31), S.name(T.demo(31)));
  const names = []; await S.slots.scanBank(a, 0, (i, s) => { names[i] = s; }); assert.equal(names.length, 32); assert.equal(S.slots.writable(), false);
  g.destroy();
});

test('sizes and addresses are those of the MIDI document', () => {
  const size = { system: 9, sound: 0x11, vlink: 2, common: 0x7a, play: 0x12, chorus: 0x54, reverb: 0x53, mfx: 0x90, internal: 0xe, external: 0x3b, part: 0x1f, piano: 9 };
  for (const [row, n] of Object.entries(size)) assert.equal(T.tables[row].at(-1)[0] + T.tables[row].at(-1)[1], n, row);
  const where = (row, n) => [21, 14, 7, 0].map((s) => ((T.blockOf(row, n).address >> s) & 127).toString(16).padStart(2, '0')).join(' ');
  assert.deepEqual([where('common'), where('internal', 2), where('external', 1), where('part', 15), where('piano', 15)], ['10 00 00 00', '10 00 32 00', '10 00 41 00', '10 00 5f 00', '10 01 0f 00']);
  // example 1 of the document: reverb level 100; example 2: the request for the setup common block
  const d = S.init(), level = par(S, 'Reverb', 'Level'); writeParam(d, level, 100); assert.deepEqual([...level.send(100, ctx, d)], [0xf0, 0x41, 0x10, 0, 0, 0x2c, 0x12, 0x10, 0, 6, 1, 0x64, 5, 0xf7]);
  assert.ok(def.requests[0].bytes(ctx).some((m) => [...m].join() === [0xf0, 0x41, 0x10, 0, 0, 0x2c, 0x11, 0x10, 0, 0, 0, 0, 0, 0, 0x7a, 0x76, 0xf7].join()));
});

test('every byte has one parameter, in range and in its list, with a text of its own; nothing goes outside the blocks', () => {
  for (const o of [S, Y]) {
    const d = o.init(), seen = new Uint8Array(o.size), places = T.BUILT[o.key].parts;
    for (const p of o.params) {
      for (let i = 0; i < (p.nibbles || p.size || 1); i++) seen[p.offset + i]++;
      const q = shown(p, d); assert.ok(p.label && p.group && p.section && !/undefined|null/.test(p.label + q.label), p.key); assert.ok(fits(p, d), `${p.key} ${p.label} ${readParam(d, p)}`);
      if (q.options) assert.ok(q.options.every(([, s]) => s && !/undefined|null/.test(s)), p.key);
      if (q.format && !q.hidden) for (const x of [q.min, readParam(d, p), q.max]) assert.doesNotMatch(String(q.format(x)), /undefined|NaN/, `${p.key} ${x}`);
      if (!p.hidden) for (const m of list(p.send(readParam(d, p), ctx, d))) { const a = (m[7] << 21) | (m[8] << 14) | (m[9] << 7) | m[10]; assert.ok(m[6] === 0x12 && places.some((x) => a >= x.address && a + m.length - 13 <= x.address + x.size), p.key); }
    }
    assert.ok([...seen].every((n) => n === 1), `${o.key}: byte ${[...seen].findIndex((n) => n !== 1)}`); assert.equal(o.sendAll.memory, false);
    for (const m of T.write(o.key, d, 16)) assert.ok(m.length <= 128 + 13);
  }
});

test('tones have the numbers of the manual; the number of a piano goes with its tone; the designer shows for pianos only', () => {
  assert.deepEqual(T.GROUPS.map(([, l]) => l.length), [12, 20, 12, 21, 18, 14, 13, 270]); assert.equal(T.TONE_AT.size, 380);
  const at = (msb, lsb, pc) => T.TONE_AT.get(msb * 16384 + lsb * 128 + pc - 1)?.text;
  assert.deepEqual([at(87, 64, 12), at(87, 70, 13), at(86, 64, 5), at(120, 0, 57), at(121, 0, 128), at(121, 9, 126), at(121, 2, 5)], ['012 GrandRD Mono', '013 Jupiter Lead', '005 RD House Kit', '014 GM2 SFX', '267 Gun Shot', '260 Burst Noise', '026 FM+SA EP']);
  const d = S.init(), t = par(S, 'Tone', 'Tone', 'p0'), g = par(S, 'Tone', 'Group', 'p0'), lift = par(S, 'Piano Designer', 'Duplex scale', 'p0');
  writeParam(d, t, T.GROUPS[0][1][2][0]); assert.equal(d[T.blockOf('piano', 0).offset], 2); assert.equal(list(t.send(0, ctx, d)).length, 2); assert.ok(!shown(lift, d).hidden);
  writeParam(d, g, 3); assert.ok(shown(lift, d).hidden); assert.equal(list(t.send(0, ctx, d)).length, 1);
  d.set([5, 6, 7], T.toneOffset(0)); assert.equal(shown(t, d).options[0][1], 'Bank 5/6, program 8'); assert.ok(fits(g, d));
});

test('the effect types are the 79 of the manual, each with settings of its own', () => {
  const manual = 'thru|equalizer|mid cut|low cut|low boost|notch filter|step filter|enhancer|auto wah|humanizer|speaker simulator|phaser|step phaser|multi phaser|infinite phaser|ring modulator|step ring modulator|tremolo|auto pan|step pan|slicer|rotary|vk rotary|chorus|flanger|step flanger|hexa-chorus|tremolo chorus|space-d|3d chorus|3d flanger|3d step flanger|2 band chorus|2 band flanger|2 band step flanger|overdrive|distortion|vs overdrive|vs distortion|guitar amp simulator|compressor|limiter|gate|delay|long delay|serial delay|modulation delay|3 tap pan delay|4 tap pan delay|multi tap delay|reverse delay|shuffle delay|3d delay|time control delay|long time control delay|tape echo|lofi noise|lofi comprssor|lofi radio|telephone|phonograph|pitch shifter|2 voice pitch shifter|step pitch shifter|reverb|gated reverb|overdrive > chorus|overdrive > flanger|overdrive > delay|distortion > chorus|distortion > flanger|distortion > delay|enhancer > chorus|enhancer > flanger|enhancer > delay|chorus > delay|flanger > delay|chorus > flanger|sympathetic resonance'.split('|');
  assert.deepEqual(T.SHOWN.mfx.flatMap((s, i) => (s.toLowerCase() === manual[i] ? [] : [`${i} ${s}`])), ['57 LoFi compress']); // a misprint in the manual
  assert.equal(T.SHOWN.reverb.join(), 'Off,Stage,Room,Hall,Plate,GM2 reverb,Cathedral');
  for (const kind of ['mfx', 'chorus', 'reverb']) {
    const type = S.params.find((p) => p.offset === T.blockOf(kind).offset + (kind === 'mfx' ? 2 : 0) && p.after);
    assert.equal(type.options.length, T.typesOf[kind].length);
    for (let t = 0; t < T.typesOf[kind].length; t++) {
      const d = S.init(); writeParam(d, type, t); type.after(d, t);
      const open = S.params.filter((p) => p.fx === kind).map((p) => shown(p, d)).filter((p) => !p.hidden); assert.equal(new Set(open.map((p) => p.label)).size, open.length, `${kind} ${t}`);
      for (const p of S.params) if (p.section === 'fx') assert.ok(fits(p, d), `${kind} ${t} ${p.label}`);
      assert.deepEqual([...T.safe('setup', d)], [...d]); if (kind === 'mfx') assert.equal(d[T.off('part', 0, 'MFX1 Type')], t);
    }
  }
});

test('a unit that gives no answer about the multi-effect is read all the same, and nothing is sent there', async () => {
  const { g, errors, api } = await connect({ ...def, simulate: () => { const sim = def.simulate(); return { ...sim, handle: (m) => (m[0] === 0xf0 && m[6] === 0x11 && m[8] === 0 && (m[9] === 0x10 || m[9] === 0x11) ? [] : sim.handle(m)) }; } }, 'roland-rd300gx', 'RD-300GX');
  assert.deepEqual(errors, []); const d = await S.fetch(api('setup')), type = par(S, 'Multi-effect', 'Type'); assert.equal(d[T.FLAG], 1);
  assert.equal(shown(type, d).options.at(-1)[1], 'Not known'); assert.ok(fits(type, d)); assert.deepEqual(type.send(0, ctx, d), []); assert.ok(S.params.filter((p) => p.fx === 'mfx').every((p) => shown(p, d).hidden));
  assert.ok(T.write('setup', d, 16).every((m) => { const a = parse(m).addr; return !(a[1] === 0 && (a[2] === 0x10 || a[2] === 0x11)); }));
  writeParam(d, type, 23); type.after(d, 23); assert.equal(d[T.FLAG], 0); assert.equal(type.send(23, ctx, d).length, 3);
  g.destroy();
});

test('dumps ask for every stored setup once; files go there and back; a setup is selected on the control channel', () => {
  assert.equal(def.fullDump.length, 34); const d = T.demo(6), y = Y.init(); y[8] = 1; S.nameField.set(d, 'Second'); const one = split(S.toSyx(d, ctx)), sys = split(Y.toSyx(y, ctx));
  assert.deepEqual([...S.fromSyx(one)], [...d]); assert.deepEqual([...Y.fromSyx(sys)], [...y]);
  for (const m of [...one, ...sys]) { assert.ok(def.recognise(m) && !gxDef.recognise(m)); assert.match(def.describe(m), /RD-300GX/); assert.ok([...m].slice(1, -1).every((v) => v < 128)); }
  const sim = def.simulate(), dump = [4, 5].flatMap((i) => def.fullDump[2 + i].bytes(ctx).flatMap((m) => sim.handle(Uint8Array.from(m)) ?? [])).map((m) => Uint8Array.from(m)), n = T.expect('setup'); assert.equal(dump.length, 2 * n);
  const e = def.fullDump[6].expect; assert.ok(e(dump.slice(0, n)) && e(dump.slice(2, n)) && !e(dump.slice(0, n - 1)));
  const items = def.libraryItems([...dump, ...sys]); assert.deepEqual(items.map((x) => [x.object, x.name]), [['setup', S.name(T.demo(4))], ['setup', S.name(T.demo(5))], ['system', '']]); assert.deepEqual([...S.fromSyx(items[1].msgs)], [...T.demo(5)]);
  assert.deepEqual(S.slots.recall(0, 11, { ...ctx, loaded: new Set(['system']), data: { system: Object.assign(Y.init(), { 5: 2 }) } }), [[0xb2, 0, 85], [0xb2, 32, 0], [0xc2, 11]]);
  assert.equal(hex(S.slots.recall(0, 11, ctx)[0]), '00 00 00 05');
});

test('values outside the ranges never leave the editor; translators are exact between two units', () => {
  for (const [o, k] of [[S, 'setup'], [Y, 'system']]) { const d = T.safe(k, o.init().map(() => 127)); for (const p of o.params) assert.ok(fits(p, d), `${p.key} ${p.label}`); }
  const d = T.demo(1); assert.deepEqual([...S.fromCommon(S.toCommon(d), S.init()).data], [...d]);
  const z = S.fromCommon(gxDef.objects[0].toCommon(gxDef._test.demo(1)), S.init()).data; for (const p of S.params) assert.ok(fits(p, z), p.key);
  const x = S.fromCommon({ kind: 'patch', name: 'Stage', osc: [{ wave: 'rom:Choir Aahs' }, { wave: 'rom:Rich Strings', level: 0.5 }], effects: { modulation: { type: 'Chorus', level: 1 } } }, S.init()).data; assert.equal(S.name(x), 'Stage');
  assert.equal(shown(par(S, 'Tone', 'Tone', 'p1'), x).options.find(([v]) => v === T.toneAt(x, T.toneOffset(1)))[1], '001 Rich Strings');
  const p = par(S, 'Channel and program', 'Program Change Sent', 'x1'); assert.equal(p.options.length, 129); assert.equal(readParam(S.init(), p), 128);
});
