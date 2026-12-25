// Korg DDD-5 editor against its simulated unit: the dump's messages, songs, instrument settings, sending, the translators.
// The shared parts are checked in korg-ddd1.test.js; here what the DDD-5 has of its own. Against its own program:
// korg-ddd5-emu.test.js.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
const restore = installFakeDom();
after(() => restore());
const { default: def } = await import('../js/devices/defs/korg-ddd5.js');
const { START_GAP, BLOCK_GAP, END_GAP } = await import('../js/devices/defs/korg-ddd-def.js');
const M = await import('../js/devices/defs/korg-ddd-memory.js');
const S = await import('../js/devices/defs/korg-ddd-model.js');
const { readParam, writeParam } = await import('../js/core/model/memmap.js');
const T = def._test, { groove, L } = T, u8 = (x) => Uint8Array.from(x), hex = (b) => Buffer.from(b).toString('hex');

function bench({ ask = () => true } = {}) {
  const sim = def.simulate(), sent = [], asked = [], said = [], events = {}, state = { tamper: null, cable: null };
  const g = {
    def, demo: true, connected: true, entry: { model: 'DDD-5' }, objectData: {}, loadedKeys: new Set(), sim,
    client: {
      send: async (b) => { sent.push(b); const x = state.cable ? state.cable(b, sent.length) : b; if (x) sim.handle(x); },
      request: async (b, opts) => {
        const got = [];
        for (const m of sim.handle(b).map((x) => (state.tamper ? state.tamper(x) : x))) { if (!m || !opts.collect(null, m)) continue; got.push(m); if (opts.complete?.(got)) break; }
        if (!got.length) throw new Error('No reply from the DDD-5 within 3000 ms');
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

test('DDD-5: the dump comes back message for message; a damaged one is refused; the DDD-1 is not taken for it', () => {
  const sim = def.simulate(), msgs = dumpOf(sim), image = M.decodeDump(msgs, L), m = M.parseMemory(image, L);
  assert.deepEqual(M.encodeDump(M.buildMemory(m, L), L).map(hex), msgs.map(hex));
  assert.equal(image.length, 0xfe2c - 0xc697 + 1); assert.equal(msgs[0].length, 63); assert.equal(hex(msgs[0].slice(0, 8)), 'f0423016487f1616'); assert.ok(msgs.slice(1, -1).every((x) => x.length === 62)); assert.equal(hex(msgs.at(-1)), 'f04230164ff7');
  assert.deepEqual(msgs.map((x) => M.kindOf(x, L)), ['start', ...Array(msgs.length - 2).fill('data'), 'end']);
  assert.equal(hex(M.dumpRequest(L)), 'f042301610f7'); assert.ok(def.isRequest(M.dumpRequest(L))); assert.equal(hex(sim.handle(M.identityRequest())[0]), 'f0423016f7');
  // every byte travels: 80 and FF are escaped, in the settings, the combinations and the patterns
  const odd = M.emptyMemory(L); odd.sets[0].fill(0xff); odd.sets[1].fill(0x80); odd.combis.forEach((c, k) => c.set(Array.from({ length: 7 }, (_, i) => [0x7f, 0x80, 0xff, 0][(7 * k + i) % 4])));
  odd.patterns[99] = M.encodePattern({ bars: 99, num: 8, den: 4, name: '→¥←{|}~x', hits: Array.from({ length: 900 }, (_, i) => ({ tick: i * 20, key: i % 4, dyn: 15, tune: 12, decay: i % 16, flam: true })) });
  const back = M.parseMemory(M.decodeDump(M.encodeDump(M.buildMemory(odd, L), L), L), L); assert.deepEqual(M.differences(odd, back, L), []); assert.deepEqual(back.combis.map(hex), odd.combis.map(hex));
  odd.combis[2][3] ^= 1; assert.deepEqual(M.differences(odd, back, L), ['CMBN3']);
  // the panel's SAVE says 07h: read the same
  assert.deepEqual(M.differences(m, M.parseMemory(M.decodeDump(M.encodeDump(image, L, L.panelId), L), L), L), []);
  for (const bad of [msgs.slice(0, -1), msgs.slice(1), msgs.filter((_x, i) => i !== 40), msgs.slice(0, 30).concat(msgs.at(-1))]) assert.throws(() => M.decodeDump(bad, L), /damaged/);
  // a DDD-1's dump is another unit's: its start block names it
  const one = M.encodeDump(M.buildMemory(M.emptyMemory(M.MODELS.ddd1), M.MODELS.ddd1), M.MODELS.ddd1);
  assert.equal(M.kindOf(one[0], L), null); assert.equal(def.libraryItems(one).length, 0); assert.equal(def.sendQuestion(one), null);
  assert.equal(def.libraryItems(msgs).length, 2); assert.match(def.sendQuestion(msgs).text, /replaces all patterns, songs, combinations and instrument settings on the DDD-5/);
  // pacing: the unit's own pauses
  assert.deepEqual([def.gapAfter(msgs[0]), def.gapAfter(msgs[1]), def.gapAfter(msgs.at(-1)), def.gapAfter([0x90, 36, 100])], [START_GAP, BLOCK_GAP, END_GAP, 0]);
});

test('DDD-5: songs: 24 of 115 bytes, a song as a part from 64h, the four patterns of CHANGE OPERATION stay with other edits', () => {
  const parts = [{ pattern: 5, repeat: null, tempoBy: 0 }, { pattern: 7, repeat: { from: 1, times: 2 }, tempoBy: 0 }, { pattern: 8, repeat: null, tempoBy: 10 }, { song: 23, repeat: null, tempoBy: -12 }];
  const rec = M.encodeSong({ name: 'My song', tempo: 97, set: 3, marks: [1, 0x7f, 0x82, 3], parts }, L);
  assert.equal(rec.length, 115); assert.equal(hex(rec.subarray(0, 25)), `0a${hex(Buffer.from('My song '))}6103017f8203050782000 8ff0a7bff8c`.replace(' ', ''));
  const s = M.decodeSong(rec, L); assert.deepEqual(s.parts, parts); assert.deepEqual(s.marks, [1, 0x7f, 0x82, 3]);
  assert.equal(hex(M.emptySong(7, L).subarray(0, 16)), `00${hex(Buffer.from('*SNG-07*'))}78007f7f7f7f00`); assert.ok(M.isEmptySong(M.emptySong(3, L)));
  // the editor's song: name, tempo and parts change, the four bytes stay
  const model = S.songModel(rec, L); assert.deepEqual(model.steps[3], { pattern: S.SONG_PART + 23, repFrom: 0, times: 1, tempoBy: -12 });
  const again = S.songBytes(T.T, { ...model, name: 'abc', steps: model.steps.slice(0, 2) }, rec); assert.deepEqual(M.decodeSong(again, L).marks, [1, 0x7f, 0x82, 3]); assert.equal(M.decodeSong(again, L).parts.length, 2);
  // 100 bytes for the parts
  const long = Array.from({ length: 300 }, (_, i) => ({ pattern: i % 100, repFrom: 0, times: 1, tempoBy: 0 })); assert.equal(S.partsThatFit(long, L), 100);
  assert.equal(M.decodeSong(S.songBytes(T.T, { name: 'x', steps: long }, M.emptySong(0, L)), L).parts.length, 100);
  assert.equal(groove.songs.count, 24); assert.equal(groove.songs.maxSteps, 100); assert.equal(M.placeName('songs', 5, L), 'SNG05'); assert.equal(groove.songs.slotLabel(5).slice(0, 2), '05');
});

test('DDD-5: instrument settings: every value has its place, the keys are named as the unit shows them', () => {
  const s = T.settings, d = s.init();
  assert.equal(d.length, 6 * 80); assert.equal(s.params.length, 6 * 14 * 7); assert.equal(new Set(s.params.map((p) => p.key)).size, s.params.length);
  for (const p of s.params) for (const v of p.options ? [p.options[0][0], p.options.at(-1)[0]] : [p.min, p.max]) { const x = u8(d); writeParam(x, p, v); assert.equal(readParam(x, p), v, p.key); assert.equal(x.filter((b, i) => b !== d[i]).length <= 1, true, p.key); }
  const P = (k) => s.params.find((p) => p.key === k);
  // key C of I=2 is the third entry: instrument, tune, decay, level and pan, mode and touch sense
  const o = 2 * 80 + 5 * 2, x = u8(d); for (const [col, v] of [['inst', 30], ['tune', 101], ['decay', 9], ['level', 12], ['out', 5], ['mode', 2], ['touch', 7]]) writeParam(x, P(`s2.C.${col}`), v);
  assert.equal(hex(x.subarray(o, o + 5)), '1e6509c527');
  const a = P('s2.A.inst'); assert.deepEqual(a.options[0], [0, 'I01 BASS 1']); assert.deepEqual(a.options[28], [28, 'I29 PUL BASS']); assert.deepEqual(a.options[29], [29, 'C11 ROM card 1, sound 1']); assert.deepEqual(a.options.at(-1), [44, 'C28 ROM card 2, sound 8']);
  assert.equal(P('s0.A.out').label, 'STEREO PAN'); assert.deepEqual(P('s0.A.out').options.map((v) => v[1]).join(' '), 'L3 L2 L1 C R1 R2 R3'); assert.doesNotMatch(a.help, /sampling/);
  const maps = s.kit.maps(d); assert.equal(maps.length, 6); assert.deepEqual(maps[0].kit.notes.slice(0, 3).map((n) => [n.note, n.label]), [[36, 'A BASS 1'], [38, 'B SNARE 1'], [42, 'C CL HIHAT']]);
  assert.equal(s.kit.param('s3', 'level', 48).key, 's3.H.level'); assert.equal(s.kit.param('s3', 'level', 47), null);
  const k = groove.kits('R'); assert.equal(k.map.length, 14); assert.equal(k.map[13].label, 'N CABASA');
});

test('DDD-5: a change goes into a fresh read; what changed on the unit stays, the combinations too; Put back', async () => {
  const x = bench();
  assert.match(groove.batch.empty(x.api), /MODE key 5 \(SYSTEM FUNCTION\), then f-8 until \*MIDI\* shows/);
  await T.readMemory(x.api); assert.equal(T.pending(x.api).length, 0);
  const p = groove.patterns.open(x.api, 'P', 0); assert.ok(p.events.length > 5); groove.patterns.keep(x.api, 'P', 0, { ...p, events: p.events.slice(1) });
  const s = groove.songs.open(x.api, 0); groove.songs.keep(x.api, 0, { ...s, steps: [...s.steps, { pattern: S.SONG_PART + 23, repFrom: 0, times: 1, tempoBy: 0 }] });
  const sets = u8(x.g.objectData.settings); sets[80 + 5 * 7] = 9; x.g.setObjectData('settings', sets);
  assert.match(groove.songs.patternChoices(x.g.ctx)[100][1], /^SNG00 Demo 5 parts/);
  assert.deepEqual(T.pending(x.api).map((i) => i.label), ['PTN00', 'SNG00', 'Instrument settings']);
  // changed on the panel meanwhile: a pattern, a setting, a combination
  const mem = x.sim.state.memory; mem.patterns[50] = mem.patterns[1]; mem.sets[4][0] = 3; mem.combis[1][1] = 0x15; mem.songs[5] = M.encodeSong({ name: 'Panel', tempo: 90, set: 0, marks: [0, 1, 0x7f, 0x7f], parts: [{ pattern: 1 }] }, L);
  const before = structuredClone(mem);
  assert.deepEqual(await T.sendChanges(x.api), []);
  assert.deepEqual(x.asked.map((a) => a[0]), ['Send to the DDD-5']); assert.match(x.asked[0][1], /Do not press a key on the unit until it is read back: TAP TEMPO\/CANCEL empties its memory\.$/); assert.doesNotMatch(x.asked[0][1], /PROTECT/);
  const m = x.sim.state.memory; assert.equal(x.sim.state.loads, 1); assert.equal(x.sent.length, dumpOf(x.sim).length);
  assert.ok(!M.isEmptyPattern(m.patterns[50])); assert.equal(m.sets[4][0], 3); assert.equal(m.sets[1][35], 9); assert.equal(m.combis[1][1], 0x15); assert.deepEqual(M.decodeSong(m.songs[5], L).marks, [0, 1, 0x7f, 0x7f]);
  assert.equal(M.decodeSong(m.songs[0], L).parts.at(-1).song, 23); assert.equal(T.pending(x.api).length, 0); assert.match(x.said.at(-1), /read back: the same/);
  assert.deepEqual(x.g.objectData.memory, M.buildMemory(m, L));
  // Put back: the memory before the send, with the combinations
  await T.memory.actions[1].run(x.api); assert.deepEqual(M.differences(before, x.sim.state.memory, L), []); assert.match(x.said.at(-1), /Put back/);
  // read back different: said, with what to do
  M.keep(x.st, 'patterns', 9, before.patterns[1], L); x.state.cable = (b, n) => (M.kindOf(b, L) === 'start' ? null : b);
  assert.match((await T.sendChanges(x.api))[0], /Read back different: PTN09\. Send again\. If it stays different, select Put back on the Memory page\./);
});

test('DDD-5: combinations and the sections of a song: read, changed, sent; a rhythm without a fill-in is warned of', async () => {
  const e = M.emptyCombi(); assert.equal(hex(e), '7c7c7c7c7c7c78'); assert.ok(M.isEmptyCombi(e)); assert.deepEqual(M.riskOf(e), []);
  for (const raw of ['0002040605078c', '7c7c7c7c7c7c28', '5d5e5c5f5c5dfa', '80fe8486fd8778']) assert.equal(hex(M.encodeCombi(M.decodeCombi(u8(Buffer.from(raw, 'hex'))), L)), raw);
  const c = M.decodeCombi(u8([0, 2, 5 << 2, 0x7c, 1, 0x7c, 97])); assert.deepEqual(c.steps[2], { song: 5, section: 0, flag: 0 }); assert.equal(c.steps[3].song, null); assert.equal(c.tempo, 97);
  assert.equal(S.combiWord(M.encodeCombi(c, L)), 'Ra=S00R Fa=S00F Rb=S05R I=S00I'); assert.deepEqual(M.riskOf(M.encodeCombi(c, L)), ['Fb']);
  const fill = (n) => () => M.encodeSong({ name: 'x', marks: [1, 2, n, 4], parts: [] }, L); assert.deepEqual([30, 31, 32].map((n) => M.muteFills(M.encodeCombi(c, L), fill(n))), [[], ['Fa'], []]);
  const x = bench(); await T.readMemory(x.api);
  M.keep(x.st, 'combis', 7, M.encodeCombi(c, L), L); assert.deepEqual(T.pending(x.api).map((i) => [i.label, i.detail]), [['CMBN8', 'Ra=S00R Fa=S00F Rb=S05R I=S00I']]);
  const other = u8(M.itemAt(x.st, 'songs', 9, L)); other.set([4, 0x7f, 7, 0x83], 11); assert.ok(!M.isEmptySong(other, L)); M.keep(x.st, 'songs', 9, other, L);
  x.sim.state.memory.combis[3] = u8([4, 6, 4, 6, 5, 7, 200]); // changed on the panel meanwhile
  assert.deepEqual(await T.sendChanges(x.api), []); assert.match(x.asked[0][1], /a rhythm without a fill-in: the unit can lose its whole memory/);
  const m = x.sim.state.memory; assert.deepEqual(M.decodeCombi(m.combis[7]), c); assert.equal(hex(m.combis[3]), '040604060507c8'); assert.deepEqual(M.decodeSong(m.songs[9], L).marks, [4, 0x7f, 7, 0x83]); assert.equal(T.pending(x.api).length, 0);
  // with its fill-in: no warning; Undo takes the change away
  M.keep(x.st, 'combis', 7, M.encodeCombi({ ...c, steps: c.steps.map((s, k) => (k === 3 ? { song: 5, section: 2 } : s)) }, L), L);
  await T.sendChanges(x.api); assert.doesNotMatch(x.asked[1][1], /lose its whole memory/); assert.equal(m.combis.length, 8);
  M.keep(x.st, 'combis', 0, e, L); T.pending(x.api)[0].undo(); assert.equal(T.pending(x.api).length, 0);
  assert.match(T.memory.params.find((p) => p.key === 'combis').dynamic(x.g.objectData.memory).options[0][1], /^3 of 8$/);
});

test('DDD-5: translators; registered, as a drum machine; what the unit needs is said', async () => {
  const d = T.settings.init(), c = T.settings.toCommon(d);
  assert.equal(c.kind, 'rhythm'); assert.equal(c.notes.length, 14); assert.deepEqual([c.notes[0].note, c.notes[0].label, c.notes[0].name, c.notes[0].level, c.notes[0].pan], [36, 'A', 'BASS 1', 1, 0]);
  assert.deepEqual(T.settings.fromCommon(c, null).data, d);
  const other = T.settings.fromCommon({ kind: 'rhythm', notes: [{ note: 36, name: 'Kick', level: 0.5, pan: -1 }, { note: 38, name: 'Snare' }, { note: 42, name: 'Closed Hi-Hat' }, { note: 49, name: 'Crash Cymbal' }] }, d);
  const e = (k) => [...other.data.subarray(5 * k, 5 * k + 5)]; assert.equal(T.T.internal[e(0)[0]].slice(0, 4), 'BASS'); assert.equal(e(0)[3], 8 << 4 | 6); assert.equal(T.T.internal[e(1)[0]].slice(0, 5), 'SNARE'); assert.equal(T.T.internal[e(2)[0]], 'CL HIHAT'); assert.equal(T.T.internal[e(3)[0]], 'CRASH');
  const mem = T.memory.init(), mc = T.memory.toCommon(mem); assert.equal(mc.extra.family, 'korg-ddd5-memory'); assert.deepEqual(T.memory.fromCommon(mc, null).data, mem);
  const { DEF_IDS, getDevice } = await import('../js/devices/registry.js'), { deviceFamily } = await import('../js/devices/families.js');
  assert.ok(DEF_IDS.includes('korg-ddd5')); assert.equal(deviceFamily(getDevice('korg-ddd5')), 'drum');
  assert.equal(def.deviceId, false); assert.equal(def.identity, false); assert.ok(def.unitSetup[0].required); assert.match(def.unitSetup[0].where, /f-8 until \*MIDI\* shows/); assert.match(def.coverage, /24 songs, 8 combinations and 6 instrument settings/);
  for (const o of def.objects) { assert.equal(o.autoLoad, false); assert.equal(o.notLive, true); assert.equal(o.sendAll, undefined); }
  assert.deepEqual(def.requests.map((r) => hex(r.bytes())), ['f042301610f7']); assert.equal(def.fullDump[0].entry, 'Whole memory');
});
