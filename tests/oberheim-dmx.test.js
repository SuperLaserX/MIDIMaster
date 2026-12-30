// Oberheim DMX and DX editors against their simulated unit: messages, sequences, songs, sending without breaking the memory,
// the details page, the library. Against their own OS: oberheim-dmx-emu.test.js.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, settle, byText } from './helpers/fakedom.js';
const restore = installFakeDom();
after(() => restore());
const M = await import('../js/devices/defs/oberheim-dmx-memory.js');
const S = await import('../js/devices/defs/oberheim-dmx-model.js');
const defs = { dmx: (await import('../js/devices/defs/oberheim-dmx.js')).default, dx: (await import('../js/devices/defs/oberheim-dx.js')).default };
const both = (name, f) => { for (const w of ['dmx', 'dx']) test(`${M.MODELS[w].name}: ${name}`, () => f(w, defs[w], M.MODELS[w])); };

function bench(def, ask = () => true) {
  const sim = def.simulate(), subs = new Set(), sent = [], asked = [], said = [], events = {}, state = { tamper: null, cable: null };
  const g = {
    def, demo: true, connected: true, objectData: {}, loadedKeys: new Set(), sim,
    transport: { sim, on: (_t, f) => { subs.add(f); return () => subs.delete(f); }, _reply: (m) => setTimeout(() => [...subs].forEach((f) => f(state.tamper?.(m) ?? m)), 1) },
    client: { send: async (b) => { sent.push(b); sim.handle(state.cable?.(b, sent.length) ?? b); }, sendNow: (b) => { sent.push(b); sim.handle(b); }, on() {}, off() {} },
    on: (e, f) => { (events[e] ??= new Set()).add(f); return () => events[e].delete(f); }, emit: (e, x) => events[e]?.forEach((f) => f(x)),
    setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); }, setBusy() {}, error: (e) => { throw e; }, can: () => true,
  };
  g.ctx = { channel: 0, loaded: g.loadedKeys };
  const api = { g, ctx: g.ctx, get data() { return g.objectData.memory; }, toast: (t) => said.push(t), confirm: async (title, text) => { asked.push(title); return ask(title, text); }, send: (l) => l.forEach((m) => g.client.sendNow(m)), refresh() {} };
  return { g, api, sim, sent, asked, said, state, st: M.stateOf(g), T: def._test, groove: def.groove };
}
const kinds = (sent) => sent.map((b) => b[3]).join('');

both('messages: a dump comes back byte for byte, damage is seen', (_w, def, m) => {
  const all = def.simulate().panel(), mem = M.parseAll(m, all);
  assert.equal(all.length, m.seqs + m.songs + 2); assert.deepEqual(M.buildAll(m, mem), all);
  assert.deepEqual([...M.songMessage(4, [2, 0xfe, 3, 0x21])], [0xf0, 0x10, 3, 2, 4, 0, 4, 0, 0, 0, 2, 0, 14, 15, 3, 0, 1, 2, 4, 2, 0xf7]);
  const one = M.seqMessage(3, mem.seqs[0]);
  assert.deepEqual([M.parse(one).n, M.parse(one).data], [3, mem.seqs[0]]);
  const broken = [one.map((v, i) => (i === 40 ? v ^ 1 : v)), Uint8Array.from([...one.slice(0, 41), 0xf7]), Uint8Array.from([...one.slice(0, 40), 0xf7])];
  for (const b of broken) { assert.ok(M.parse(b).error); assert.ok(!def.recognise(b)); assert.match(def.neverSend(b), /damaged/); assert.match(def.describe(b), /damaged/); }
  assert.equal(M.parse(Uint8Array.of(0xf0, 0x11, 3, 0, 0xf7)), null); assert.equal(def.describe(Uint8Array.of(0xf0, 0x10, 4, 0, 0xf7)), null);
  for (const bad of [all.slice(0, -1), all.slice(1), all.filter((_, i) => i !== 9), all.map((x, i) => (i === m.songs + 1 ? broken[0] : x))]) assert.throws(() => M.parseAll(m, bad));
  assert.deepEqual(M.buildAll(m, M.unpackAll(m, M.packAll(m, mem))), all);
});

both('sequences and songs keep every byte and every hit', (_w, def, m) => {
  const mem = def.simulate().state.memory;
  assert.deepEqual([...M.initSeq()], [2, 0, 75, 48, 4, 0, 0, 192, 0, 0, 192]);
  for (const d of mem.seqs.filter(Boolean)) { assert.deepEqual(M.encodeSeq(M.decodeSeq(d)), d); assert.deepEqual(S.seqBytes(m, S.seqModel(m, d)), { data: d, foreign: 0, double: 0 }); }
  for (const d of mem.songs.filter(Boolean)) { assert.deepEqual(M.encodeSong(M.decodeSong(d)), d); assert.deepEqual(S.songBytes(S.songModel(d), d), d); }
  for (const unit of M.UNITS) for (const beats of [1, 4, 7, 99]) {
    const length = 2 * unit * beats, hits = [...new Set([0, 1, length >> 1, length - 1])].filter((t) => t < length).map((tick, i) => ({ tick, voice: (i * 3) % 8, level: 1 + i % 3 }));
    const x = M.decodeSeq(M.encodeSeq({ length, period: 240, unit, beats, hits })); assert.deepEqual(x, { length, period: 240, unit, beats, hits });
    const model = S.seqModel(m, M.encodeSeq({ length, period: 25, unit, beats, hits })); assert.deepEqual(model.timeSig, [beats, 192 / unit]);
  }
  for (let v = 0; v < 8; v++) for (let l = 1; l < 4; l++) assert.deepEqual(M.decodeSeq(M.encodeSeq({ length: 1, period: 75, unit: 48, beats: 4, hits: [{ tick: 0, voice: v, level: l }] })).hits, [{ tick: 0, voice: v, level: l }]);
  assert.equal(new Set(S.SOUNDS[m.id].map((s) => s.note)).size, 24);
  const p = S.seqModel(m, null), two = S.seqBytes(m, { ...p, events: [{ part: 'D', tick: 0, note: 36 }, { part: 'D', tick: 0, note: 55 }, { part: 'D', tick: 5, note: 99 }] });
  assert.deepEqual([two.double, two.foreign, M.decodeSeq(two.data).hits], [1, 1, [{ tick: 0, voice: 0, level: 3 }]]);
  assert.equal(M.encodeSong({ tempo: 0, steps: [] }), null); assert.equal(M.encodeSong({ tempo: -200, steps: Array(300).fill(1) }).length, 255);
  assert.deepEqual([24, 25, 33, 41, 43, 50, 75, 240].map(M.bpmOf), [250, 240, 182, 146, 140, 120, 80, 25]); // as its display has them
  for (let v = 24; v <= 240; v++) { const d = Uint8Array.of(1, 0, v, 48, 4, 1, 0, 192); assert.deepEqual(S.seqBytes(m, S.seqModel(m, d)).data, d); }
  for (const bad of [[0, 0, 75, 48, 4], [1, 0, 23, 48, 4, 1, 0, 9], [1, 0, 241, 48, 4, 1, 0, 9], [1, 0, 75, 192, 4, 1, 0, 9], [1, 0, 75, 48, 0, 1, 0, 9], [1, 0, 75, 48, 4, 1, 0, 0], [1, 0, 75, 48, 4, 1, 0, 193]]) assert.match(def.neverSend(M.seqMessage(1, bad)), /damaged/);
  assert.match(def.neverSend(M.songMessage(1, [1, 100, 3])), /damaged/); assert.match(def.neverSend(M.songMessage(1, [1, 0, m.seqs])), /damaged/);
});

both('a change of a full place goes with the whole memory, one into an empty place alone', async (_w, def, m) => {
  const x = bench(def), before = structuredClone(x.sim.state.memory);
  await x.T.readMemory(x.api);
  const p = x.groove.patterns.open(x.api, 'S', 0); x.groove.patterns.keep(x.api, 'S', 0, { ...p, events: p.events.slice(1) });
  assert.deepEqual(x.T.pending(x.api).map((i) => i.label), ['SEQ 00']);
  x.sim.state.memory.songs[9] = x.sim.state.memory.songs[1]; // changed on the unit meanwhile
  assert.deepEqual(await x.T.sendChanges(x.api), []);
  assert.deepEqual(M.differences(before, x.sim.state.memory), ['SEQ 00', 'SONG 09']); assert.equal(x.sim.state.damaged, false); assert.equal(x.T.pending(x.api).length, 0);
  assert.equal(x.sent.length - x.sent.findIndex((b) => b[3] === M.CMD.begin), m.seqs + m.songs + 2);
  x.sent.length = 0; M.keep(x.st, 'seqs', 50, before.seqs[1]); M.keep(x.st, 'songs', 40, before.songs[1]); await x.T.sendChanges(x.api);
  assert.equal(kinds(x.sent), '12'); assert.equal(x.sim.state.damaged, false); assert.ok(x.sim.state.memory.songs[40]);
  x.sent.length = 0; M.keep(x.st, 'seqs', 50, null); await x.T.sendChanges(x.api); assert.ok(x.sent.some((b) => b[3] === 0)); assert.equal(x.sim.state.memory.seqs[50], null); assert.equal(x.sim.state.damaged, false);
});

both('nothing goes out after a bad read, a No, or a failed speed test; a send that broke off is repaired', async (_w, def, m) => {
  const long = M.encodeSeq({ length: 900, period: 99, unit: 48, beats: 4, hits: Array.from({ length: 900 }, (_, tick) => ({ tick, voice: 0, level: 1 })) });
  const x = bench(def), before = structuredClone(x.sim.state.memory); await x.T.readMemory(x.api);
  M.keep(x.st, 'seqs', 1, null);
  x.state.tamper = (b) => (b[3] === 3 && b[4] === 3 && b[5] === 0 ? Uint8Array.from([...b.slice(0, 9), 0xf7]) : b); await assert.rejects(x.T.sendChanges(x.api), /damaged/); assert.equal(x.sent.length, 0); x.state.tamper = null;
  const no = bench(def, (t) => t !== 'Now the way back'); await no.T.readMemory(no.api); M.keep(no.st, 'seqs', 1, null); assert.equal(await no.T.sendChanges(no.api), null); assert.ok(!no.sent.some((b) => b[3] === 0)); assert.equal(no.T.pending(no.api).length, 1);
  const slow = bench(def, (t) => !/^Does it show/.test(t)); slow.sim.state.memory.seqs[7] = long; await slow.T.readMemory(slow.api); M.keep(slow.st, 'seqs', 1, null);
  assert.equal(await slow.T.sendChanges(slow.api), null); assert.equal(kinds(slow.sent), '1'); const probe = M.parse(slow.sent[0]); assert.equal(probe.n, m.seqs - 1); assert.ok(slow.sent[0].length >= M.seqMessage(7, long).length); assert.match(slow.said.at(-1), /Nothing was sent/);
  // the cable, in the middle of the whole memory
  x.state.cable = (b, n) => (b[3] === 3 && n > m.songs + 4 ? Uint8Array.of(0xf0, 0x10, 3, 3, 1, 0xf7) : b); assert.match((await x.T.sendChanges(x.api))[0], /different/);
  x.state.cable = null; x.sim.state.error = false; assert.equal(x.T.pending(x.api).length, 1); assert.deepEqual(await x.T.sendChanges(x.api), []); assert.ok(x.asked.includes('The last send was not complete')); assert.deepEqual(M.differences(before, x.sim.state.memory), ['SEQ 01']);
  assert.equal(x.sim.state.damaged, false);
  const y = bench(def); await y.T.readMemory(y.api); const full = structuredClone(y.sim.state.memory); const [replace, back] = def.objects[0].actions;
  const other = M.emptyMemory(m); other.seqs[9] = before.seqs[2]; y.g.setObjectData('memory', M.packAll(m, other)); await replace.run(y.api); assert.deepEqual(M.differences(other, y.sim.state.memory), []);
  await back.run(y.api); assert.deepEqual(M.differences(full, y.sim.state.memory), []);
});

both('files: what breaks the memory is left out', (_w, def, m) => {
  const mem = def.simulate().state.memory, single = M.seqMessage(0, mem.seqs[0]), all = def.simulate().panel();
  assert.match(def.neverSend(M.seqMessage(4, null)), /empty/); assert.match(def.neverSend(M.songMessage(4, null)), /empty/); assert.match(def.neverSend(single), /empty place/);
  assert.ok(all.every((x) => def.neverSend(x) === null)); assert.match(def.sendQuestion(all).text, /empties/); assert.match(def.sendQuestion(all.slice(0, 9)).text, /incomplete/); assert.equal(def.sendQuestion([single]), null); assert.equal(def.sendQuestion([Uint8Array.of(0xf0, 0x41, 0xf7)]), null);
  const items = def.libraryItems([...all, single]); assert.deepEqual(items.map((x) => x.label), ['Whole memory', 'SEQ 00']); assert.deepEqual(M.unpackAll(m, items[0].data).seqs[0], mem.seqs[0]); assert.equal(def.libraryItems(all.slice(0, 50))[0].object, null);
  const o = def._test.memory, d = o.fromSyx(all); assert.deepEqual(o.toSyx(d), all.map((x) => Uint8Array.from(x))); assert.deepEqual(o.fromCommon(o.toCommon(d)).data, d); assert.ok(o.fromCommon({ osc: [] }).report.dropped.length); assert.match(o.params[0].dynamic(d).options[0][1], /^5 of/);
});

both('the pages: audition, song, details', async (w, def, m) => {
  const x = bench(def); await x.T.readMemory(x.api);
  assert.deepEqual(x.groove.audition(null, 38, 90, x.g.ctx)[0], [0x90, 38, 100]); assert.equal(x.groove.audition(null, 54, 90, x.g.ctx).length, w === 'dmx' ? 2 : 0);
  const s = x.groove.songs.open(x.api, 1); assert.equal(x.groove.songs.stepPattern(s.steps[0], x.groove.songs.pattern(x.api, 3)).tempo.toFixed(2), '82.19'); assert.match(x.groove.songs.patternChoices(x.g.ctx)[3][1], /2 bars 3\/4, 90 BPM/); assert.match(x.groove.songs.slotNote(null, 1, s).text, /-6/);
  x.groove.songs.keep(x.api, 1, { ...s, steps: s.steps.slice(1) }); assert.deepEqual([...M.itemAt(x.st, 'songs', 1)], [2, 6, 3, 3]);
  const { detailsPage } = await import('../js/devices/defs/oberheim-dmx-details.js');
  x.st.place = { seqs: 0, songs: 0 };
  const root = document.createElement('div'), page = detailsPage(root, x.g, def, m); await settle();
  const input = (re) => root.findAll((e) => e.tagName === 'INPUT' && re.test(e.title ?? e.getAttribute?.('title') ?? '')).at(-1), set = (re, v) => { const i = input(re); i.value = String(v); i.dispatchEvent(new Event('change')); };
  set(/^BPM/, 130); set(/^Beats/, 3); set(/^Length/, 4); const d = M.decodeSeq(M.itemAt(x.st, 'seqs', 0)); assert.deepEqual([d.period, d.beats, d.length], [46, 3, 576]); assert.equal(d.hits.length, M.decodeSeq(x.st.copy.seqs[0]).hits.length);
  byText(root, 'button', 'Songs').click(); set(/^As the unit/, -20); assert.equal(M.decodeSong(M.itemAt(x.st, 'songs', 0)).tempo, -20);
  byText(root, 'button', 'Select').click(); assert.deepEqual([...x.sent.at(-1)], [0xf3, 0]); byText(root, 'button', 'Clear').click(); assert.equal(M.itemAt(x.st, 'songs', 0), null);
  page.destroy();
});

test('DMX and DX: registered, as drum machines', async () => {
  const { DEF_IDS, getDevice } = await import('../js/devices/registry.js'), { deviceFamily } = await import('../js/devices/families.js');
  for (const id of ['oberheim-dmx', 'oberheim-dx']) { assert.ok(DEF_IDS.includes(id)); assert.equal(deviceFamily(getDevice(id)), 'drum'); }
});

test('DMX and DX: the drum grid shows the three buttons of a drum together, the top button first', async () => {
  const { drumRows } = await import('../js/devices/generic/views/groove-pattern.js');
  for (const id of ['oberheim-dmx', 'oberheim-dx']) {
    const kit = S.kitOf({ id }), rows = drumRows({ events: [{ part: 'D', tick: 0, note: 99, vel: 100, gate: 6 }] }, { key: 'D' }, kit);
    assert.deepEqual(rows.map((r) => r.note), [...S.SOUNDS[id].map((x) => x.note), 99]); // (a note without a button comes last)
    for (let v = 0; v < 8; v++) assert.equal(new Set(rows.slice(3 * v, 3 * v + 3).map((r) => S.soundAt({ id }, r.note).voice)).size, 1);
  }
});
