// Korg DDD-1 editor against its simulated unit: the dump's messages, patterns, songs, instrument settings, sending, the details
// page, the translators. Against its own program: korg-ddd1-emu.test.js.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, settle, byText } from './helpers/fakedom.js';
const restore = installFakeDom();
after(() => restore());
const { default: def, } = await import('../js/devices/defs/korg-ddd1.js');
const { START_GAP, BLOCK_GAP, END_GAP } = await import('../js/devices/defs/korg-ddd-def.js');
const M = await import('../js/devices/defs/korg-ddd-memory.js');
const S = await import('../js/devices/defs/korg-ddd-model.js');
const { readParam, writeParam } = await import('../js/core/model/memmap.js');
const T = def._test, { groove, L } = T, u8 = (x) => Uint8Array.from(x), hex = (b) => Buffer.from(b).toString('hex');

function bench({ ask = () => true } = {}) {
  const sim = def.simulate(), sent = [], asked = [], said = [], events = {}, state = { tamper: null, cable: null };
  const g = {
    def, demo: true, connected: true, entry: { model: 'DDD-1' }, objectData: {}, loadedKeys: new Set(), sim,
    client: {
      send: async (b) => { sent.push(b); const x = state.cable ? state.cable(b, sent.length) : b; if (x) sim.handle(x); },
      request: async (b, opts) => {
        const got = [];
        for (const m of sim.handle(b).map((x) => (state.tamper ? state.tamper(x) : x))) { if (!m || !opts.collect(null, m)) continue; got.push(m); if (opts.complete?.(got)) break; }
        if (!got.length) throw new Error('No reply from the DDD-1 within 3000 ms');
        return { messages: got };
      },
      sendNow: (b) => sim.handle(b), on() {}, off() {},
    },
    on: (e, f) => { (events[e] ??= new Set()).add(f); return () => events[e].delete(f); }, emit: (e, x) => events[e]?.forEach((f) => f(x)),
    setObjectData(k, d) { this.objectData[k] = u8(d); this.loadedKeys.add(k); }, setBusy() {}, error: (e) => { throw e; }, can: () => true,
  };
  g.ctx = { channel: 0, loaded: g.loadedKeys };
  const api = { g, ctx: g.ctx, get data() { return g.objectData.memory; }, toast: (t) => said.push(t), confirm: async (title, text) => { asked.push([title, text]); return ask(title, text); }, refresh() {} };
  return { g, api, sim, sent, asked, said, state, st: M.stateOf(g) };
}
const dumpOf = (sim) => sim.handle(M.dumpRequest(L));

test('DDD-1: the dump comes back message for message; a damaged one is refused', () => {
  const sim = def.simulate(), msgs = dumpOf(sim), image = M.decodeDump(msgs, L), m = M.parseMemory(image, L);
  assert.deepEqual(M.encodeDump(M.buildMemory(m, L), L).map(hex), msgs.map(hex));
  assert.equal(msgs[0].length, 63); assert.ok(msgs.slice(1, -1).every((x) => x.length === 62)); assert.equal(hex(msgs.at(-1)), 'f04230124ff7');
  assert.deepEqual(msgs.map((x) => M.kindOf(x, L)), ['start', ...Array(msgs.length - 2).fill('data'), 'end']);
  assert.equal(hex(M.dumpRequest(L)), 'f042301210f7'); assert.equal(M.kindOf(M.dumpRequest(L), L), 'request'); assert.ok(def.isRequest(M.dumpRequest(L)));
  // every byte travels: 80 and FF are escaped, also across a group of seven
  const odd = M.emptyMemory(L); odd.sets[0].fill(0xff); odd.sets[1].fill(0x80); odd.sets[2].set(Array.from({ length: 96 }, (_, i) => [0x7f, 0x80, 0xff, 0][i % 4]));
  odd.patterns[99] = M.encodePattern({ bars: 99, num: 8, den: 4, name: '→¥←{|}~x', hits: Array.from({ length: 900 }, (_, i) => ({ tick: i * 20, key: i % 4, dyn: 15, tune: 12, decay: i % 16, flam: true })) });
  const back = M.parseMemory(M.decodeDump(M.encodeDump(M.buildMemory(odd, L), L), L), L); assert.deepEqual(M.differences(odd, back), []);
  assert.equal(M.decodePattern(back.patterns[99]).name, '→¥←{|} x');
  // the unit turns from the settings, songs and directory to the patterns after a group of seven: it sends a few bytes of the
  // free memory before, whatever they are, and half of an 80 or FF there may come after the turn
  const turns = new Set();
  for (let shift = 0; shift < 7; shift++) for (const v of [0x80, 0xff]) {
    const im = M.buildMemory(odd, L); im.fill(v, L.edit - L.from, L.edit - L.from + 8); odd.sets[4].fill(0, 0, 8); odd.sets[4].fill(0xff, 0, shift); im.set(odd.sets[4], 4 * 96);
    const again = M.decodeDump(M.encodeDump(im, L), L), free = again.subarray(L.edit - L.from, L.edit - L.from + 8), sent = free.findLastIndex((x) => x === v) + 1;
    assert.ok(sent <= 7 && free.subarray(0, sent).every((x) => x === v), `shift ${shift}`); turns.add(sent); again.fill(0, L.edit - L.from, L.edit - L.from + 8); im.fill(0, L.edit - L.from, L.edit - L.from + 8); assert.deepEqual(again, im, `shift ${shift}, ${v}`);
  }
  assert.ok(turns.size >= 4, [...turns].join());
  // the panel's SAVE says 07h: read the same
  assert.deepEqual(M.differences(m, M.parseMemory(M.decodeDump(M.encodeDump(image, L, L.panelId), L), L)), []);
  for (const bad of [msgs.slice(0, -1), msgs.slice(1), msgs.filter((_x, i) => i !== 40), msgs.slice(0, 30).concat(msgs.at(-1))]) assert.throws(() => M.decodeDump(bad, L), /damaged/);
  const full = M.emptyMemory(L); full.patterns[0] = M.encodePattern({ bars: 99, num: 8, den: 4, name: 'x', hits: Array.from({ length: 5000 }, (_, i) => ({ tick: i * 3, key: 0, dyn: 1 })) });
  assert.throws(() => M.buildMemory(full, L), /Too much/);
  const items = def.libraryItems([M.dumpRequest(L), ...msgs]); assert.deepEqual(items.map((x) => [x.label, x.object, x.msgs.length]), [['Whole memory', 'memory', msgs.length], ['Instrument settings', 'settings', msgs.length]]);
  assert.match(items[0].name, /4 patterns, 1 songs/); assert.equal(def.libraryItems(msgs.slice(0, 50).concat(msgs.at(-1)))[0].label, 'Memory, damaged');
  assert.match(def.sendQuestion(msgs).text, /DATA TRANSFER, MIDI/); assert.match(def.sendQuestion(msgs.slice(0, 9)).text, /damaged or incomplete/); assert.equal(def.sendQuestion([M.dumpRequest(L)]), null);
  assert.equal(def.describe(msgs[0]), 'DDD-1 dump, start block'); assert.equal(def.describe(u8([0xf0, 0x42, 0x30, 0x12, 0xf7])), 'DDD-1 here'); assert.equal(def.describe(u8([0xf0, 0x41, 0x30, 0x12, 0xf7])), null);
  assert.equal(def.gapAfter(msgs[0]), START_GAP); assert.equal(def.gapAfter(msgs[1]), BLOCK_GAP); assert.equal(def.gapAfter(msgs.at(-1)), END_GAP); assert.equal(def.gapAfter(u8([0x90, 48, 100])), 0); assert.equal(def.gapAfter(M.dumpRequest(L)), 0);
  assert.equal(def.fullDump[0].entry, 'Whole memory'); assert.ok(def.fullDump[0].expect(msgs)); assert.ok(!def.fullDump[0].expect(msgs.slice(0, -1)));
});

test('DDD-1: patterns of every time signature keep their hits', () => {
  assert.deepEqual([...M.emptyPattern(7)].slice(0, 3), [1, 0x10, 0x03]); assert.equal(M.nameIn(M.emptyPattern(7).subarray(3, 11)), '*PTN-07*'); assert.deepEqual([...M.emptyPattern(7).subarray(11)], [3, 0, 0]);
  for (const [den, ticks, most] of M.DENOMS) for (const num of [1, 2, 3, 5, most - 1, most]) {
    const bar = num * ticks, hits = [0, 1, bar - 1, bar, bar + (bar >> 1), 3 * bar - 1].map((tick, i) => ({ tick, key: [0, 1, 2, 3, 5, 15][i], dyn: i, tune: i ? 0 : -12, decay: i === 2 ? 3 : 15, flam: i === 5 }));
    const d = M.decodePattern(M.encodePattern({ bars: 3, num, den, swing: 9, flam: 0, name: 'ab', hits }));
    assert.deepEqual(d.hits, [...hits].sort((a, b) => a.tick - b.tick), `${num}/${den}`); assert.deepEqual([d.bars, d.num, d.den, d.swing, d.flam, d.name], [3, num, den, 9, 0, 'ab']);
  }
  assert.deepEqual(M.sigFor([9, 4]), [8, 4]); assert.deepEqual(M.sigFor([5, 3]), [5, 4]); assert.equal(M.sigByte(64, 32), 3); assert.equal(M.sigOf(3).num, 64); assert.equal(M.sigOf(0x10).bar, 96);
  // the bytes the unit itself writes (step recording in the emulator): a plain hit, its own tune, its own decay, a flam
  const rec = M.encodePattern({ bars: 1, num: 4, den: 4, swing: 0, flam: 3, name: '*PTN-00*', hits: [{ tick: 0, key: 0, dyn: 15 }, { tick: 6, key: 7, dyn: 15, tune: 12 }, { tick: 12, key: 0, dyn: 4, decay: 8 }, { tick: 0x5a, key: 0, dyn: 15, flam: true }] });
  assert.equal(hex(rec.subarray(M.HEAD)), '03000400' + '0f' + '06cf7f98' + '0cc4088c' + '5acf0fcc');
  // the unit leaves the first event anywhere: the word in front says where
  const ring = u8([...rec.subarray(0, M.HEAD), 6, 0, 2, 3, 0x18, 0x5f, 0, 0x0f, 0x0c, 0x7f, 0x0c, 0xef, 0x0c, 0x8f]); ring[0] = 2;
  assert.deepEqual(M.decodePattern(ring).hits.map((h) => [h.tick, h.key]), [[0, 0], [12, 7], [108, 14], [108, 8], [120, 5]]);
  assert.throws(() => M.decodePattern(u8([...rec.subarray(0, M.HEAD), 9, 9, 1, 0, 0])));
  // the model: the notes a reset gives, 16 dynamics, the fields of a hit; a note no key has is left out
  const sim = def.simulate(), p = S.patternModel(T.T, sim.state.memory.patterns[2]);
  assert.deepEqual([p.name, p.length, p.ppq], ['Tom fill', 96, 24]); assert.deepEqual(p.events.filter((e) => e.note === 43).map((e) => [e.tune, e.decay, e.vel]), Array(4).fill([-3, 9, 119])); assert.equal(p.events.find((e) => e.note === 49).flam, 1);
  assert.deepEqual(S.patternBytes(T.T, p, 2), { data: sim.state.memory.patterns[2], foreign: 0 });
  const r = S.patternBytes(T.T, { ...p, timeSig: [7, 8], length: 2 * 84, events: [{ part: 'R', tick: 100, note: 36, vel: 127 }, { part: 'R', tick: 5, note: 47, vel: 90 }, { part: 'R', tick: 6, note: 0, vel: 90 }] }, 2);
  assert.equal(r.foreign, 2); assert.deepEqual([r.data[0], M.sigOf(r.data[1]).num, M.decodePattern(r.data).hits.length], [2, 7, 1]);
  for (const k of S.keysOf(T.T)) assert.ok(k.note >= 25 && k.note <= 71 && k.index >= 0, k.letter);
  assert.equal(new Set(S.keysOf(T.T).map((k) => k.note)).size, 14);
});

test('DDD-1: songs: patterns, songs, repeats, tempo changes', () => {
  // the bytes the unit itself writes (SONG CREATE in the emulator)
  const parts = [{ pattern: 5, repeat: null, tempoBy: 0 }, { pattern: 7, repeat: { from: 1, times: 2 }, tempoBy: 0 }, { pattern: 8, repeat: null, tempoBy: 10 }, { pattern: 9, repeat: null, tempoBy: -5 }, { pattern: 11, repeat: { from: 2, times: 99 }, tempoBy: 0 }, { pattern: 99, repeat: { from: 5, times: 3 }, tempoBy: 0 }, { song: 3, repeat: null, tempoBy: 0 }];
  const rec = M.encodeSong({ name: '*SONG-0*', tempo: 120, set: 0, parts }, L);
  assert.equal(hex(rec.subarray(0, 28)), '11' + '2a534f4e472d302a' + '78' + '00' + '0507820008ff0a09ff850be30163830a73');
  assert.equal(rec.length, 267); assert.deepEqual(M.decodeSong(rec).parts, parts); assert.ok(M.isEmptySong(M.emptySong(3, L))); assert.equal(M.decodeSong(M.emptySong(3, L)).name, '*SONG-3*');
  assert.deepEqual(S.playOrder(parts.slice(0, 3)).map((x) => [x.k, x.by]), [[0, 0], [1, 0], [0, 0], [1, 0], [0, 0], [1, 0], [2, 0]]);
  assert.deepEqual(S.playOrder([{ pattern: 1, tempoBy: 5 }, { pattern: 2, repeat: { from: 1, times: 1 }, tempoBy: -2 }, { pattern: 3 }]).map((x) => x.by), [0, 5, 5, 10, 8]);
  // a song holds 255 bytes
  const long = Array.from({ length: 300 }, (_, i) => ({ pattern: i % 100, repFrom: i % 2 ? 1 : 0, times: 2, tempoBy: 0 })); assert.equal(S.partsThatFit(long), 127); // 63 pairs of 1 + 3 bytes, and one part more
  const model = S.songModel(rec); assert.deepEqual(model.steps[1], { pattern: 7, repFrom: 1, times: 2, tempoBy: 0 }); assert.equal(model.steps[6].pattern, S.SONG_PART + 3);
  assert.deepEqual(S.songBytes(T.T, model, rec), rec);
  assert.deepEqual(M.decodeSong(S.songBytes(T.T, { ...model, name: 'abc', tempo: 300, set: 9, steps: [{ pattern: 4, repFrom: 3, times: 5 }] }, rec)), { name: 'abc', tempo: 250, set: 5, marks: [], parts: [{ pattern: 4, repeat: null, tempoBy: 0 }] });
});

test('DDD-1: instrument settings: every value has its place, the keys are named as the unit shows them', () => {
  const s = T.settings, d = s.init();
  assert.equal(s.params.length, 6 * 14 * 7); assert.equal(new Set(s.params.map((p) => p.key)).size, s.params.length);
  for (const p of s.params) for (const v of p.options ? [p.options[0][0], p.options.at(-1)[0]] : [p.min, p.max]) { const x = u8(d); writeParam(x, p, v); assert.equal(readParam(x, p), v, p.key); assert.equal(x.filter((b, i) => b !== d[i]).length <= 1, true, p.key); }
  const a = s.params.find((p) => p.key === 's2.A.inst'); assert.equal(a.offset, 2 * 96 + 6 * 7); assert.deepEqual(a.options[1], [1, 'I01 TOM 1']); assert.deepEqual(a.options[19], [19, 'C11 ROM card 1, sound 1']); assert.deepEqual(a.options.at(-1), [52, 'S-2 SAMPLE2']);
  assert.deepEqual(s.params.find((p) => p.key === 's0.A.out').options.map((o) => o[1]).join(' '), '1 2 3 4 5 6 L3 L2 L1 C R1 R2 R3');
  const maps = s.kit.maps(d); assert.equal(maps.length, 6); assert.deepEqual(maps[0].kit.notes.slice(0, 3).map((n) => [n.note, n.label]), [[48, 'A TOM 1'], [45, 'B TOM 2'], [43, 'C TOM 3']]);
  assert.equal(s.kit.param('s3', 'level', 36).key, 's3.H.level'); assert.equal(s.kit.param('s3', 'level', 47), null);
  const k = groove.kits('R'); assert.equal(k.map.length, 14); assert.equal(k.map[7].label, 'H BASS 1');
  assert.deepEqual([...groove.audition(null, 36, 90, { channel: 9 })[0]], [0x99, 36, 90]);
});

test('DDD-1: a change goes into a fresh read; what changed on the unit stays; it is read back', async () => {
  const x = bench();
  assert.match(groove.batch.empty(x.api), /MODE SELECT 6, FUNCTION SELECT f3/);
  await T.readMemory(x.api); assert.equal(T.pending(x.api).length, 0); assert.equal(groove.batch.empty(x.api), null);
  const p = groove.patterns.open(x.api, 'P', 0); groove.patterns.keep(x.api, 'P', 0, { ...p, events: p.events.filter((e) => e.note !== 38) });
  const s = groove.songs.open(x.api, 0); groove.songs.keep(x.api, 0, { ...s, steps: [...s.steps, { pattern: S.SONG_PART + 4, repFrom: 0, times: 1, tempoBy: 0 }] });
  const sets = u8(x.g.objectData.settings); sets[96 + 6 * 7] = 9; x.g.setObjectData('settings', sets);
  assert.match(groove.songs.patternChoices(x.g.ctx)[1][1], /PTN01 Two bar 2 bars 4\/4/); assert.match(groove.songs.patternChoices(x.g.ctx)[100][1], /SONG0 Demo 5 parts/);
  assert.deepEqual(T.pending(x.api).map((i) => [i.label, i.detail]), [['PTN00', 'Straight 1 bar 4/4, 11 hits'], ['SONG0', 'Demo 5 parts'], ['Instrument settings', 'I=1']]);
  x.sim.state.memory.patterns[50] = x.sim.state.memory.patterns[1]; x.sim.state.memory.sets[4][0] = 3; // changed on the panel meanwhile
  assert.deepEqual(await T.sendChanges(x.api), []);
  assert.deepEqual(x.asked.map((a) => a[0]), ['Send to the DDD-1']); assert.match(x.asked[0][1], /PROTECT must be OFF/);
  const m = x.sim.state.memory; assert.equal(x.sim.state.loads, 1); assert.equal(x.sent.length, dumpOf(x.sim).length);
  assert.ok(!M.isEmptyPattern(m.patterns[50])); assert.equal(m.sets[4][0], 3); assert.equal(m.sets[1][42], 9); assert.equal(M.decodeSong(m.songs[0]).parts.at(-1).song, 4); assert.equal(M.decodePattern(m.patterns[0]).hits.length, 11);
  assert.equal(T.pending(x.api).length, 0); assert.match(x.said.at(-1), /read back: the same/);
  assert.deepEqual(x.g.objectData.settings, M.flat(m.sets)); assert.deepEqual(x.g.objectData.memory, M.buildMemory(m, L));
});

test('DDD-1: nothing goes out after a bad read; PROTECT is told', async () => {
  const x = bench(); await T.readMemory(x.api); const before = structuredClone(x.sim.state.memory);
  M.keep(x.st, 'patterns', 9, before.patterns[1]);
  x.state.tamper = (m) => (M.kindOf(m, L) === 'end' ? null : m); await assert.rejects(T.sendChanges(x.api), /did not read whole\. Nothing was changed/); assert.equal(x.sent.length, 0);
  x.state.tamper = (m) => (m.length === 62 ? m.slice(0, 40) : m); await assert.rejects(T.sendChanges(x.api), /did not read whole/); assert.equal(x.sent.length, 0);
  x.sim.state.page = false; await assert.rejects(T.sendChanges(x.api), /did not answer.*DATA TRANSFER, MIDI/); assert.equal(x.sent.length, 0); x.sim.state.page = true; x.state.tamper = null;
  assert.match(x.asked.at(-1)[1], /Do not press a key on the unit until it is read back: instrument key N \(CANCEL\) empties its memory/);
  x.sim.state.protect = true; assert.match((await T.sendChanges(x.api))[0], /Read back different: PTN09\. If the DDD-1 shows PROTECT ON!, set PROTECT to OFF and send again/);
  assert.equal(T.pending(x.api).length, 1); assert.deepEqual(M.differences(before, x.sim.state.memory), []);
  x.sim.state.protect = false; assert.deepEqual(await T.sendChanges(x.api), []); assert.deepEqual(M.differences(before, x.sim.state.memory), ['PTN09']); assert.equal(T.pending(x.api).length, 0);
  const y = bench({ ask: () => false }); M.keep(y.st, 'patterns', 9, before.patterns[1]); assert.equal(await T.sendChanges(y.api), null); assert.equal(y.sent.length, 0); assert.equal(T.pending(y.api).length, 1);
  // too much for the unit: refused before anything is sent
  const z = bench(); await T.readMemory(z.api); M.keep(z.st, 'patterns', 0, M.encodePattern({ bars: 99, num: 8, den: 4, name: 'x', hits: Array.from({ length: 5000 }, (_, i) => ({ tick: i * 3, key: 0, dyn: 1 })) }));
  await assert.rejects(T.sendChanges(z.api), /Too much for the DDD-1/); assert.equal(z.sent.length, 0);
});

test('DDD-1: a send that breaks off is told, and Put back repairs it', async () => {
  const memoryApi = (x) => ({ ...x.api, get data() { return x.g.objectData.memory; } }), putBack = (x) => T.memory.actions[1].run(memoryApi(x)), replace = (x) => T.memory.actions[0].run(memoryApi(x));
  const hits = (sim) => sim.state.memory.patterns.filter((r) => !M.isEmptyPattern(r)).length;
  // the cable loses a block (the unit takes what comes, and then holds a memory that does not read), or everything after a
  // block (the unit waits for the rest; the next message ends that)
  for (const cable of [(b, n) => (n === 40 ? null : b), (b, n) => (n > 30 ? null : b)]) {
    const x = bench(); await T.readMemory(x.api); const before = structuredClone(x.sim.state.memory);
    M.keep(x.st, 'patterns', 9, before.patterns[1]);
    x.state.cable = cable; await assert.rejects(T.sendChanges(x.api), /Sent, but the DDD-1's memory read back damaged\. Wait until it shows Finish\. Then select Put back on the Memory page/);
    assert.equal(x.sim.state.garbage, true); assert.equal(x.sim.state.loading, null); assert.equal(T.pending(x.api).length, 1); x.state.cable = null;
    // the changes do not go into a memory that does not read
    const n = x.sent.length; await assert.rejects(T.sendChanges(x.api), /did not read whole/); assert.equal(x.sent.length, n);
    // Put back: no read first (there is nothing to keep), no second question
    x.asked.length = 0; await putBack(x); assert.deepEqual(x.asked.map((a) => a[0]), ['Put back']); assert.match(x.said.at(-1), /^Put back\.$/);
    assert.equal(x.sim.state.garbage, false); assert.deepEqual(M.differences(before, x.sim.state.memory), []); assert.equal(T.pending(x.api).length, 1);
    assert.deepEqual(await T.sendChanges(x.api), []); assert.deepEqual(M.differences(before, x.sim.state.memory), ['PTN09']);
  }
  // a unit that does not answer after the send
  const w = bench(); await T.readMemory(w.api); M.keep(w.st, 'patterns', 9, w.sim.state.memory.patterns[1]);
  w.state.cable = (b, n) => { if (n === 1) w.sim.state.page = false; return b; }; await assert.rejects(T.sendChanges(w.api), /Sent, but the DDD-1 did not answer after it\. The DDD-1 must show DATA TRANSFER, MIDI/);
  await assert.rejects(putBack(w), /did not answer/);
  // an editor that knows nothing, a unit whose memory does not read: Replace everything asks once more
  const v = bench({ ask: (title) => title !== 'Memory not readable' }); v.sim.state.garbage = true;
  await assert.rejects(T.readMemory(v.api), /did not read whole/); v.g.setObjectData('memory', T.startImage());
  await replace(v); assert.deepEqual(v.asked.map((a) => a[0]), ['Replace everything', 'Memory not readable']); assert.equal(v.sent.length, 0); assert.equal(v.sim.state.garbage, true);
  const u = bench(); u.sim.state.garbage = true; u.g.setObjectData('memory', T.startImage());
  await replace(u); assert.match(u.asked[1][1], /cannot keep it\. Send only when that memory is already lost/); assert.equal(u.sim.state.garbage, false); assert.equal(hits(u.sim), 0); assert.match(u.said.at(-1), /read back: the same/);
  u.asked.length = 0; await putBack(u); assert.deepEqual(u.asked, []); assert.match(u.said.at(-1), /Nothing was sent/); // (nothing was kept before that send)
  // Replace everything on a unit that reads: its memory is kept, Put back brings it back, and once more the other way
  const z = bench(); await T.readMemory(z.api); z.g.setObjectData('memory', T.startImage());
  await replace(z); assert.equal(z.asked[0][0], 'Replace everything'); assert.equal(hits(z.sim), 0);
  await putBack(z); assert.equal(hits(z.sim), 4); await putBack(z); assert.equal(hits(z.sim), 0);
});

test('DDD-1: the groove pages: songs play their parts, a song\'s tempo, the simulated unit off its page', async () => {
  const x = bench(); await T.readMemory(x.api);
  const song = groove.songs.open(x.api, 0); assert.equal(groove.songs.tempo(x.api, 0), 112);
  const plays = song.steps.reduce((a, s, i) => [...a, groove.songs.stepPattern(s, { tempo: 112 }, i ? { step: song.steps[i - 1] } : null).tempo], []); assert.deepEqual(plays, [112, 112, 112, 118]);
  assert.match(groove.songs.slotNote(x.api, 0, song).text, /Plays parts: 1 2 1 2 3 4/);
  groove.songs.setTempo(x.api, 0, 30); assert.equal(groove.songs.tempo(x.api, 0), 40);
  M.keep(x.st, 'songs', 1, M.encodeSong({ name: 'two', tempo: 100, set: 0, parts: [{ song: 0 }, { pattern: 3 }] }, L), L);
  assert.equal(groove.songs.pattern(x.api, S.SONG_PART + 1).length, 96 + 192 + 96 + 192 + 96 + 96 + 72); assert.equal(groove.songs.pattern(x.api, 3).length, 72);
  groove.songs.keep(x.api, 2, { name: '', steps: Array.from({ length: 300 }, () => ({ pattern: 1 })) }); assert.match(x.said.at(-1), /The last 45 parts are left out/); assert.equal(M.itemAt(x.st, 'songs', 2, L)[0], 255);
  assert.equal(groove.patterns.slotLabel('P', 1), '01 Two bar 2 bars 4/4, 29 hits'); assert.equal(groove.songs.slotLabel(3), '3 *SONG-3*');
  // notes, program change, song select, start and stop reach it on every page; system exclusive only on DATA TRANSFER, MIDI
  const sim = def.simulate(); sim.state.page = false;
  assert.deepEqual(sim.handle(M.dumpRequest(L)), []); assert.deepEqual(sim.handle(M.identityRequest()), []);
  sim.handle(u8([0x90, 36, 100])); sim.handle(u8([0x90, 47, 100])); sim.handle(u8([0xc0, 4])); sim.handle(u8([0xf3, 7])); sim.handle(u8([0xfa]));
  assert.deepEqual([sim.state.notes, sim.state.set, sim.state.song, sim.state.playing], [[['H', 100]], 4, 7, true]);
  sim.state.page = true; assert.equal(hex(sim.handle(M.identityRequest())[0]), 'f0423012f7');
});

test('DDD-1: the details page changes names, bars, time signature, swing; copies and clears', async () => {
  const x = bench(), { detailsPage } = await import('../js/devices/defs/korg-ddd-details.js'); await T.readMemory(x.api);
  const root = document.createElement('div'), page = detailsPage(root, x.g, def, T.T); await settle();
  const inputs = (re) => root.findAll((e) => e.tagName === 'INPUT' && re.test(e.title ?? e.getAttribute?.('title') ?? ''));
  const button = (t) => byText(root, 'button', t), fire = (el, type) => el.dispatchEvent(new Event(type));
  const bars = inputs(/^BAR/)[0]; bars.value = '3'; fire(bars, 'change');
  const name = inputs(/Up to 8/)[0]; name.value = 'Ça va très bien'; fire(name, 'input'); assert.equal(name.value, 'a va trs'); fire(name, 'change');
  const beats = inputs(/^Beats a bar/)[0]; beats.value = '77'; fire(beats, 'change');
  const swing = inputs(/second 1\/8/)[0]; swing.value = '7'; fire(swing, 'change');
  const p = M.decodePattern(M.itemAt(x.st, 'patterns', 0, L)); assert.deepEqual([p.bars, p.name, p.num, p.den, p.swing, p.hits.length], [3, 'a va trs', 8, 4, 7, 13]);
  button('Songs').click(); const tempo = inputs(/song's tempo/)[0]; tempo.value = '77'; fire(tempo, 'change');
  assert.equal(M.decodeSong(M.itemAt(x.st, 'songs', 0, L)).tempo, 77);
  button('Clear').click(); assert.ok(M.isEmptySong(M.itemAt(x.st, 'songs', 0, L)));
  assert.deepEqual(T.pending(x.api).map((i) => i.label), ['PTN00', 'SONG0']);
  page.destroy();
});

test('DDD-1: translators', () => {
  const s = T.settings, d = s.init(), c = s.toCommon(d); assert.equal(c.kind, 'rhythm'); assert.equal(c.notes.length, 14); assert.deepEqual(s.fromCommon(c, s.init()).data, d);
  const r = s.fromCommon({ kind: 'rhythm', notes: [{ note: 36, name: 'Kick', level: 1, pan: -1 }, { note: 38, name: 'Snare 2', level: 0.5 }, { note: 42, name: 'Closed Hi-Hat', pan: 1 }, ...Array.from({ length: 13 }, (_, i) => ({ note: 60 + i, name: 'Cowbell' }))] }, s.init());
  assert.deepEqual([...r.data.subarray(42, 48)], [8, 32, 15, 0xf6, 1, 0]); assert.deepEqual([r.data[6 * 14], r.data[6 * 14 + 3]], [11, 0x83]); assert.deepEqual([r.data[6 * 5], r.data[6 * 5 + 3]], [13, 0xf0]);
  assert.match(r.report.approximated.join(), /14 drums/); assert.match(r.report.dropped.join(), /2 more drums/);
  assert.ok(s.fromCommon({ osc: [] }, null).report.dropped.length);
  const mem = T.memory, v = mem.init(); assert.deepEqual(mem.fromCommon(mem.toCommon(v)).data, v); assert.ok(mem.fromCommon({ osc: [] }).report.dropped.length);
  const msgs = dumpOf(def.simulate()); assert.deepEqual(mem.toSyx(mem.fromSyx(msgs)).map(hex), msgs.map(hex)); assert.equal(mem.fromSyx(msgs.slice(3)), null);
  assert.deepEqual(mem.params.map((p) => p.dynamic(mem.fromSyx(msgs)).options[0][1]).slice(0, 2), ['4 of 100', '1 of 10']); assert.match(mem.params[2].dynamic(v).options[0][1], /^100 % \(8984 bytes\)/);
  assert.equal(s.fromSyx(msgs).length, 576);
});

test('DDD-1: registered, as a drum machine; what the unit needs is said', async () => {
  const { DEF_IDS, getDevice } = await import('../js/devices/registry.js'), { deviceFamily } = await import('../js/devices/families.js');
  assert.ok(DEF_IDS.includes('korg-ddd1')); assert.equal(deviceFamily(getDevice('korg-ddd1')), 'drum');
  assert.equal(def.deviceId, false); assert.equal(def.identity, false); assert.ok(def.unitSetup[0].required); assert.match(def.unitSetup[1].where, /DIP switch 4/);
  for (const o of def.objects) { assert.equal(o.autoLoad, false); assert.equal(o.notLive, true); assert.equal(o.sendAll, undefined); }
});
