// Korg ESX-1 and EMX-1 (js/devices/defs/korg-esx*.js): messages, patterns, songs, the groove pages, card files, sounds.
// tests/korg-esx-emu.test.js runs the same scene on the units' own programs.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, settle, byText } from './helpers/fakedom.js';
const restore = installFakeDom();
after(() => restore());
const { DEFS, bench, scene, wildPattern } = await import('./helpers/korg-esx-bench.js');
const B = await import('../js/devices/defs/korg-esx-data.js'), C = await import('../js/devices/defs/korg-esx-card.js'), Pages = await import('../js/devices/defs/korg-esx-pages.js');
const { esxSim } = await import('../js/devices/defs/korg-esx-sim.js');
const { readParam, writeParam, paramRange, formatParam } = await import('../js/core/model/memmap.js');
const G = await import('../js/devices/generic/groove/model.js');
const { findStepLanes } = await import('../js/devices/generic/step-lanes.js');
const ctx = { channel: 3 }, u8 = (b) => Uint8Array.from(b), OTHER = { esx1: 'emx1', emx1: 'esx1' };

for (const which of ['esx1', 'emx1']) {
  const def = DEFS[which], D = def.esx.D, T = def._test, { M } = D, id = D.MODEL;

  test(`${which}: messages: 7 bits, lengths, damaged ones; what never goes out`, () => {
    const d = wildPattern(D), raw = M.pattern(ctx, d); assert.deepEqual([...raw.slice(0, 5)], [0xf0, 0x42, 0x33, id, 0x40]); assert.ok(raw.slice(1, -1).every((v) => v < 128)); assert.deepEqual(D.dump(raw), d);
    const cut = u8([...raw.slice(0, 900), 0xf7]); assert.equal(D.dump(raw.slice(1)), null); assert.equal(D.dump(cut), null); assert.equal(def.skipOnSend(cut), 'damaged dump'); assert.equal(def.skipOnSend(raw), null);
    assert.deepEqual([...M.writePattern(ctx, 200)], [0xf0, 0x42, 0x33, id, 0x11, 1, 72, 0xf7], 'bank, then number'); assert.deepEqual([...M.select(ctx, 200)], [0xb3, 0, 0, 0xb3, 32, 1, 0xc3, 72]);
    for (const b of [[0xf0, 0x42, 0x22, id, 1, 0xf7], [0xf0, 0x42, 0x33, id, 0x77, 0xf7], [0xf0, 0x42, 0x33, id, 0x11, 2, 0, 0xf7], [0xf0, 0x42, 0x33, id, 0x1a, 64, 0xf7], [0xf0, 0x42, 0x33, id, 0x43, 0xf7], [0xf0, 0x42, 0x33, 0x57, 0x40, 0, 0xf7]]) assert.ok(def.skipOnSend(u8(b)), b.join());
    assert.equal(def.rewriteOnSend(raw, { channel: 9 })[0][2], 0x39); assert.equal(def.rewriteOnSend(raw, ctx), null);
    const who = def.simulate().handle(u8([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]))[0]; assert.ok(def.identity(who)); assert.match(def.describeIdentity(who), /system 1\.02/); assert.ok(!DEFS[OTHER[which]].identity(who));
  });

  test(`${which}: every setting of a pattern and the global: read, written, shown`, () => {
    const seen = new Uint8Array(D.PATTERN), groups = new Set(T.pattern.layout.map((l) => l.group));
    for (const p of D.PATTERN_PARAMS) {
      const { min, max } = paramRange(p), zero = D.initPattern(), full = new Uint8Array(D.PATTERN).fill(255);
      for (const base of [zero, full]) for (const v of p.options ? [p.options[0], p.options[p.options.length >> 1], p.options.at(-1)].map((o) => o[0]) : [min, max, (min + max) >> 1]) { const d = Uint8Array.from(base); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); assert.ok(formatParam(p, v)); d.forEach((b, i) => { seen[i] |= b ^ base[i]; }); }
      assert.ok(groups.has(p.group), p.group);
    }
    const bare = [...seen].map((b, i) => (b ? null : i)).filter((i) => i !== null); assert.ok(bare.length <= 20, `${bare.length} bytes without a setting: ${bare.map((i) => i.toString(16)).join(' ')}`);
    for (const p of D.GLOBAL_PARAMS) for (const v of p.options ? p.options.map((o) => o[0]) : [p.min, p.max]) { const d = D.initGlobal(); writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key); }
    for (const group of [`Steps ${D.parts[0].name}`, `Steps ${D.parts[D.keyParts[0]].name}`, 'Motion 1', `Steps ${D.accents[0].name}`]) { const f = findStepLanes(T.pattern.params.filter((p) => p.group === group), group, true); assert.equal(f?.length, 64, group); assert.ok(groups.has(group + B.LATER)); assert.ok(T.pattern.groupInfo[group].note); }
  });

  test(`${which}: patterns on the groove pages keep every byte; edits change only theirs`, () => {
    for (const bars of [1, 3, 8]) for (const beat of [0, 1, 2, 3]) {
      const d = wildPattern(D, bars, beat), m = D.toModel(d), r = D.fromModel(m, d); assert.deepEqual(r.data, d, `${bars} ${beat}`); assert.equal(r.other, 0);
      for (const p of m.parts ?? D.modelParts(null)) { const keys = new Set(D.controls(m, p.id).map((c) => c.key)); assert.ok(m.events.filter((e) => e.ctl && e.part === p.id).every((e) => keys.has(e.ctl)), p.id); }
    }
    const d = D.initPattern(), m = D.toModel(d), drum = D.rowNotes(null)[0]; m.events.push({ part: 'D', tick: 3 * B.TICKS, note: drum, vel: 100, gate: B.TICKS }, { part: 'D', tick: 3 * B.TICKS, note: 1, vel: 100, gate: 1 }, { part: `p${D.keyParts[0]}`, tick: 0, note: 48, vel: 100, gate: 2 * B.TICKS });
    const r = D.fromModel({ ...m, tempo: 100, length: 32 * B.TICKS }, d); assert.equal(r.other, 1); assert.ok(D.onAt(r.data, D.drumRows[0], 3)); assert.ok(D.onAt(r.data, D.keyParts[0], 0)); assert.equal(B.tempoOf(r.data), 100); assert.equal(B.lengthOf(r.data), 2);
    const kits = { parts: def.groove.kits('parts', {}) }, back = G.smfToPattern(G.patternToSmf(m, { kits }).bytes, D.toModel(D.initPattern()), { limits: def.groove.patterns.limits, kits }); assert.ok(back.pattern.events.some((e) => e.note === drum && e.tick === 3 * B.TICKS));
    // Write fills the bars behind the length with the pattern's own
    const three = wildPattern(D, 3), f = D.filled(three), notes = D.parts[D.keyParts[0]].at + D.parts[D.keyParts[0]].k.notes, bar = (k) => [...f.slice(notes + 16 * k, notes + 16 * k + 16)]; assert.deepEqual([bar(3), bar(4), bar(7)], [bar(2), bar(0), bar(2)]); assert.deepEqual(D.filled(f), f);
  });

  test(`${which}: songs: events stay with their position`, () => {
    const steps = [{ pattern: 3, offset: -5, events: [[0, D.NOTE, 0x0124, 4], [9, D.DESTS[4].id, 77, 0xaaaa]] }, { pattern: 254, offset: 0, events: [] }, { pattern: 5, offset: 24, events: [[127, D.MUTES, 0, 0x0f]] }], s = D.songBytes(steps, D.initSong());
    assert.deepEqual(D.songSteps(s), steps); const moved = D.songBytes([steps[2], steps[0]], s); assert.deepEqual(D.songSteps(moved), [steps[2], steps[0]]); assert.equal(D.eventsOf(moved), 3); assert.equal(D.songLength(moved), 2);
    const all = B.upTo(64).map((i) => (i === 7 ? s : D.initSong())); assert.deepEqual(D.songsOf(D.joinSongs(all)), all); assert.deepEqual(D.dump(M.songs(ctx, D.joinSongs(all))), D.joinSongs(all)); assert.deepEqual(D.dump(M.song(ctx, s)), s);
    assert.equal(new Set(D.EVENT_KINDS.map((k) => k[1])).size, D.EVENT_KINDS.length); assert.equal(D.keyName(0), D.parts[D.order.indexOf(0) >= 0 ? D.order[0] : 0].name);
  });

  test(`${which}: read, edit, write, store: on the simulated unit`, () => scene(bench(def)));

  test(`${which}: another mode, a unit that plays, Protect, the page that plays`, async () => {
    const unit = def.simulate(), x = bench(def, unit); unit.state.mode = 'song'; const before = Uint8Array.from(unit.state.edit);
    await assert.rejects(T.readPattern(x.api, 20), /Press its Pattern key/); assert.deepEqual(unit.state.edit, before, 'as it was');
    unit.state.mode = 'pattern'; assert.deepEqual(await T.readPattern(x.api, 20), unit.state.patterns[20]);
    unit.state.playing = true; await assert.rejects(T.readPattern(x.api, 20), /refused\. Stop it/); unit.state.playing = false;
    await T.readAll(x.api); assert.equal(x.st.patterns.size, 256); assert.equal(x.st.songs.length, 64); assert.match(def.groove.patterns.slotLabel(0, 1), /A02 Demo 2/);
    const no = bench(def, def.simulate(), { ask: () => false }); no.st.edits.set(3, wildPattern(D)); assert.equal(await T.sendChanges(no.api), null); assert.equal(no.st.edits.size, 1);
    const locked = esxSim(D, { protect: 1 }); assert.equal(locked.handle(M.bank({ channel: 0 }, 0, new Uint8Array(D.PATTERN * 64)))[0][4], 0x24); assert.equal(locked.handle(M.writePattern({ channel: 0 }, 4))[0][4], 0x22);
    const pv = def.groove.preview, was = Uint8Array.from(unit.state.edit), m = def.groove.patterns.open(x.api, 0, 1); await pv.prepare(x.api, m); assert.notDeepEqual(unit.state.edit, was); await pv.finish(x.api); assert.deepEqual(unit.state.edit, was);
  });

  test(`${which}: files: a dump as its items, questions, the complete dump`, () => {
    const c = { channel: 0 }, sim = def.simulate(), bank = sim.handle(M.askBank(c, 3))[0], songs = sim.handle(M.askSongs(c))[0], items = def.libraryItems([bank, songs, sim.handle(M.askGlobal(c))[0]]);
    assert.equal(items.length, 64 + 64 + 1); assert.equal(items[63].label, 'Pattern D64'); assert.deepEqual([...items[63].msgs[1].slice(5, 7)], [1, 127]); assert.equal(items[64].object, 'song');
    for (const it of [items[0], items[63], items[64], items[128]]) { const o = def.objects.find((y) => y.key === it.object); assert.deepEqual(o.fromSyx(it.msgs), it.data); assert.deepEqual(o.fromSyx([o.toSyx(it.data, ctx)].flat()), it.data); }
    assert.match(def.sendQuestion([bank, songs]).text, /all 64 songs.*Protect must be Off/s); assert.match(def.sendQuestion(items[4].msgs).text, /pattern D05/); assert.equal(def.sendQuestion([M.pattern(ctx, D.initPattern())]), null);
    const pair = def.libraryItems(items[4].msgs); assert.equal(pair.length, 1); assert.equal(pair[0].label, 'Pattern D05');
    for (const s of def.fullDump) assert.ok(def.requests.some((r) => r.label === s.request), s.request);
  });

  test(`${which}: sounds of other models: an own pattern whole; of the ${OTHER[which]} what both have`, () => {
    const o = DEFS[OTHER[which]], d = wildPattern(D), c = JSON.parse(JSON.stringify(T.pattern.toCommon(d))); assert.deepEqual(T.pattern.fromCommon(c, null).data, d);
    const theirs = wildPattern(o.esx.D, 2), r = T.pattern.fromCommon(JSON.parse(JSON.stringify(o._test.pattern.toCommon(theirs))), D.initPattern()); assert.equal(r.data.length, D.PATTERN); assert.equal(B.nameOf(r.data), B.nameOf(theirs)); assert.equal(B.lengthOf(r.data), 2); assert.ok(r.report.dropped.length);
    for (const n of [0, 1]) assert.deepEqual(B.upTo(32).map((s) => D.onAt(r.data, D.drumRows[n], s)), B.upTo(32).map((s) => o.esx.D.onAt(theirs, o.esx.D.drumRows[n], s)));
    const s = D.songBytes([{ pattern: 9, events: [[1, D.NOTE, 0, 1]] }], D.initSong()), cs = JSON.parse(JSON.stringify(T.song.toCommon(s))); assert.deepEqual(T.song.fromCommon(cs, null).data, s); assert.ok(o._test.song.fromCommon(cs, null).report.dropped.length);
  });

  test(`${which}: the page Song events`, async () => {
    const x = bench(def), root = document.createElement('div'), v = Pages.eventsPage(root, x.g, def); assert.match(root.textContent, /not read yet/);
    await T.readAll(x.api); x.g.emit('groove-batch', { reload: true }); assert.match(root.textContent, /0 here, 3 in the song/);
    x.g.grooveState.esxEvents.step = 1; x.g.emit('groove-batch', { reload: true }); assert.match(root.textContent, /3 here/); assert.ok(!/undefined|NaN/.test(root.textContent));
    byText(root, 'button', '＋ Add event').click(); assert.equal(D.eventsOf(def.esx.songAt(x.st, 0)), 4); assert.match(root.textContent, /1 change not sent/); byText(root, 'button', 'Clear song').click(); assert.equal(D.eventsOf(def.esx.songAt(x.st, 0)), 0); v.destroy();
  });
}

const tone = (n, f, a = 12000) => Int16Array.from({ length: n }, (_, i) => a * Math.sin(i * f) * Math.exp(-i / n * 3));
/** An empty card file, as the unit's own format function leaves it (its tag and counts). */
const emptyCard = (D) => { const b = new Uint8Array(0x250000); b.set([0x4b, 0x4f, 0x52, 0x47, 0, 0, 0, 0x71], 0x1b0000); return C.putParts(C.buildCard(b, []), { global: D.initGlobal(), patterns: Uint8Array.from({ length: 0 }), songs: D.joinSongs(B.upTo(64).map(() => D.initSong())) }); };

test('esx1: a card file: filled, changed, its WAV files back byte for byte', async () => {
  const D = DEFS.esx1.esx.D, empty = emptyCard(D); assert.ok(C.isCard(empty)); assert.equal(C.openCard(empty).samples.length, 0); assert.throws(() => C.openCard(new Uint8Array(100)), /not a file of all data/);
  const p = { ...C.partsOf(empty) }; p.patterns.set(wildPattern(D), 5 * D.PATTERN); const songs = B.upTo(64).map(() => D.initSong()); songs[9] = D.songBytes([{ pattern: 1, events: [[1, D.NOTE, 7, 1]] }], songs[9]); p.songs = D.joinSongs(songs); assert.deepEqual(C.partsOf(C.putParts(empty, p)), p);
  const one = C.change({ ...C.sampleFrom([tone(5000, 0.1)], 44100, { name: 'Kick/long name', loop: { start: 100, end: 4000 } }), n: 7 }, { start: 20, tune: -1.5, stretch: 128 }), two = { ...C.sampleFrom([tone(999, 0.2), tone(999, 0.3)], 22050, { name: 'Pair' }), n: 7 };
  const file = C.buildCard(empty, [one, two]), open = C.openCard(file); assert.deepEqual(open.samples.map(C.labelOf), ['007', '007 stereo']); assert.deepEqual(open.samples.map(C.numberOf), [7, 263]);
  assert.deepEqual(C.read(open.samples[0]), { name: 'Kick/lon', start: 20, end: 4000, loop: 100, rate: 44100, tune: -1.5, stretch: 128, slices: 0 }); assert.equal(C.read(open.samples[1]).tune, -12, 'half the rate plays an octave down'); assert.deepEqual(C.buildCard(file, open.samples), file); assert.deepEqual(C.partsOf(file).global, C.partsOf(empty).global);
  for (const s of open.samples) { const w = C.wavOfSample(s), own = C.ownSample(w); assert.deepEqual(own.data, s.data); assert.deepEqual(own.entry, s.entry); assert.deepEqual({ ...own, n: s.n }.cuts, s.cuts); const x = C.exactWav(w); assert.deepEqual(x.channels, C.soundOf(s)); if (!s.stereo) assert.deepEqual(x.loop, { start: 100, end: 4000 }); }
  const kept = C.sampleFrom(C.soundOf(open.samples[0]), 44100, { old: open.samples[0] }); assert.deepEqual(kept.entry, open.samples[0].entry, 'the same sound again: nothing changes'); assert.equal(C.read(C.sampleFrom([tone(500, 0.3)], 44100, { old: open.samples[0] })).name, 'Kick/lon');
  assert.throws(() => C.buildCard(empty, B.upTo(3).map((n) => ({ ...one, n, data: [new Uint8Array(0x900000)] }))), /do not fit/);
  const hurt = Uint8Array.from(file); hurt[0x250000] = 0; assert.deepEqual(C.openCard(hurt).bad, ['007']);
  const u = await Pages.toUnit({ rate: 44100, channels: [Float32Array.from(tone(4410, 0.1), (v) => v / 32768), new Float32Array(4410)] }, 'left', () => true); assert.equal(u.rate, 44100); assert.deepEqual(u.channels, [tone(4410, 0.1)], '16-bit values stay');
  const slow = await Pages.toUnit({ rate: 8000, channels: [new Float32Array(800).fill(0.1)], loop: { start: 80, end: 799 } }, 'stereo', () => true); assert.equal(slow.rate, 44100); assert.ok(Math.abs(slow.channels[0].length - 4410) < 3); assert.equal(slow.loop.start, 441);
  assert.equal(Pages.freeNumber([{ n: 0 }, { n: 1 }].map((s) => ({ ...s, stereo: false })), false), 2); assert.equal(Pages.freeNumber([], true, 9), 9);
});

test('esx1: the page Samples', async () => {
  const def = DEFS.esx1, D = def.esx.D, x = bench(def); await def._test.readAll(x.api);
  x.g.grooveState = { esxCard: { bytes: emptyCard(D), samples: [{ ...C.sampleFrom([tone(640, 0.1)], 44100, { name: 'Snare' }), n: 2 }], name: 'A.ESX', changed: false } };
  const root = document.createElement('div'), v = Pages.samplesPage(root, x.g, def); assert.match(root.textContent, /1 samples/); assert.ok(!/undefined|NaN/.test(root.textContent)); assert.equal(D.names.list.get(2), 'Snare'); assert.ok(D.PATTERN_PARAMS.find((p) => p.key === 'p0sample').dynamic(D.initPattern()).options.some((o) => /^002 Snare/.test(o[1])));
  byText(root, 'button', 'Put in patterns').click(); await settle(); assert.deepEqual(C.partsOf(x.g.grooveState.esxCard.bytes).patterns.slice(0, D.PATTERN), x.st.patterns.get(0)); assert.match(root.textContent, /not saved/);
  byText(root, 'button', 'Remove').click(); assert.match(root.textContent, /No samples/); v.destroy(); D.names.list = null;
});
