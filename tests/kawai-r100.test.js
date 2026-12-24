// Kawai R-100 editor against its simulated unit: the memory message, patterns, songs, overdubs, live sounds and keys, sending,
// the details page, the translators. Against its own OS: kawai-r100-emu.test.js.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, settle, byText } from './helpers/fakedom.js';
const restore = installFakeDom();
after(() => restore());
const { default: def } = await import('../js/devices/defs/kawai-r100.js');
const M = await import('../js/devices/defs/kawai-r100-memory.js');
const S = await import('../js/devices/defs/kawai-r100-model.js');
const { readParam, writeParam, formatParam } = await import('../js/core/model/memmap.js');
const T = def._test, { groove } = T, u8 = (x) => Uint8Array.from(x);

function bench({ ask = (t) => t !== 'Did it say RECEIVED?' } = {}) {
  const sim = def.simulate(), subs = new Set(), sent = [], live = [], asked = [], said = [], events = {}, state = { tamper: null };
  const g = {
    def, demo: true, connected: true, entry: { model: 'R-100' }, objectData: {}, loadedKeys: new Set(), sim,
    transport: { sim, on: (_t, f) => { subs.add(f); return () => subs.delete(f); }, _reply: (m) => setTimeout(() => [...subs].forEach((f) => f(state.tamper?.(m) ?? m)), 1) },
    client: { send: async (b) => { sent.push(b); sim.handle(b); }, sendNow: (b) => { live.push(b); sim.handle(b); }, on() {}, off() {} },
    on: (e, f) => { (events[e] ??= new Set()).add(f); return () => events[e].delete(f); }, emit: (e, x) => events[e]?.forEach((f) => f(x)),
    setObjectData(k, d) { this.objectData[k] = u8(d); this.loadedKeys.add(k); }, setBusy() {}, error: (e) => { throw e; }, can: () => true,
  };
  g.ctx = { channel: 0, loaded: g.loadedKeys };
  const api = { g, ctx: g.ctx, get data() { return g.objectData.memory; }, toast: (t) => said.push(t), confirm: async (title, text) => { asked.push([title, text]); return ask(title, text); }, send: (l) => l.forEach((m) => g.client.sendNow(m)), refresh() {} };
  return { g, api, sim, sent, live, asked, said, state, st: M.stateOf(g) };
}

test('R-100: the memory message comes back byte for byte, and a damaged one is refused', () => {
  const raw = def.simulate().panel()[0], m = M.parseDump(raw);
  assert.deepEqual(M.buildDump(m), raw); assert.ok(def.recognise(raw)); assert.match(def.describe(raw), /5 patterns, 2 songs, 1 chains/);
  assert.equal(M.buildDump(M.emptyMemory()).length, 2233);
  for (const bad of [raw.slice(0, -1), u8([...raw.slice(0, 700), 0xf7]), u8([...raw.slice(0, 8), 9, ...raw.slice(9)]), raw.map((v, i) => (i === raw.length - 3 ? 3 : v))]) { assert.throws(() => M.parseDump(bad)); assert.ok(!def.recognise(bad)); }
  assert.match(def.describe(u8([...raw.slice(0, 700), 0xf7])), /damaged/);
  const full = M.emptyMemory(); full.patterns[0] = M.encodePattern({ bars: 1, beats: 4, unit: 4, hits: Array.from({ length: 3300 }, () => ({ tick: 0, vel: 1, inst: 1, tune: 8, pan: 8 })) });
  assert.throws(() => M.buildDump(full), /Too much/); assert.equal(M.parseDump(M.buildAny(full)).patterns[0].length, full.patterns[0].length);
  assert.equal(def.libraryItems([raw, M.setMessage(0, 'pan', 3, 4)]).length, 1);
  assert.match(def.sendQuestion([raw]).text, /EXCLUSIVE/); assert.equal(def.sendQuestion([M.setMessage(0, 'pan', 3, 4)]), null);
});

test('R-100: patterns of every time signature keep their hits', () => {
  const bytes = (x) => [...M.encodePattern(x)];
  assert.deepEqual(bytes({ bars: 1, beats: 4, unit: 4, hits: [] }), [1, 4, 4, 0, 1, 16, 0, 0xc3, 0xc4]);
  assert.deepEqual(bytes({ bars: 2, beats: 3, unit: 4, hits: [] }), [2, 3, 4, 0x90, 0, 0x18, 0, 0xc2, 0xc2, 0xc4]);
  for (const unit of M.UNITS) for (const beats of [1, 2, 3, 4, 5, 7, 9, 12, 16, 17, 33, 99]) {
    const len = 3 * M.barTicks(beats, unit), hits = [0, 1, len / 3 - 1, len / 3, len >> 1, len - 1].map((tick, i) => ({ tick, vel: i, inst: i, tune: i, pan: 15 - i }));
    const d = M.decodePattern(M.encodePattern({ bars: 3, beats, unit, hits }));
    assert.deepEqual(d.hits, [...hits].sort((a, b) => a.tick - b.tick), `${beats}/${unit}`); assert.deepEqual([d.bars, d.beats, d.unit], [3, beats, unit]);
  }
  const p = S.patternModel(def.simulate().state.memory.patterns[4]); assert.deepEqual(p.timeSig, [7, 8]);
  assert.deepEqual(S.patternBytes(p, S.initSounds(), S.initKeys()), { data: def.simulate().state.memory.patterns[4], foreign: 0 });
  // a new hit takes the tune and pan its instrument has; a note of the key map finds its instrument; others are left out
  const s = S.initSounds(); s[4 * 2 + 2] = 3;
  const r = S.patternBytes({ ...p, events: [{ part: 'R', tick: 5, note: 45, vel: 90 }, { part: 'R', tick: 6, note: 47, vel: 90 }, { part: 'R', tick: 7, note: 5, vel: 90 }] }, s, S.initKeys());
  assert.equal(r.foreign, 1); assert.deepEqual(M.decodePattern(r.data).hits.map((h) => [h.inst, h.tune, h.pan]), [[2, 3, 14], [3, 8, 9]]);
});

test('R-100: songs, repeats, jumps, overdubs', () => {
  const m = def.simulate().state.memory, s = M.decodeSong(m.songs[0]);
  assert.deepEqual(M.encodeSong(s), m.songs[0]); assert.equal(M.encodeSong({ ...s, steps: [] }), null);
  assert.deepEqual(S.playOrder(s), [0, 1, 0, 1, 2, 3, 4]);
  const cut = M.decodeSong(M.encodeSong({ ...s, name: 'abc→(π', steps: s.steps.slice(0, 1) })); assert.equal(cut.name, 'ABC→ π'); assert.deepEqual([cut.repeats.length, cut.overdub.hits.length], [0, 1]);
  assert.deepEqual(M.decodeSong(M.encodeSong({ ...s, steps: [{ pattern: 99, levelBy: -99, tempoBy: -50 }, { pattern: 1, levelBy: 99, tempoBy: 50 }] })).steps.map((x) => [x.levelBy, x.tempoBy]), [[-99, -50], [99, 50]]);
  const at = (i) => m.patterns[i], o = S.overdubModel(m.songs[0], at);
  assert.equal(o.length, 192 * 7); assert.deepEqual(o.events.map((e) => [e.tick, e.note, e.tune]), [[0, 49, 8], [192 * 6 + 144, 49, 6]]);
  assert.deepEqual(S.overdubBytes(o, m.songs[0], at, S.initSounds(), S.initKeys()), { data: m.songs[0], foreign: 0 });
  const more = S.overdubBytes({ ...o, events: [...o.events, { part: 'O', tick: 200, note: 38, vel: 9 }] }, m.songs[0], at, S.initSounds(), S.initKeys()); assert.equal(more.foreign, 1); assert.deepEqual(more.data, m.songs[0]);
  assert.equal(M.decodeSong(S.overdubBytes({ ...o, events: [] }, m.songs[0], at, S.initSounds(), S.initKeys()).data).overdub, null);
});

test('R-100: sounds and keys go out live and follow the unit', () => {
  const x = bench();
  for (const obj of [T.sounds, T.keys]) for (const p of obj.params) {
    const d = obj.init();
    for (const v of p.options ? [0, 23, 24] : [p.min, p.max]) { writeParam(d, p, v); assert.equal(readParam(d, p), v); x.g.client.sendNow(obj.sendParam(p, v)); assert.equal(obj === T.keys ? x.sim.state.keys[p.keyNo] : x.sim.state.sounds[p.offset], v, p.key); }
  }
  const d = T.sounds.init(); T.sounds.sendAll.build(d).forEach((m) => x.g.client.sendNow(m)); assert.deepEqual(x.sim.state.sounds, d);
  const k = T.keys.init(); T.keys.sendAll.build(k).forEach((m) => x.g.client.sendNow(m)); assert.deepEqual(x.sim.state.keys, k);
  assert.equal(T.sounds.receive(M.setMessage(0, 'pan', 3, 4), d)[15], 4); assert.equal(T.sounds.receive(M.noteMessage(0, 3, 4), d), null); assert.equal(T.keys.receive(M.noteMessage(0, 38, 0x7f), k)[38], 24); assert.equal(T.keys.receive(M.noteMessage(0, 38, 0), k), null);
  assert.equal(formatParam(T.sounds.params.find((p) => p.key === 'tune0'), 5, d), '-3 semitones');
  for (const [i, n] of S.NOTE.entries()) assert.equal(k[n], i, 'the note an instrument sends plays it');
  assert.equal(def.describe(M.setMessage(0, 'sens', 13, 2)), 'R-100 HHOP SENS 2');
});

test('R-100: a change goes into a fresh read; what changed on the unit stays', async () => {
  const x = bench({ ask: () => true });
  await T.readMemory(x.api); assert.equal(T.pending(x.api).length, 0);
  const p = groove.patterns.open(x.api, 'P', 0); groove.patterns.keep(x.api, 'P', 0, { ...p, events: p.events.filter((e) => e.note !== 38) });
  const s = groove.songs.open(x.api, 100); groove.songs.keep(x.api, 100, { ...s, steps: [...s.steps, { pattern: 0, levelBy: 0, tempoBy: 0 }] });
  assert.match(groove.songs.patternChoices(x.g.ctx)[0][1], /SONG 00 DEMO/); groove.songs.open(x.api, 5); assert.match(groove.songs.patternChoices(x.g.ctx)[3][1], /PTN 03 2 bars 3\/4/);
  assert.deepEqual(T.pending(x.api).map((i) => i.label), ['PTN 00', 'CHAIN 0']);
  x.sim.state.memory.songs[7] = x.sim.state.memory.songs[1];
  assert.deepEqual(await T.sendChanges(x.api), []);
  assert.deepEqual(x.asked.map((a) => a[0]), ['Send to the R-100', 'Now the way back', 'Did it say RECEIVED?']);
  assert.ok(x.sim.state.memory.songs[7]); assert.equal(M.decodeSong(x.sim.state.memory.chains[0]).steps.length, 3); assert.equal(M.decodePattern(x.sim.state.memory.patterns[0]).hits.length, 10); assert.equal(T.pending(x.api).length, 0);
});

test('R-100: nothing goes out after a bad read, and a send that broke off is repaired', async () => {
  const x = bench(); await T.readMemory(x.api); const before = structuredClone(x.sim.state.memory);
  M.keep(x.st, 'patterns', 9, before.patterns[1]);
  x.state.tamper = (m) => u8([...m.slice(0, 900), 0xf7]); await assert.rejects(T.sendChanges(x.api), /incomplete/); assert.equal(x.sent.length, 0); x.state.tamper = null;
  const real = x.g.client.send; x.g.client.send = async (b) => { x.sent.push(b); x.sim.handle(u8([...b.slice(0, 900), 0xf7])); }; // the cable
  assert.match((await T.sendChanges(x.api))[0], /not compared/); assert.equal(x.sim.state.memory.songs.filter(Boolean).length, 0); assert.equal(T.pending(x.api).length, 1);
  x.g.client.send = real; x.asked.length = 0; await T.sendChanges(x.api);
  assert.ok(x.asked.some((a) => a[0] === 'Its memory is empty')); assert.deepEqual(M.differences(before, x.sim.state.memory), ['PTN 09']);
  await T.readMemory(x.api); assert.equal(T.pending(x.api).length, 0);
  const y = bench({ ask: (t) => t !== 'Now the way back' }); M.keep(y.st, 'patterns', 9, before.patterns[1]); assert.equal(await T.sendChanges(y.api), null); assert.equal(y.sent.length, 0); assert.equal(T.pending(y.api).length, 1);
});

test('R-100: the groove pages: overdubs, playing, a song\'s tempo', async () => {
  const x = bench(); await T.readMemory(x.api);
  groove.patterns.keep(x.api, 'O', 9, { ...groove.patterns.open(x.api, 'O', 9), events: [{ part: 'O', tick: 0, note: 38, vel: 1 }] }); assert.match(x.said.at(-1), /no steps/); assert.equal(T.pending(x.api).length, 0);
  const o = groove.patterns.open(x.api, 'O', 1); assert.equal(o.length, 3 * 288); groove.patterns.keep(x.api, 'O', 1, { ...o, events: [{ part: 'O', tick: 300, note: 65, vel: 80 }] });
  assert.deepEqual(M.decodeSong(M.itemAt(x.st, 'songs', 1)).overdub, { inst: 10, hits: [{ tick: 12, whole: 0, bar: 0, step: 1, vel: 80, tune: 8, pan: 12 }] });
  assert.deepEqual([...groove.audition(null, 38, 90, x.g.ctx)[0]], [0x90, 38, 90]);
  x.g.setObjectData('keys', S.initKeys().map((v, n) => (n === 38 ? 24 : v))); assert.equal(groove.audition(null, 38, 90, x.g.ctx)[0][1], 26);
  const song = groove.songs.open(x.api, 0), plays = song.steps.reduce((a, s, i) => [...a, groove.songs.stepPattern(s, { tempo: 120 }, i ? {} : null).tempo], []); assert.deepEqual(plays, [120, 120, 120, 124, 124]);
  groove.songs.open(x.api, 100); const c = groove.songs.pattern(x.api, 0); assert.equal(c.length, 192 * 10);
  assert.equal(groove.songs.pattern(x.api, 50), null);
});

test('R-100: the details page changes bars, names, repeats and copies', async () => {
  const x = bench(), { detailsPage } = await import('../js/devices/defs/kawai-r100-details.js'); await T.readMemory(x.api);
  const root = document.createElement('div'), page = detailsPage(root, x.g, def); await settle();
  const inputs = (re) => root.findAll((e) => e.tagName === 'INPUT' && re.test(e.title ?? e.getAttribute?.('title') ?? ''));
  const button = (t) => byText(root, 'button', t), fire = (el, type) => el.dispatchEvent(new Event(type));
  const bars = inputs(/^BAR/)[0]; bars.value = '3'; fire(bars, 'change');
  assert.equal(M.itemAt(x.st, 'patterns', 0)[0], 3);
  button('Songs').click(); const name = inputs(/Up to 16/)[0]; name.value = 'new name'; fire(name, 'input'); assert.equal(name.value, 'NEW NAME'); fire(name, 'change');
  button('Add a jump').click(); button('Remove the overdub').click();
  const s = M.decodeSong(M.itemAt(x.st, 'songs', 0)); assert.deepEqual([s.name, s.jumps.length, s.repeats.length, s.overdub], ['NEW NAME', 1, 1, null]);
  button('Chains').click(); button('Clear').click(); assert.equal(M.itemAt(x.st, 'chains', 0), null);
  page.destroy();
});

test('R-100: translators', () => {
  const s = T.sounds, d = s.init().map((v, i) => (i % 4 === 2 ? i % 16 : v)), c = s.toCommon(d); assert.equal(c.notes.length, 24); assert.deepEqual(s.fromCommon(c, s.init()).data, d);
  delete c.extra; const back = s.fromCommon(c, s.init()).data; for (let i = 0; i < 24; i++) for (const k of [0, 2, 3]) assert.equal(back[4 * i + k], d[4 * i + k], `${S.INST[i][0]} ${k}`);
  const r = s.fromCommon({ kind: 'rhythm', notes: [{ note: 36, name: 'Kick', level: 1, coarse: -3, pan: -1 }, { note: 81, name: 'Open Triangle' }] }, s.init()); assert.deepEqual([...r.data.slice(0, 4)], [15, 8, 5, 1]); assert.match(r.report.dropped.join(), /1 drum/);
  for (const key of ['keys', 'memory']) { const o = def.objects.find((x) => x.key === key), v = o.init(); assert.deepEqual(o.fromCommon(o.toCommon(v)).data, v); assert.ok(o.fromCommon({ osc: [] }).report.dropped.length); }
  const mem = T.memory, raw = def.simulate().panel()[0]; assert.deepEqual(mem.toSyx(mem.fromSyx([raw])), raw); assert.equal(mem.params.map((p) => p.dynamic(mem.fromSyx([raw])).options[0][1])[2], '1 of 10');
});

test('R-100: registered, as a drum machine', async () => {
  const { DEF_IDS, getDevice } = await import('../js/devices/registry.js'), { deviceFamily } = await import('../js/devices/families.js');
  assert.ok(DEF_IDS.includes('kawai-r100')); assert.equal(deviceFamily(getDevice('kawai-r100')), 'drum');
});
