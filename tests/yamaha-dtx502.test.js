// Yamaha DTX502 (operating system 1.30): the editor's objects, messages, dumps, translator, transfers and files with its simulator. Its own OS:
// yamaha-dtx502-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test } from '../js/devices/defs/yamaha-dtx502.js';
import * as P from '../js/devices/defs/yamaha-dtx502-params.js';
import * as X from '../js/devices/defs/yamaha-dtx502-files.js';
import * as UI from '../js/devices/defs/yamaha-dtx502-ui.js';
import { SOURCES, INPUTS, sourcesOf, inputOf } from '../js/devices/defs/yamaha-dtx502-labels.js';
import { toCommon, fromCommon } from '../js/devices/defs/yamaha-dtx502-translate.js';
import { simulate, demoKit } from '../js/devices/defs/yamaha-dtx502-sim.js';
import { readParam, writeShown, paramRange } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';

const { F } = P, ctx = { deviceId: 0, channel: 9, data: {} }, object = (key) => def.objects.find((o) => o.key === key), same = (a, b) => assert.equal(Buffer.compare(Buffer.from(a), Buffer.from(b)), 0);
const shown = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) }), list = (m) => (Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]);
const unit = () => { const s = simulate(), send = (m) => list(m).flatMap((x) => s.handle(Uint8Array.from(x)) ?? []); return { s, send }; };
const apiOf = (u, c = { deviceId: 0, data: {} }) => ({ ctx: c, send: async (m) => { u.send(m); }, g: { client: { request: async (b, { match }) => { const r = u.send([b]).find((x) => match(null, Uint8Array.from(x))); if (!r) throw new Error('no reply'); return { raw: Uint8Array.from(r) }; } } } });
/** The simulator as the other end of a transfer. */
const ioOf = (u) => { const waiting = []; return { progress() {}, send: (b) => { for (const m of u.send([b])) { const i = waiting.findIndex((w) => w.match(m)); if (i >= 0) waiting.splice(i, 1)[0].ok(Uint8Array.from(m)); } }, waitFor: (match) => new Promise((ok) => { waiting.push({ match, ok }); setTimeout(() => ok(null), 300).unref(); }) }; };

test('DTX502: every byte of every block has a control or a name', () => {
  for (const o of def.objects) {
    const seen = new Set(o.params.flatMap((p) => Array.from({ length: p.size ?? 1 }, (_, i) => p.offset + i))), names = o.nameField?.length ?? 0;
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length); assert.ok(o.params.every((p) => o.sections.some((s) => s.key === p.section)), o.key);
    for (const b of F.KIND[o.key].blocks) for (const [off, , lo, hi] of b.rows) if (b.base !== '780000') assert.ok((b.at === 0 && off < names) || lo === hi || seen.has(b.at + off), `${o.key} ${b.base}+${off.toString(16)}`);
  }
  assert.deepEqual(Object.fromEntries(def.objects.map((o) => [o.key, o.params.length])), { kit: 1138, trigger: 289, click: 23, now: 36, songs: 101, system: 218, effects: 63 });
});

test('DTX502: start values are inside their ranges and lists; pads and zones fit each other', () => {
  for (const o of def.objects) { const d = o.init(); same(P.keep(o.key, Uint8Array.from(d)), d); for (const p of o.params) { const q = shown(p, d); if (q.hidden) continue; const v = readParam(d, p), { min, max } = paramRange(q); assert.ok(q.options ? q.options.some(([x]) => x === v) : v >= min && v <= max, `${p.key} ${v}`); } }
  INPUTS.forEach((_, i) => { for (const s of sourcesOf(i)) assert.equal(inputOf(s), i); }); assert.deepEqual(INPUTS.flatMap((_, i) => sourcesOf(i)), SOURCES.map((_, i) => i).filter((i) => inputOf(i) >= 0)); assert.equal(INPUTS.flatMap((_, i) => sourcesOf(i)).length, 29);
});

test('DTX502: messages: change, block, request, the checksum without the count; waiting times; what asks for the memory', () => {
  const o = object('kit'), d = o.init(), p = o.params.find((q) => q.key === 'v0_170000_02'); writeShown(d, p, 88, ctx);
  assert.deepEqual(o.sendParam(p, 88, d, ctx), [0xf0, 0x43, 0x10, 0x7f, 0x18, 0x17, 0, 2, 88, 0xf7]); assert.deepEqual(F.ask(ctx, [0x10, 0, 0]), [0xf0, 0x43, 0x20, 0x7f, 0x18, 0x10, 0, 0, 0xf7]);
  const m = Array.from(F.toMessages('kit', ctx, d, null)[0]); assert.equal(m.slice(7, -1).reduce((a, x) => a + x, 0) & 127, 0); same(o.fromSyx(o.toSyx(d, ctx).map((x) => Uint8Array.from(x))), d);
  assert.equal(def.gapAfter(_test.KEEP), 8000); assert.equal(def.gapAfter(_test.select.kit(3)), 100); assert.equal(def.gapAfter(m), 0); assert.ok(def.skipOnSend(X.message(2, 3))); assert.equal(def.skipOnSend(m), null);
  for (const x of def.objects) if (x.sendAll) assert.equal(x.sendAll.memory, x.key === 'system');
  assert.deepEqual(P.nameChanges('click')(P.setName('click')(P.init('click'), 'ABCDEFG'), ctx, null).length, 6);
});

test('DTX502: a type of pad brings its values, one with two cables also those of the second input, which comes back after it', () => {
  const t = object('trigger'), d = t.init(), type = t.params.find((p) => p.key === 't2_210000_00'), at = (i) => F.blockAt('trigger', '210000', i).at, set = (v) => writeShown(d, type, v, ctx);
  d[at(10)] = 21; set(40); assert.deepEqual([d[at(2)], d[at(10)], d[at(10) + 0x17], d[at(2) + 0x16]], [40, 47, 21, 70]); set(37); assert.equal(d[at(10)], 38); set(6); assert.deepEqual([d[at(2)], d[at(10)]], [6, 21]);
});

test('DTX502: the simulated unit: reading, sending, selecting and storing; voice sets and click sounds load their voices', async () => {
  const u = unit(), api = apiOf(u); assert.deepEqual(u.send([[0xf0, 0x7e, 0x7f, 6, 1, 0xf7]]).map((m) => Array.from(m)), [_test.IDENTITY]);
  for (const o of def.objects) { if (!o.sendAll) continue; const d = o.init(); if (o.name) o.setName(d, 'Mine'); u.send(o.sendAll.build(d, ctx)); same(await o.fetch(api), d); }
  const kit = object('kit'), d = await kit.slots.fetch(api, 1, 4); assert.equal(kit.name(d), 'Demo User 55'); kit.setName(d, 'Stored'); u.send(kit.slots.store(1, 9, ctx, d)); assert.equal(await kit.slots.fetchName(api, 1, 9), 'Stored'); assert.equal(u.s.state.saved, 1); assert.equal(kit.slots.writable(0), false);
  const set = kit.params.find((p) => p.key === 'i0_150000_01'); writeShown(d, set, 5, ctx); u.send(kit.sendParam(set, 5, d, ctx)); assert.notEqual(Buffer.compare(Buffer.from(await kit.fetch(api)), Buffer.from(d)), 0);
  const trigger = object('trigger'); await trigger.slots.fetch(api, 0, 4); assert.equal(u.s.state.edit.now[3], 30); assert.equal(trigger.slots.slotLabel(1, 0), '18');
  assert.deepEqual([[1, 0x41], [3, 0x7e], [4, 0x19]].flatMap(([i, v]) => u.send([F.ask(ctx, [0x10, 0, 0]).map((x, k) => (k === i ? v : x))])), []);
});

test('DTX502: the names of the waves and songs of the unit come into the lists', async () => {
  const u = unit(), c = { deviceId: 0, data: {} }; u.s.state.waves.set(2, { name: '03CLAP.WAV', bytes: new Uint8Array(9) }); u.s.state.songs.set(61, { name: '062Groove.MID', bytes: new Uint8Array(9) });
  await object('kit').fetch(apiOf(u, c)); assert.equal(P.waveText(3, c), '03 CLAP'); assert.equal(P.songText(61, c), '62 Groove'); assert.equal(P.waveText(4, c), '04 wave'); assert.equal(P.songText(60, c), '61 User 1'); assert.equal(P.voiceList(7, c)[3][1], '03 CLAP');
});

test('DTX502: a complete dump: its steps, its items, and back', () => {
  const u = unit(), steps = fullDumpSteps(def, ctx); assert.equal(steps.length, 152); assert.ok(steps.every((s) => s.entry));
  const take = (s) => { const got = []; for (const m of list(s.bytes(ctx))) { if (s.record?.(m)) got.push(Uint8Array.from(m)); for (const r of u.send([m])) if (s.accept(Uint8Array.from(r))) got.push(Uint8Array.from(r)); } return got; };
  const items = def.libraryItems(steps.filter((s, i) => i < 7 || i === 56 || i === 72 || i === 102).flatMap(take)).filter((i) => i.object);
  assert.deepEqual(items.map((i) => [i.object, i.label, i.name]), [['system', 'Settings', ''], ['songs', 'Song loops', ''], ['effects', 'Effects', ''], ['trigger', 'Trigger setup', 'DTX522K'], ['click', 'Click set', 'User'], ['kit', 'Current kit', 'Demo 01'], ['kit', 'Kit 51', 'Demo User 51'], ['trigger', 'Trigger setup 18', 'UserTrig'], ['click', 'Click set 01', 'User'], ['kit', 'Kit 01', 'Demo 01']]);
  for (const i of items) { assert.equal(object(i.object).fromSyx(i.msgs).length, F.KIND[i.object].size); assert.ok(i.msgs.every((m) => def.recognise(m))); }
});

test('DTX502: a kit in the shared model and back', () => {
  const d = demoKit(3, 'Demo'), c = toCommon(d, ctx), kick = c.notes.find((n) => n.note === 36); assert.equal(c.kind, 'rhythm'); assert.ok(kick.name); same(fromCommon(c).data, d);
  const { extra, ...plain } = c, { data } = fromCommon(plain); assert.ok(extra); assert.equal(P.nameOf('kit')(data), 'Demo'); const back = toCommon(data, ctx).notes.find((n) => n.note === 36); assert.deepEqual([back.name, back.level > 0], [kick.name, true]);
  const far = fromCommon({ kind: 'rhythm', name: 'X', notes: Array.from({ length: 40 }, (_, i) => ({ note: 30 + i, level: 0.5 })) }); assert.ok(far.report.dropped.some((t) => /no pad/.test(t))); assert.ok(fromCommon({ kind: 'rhythm', notes: [] }).report.dropped.length);
});

test('DTX502: packing and packets; a damaged packet is not taken', () => {
  const d = Uint8Array.from({ length: 1000 }, (_, i) => i * 7 & 255); same(X.unpack(X.pack(d)), d); assert.ok(X.pack(d).every((v) => v < 128));
  const p = X.packet(2, 130, d), m = X.parse(p), r = X.parsePacket(m); assert.equal(r.no, 2); same(r.data, d); p[20] ^= 1; assert.equal(X.parsePacket(X.parse(p)), null);
});

const sine = (n, f = 0.1) => Float32Array.from({ length: n }, (_, i) => Math.sin(i * f) * 0.5);
const wav = (rate, bits, sides, loop) => {
  const w = bits / 8, ch = sides.length, n = sides[0].length, data = n * ch * w, b = new Uint8Array(44 + data + (loop ? 68 : 0)), v = new DataView(b.buffer), put = (o, t) => [...t].forEach((c, i) => { b[o + i] = c.charCodeAt(0); });
  put(0, 'RIFF'); v.setUint32(4, b.length - 8, true); put(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true); v.setUint32(24, rate, true); v.setUint32(28, rate * ch * w, true); v.setUint16(32, ch * w, true); v.setUint16(34, bits, true); put(36, 'data'); v.setUint32(40, data, true);
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { const x = Math.round(sides[c][i] * 2 ** (bits - 1)) + (bits === 8 ? 128 : 0); for (let k = 0; k < w; k++) b[44 + (i * ch + c) * w + k] = x >> (8 * k) & 255; }
  if (loop) { const o = 44 + data; put(o, 'smpl'); v.setUint32(o + 4, 60, true); v.setUint32(o + 36, 1, true); v.setUint32(o + 52, loop[0], true); v.setUint32(o + 56, loop[1], true); }
  return b;
};

test('DTX502: waves: one that fits goes as it is; others become 16 bit at 44.1 kHz, with their loop', async () => {
  const fits = wav(44100, 16, [sine(500)]), a = await X.toWave(fits); assert.ok(a.same); assert.equal(a.bytes, fits);
  const b = await X.toWave(wav(22050, 8, [sine(500), sine(500, 0.2)], [100, 399])); assert.ok(!b.same && X.takesWav(b.bytes)); const v = new DataView(b.bytes.buffer), at = 44 + v.getUint32(40, true); assert.ok(Math.abs(v.getUint32(40, true) / 4 - 1000) < 3); assert.deepEqual([v.getUint32(at + 52, true), v.getUint32(at + 56, true)], [200, 799]);
  const c = await X.toWave(wav(44100, 24, [sine(300)])); assert.ok(X.takesWav(c.bytes)); assert.match(c.text, /16-bit/); const s = new DataView(c.bytes.buffer); for (let i = 0; i < 300; i++) assert.ok(Math.abs(s.getInt16(44 + 2 * i, true) - Math.sin(i * 0.1) * 16384) < 2);
  await assert.rejects(X.toWave(new Uint8Array(100))); assert.equal(X.fileName('a/b:c.long.wav', '.WAV'), 'a_b_c.long.WAV'); assert.throws(() => X.checkMidi(Uint8Array.from([1, 2, 3])));
});

test('DTX502: transfers with the simulated unit: waves, songs, a kit both ways; a place in use is not written; a damaged answer stops', async () => {
  const u = unit(), io = ioOf(u), w = wav(44100, 16, [sine(3000)]), d = P.setName('kit')(P.init('kit'), 'File kit'); d.set([7, 3], P.layerAt(1, 0)); let list1, kit;
  await X.session(io, async () => { await X.writeWave(io, 0, w, 'ONE.WAV'); await assert.rejects(X.writeWave(io, 0, w, 'TWO.WAV'), /in use/); await X.writeKit(io, 60, X.kitFile(d)); kit = await X.readKit(io, 60); list1 = await UI.readList(io, { ctx: { deviceId: 0, data: {} } }); });
  same(u.s.state.waves.get(0).bytes, w); assert.deepEqual(list1.waves.map((x) => [x.no, X.plainName(x.name)]), [[0, 'ONE']]); assert.equal(list1.room.waves, 19); same(X.readFile(kit).kits[0].data, d); assert.equal(X.readFile(kit).kits[0].no, 60); assert.equal(u.s.state.saved, 1);
  assert.equal(X.missing(X.readFile(kit)).text, 'wave 3'); await assert.rejects(X.session(ioOf({ send: () => [] }), async () => {}), /No answer/);
});

test('DTX502: files: kit files are known by their mark, their kit goes to the library; others are refused', () => {
  const d = P.setName('kit')(P.init('kit'), 'A kit'), b = X.kitFile(d, 70), f = def.files[0]; assert.equal(X.kindOf(b), 'kit'); same(X.readFile(b).kits[0].data, d); assert.equal(f.identify(b).name, 'A kit'); same(f.patches(b)[0].data, d); assert.equal(f.identify(new Uint8Array(50)), null);
  assert.throws(() => X.readFile(b.subarray(0, 900))); assert.throws(() => X.readFile(new Uint8Array(50))); const e = X.putObject(X.readFile(b), 'kit', X.readFile(b).kits[0], P.setName('kit')(d, 'Other')); assert.equal(P.nameOf('kit')(e.kits[0].data), 'Other'); same(X.fromRecord('trigger', X.toRecord('trigger', P.init('trigger'))), P.init('trigger'));
});
