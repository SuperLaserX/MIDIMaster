// The Line 6 M13 editor (js/devices/defs/line6-m13.js): messages, every control, texts of the display, storing, setup, files, translator, against the simulator.
// The unit's own program runs in line6-m13-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { M, parse, parseIdentity, objectsIn, sceneName } from '../js/devices/defs/line6-m13.js';
import { PARAMS, SETUP_PARAMS, SIZE, clean, initScene, initSetup, nameOf, scaleOf, slotAt, unitAt, putModel, noteTime, noteSpeed } from '../js/devices/defs/line6-m13-params.js';
import { MODELS, FREE, BASE, KINDS } from '../js/devices/defs/line6-m13-data.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';

const same = (a, b, t) => assert.deepEqual(Array.from(a), Array.from(b), t), by = (key) => PARAMS.find((p) => p.key === key), view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p), msg = (...b) => Uint8Array.from([0xf0, 0, 1, 0x0c, 0x0e, ...b, 0xf7]);
const text = (d, key) => { const p = view(by(key), d); return formatParam(p, readParam(d, p)); }, SHOWN = JSON.parse(fs.readFileSync(new URL('./helpers/line6-m13-shown.json', import.meta.url)));
function open(change = (r) => r) {
  const sim = M.def.simulate(), toasts = [], entries = [], sent = [], ctx = { channel: 3, names: {}, loaded: new Set() }, u = { sim, toasts, entries, sent, ctx }; u.send = (m) => { sent.push(Array.from(m)); return sim.handle(Uint8Array.from(m)); };
  const g = { ctx, connected: true, entry: { id: 'line6-m13' }, objectData: {}, host: { library: { put: async (e) => { entries.push(e); } } },
    client: { sendNow: (m) => { u.send(m); }, send: async (m) => { u.send(m); }, request: async (m, { match, collect, complete }) => { const got = []; for (const raw of change(u.send(m))) { if (collect?.(null, raw)) { got.push({ raw }); if (complete?.(got)) return { messages: got, complete: true }; } else if (match(null, raw)) return { raw }; } throw new Error('No reply'); } } };
  u.g = g; u.api = { g, ctx, toast: (t) => toasts.push(t), confirm: async () => true }; M.unit.who = null; M.unit.undo = []; return u;
}

test('messages: a scene in 16 parts, its check, requests, identity', () => {
  const d = initScene('Lead'), ms = M.storeMessages(3, 11, d); assert.equal(ms.length, 16); assert.ok(ms.every((m) => m.length === 157 && m.slice(1, -1).every((v) => v < 128))); const [o] = objectsIn(ms).objects; assert.deepEqual([o.type, o.folder, o.scene], [3, 3, 11]); same(o.data, M.bare(clean(d)));
  for (const at of [9, 80, 150]) { const bad = ms.map((m) => m.slice()); bad[5][at] ^= 1; assert.equal(objectsIn(bad).objects.length, 0); } assert.equal(objectsIn(ms.slice(1)).objects.length, 0); assert.equal(objectsIn([...ms.slice(0, 5), ...ms]).objects.length, 1); assert.equal(objectsIn(ms.filter((_, i) => i !== 9)).objects.length, 0);
  same(M.request(9, 4), msg(0, 9, 4)); assert.throws(() => M.storeMessages(4, 0, d)); assert.throws(() => M.storeMessages(0, 12, d)); assert.equal(M.setupMessages(initSetup()).length, 4);
  assert.equal(parseIdentity(Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 2, 0, 1, 0x0c, 0x0e, 0x40, 0, 0, 0x30, 0x32, 0x30, 0x34, 0xf7])).version, '0204'); assert.equal(parseIdentity(Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 2, 0, 1, 0x0c, 3, 0x40, 0, 0, 0x30, 0x32, 0x30, 0x34, 0xf7])), null); assert.deepEqual([0, 2, 11].map(sceneName), ['1C', '1A', '4A']);
});

test('messages of an update, tests, unknown places and damaged ones never go out', () => {
  for (const op of [3, 0x20, 0x21, 0x58, 0x59, 0x5a, 0x5b, 0x5c, 0x5d, 0x5e, 0x7f]) assert.match(M.refused(msg(op, 0, 0)), /never sends/, op.toString(16)); assert.match(M.refused(msg(0, 0x21)), /never sends/);
  const far = (type, f, i) => M.refused(M.objectMessages(type, f, i, initScene())[0]); assert.match(far(3, 4, 0), /place/); assert.match(far(3, 0, 12), /place/); assert.match(far(2, 0, 0), /place/); assert.equal(far(3, 3, 11), null); assert.equal(far(6, 0, 0), null);
  const m = M.editMessages(initScene())[2]; m[40] ^= 1; assert.match(M.refused(m), /damaged/); assert.deepEqual(M.tidySend([msg(0x5a, 1, 2), ...M.objectMessages(3, 7, 0, initScene()), M.answer(1)]), []);
});

test('the display texts of the unit: every way that it shows a value, 201 values each', () => {
  const T = Object.fromEntries(Object.entries(SHOWN).map(([k, v]) => [k, typeof v === 'string' ? SHOWN[v] : v])), shows = new Set([...MODELS.values()].flatMap((m) => m.sets.map((x) => x.show))); for (const s of shows) if (![2, 159, 136, 137, 144].includes(s)) assert.ok(T[s], `${s}`);
  for (const [k, rows] of Object.entries(T)) {
    const sc = scaleOf(Number(k)); let off = 0;
    for (let n = 0; n <= 200; n++) {
      const x = sc.get(Math.fround(n / 200)); if (sc.options) { const i = rows.findLastIndex((r) => r[0] <= n); if (i < sc.options.length) assert.equal(x, i, `${k} ${n}`); continue; }
      const want = Array.isArray(rows[n]) ? rows[n][0] * 100 + rows[n][1] : rows[n], mine = sc.bipolar ? Math.abs(x) % 10 : x; if (mine !== want) { off++; assert.ok(Math.abs(mine - want) <= 1 || Math.abs(mine - want) === 9, `${k} ${n}: ${mine} ${want}`); }
    }
    assert.ok(off <= 6, `${k}: ${off} last digits`); for (const x of sc.options ? sc.options.map((o) => o[0]) : Array.from({ length: sc.max - sc.min + 1 }, (_, i) => sc.min + i)) assert.equal(sc.get(sc.put(x)), x, `${k} ${x}`);
  }
});

test('all models: names, no two settings on one knob, every control takes its ends and is still a valid scene', () => {
  assert.equal(MODELS.size, 126); assert.equal(FREE.size, 17); assert.equal(by('f1amodel').options.length, 109); assert.equal(new Set(PARAMS.map((p) => p.key)).size, PARAMS.length); assert.ok([...MODELS.values()].every((m) => KINDS[m.kind] && new Set(m.sets.map((x) => x.knob)).size === m.sets.length && m.sets.every((x) => x.knob > 0 && x.knob < 6)));
  for (const [id, name] of by('f1amodel').options) {
    const d = initScene(); d[unitAt(2) + 2] = 1; writeParam(d, by('f3bmodel'), id); assert.equal(readParam(d, by('f3bmodel')), id); same(clean(d), d, name);
    for (const q of PARAMS.filter((p) => p.group === 'Effect 3B' && !p.key.endsWith('model'))) { const p = view(q, d); if (p.hidden) continue; for (const v of p.options ? p.options.map((o) => o[0]) : [p.min, p.max, (p.min + p.max) >> 1]) { writeParam(d, p, v); assert.equal(readParam(d, view(q, d)), v, `${name} ${p.label} ${v}`); same(clean(d), d); } }
  }
});

test('a pedal: two values; without one a knob sets both', () => {
  const d = initScene(); writeParam(d, by('f3amodel'), 0x20011); assert.ok(view(by('f3adown2'), d).hidden); writeParam(d, by('f3aknob2'), 300); writeParam(d, by('f3pedal'), 2); assert.equal(text(d, 'f3adown2'), '30.0%'); assert.equal(view(by('f3adown2'), d).label, 'Feedback, pedal down'); writeParam(d, by('f3aknob2'), 700); assert.equal(text(d, 'f3adown2'), '30.0%'); writeParam(d, by('f3adown2'), 900); assert.deepEqual([text(d, 'f3aknob2'), text(d, 'f3adown2')], ['70.0%', '90.0%']);
});

test('tempo notes, the two kinds of speed, typed values', () => {
  const d = initScene(); writeParam(d, by('tempo'), 1200); writeParam(d, by('f3bnote1'), 6); assert.equal(text(d, 'f3bknob1'), '500 ms'); writeParam(d, by('tempo'), 1000); assert.equal(text(d, 'f3bknob1'), '600 ms'); writeParam(d, by('f3bknob1'), 400); assert.equal(readParam(d, by('f3bnote1')), 0); assert.equal(text(d, 'f3bknob1'), '400 ms');
  writeParam(d, by('f2cnote1'), 9); assert.equal(text(d, 'f2cknob1'), '3.33 Hz'); writeParam(d, by('f2cspeed'), 1); assert.equal(text(d, 'f2cknob1').slice(-1), '%'); assert.ok(view(by('f2cnote1'), d).hidden); assert.equal(readParam(d, by('f2cmodel')), 0x30020); assert.ok(BASE.size === 17); writeParam(d, by('f2cspeed'), 0); assert.equal(text(d, 'f2cknob1').slice(-2), 'Hz');
  writeParam(d, by('f3amodel'), 0x20013); assert.deepEqual(['f3anote1', 'f3anote2'].map((k) => view(by(k), d).label), ['Left time note', 'Right time note']); writeParam(d, by('f3anote2'), 6); assert.equal(text(d, 'f3aknob3'), '600 ms'); assert.equal(noteTime(500, 1), noteTime(1000, 3)); assert.ok(noteSpeed(500, 19) <= 1);
  const type = (key, s) => { const p = view(by(key), d); writeParam(d, p, p.parse(s)); return text(d, key); }; assert.equal(type('f3aknob1', '1.5 s'), '1500 ms'); assert.equal(type('tempo', '96.5'), '96.5 BPM'); assert.equal(type('gate', '-40'), '-40 dB'); assert.equal(type('gate', 'off'), 'Off'); assert.equal(type('f2cknob1', '4.25'), '4.25 Hz');
  writeParam(d, by('f1amodel'), 0xc0004); assert.equal(type('f1aknob1', '-3.5'), '-3.5 dB'); writeParam(d, by('f1amodel'), 0x90003); assert.deepEqual([1, 3, 4].map((k) => view(by(`f1aknob${k}`), d).options.length), [8, 12, 17]);
});

test('a damaged scene becomes one that the unit can play', () => {
  for (const fill of [255, 0, 0x7f, 1]) { const c = clean(new Uint8Array(SIZE).fill(fill)); same(clean(c), c); assert.equal(readParam(c, by('f1amodel')), 0x0000e); } const d = initScene(); d.fill(0xff, slotAt(1, 1) + 12, slotAt(1, 1) + 24); same(clean(clean(d)), clean(d)); for (const p of PARAMS) assert.ok(Number.isFinite(readParam(clean(d), view(p, clean(d)))), p.key);
});

test('read, live, load, store with a backup, Put back', async () => {
  const u = open(), SL = M.sceneObject.slots; same(await M.sceneObject.fetch(u.api), u.sim.state.edit); const names = []; await SL.scanBank(u.api, 2, (i, t) => { names[i] = t; }); assert.equal(names.length, 12); assert.equal(names[0], 'Demo 3-1C'); same(await SL.fetch(u.api, 1, 4), u.sim.state.scenes[16]);
  const d = initScene('Solo'), live = M.sceneObject.sendParam(by('tempo'), 0, d, u.ctx); assert.equal(live.sendKey, 'scene:edit'); live.forEach(u.send); same(u.sim.state.edit, M.bare(clean(d))); const was = u.sim.state.scenes[30].slice(), ms = SL.store(2, 6, u.ctx, d); assert.equal(await M.def.beforeWrite(u.api, ms), true); assert.equal(u.entries.length, 1); ms.forEach(u.send);
  assert.equal(await SL.stored(u.api, 2, 6, d), true); same(u.sim.state.scenes[30], M.bare(clean(d))); assert.match(SL.storeQuestion(2, 6, u.ctx, d), /folder 3, scene 3C/); assert.equal(await M.putBack.run(u.api), true); same(u.sim.state.scenes[30], was); assert.match(u.toasts.at(-1), /undone/);
  same(await SL.play(u.api, 2, 6), was); u.sim.state.setup[0x105] = 5; await M.readSetup(u.api); assert.deepEqual(SL.recall(3, 11, u.ctx).map((m) => Array.from(m)), [[0xc5, 47]]);
  ms.forEach(u.send); u.sim.state.scenes[30] = was.slice(); assert.deepEqual(await M.def.afterSend(u.api, ms), { lost: [], unread: [] }); same(u.sim.state.scenes[30], M.bare(clean(d)), 'a lost one is sent again');
});

test('a part that does not come: read once more, then a plain text', async () => {
  let n = 0; const u = open((r) => (r.length === 16 && n++ === 0 ? r.filter((_, i) => i !== 4) : r)); same(await M.readOne(u.api, 0, 3), u.sim.state.scenes[3]); const v = open((r) => (r.length > 16 ? r.slice(0, 40) : r)); await assert.rejects(M.readFolder(v.api, 0), /Only 2 of 12 scenes came/); const w = open(() => []); await assert.rejects(M.sceneObject.fetch(w.api), /No answer/);
});

test('the setup: written with the folder and scene of the unit, and the scene that plays stays', async () => {
  const u = open(), s = await M.setupObject.fetch(u.api), d = initScene('Not stored'); u.sim.state.setup[0x101] = 7; M.whole(d).forEach(u.send); for (const p of SETUP_PARAMS) { const v = view(p, s); if (!v.hidden) writeParam(s, p, v.options ? v.options.at(-1)[0] : v.max); }
  u.api.data = s; assert.equal(await M.writeSetup.run(u.api), true); assert.equal(u.sim.state.setup[0x101], 7); assert.equal(nameOf(u.sim.state.edit), 'Not stored'); for (const p of SETUP_PARAMS) assert.equal(readParam(u.sim.state.setup, view(p, s)), readParam(s, view(p, s)), p.key); same(M.setupObject.fromSyx(M.setupObject.toSyx(s)).slice(0x100), s.slice(0x100));
});

test('Audition: refused with Auto Save and before the setup was read, sent with Manual Save, and then nothing is stored', async () => {
  const { auditionRefusal, auditionPatch } = await import('../js/devices/generic/sendto.js'), { patchFromObject } = await import('../js/devices/patches.js'), { getDevice } = await import('../js/devices/registry.js'), { MainLibrary, MemoryFolder, KvStore } = await import('../js/core/mainlib/store.js'), entry = getDevice('line6-m13');
  const u = open(), g = { ...u.g, entry, def: M.def, loadedKeys: new Set(), slotNames: {}, emit() {}, nav() {}, setSlotName() {}, setBusy() {}, error: (e) => { throw e; }, host: { settings: { value: { midi: { bytesPerSecond: 3125 } } } }, setObjectData(k, d) { g.objectData[k] = Uint8Array.from(d); } };
  const lib = await new MainLibrary(new KvStore(null), { pickFolder: async () => new MemoryFolder() }).load(); await lib.addPatches(await lib.createSub('Scenes'), [patchFromObject(entry, M.def, M.sceneObject, initScene('Tried'))]); const [row] = await lib.allRows();
  const plays = () => nameOf(u.sim.state.edit), tryIt = async () => { u.sent.length = 0; const r = await auditionPatch(g, lib, row); return [r.ok, r.code, u.sent.length]; };
  M.unit.setup = null; assert.equal(M.sceneObject.sendAll.memory, true); assert.deepEqual(await tryIt(), [false, 'memory', 0], 'not read');
  const why = () => auditionRefusal(g, M.sceneObject)?.why; assert.match(why(), /^The setup is not read yet/);
  u.sim.state.setup[0x103] = 1; await M.sceneObject.fetch(u.api); assert.deepEqual(await tryIt(), [false, 'memory', 0], 'Auto Save'); assert.match(why(), /^Auto Save is on: a tried sound would be stored\. Set Saving to Manual Save/); assert.match(M.sceneObject.note(u.ctx), /Audition needs Manual Save/); assert.equal(M.sceneObject.sendAll.question, undefined, 'Send does not ask'); assert.equal(M.sceneObject.sendAll.build(initScene()).length, 16);
  const s = await M.readSetup(u.api); s[0x103] = 0; u.api.data = s; assert.equal(await M.writeSetup.run(u.api), true); const before = u.sim.state.scenes.map((d) => d.slice()); assert.equal(auditionRefusal(g, M.sceneObject), null); assert.deepEqual(await tryIt(), [true, undefined, 16]); assert.equal(plays(), 'Tried'); u.send(M.load(u.ctx, 0, 4)); u.sim.state.scenes.forEach((d, i) => same(d, before[i]));
  u.sim.state.setup[0x103] = 1; await M.sceneObject.fetch(u.api); assert.deepEqual(await tryIt(), [false, 'memory', 0], 'switched on at the unit, seen at the next read'); const file = M.setupMessages(Uint8Array.from(s)); file.forEach(u.send); await M.def.afterSend(u.api, file); assert.equal(M.sceneObject.sendAll.memory, false, 'a setup from the library');
});

test('files: a folder back into its scenes; a place once; questions and answers', () => {
  const list = M.def.libraryItems([...M.storeMessages(1, 0, initScene('One')), ...M.editMessages(initScene('Two')), ...M.setupMessages(initSetup()), M.answer(0)]); assert.deepEqual(list.map((x) => `${x.label}: ${x.name}`), ['Folder 2, 1C: One', 'Current scene: Two', 'Setup: ']); assert.equal(list[0].msgs.length, 16);
  const twice = M.tidySend([...M.storeMessages(0, 1, initScene('A')), ...M.storeMessages(0, 1, initScene('B'))]); assert.equal(twice.length, 16); assert.equal(nameOf(objectsIn(twice).objects[0].data), 'B'); assert.match(M.def.sendQuestion(twice).text, /folder 1, scene 1B/); assert.equal(M.def.sendQuestion(M.editMessages(initScene())), null);
  const a = M.def.awaitOnSend(twice[3]); assert.ok(a.answer(M.answer(3)) && a.ok(M.answer(3)) && a.answer(M.answer(3, 1)) && !a.ok(M.answer(3, 1)) && !a.answer(M.answer(2))); assert.equal(M.def.awaitOnSend(M.request(6)), null); same(M.sceneObject.fromSyx(M.sceneObject.toSyx(initScene('File'))), M.bare(clean(initScene('File')))); assert.match(M.def.describe(twice[0]), /folder 1, scene 1B, part 1/); assert.equal(parse(M.answer(4, 1)).status, 1);
});

test('translator: exact with itself, near with others', () => {
  const u = open(); for (const d of u.sim.state.scenes) same(M.fromCommon(M.toCommon(d)).data, d);
  const r = M.fromCommon({ name: 'Lead', effects: { distortion: { type: 'High gain', drive: 0.9, level: 0.7 }, chorus: { rate: 0.4, depth: 0.5, level: 0.5 }, delay: { type: 'TAPE', time: 380, feedback: 0.4, level: 0.3 }, reverb: { type: 'HALL', time: 0.6, level: 0.2 }, compressor: { type: 'X', depth: 0.4 } } }), d = r.data;
  const M1 = (k) => MODELS.get(readParam(d, by(k))).name; assert.deepEqual([1, 2, 3, 4].map((n) => M1(`f${n}amodel`)), ['Heavy Dist', 'Analog Chorus', 'Tape Echo', 'Hall']); assert.equal(text(d, 'f3aknob1'), '380 ms'); assert.equal(text(d, 'f1aknob1'), '90.0%'); assert.ok(r.report.dropped.some((t) => /compressor/i.test(t))); assert.deepEqual([0, 1, 2, 3].map((n) => d[unitAt(n)]), [1, 1, 1, 1]); assert.equal(nameOf(d), 'Lead');
  const c = M.toCommon(d); delete c.extra; assert.ok(Math.abs(c.effects.delay.time - 380) < 2); const e = M.fromCommon(c).data; assert.deepEqual([1, 2, 3, 4].map((n) => MODELS.get(readParam(e, by(`f${n}amodel`))).name), ['Heavy Dist', 'Analog Chorus', 'Tape Echo', 'Hall']); assert.match(M.fromCommon({ effects: {} }).report.dropped[0], /No effect/); const w = initScene(); putModel(w, 0, 0, 0x6000b); w[unitAt(0)] = 1; assert.equal(M.toCommon(w).effects.wah.type, 'Vetta Wah');
});
