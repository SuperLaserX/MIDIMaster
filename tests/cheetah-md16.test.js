// The Cheetah MD16 editor against its simulated unit: messages, memory, pads, patterns, songs, sending, live edits.
// Against its own OS: tests/cheetah-md16-emu.test.js.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, settle, byText } from './helpers/fakedom.js';
const restore = installFakeDom();
after(() => restore());
const { default: def } = await import('../js/devices/defs/cheetah-md16.js');
const M = await import('../js/devices/defs/cheetah-md16-memory.js');
const P = await import('../js/devices/defs/cheetah-md16-params.js');
const S = await import('../js/devices/defs/cheetah-md16-model.js');
const { readParam, writeParam } = await import('../js/core/model/memmap.js');
const { findStepLanes } = await import('../js/devices/generic/step-lanes.js');
const T = def._test, [pads, setup, memory] = def.objects;

/** A device with the simulated unit behind it. ask: the answers to confirm(). */
function bench({ ask = () => true } = {}) {
  const sim = def.simulate(), subs = new Set(), sent = [], events = {};
  const take = (b) => { const x = Uint8Array.from(b); sent.push(x); sim.handle(x); };
  const g = {
    def, demo: true, connected: true, entry: { model: 'MD16' }, objectData: {}, loadedKeys: new Set(), sim, sent,
    transport: { sim, on: (_t, f) => { subs.add(f); return () => subs.delete(f); }, _reply: (m) => setTimeout(() => [...subs].forEach((f) => f(m)), 1) },
    client: { send: async (b) => take(b), sendNow: take, on() {}, off() {} },
    on: (e, f) => { (events[e] ??= new Set()).add(f); return () => events[e].delete(f); }, emit: (e, x) => events[e]?.forEach((f) => f(x)),
    setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); }, setBusy() {}, error: (e) => { throw e; }, can: () => true,
  };
  g.ctx = { channel: 0, loaded: g.loadedKeys };
  const asked = [], said = [];
  g.asked = asked; g.said = said;
  g.api = { g, get data() { return g.objectData.pads; }, toast: (t) => said.push(t), confirm: async (title, text) => { asked.push(title); return ask(title, text); }, send: (l) => l.forEach(take), refresh() {}, form: async () => ({ to: '0' }) };
  return g;
}
const change = (g, obj, key, v) => {
  const p = obj.params.find((x) => x.key === key), d = g.objectData[obj.key];
  assert.ok(writeParam(d, p, v), key);
  const out = obj.sendParam(p, v, d, g.ctx);
  (out ?? []).forEach((m) => g.client.sendNow(m));
  return out;
};
const unit = (g) => M.parseMemory(g.sim.state.memory);

test('MD16: the memory message, its sum, and memories built and read again', () => {
  const mem = def.simulate().state.memory, raw = M.memoryMessage(mem);
  assert.equal(raw.length, M.LENGTH);
  assert.ok(def.recognise(raw)); assert.deepEqual(M.memoryOf(raw), mem);
  const bad = raw.slice(); bad[500] ^= 1; assert.ok(!def.recognise(bad)); assert.match(def.describe(bad), /damaged/);
  assert.match(def.describe(raw), /3 patterns, 1 song/);
  const m = M.parseMemory(mem);
  assert.deepEqual(M.buildMemory(m), mem);
  m.aux = m.pads.slice();
  const two = M.parseMemory(M.buildMemory(m));
  assert.deepEqual(two.aux, m.aux); assert.equal(M.freeBytes(two), M.freeBytes(M.parseMemory(mem)) - M.PADS);
  const full = { ...m, patterns: m.patterns.map(() => M.encodePattern({ ...M.decodePattern(m.patterns[0]) })) };
  assert.throws(() => M.buildMemory(full), /Too much/);
  assert.throws(() => M.parseMemory(new Uint8Array(M.SIZE)), /damaged/);
  assert.deepEqual([...M.STOP], [0xf0, 0x36, 8, 0x0d, 7, 0xf7]);
});

test('MD16: every setting and pad value reads back, in its own bits', () => {
  for (const [obj, list] of [[setup, setup.params], [pads, pads.params.slice(0, 50)]]) {
    for (const p of list) {
      const d = obj.init();
      const vals = p.options ? [p.options[0][0], p.options[p.options.length - 1][0]] : [p.min, p.max];
      for (const v of vals) { if (p.dynamic && ['volume', 'response'].some((k) => p.key.endsWith(k))) continue; const was = d.slice(); writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key); writeParam(d, p, readParam(was, p)); assert.deepEqual(d, was, p.key); }
    }
  }
  const names = setup.params.map((p) => p.key); assert.equal(new Set(names).size, names.length);
  const groups = new Set(setup.layout.map((x) => x.group)); assert.ok(setup.params.every((p) => groups.has(p.group)));
  for (const group of groups) if (setup.groupInfo[group]?.steps !== false) assert.equal(findStepLanes(setup.params.filter((p) => p.group === group), group), null, group);
  // what the editor leaves alone: the memory's own places, the auxiliary pads' bit, the count of rotations, unused bits
  assert.equal(P.MASK[M.at(0xc8)], 0xf7); assert.equal(P.MASK[M.at(0xcf)], 0xf8); assert.deepEqual([...P.MASK.slice(8, 12)], [0, 0, 0, 0]);
});

test('MD16: the pads as a table: six levels, volume or response', () => {
  const d = pads.init(), maps = pads.kit.maps(d);
  assert.deepEqual(maps.map((m) => m.label), ['Level 1', 'Level 2', 'Level 3', 'Level 4 A', 'Level 4 B', 'Level 4 C']);
  assert.equal(maps[4].kit.notes[1].label, 'PAD 50B');
  for (const m of maps) for (const n of m.kit.notes) for (const c of pads.kit.columns) assert.ok(pads.kit.param(m.key, c.key, n.note), `${m.key} ${c.key}`);
  const vol = pads.kit.param('L1', 'volume', 36), res = pads.kit.param('L1', 'response', 36);
  assert.equal(vol.dynamic(d).readOnly, true); assert.equal(res.dynamic(d).readOnly, undefined);
  writeParam(d, pads.kit.param('L1', 'fixed', 36), 1);
  assert.equal(vol.dynamic(d).readOnly, undefined); assert.equal(res.dynamic(d).readOnly, true);
  d[1] = d[0]; // two pads on one note: still 64 rows
  assert.equal(new Set(S.padNotes(d)).size, 64);
});

test('MD16: read, edit, send: everything else on the unit stays, a failed read writes nothing', async () => {
  const g = bench(), A = g.api;
  await T.readMemory(A);
  assert.equal(change(g, pads, 's0.tuning', 80), null, 'nothing is sent by itself');
  change(g, setup, 'tempo', 99);
  const st = T.stateOf(g), G = def.groove;
  const p = G.patterns.open(A, 'U', 0);
  p.events.push({ part: 'M', tick: 12, note: 36, vel: 127, gate: 12, postQ: 1 });
  G.patterns.keep(A, 'U', 0, p);
  const s = G.songs.open(A, 1); s.steps.push({ pattern: 1, repeats: 4 }); G.songs.keep(A, 1, s);
  assert.deepEqual(T.pending(A).map((x) => x.key), ['pads:0', 'pat:0', 'song:1', 'setup']);
  assert.match(T.pending(A)[0].detail, /PAD 1/);
  // meanwhile somebody changes it on its panel
  const now = unit(g); S.putSetting(now.head, 'swing', 1); now.pads[M.NOTES + M.SETUP * 5 + 1] = 30; now.patterns[7] = now.patterns[2]; g.sim.state.memory = M.buildMemory(now);
  await T.sendChanges(A);
  const u = unit(g);
  assert.equal(S.setting(u.head, 'tempo'), 99); assert.equal(S.setting(u.head, 'swing'), 1);
  assert.equal(u.pads[M.NOTES + 2], 80); assert.equal(u.pads[M.NOTES + M.SETUP * 5 + 1], 30);
  assert.ok(u.patterns[7]);
  const hit = M.decodePattern(u.patterns[0]).hits.find((h) => h.tick === 12);
  assert.equal(hit.value, 31 | P.HIT.POSTQ); assert.equal(M.decodePattern(u.patterns[0]).sounds[hit.sound][1], 80, 'the pad as it is now');
  assert.deepEqual(M.decodeSong(u.songs[1]).steps, [{ pattern: 1, repeats: 4 }]);
  assert.equal(T.pending(A).length, 0); assert.equal(g.sim.state.errors, 0);
  // Put back
  await memory.actions[1].run(A);
  assert.equal(S.setting(unit(g).head, 'tempo'), 120);
  assert.equal(unit(g).songs[1], null);
  // no answer: nothing is written
  change(g, setup, 'tempo', 77); g.sim.panel = () => { const bad = M.memoryMessage(g.sim.state.memory); bad[99] ^= 1; return [bad]; };
  const n = g.sent.length;
  await assert.rejects(T.sendChanges(A), /incomplete/);
  assert.equal(g.sent.length, n); assert.equal(T.pending(A).length, 1);
});

test('MD16: live edits are off until asked for, and send only the settings and pads', async () => {
  const g = bench(), A = g.api;
  await T.readMemory(A);
  await T.liveOn(A);
  assert.ok(T.stateOf(g).live); assert.ok(g.asked.includes('Live edits'));
  const before = g.sim.state.memory.slice(), out = change(g, pads, 's3.sample', 20);
  assert.deepEqual(out.map((m) => m.length), [1, 2, 4 + 2 * (1 + M.HEAD + M.PADS)]);
  assert.deepEqual([...out[0], ...out[1]], [0xfc, 0xc0, 1], 'quiet first: Stop, then the pattern chosen');
  assert.ok(def.gapAfter(out[0]) >= 200 && def.gapAfter(out[1]) >= 200 && def.gapAfter(out[2]) > 460);
  assert.equal(g.sim.state.memory[M.HEAD + M.NOTES + M.SETUP * 3 + 1], 20);
  assert.deepEqual(g.sim.state.memory.slice(M.HEAD + M.PADS), before.slice(M.HEAD + M.PADS));
  assert.equal(change(g, setup, 'tempo', 130)[2].length, 4 + 2 * (1 + M.HEAD));
  assert.equal(S.setting(unit(g).head, 'tempo'), 130); assert.equal(T.pending(A).length, 0);
  change(g, setup, 'rxStart', 0); // it could not be made quiet any more
  assert.ok(!T.stateOf(g).live); assert.equal(change(g, setup, 'tempo', 131), null);
  await assert.rejects(T.liveOn(A), /RX STRT\/STOP/);
  const off = bench({ ask: () => false }); await T.liveOn(off.api); assert.ok(!T.stateOf(off).live); assert.equal(off.sent.length, 0);
});

test('MD16: patterns keep the sounds of their hits, on the row that fits', async () => {
  const g = bench(), A = g.api; await T.readMemory(A);
  const st = T.stateOf(g), G = def.groove.patterns, was = S.patternAt(st, 0);
  const same = (p) => M.decodePattern(S.patternBytes(p, st, was));
  assert.deepEqual(same(G.open(A, 'U', 0)), M.decodePattern(was));
  for (const k of ['s0.sample', 's41.sample']) change(g, pads, k, 33); // PAD 1 has another sample now: its old hits get a row of their own
  const p = G.open(A, 'U', 0), rows = def.groove.kits(p.parts[0].kit, A).map;
  assert.equal(rows.length, 65); assert.match(rows[64].label, /^No pad 1 GATED KICK/);
  assert.deepEqual(same(p), M.decodePattern(was), 'still the same pattern');
  const e = p.events.find((x) => x.note === rows[64].note); e.note = 36;
  const d = same(p), h = d.hits.find((x) => x.tick === e.tick && d.sounds[x.sound][0] === 33);
  assert.ok(h, 'moved to PAD 1: the sound it has now');
  // the three sounds of a level 4 pad are one hit
  const q = G.open(A, 'U', 20); q.events.push({ part: 'M', tick: 0, note: 36 + 48, vel: 100, gate: 12 });
  st.copy.pads[M.NOTES + M.SETUP * 49 + 1] = 4; st.sets.clear();
  const bytes = S.patternBytes(q, st);
  assert.equal(M.decodePattern(bytes).hits.length, 2); assert.equal(S.patternModel(bytes, st).events.length, 1);
  assert.equal(S.patternBytes(G.open(A, 'U', 30), st), null, 'an empty place stays empty');
  assert.ok(G.lengths({ length: 100 }).some(([v]) => v === 100)); assert.equal(G.grids[0][1], '1/4');
});

test('MD16: names, songs with tempo changes', () => {
  const s = { name: 'My song that is long', steps: [{ pattern: 253, repeats: 255 }], tempo: 120, changes: [{ tempo: 90, at: 300, rate: 9 }, { tempo: 100, at: 4, rate: 0 }] };
  const r = M.decodeSong(M.encodeSong(s));
  assert.equal(r.name, 'My song tha'); assert.deepEqual(r.steps, s.steps); assert.deepEqual(r.changes.map((c) => c.at), [4, 300]);
  assert.deepEqual(M.decodeSong(M.encodeSong({ ...s, tempo: 0, changes: [] })).changes, []);
});

test('MD16: Head Library: its own pads and memory come back whole, another kit gives what is known', () => {
  const d = pads.init(); d[M.NOTES + 2] = 99;
  assert.deepEqual(pads.fromCommon(pads.toCommon(d), pads.init()).data, d);
  const mem = memory.init(); assert.deepEqual(memory.fromCommon(memory.toCommon(mem), memory.init()).data, mem);
  const r = pads.fromCommon({ kind: 'rhythm', notes: [{ note: 36, name: 'Kick', level: 0.5, pan: -1, coarse: 12 }, { note: 38, name: 'Snare' }] }, pads.init());
  assert.equal(P.read(r.data, P.PAD_FIELDS[1], M.NOTES), 15); assert.equal(r.data[M.NOTES + 2], 127); assert.match(r.report.dropped.join(), /1 more sound/);
  const items = def.libraryItems([M.memoryMessage(def.simulate().state.memory)]);
  assert.deepEqual(items.map((x) => x.object), ['memory', 'pads']);
  assert.match(def.sendQuestion([M.memoryMessage(mem)]).text, /replaces all/);
});

test('MD16: the Pattern details page: names, sounds, tempo changes', async () => {
  const g = bench(); await T.readMemory(g.api);
  const { listsPage } = await import('../js/devices/defs/cheetah-md16-lists.js');
  const root = document.createElement('div'), v = listsPage(root, g, def);
  await settle(2);
  assert.match(root.textContent, /BASIC/); assert.match(root.textContent, /3 in this pattern/);
  const box = root.findAll((e) => e.classList?.contains('name-input'))[0];
  box.value = 'NEW'; box.dispatchEvent(new Event('change')); await settle(2);
  const st = T.stateOf(g);
  assert.equal(M.decodePattern(S.patternAt(st, 0)).name, 'NEW');
  byText(root, 'button', 'Songs').click(); await settle(2);
  assert.match(root.textContent, /Tempo changes/);
  byText(root, 'button', 'Add a change').click(); await settle(2);
  assert.equal(M.decodeSong(S.songAt(st, 0)).changes.length, 2);
  v.destroy();
});

test('MD16: registered, as a drum machine', async () => {
  const { DEF_IDS, getDevice } = await import('../js/devices/registry.js'), { deviceFamily } = await import('../js/devices/families.js');
  assert.ok(DEF_IDS.includes('cheetah-md16')); assert.equal(deviceFamily(getDevice('cheetah-md16')), 'drum');
});
