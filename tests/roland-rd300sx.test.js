// Roland RD-300SX: the editor from the maker's documents, with its simulator. No operating system is at hand to check it against.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { rq1, dt1 } from '../js/core/midi/roland.js';
import { connect, tools } from './helpers/roland-ckp.js';
import { wrongHeaders } from './helpers/roland-header.js';
import def from '../js/devices/defs/roland-rd300sx.js';
import sxDef from '../js/devices/defs/roland-rd700sx.js';

const T = def._test, { ctx, obj, split, parse, hex, par, shown, fits } = tools(def), S = obj('setup'), Y = obj('system'), bytes = (m) => Array.from(m, (b) => b.toString(16).padStart(2, '0')).join(' '), list = (m) => (Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]);

test('connecting loads the setup that plays and the system; stored setups are read by selecting them', async () => {
  const { g, errors, api } = await connect(def, 'roland-rd300sx', 'RD-300SX'), a = api('setup');
  assert.deepEqual(errors, []); assert.deepEqual([...g.loadedKeys].sort(), ['setup', 'system']); assert.equal(S.name(g.ctx.data.setup), 'X-Ultimate');
  assert.deepEqual([...await S.slots.fetch(a, 0, 17)], [...T.demo(17)]); assert.equal(await S.slots.fetchName(a, 0, 1), 'Vintage EP 1 + Soft Pad');
  const names = []; await S.slots.scanBank(a, 0, (i, s) => { names[i] = s; }); assert.equal(names.length, 32); assert.equal(S.slots.writable(), false);
  assert.deepEqual([0, 3, 4, 31].map((i) => S.slots.slotLabel(0, i)), ['S.11', 'S.14', 'S.21', 'S.84']);
  g.destroy();
});

test('sizes, addresses and offsets are those of the MIDI document', () => {
  const size = { system: 7, sound: 0x11, vlink: 2, common: 0x3e, play: 6, mfx: 0x89, chorus: 0x54, reverb: 0x53, internal: 0xc, external: 0x30, part: 0x1f }; // the mfx total is printed as 1 09, the last chorus byte is 07 53
  for (const [row, n] of Object.entries(size)) assert.equal(T.tables[row].at(-1)[0] + T.tables[row].at(-1)[1], n, row);
  const where = (row, n) => bytes(rq1(T.MODEL, 16, [21, 14, 7, 0].map((s) => (T.blockOf(row, n).address >> s) & 127), 1).slice(7, 11));
  assert.deepEqual(['common', 'play', 'mfx', 'chorus', 'reverb'].map((r) => where(r)).concat(where('internal', 1), where('external', 0), where('external', 1), where('part', 15)), ['10 00 00 00', '10 00 02 00', '10 00 03 00', '10 00 07 00', '10 00 08 00', '10 00 11 00', '10 00 14 00', '10 00 15 00', '10 00 2f 00']);
  const at = { common: { 'Upper Tone 8': 0x17, 'Lower Tone 1': 0x1a, 'Lower Tone 8': 0x2f, 'FC 1 Assign': 0x32, 'Key Touch Curve Type': 0x34, 'Split Switch (Internal)': 0x37, 'MFX Switch': 0x39, 'MFX Source': 0x3a, 'Reverb Switch': 0x3b }, internal: { 'keyboard Transpose': 6, 'Zone Switch': 7, 'Bender Switch': 0xb },
    external: { 'keyboard Transpose': 6, 'Transmit Channel': 0xf, 'Transmit Program Change#': 0x15, 'Transmit Pan(CC# 10)': 0x19, 'Transmit Cutoff': 0x1f, 'Transmit Release Time': 0x27, 'Transmit Pitch Bend Range': 0x29, 'Transmit Reverb Level': 0x2f }, part: { 'Portamento Time': 0xc, 'Reverb Amount': 0x14, 'MFX Type': 0x15, 'MFX Switch': 0x16, 'Receive Volume Switch': 0x1b, 'Receive Expression': 0x1e } };
  for (const [row, l] of Object.entries(at)) for (const [name, o] of Object.entries(l)) assert.equal(T.nameIn(row, name), o, `${row} ${name}`);
  // the example of the document: reverb level at 10 00 08 01
  const d = S.init(), level = par(S, 'Reverb', 'Level'); writeParam(d, level, 100); assert.deepEqual([...level.send(100, ctx, d)], [0xf0, 0x41, 0x10, 0, 0, 4, 0x12, 0x10, 0, 8, 1, 0x64, 3, 0xf7]);
});

test('every byte has one parameter, in range and in its list, with a text of its own; reserved bytes are never sent', () => {
  const reserved = new Set(Object.values(T.BUILT).flatMap((b) => b.parts.flatMap((p) => T.tables[p.row].filter((r) => r[5] === 'Reserved').map((r) => p.address + r[0]))));
  const check = (m, why) => { const a = (m[7] << 21) | (m[8] << 14) | (m[9] << 7) | m[10], n = m.length - 13; assert.ok(m[6] === 0x12 && Object.values(T.BUILT).some((b) => b.parts.some((x) => a >= x.address && a + n <= x.address + x.size)), why); for (let i = 0; i < n; i++) assert.ok(!reserved.has(a + i), why); assert.ok(n <= 128); };
  for (const o of [S, Y]) {
    const d = o.init(), seen = new Uint8Array(o.size);
    for (const p of o.params) {
      for (let i = 0; i < (p.nibbles || p.size || 1); i++) seen[p.offset + i]++;
      const q = shown(p, d); assert.ok(p.label && p.group && p.section && !/undefined|null/.test(p.label + q.label), p.key); assert.ok(fits(p, d), `${p.key} ${p.label} ${readParam(d, p)}`);
      if (q.options) assert.ok(q.options.every(([, s]) => s && !/undefined|null/.test(s)), p.key);
      if (q.format && !q.hidden) for (const x of [q.min, readParam(d, p), q.max]) assert.doesNotMatch(String(q.format(x)), /undefined|NaN/, `${p.key} ${x}`);
      if (!p.hidden) { assert.ok(!o.layout || o.layout.some((l) => l.group === p.group), `${p.key} ${p.group}`); for (const m of list(p.send(readParam(d, p), ctx, d))) check(m, p.key); }
    }
    assert.ok([...seen].every((n) => n === 1), `${o.key}: byte ${[...seen].findIndex((n) => n !== 1)}`); assert.equal(o.sendAll.memory, false);
    for (const m of T.write(o.key, d, 16)) check(m, 'whole');
  }
});

test('tones have the numbers of the manual', () => {
  assert.deepEqual(T.GROUPS.map(([, l]) => l.length), [10, 10, 7, 12, 13, 10, 8, 270]); assert.equal(T.TONE_AT.size, 340);
  for (const z of ['Upper', 'Lower']) for (let i = 1; i <= 8; i++) assert.equal(T.tables.common.find((r) => r[5] === `${z} Tone ${i}`)[3], T.GROUPS[i - 1][1].length - 1);
  const at = (msb, lsb, pc) => T.TONE_AT.get(msb * 16384 + lsb * 128 + pc - 1)?.text;
  assert.deepEqual([at(87, 64, 10), at(87, 70, 8), at(86, 64, 5), at(120, 0, 57), at(121, 0, 1), at(121, 9, 126), at(121, 3, 5), at(121, 3, 128)], ['010 GrandRD Mono', '008 SuperSawSlow', '005 SX House Kit', '014 GM2 SFX', '015 Piano 1', '260 Burst Noise', "027 60's E.Piano", '270 Explosion']);
  const d = S.init(), t = par(S, 'Tone', 'Tone', 'p0'), g = par(S, 'Tone', 'Group', 'p0'); writeParam(d, g, 3); assert.equal(S.name(d), 'SX Strings');
  assert.equal(bytes(list(t.send(0, ctx, d))[0].slice(7, 14)), '10 00 20 02 57 43 00');
  d.set([5, 6, 7], T.toneOffset(0)); assert.equal(shown(t, d).options[0][1], 'Bank 5/6, program 8'); assert.ok(fits(g, d));
});

test('the effect types are the 79 of the manual, each with settings of its own', () => {
  const manual = 'thru|equalizer|mid cut|low cut|low boost|notch filter|step filter|enhancer|auto wah|humanizer|speaker simulator|phaser|step phaser|multi phaser|infinite phaser|ring modulator|step ring modulator|tremolo|auto pan|step pan|slicer|rotary|vk rotary|chorus|flanger|step flanger|hexa-chorus|tremolo chorus|space-d|3d chorus|3d flanger|3d step flanger|2 band chorus|2 band flanger|2 band step flanger|overdrive|distortion|vs overdrive|vs distortion|guitar amp simulator|compressor|limiter|gate|delay|long delay|serial delay|modulation delay|3 tap pan delay|4 tap pan delay|multi tap delay|reverse delay|shuffle delay|3d delay|time control delay|long time control delay|tape echo|lofi noise|lofi compressor|lofi radio|telephone|phonograph|pitch shifter|2 voice pitch shifter|step pitch shifter|reverb|gated reverb|overdrive>chorus|overdrive>flanger|overdrive>delay|distortion>chorus|distortion>flanger|distortion>delay|enhancer>chorus|enhancer>flanger|enhancer>delay|chorus>delay|flanger>delay|chorus>flanger|symp. resonance'.split('|'), plain = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  assert.equal(manual.length, 79);
  assert.deepEqual(T.SHOWN.mfx.flatMap((s, i) => (plain(s) === plain(manual[i]) ? [] : [`${i} ${s}`])), ['57 LoFi compress', '78 Sympathetic resonance']); // shorter or longer words, the same effects
  assert.equal(T.SHOWN.reverb.length, 7);
  for (const kind of ['mfx', 'chorus', 'reverb']) {
    const type = S.params.find((p) => p.offset === T.blockOf(kind).offset);
    assert.equal(type.options.length, T.typesOf[kind].length);
    for (let t = 0; t < T.typesOf[kind].length; t++) {
      const d = S.init(); writeParam(d, type, t); type.after(d, t);
      const open = S.params.filter((p) => p.fx === kind).map((p) => shown(p, d)).filter((p) => !p.hidden); assert.equal(new Set(open.map((p) => p.label)).size, open.length, `${kind} ${t}`);
      for (const p of S.params) if (p.section === 'fx') assert.ok(fits(p, d), `${kind} ${t} ${p.label}`);
      assert.deepEqual([...T.safe('setup', d)], [...d]); if (kind === 'mfx') assert.equal(d[T.off('part', 0, 'MFX Type')], t);
    }
  }
});

test('the simulator ignores wrong headers; a part with its receive switches off gets its level all the same', () => {
  const sim = def.simulate(), rq = rq1(T.MODEL, 0x10, [0x10, 0, 8, 0], 0x53), w = dt1(T.MODEL, 0x10, [0x10, 0, 8, 1], [77]);
  assert.equal(sim.handle(Uint8Array.from(rq)).length, 1);
  for (const [why, m] of wrongHeaders(rq, T.MODEL)) assert.equal((sim.handle(Uint8Array.from(m)) ?? []).length, 0, why);
  const a = T.blockOf('reverb').address + 1, was = sim.mem.get(a);
  for (const [why, m] of wrongHeaders(w, T.MODEL)) { sim.handle(Uint8Array.from(m)); assert.equal(sim.mem.get(a), was, why); }
  sim.handle(Uint8Array.from(w)); assert.equal(sim.mem.get(a), 77);
  const d = S.init(); d[T.off('part', 2, 'Receive Volume Switch')] = 0; const p = T.blockOf('part', 2), m = T.write('setup', d, 16).map((x) => parse(x)).filter((x) => x.addr[2] === 0x22);
  assert.deepEqual([m.length, m[0].addr[3], [...m[0].data], m[1].data[0x1b], [...m[2].data]], [3, 0x1b, [1, 1], 1, [0, 1]]); assert.equal(p.n, 2);
});

test('dumps ask for every stored setup once; files go there and back; a setup is selected on the control channel', () => {
  assert.equal(def.fullDump.length, 34); const d = T.demo(6), y = Y.init(); y[6] = 1; const one = split(S.toSyx(d, ctx)), sys = split(Y.toSyx(y, ctx));
  assert.deepEqual([...S.fromSyx(one)], [...d]); assert.deepEqual([...Y.fromSyx(sys)], [...y]); assert.deepEqual([...S.fromSyx([...one, ...split(S.toSyx(T.demo(1), ctx))])], [...d]);
  for (const m of [...one, ...sys]) { assert.ok(def.recognise(m) && !sxDef.recognise(m)); assert.match(def.describe(m), /RD-300SX/); assert.ok([...m].slice(1, -1).every((v) => v < 128)); }
  const sim = def.simulate(), dump = [4, 5].flatMap((i) => def.fullDump[2 + i].bytes(ctx).flatMap((m) => sim.handle(Uint8Array.from(m)) ?? [])).map((m) => Uint8Array.from(m)); assert.equal(dump.length, 2 * T.expect('setup'));
  const items = def.libraryItems([...dump, ...sys]); assert.deepEqual(items.map((x) => [x.object, x.name]), [['setup', T.title(T.demo(4))], ['setup', T.title(T.demo(5))], ['system', '']]); assert.deepEqual([...S.fromSyx(items[1].msgs)], [...T.demo(5)]);
  assert.deepEqual(S.slots.recall(0, 11, { ...ctx, loaded: new Set(['system']), data: { system: Object.assign(Y.init(), { 4: 2 }) } }), [[0xb2, 0, 85], [0xb2, 32, 0], [0xc2, 11]]);
  assert.equal(hex(S.slots.recall(0, 11, ctx)[0]), '00 00 00 04');
});

test('values outside the ranges never leave the editor; translators are exact between two units', () => {
  for (const [o, k] of [[S, 'setup'], [Y, 'system']]) { const d = T.safe(k, o.init().map(() => 127)); for (const p of o.params) assert.ok(fits(p, d), `${p.key} ${p.label}`); }
  const d = T.demo(1); assert.deepEqual([...S.fromCommon(S.toCommon(d), S.init()).data], [...d]);
  const x = S.fromCommon({ kind: 'patch', name: 'Stage', osc: [{ wave: 'rom:Choir Aahs' }, { wave: 'rom:Soft Pad', level: 0.5 }], effects: { modulation: { type: 'Chorus', level: 1 } } }, S.init()).data;
  assert.equal(S.name(x), 'Choir Aahs + Soft Pad'); for (const p of S.params) assert.ok(fits(p, x), p.key);
  const p = par(S, 'Channel and program', 'Program Change Sent', 'x1'); assert.equal(p.options.length, 129); assert.equal(readParam(S.init(), p), 128);
});
