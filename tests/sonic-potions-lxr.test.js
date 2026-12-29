// The LXR editor's data, messages, files, Pattern page and translator. The unit's own programs are run in sonic-potions-lxr-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { simulate, _test } from '../js/devices/defs/sonic-potions-lxr.js';
import * as D from '../js/devices/defs/sonic-potions-lxr-data.js';
import * as F from '../js/devices/defs/sonic-potions-lxr-files.js';
import * as G from '../js/devices/defs/sonic-potions-lxr-groove.js';
import * as E from '../js/devices/defs/erica-lxr02-data.js';
import lxr02 from '../js/devices/defs/erica-lxr02.js';

const [kit, set, patterns, globals] = def.objects, ctx = { channel: 2 };
const value = (d, key) => d[D.BY_KEY.get(key).offset];
/** A stand-in for the app: pages' data, dialogs answered by `form`. */
function host(form = {}) {
  const g = { objectData: {}, channel: 0, emit() {}, setObjectData(k, d) { g.objectData[k] = d; }, told: [] };
  return { g, ctx: { channel: 0 }, toast: (t) => g.told.push(t), form: async () => form, confirm: async () => true };
}

test('every byte of a kit has one control, but those the unit does not use', () => {
  const seen = new Set(D.PARAMS.map((p) => p.P));
  assert.equal(seen.size, D.PARAMS.length); assert.equal(new Set(D.PARAMS.map((p) => p.key)).size, D.PARAMS.length);
  assert.deepEqual(Array.from({ length: D.COUNT }, (_, i) => i).filter((i) => !seen.has(i)), [0, 5, 97, 98, 127, 161, 162, 163, 164, 165, 166]);
  for (const p of D.PARAMS) assert.ok(kit.layout.some((l) => l.group === p.group) && kit.sections.some((s) => s.key === p.section), p.key);
  for (const p of D.PARAMS) if (p.options) assert.equal(new Set(p.options.map((o) => o[1])).size, p.options.length, p.key);
});

test('messages: only the settings of the kit; none that loads a kit or mutes a voice', () => {
  for (const m of kit.sendAll.build(D.initKit(), ctx)) { assert.equal(m[0], 0xb2); assert.notEqual(m[1], 0); if (m[1] === 98) assert.ok(m[2] <= 99); if (m[1] === 99) assert.equal(m[2], 0); }
  const d = D.initKit(), p = D.BY_KEY.get('nteo6'); d[p.offset] = 50;
  assert.deepEqual(kit.sendParam(p, 50, d, ctx), [[0xb2, 99, 0], [0xb2, 98, 99], [0xb2, 6, 50]]);
  assert.deepEqual(kit.slots.recall(0, 7, ctx), [0xb2, 0, 7]); assert.deepEqual(patterns.params[0].send(7, ctx), [0xc2, 7]);
  assert.equal(def.describe([0xb0, 9, 72]), 'LXR Drum 1 Oscillator Coarse 72'); assert.equal(def.describe([0xb0, 0, 5]), 'LXR load kit 5');
});

test('the simulator ends with the kit sent; the Play page follows the unit', () => {
  const u = simulate({ channel: 2 }), d = D.initKit();
  D.BY_KEY.get('ldst6').set(d, D.TARGETS.indexOf(9)); D.BY_KEY.get('vdst1').set(d, 2);
  for (const m of kit.sendAll.build(d, ctx)) assert.deepEqual(u.handle(m), []);
  for (const p of D.PARAMS) assert.equal(u.state.edit[p.offset], d[p.offset], p.key);
  const [told] = u.handle([0xc2, 5]); assert.deepEqual([...patterns.receive(told, Uint8Array.of(0), ctx)], [5]);
  assert.equal(patterns.receive([0xc3, 5], Uint8Array.of(0), ctx), null); assert.equal(patterns.receive([0xc2, 5], Uint8Array.of(5), ctx), null);
});

test('pattern sets: hits in and out; what is not touched stays', () => {
  const d = F.initSet('Set'); assert.equal(d.length, 50369); for (let p = 0; p < 8; p++) assert.equal(F.hits(d, p).length, 0);
  const h = { track: 3, step: 10, vel: 90, prob: 50, pitch: 60, nr1: 9, val1: 3, nr2: 255, val2: 0 };
  const a = F.withHits(d, 2, [h]); assert.deepEqual(F.hits(a, 2), [h]); assert.equal(a[F.mainAt(2, 3)], 2, 'main step 2');
  assert.equal(a[F.stepAt(2, 3, 8)] & 128, 0, 'the first substep would play too'); assert.equal(F.hits(a, 1).length, 0);
  const off = F.withHits(a, 2, []); assert.equal(F.hits(off, 2).length, 0); assert.equal(off[F.stepAt(2, 3, 10)], 90 | 128, 'a main step off keeps its substeps');
  assert.deepEqual(F.withHits(a, 2, F.hits(a, 2)), a);
  const c = F.putPattern(a, 6, a, 2); assert.deepEqual(F.hits(c, 6), [h]); assert.equal(c[F.nextAt(6)], 6); assert.ok(F.samePattern(a, a, 2)); assert.ok(!F.samePattern(a, d, 2));
  for (const P of [1, 126, 128, 226]) assert.equal(F.settingOf(F.numberOf(P)), P); assert.equal(F.settingOf(255), null);
});

test('files: kit, set, performance, All and settings; older and short ones; others refused', () => {
  const k = D.putName(D.initKit(), 'K'), s = F.withHits(F.initSet('S'), 0, [{ track: 0, step: 0, vel: 100 }]), g = F.initGlobals(); g[0] = 99; g[F.globalAt('reset')] = 1;
  assert.deepEqual(F.readFile('p001.snd', k).kit, k); assert.deepEqual(F.readFile('P001.PAT', s).set, s);
  const old = F.readFile('p.pat', s.slice(0, F.LENGTHS)).set; assert.equal(old.length, F.SET_SIZE); assert.equal(old[F.LENGTHS], 0);
  const prf = F.writeWhole('prf', { name: 'Perf', kit: k, set: s, globals: g }), x = F.readFile('p002.prf', prf);
  assert.equal(prf.length, 8 + 1 + 64 + 512 + F.SET_SIZE - 8); assert.deepEqual([x.name, x.bpm, x.reset], ['Perf', 99, 1]); assert.deepEqual(x.kit.slice(8), k.slice(8)); assert.deepEqual(x.set.slice(8), s.slice(8));
  const one = Uint8Array.from([...prf.slice(0, 8), 1, 77, ...prf.slice(73)]), y = F.readFile('p002.prf', one); assert.equal(y.bpm, 77); assert.deepEqual(y.set.slice(8), s.slice(8), 'version 1');
  const all = F.readFile('p003.all', F.writeWhole('all', { name: 'A', kit: k, set: s, globals: g })); assert.deepEqual(all.globals, g); assert.deepEqual(all.kit.slice(8), k.slice(8));
  const newer = Uint8Array.from(prf); newer[8] = 3; assert.equal(F.readFile('p002.prf', newer), null);
  assert.deepEqual(F.readFile('glo.cfg', g).globals, g); assert.equal(F.readFile('p001.pat', k), null); assert.equal(F.readFile('x.txt', k), null); assert.equal(F.readFile('p001.snd', s), null);
  assert.equal(F.numberIn('CARD/P012.PAT'), 12); assert.equal(F.cardName(7, 'prf'), 'p007.prf');
  assert.deepEqual(def.readFile('p003.all', F.writeWhole('all', { name: 'A', kit: k, set: s, globals: g })).map((i) => i.object), ['kit', 'set', 'globals']);
  assert.deepEqual(def.readFile('p001.snd', k)[0].data, k); assert.equal(def.readFile('a.wav', k), null);
});

test('the Pattern page: edits go into the set, wait to be saved, and can be taken back', async () => {
  const api = host({ kind: 'prf', n: '12' }), P = def.groove.patterns, B = def.groove.batch, saved = [];
  const m = P.open(api, 'set', 1); assert.equal(m.events.length, 0); assert.equal(B.pending(api).length, 0);
  P.keep(api, 'set', 1, { ...m, tempo: 133, events: [{ part: 'D', tick: 8, note: 38, vel: 101, gate: 4 }, { part: 'D', tick: 9, note: 42, vel: 50, gate: 4, pitch: 70, prob: 64, nr1: 9, val1: 5 }, { part: 'D', tick: 3, note: 99, vel: 50, gate: 4 }] });
  assert.deepEqual(F.hits(api.g.objectData.set, 1).map((h) => [h.track, h.step, h.vel, h.pitch, h.prob, h.nr1, h.val1]), [[3, 8, 101, 63, 127, 255, 0], [5, 9, 50, 70, 64, 9, 5]]);
  const again = P.open(api, 'set', 1); assert.equal(again.tempo, 133); assert.deepEqual(again.events.map((e) => [e.tick, e.note]), [[8, 38], [9, 42]]); assert.match(P.slotLabel('set', 1), /2 steps/);
  const before = api.g.objectData.set; P.keep(api, 'set', 1, again); assert.equal(api.g.objectData.set, before, 'no change, no new data');
  assert.deepEqual(B.pending(api).map((x) => x.key), ['p1']);
  const real = _test.files.save; _test.files.save = (b, n) => saved.push([n, b]);
  try { await B.send(api); } finally { _test.files.save = real; }
  assert.equal(saved[0][0], 'p012.prf'); assert.equal(F.hits(F.readFile(...saved[0]).set, 1).length, 2); assert.equal(B.pending(api).length, 0);
  P.keep(api, 'set', 1, { ...again, events: [] }); B.pending(api)[0].undo(); assert.equal(F.hits(api.g.objectData.set, 1).length, 2); assert.equal(B.pending(api).length, 0);
  // rows play the kit's own notes; a voice without one gets a row all the same
  const k = D.initKit(); k[D.BY_KEY.get('nte1').offset] = 60; k[D.BY_KEY.get('nte2').offset] = 0; k[D.BY_KEY.get('nte3').offset] = 60; api.g.objectData.kit = k; P.open(api, 'set', 1);
  const notes = def.groove.kits(null, api).map.map((x) => x.note); assert.equal(notes[0], 60); assert.equal(new Set(notes).size, 7); assert.deepEqual(G.stateOf(api.g).shared, [1, 2]);
});

test('opening a file fills every page it has something for', async () => {
  const api = host(), k = D.putName(D.initKit(), 'K'), g = F.initGlobals(); g[0] = 90; const real = _test.files.pick;
  _test.files.pick = async () => ({ name: 'p005.all', bytes: F.writeWhole('all', { name: 'Every', kit: k, set: F.initSet(), globals: g }) });
  try { await _test.open(api, '.all'); _test.files.pick = async () => ({ name: 'x.pat', bytes: new Uint8Array(3) }); assert.equal(await _test.open(api, '.pat'), null); } finally { _test.files.pick = real; }
  assert.deepEqual(api.g.objectData.globals, g); assert.equal(F.nameOf(api.g.objectData.set), 'Every'); assert.equal(D.nameOf(api.g.objectData.kit), 'Every'); assert.equal(G.stateOf(api.g).number, 5); assert.match(api.g.told.at(-1), /Not a file/);
});

test('translator: exact within the model, setting by setting with the LXR-02, close through the shared one', () => {
  const d = D.initKit(), c = kit.toCommon(d); assert.deepEqual(kit.fromCommon(c, null).data, d);
  const { extra: _x, ...open } = c, back = kit.fromCommon(open, D.initKit()).data;
  for (const k of ['coarse1', 'wave1', 'dec1', 'pamt1', 'coarse4', 'nmix4', 'ftyp4', 'ffrq4', 'dec5', 'wave5', 'decc6', 'deco6', 'vol6', 'pan3']) assert.ok(Math.abs(value(back, k) - value(d, k)) <= 1, k);
  D.BY_KEY.get('ldst2').set(d, D.TARGETS.indexOf(40)); d[D.at(1)] = 5; d[D.at(2)] = 9;
  const two = lxr02.objects[0].fromCommon(kit.toCommon(d), null), e = two.data;
  assert.equal(e[E.at(1)], 4); assert.equal(e[E.at(2)], 0); assert.equal(E.TARGETS[e[E.BY_KEY.get('ldst2').offset]], 40); assert.equal(e[E.at(162)], 4);
  assert.match(two.report.approximated.join(), /Cymbal/); assert.match(two.report.dropped.join(), /Samples/);
  for (let P = 8; P < 221; P++) if (E.BY_P.has(P) && !E.BY_P.get(P).target) assert.equal(e[E.at(P)], d[D.at(P)], `P ${P}`);
  const k2 = E.initKit(); k2[E.at(1)] = 5; k2[E.at(215)] = 6; k2[E.at(234)] = 1; E.BY_KEY.get('ldst1').set(k2, E.TARGETS.indexOf(9));
  const one = kit.fromCommon(lxr02.objects[0].toCommon(k2), null); assert.equal(one.data[D.at(1)], 3); assert.equal(one.data[D.at(215)], 0); assert.equal(D.TARGETS[value(one.data, 'ldst1')], 9); assert.match(one.report.dropped.join(), /effect/);
  assert.equal(value(one.data, 'nte1'), 36);
});

test('settings: every byte but the unused one has a control; panic and controllers stay off', () => {
  assert.deepEqual(F.GLOBAL.filter((k) => !globals.params.some((p) => p.key === k)), ['mode']); assert.equal(set.params.length, 73);
  for (const p of set.params) assert.ok(p.offset >= F.nextAt(0) && p.offset < F.SET_SIZE);
  assert.equal(def.panic, false); assert.equal(def.controllers, false);
});
