// Alesis HR-16 and HR-16:B editors (js/devices/defs/alesis-hr16*.js): the memory's bytes, the demo units, sending
// changes, the groove models, the library and the translator. The checks against the units' own OS: alesis-hr16-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import hr16 from '../js/devices/defs/alesis-hr16.js';
import hr16b from '../js/devices/defs/alesis-hr16b.js';
import * as M from '../js/devices/defs/alesis-hr16-memory.js';
import * as S from '../js/devices/defs/alesis-hr16-model.js';
import { flattenSong, songToSmf } from '../js/devices/generic/groove/model.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

const eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), m);
const BOTH = [[hr16, S.KINDS.hr16], [hr16b, S.KINDS.hr16b]];
const obj = (def, key) => def.objects.find((o) => o.key === key);
const u8 = (x) => Uint8Array.from(x);

/** g and api with a demo unit behind them. The HR-16's panel dump comes when the editor listens (panel: false: nobody presses). */
function device(def, { confirm = true, panel = true } = {}) {
  const sim = def.simulate(), sent = [], said = [], asked = [], subs = new Set();
  const run = (b) => { sent.push(Array.from(b)); return (sim.handle(u8(b)) || []).map(u8); };
  const g = { objectData: {}, loadedKeys: new Set(), setObjectData(k, d) { this.objectData[k] = u8(d); this.loadedKeys.add(k); }, emit() {}, setBusy() {} };
  g.client = { request: async (b, { match }) => { const r = run(b).find((x) => match(null, x)); if (!r) throw new Error('no reply'); return { raw: r }; }, send: async (b) => { run(b); } };
  g.transport = { on: (_ev, cb) => { subs.add(cb); if (panel && sim.panel) queueMicrotask(() => sim.panel().forEach((m) => cb(u8(m)))); return () => subs.delete(cb); } };
  const api = { g, get data() { return g.objectData.set; }, ctx: { loaded: g.loadedKeys }, confirm: async (...a) => { asked.push(a); return confirm; }, toast: (t) => said.push(t), refresh() {}, send: (ms) => { for (const m of Array.isArray(ms[0]) ? ms : [ms]) run(m); }, form: async () => ({ to: '7' }) };
  return { def, T: def._test, sim, g, api, sent, said, asked, subs, st: S.stateOf(g), writes: () => sent.filter((m) => m[5] === 0 && m.length > 9).length };
}
async function fast(f) { const real = globalThis.setTimeout; globalThis.setTimeout = (cb, _ms, ...a) => real(cb, 0, ...a); try { return await f(); } finally { globalThis.setTimeout = real; } }
const pat = (k, beats, ...hits) => M.encodePattern({ beats, set: k.newSet, hits: hits.map(([tick, pad, vel]) => ({ tick, pad, vel })) });

test('HR-16: parameters read back what is written and touch no other', () => {
  for (const [def] of BOTH) for (const o of [obj(def, 'set'), obj(def, 'setup')]) for (const p of o.params) {
    const d = o.init(), before = o.params.map((q) => readParam(d, q));
    const vals = p.options ? p.options.map(([v]) => v) : [paramRange(p).min, paramRange(p).max];
    for (const v of vals) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${def.objects[0].key} ${p.key} ${v}`); }
    o.params.forEach((q, i) => { if (q !== p) assert.equal(readParam(d, q), before[i], `${p.key} changed ${q.key}`); });
  }
  for (const [, k] of BOTH) { assert.equal(k.voices.length, 49); assert.equal(new Set(k.voices.map((_, i) => S.voiceText(k, i))).size, 49); }
  assert.ok(!obj(hr16, 'setup').params.some((p) => p.key === 'sysex'), 'the HR-16 has no SYSTEM EXCL page');
});

test('HR-16: patterns, songs and settings there and back', () => {
  const k = S.KINDS.hr16, st = S.stateOf({});
  const p = { beats: 3, set: u8(k.newSet), hits: [[0, 0, 7], [0, 15, 0], [127, 3, 4], [287, 9, 2]].map(([tick, pad, vel]) => ({ tick, pad, vel })) };
  assert.deepEqual(M.decodePattern(M.encodePattern(p)), p);
  for (const beats of [1, 99, 100, M.MAX_BEATS]) assert.equal(M.decodePattern(M.encodePattern({ ...p, hits: [], beats })).beats, beats);
  eq(S.patternBytes(k, S.patternModel(k, M.encodePattern(p), st), st), M.encodePattern(p));
  assert.equal(S.patternBytes(k, S.patternModel(k, null, st), st), null, 'an untouched empty pattern stays empty');
  const s = { steps: [{ pattern: 0, bpm: 0 }, { pattern: 99, bpm: 46 }, { pattern: 7, bpm: 200 }], tail: 0 };
  assert.deepEqual(M.decodeSong(M.encodeSong(s)), s);
  eq(S.songBytes(S.songModel(M.encodeSong(s))), M.encodeSong(s));
  assert.throws(() => M.encodeSong({ steps: Array(255).fill({ pattern: 0, bpm: 0 }) }), /254/);
  const head = u8(k.head), setup = S.setupOf(head); setup[S.settingIndex('clickPan')] = 6; setup[S.settingIndex('clickPitch')] = 31;
  eq(S.setupOf(S.setupInto(head, setup)), setup);
});

test('HR-16: a damaged memory is refused, and each model takes only its own', () => {
  for (const [def, k] of BOTH) {
    const mem = M.buildMemory(S.emptyMemory(k)), raw = u8(M.memoryMessage(mem));
    M.parseMemory(mem);
    assert.throws(() => M.parseMemory(mem.slice(0, 900)));
    const lost = u8(mem); lost[0x200] = 0xf0; assert.throws(() => M.parseMemory(lost), /pattern 00/);
    assert.equal(def.recognise(raw), true);
    assert.equal((def === hr16 ? hr16b : hr16).recognise(raw), false);
    assert.equal(def.recognise(u8([...raw.slice(0, 1100), 0xf7])), false);
  }
});

test('HR-16: changes wait, then go with the memory read again; what changed on the unit meanwhile stays', async () => fast(async () => {
  for (const [def, k] of BOTH) {
    const { T, sim, g, api, st, asked, writes } = device(def);
    await T.readMemory(api);
    assert.equal(T.pending(api).length, 0);
    const p = def.groove.patterns.open(api, 'U', 0);
    def.groove.patterns.keep(api, 'U', 0, p); assert.equal(T.pending(api).length, 0, 'kept as it was');
    def.groove.patterns.keep(api, 'U', 0, { ...p, events: p.events.slice(1) });
    def.groove.songs.keep(api, 3, { steps: [{ pattern: 1, bpm: 99 }], tail: 0 });
    const x = u8(g.objectData.setup); x[S.settingIndex('drumOut')] ^= 1; g.setObjectData('setup', x);
    assert.deepEqual(T.pending(api).map((i) => i.key), ['pat:0', 'song:3', 'setup']);
    assert.equal(writes(), 0);
    sim.state.memory.patterns[50] = pat(k, 2, [5, 5, 5]); sim.state.memory.head[0x82e3 - M.BASE] ^= 1;
    const manual = sim.state.memory.head[0x82e3 - M.BASE];
    eq(await T.sendChanges(api), []);
    const m = sim.state.memory;
    assert.equal(M.decodePattern(m.patterns[0]).hits.length, p.events.length - 1);
    eq(m.patterns[50], pat(k, 2, [5, 5, 5]));
    assert.deepEqual(M.decodeSong(m.songs[3]).steps, [{ pattern: 1, bpm: 99 }]);
    assert.equal(m.head[0x82ca - M.BASE], x[S.settingIndex('drumOut')]); assert.equal(m.head[0x82e3 - M.BASE], manual);
    assert.equal(T.pending(api).length, 0);
    assert.equal(asked.length, k.b ? 1 : 2, 'the HR-16 is asked about before the second panel dump');
    await obj(def, 'memory').actions[1].run(api); // Put back
    assert.equal(sim.state.memory.songs[3], null);
    assert.ok(st.before);
  }
}));

test('HR-16: nothing is written when the read fails, the user says no, something plays or it is too full', async () => fast(async () => {
  for (const [def, k] of BOTH) {
    const d = device(def), { T } = d; await T.readMemory(d.api);
    S.keep(d.st, 'patterns', 9, pat(k, 1, [0, 0, 7]));
    if (k.b) d.sim.state.memory.head[0x82e6 - M.BASE] = 0; else d.g.transport.on = () => () => {};
    await assert.rejects(T.sendChanges(d.api), k.b ? /did not send its memory/ : /Nothing arrived/);
    d.st.playing = true; await assert.rejects(T.sendChanges(d.api), /Stop playing/); d.st.playing = false;
    d.api.confirm = async () => false; assert.equal(await T.sendChanges(d.api), null);
    assert.equal(d.writes(), 0); assert.equal(T.pending(d.api).length, 1);

    const f = device(def), big = (n) => M.encodePattern({ beats: 4, set: k.newSet, hits: Array.from({ length: n }, (_, i) => ({ tick: i >> 4, pad: i & 15, vel: 3 })) });
    const m = f.sim.state.memory; for (let i = 10; i < 100 && M.heapRoom(m) > 1200; i++) m.patterns[i] = big(1000);
    assert.ok(M.heapFree(m) < 0 && M.heapRoom(m) > 0);
    await T.readMemory(f.api); S.keep(f.st, 'patterns', 9, big(50));
    await assert.rejects(T.sendChanges(f.api), /Too full, nothing was sent/); assert.equal(f.writes(), 0);
    S.clearEdits(f.st); S.keep(f.st, 'patterns', 10, null); eq(await T.sendChanges(f.api), []);
  }
}));

test('HR-16: a dump of the other model is not taken for this one\'s', async () => fast(async () => {
  const d = device(hr16); d.sim.panel = undefined;
  d.g.transport.on = (_e, cb) => { queueMicrotask(() => cb(u8(M.memoryMessage(M.buildMemory(S.emptyMemory(S.KINDS.hr16b)))))); return () => {}; };
  await assert.rejects(d.T.readMemory(d.api), /HR-16:B's/);
}));

test('HR-16:B: a drum set goes live only into the pattern the editor selected; the HR-16\'s waits', async () => fast(async () => {
  const d = device(hr16b), { T } = d, set = obj(hr16b, 'set');
  await T.readMemory(d.api);
  const x = u8(d.g.objectData.set); x[0] = 5;
  assert.equal(T.sendSet(0, d.api.ctx, x), null, 'not selected from here: kept');
  assert.deepEqual(T.pending(d.api).map((i) => i.key), ['pat:0']);
  S.clearEdits(d.st);
  await set.slots.play(d.api, 'U', 1);
  assert.equal(d.sim.state.selected, 1);
  const y = u8(d.g.objectData.set); y[0] = 7; const out = T.sendSet(0, d.api.ctx, y);
  assert.ok(S.isSet(u8(out))); d.sim.handle(u8(out));
  assert.equal(M.decodePattern(d.sim.state.memory.patterns[1]).set[0], 7); assert.equal(T.pending(d.api).length, 0);
  const h = device(hr16); await h.T.readMemory(h.api);
  await assert.rejects(h.T.playSet(h.api, 'U', 1), /PROGRAM PATT SELECT/);
  const z = u8(h.g.objectData.set); z[0] = 3; assert.equal(h.T.sendSet(0, h.api.ctx, z), null); assert.equal(h.T.pending(h.api).length, 1);
}));

test('HR-16: tempo changes of a song: the MIDI file has them, the editor starts at the first', async () => fast(async () => {
  const d = device(hr16b), G = hr16b.groove.songs; await d.T.readMemory(d.api);
  const s = G.open(d.api, 0); assert.equal(G.tempo(d.api, 0, s), 112);
  const get = (v) => G.pattern(d.api, v), flat = flattenSong(s, get, { stepPattern: G.stepPattern }).pattern;
  assert.equal(flat.length, s.steps.reduce((a, x) => a + get(x.pattern).length, 0));
  const two = { ...s, steps: [{ pattern: 0, bpm: 0 }, { pattern: 1, bpm: 60 }] };
  const { bytes } = songToSmf(two, get, { stepPattern: G.stepPattern });
  let tempos = 0; for (let i = 0; i + 2 < bytes.length; i++) if (bytes[i] === 0xff && bytes[i + 1] === 0x51) tempos++;
  assert.ok(tempos >= 2, `${tempos} tempo events`);
}));

test('HR-16: library items, dump and translator', () => {
  for (const [def, k] of BOTH) {
    const d = device(def), set = obj(def, 'set');
    d.sim.state.memory.patterns[4] = M.withSet(d.sim.state.memory.patterns[0], S.cleanSet(k.newSet.map((v, i) => (i % 3 ? v : (v + 1) % 49))));
    const msgs = [u8(M.memoryMessage(M.buildMemory(d.sim.state.memory)))];
    const items = def.libraryItems(msgs);
    assert.match(items[0].name, /4 patterns, 1 songs/); assert.equal(items.length, 2);
    for (const it of items) { const o = obj(def, it.object); eq(o.fromSyx(it.msgs.map(u8)), it.data); const c = o.toCommon(it.data); eq(o.fromCommon(c, o.init()).data, it.data); }
    if (k.b) for (const s of def.fullDump) { assert.ok(s.entry); assert.ok(s.accept(msgs[0])); } else assert.ok(def.panelDump.text);
    const c = set.toCommon(items[1].data); delete c.extra;
    const back = set.fromCommon(c, set.init()).data;
    for (let p = 0; p < 16; p++) { assert.equal(back[3 * p] < 49, true); assert.equal(back[3 * p + 2] >> 5, items[1].data[3 * p + 2] >> 5, `pan of pad ${p}`); }
    const other = set.fromCommon({ kind: 'rhythm', notes: [{ note: 36, name: 'Power Kick', pan: -1 }, { note: 99, name: 'x' }] }, set.init());
    assert.equal(other.data[2] >> 5, 6, 'left'); assert.ok(other.report.dropped.length && other.report.approximated.length);
  }
});
