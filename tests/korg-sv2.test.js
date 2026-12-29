// Korg SV-2 (js/devices/defs/korg-sv2*.js): messages as its MIDI Implementation has them, reading, storing, curves, dumps, backup files, the translator.
// Expected bytes come from the document; the simulator is ours and proves only that the parts fit together.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/korg-sv2.js';
import sv1 from '../js/devices/defs/korg-sv1.js';
import * as P from '../js/devices/defs/korg-sv2-params.js';
import * as F from '../js/devices/defs/korg-sv2-file.js';
import { instrumentFor } from '../js/devices/defs/korg-sv2-translate.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';

const { M, FN, G, N, is, by, upTo } = P, u8 = (m) => Uint8Array.from(m), hex = (m) => Buffer.from(m).toString('hex').replace(/^f042306000/, ''), { sound, global, curve } = def._test;
const text = (k, v) => { const d = P.initSound(); writeParam(d, by(k), v); return formatParam({ ...by(k), ...by(k).dynamic?.(d) }, readParam(d, by(k))); };
function open() {
  const sim = def.simulate(), data = {}, loaded = new Set(), sent = [], kept = [], fresh = () => ({ channel: 0, names: {}, data, loaded });
  const send = (out) => (Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]).flatMap((m) => { sent.push(u8(m)); return sim.handle(u8(m)) ?? []; });
  const g = { objectData: data, loadedKeys: loaded, get ctx() { return fresh(); }, entry: { id: 'korg-sv2' }, host: { library: { put: async (x) => kept.push(x) } }, setObjectData(k, d) { data[k] = u8(d); loaded.add(k); }, client: { send: async (b) => { send(b); } } };
  return { sim, sent, kept, g, send, api: { g, get ctx() { return fresh(); }, get data() { return data.sound; }, send, request: async (b, match, decode) => { const r = send(b).find(match); assert.ok(r, hex(b)); return decode(r); }, confirm: async () => true } };
}
const live = (d) => P.SENT.filter((p) => P.used(p, d)).map((p) => [p.key, p.get(d)]);

test('settings: every value written and read, every one on a page', () => {
  for (const obj of def.objects) {
    assert.equal(new Set(obj.params.map((p) => p.key)).size, obj.params.length);
    for (const p of obj.params) { assert.ok(obj.layout.some((l) => l.group === p.group), p.group); if (p.program || p.key.endsWith('Group')) continue; const { min, max } = paramRange(p); for (let v = min; v <= max; v += Math.max(1, Math.floor((max - min) / 60))) { const d = obj.init(); writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key); } }
  }
});

test('messages of the document', () => {
  assert.equal(hex(M.set(G.sound, 58, 0x791200)), '60013a000024 6403f7'.replace(' ', ''), 'Mk I Suitcase: 00 24 64 03'); assert.equal(hex(M.set(G.unit, 14, -12)), '60020e00747f7f7ff7'); assert.equal(P.valueOf(u8(M.set(G.unit, 14, -12))), -12); assert.equal(P.valueOf(u8(M.set(1, 58, 0x791200))), 0x791200);
  assert.equal(hex(M.set(G.edit, N.bpm, 6000)), '60001601702e0000f7'); assert.equal(hex(M.ask(G.edit, N.dest)), '62001701f7'); assert.equal(hex(M.run(G.unit, 3)), '64020300f7'); assert.equal(hex(M.text(G.sound, 1, 'Hi')), '60010100020048 6900f7'.replace(' ', ''));
  assert.equal(hex(M.select(71)), '6000080147000000f7'); assert.equal(hex(M.select(72 + 63)), '600009013f000000f7'); assert.equal(hex(M.ask(G.edit, 135)), '62000701f7', 'the name of H.8');
  assert.equal(P.placeName(6), 'EP 1 B.1'); assert.equal(P.placeName(71), 'Other B.6'); assert.equal(P.placeName(135), 'Fav H.8');
  assert.equal(def.describeIdentity(u8([0xf0, 0x7e, 0, 6, 2, 0x42, 0x59, 1, 0x1f, 0, 1, 0, 3, 0, 0xf7])), 'SV-2 with 88 keys and speakers'); assert.equal(def.describeIdentity(u8([0xf0, 0x7e, 0, 6, 2, 0x42, 0x59, 1, 6, 0, 1, 0, 3, 0, 0xf7])), 'SV-2 with 73 keys');
  for (const b of [M.set(G.sound, 9, 1), M.ask(G.sound, 9), M.run(G.unit, 3)]) { assert.ok(def.recognise(u8(b))); assert.ok(!sv1.recognise(u8(b)), 'not an SV-1'); } assert.ok(!def.recognise(u8([0xf0, 0x42, 0x30, 0x60, 0, 1, 1, 9, 0, 1, 0, 0xf7])), 'an SV-1');
});

test('values as the manual shows their ends', () => {
  const ends = { main_: 0, eqFreq: ['50', '10.00k'], eqQ: ['0.5', '10.0'], eqBass: ['-18.0', '+18.0'], pre2_0: ['1.00', '10.00'], pre3_11: ['0.02', '20.00'], pre4_0: ['0.10', '10.00'], amb1_5: ['-15.0', '+15.0'], [`amb5_${N.bpm}`]: ['40.00', '300.00'], amb5_2: ['1/32', '1/1'], total0_1: ['1.0 : 1', 'Inf : 1'], total0_5: ['-Inf', '+24'], total1_3: ['-30.0', '0.0'], total1_5: ['0.50', '1000.0'] };
  for (const [k, e] of Object.entries(ends)) if (e) { const { min, max } = paramRange(by(k)); for (const [v, t] of [[min, e[0]], [max, e[1]]]) assert.ok(text(k, v).startsWith(t), `${k}: ${text(k, v)} for ${t}`); }
  assert.equal(P.SLOTS.reduce((n, s) => n + s.types.length, 0), 37); assert.equal(P.GROUPS.reduce((n, [, l]) => n + l.length, 0), 363);
});

test('instruments: category and program; one that is not in the list stays as it is', () => {
  const d = P.initSound(), c = by('lay1Group'), p = by('lay1Program'); assert.equal(P.instrumentName(p.get(d)), 'Mk I Suitcase'); const organ = c.options.find(([, n]) => n === 'Organ: Church')[0];
  writeParam(d, c, organ); assert.equal(c.get(d), organ); assert.ok(p.dynamic(d).options.some(([v]) => v === p.get(d))); assert.equal(hex(sound.sendParam(c, organ, d)[0]), hex(P.setting(p, d))); assert.equal(sound.sendParam(c, organ, d)[0][7], 59);
  const e = P.soundFrom([u8(M.set(G.sound, 59, 0x791010))], d); assert.equal(c.get(e), P.OTHER); assert.match(p.dynamic(e).options[0][1], /Bank 16, program 17/); writeParam(e, c, P.OTHER); assert.equal(P.valueOf(P.setting(p, e)), 0x791010); assert.equal(P.valueOf(P.setting(p, P.soundFrom([u8(M.set(G.sound, 59, -1))], d))), -1);
});

test('only the settings of the chosen effects are shown; a new type takes its settings along', () => {
  const d = P.initSound(), shown = (i) => P.SOUND_PARAMS.filter((p) => p.slot === i && !p.dynamic(d).hidden).length; assert.equal(shown(0), 3); writeParam(d, by('preType'), 3); assert.equal(shown(0), 6); assert.equal(shown(2), 3); writeParam(d, by('cabType'), 10); assert.equal(shown(2), 0);
  const out = sound.sendParam(by('preType'), 3, d); assert.equal(out.length, 7); assert.equal(hex(out[0]), '60000a0103000000f7'); assert.ok(out.slice(1).every((b) => b[6] === G.pre));
  const all = P.soundMessages(d); assert.ok(all.slice(0, 9).every((b) => (b[6] === G.edit && b[7] >= 10 && b[7] < 16) || (b[6] === G.sound && b[7] >= 58 && b[7] <= 60))); assert.equal(new Set(all.map((b) => `${b[6]}.${P.numberOf(b)}`)).size, all.length, 'each once');
});

test('reading what plays, another place, names; news from the panel', async () => {
  const o = open(), d = await sound.fetch(o.api); assert.deepEqual(live(d), live(o.sim.state.edit)); assert.equal(P.nameOf(d), 'Suitcase'); assert.equal(P.placeOf(d), 0); o.g.setObjectData('sound', d);
  const e = await sound.slots.fetch(o.api, 7, 2); assert.equal(P.placeOf(e), 72 + 10); assert.equal(sound.slots.slotLabel(7, 2), 'Fav B.3'); assert.deepEqual(live(e), live(o.sim.state.sounds[82])); assert.equal(sound.slots.count(0), 12); assert.equal(sound.slots.count('6'), 8);
  const n = sound.receive(u8(M.set(G.sound, 17, 3)), e, o.api.ctx); assert.equal(by('touch').get(n), 3); assert.equal(sound.receive(u8(M.set(G.sound, 17, 3)), n, o.api.ctx), null); assert.equal(sound.badge(o.g), null);
  sound.receive(u8([...P.HEAD, FN.event, 3, 0, 0, 0, 0, 0xf7]), e, o.api.ctx); assert.equal(sound.badge(o.g), null, 'news of our own select'); def._test.stateOf(o.api.ctx).quiet = 0; sound.receive(u8(M.set(G.edit, N.sound, 4)), e, o.api.ctx); assert.equal(sound.badge(o.g).text, 'Read again');
  sound.receive(u8([...P.HEAD, FN.event, 5, 0, 0, 0, 0, 0xf7]), e, o.api.ctx); assert.equal(sound.badge(o.g).text, 'No edits now');
});

test('a store: everything, the favorite, the name; the copy before it, and the sound that played after it', async () => {
  const o = open(); o.g.setObjectData('sound', await sound.fetch(o.api)); const d = P.withName(P.initSound(), 'New one'); writeParam(d, by('modType'), 5); writeParam(d, by('lay2Bass'), -7); const before = o.sim.state.sounds[72 + 11].slice();
  assert.equal(sound.slots.writable(0), false); assert.equal(sound.slots.writable('6'), true); assert.throws(() => sound.slots.store(1, 3, o.api.ctx, d));
  const msgs = sound.slots.store(7, 3, o.api.ctx, d).map(u8); assert.equal(hex(msgs.at(-2)), '600017010b000000f7'); assert.deepEqual([...msgs.at(-1).slice(5, 9)], [0x60, 1, 1, 0]); assert.deepEqual(P.storesTo(msgs), [11]);
  assert.equal(await def.beforeWrite(o.api, msgs), true); assert.equal(o.kept.length, 1); assert.equal(o.sim.state.at, 0); assert.ok(o.send(msgs).some(is(FN.event, 3, 3))); assert.deepEqual(live(o.sim.state.sounds[83]), live(d)); assert.equal(P.nameOf(o.sim.state.sounds[83]), 'New one');
  const back = def.libraryItems(split(o.kept[0].bytes)); assert.equal(back.length, 1); assert.equal(back[0].label, 'Fav B.4'); o.send(back[0].msgs); assert.deepEqual(live(o.sim.state.sounds[83]), live(before)); assert.match(def.sendQuestion(msgs), /Fav B\.4/);
});
const split = (b) => { const out = []; let at = 0; b.forEach((x, i) => { if (x === 0xf7) { out.push(b.slice(at, i + 1)); at = i + 1; } }); return out; };

test('tuning curves: read, stored with their place and name first', async () => {
  const o = open(), d = await curve.slots.fetch(o.api, 0, 0); assert.equal(P.curveName(d), 'Detuned'); assert.deepEqual(d.slice(1, 82), o.sim.state.curves[0].slice(1, 82)); assert.equal(P.CURVE_PARAMS[0].label, 'E1'); assert.equal(P.CURVE_PARAMS.at(-1).label, 'C8');
  const e = P.withCurveName(d, 'Mine'); P.CURVE_PARAMS[5].set(e, -99); const msgs = curve.slots.store(0, 1, o.api.ctx, e).map(u8); assert.deepEqual(msgs.slice(-3).map((b) => [b[5], b[6], b[7]]), [[0x60, 2, 4], [0x60, 2, 5], [0x64, 2, 3]]); assert.ok(o.send(msgs).some(is(FN.event, 4, 0)));
  assert.equal(P.curveName(o.sim.state.curves[1]), 'Mine'); assert.equal(P.CURVE_PARAMS[5].get(o.sim.state.curves[1]), -99); const [item] = def.libraryItems(msgs); assert.equal(item.object, 'curve'); assert.equal(item.msgs.length, msgs.length); assert.throws(() => P.curveStore(e, 2));
});

test('never sent', () => {
  const set = (g, i, v) => u8(M.set(g, i, v)); for (const v of [0, 1]) { assert.ok(def.neverSend(set(G.edit, N.restore, v))); assert.ok(def.skipOnSend(set(G.edit, N.calibrate, v))); } assert.ok(def.neverSend(u8(M.text(G.sound, 16, 'x'))));
  const save = u8(M.text(G.sound, 1, 'x')), run = u8(M.run(G.unit, 3)); assert.ok(def.neverSend(save)); assert.ok(def.neverSend(set(G.edit, N.dest, -1))); assert.ok(def.neverSend(save)); assert.equal(def.neverSend(set(G.edit, N.dest, 5)), null); assert.equal(def.neverSend(save), null); assert.ok(def.neverSend(save));
  assert.ok(def.neverSend(run)); assert.ok(def.neverSend(set(G.unit, 4, 5))); def.neverSend(set(G.unit, 4, 6)); assert.ok(def.neverSend(run), 'no name'); def.neverSend(set(G.unit, 4, 6)); def.neverSend(u8(M.text(G.unit, 5, 'a'))); assert.equal(def.neverSend(run), null);
  for (const b of [...P.storeMessages(P.initSound(), 3), ...P.curveStore(P.initCurve(), 6), ...P.globalMessages(P.initGlobal())]) assert.equal(def.skipOnSend(u8(b)), null, hex(b));
  for (const b of [M.text(G.edit, 3, 'x'), M.set(G.edit, N.major, 1), [...P.HEAD, FN.event, 3, 0, 0, 0, 0, 0xf7]]) assert.ok(def.skipOnSend(u8(b)));
});

test('a complete dump: each favorite in two parts, and what stores it again', async () => {
  const o = open(), results = []; o.g.setObjectData('sound', await sound.fetch(o.api));
  for (const s of def.fullDump) { const got = split(Uint8Array.from([s.bytes()].flat(Infinity))).flatMap((b) => o.send(b)).filter((b) => s.accept(b)); assert.ok(typeof s.expect === 'number' ? got.length >= s.expect : s.expect(got), s.label); results.push({ step: s, label: s.label, count: got.length, messages: got }); }
  const was = o.sim.state.sounds.map((d) => d.slice()); await def.afterFullDump({ g: o.g, results, send: async (b) => o.send(b) }); assert.equal(o.sim.state.at, 0); assert.ok(results.every((r) => r.count));
  const all = results.flatMap((r) => r.messages), items = def.libraryItems(all); assert.deepEqual(items.map((x) => x.object), [...upTo(64).map(() => 'sound'), 'global']); assert.equal(items[10].label, 'Fav B.3');
  for (const f of upTo(64)) o.sim.state.sounds[72 + f] = P.initSound('gone'); for (const b of all) { assert.equal(def.skipOnSend(b), null); o.send(b); } for (const f of upTo(64)) { assert.deepEqual(live(o.sim.state.sounds[72 + f]), live(was[72 + f])); assert.equal(P.nameOf(o.sim.state.sounds[72 + f]), P.nameOf(was[72 + f])); }
  const half = results.slice(0, 2).map((r, k) => ({ ...r, messages: k ? [] : r.messages, count: k ? 0 : r.count })); await def.afterFullDump({ g: null, results: half }); assert.ok(half.every((r) => !r.count), 'half a sound is not kept');
});

test('backup files: asked for by name, checked, sent back unchanged under the name that restores', () => {
  const o = open(), step = def.requests[2]; assert.equal(Buffer.from(step.bytes()).toString('latin1').slice(1, -1), '~\x60\x07\x03\x00SV2 F16B6P0P1P2P3P4P5P6P7.SV2'); const got = o.send(step.bytes()).filter(step.accept); assert.ok(step.expect(got)); assert.equal(F.check(got), null);
  for (const b of got) assert.ok(def.skipOnSend(b)); const [item] = def.libraryItems(got); assert.equal(item.name, 'Favorites A.1 to A.8'); assert.equal(F.nameOf(item.msgs[0]), 'BKP.SV2'); assert.equal(item.msgs[0][2], 0x60); assert.equal(F.check(item.msgs), null);
  assert.deepEqual(item.msgs.slice(1, -1).map((b) => hex(b.slice(6, -2))), got.slice(1, -1).map((b) => hex(b.slice(6, -2)))); for (const b of item.msgs) assert.equal(def.skipOnSend(b), null); assert.equal(def.sendQuestion(item.msgs).dumpFirst, true); o.send(item.msgs); assert.equal(o.sim.state.files.length, 1);
  const bad = got.map((b) => b.slice()); bad[1][20] ^= 1; assert.match(F.check(bad), /damaged/); assert.equal(def.libraryItems(bad)[0].msgs.length, 0); assert.match(F.check([got[0], ...got.slice(2)]), /missing/);
  const w = def.awaitOnSend(item.msgs[0]); assert.equal(def.awaitOnSend(item.msgs[1]).timeout, 250, 'no handshake: go on'); assert.ok(w.answer(u8([0xf0, 0x7e, 0, 0x7f, 0, 0xf7]))); assert.equal(def.awaitOnSend(item.msgs[1]).timeout, 5000); assert.ok(def.refusal(u8([0xf0, 0x7e, 0, 0x7d, 0, 0xf7])));
});

test('files: a sound with its name, the global settings', () => {
  const d = P.withPlace(P.withName(P.initSound(), 'File me'), 90); writeParam(d, by('ampType'), 3); writeParam(d, by('amp3_17'), 9); assert.deepEqual(sound.fromSyx(sound.toSyx(d).map(u8)), d);
  const e = P.initGlobal(); e[3] = 256 - 5; assert.deepEqual(global.fromSyx(global.toSyx(e).map(u8)), e); assert.equal(sound.fromSyx(global.toSyx(e).map(u8)), null); assert.equal(curve.fromSyx(sound.toSyx(d).map(u8)), null); assert.equal(global.sendAll.memory, true); assert.equal(sound.sendAll.memory, false);
});

test('the translator: exact between SV-2 sounds, instruments and effects from others', () => {
  const d = P.withPlace(P.initSound('Own'), 80); writeParam(d, by('modOn'), 1); writeParam(d, by('modType'), 4); const c = sound.toCommon(d); assert.equal(c.osc.length, 1); assert.equal(c.osc[0].wave, 'rom:Mk I Suitcase'); assert.equal(c.effects.modulation.type, 'flanger'); assert.deepEqual(sound.fromCommon(c).data, d);
  const s = sv1.simulate().state.sounds[0], r = sound.fromCommon(sv1.objects[0].toCommon(s)); assert.equal(P.instrumentName(by('mainProgram').get(r.data)), 'Mk I Suitcase');
  const x = sound.fromCommon({ model: 1, kind: 'patch', name: 'X', osc: [{ wave: 'rom:Marimba', level: 0.5, coarse: 12 }, { wave: 'saw' }], effects: { a: { type: 'tremolo', level: 0.5, rate: 0.5 }, b: { type: 'delay', level: 0.4, time: 0.5 }, c: { type: 'hall', level: 1 } } });
  assert.equal(by('mainOctave').get(x.data), 1); assert.equal(by('mainVolume').get(x.data), 64); assert.equal(by('lay1Mute').get(x.data), 0); assert.equal(by('lay2Mute').get(x.data), 1); assert.equal(P.typeOf(x.data, 0), 4); assert.equal(P.typeOf(x.data, 4), 4); assert.ok(x.report.dropped.some((t) => /hall/.test(t)));
  assert.equal(instrumentFor('rom:nothing like it'), null);
});
