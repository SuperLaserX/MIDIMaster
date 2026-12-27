// Korg SV-1 (js/devices/defs/korg-sv1*.js): settings, messages, reading, storing, curves, files, the translator.
// tests/korg-sv1-emu.test.js checks the same against the unit's own system program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/korg-sv1.js';
import cx from '../js/devices/defs/korg-cx3.js';
import * as P from '../js/devices/defs/korg-sv1-params.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';

const { M, FN, G, is, upTo } = P, u8 = (m) => Uint8Array.from(m), hex = (m) => Buffer.from(m).toString('hex'), key = (k) => P.SOUND_PARAMS.find((p) => p.key === k), { sound, global, curve } = def._test;
function open() {
  const sim = def.simulate(), data = {}, loaded = new Set(), sent = [], kept = [], fresh = () => ({ channel: 0, names: {}, data, loaded });
  const send = (out) => (Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]).flatMap((m) => { sent.push(u8(m)); return sim.handle(u8(m)) ?? []; });
  const g = { objectData: data, loadedKeys: loaded, get ctx() { return fresh(); }, entry: { id: 'korg-sv1' }, host: { library: { put: async (x) => kept.push(x) } }, setObjectData(k, d) { data[k] = u8(d); loaded.add(k); }, setSlotName() {}, client: { send: async (b) => send(b) } };
  return { sim, sent, kept, g, send, api: { g, get ctx() { return fresh(); }, get data() { return data.sound; }, send, request: async (b, match, decode) => { const r = send(b).find(match); assert.ok(r, hex(b)); return decode(r); }, confirm: async () => true } };
}

test('settings: every value written and read, every one on a page, its message in range', () => {
  for (const obj of def.objects) {
    assert.equal(new Set(obj.params.map((p) => p.key)).size, obj.params.length);
    for (const p of obj.params) { assert.ok(obj.layout.some((l) => l.group === p.group), p.group); const { min, max } = paramRange(p); for (let v = min; v <= max; v += Math.max(1, Math.floor((max - min) / 60))) { const d = obj.init(); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); assert.notEqual(formatParam(p, v), 'undefined'); } }
  }
  for (const p of P.SOUND_PARAMS) assert.ok(p.min >= -8192 && p.max < 8192, p.key);
  assert.equal(P.SLOTS.reduce((n, s) => n + s.names.length, 0), 36); assert.equal(formatParam(key('eqMid'), -36), '-18.0'); assert.equal(formatParam(key('eqFreq'), 90), '2.50k'); assert.equal(formatParam(key('bpm'), 2400), '120.00');
});

test('only the settings of the chosen effects are shown', () => {
  const d = P.initSound(), shown = (id) => P.SOUND_PARAMS.filter((p) => p.fx === id && !p.dynamic(d).hidden).length; assert.ok(shown(171) === 6 && shown(172) === 0); writeParam(d, key('preType'), 5); assert.ok(shown(171) === 0 && shown(172) === 12);
  assert.ok(key('bpm').dynamic(d).hidden); writeParam(d, key('revType'), 5); assert.ok(!key('bpm').dynamic(d).hidden);
});

test('messages: bytes as the unit takes them', () => {
  assert.equal(hex(M.set(G.unit, 14, -12)), 'f04230600000020e00747ff7'); assert.equal(hex(M.text(G.sound, 16, 'Hello ')), 'f0423060000001100006004 8656c6c6f2000f7'.replace(' ', '')); assert.equal(hex(M.select(37)), 'f042306000000035000100f7'); assert.equal(hex(M.ask(6, 3)), 'f04230600002060300 0000f7'.replace(' ', ''));
  const type = u8(M.set(G.edit, 54, 5)), out = sound.sendParam(key('preType'), 5, P.soundFrom([type])); assert.equal(out.length, 13); assert.deepEqual(u8(out[0]), type); assert.ok(out.slice(1).every((b) => b[6] === G.pre), 'the settings of the new effect follow');
  const all = P.soundMessages(P.initSound()); assert.ok(all.slice(0, 6).every((b) => b[6] === G.edit), 'types first'); assert.ok(!all.some((b) => (b[6] === G.sound && b[7] < 4) || b[6] === G.unit));
});

test('reading what plays, another place, names; news from the panel', async () => {
  const o = open(), d = await sound.fetch(o.api); assert.deepEqual(d.slice(0, 60), P.withPlace(o.sim.state.edit, 0).slice(0, 60)); assert.equal(P.nameOf(d), 'Suitcase');
  const e = await sound.slots.fetch(o.api, 6, 2); assert.equal(P.placeOf(e), 38); assert.equal(sound.slots.slotLabel(6, 2), 'Fav 3'); assert.equal(await sound.slots.fetchName(o.api, 5, 1), 'Tape Choir'); assert.equal(sound.slots.count('6'), 8);
  const n = sound.receive(u8(M.value(G.sound, 17, 3)), e, o.api.ctx); assert.equal(key('touch').get(n), 3); assert.equal(sound.receive(u8(M.value(G.sound, 17, 3)), n, o.api.ctx), null); assert.equal(sound.badge(o.g), null);
  const all = sound.sendParam(key('totalType'), 1, e, o.api.ctx); assert.deepEqual(u8(all[0]), u8(M.select(38)), 'Total FX: the sound is loaded again first'); assert.ok(all.length > 60);
  sound.receive(u8([...P.HEAD, FN.event, 3, 0, 0, 0, 0, 0xf7]), e, o.api.ctx); assert.equal(sound.badge(o.g), null, 'news of our own select'); def._test.stateOf(o.api.ctx).quiet = 0; sound.receive(u8(M.value(G.edit, 52, 4)), e, o.api.ctx); assert.ok(sound.badge(o.g));
});

test('a store selects the place, sends everything, stores to what plays; the copy before it', async () => {
  const o = open(), d = P.withName(P.initSound(), 'New one'); writeParam(d, key('modType'), 5); writeParam(d, key('eqBass'), -7); const before = o.sim.state.sounds[9].slice();
  const msgs = sound.slots.store(1, 3, o.api.ctx, d).map(u8); assert.deepEqual(msgs[0], u8(M.select(9))); assert.deepEqual(P.storesTo(msgs), [9]); assert.equal(await def.beforeWrite(o.api, msgs), true); assert.equal(o.kept.length, 1);
  const said = o.send(msgs); assert.ok(said.some(is(FN.event, 3, 3))); const got = o.sim.state.sounds[9]; assert.equal(P.nameOf(got), 'New one'); assert.equal(key('eqBass').get(got), -7); assert.equal(P.typeOf(got, 3), 5);
  const back = def.libraryItems([...splitAll(o.kept[0].bytes)]); assert.equal(back.length, 1); assert.equal(back[0].label, '2-4'); o.send(back[0].msgs); assert.deepEqual(o.sim.state.sounds[9].slice(0, 60), before.slice(0, 60));
  assert.match(def.sendQuestion(msgs), /2-4/); assert.match(sound.slots.storeQuestion(1, 3, null, d), /stays/); assert.ok(!/stays/.test(sound.slots.storeQuestion(1, 3, null, P.withPlace(d, 9))));
});
const splitAll = (b) => { const out = []; let at = 0; b.forEach((x, i) => { if (x === 0xf7) { out.push(b.slice(at, i + 1)); at = i + 1; } }); return out; };

test('tuning curves: read, stored with their number first', async () => {
  const o = open(), d = await curve.slots.fetch(o.api, 0, 0); assert.equal(d[0], 6); assert.equal(P.curveName(d), 'Detuned'); assert.deepEqual(d.slice(1, 89), o.sim.state.curves[0].slice(1, 89));
  assert.equal(P.CURVE_PARAMS[0].label, 'A0'); assert.equal(P.CURVE_PARAMS[87].label, 'C8'); assert.equal(P.CURVE_PARAMS[39].label, 'C4');
  const e = P.withCurveName(d, 'Mine'); P.CURVE_PARAMS[5].set(e, -99); const msgs = curve.slots.store(0, 1, o.api.ctx, e).map(u8); o.send(msgs); assert.equal(P.curveName(o.sim.state.curves[1]), 'Mine'); assert.equal(P.CURVE_PARAMS[5].get(o.sim.state.curves[1]), -99);
  assert.throws(() => P.curveStore(e, 2)); const [item] = def.libraryItems(msgs); assert.equal(item.object, 'curve'); assert.equal(item.data[0], 7);
});

test('never sent: a curve without its number, the valve test, a store elsewhere', () => {
  const run = u8(M.run(G.unit, 3)); def.neverSend(run); assert.ok(def.neverSend(run)); assert.equal(def.neverSend(u8(M.set(G.unit, 4, 7))), null); assert.equal(def.neverSend(run), null); assert.ok(def.neverSend(run)); assert.ok(def.neverSend(u8(M.set(G.unit, 4, 2)))); assert.ok(def.neverSend(run));
  for (const i of [18, 19, 20, 21, 31]) assert.ok(def.skipOnSend(u8(M.set(G.unit, i, 1)))); assert.ok(def.neverSend(u8(M.set(G.sound, 0, 5)))); assert.equal(def.neverSend(u8(M.set(G.sound, 0, -1))), null);
  assert.ok(def.skipOnSend(u8(M.value(G.edit, 3, 0)))); for (const b of [...P.storeMessages(P.initSound(), 3), ...P.curveStore(P.initCurve(), 6)]) assert.equal(def.skipOnSend(u8(b)), null, hex(b));
});

test('a complete dump asks the same of each place and becomes what stores it', async () => {
  const o = open(), results = []; o.g.setObjectData('sound', await sound.fetch(o.api));
  for (const s of def.fullDump) { const got = o.send(s.bytes().map(u8)).filter((b) => s.accept(b)).map(u8); assert.ok(typeof s.expect === 'number' ? got.length >= s.expect : s.expect(got), s.label); results.push({ step: s, label: s.label, count: got.length, messages: got }); }
  const was = o.sim.state.sounds.map((d) => d.slice()); await def.afterFullDump({ g: o.g, results, send: async (b) => o.send(b) }); assert.equal(o.sim.state.at, 0);
  const all = results.flatMap((r) => r.messages), items = def.libraryItems(all); assert.equal(items.filter((x) => x.object === 'sound').length, 44); assert.equal(items.filter((x) => x.object === 'global').length, 1); assert.deepEqual(items.slice(0, 44).map((x) => x.name), was.map(P.nameOf));
  o.sim.state.sounds.forEach((_d, i, a) => { a[i] = P.withPlace(P.initSound('gone'), i); }); for (const b of all) { assert.equal(def.skipOnSend(b), null); o.send(b); }
  const list = (d) => P.SOUND_PARAMS.filter((p) => !p.dynamic?.(d).hidden).map((p) => [p.key, p.get(d)]); was.forEach((d, i) => { assert.equal(P.nameOf(o.sim.state.sounds[i]), P.nameOf(d)); assert.deepEqual(list(o.sim.state.sounds[i]), list(d)); });
});

test('files: a sound with its name, the global settings', () => {
  const d = P.withPlace(P.withName(P.initSound(), 'File me'), 20); writeParam(d, key('ampType'), 3); writeParam(d, key('f158_3'), 9); const back = sound.fromSyx(sound.toSyx(d).map(u8)); assert.deepEqual(back, d);
  const e = P.initGlobal(); e[2] = 256 - 5; assert.deepEqual(global.fromSyx(global.toSyx(e).map(u8)), e); assert.equal(sound.fromSyx(global.toSyx(e).map(u8)), null); assert.equal(curve.fromSyx(sound.toSyx(d).map(u8)), null);
});

test('the translator: exact between SV-1 sounds, effects and tone from others', () => {
  const d = P.withPlace(P.initSound('Own'), 3); writeParam(d, key('modOn'), 1); writeParam(d, key('modType'), 4); const c = sound.toCommon(d); assert.equal(c.osc[0].wave, 'rom:Tine E.Piano'); assert.equal(c.effects.modulation.type, 'flanger'); assert.deepEqual(sound.fromCommon(c).data, d);
  const o = cx.objects[0], organ = cx.simulate().state.programs[0].slice(), r = sound.fromCommon(o.toCommon(organ), d); assert.equal(P.nameOf(r.data), 'Jazz Trio'); assert.ok(r.report.dropped.some((t) => /keeps the instrument/.test(t))); assert.equal(P.placeOf(r.data), 3);
  const x = sound.fromCommon({ model: 1, kind: 'patch', name: 'X', effects: { a: { type: 'tremolo', level: 0.5, rate: 0.5 }, b: { type: 'delay', level: 0.4, time: 0.5, feedback: 0.3 }, c: { type: 'hall', level: 1 } } }).data; assert.equal(P.typeOf(x, 0), 4); assert.equal(P.typeOf(x, 4), 4); assert.equal(key('f179_0').get(x), 1350);
});
