// Akai XR10 editor (js/devices/defs/akai-xr10*.js): the memory's bytes, the demo unit, sending changes, the groove
// models, the library and the translator. The checks against the unit's own OS: akai-xr10-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/akai-xr10.js';
import * as M from '../js/devices/defs/akai-xr10-memory.js';
import * as S from '../js/devices/defs/akai-xr10-model.js';
import { withSig } from '../js/devices/defs/akai-xr10-lists.js';
import { flattenSong, songToSmf } from '../js/devices/generic/groove/model.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

const T = def._test, u8 = (x) => Uint8Array.from(x), eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), m);
const obj = (key) => def.objects.find((o) => o.key === key);
const step = (no, o = {}) => ({ user: true, no, type: 0, times: 1, a: false, b: false, c: false, x: 0, y: 0, z: 0, ...o });
const pat = (length, ...hits) => M.encodePattern({ tempo: 120, sig: M.sigByte(4, 4), length, hits: hits.map(([tick, sound, vel]) => ({ tick, sound, vel })) });

/** g and api with the demo unit behind them; panel: false: nobody presses +/Y. */
function device({ panel = true, confirm = (title) => title !== 'Check it?', full = false } = {}) {
  const sim = T.simulate({ full }), sent = [], said = [], asked = [], subs = new Set(), state = { panel, tamper: null };
  const g = { objectData: {}, loadedKeys: new Set(), setObjectData(k, d) { this.objectData[k] = u8(d); this.loadedKeys.add(k); }, emit() {}, setBusy() {} };
  g.client = { send: async (b) => { sent.push(b); sim.handle(b); } };
  g.transport = { on: (_e, cb) => { subs.add(cb); if (state.panel) queueMicrotask(() => sim.panel().forEach((m) => cb(state.tamper ? state.tamper(m) : m))); return () => subs.delete(cb); } };
  const api = { g, get data() { return g.objectData.kit; }, ctx: { loaded: g.loadedKeys }, confirm: async (...a) => { asked.push(a); return confirm(a[0]); }, toast: (t) => said.push(t), refresh() {} };
  return { sim, g, api, sent, said, asked, state, st: S.stateOf(g) };
}
async function fast(f) { const real = globalThis.setTimeout; globalThis.setTimeout = (cb, _ms, ...a) => real(cb, 0, ...a); try { return await f(); } finally { globalThis.setTimeout = real; } }

test('XR10: every parameter reads back what is written and touches no other', () => {
  const kit = obj('kit'), ps = S.KIT_PARAMS;
  assert.equal(new Set(ps.map((p) => p.key)).size, ps.length);
  for (const p of ps.filter((q) => !q.readOnly && (/^s(0|2|65|96)\./.test(q.key) || /^(b5|b9|n0|n127|o0|o96)/.test(q.key)))) {
    const d = kit.init(), before = ps.map((q) => readParam(d, q));
    for (const v of p.options ? p.options.map(([x]) => x) : [paramRange(p).min, paramRange(p).max]) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); eq(M.cleanKit(d), d, `${p.key} ${v} is a value the unit has`); }
    ps.forEach((q, i) => { if (q !== p) assert.equal(readParam(d, q), before[i], `${p.key} changed ${q.key}`); });
  }
  // together the settings cover every byte but the two the unit works out
  const all = kit.init().fill(0); for (const p of ps) if (!p.readOnly) writeParam(all, p, p.options ? Math.max(...p.options.map(([v]) => v)) : paramRange(p).max);
  for (let i = 0; i < 97 * 9; i++) assert.equal(all[i] !== 0, i % 9 !== 3 && i % 9 !== 4, `byte ${i}`);
  assert.ok(!ps.some((p) => p.key === 's2.feel' || p.key === 's4.feel'), 'KICK 3 and KICK 5 have no VEL FEEL');
  const groups = new Set(ps.map((p) => p.group)); assert.equal(kit.layout.length, groups.size);
});

test('XR10: patterns, songs and the dump there and back', () => {
  for (const gap of [1, 30, 31, 32, 285, 286, 287, 541, 1535]) { const b = pat(1536, [0, 5, 15], [gap, 96, 0]); assert.deepEqual(M.decodePattern(b).hits, [{ tick: 0, sound: 5, vel: 15 }, { tick: gap, sound: 96, vel: 0 }], `gap ${gap}`); assert.equal(M.decodePattern(b).length, 1536); }
  assert.equal(M.decodePattern(pat(384, [96, 0, 1])).hits[0].tick, 96, 'a rest first');
  assert.throws(() => M.encodeStream(Array.from({ length: 301 }, (_, i) => ({ tick: i, sound: 1, vel: 1 })), 384), /300/);
  const steps = [step(98, { a: true, b: true, c: true, times: 8 }), { ...step(49, { x: 4, y: 3, z: 2 }), user: false, type: 11 }];
  assert.deepEqual(M.decodeSong(M.encodeSong({ tempo: 295, steps })), { tempo: 295, steps });
  assert.throws(() => M.encodeSong({ tempo: 120, steps: Array(100).fill(step(0)) }), /99/);
  const st = S.stateOf({}), song = S.songModel(M.encodeSong({ tempo: 99, steps }));
  eq(S.songBytes(song, 99), M.encodeSong({ tempo: 99, steps }));
  const p = pat(768, [0, 0, 15], [400, 96, 3]); eq(S.patternBytes(S.patternModel(p, st), st), p);
  assert.equal(S.patternBytes(S.patternModel(null, st), st), null, 'no hits: nothing stored');
  for (const full of [false, true]) {
    const m = M.startMemory(); if (full) m.presets = new Uint8Array(M.PRESET_SIZE).fill(7);
    m.patterns[0] = p; m.patterns[98] = pat(96, [0, 1, 1]); m.songs[19] = M.encodeSong({ tempo: 99, steps });
    const raw = M.memoryMessage(M.buildMemory(m)); assert.equal(raw.length, full ? 60206 : 37243);
    const back = M.parseMemory(M.memoryOf(raw)); assert.deepEqual(S.differences(m, back), []); assert.equal(!!back.presets, full);
    eq(M.memoryMessage(M.buildMemory(back)), raw);
  }
});

test('XR10: a damaged or foreign dump is refused', () => {
  const raw = M.memoryMessage(M.buildMemory(M.startMemory()));
  assert.equal(def.recognise(raw), true);
  assert.equal(def.recognise(u8([...raw.slice(0, 5000), 0xf7])), false);
  const n = u8(raw); n[900] = 0x20; assert.equal(def.recognise(n), false);
  const bad = M.startMemory(); bad.patterns[2] = pat(384, [0, 1, 1]); const mem = M.buildMemory(bad); mem[0xd2bb - 0xb645 + 9] = 0x10;
  assert.throws(() => M.parseMemory(mem), /User pattern 3/);
  assert.equal(def.recognise(M.memoryMessage(mem)), false);
});

test('XR10: changes wait, then go with the memory read again; what changed on the unit meanwhile stays', () => fast(async () => {
  for (const full of [false, true]) {
    const { sim, g, api, st, sent } = device({ full });
    await T.readMemory(api); assert.deepEqual(T.pending(api), []);
    const P = def.groove.patterns, p = P.open(api, 'U', 0);
    P.keep(api, 'U', 0, p); assert.equal(T.pending(api).length, 0, 'kept as it was');
    P.keep(api, 'U', 0, { ...p, events: p.events.slice(1) });
    def.groove.songs.keep(api, 3, { steps: [{ pattern: S.USER + 1, type: 0, times: 2, open: 0, x: 0, y: 0, z: 0 }] });
    const k = u8(g.objectData.kit); S.setField(k, 10, 'tune', 3); g.setObjectData('kit', k);
    assert.deepEqual(T.pending(api).map((i) => i.key), ['pat:0', 'song:3', 'kit']); assert.equal(sent.length, 0);
    sim.state.memory.patterns[50] = pat(192, [5, 5, 5]); S.setField(sim.state.memory.kit, 11, 'pan', 2);
    eq(await T.sendChanges(api), []);
    const m = sim.state.memory;
    assert.equal(M.decodePattern(m.patterns[0]).hits.length, p.events.length - 1); eq(m.patterns[50], pat(192, [5, 5, 5]));
    assert.equal(M.decodeSong(m.songs[3]).steps[0].times, 2); assert.equal(S.fieldOf(m.kit, 10, 'tune'), 3); assert.equal(S.fieldOf(m.kit, 11, 'pan'), 2);
    assert.equal(T.pending(api).length, 0); assert.equal(sent[0].length, full ? 60206 : 37243, 'back in the form it came in');
    await obj('memory').actions[1].run(api); assert.equal(sim.state.memory.songs[3], null, 'Put back');
  }
}));

test('XR10: nothing is written when the read fails, the user says no, a song cannot play or it is too full', () => fast(async () => {
  const d = device(); await T.readMemory(d.api);
  S.keep(d.st, 'patterns', 9, pat(384, [0, 0, 7]));
  d.state.panel = false; await assert.rejects(T.sendChanges(d.api), /Nothing arrived/);
  d.state.panel = true; d.state.tamper = (m) => u8([...m.slice(0, 400), 0xf7]); await assert.rejects(T.sendChanges(d.api), /incomplete/);
  d.state.tamper = null; d.api.confirm = async () => false; assert.equal(await T.sendChanges(d.api), null);
  d.api.confirm = async () => true;
  for (const [steps, why] of [[[step(0, { c: true })], /never closed/], [[step(70)], /pattern 71 is empty/]]) { S.keep(d.st, 'songs', 5, M.encodeSong({ tempo: 120, steps })); await assert.rejects(T.sendChanges(d.api), why); }
  d.st.songs.clear();
  for (let i = 10; i < 40; i++) S.keep(d.st, 'patterns', i, pat(1536, ...Array.from({ length: 300 }, (_, k) => [k, 3, 3])));
  await assert.rejects(T.sendChanges(d.api), /Too full/);
  assert.equal(d.sent.length, 0);
}));

test('XR10: repeat marks: what the unit takes, and the order it plays', () => {
  const ok = [step(0), step(1, { a: true }), step(2, { b: true }), step(3, { c: true }), step(4, { x: 3 }), step(5, { y: 2 }), step(6, { z: 2 })];
  assert.equal(M.markFault(ok), null);
  assert.equal(M.playOrder(ok).join(''), '0123434345234343456123434345234343456'.replace(/^0/, '0'));
  for (const bad of [[step(0, { c: true })], [step(0, { x: 2 })], [step(0, { c: true }), step(1, { b: true, x: 2, y: 2 })], [step(0, { b: true }), step(1, { c: true, y: 2 })]]) assert.ok(M.markFault(bad));
});

test('XR10: the song page plays times and repeats as the unit does; the MIDI file has them', () => fast(async () => {
  const d = device(); await T.readMemory(d.api);
  const G = def.groove.songs, song = G.open(d.api, 0), get = (v) => G.pattern(d.api, v);
  const flat = flattenSong(song, get, { stepPattern: G.stepPattern }).pattern;
  const order = M.playOrder(S.unitSteps(song.steps)).flatMap((i) => Array(song.steps[i].times).fill(i));
  assert.equal(flat.length, order.length * 384); assert.equal(flat.tempo, 112);
  assert.ok(songToSmf(song, get, { stepPattern: G.stepPattern }).bytes.length > 500);
  assert.match(G.slotNote(d.api, 0, song).text, /^Plays 13 patterns, 0:28\. 1 step silent/);
  G.setTempo(d.api, 0, 200); assert.equal(G.tempo(d.api, 0), 200); assert.deepEqual(T.pending(d.api).map((x) => x.key), ['song:0']);
  G.setTempo(d.api, 7, 77); G.open(d.api, 7); G.keep(d.api, 7, { steps: [{ pattern: S.USER }] }); assert.equal(M.decodeSong(d.st.songs.get(7)).tempo, 77);
  assert.equal(new Set(G.patternChoices(d.api.ctx).map(([, l]) => l)).size, 149);
}));

test('XR10: sounds without an incoming note sit in a silent part and keep their hits', () => fast(async () => {
  const d = device(); d.sim.state.memory.kit.fill(0, M.KIT.notes, M.KIT.banks); await T.readMemory(d.api); // OS v2.x: KICK 1 on every note
  const P = def.groove.patterns, p = P.open(d.api, 'U', 0);
  assert.deepEqual(p.parts.map((x) => x.key), ['M', 'F0', 'X']); assert.equal(def.groove.preview.channel(p.parts[2]), null);
  assert.equal(new Set(p.events.map((e) => e.part)).size, 1);
  P.keep(d.api, 'U', 0, p); assert.equal(T.pending(d.api).length, 0);
  assert.equal(def.groove.kits('X', d.api).map.length, 96);
  await obj('kit').actions[1].run(d.api); { const q = P.open(d.api, 'U', 0); assert.deepEqual(q.parts.map((x) => x.key), ['M', 'F0', 'F1', 'F2', 'F3', 'F4', 'F5']); const all = q.parts.flatMap((x) => def.groove.kits(x.key, d.api).map.map((r) => r.label)); assert.equal(new Set(all).size, 97); assert.equal(all.length, 97);
    P.keep(d.api, 'U', 0, { ...q, events: [...q.events, { part: 'F5', tick: 5, note: 24 + 96, vel: 100, gate: 12 }] }); assert.ok(M.decodePattern(d.st.patterns.get(0)).hits.some((x) => x.sound === 96)); assert.ok(P.open(d.api, 'U', 0).events.every((e) => e.part === 'M')); }
}));

test('XR10: another time signature keeps the hits that fit', () => {
  const b = pat(768, [0, 1, 1], [700, 2, 2]), r = withSig(b, M.sigByte(3, 4)), p = M.decodePattern(r.bytes);
  assert.equal(p.length, 3 * 288); assert.equal(r.lost, 0);
  assert.equal(withSig(b, M.sigByte(1, 16)).lost, 1);
  assert.deepEqual(S.sigFor([12, 4]), [4, 4]); assert.deepEqual(S.sigFor([6, 8]), [6, 8]);
});

test('XR10: library items, panel dump and translator', () => {
  const sim = T.simulate(), msgs = sim.panel(), items = def.libraryItems(msgs);
  assert.deepEqual(items.map((x) => x.object), ['memory', 'kit']); assert.match(items[0].name, /3 patterns, 1 songs/); assert.ok(def.panelDump.text);
  for (const it of items) { const o = obj(it.object); eq(o.fromSyx(it.msgs), it.data); const c = o.toCommon(it.data); eq(o.fromCommon(c, o.init()).data, it.data); }
  const kit = obj('kit'), c = kit.toCommon(items[1].data); assert.equal(c.notes.length, 97); delete c.extra;
  const other = { kind: 'rhythm', notes: [{ note: 36, name: 'Power Kick', pan: -1, level: 0.5, coarse: 40 }, { note: 38, name: 'SNR 4' }, { note: 99, name: 'x' }] };
  const { data, report } = kit.fromCommon(other, kit.init());
  assert.equal(data[M.KIT.notes + 36], 65); assert.equal(data[M.KIT.src], 0); assert.equal(data[M.KIT.src + 1], 13); assert.equal(S.fieldOf(data, 65, 'pan'), 0); assert.equal(S.fieldOf(data, 65, 'tune'), 51);
  eq(data.slice(0, 65 * 9), kit.init().slice(0, 65 * 9), 'the fixed sounds stay'); eq(M.cleanKit(data), data); assert.ok(report.approximated.length);
  assert.ok(kit.fromCommon(c, kit.init()).report.dropped.length, 'more than 32');
});
