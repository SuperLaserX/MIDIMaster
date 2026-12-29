// The Dynacord DRP 20 editor: bytes, limits, messages, what it never sends, and the page's rules. Against the unit's own
// program: tests/dynacord-drp20-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/dynacord-drp20.js';
import * as M from '../js/devices/defs/dynacord-drp20-data.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';

const { program, patches, maps } = T;
const session = () => { const data = {}; return { ctx: () => ({ channel: 2, data }), g: { objectData: data, get ctx() { return { channel: 2, data }; } } }; };
const view = (p, d, ctx) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });

test('DRP 20: every algorithm shows its own settings only, once each, under the unit\'s names', () => {
  for (const alg of M.upTo(26)) {
    const d = M.initProgram(alg), shown = program.params.map((p) => view(p, d)).filter((p) => !p.hidden && p.group !== 'Program');
    assert.deepEqual(shown.map((p) => p.label).sort(), M.ALGORITHMS[alg][2].filter((s) => s[1] >= 0).map((s) => T.small(s[0])).sort(), M.ALGORITHMS[alg][0]);
    assert.deepEqual(M.fit(d), d);
    for (const p of shown) for (const v of [p.min ?? 0, p.max ?? p.options.length - 1]) {
      const e = Uint8Array.from(d); writeParam(e, p, v);
      assert.equal(readParam(e, p), v, `${M.ALGORITHMS[alg][0]} ${p.label} ${v}`); assert.deepEqual(M.fit(e), e); assert.ok(formatParam(p, v));
    }
  }
});
test('DRP 20: values as the unit writes them', () => {
  const t = (kind, v) => M.KINDS[kind].format(v);
  assert.deepEqual([t('level', 0), t('level', 1), t('level', 100), t('tone', 0), t('feedback', 0), t('damp', 50), t('decay', 0), t('decay', 199), t('depth', 101), t('speed', 100), t('ratio', 62)],
    ['OFF', '-79 dB', '20 dB', '-25 dB', '-99 %', 'x 2.00', 'OFF', '99 dB', '100 %', '10.0 Hz', 'x 0.62']);
  assert.deepEqual([1, 999, 1230, 60000].map((v) => t('gate', v)), ['1 ms', '999 ms', '1.23 s', '60.0 s']);
  assert.equal(M.KINDS.gate.parse('1.239 s'), 1230); assert.equal(M.KINDS.gate.parse('250 ms'), 250);
  for (let ms = 0; ms <= 1402; ms++) assert.equal(M.msOf(M.samples(ms)), ms);
  assert.equal(M.msOf(-M.samples(34)), -34);
});
test('DRP 20: settings that depend on others are brought into range', () => {
  const d = M.initProgram(1), l = M.find(d, 'DELAY-TIME LEFT'), r = M.find(d, 'DELAY-TIME RIGHT');
  M.put(d, l, 49219); M.put(d, r, 49219); const f = M.fit(d); assert.equal(M.get(f, l) + M.get(f, r), 0xe975);
  const e = M.initProgram(5), echo = M.find(e, 'ECHO DELAYTIME'); M.put(e, echo, 50000); e[M.FLAGS + 8] = 214;
  assert.ok(M.msOf(M.get(M.fit(e), echo)) < 20, 'the largest room leaves the echo next to nothing');
  const c = M.initProgram(4), off = M.find(c, 'REFL.-REV. DELAY'); M.put(c, off, -20000); assert.equal(M.get(M.fit(c), off), -1195);
  assert.deepEqual(M.fit(M.fit(new Uint8Array(44).fill(255))), M.fit(new Uint8Array(44).fill(255)));
});
test('DRP 20: a new algorithm keeps the settings both have; LOOP and MONO SERIES switch the originals off', () => {
  const d = M.initProgram(4); M.put(d, M.find(d, 'ROOM-SIZE'), 120); M.put(d, M.find(d, 'DECAY'), 90);
  const e = M.withAlgorithm(d, 5); assert.equal(M.get(e, M.find(e, 'ROOM-SIZE')), 120); assert.equal(M.get(e, M.find(e, 'DECAY')), 90); assert.equal(M.get(e, M.find(e, 'ECHO FEEDBACK')), 119);
  const [l, r] = ['levels2level', 'levels3level'].map((k) => program.params.find((p) => p.key === k));
  M.setConnection(e, 1); assert.ok(l.dynamic(e).readOnly && r.dynamic(e).readOnly); M.setConnection(e, 2); assert.ok(!l.dynamic(e).readOnly && r.dynamic(e).readOnly);
  assert.equal(M.connection(M.fit(e)), 2); M.setConnection(e, 0); assert.equal(e[M.FLAGS], 0);
});
test('DRP 20: messages there and back; only whole ones are taken', () => {
  const d = M.withName(M.initProgram(20), 'MY ROOM'), m = M.programMsg(7, d);
  assert.equal(m.length, 5 + 88 + 1); assert.deepEqual([...m.slice(0, 5)], [0xf0, 0x30, 0x14, 0, 7]); assert.ok(m.slice(1, -1).every((v) => v < 128));
  assert.deepEqual(M.parse(m), { kind: 'program', n: 7, data: d }); assert.equal(M.nameOf(d), 'MY ROOM');
  assert.equal(M.parse(M.patchesMsg(M.initPatches())).kind, 'patches'); assert.deepEqual(M.parse(M.mapMsg(4, M.initMaps())).n, 4);
  for (const k of [1, m.length - 2]) assert.equal(M.parse(Uint8Array.from([...m.slice(0, k), ...m.slice(k + 1)])), null);
});
test('DRP 20: messages that can hang the unit or overwrite its working memory never go out', () => {
  const map5 = M.mapMsg(0, M.initMaps()); map5[4] = 5;
  for (const m of [[0xff], [0xf0, 0x30, 0x14, 0x0b, 0xf7], [0xf0, 0x30, 0x14, 0x03, 1, 0xf7], [0xf0, 0x30, 0x14, 0, 0, 1, 0xf7], map5]) { assert.ok(def.neverSend(Uint8Array.from(m))); assert.ok(def.skipOnSend(Uint8Array.from(m))); }
  for (const m of [M.programMsg(127, M.initProgram()), M.patchesMsg(M.initPatches()), M.mapMsg(4, M.initMaps()), Uint8Array.from([0xc0, 1])]) assert.equal(def.neverSend(m), null);
});
test('DRP 20: edits go out only while they are heard, after one question; Send and Store ask', async () => {
  const s = session(), d = M.initProgram(), sent = [];
  assert.equal(program.sendParam(null, 0, d, s.ctx()), null); assert.match(program.sendAll.question(d, s.ctx()), /128/);
  const api = { g: s.g, data: d, confirm: async () => false, send: (l) => sent.push(...l) };
  assert.equal(await program.actions[0].run(api), false); assert.equal(sent.length, 0);
  assert.equal(await program.actions[0].run({ ...api, confirm: async () => true }), true);
  assert.deepEqual(sent.map((m) => Array.from(m.slice(0, 5))), [[0xf0, 0x30, 0x14, 0, 127], [0xc2, 127]]);
  assert.equal(program.sendParam(null, 0, d, s.ctx()).length, 2); assert.equal(program.sendAll.question(d, s.ctx()), null);
  assert.equal(session().ctx() && program.sendParam(null, 0, d, session().ctx()), null, 'another session starts without');
  assert.match(program.slots.storeQuestion(0, 4, s.ctx()), /005/);
  assert.ok(patches.sendAll.question() && maps.sendAll.question());
});
test('DRP 20: programs sent from here are remembered with their names, for Edit, in the next session too', async () => {
  const value = {}, names = []; let hear;
  const open = () => { const data = {}, g = { demo: false, objectData: data, offs: [], host: { device: { value, update: (x) => Object.assign(value, x) } }, transport: { on: (_t, f) => { hear = f; return () => {}; } }, setSlotName: (...a) => names.push(a), get ctx() { return { data }; } }; def.opened(g); return g; };
  const g = open(), d = M.withName(M.initProgram(9), 'KEPT');
  assert.ok(program.slots.cannotRead(0, 3, g.ctx)); await assert.rejects(program.slots.fetch({ ctx: g.ctx }, 0, 3));
  hear({ dir: 'out', data: program.slots.store(0, 3, g.ctx, d) }); assert.deepEqual(names, [['program', 0, 3, 'KEPT']]);
  for (const off of g.offs) off();
  const h = open(); assert.equal(program.slots.cannotRead(0, 3, h.ctx), null); assert.deepEqual(await program.slots.fetch({ ctx: h.ctx }, 0, 3), d);
  const target = view(patches.params.find((p) => p.key === 'p0.target'), Uint8Array.from([3, 1, 100, 0]), h.ctx); assert.equal(target.options[5][1], '6 Delay ratio');
  for (const off of h.offs) off();
});
test('DRP 20: factory programs need the user\'s firmware; they are found in it by their names', async () => {
  assert.equal(M.FACTORY_NAMES.length, 100); assert.ok(program.slots.cannotRead(1, 0, {}));
  const rom = new Uint8Array(65536).fill(0x11);
  M.upTo(100).forEach((i) => rom.set(M.withName(M.initProgram(i % 26), M.FACTORY_NAMES[i]), 0x9000 + i * 44));
  const t = await def.firmware.read([{ name: 'x.bin', bytes: rom }]); def.firmware.use(t);
  try { assert.equal(program.slots.cannotRead(1, 0, {}), null); assert.equal(M.nameOf(await program.slots.fetch({ ctx: session().ctx() }, 1, 41)), M.FACTORY_NAMES[41]); } finally { def.firmware.clear(); }
});
test('DRP 20: demo unit, library items, questions and names of messages', () => {
  const u = def.simulate(), d = M.withName(M.initProgram(3), 'HELLO');
  u.handle(M.programMsg(9, d)); u.handle([0xc0, 9]); assert.deepEqual(u.state.playing, d);
  const list = [M.programMsg(9, d), ...maps.sendAll.build(M.initMaps()), M.patchesMsg(M.initPatches())], items = def.libraryItems(list);
  assert.deepEqual(items.map((i) => i.object), ['program', 'maps', 'patches']); assert.equal(items[1].msgs.length, 5); assert.deepEqual(items[1].data, M.initMaps());
  assert.match(def.sendQuestion(list), /1 user program.*controller patches.*5 program change maps/); assert.equal(def.describe(list[0]), 'DRP 20 user program 010: HELLO');
  assert.deepEqual(maps.fromSyx(list), M.initMaps()); assert.deepEqual(program.fromSyx(list), d);
});
test('DRP 20: the translator keeps its own programs exact and makes a reverb, an echo or a chorus of others', () => {
  const d = M.withName(M.initProgram(20), 'X'); assert.deepEqual(program.fromCommon(program.toCommon(d)).data, d);
  const of = (effects) => { const { data } = program.fromCommon({ name: 'A', effects }, M.initProgram()); assert.deepEqual(M.fit(data), data); return M.ALGORITHMS[data[M.ALG]][0]; };
  assert.equal(of({ reverb: { type: 'HALL', seconds: 2 } }), 'ROOM-REVERB'); assert.equal(of({ reverb: { type: 'PLATE' }, delay: { time: 0.2 } }), 'ECHO + PLATE');
  assert.equal(of({ delay: { ms: 300, feedback: 0.4 } }), 'TWO CHANNEL ECHO'); assert.equal(of({ chorus: { depth: 0.4 } }), 'STEREO-CHORUS'); assert.equal(of({ reverb: { type: 'GATED' } }), 'GATED REVERB');
  for (const alg of M.upTo(26)) assert.ok(JSON.stringify(program.toCommon(M.initProgram(alg))));
});
