// Alesis SR-16 editor (js/devices/defs/alesis-sr16*.js): the memory's bytes, the demo unit, sending changes, the
// groove models, the library and the translator. The checks against the unit's own OS: alesis-sr16-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/alesis-sr16.js';
import * as M from '../js/devices/defs/alesis-sr16-memory.js';
import * as S from '../js/devices/defs/alesis-sr16-model.js';
import { SOUNDS } from '../js/devices/defs/alesis-sr16-data.js';
import { firmware, NO_FIRMWARE } from './helpers/firmware.js';
import { songStepPatterns, flattenSong, songToSmf } from '../js/devices/generic/groove/model.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

const eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), m);
const [set, setup, memory] = def.objects;

/** g and api with the demo unit behind them (its restart is at once: the waits are skipped with mocked timers). */
function device(sim = def.simulate(), { confirm = true, fail = null } = {}) {
  const sent = [], said = [];
  const run = (b) => { sent.push(Array.from(b)); return (sim.handle(Uint8Array.from(b)) || []).map((x) => Uint8Array.from(x)); };
  const g = { objectData: {}, loadedKeys: new Set(), setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); }, emit() {}, setBusy() {} };
  g.client = { request: async (b, { match }) => { const r = fail?.(b) ? null : run(b).find((x) => match(null, x)); if (!r) throw new Error('no reply'); return { raw: r }; }, send: async (b) => { run(b); } };
  const api = { g, get data() { return g.objectData.set; }, ctx: { loaded: g.loadedKeys }, confirm: async () => confirm, toast: (t) => said.push(t), refresh() {}, send: (ms) => { for (const m of Array.isArray(ms[0]) ? ms : [ms]) run(m); }, form: async () => ({ to: '7' }) };
  return { sim, g, api, sent, said, st: S.stateOf(g) };
}
/** Run f with setTimeout at once. */
async function fast(f) { const real = globalThis.setTimeout; globalThis.setTimeout = (cb, _ms, ...a) => real(cb, 0, ...a); try { return await f(); } finally { globalThis.setTimeout = real; } }

test('SR-16: parameters read back what is written and touch no other', () => {
  for (const obj of [set, setup]) for (const p of obj.params) {
    const d = obj.init(), before = obj.params.map((q) => readParam(d, q));
    const vals = p.options ? p.options.map(([v]) => v) : [paramRange(p).min, paramRange(p).max];
    for (const v of vals) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); }
    obj.params.forEach((q, i) => { if (q !== p) assert.equal(readParam(d, q), before[i], `${p.key} changed ${q.key}`); });
  }
  assert.equal(set.params[0].options.length, 233 + 1);
  assert.equal(new Set(S.PADS.map(([n]) => n)).size, 12);
});

const files = firmware('Alesis/Alesis SR16 (v1.04) Firmware _ Sound ROMs.zip');
test('SR-16 presets: the tables here are those of the firmware', { skip: !files && NO_FIRMWARE }, async () => {
  assert.deepEqual(await S.firmware.read(files), S.firmware.tables());
});
test('SR-16: init and demo hold no factory preset', () => {
  const sets = new Set(Array.from({ length: 50 }, (_, i) => S.presetSet(i).join())), pats = new Set(Array.from({ length: 100 }, (_, i) => S.presetPattern(i).slice(14).join()));
  const m = def.simulate().state.memory;
  assert.ok(!sets.has(set.init().join()));
  for (let i = 0; i < 50; i++) { assert.ok(!sets.has(S.userSet(m.head, i).join())); assert.ok(!sets.has(S.userSet(S.emptyMemory().head, i).join())); eq(S.cleanSet(S.plainSet(i)), S.plainSet(i)); }
  for (const p of m.patterns) if (p) { assert.ok(!pats.has(p.slice(14).join())); eq(M.encodePattern(M.decodePattern(p)), p); }
});

test('SR-16: packing, patterns and songs there and back', () => {
  for (const n of [0, 1, 6, 7, 8, 14, 100]) { const d = Uint8Array.from({ length: n }, (_, i) => (i * 73 + 129) & 255); eq(M.unpack(M.pack(d)), d); }
  for (let i = 0; i < 100; i++) {
    const b = S.presetPattern(i), p = M.decodePattern(b), st = S.stateOf({});
    assert.deepEqual(M.decodePattern(M.encodePattern(p)), p);
    assert.deepEqual(M.decodePattern(S.patternBytes(S.patternModel(b, st), st)).main.length, p.main.length, `model ${i}`);
  }
  const s = { name: 'A SONG  ', tempo: 99, steps: [{ preset: 1, number: 49, b: 1, fill: null }, { preset: 0, number: 0, b: 0, fill: 0 }, { preset: 0, number: 3, b: 1, fill: 12287 }] };
  assert.deepEqual(M.decodeSong(M.encodeSong(s)), s);
  eq(S.songBytes(S.songModel(M.encodeSong(s))), M.encodeSong(s));
});

test('SR-16: a damaged or short memory is refused', () => {
  const mem = M.buildMemory(S.emptyMemory());
  M.parseMemory(mem);
  assert.throws(() => M.parseMemory(mem.slice(0, 2000)));
  const bad = Uint8Array.from(mem); bad[0xfe] = 0;
  assert.throws(() => M.parseMemory(bad));
  const lost = Uint8Array.from(mem); lost[0x200] = 0xf0;
  assert.throws(() => M.parseMemory(lost), /pattern 00A/);
  const cut = M.memoryMessage(mem); cut.splice(1000, 5);
  assert.equal(def.recognise(Uint8Array.from(cut)), false);
  assert.throws(() => M.buildMemory({ ...S.emptyMemory(), patterns: Array(100).fill(new Uint8Array(400)) }), /fit/);
});

test('SR-16: changes wait, then go with the memory read again; what changed on the unit meanwhile stays', async () => fast(async () => {
  const { sim, g, api, st, sent } = device();
  await T.readMemory(api);
  assert.equal(T.pending(api).length, 0);
  const p = def.groove.patterns.open(api, 'U', 0);
  def.groove.patterns.keep(api, 'U', 0, p);
  assert.equal(T.pending(api).length, 0, 'a pattern kept as it was is no change');
  def.groove.patterns.keep(api, 'U', 0, { ...p, name: 'NEW', events: p.events.slice(1) });
  def.groove.songs.keep(api, 3, { name: 'S', tempo: 90, steps: [{ pattern: 199, repeats: 1 }] });
  const x = Uint8Array.from(g.objectData.setup); x[S.settingIndex('drumIn')] = 2; g.setObjectData('setup', x);
  assert.deepEqual(T.pending(api).map((i) => i.key), ['pat:0', 'song:3', 'setup']);
  assert.equal(sent.filter((m) => m[5] === 0).length, 0);
  // meanwhile, on the unit: another pattern, another setting
  sim.state.memory.patterns[50] = S.presetPattern(9); sim.state.memory.head[0x82dd - M.BASE] = 1;
  eq(await T.sendChanges(api), []);
  const m = sim.state.memory;
  assert.equal(M.decodePattern(m.patterns[0]).name.trim(), 'NEW');
  eq(m.patterns[50], S.presetPattern(9));
  assert.deepEqual(M.decodeSong(m.songs[3]).steps, [{ preset: 1, number: 49, b: 1, fill: null }]);
  assert.equal(m.head[0x82c9 - M.BASE], 2); assert.equal(m.head[0x82dd - M.BASE], 1);
  assert.equal(T.pending(api).length, 0);
  // what the unit had before can go back
  await memory.actions[1].run(api);
  assert.equal(sim.state.memory.songs[3], null);
  assert.ok(st.before);
}));

test('SR-16: nothing is written when the read fails, the user says no, or something plays', async () => fast(async () => {
  const d = device(); await T.readMemory(d.api);
  S.keep(d.st, 'patterns', 9, S.presetPattern(1));
  const writes = () => d.sent.filter((m) => m[5] === 0).length;
  d.sim.state.playing = true;
  await assert.rejects(T.sendChanges(d.api), /did not send its memory/);
  d.sim.state.playing = false; d.st.playing = true;
  await assert.rejects(T.sendChanges(d.api), /Stop playing/);
  d.st.playing = false; d.api.confirm = async () => false;
  assert.equal(await T.sendChanges(d.api), null);
  assert.equal(writes(), 0);
  assert.equal(T.pending(d.api).length, 1, 'the change is still there');
}));

test('SR-16: user and preset drum sets: play, store', async () => fast(async () => {
  const d = device();
  await set.slots.play(d.api, 'P', 12);
  eq(d.sim.state.set, S.presetSet(12));
  await set.slots.play(d.api, 'U', 4);
  await set.actions[0].run(d.api); // into 07 (the form's answer)
  eq(S.userSet(d.sim.state.memory.head, 7), S.userSet(d.sim.state.memory.head, 4));
  assert.equal(set.slots.names('P', d.api.ctx).length, 50);
}));

test('SR-16: the editor plays with the pattern\'s own set and puts the old one back', async () => fast(async () => {
  const d = device(), pv = def.groove.preview;
  const p = def.groove.patterns.open(d.api, 'P', 20);
  await assert.rejects(pv.prepare(d.api, p, {}), /DRUM IN/);
  d.sim.state.memory.head[0x82c9 - M.BASE] = 1; await T.readMemory(d.api);
  const was = d.sim.state.set;
  assert.equal(await pv.prepare(d.api, p, { current: () => true }), true);
  eq(d.sim.state.set, S.setAt(d.st, p.drumSet));
  await assert.rejects(T.rewrite(d.api, { title: '', text: '', button: '', change: (m) => m }), /Stop playing/);
  await pv.finish(d.api);
  eq(d.sim.state.set, was);
  // two pads on one note: every row has its own
  d.sim.state.memory.head[0x82cc - M.BASE] = 36; await T.readMemory(d.api);
  assert.equal(new Set(S.padNotes(d.st)).size, 12);
}));

test('SR-16: a song step plays the main part, then its fill; the downbeat after it is the fill\'s', () => {
  const ev = (part, tick) => ({ part, tick, note: part === 'M' ? 36 : 49, vel: 127 });
  const p = { length: 384, parts: [{ key: 'M' }, { key: 'F' }], events: [ev('M', 0), ev('F', 0), ev('M', 96), ev('F', 96), ev('M', 200), ev('F', 200)] };
  const at = (x) => x.events.map((e) => [e.tick, e.note]);
  assert.deepEqual(at(S.stepPattern({ fill: 0 }, p)), [[0, 36], [96, 36], [200, 36]]);
  const f = { fill: 2, tick: 0 };
  assert.deepEqual(at(S.stepPattern(f, p)), [[0, 36], [96, 49], [200, 49]]);
  assert.deepEqual(at(S.stepPattern({ fill: 0 }, p, { step: f, pattern: p })), [[0, 49], [96, 36], [200, 36]]);
});

test('SR-16: a song with fills through the groove pages\' own player and MIDI file (one pattern with a fill, then without)', () => {
  const st = S.stateOf({}), G = def.groove.songs, get = (v) => S.patternModel(S.presetPattern(v - 100), st);
  const song = { name: 'X', steps: [{ pattern: 105, fill: 2, tick: 0 }, { pattern: 105, fill: 0, tick: 0 }, { pattern: 105, fill: 0, tick: 0 }] };
  const plays = songStepPatterns(song, get, G.stepPattern), raw = M.decodePattern(S.presetPattern(5));
  assert.equal(plays[0].events.length, raw.main.filter((h) => h.tick < 96).length + raw.fill.filter((h) => h.tick >= 96).length);
  const crash = (p) => p.events.some((e) => e.tick === 0 && e.note === 49);
  assert.deepEqual(plays.map(crash), [false, true, false]);
  assert.equal(plays[2].events.length, raw.main.length);
  const flat = flattenSong(song, get, { stepPattern: G.stepPattern }).pattern;
  assert.equal(flat.events.length, plays.reduce((a, p) => a + p.events.length, 0));
  const { bytes } = songToSmf(song, get, { stepPattern: G.stepPattern });
  let ons = 0; for (let i = 0; i + 2 < bytes.length; i++) if ((bytes[i] & 0xf0) === 0x90 && bytes[i + 2]) ons++;
  assert.ok(ons >= flat.events.length, `${ons} note ons in the file`);
});

test('SR-16: library items, dump and translator', () => {
  const d = device(), msgs = [M.memoryMessage(M.buildMemory(d.sim.state.memory)), S.msg.set(S.presetSet(3))].map((m) => Uint8Array.from(m));
  const items = def.libraryItems(msgs);
  assert.equal(items.length, 1 + 50 + 1);
  assert.match(items[0].name, /6 patterns, 1 songs/);
  for (const it of items) { const o = def.objects.find((x) => x.key === it.object); eq(o.fromSyx(it.msgs.map((m) => Uint8Array.from(m))), it.data); assert.ok(o.toCommon(it.data)); }
  for (const s of def.fullDump) { assert.ok(s.entry); assert.ok(msgs.some((m) => s.accept(m))); }
  const c = set.toCommon(S.presetSet(5));
  eq(set.fromCommon(c, set.init()).data, S.presetSet(5));
  delete c.extra;
  const back = set.fromCommon(c, set.init()).data;
  for (let p = 0; p < 12; p++) { assert.equal(back[3 * p], S.presetSet(5)[3 * p]); assert.equal(back[3 * p + 2] >> 5, S.presetSet(5)[3 * p + 2] >> 5); }
  const other = set.fromCommon({ kind: 'rhythm', notes: [{ note: 35, name: 'Power Kick', pan: -1 }, { note: 99, name: 'x' }] }, set.init());
  assert.ok(other.data[0] <= 48 && /Ki?c?k|Foot|Kik/.test(SOUNDS[other.data[0]])); assert.equal(other.data[2] >> 5, 6, 'left');
  assert.ok(other.report.dropped.length && other.report.approximated.length);
});

test('SR-16: a memory so full that the unit would spoil its longest pattern is not sent; what was read can go back', async () => fast(async () => {
  const d = device(), big = (n) => M.encodePattern({ ...M.decodePattern(S.presetPattern(0)), beats: 4, main: Array.from({ length: n }, (_, i) => ({ tick: Math.floor(i / 12), pad: i % 12, vel: 3 })) });
  await T.readMemory(d.api);
  const m = d.sim.state.memory; for (let i = 10; i < 100 && M.heapRoom(m) > 1200; i++) m.patterns[i] = big(1000);
  assert.ok(M.heapFree(m) < 0 && M.heapRoom(m) > 0);
  await T.readMemory(d.api);
  const writes = () => d.sent.filter((x) => x[5] === 0).length;
  S.keep(d.st, 'patterns', 9, big(100));
  await assert.rejects(T.sendChanges(d.api), /Too full, nothing was sent/);
  assert.equal(writes(), 0); assert.equal(T.pending(d.api).length, 1);
  S.clearEdits(d.st); S.keep(d.st, 'patterns', 10, null); // less than before is fine
  eq(await T.sendChanges(d.api), []);
  await memory.actions[1].run(d.api); // Put back: the full one again
  assert.ok(d.sim.state.memory.patterns[10]);
}));
