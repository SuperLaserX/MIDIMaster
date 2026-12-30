// Yamaha DTX-PRO / DTX-PROX (program 2.10): the editor's objects, messages, dumps and translator with its simulator. Its own program:
// yamaha-dtxpro-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test } from '../js/devices/defs/yamaha-dtxpro.js';
import * as P from '../js/devices/defs/yamaha-dtxpro-params.js';
import * as MAP from '../js/devices/defs/yamaha-dtxpro-map.js';
import * as FX from '../js/devices/defs/yamaha-dtxpro-fx.js';
import { zonesOf, padOf, PAD_NAMES, FIXED } from '../js/devices/defs/yamaha-dtxpro-labels.js';
import { toCommon, fromCommon } from '../js/devices/defs/yamaha-dtxpro-translate.js';
import { simulate, demoKit } from '../js/devices/defs/yamaha-dtxpro-sim.js';
import { readParam, writeShown, paramRange } from '../js/core/model/memmap.js';
import * as X from '../js/devices/defs/yamaha-dtxpro-files.js';
import { readList, QUESTIONS } from '../js/devices/defs/yamaha-dtxpro-ui.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';

const { F } = P, ctx = { deviceId: 0, channel: 9, data: {} }, object = (key) => def.objects.find((o) => o.key === key), same = (a, b) => assert.equal(Buffer.compare(Buffer.from(a), Buffer.from(b)), 0);
const shown = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) }), list = (m) => (Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]);
const unit = () => { const s = simulate(), send = (m) => list(m).flatMap((x) => s.handle(Uint8Array.from(x)) ?? []); return { s, send }; };
const apiOf = (u, c = { deviceId: 0, data: {} }) => ({ ctx: c, send: async (m) => { u.send(m); }, g: { client: { request: async (b, { match }) => { const r = u.send([b]).find((x) => match(null, Uint8Array.from(x))); if (!r) throw new Error('no reply'); return { raw: Uint8Array.from(r) }; } } } });

/** The simulator as the other end of a transfer. */
const ioOf = (u, change = (m) => m) => { const waiting = []; return { progress() {}, send: (b) => { for (const m of u.send([b]).map(change).filter(Boolean)) { const i = waiting.findIndex((w) => w.match(m)); if (i >= 0) waiting.splice(i, 1)[0].ok(Uint8Array.from(m)); } }, waitFor: (match) => new Promise((ok) => { waiting.push({ match, ok }); setTimeout(() => ok(null), 300).unref(); }) }; };
const wav = (rate, bits, sides, loop) => { const ch = sides.length, n = sides[0].length, k = bits / 8, b = new Uint8Array(44 + n * ch * k + (loop ? 68 : 0)), v = new DataView(b.buffer), put = (o, t) => [...t].forEach((c, i) => { b[o + i] = c.charCodeAt(0); }); put(0, 'RIFF'); v.setUint32(4, b.length - 8, true); put(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true); v.setUint32(24, rate, true); v.setUint32(28, rate * ch * k, true); v.setUint16(32, ch * k, true); v.setUint16(34, bits, true); put(36, 'data'); v.setUint32(40, n * ch * k, true); for (let i = 0; i < n; i++) sides.forEach((s, c) => { const o = 44 + (i * ch + c) * k, x = Math.round(s[i] * 2 ** (bits - 1)); if (bits === 16) v.setInt16(o, x, true); else if (bits === 24) { b[o] = x & 255; v.setInt16(o + 1, x >> 8, true); } else b[o] = x + 128; }); if (loop) { const o = 44 + n * ch * k; put(o, 'smpl'); v.setUint32(o + 4, 60, true); v.setUint32(o + 36, 1, true); v.setUint32(o + 52, loop[0], true); v.setUint32(o + 56, loop[1], true); } return b; };
const sine = (n, a = 0.5) => Array.from({ length: n }, (_, i) => a * Math.sin(i / 9));

test('DTX-PRO: every byte of every block has a control or a name; every control has a tab', () => {
  for (const o of def.objects) {
    const seen = new Set(o.params.flatMap((p) => Array.from({ length: p.size ?? 1 }, (_, i) => p.offset + i))), names = o.nameField?.length ?? 0;
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length); assert.ok(o.params.every((p) => o.sections.some((s) => s.key === p.section)), o.key);
    for (const b of F.KIND[o.key].blocks) for (const [off, , lo, hi] of b.rows) assert.ok((b.at === 0 && off >= 2 && off < 2 + names) || lo === hi || FIXED[b.base]?.includes(off.toString(16)) || seen.has(b.at + off), `${o.key} ${b.base}+${off.toString(16)}`);
  }
  assert.deepEqual(Object.fromEntries(def.objects.map((o) => [o.key, o.params.length])), { kit: 5183, trigger: 607, click: 44, now: 11, system: 632, training: 54 });
});

test('DTX-PRO: start values are inside their ranges and lists; texts come back as their values', () => {
  for (const o of def.objects) {
    const d = o.init(); same(P.keep(o.key, Uint8Array.from(d)), d);
    for (const p of o.params) {
      const q = shown(p, d); if (q.hidden) continue; const v = readParam(d, p), { min, max } = paramRange(q); assert.ok(q.options ? q.options.some(([x]) => x === v) : v >= min && v <= max, `${p.key} ${v}`);
      if (!q.options && q.format && !p.key.endsWith('100000_14')) for (const x of [min, min + max >> 1, max]) assert.equal(q.parse(q.format(x)), x, `${p.key} ${q.format(x)}`);
    }
  }
  FX.SETTINGS.forEach((_, i) => { const s = P.settingOf(i); assert.ok(s.label && s.min <= s.max); if (s.format) for (const x of [s.min, s.max]) assert.equal(s.format(s.parse(s.format(x))), s.format(x), `${s.label} ${x}`); });
  assert.deepEqual(PAD_NAMES.flatMap((_, i) => zonesOf(i)), MAP.ZONES.map((_, i) => i)); PAD_NAMES.forEach((_, i) => { for (const z of zonesOf(i)) assert.equal(padOf(z), i); });
});

test('DTX-PRO: messages: change, two-byte values, blocks, requests; what may go out', () => {
  const o = object('kit'), d = o.init(), p = o.params.find((q) => q.key === 'p2_130000_2'.replace('_2', '_02')); assert.ok(p); writeShown(d, p, 88, ctx);
  assert.deepEqual(Array.from(o.sendParam(p, 88, d, ctx)), [0xf0, 0x43, 0x10, 0x7f, 0x1d, 2, 0x13, 2, 2, 88, 0xf7]); assert.deepEqual(Array.from(F.ask(ctx, [0x10, 0, 0])), [0xf0, 0x43, 0x20, 0x7f, 0x1d, 2, 0x10, 0, 0, 0xf7]);
  assert.deepEqual(Array.from(_test.select.kit(70 + 105)), [0xf0, 0x43, 0x10, 0x7f, 0x1d, 2, 0x6e, 0, 2, 2, 5, 0xf7]); assert.deepEqual(_test.selected(_test.select.kit(175)), ['kit', 175]);
  const m = Array.from(F.toMessages('kit', ctx, d, null)[0]); assert.deepEqual(m.slice(0, 11), [0xf0, 0x43, 0, 0x7f, 0x1d, 0, 0x2c, 2, 0x10, 0, 0]); assert.equal(m.slice(7, -1).reduce((a, x) => a + x, 0) & 127, 0); same(o.fromSyx(o.toSyx(d, ctx).map((x) => Uint8Array.from(x))), d);
  assert.equal(def.skipOnSend(P.storeAs('kits', 3)), null); assert.equal(def.skipOnSend(P.askName('clicks', 3)), null); assert.ok(def.skipOnSend(P.app(3, 3, 4, 0, 1))); assert.ok(def.skipOnSend(P.app(2, 9))); assert.equal(def.skipOnSend(m), null); assert.equal(def.gapAfter(P.storeAs('kits', 3)), 1000);
  for (const x of def.objects) if (x.sendAll) assert.equal(x.sendAll.memory, ['system', 'training'].includes(x.key));
});

test('DTX-PRO: the settings of an effect follow its algorithm; the voice lists follow the category', () => {
  const o = object('kit'), d = o.init(), at = F.blockAt('kit', '1d0000').at, of = () => o.params.filter((p) => p.section === 'fx1' && /_(0[4-9a-f]|1[0-9a-f]|2[0-3])$/.test(p.key)).map((p) => shown(p, d)).filter((q) => !q.hidden).map((q) => q.label);
  const texts = FX.UNITS.effect.map((_, n) => { d[at + 2] = n; return of().join(); }); assert.ok(new Set(texts).size > 40); assert.ok(texts.some((t) => /Time/.test(t)));
  const voice = o.params.find((p) => p.key === 'z0_170000_11'); d[P.layerAt(0, 0) + 0x10] = 0; const kicks = shown(voice, d).options.length; d[P.layerAt(0, 0) + 0x10] = 12; assert.notEqual(shown(voice, d).options.length, kicks); assert.match(shown(voice, d).options[1][1], /^001 User voice/);
  writeShown(d, o.params.find((p) => p.key === 'z0_170000_10'), 3, ctx); assert.equal(d[P.layerAt(0, 0) + 0x11], 0);
});

test('DTX-PRO: the simulated unit: reading, sending, selecting, names and storing', async () => {
  const u = unit(), api = apiOf(u); assert.deepEqual(u.send([[0xf0, 0x7e, 0x7f, 6, 1, 0xf7]]).map((m) => Array.from(m)), [_test.IDENTITY]);
  for (const o of def.objects) { if (!o.sendAll) continue; const d = o.init(); if (o.name) o.setName(d, 'Mine'); u.send(o.sendAll.build(d, ctx)); same(await o.fetch(api), d); }
  const kit = object('kit'), d = await kit.slots.fetch(api, 1, 104); assert.equal(kit.name(d), 'Demo U105'); const was = u.s.state.edit.now.slice(2, 4); assert.equal(await kit.slots.fetchName(api, 1, 150), 'Demo U151'); assert.deepEqual(u.s.state.edit.now.slice(2, 4), was);
  kit.setName(d, 'Stored'); u.send(kit.slots.store(1, 9, ctx, d)); assert.equal(await kit.slots.fetchName(api, 1, 9), 'Stored'); same(u.s.state.kits[79], d); assert.equal(kit.slots.writable(0), false); assert.equal(kit.slots.names(0).length, 70);
  const click = object('click'), c = click.init(); click.setName(c, 'Tick'); u.send(click.slots.store(0, 29, ctx, c)); assert.equal(await click.slots.fetchName(api, 0, 29), 'Tick'); same(await click.slots.fetch(api, 0, 29), c);
});

test('DTX-PRO: after a setting that loads others, the editor reads those blocks again and nothing else', async () => {
  const u = unit(), api = apiOf(u), kit = object('kit'); u.s.state.voices[4] = 'MyClap'; const g = api.g; g.objectData = api.ctx.data; g.ctx = api.ctx; g.def = def; g.setObjectData = (k, d) => { g.objectData[k] = d; };
  g.objectData.kit = await kit.fetch(api); assert.equal(P.voiceList(12, api.ctx)[5][1], '005 MyClap');
  const p = kit.params.find((q) => q.key === 'p1_130000_01'), d = g.objectData.kit, v = d[p.offset] + 3; d[0x14] ^= 1; writeShown(d, p, v, api.ctx); u.send(kit.sendParam(p, v, d, api.ctx)); await new Promise((r) => setTimeout(r, 900));
  const now = g.objectData.kit; assert.notEqual(now, d); same(now.subarray(P.layerAt(3, 0), P.layerAt(3, 0) + 40), u.s.state.edit.kit.subarray(P.layerAt(3, 0), P.layerAt(3, 0) + 40)); assert.equal(now[0x14], d[0x14]);
});

test('DTX-PRO: a complete dump: its steps, its items, and back', () => {
  const u = unit(), steps = fullDumpSteps(def, ctx); assert.equal(steps.length, 305); assert.ok(steps.every((s) => s.entry));
  const take = (s) => { const got = []; for (const m of list(s.bytes(ctx))) { if (s.record?.(m)) got.push(Uint8Array.from(m)); for (const r of u.send([m])) if (s.accept(Uint8Array.from(r))) got.push(Uint8Array.from(r)); } return got; };
  const items = def.libraryItems(steps.filter((s, i) => i < 6 || i === 204 || i === 205 || i === 235).flatMap(take)).filter((i) => i.object);
  assert.ok(steps.some((s) => /without user waves/.test(s.group))); assert.deepEqual(items.map((i) => [i.object, i.label, i.name]), [['system', 'Settings', ''], ['training', 'Training', ''], ['trigger', 'Trigger setup', 'User'], ['click', 'Click set', 'Click 1'], ['kit', 'Current kit', 'Demo P001'], ['kit', 'Kit U001', 'Demo U001'], ['kit', 'Kit U200', 'Demo U200'], ['click', 'Click set 01', 'Click 1'], ['kit', 'Kit P001', 'Demo P001']]);
  for (const i of items) { assert.equal(object(i.object).fromSyx(i.msgs).length, F.KIND[i.object].size); assert.ok(i.msgs.every((m) => def.recognise(m))); }
});

test('DTX-PRO: a kit in the shared model and back', () => {
  const d = demoKit(3, 'Demo'), c = toCommon(d, ctx), kick = c.notes.find((n) => n.note === 36); assert.equal(c.kind, 'rhythm'); assert.ok(kick.name); same(fromCommon(c).data, d);
  const { extra, ...plain } = c, { data } = fromCommon(plain); assert.ok(extra); assert.equal(P.nameOf('kit')(data), 'Demo'); const back = toCommon(data, ctx).notes.find((n) => n.note === 36); assert.deepEqual([back.name, back.level > 0], [kick.name, true]);
  const far = fromCommon({ kind: 'rhythm', name: 'X', notes: Array.from({ length: 60 }, (_, i) => ({ note: 30 + i, level: 0.5 })) }); assert.ok(far.report.dropped.some((t) => /no pad/.test(t))); assert.ok(fromCommon({ kind: 'rhythm', notes: [] }).report.dropped.length);
});

test('DTX-PRO: waves as the unit keeps them: 16 bits, 44.1 kHz, steps of 16 samples, with their loop', async () => {
  const a = X.wavOf((await X.fitWave(wav(44100, 16, [sine(500)], [100, 399]))).bytes); assert.deepEqual([a.rate, a.channels, a.sound.length, a.loop], [44100, 1, 1024, [100, 399]]); same(a.sound.subarray(0, 1000), wav(44100, 16, [sine(500)]).subarray(44)); assert.ok(a.sound.subarray(1000).every((v) => !v));
  const b = await X.fitWave(wav(22050, 24, [sine(300), sine(300, 0.2)])), c = X.wavOf(b.bytes); assert.match(b.text, /44\.1 kHz/); assert.deepEqual([c.rate, c.channels, c.sound.length % 64], [44100, 2, 0]); assert.equal(X.wavOf((await X.fitWave(wav(44100, 16, [sine(5)]))).bytes).sound.length, 128);
  await assert.rejects(X.fitWave(new Uint8Array(100))); assert.equal(X.waveName('a/b:My snare drum 14 inch.wav'), 'a_b_My snare dru'); assert.equal(X.wavOf(wav(44100, 24, [sine(64)])), null);
});

test('DTX-PRO: waves with the simulated unit: both ways, a list, an old wave comes back, damaged parts are asked for again', async () => {
  const u = unit(), g = { ctx: { deviceId: 0, data: {} } }, one = (await X.fitWave(wav(44100, 16, [sine(9000)]))).bytes, two = (await X.fitWave(wav(44100, 16, [sine(800, 0.3), sine(800)]))).bytes; let list, got, n = 0;
  const io = ioOf(u, (m) => { const p = P.parseApp(m); if (p?.a === 2 && p.b === 8 && ++n === 2) { const x = Array.from(m); x[40] ^= 1; return x; } return m; });
  await X.session(io, async () => { await X.writeWave(io, 6, 0, one, 'KICKER'); await X.writeWave(io, 6, 3, two, 'KICK 2'); list = await readList(io, g); got = await X.readWave(io, 6, 0); });
  same(got, one); assert.deepEqual(list.waves.map((w) => [w.voice, w.layer, w.name, w.size, w.low, w.high]), [[6, 0, 'KICKER', one.length, 1, 127], [6, 3, 'KICK 2', two.length, 1, 127]]); assert.equal(P.voiceList(12, g.ctx)[7][1], '007 KICKER'); assert.equal(u.s.state.session, false);
  const refuse = ioOf(u, (m) => { const p = P.parseApp(m); if (p?.a === 1 && p.b === 5) u.s.state.refuse = 0; return m; }); u.s.state.refuse = 6; await assert.rejects(X.session(refuse, () => X.writeWave(refuse, 6, 0, two, 'BIG')), /no room.*old wave is in its place/); same(u.s.state.waves.get('6,0').bytes, one);
  await assert.rejects(X.session(ioOf({ send: () => [] }), async () => {}), /No answer/); await assert.rejects(X.session(ioOf(u, (m) => (P.parseApp(m)?.b === 2 ? P.app(0, 2, 0) : m)), async () => {}), /busy/);
});

test('DTX-PRO: files of the unit: read, looked into, written; kits go to the library; what goes out only from the Files page', async () => {
  const u = unit(), io = ioOf(u); let all, kit, trig; await X.session(io, async () => { all = await X.readBin(io, X.ALL); kit = await X.readBin(io, X.ONE_KIT, 9); trig = await X.readBin(io, X.TRIGGER); });
  const f = X.readFile(all); assert.deepEqual([f.kind, f.kits.length, f.clicks.length, f.triggers.length], [X.ALL, 200, 30, 1]); same(f.kits[199].data, u.s.state.kits[269]); same(X.readFile(kit).kits[0].data, u.s.state.kits[79]);
  await X.session(io, async () => { await X.writeBin(io, X.ONE_KIT, 150, kit, 'One'); await X.writeBin(io, X.TRIGGER, 0, trig, 'T'); }); same(u.s.state.kits[220], u.s.state.kits[79]); same(u.s.state.userTrigger, X.readFile(trig).triggers[0].data);
  const t = P.setName('trigger')(P.init('trigger'), 'Mine'); await X.session(io, () => X.storeTrigger(io, t)); same(u.s.state.userTrigger, t);
  const e = def.files[0]; assert.equal(e.identify(kit).name, 'Demo U010'); assert.equal(e.patches(all).length, 200); assert.equal(e.identify(new Uint8Array(200)), null); assert.throws(() => X.readFile(kit.slice(0, 3000)), /damaged/); const old = Uint8Array.from(kit); old[8] = 1; assert.throws(() => X.readFile(old), /another version/);
  for (const k of [X.ALL, X.ALL_KITS, X.TRIGGER]) assert.match(QUESTIONS[k], /replaces/); assert.match(def.skipOnSend(P.app(2, 7, 0, 0)), /Files page/); for (const b of [2, 3, 4]) assert.match(def.skipOnSend(P.app(3, b, 0, 0, 1, 127)), /does not send/);
  const d = P.init('kit'); d.set([12, 7], P.layerAt(0, 0) + 0x10); d.set([12, 100], P.layerAt(32, 3) + 0x10); assert.deepEqual(X.voicesOf(d), [7, 100]);
});
