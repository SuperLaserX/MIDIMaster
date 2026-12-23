// Casio RZ-1 editor (js/devices/defs/casio-rz1*.js): the memory's bytes, the demo unit, sending changes, the groove
// models, the library. The checks against the unit's own OS: casio-rz1-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/casio-rz1.js';
import * as M from '../js/devices/defs/casio-rz1-memory.js';
import * as S from '../js/devices/defs/casio-rz1-model.js';
import { flattenSong, songToSmf } from '../js/devices/generic/groove/model.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

const T = def._test, u8 = (x) => Uint8Array.from(x), eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), m);
const obj = (key) => def.objects.find((o) => o.key === key);
const pat = (o, ...hits) => M.encodePattern({ comp: 5, unit: 1, beats: 4, bars: 1, ...o, hits: hits.map(([step, sound, level = 1]) => ({ step, sound, level })) });

function device() {
  const sim = T.simulate(), sent = [], said = [], subs = new Set(), state = { tamper: null, confirm: true };
  const g = { objectData: {}, loadedKeys: new Set(), setObjectData(k, d) { this.objectData[k] = u8(d); this.loadedKeys.add(k); }, emit() {}, setBusy() {} };
  g.client = { send: async (b) => { sent.push(b); for (const r of sim.handle(b)) [...subs].forEach((f) => f(state.tamper ? state.tamper(r) : r)); } };
  g.transport = { on: (_e, cb) => { subs.add(cb); return () => subs.delete(cb); } };
  const api = { g, data: null, ctx: { loaded: g.loadedKeys }, confirm: async () => state.confirm, toast: (t) => said.push(t), refresh() {} };
  return { sim, g, api, sent, said, state, st: S.stateOf(g), writes: () => sent.filter((b) => b.length > 8 && (b[5] === 0x24 || b[5] === 0x20)) };
}
async function fast(f) { const real = globalThis.setTimeout; globalThis.setTimeout = (cb, _ms, ...a) => real(cb, 0, ...a); try { return await f(); } finally { globalThis.setTimeout = real; } }

test('RZ-1: every setting reads back what is written and touches no other', () => {
  const ps = S.SETUP_PARAMS;
  for (const p of ps) {
    const d = obj('setup').init(), before = ps.map((q) => readParam(d, q));
    for (const v of p.options ? p.options.map(([x]) => x) : [paramRange(p).min, paramRange(p).max]) { writeParam(d, p, v); assert.equal(readParam(d, p), v); assert.ok(M.headOk(d)); }
    ps.forEach((q, i) => { if (q !== p) assert.equal(readParam(d, q), before[i], `${p.key} changed ${q.key}`); });
  }
});

test('RZ-1: patterns, songs and both forms of the dump there and back', () => {
  for (let comp = 0; comp < 10; comp++) {
    const b = M.compFits(comp, 4, 1) ? pat({ comp, swing: 3, bars: 2 }, [0, 0, 1], [1, 15, 3], [1, 8, 2]) : null;
    if (b) { const p = M.decodePattern(b); assert.equal(p.swing, comp === 3 ? 3 : 0); assert.deepEqual(p.hits.map((h) => [h.step, h.sound, h.level]), [[0, 0, 1], [1, 8, 2], [1, 15, 3]]); eq(M.encodePattern(p), b); }
  }
  eq(pat({ beats: 1 }, [0, 3, 3], [1, 5, 1], [1, 7, 2]), [5, 1, 1, 1, 0x40, 0x30, 0, 0x30, 0x06, 0, 0, 0, 0, 0, 0, 0], 'as the unit wrote it');
  assert.throws(() => pat({ comp: 9, beats: 5 }), /length/);
  assert.deepEqual(M.decodeSong(u8([2, 0x85, 2, 0, 0x86, 1])), { chain: 2, steps: [5, 6, 5] }, 'as the unit wrote it');
  assert.deepEqual(M.decodeSong(u8([0x40, 0x80, 0, 2])).steps, [0], 'a gap ends it');
  assert.throws(() => M.encodeSong({ steps: Array(100).fill(0) }), /99/);
  const m = M.startMemory(); m.head[0] = 0x4c; m.patterns[0] = pat({}, [0, 3]); m.patterns[99] = pat({ bars: 6 }); m.songs[19] = M.encodeSong({ steps: [0, 99], chain: 0 });
  const d = M.buildMemory(m), own = T.dumpMessage(d, 12), raw = M.memoryMessage(d);
  assert.equal(own.length, 15485); assert.equal(raw.length, 15368); assert.equal(M.channelOf(raw), 12);
  for (const x of [own, raw]) { assert.ok(def.recognise(x)); eq(M.memoryOf(x), d); assert.deepEqual(S.differences(m, M.parseMemory(M.memoryOf(x))), []); }
  const s = T.simulate().state.samples, sd = T.dumpMessage(s, 0); assert.equal(sd.length, 33029); eq(M.memoryOf(sd), s); assert.ok(def.recognise(sd));
});

test('RZ-1: a damaged or foreign dump is refused', () => {
  const m = M.startMemory(); m.patterns[3] = pat({}, [0, 1]); const d = M.buildMemory(m);
  assert.equal(def.recognise(u8([...M.memoryMessage(d).slice(0, 5000), 0xf7])), false);
  for (const [o, v] of [[0, 0x10], [1, 20], [2, 100], [3, 39], [0x30, 1], [0x36, 0], [0x103, 11], [0x104, 98]]) { const x = u8(d); x[o] = v; assert.throws(() => M.parseMemory(x), /Damaged/, `${o.toString(16)} = ${v}`); assert.equal(def.recognise(M.memoryMessage(x)), false); }
  const n = M.memoryMessage(d); n[900] = 0x20; assert.equal(M.memoryOf(n), null);
  assert.equal(def.isOwn(u8([0xf0, 0x44, 0, 0, 0x70, 0x10, 0xf7])), false, 'a CZ message');
});

test('RZ-1: changes wait, then go with the memory read again; what changed on the unit meanwhile stays', () => fast(async () => {
  const { sim, g, api, st, writes } = device(); sim.state.memory[0] |= 5;
  await T.readMemory(api); assert.equal(st.ch, 5); assert.deepEqual(T.pending(api), []);
  const P = def.groove.patterns;
  for (let i = 0; i < 4; i++) P.keep(api, 'U', i, P.open(api, 'U', i)); assert.equal(T.pending(api).length, 0, 'kept as they were');
  const p = P.open(api, 'U', 0); P.keep(api, 'U', 0, { ...p, events: p.events.slice(1) });
  const G = def.groove.songs; for (let i = 0; i < 3; i++) G.keep(api, i, G.open(api, i)); G.keep(api, 3, { loop: 4, steps: [{ pattern: 1 }, { pattern: 1 }] });
  const d = u8(g.objectData.setup); d[3] = 99; d[0] = (d[0] & 0xf0) | 9; g.setObjectData('setup', d);
  assert.deepEqual(T.pending(api).map((i) => [i.key, i.detail]), [['pat:0', '1 bar 4/4, 12 hits'], ['song:3', '2 steps, then song 04'], ['setup', 'Channel CH 10, Tempo 99']]); assert.equal(writes().length, 0);
  const other = M.parseMemory(sim.state.memory); other.patterns[60] = pat({}, [5, 5]); other.head[2] = 60; sim.state.memory = M.buildMemory(other);
  assert.deepEqual(await T.sendChanges(api), []);
  const m = M.parseMemory(sim.state.memory);
  assert.equal(M.decodePattern(m.patterns[0]).hits.length, 12); eq(m.patterns[60], other.patterns[60]); assert.deepEqual(M.decodeSong(m.songs[3]), { chain: 3, steps: [1, 1] });
  eq(m.head.slice(0, 4), [0x49, 0, 60, 99]); assert.equal(st.ch, 9, 'it answers on its new channel'); assert.equal(T.pending(api).length, 0); assert.equal(writes().length, 1);
  await obj('memory').actions[1].run(api); assert.equal(M.parseMemory(sim.state.memory).songs[3], null, 'Put back');
}));

test('RZ-1: nothing is written when it does not answer, the read is cut short, the user says no or it is too full', () => fast(async () => {
  const x = device(); await T.readMemory(x.api); S.keep(x.st, 'patterns', 9, pat({}, [0, 0]));
  x.sim.state.playing = true; await assert.rejects(T.sendChanges(x.api), /does not answer/); x.sim.state.playing = false;
  x.state.tamper = (m) => (m.length > 100 ? u8([...m.slice(0, 400), 0xf7]) : m); await assert.rejects(T.sendChanges(x.api), /incomplete/); x.state.tamper = null;
  x.state.confirm = false; assert.equal(await T.sendChanges(x.api), null); x.state.confirm = true;
  for (let i = 10; i < 30; i++) S.keep(x.st, 'patterns', i, pat({ bars: 8 }, [0, 0])); await assert.rejects(T.sendChanges(x.api), /Too full/);
  assert.equal(x.writes().length, 0);
}));

test('RZ-1: the Pattern page: levels, pairs, step and swing', () => {
  const st = S.stateOf({}), back = (p) => S.patternBytes(p), ev = (tick, s, vel = 64) => ({ part: 'M', tick, note: S.noteOf(s), vel, gate: 3 });
  for (const b of [pat({}, [0, 3, 1], [3, 5, 3], [15, 7, 2]), pat({ comp: 3, swing: 4 }, [1, 0], [2, 0], [7, 9]), pat({ comp: 9, beats: 3, unit: 5, bars: 5 }, [17, 2])]) eq(back(S.patternModel(b, st)).bytes, b);
  const p = S.patternModel(null, st); assert.equal(back(p).bytes, null, 'no hits: nothing stored');
  const add = (q, ...e) => ({ ...q, events: [...q.events, ...e] }), comp = (r) => M.DEN[r.bytes[0]];
  assert.equal(comp(back(add(p, ev(6, 1)))), 16); assert.equal(comp(back(add(p, ev(8, 1)))), 12); assert.equal(comp(back(add(p, ev(8, 1), ev(6, 1)))), 48);
  const pair = back(add(p, ev(0, 0), ev(0, 1), ev(0, 2))); assert.equal(pair.dropped, 1); assert.deepEqual(M.decodePattern(pair.bytes).hits.map((h) => h.sound), [1, 2], 'the later of a pair stays');
  const sw = S.patternModel(pat({ comp: 3, swing: 5 }, [1, 3]), st); assert.equal(sw.events[0].tick, 17);
  assert.deepEqual(M.decodePattern(back(add(sw, ev(36, 5))).bytes).hits.map((h) => h.step), [1, 3], 'a straight 1/8 joins the swing');
  const lost = back(add(sw, ev(6, 5))); assert.ok(lost.swingLost); assert.deepEqual(M.decodePattern(lost.bytes).hits.map((h) => [h.step, h.sound]), [[1, 5], [2, 3]]);
  const odd = back({ ...add(p, ev(1, 0)), timeSig: [5, 4], length: 120 }); assert.equal(odd.moved, 1); assert.equal(back(add(p, { ...ev(0, 0), note: 99 })).foreign, 1);
  assert.deepEqual([S.levelOf(48), S.levelOf(49), S.levelOf(96), S.levelOf(97)], [2, 1, 1, 3]);
  assert.ok(S.lengthsOf({ timeSig: [3, 4], length: 72 * 9 }).some(([t, l]) => t === 648 && l === '9 bars'));
});

test('RZ-1: the Pattern list: time signature, bars, step, silent bars', () => {
  const b = pat({ bars: 2 }, [0, 1], [16, 2], [30, 3]);
  const r = S.reshape(b, { beats: 3 }), p = M.decodePattern(r.bytes); assert.equal(p.bars, 3); assert.equal(r.lost, 0); assert.deepEqual(p.hits.map((h) => h.step), [0, 16, 30]);
  assert.equal(S.reshape(b, { bars: 1 }).lost, 2);
  assert.deepEqual(S.stepChoices(pat({}, [0, 1], [8, 1])).map(([, t]) => t), ['1/2', '1/4', '1/6', '1/8', '1/12', '1/16', '1/24', '1/32', '1/48', '1/96']);
  assert.deepEqual(S.stepChoices(pat({}, [2, 1])).map(([, t]) => t), ['1/8', '1/16', '1/24', '1/32', '1/48', '1/96']);
  const fine = S.reshape(b, { comp: 7 }); assert.equal(fine.bytes[0], 7); assert.deepEqual(M.decodePattern(fine.bytes).hits.map((h) => h.step), [0, 32, 60]);
  const s = pat({}); assert.equal(S.patternBytes(S.patternModel(s, S.stateOf({}))).bytes.length, 52, 'a silent pattern stays one'); assert.equal(S.patternWord(s), '1 bar 4/4, silent');
});

test('RZ-1: songs play and say where they stop', () => fast(async () => {
  const x = device(); await T.readMemory(x.api);
  const G = def.groove.songs, song = G.open(x.api, 0), get = (v) => G.pattern(x.api, v);
  assert.equal(song.loop, 0); assert.equal(G.open(x.api, 1).loop, 1); assert.equal(flattenSong(song, get, {}).pattern.length, 6 * 96); assert.ok(songToSmf(song, get, {}).bytes.length > 300);
  assert.equal(G.slotNote(x.api, 0, song), null); assert.match(G.slotNote(x.api, 0, { steps: [{ pattern: 0 }, { pattern: 77 }] }).text, /stops at step 02: pattern 77 is empty/);
  assert.equal(G.tempo(x.api, 0), 118); assert.equal(new Set(G.patternChoices(x.api.ctx).map(([, l]) => l)).size, 100);
  assert.deepEqual(def.groove.audition({}, 36, 64, x.api.ctx)[0], [0x90, 36, 64]); assert.equal(def.groove.kits().map.length, 16);
}));

test('RZ-1: samples: read, sent after a read, put back; library items and translators', () => fast(async () => {
  const x = device(), o = obj('samples'), was = x.sim.state.samples, d = u8(was); d.fill(9, 0, 4096); d[M.SAMPLE_SIZE - 1] = 0xc0;
  eq(await o.fetch(x.api), was); await o.actions[0].run({ ...x.api, data: d }); eq(x.sim.state.samples, d); await o.actions[1].run(x.api); eq(x.sim.state.samples, was);
  const bad = u8(d); bad[M.SAMPLE_SIZE - 1] = 1; await assert.rejects(o.actions[0].run({ ...x.api, data: bad }), /no RZ-1 sample/);
  const items = def.libraryItems([M.memoryMessage(x.sim.state.memory), M.memoryMessage(d)]); assert.deepEqual(items.map((i) => i.object), ['memory', 'setup', 'samples']); assert.equal(items[0].name, '4 patterns, 2 songs');
  for (const it of items) { const q = obj(it.object); eq(q.fromSyx(it.msgs), it.data); if (q.toCommon) { const c = q.toCommon(it.data); eq(q.fromCommon(c, q.init()).data, it.data); delete c.extra; const f = q.fromCommon(c, q.init()); eq(f.data, q.init()); assert.ok(f.report.dropped.length); } }
  for (const m of [M.probeMessage(0), M.requestMessage('rhythm', 0), M.requestMessage('samples', 3), ...items.map((i) => i.msgs[0])]) { assert.ok(def.describe(m)); assert.equal(def.isRequest(m), m.length === 8 || m[5] === 0x14 || m[5] === 0x10); }
}));
