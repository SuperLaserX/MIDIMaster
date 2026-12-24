// Roland TR-707 / TR-727 editor against its simulated unit: the transfer, patterns, tracks, sending, the details page, the
// translator. Against their own programs: roland-tr707-emu.test.js.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, settle, byText } from './helpers/fakedom.js';
const restore = installFakeDom();
after(() => restore());
const M = await import('../js/devices/defs/roland-tr707-memory.js');
const S = await import('../js/devices/defs/roland-tr707-model.js');
const { bench: open, simPort } = await import('./helpers/roland-tr-bench.js');
const DEFS = { 'TR-707': (await import('../js/devices/defs/roland-tr707.js')).default, 'TR-727': (await import('../js/devices/defs/roland-tr727.js')).default };
const hex = (b) => Buffer.from(b).toString('hex'), u8 = (x) => Uint8Array.from(x);
const bench = (def, o) => { const sim = def.simulate(), x = open(def, simPort(sim), o); return { ...x, sim: sim.state, st: M.stateOf(x.g) }; };
/** A repeatable random memory, every byte of it (the mark and the track ends fit). */
function noise(seed = 1) {
  let r = seed; const next = () => (r = (r * 1103515245 + 12345) & 0x7fffffff) >> 16 & 255, d = u8(Array.from({ length: M.SIZE }, next));
  d.set([0x70, 0x7a], 0xe00); [100, 100, 700, 998].forEach((e, i) => { d[0xde6 + 2 * i] = e >> 8; d[0xde7 + 2 * i] = e & 255; });
  return d;
}

test('memory: every byte comes back, blocks and image', () => {
  for (let i = 1; i < 6; i++) {
    const d = noise(i), m = M.parseMemory(d);
    assert.deepEqual(M.buildMemory(m), d); assert.deepEqual(M.imageOf(M.dataMessages(d)), d);
    assert.deepEqual(m.tracks.map((t) => t.length), [100, 0, 600, 298]); assert.equal(M.usedBars(m), 998);
    assert.deepEqual(M.differences(m, M.parseMemory(M.buildMemory({ ...m, raw: null }))), []);
  }
  const msgs = M.dataMessages(noise()); assert.equal(msgs.length, 15); assert.ok(msgs.every((x) => x.length === 519));
  assert.equal(M.imageOf(msgs.slice(1)), null);
  const hurt = u8(msgs[3]); hurt[200] ^= 1; assert.equal(M.parseData(hurt), null); assert.equal(M.imageOf([...msgs.slice(0, 3), hurt, ...msgs.slice(4)]), null);
  assert.deepEqual(M.sendMessages(noise()).map(M.kindOf), ['wsf', ...Array(14).fill(['dat', 'cnt']).flat(), 'dat', 'eof']);
  const m = M.emptyMemory(); m.tracks[0] = new Uint8Array(500); m.tracks[3] = new Uint8Array(499); assert.throws(() => M.buildMemory(m), /998 together, and these are 999/);
  const no = noise(); no[0xe00] = 0; assert.throws(() => M.parseMemory(no), /mark/); const back = noise(); back[0xde6] = 1; back[0xde7] = 0; assert.throws(() => M.parseMemory(back), /tracks/);
});

for (const [name, def] of Object.entries(DEFS)) {
  const T = def._test, { groove } = T, N = T.T.notes, noteOf = (key) => N[key - 1];

  test(`${name}: patterns keep what the page does not show; one voice for two keys; accents, flams`, () => {
    // records with every bit in use: an unchanged page gives the record back
    for (const rec of M.parseMemory(noise(7)).patterns) assert.deepEqual(S.patternBytes(T.T, S.patternModel(T.T, rec), rec).data, rec);
    const p = (steps, more = {}) => M.encodePattern({ last: 16, scale: 0, chain: false, flam: 0, shuffle: 0, ...more, steps: Array.from({ length: 16 }, (_, s) => ({ accent: 0, hits: [], ...steps[s] })) });
    const hit = (key, tick, more = {}) => ({ part: 'R', tick, note: noteOf(key), vel: 80, gate: 1, ...more });
    const model = S.patternModel(T.T, M.emptyPattern()); assert.equal(model.length, 16); assert.equal(model.ppq, 4);
    // every key by itself, and back
    for (const k of M.KEYS) { const r = S.patternBytes(T.T, { ...model, events: [hit(k + 1, 3)] }, M.emptyPattern()); assert.deepEqual(S.patternModel(T.T, r.data).events.map((e) => [e.note, e.tick, e.vel]), [[noteOf(k + 1), 3, 80]], `key ${k + 1}`); }
    // the new one of two keys on a voice stays
    for (const [a, b] of [[1, 2], [3, 4], [8, 9], [10, 11], [12, 14]]) for (const [had, now] of [[a, b], [b, a]]) {
      const base = p({ 0: { hits: [{ key: had - 1 }] } }), r = S.patternBytes(T.T, { ...model, events: [hit(had, 0), hit(now, 0)] }, base);
      assert.equal(r.shared, 1); assert.deepEqual(M.decodePattern(r.data).steps[0].hits.map((x) => x.key), [now - 1]);
    }
    assert.equal(S.patternBytes(T.T, { ...model, events: [hit(15, 0), hit(16, 0), hit(5, 0), hit(6, 0), hit(7, 0)] }, M.emptyPattern()).shared, 0);
    // a flam switches the shortest interval on, as on the unit; only the four voices have one
    const f = S.patternBytes(T.T, { ...model, events: [hit(4, 0, { flam: 1 }), hit(5, 1, { flam: 1 }), hit(1, 2, { flam: 1 })] }, M.emptyPattern());
    assert.equal(f.data[49], 8); assert.deepEqual(M.decodePattern(f.data).steps.slice(0, 3).map((s) => s.hits[0]), [{ key: 3, flam: true }, { key: 4, flam: true }, { key: 0, flam: false }]);
    assert.equal(S.patternBytes(T.T, { ...model, events: [hit(3, 0, { flam: 1 })] }, M.emptyPattern()).data[0], 2);
    const a = S.patternBytes(T.T, { ...model, events: [hit(1, 0), { part: 'R', tick: 0, ctl: 'accent', value: 2 }, { part: 'R', tick: 5, note: 20, vel: 9 }] }, M.emptyPattern());
    assert.equal(a.foreign, 1); assert.equal(a.data[32], 2); assert.equal(S.patternModel(T.T, a.data).events.find((e) => e.note).vel, 127);
    // steps behind the last one stay
    const long = p({ 2: { hits: [{ key: 0 }] }, 12: { hits: [{ key: 5 }] } }), cut = S.patternBytes(T.T, { ...S.patternModel(T.T, long), length: 8 }, long).data;
    assert.equal(cut[48], 7); assert.equal(cut[12], 8); assert.equal(S.patternBytes(T.T, { ...S.patternModel(T.T, cut), length: 16 }, cut).data[12], 8);
    assert.deepEqual(T.groove.kits().map.map((x) => x.label.replace(/ .*/, '')), ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12-13', '14', '15', '16']);
    assert.deepEqual(groove.audition(null, noteOf(1), 99, { channel: 9 }), [[0x99, noteOf(1), 99], [0x89, noteOf(1), 0]]);
  });

  test(`${name}: read, change, send, read back; what changed on the unit stays; Put back`, async () => {
    const x = bench(def); assert.match(groove.batch.empty(x.api), /press TRACK/);
    await T.readMemory(x.api); assert.deepEqual(x.g.objectData.memory, x.sim.image); assert.equal(groove.batch.empty(x.api), null); assert.match(groove.batch.age(x.api).text, /Read at/);
    const before = u8(x.sim.image);
    const page = groove.patterns.open(x.api, 0, 0); page.events.push({ part: 'R', tick: 3, note: noteOf(9), vel: 100, gate: 1 }, { part: 'R', tick: 3, ctl: 'accent', value: 1 });
    groove.patterns.keep(x.api, 0, 0, page); assert.equal(page.events.find((e) => e.tick === 3 && e.note).vel, 104);
    const song = groove.songs.open(x.api, 0); assert.deepEqual(song.steps, [{ pattern: 0, repeats: 3 }, { pattern: 1, repeats: 1 }, { pattern: 0, repeats: 2 }, { pattern: 2, repeats: 1 }]);
    song.steps.push({ pattern: 17, repeats: 5 }); groove.songs.keep(x.api, 0, song);
    assert.deepEqual(T.pending(x.api).map((i) => i.label), ['Pattern A1', 'Track I']); assert.equal(groove.songs.slotNote(x.api, 0, song).text, '982 bars free');
    x.sim.image[0x600] = 1; // D1 changed on the panel meanwhile
    assert.deepEqual(await T.sendChanges(x.api), []); assert.match(x.asked[0][1], /TRACK PLAY/); assert.match(x.said.at(-1), /the same/); assert.equal(T.pending(x.api).length, 0);
    const now = M.parseMemory(x.sim.image); assert.equal(now.tracks[0].length, 12); assert.equal(x.sim.image[0x600], 1); assert.equal(now.patterns[0][32 + 3], 1);
    assert.deepEqual(M.differences(M.parseMemory(before), now), ['Pattern A1', 'Pattern D1', 'Track I']);
    await T.memory.actions[1].run(x.api); assert.equal(x.said.at(-1), 'Put back.'); before[0x600] = 1; assert.deepEqual(x.sim.image, before);
    const y = bench(def, { ask: () => false }); await T.readMemory(y.api); M.keep(y.st, 'patterns', 9, page.events && now.patterns[0]); const n = y.sent.length; assert.equal(await T.sendChanges(y.api), null); assert.equal(y.sent.length, n);
  });

  test(`${name}: another mode, running, damaged and lost messages`, async () => {
    const x = bench(def); await T.readMemory(x.api); M.keep(x.st, 'patterns', 20, x.st.copy.patterns[0]); const before = u8(x.sim.image);
    x.sim.mode = 'pattern'; await assert.rejects(T.sendChanges(x.api), /did not answer.*TRACK PLAY/); x.sim.mode = 'play';
    x.sim.running = true; await assert.rejects(T.sendChanges(x.api), /refused.*STOP\/CONT/); x.sim.running = false;
    assert.deepEqual(x.sim.image, before); assert.ok(!x.sent.some((m) => M.kindOf(m) === 'wsf'));
    // blocks from the unit: a damaged one and a lost one are asked for again
    let hurt = 0, lost = 0;
    x.state.tamper = (m) => { if (M.kindOf(m) === 'dat' && (m[4] & 15) === 4 && hurt++ < 2) { const d = u8(m); d[30] ^= 3; return d; } if (M.kindOf(m) === 'dat' && (m[4] & 15) === 9 && !lost++) return null; return m; };
    await T.readMemory(x.api); assert.equal(hurt, 3); assert.equal(lost, 2); assert.deepEqual(x.g.objectData.memory, before);
    x.state.tamper = (m) => { if (M.kindOf(m) !== 'dat') return m; const d = u8(m); d[30] ^= 3; return d; };
    await assert.rejects(T.readMemory(x.api), /did not read whole\. Nothing was changed/); x.state.tamper = null; await T.readMemory(x.api);
    // blocks to the unit: a damaged one goes again, a broken transfer starts again
    for (const cut of [(b) => { const d = u8(b); d[99] ^= 1; return d; }, (b) => b.slice(0, 300), () => null]) {
      const y = bench(def); await T.readMemory(y.api); M.keep(y.st, 'patterns', 20, y.st.copy.patterns[0]);
      let once = false; y.state.cable = (b) => { if (M.kindOf(b) !== 'dat' || (b[4] & 15) !== 7 || once) return b; once = true; return cut(b); };
      assert.deepEqual(await T.sendChanges(y.api), []); assert.ok(once); assert.ok(!M.isEmptyPattern(M.parseMemory(y.sim.image).patterns[20]));
    }
    // a cable that fails for good: told; Put back repairs it
    const z = bench(def); await T.readMemory(z.api); const was = u8(z.sim.image); M.keep(z.st, 'patterns', 0, z.st.copy.patterns[1]);
    z.state.cable = (b) => (M.kindOf(b) === 'dat' && (b[4] & 15) === 2 ? null : b); await assert.rejects(T.sendChanges(z.api), /part old, part new/); z.state.cable = null;
    assert.notDeepEqual(z.sim.image, was); assert.equal(T.pending(z.api).length, 1); await T.memory.actions[1].run(z.api); assert.deepEqual(z.sim.image, was);
  });

  test(`${name}: tracks: runs, room, chains with shuffle`, async () => {
    const x = bench(def); await T.readMemory(x.api);
    const p = groove.songs.pattern(x.api, 2); assert.equal(p.length, 24 * 16 / 4 + 24 * 8 / 4); assert.equal(p.ppq, 24); // A3 is chained to A4
    assert.deepEqual(groove.songs.pattern(x.api, 3), p);
    assert.ok(p.events.some((e) => e.tick === (name === 'TR-707' ? 5 : 3) * 6 + 2)); assert.ok(p.events.some((e) => e.tick === 96 + 4 * 6));
    groove.songs.keep(x.api, 2, { steps: [{ pattern: 5, repeats: 998 }] }); assert.match(x.said.at(-1), /last 11 bars are left out/); assert.equal(M.itemAt(x.st, 'tracks', 2).length, 987);
    assert.equal(groove.songs.patternChoices(x.g.ctx).length, 64); assert.match(groove.songs.patternChoices(x.g.ctx)[0][1], /^A1 16 steps 1\/16, \d+ hits/); assert.match(groove.patterns.slotLabel(0, 4), /^A5 12 steps 1\/8 triplet/);
    assert.deepEqual(S.trackBytes(S.trackModel(u8([1, 1, 2, 1]))), u8([1, 1, 2, 1]));
  });

  test(`${name}: the details page`, async () => {
    const x = bench(def), { detailsPage } = await import('../js/devices/defs/roland-tr707-details.js'); await T.readMemory(x.api);
    const root = document.createElement('div'), page = detailsPage(root, x.g, def, T.T); await settle(); byText(root, 'button', 'Patterns').click();
    const find = (tag, re) => root.findAll((e) => e.tagName === tag && re.test(e.title ?? e.getAttribute?.('title') ?? ''))[0], set = (re, v) => { const s = find('SELECT', re); s.value = String(v); s.dispatchEvent(new Event('change')); };
    set(/^The number of steps/, 9); set(/^The note value/, 1); set(/every second step/, 3); set(/two hits of a flam/, 4);
    let d = M.decodePattern(M.itemAt(x.st, 'patterns', 0)); assert.deepEqual([d.last, d.scale, d.shuffle, d.flam, d.chain], [9, 1, 3, 4, false]);
    const all = M.itemAt(x.st, 'patterns', 0); assert.deepEqual([all[48], all[49]], [0x18, 0xab]);
    byText(root, 'button', 'Clear').click(); assert.deepEqual(M.itemAt(x.st, 'patterns', 0), M.emptyPattern());
    byText(root, 'button', 'Tracks').click(); byText(root, 'button', 'Clear').click(); assert.equal(M.itemAt(x.st, 'tracks', 0).length, 0);
    assert.deepEqual(T.pending(x.api).map((i) => i.label), ['Pattern A1', 'Track I']); page.destroy();
  });

  test(`${name}: library: complete dump, files, questions, translator, registered`, async () => {
    const image = def.simulate().state.image, msgs = M.sendMessages(image), blocks = M.dataMessages(image), mem = T.memory;
    const items = def.libraryItems(msgs); assert.deepEqual(items.map((i) => [i.label, i.object, i.msgs.length]), [['Whole memory', 'memory', 15]]); assert.match(items[0].name, /5 patterns, 11 bars/);
    assert.equal(def.libraryItems(blocks.slice(2))[0].label, 'Memory, damaged'); assert.equal(def.libraryItems([...blocks, ...blocks]).length, 2);
    assert.deepEqual(def.tidySend(blocks).map(hex), msgs.map(hex)); assert.deepEqual(def.tidySend([...blocks.slice(2)]), []); assert.deepEqual(def.tidySend(def.tidySend(blocks)).map(hex), msgs.map(hex));
    assert.match(def.sendQuestion(msgs).text, /replaces all patterns and tracks/); assert.equal(def.sendQuestion([u8([0x90, 1, 2])]), null);
    const ctx = { loaded: new Set() }, w = def.awaitOnSend(M.word(M.OP.wsf), ctx); assert.ok(w.ok(M.word(M.OP.rqf))); assert.ok(w.answer(M.word(M.OP.rjc)) && !w.ok(M.word(M.OP.rjc))); assert.equal(def.awaitOnSend(blocks[0], ctx), null); assert.equal(def.answer(M.word(M.OP.cnt), ctx), null);
    const step = def.fullDump[0]; assert.ok(step.expect(blocks) && !step.expect(blocks.slice(1))); assert.equal(hex(step.bytes()), 'f04151f7'); assert.ok(def.isRequest(step.bytes())); assert.match(step.refusal(M.word(M.OP.rjc)), /it runs/);
    assert.equal(def.describe(blocks[14]), `${name} memory, part 15 of 15`); assert.equal(def.describe(u8([0xf0, 0x42, 0x51, 0xf7])), null);
    assert.deepEqual(mem.fromSyx(blocks), image); assert.deepEqual(mem.toSyx(image).map(hex), blocks.map(hex)); assert.equal(mem.fromSyx(blocks.slice(1)), null);
    assert.deepEqual(mem.fromCommon(mem.toCommon(image)).data, image); assert.ok(mem.fromCommon({ osc: [] }).report.dropped.length);
    const other = DEFS[name === 'TR-707' ? 'TR-727' : 'TR-707']._test.memory; assert.ok(other.fromCommon(mem.toCommon(image)).report.dropped.length);
    assert.deepEqual(mem.params.map((p) => p.dynamic(image).options[0][1]), ['5 of 64', '7 bars', '4 bars', '--', '--', '987 of 998']);
    const { DEF_IDS, getDevice } = await import('../js/devices/registry.js'), { deviceFamily } = await import('../js/devices/families.js'), id = T.T.family;
    assert.ok(DEF_IDS.includes(id)); assert.equal(deviceFamily(getDevice(id)), 'drum');
  });
}
