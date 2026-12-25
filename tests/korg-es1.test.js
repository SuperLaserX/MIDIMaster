// Korg ES-1 / ES-1 mkII (js/devices/defs/korg-es1*.js): messages, patterns, songs, the groove pages, card files, sounds.
// tests/korg-es1-emu.test.js runs the same scene on the units' own programs.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, settle, byText, answer, change } from './helpers/fakedom.js';
const restore = installFakeDom();
after(() => restore());
const { bench, scene, wildPattern } = await import('./helpers/korg-es1-bench.js');
const { default: def } = await import('../js/devices/defs/korg-es1.js');
const D = await import('../js/devices/defs/korg-es1-data.js'), C = await import('../js/devices/defs/korg-es1-card.js'), K = await import('../js/devices/defs/korg-es1-codec.js'), Pages = await import('../js/devices/defs/korg-es1-pages.js');
const { es1Sim } = await import('../js/devices/defs/korg-es1-sim.js');
const { readParam, writeParam, paramRange, formatParam } = await import('../js/core/model/memmap.js');
const G = await import('../js/devices/generic/groove/model.js');
const { findStepLanes } = await import('../js/devices/generic/step-lanes.js');
const { M } = D, T = def._test, ctx = { channel: 3 }, u8 = (b) => Uint8Array.from(b);

test('messages: 7 bits, lengths, damaged ones', () => {
  const d = wildPattern(), raw = M.pattern(ctx, d);
  assert.equal(raw.length, 1986); assert.deepEqual([...raw.slice(0, 5)], [0xf0, 0x42, 0x33, 0x57, 0x40]); assert.ok(raw.slice(1, -1).every((v) => v < 128)); assert.deepEqual(D.dump(raw), d);
  assert.equal(D.dump(raw.slice(1)), null); assert.equal(D.dump(u8([...raw.slice(0, 900), 0xf7])), null); assert.equal(def.skipOnSend(u8([...raw.slice(0, 900), 0xf7])), 'damaged dump'); assert.equal(def.skipOnSend(raw), null);
  assert.deepEqual([...M.writePattern(ctx, 100)], [0xf0, 0x42, 0x33, 0x57, 0x11, 0, 100, 0xf7]); assert.deepEqual([...M.value(ctx, 0x62, 5)], [0xb3, 99, 5, 0xb3, 98, 0x62, 0xb3, 6, 5]);
  // the makers' own messages, unknown ones and writes outside the memory never go out
  for (const b of [[0xf0, 0x42, 0x22, 0x57, 1, 0xf7], [0xf0, 0x42, 0x33, 0x57, 0x77, 0xf7], [0xf0, 0x42, 0x33, 0x57, 0x11, 1, 0, 0xf7], [0xf0, 0x42, 0x33, 0x57, 0x1a, 16, 0xf7], [0xf0, 0x42, 0x33, 0x57, 0x23, 0xf7]]) assert.ok(def.skipOnSend(u8(b)), b.join());
  assert.equal(def.rewriteOnSend(raw, { channel: 9 })[0][2], 0x39); assert.equal(def.rewriteOnSend(raw, ctx), null);
  assert.equal(def.describeIdentity(es1Sim().handle(u8([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]))[0]), 'Korg ES-1 (system 1.04)'); assert.ok(def.identity(es1Sim().handle(u8([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]))[0]));
});

test('every setting of a pattern: read, written, shown; all bits have one', () => {
  const seen = new Uint8Array(D.PATTERN);
  for (const p of D.PATTERN_PARAMS) {
    const { min, max } = paramRange(p), zero = new Uint8Array(D.PATTERN), full = new Uint8Array(D.PATTERN).fill(255);
    for (const base of [zero, full]) for (const v of p.options ? p.options.map((o) => o[0]) : [min, max, (min + max) >> 1]) { const d = Uint8Array.from(base); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); assert.ok(formatParam(p, v)); d.forEach((b, i) => { seen[i] |= b ^ base[i]; }); }
    assert.ok(T.pattern.layout.some((l) => l.group === p.group), p.group);
  }
  // left over: bits no setting changes (free in all of the unit's own patterns)
  assert.ok(seen.filter((b) => !b).length < 12, `${seen.filter((b) => !b).length} bytes without a setting`);
  for (const [group, lanes] of [['Steps 1', 5], ['Steps Audio In', 4], ['Steps Accent', 2], ['Motion', 4]]) { const f = findStepLanes(T.pattern.params.filter((p) => p.group === group), group, true); assert.equal(f.lanes.length, lanes, group); assert.equal(f.length, 64); assert.ok(T.pattern.groupInfo[group].note); }
  const d = D.initPattern(), on = T.pattern.params.find((p) => p.key === 'p0on14'); assert.equal(on.dynamic(d).hidden, false); d[2] = 0x20; assert.equal(on.dynamic(d).hidden, true, 'a triplet pattern leaves steps 13-16 out');
  D.setSample(d, 0, 0x83); assert.equal(D.sampleName(D.sampleOf(d, 0)), '03.S'); assert.match(T.pattern.params.find((p) => p.key === 'p1sample').dynamic(d).help, /Silent/); D.setSample(d, 0, D.OFF); assert.equal(D.sampleOf(d, 0), D.OFF);
});

test('patterns on the groove pages keep every byte; edits change only theirs', () => {
  for (const len of [1, 2, 3, 4]) for (const scale of [0, 1, 2, 3]) {
    const d = wildPattern(len, scale), m = D.toModel(d), r = D.fromModel(m, d); assert.deepEqual(r.data, d, `${len} ${scale}`); assert.equal(m.length, len * (scale > 1 ? 12 : 16)); assert.equal(r.other, 0);
    const keys = new Set(D.controls(m).map((c) => c.key)); assert.ok(m.events.filter((e) => e.ctl).every((e) => keys.has(e.ctl)));
  }
  const d = D.initPattern(), m = D.toModel(d); m.events.push({ part: 'ES', tick: 3, note: 36, vel: 100, gate: 1 }, { part: 'ES', tick: 3, note: 99, vel: 100, gate: 1 }, { part: 'ES', tick: 4, ctl: 'rev0', value: 1 }, { part: 'ES', tick: 4, ctl: 'accent', value: 1 });
  const r = D.fromModel({ ...m, tempo: 100, length: 32 }, d); assert.equal(r.other, 1); assert.equal(D.bit(r.data, D.part(0).steps, 3), 1); assert.equal(D.bit(r.data, D.AT.accSteps, 4), 1); assert.equal(readParam(r.data, D.PATTERN_PARAMS.find((p) => p.key === 'p0rv4')), 2); assert.equal(D.tempoOf(r.data), 100); assert.equal(D.lengthOf(r.data), 2);
  const smf = G.patternToSmf(m, { kits: { parts: def.groove.kits('parts', {}) } }); const back = G.smfToPattern(smf.bytes, { ...D.toModel(D.initPattern()) }, { limits: { grid: 1, length: 16 }, kits: { parts: def.groove.kits('parts', {}) } }); assert.ok(back.pattern.events.some((e) => e.note === 36 && e.tick === 3));
});

test('songs: events stay with their position', () => {
  const steps = [{ pattern: 3, events: [[0, 0x80, 0], [9, 0x61, 77]] }, { pattern: 4, events: [] }, { pattern: 5, events: [[2, 0x6b, 0x0f]] }], s = D.songBytes(steps, D.initSong());
  assert.deepEqual(D.songSteps(s), steps); const moved = D.songBytes([steps[2], steps[0]], s); assert.deepEqual(D.songSteps(moved), [steps[2], steps[0]]); assert.equal(D.eventsOf(moved), 3); assert.equal(D.songLength(moved), 2);
  const all = D.upTo(16).map((i) => (i === 7 ? s : D.initSong())); assert.deepEqual(D.songsOf(D.joinSongs(all)), all); assert.deepEqual(D.dump(M.songs(ctx, D.joinSongs(all))), D.joinSongs(all));
  assert.equal(D.eventValue(0x6b, 0x41), 'Mute: 1 sound'); assert.equal(D.eventValue(0x6b, 0x02), 'Solo: 2 sound'); assert.equal(D.eventValue(0x0b, 64), 'CNT'); assert.equal(D.eventName(0x8a), 'Hit Audio In'); assert.equal(new Set(D.EVENT_KINDS.map((k) => k[1])).size, D.EVENT_KINDS.length);
  // mutes: heard from the unit's Mute and Solo keys, and sent
  const muted = D.upTo(11).map(() => 0); D.mutesFrom(muted, [0x5d, 0x7f]); assert.deepEqual(muted.map((v, i) => v && i).filter(Boolean), [1]); D.mutesFrom(muted, [2, 0]); assert.deepEqual(muted.map((v, i) => (v ? null : i)).filter((v) => v !== null), [1]); D.mutesFrom(muted, [0, 0]); assert.ok(muted.every((v) => !v));
  muted[10] = muted[4] = 1; const v = D.muteValues(muted); D.mutesFrom(muted.fill(0), v.map((e) => e[1])); assert.equal(muted[10] + muted[4], 2);
});

test('read, edit, write, store: on the simulated unit', () => scene(bench()));

test('a unit in another mode, a unit that plays, Protect', async () => {
  const unit = def.simulate(), x = bench(unit); unit.state.mode = 'song'; const before = Uint8Array.from(unit.state.edit);
  await assert.rejects(T.readPattern(x.api, 20), /Press its Pattern key/); assert.deepEqual(unit.state.edit, before, 'as it was');
  unit.state.mode = 'pattern'; assert.deepEqual(await T.readPattern(x.api, 20), unit.state.patterns[20]);
  unit.state.playing = true; await assert.rejects(T.readPattern(x.api, 20), /refused\. Stop it/); unit.state.playing = false;
  await T.readAll(x.api); assert.equal(x.st.patterns.size, 128); assert.equal(x.st.songs.length, 16); assert.match(def.groove.patterns.slotLabel(0, 1), /A02 96 BPM, 32 steps/);
  x.st.edits.set(3, wildPattern()); const p = def.groove.songs.pattern(x.api, 3); assert.equal(p.slot, 3); assert.equal(def.groove.preview.setup(null, p, 2)[0][0], 0xc2);
  const no = bench(def.simulate(), { ask: () => false }); no.st.edits.set(3, wildPattern()); assert.equal(await T.sendChanges(no.api), null); assert.equal(no.st.edits.size, 1);
  assert.deepEqual(es1Sim({ protect: 1 }).handle(M.patterns({ channel: 0 }, new Uint8Array(D.PATTERN * 128)))[0][4], 0x24);
  // its dial and knobs
  const d = D.initPattern(); x.g.setObjectData('pattern', d); let e = null; for (const b of [[0xb0, 99, 5], [0xb0, 98, 0x0a], [0xb0, 6, 33]]) e = T.pattern.receive(u8(b), d, x.g.ctx); assert.equal(e[D.part(1).filter], 33);
  T.pattern.receive(u8([0xc0, 4]), d, x.g.ctx); assert.ok(!x.g.loadedKeys.has('pattern'));
  // the editor plays: the pattern goes there and the one before comes back
  const pv = def.groove.preview, was = Uint8Array.from(unit.state.edit), m = def.groove.patterns.open(x.api, 0, 3); await pv.prepare(x.api, m); assert.notDeepEqual(unit.state.edit, was); await pv.finish(x.api); assert.deepEqual(unit.state.edit, was);
});

test('files: a dump as its items, questions, the complete dump', () => {
  const sim = def.simulate(), all = sim.handle(M.askPatterns({ channel: 0 }))[0], songs = sim.handle(M.askSongs({ channel: 0 }))[0], items = def.libraryItems([all, songs, sim.handle(M.askGlobal({ channel: 0 }))[0]]);
  assert.equal(items.length, 128 + 16 + 1); assert.equal(items[127].label, 'Pattern B64'); assert.equal(items[127].msgs[1][6], 127); assert.equal(items[128].object, 'song');
  for (const it of items) { const o = def.objects.find((y) => y.key === it.object); assert.deepEqual(o.fromSyx(it.msgs), it.data); assert.deepEqual(o.fromSyx([o.toSyx(it.data, ctx)]), it.data); }
  assert.match(def.sendQuestion([all, songs]).text, /all 128 patterns and all 16 songs.*Protect must be Off/); assert.match(def.sendQuestion(items[4].msgs).text, /pattern A05/); assert.equal(def.sendQuestion([M.pattern(ctx, D.initPattern())]), null);
  const pair = def.libraryItems(items[4].msgs); assert.equal(pair.length, 1); assert.equal(pair[0].label, 'Pattern A05');
  for (const s of def.fullDump) assert.ok(def.requests.some((r) => r.label === s.request));
});

test('sounds of other models: levels and pan of a kit; an own pattern whole; a song only for an ES-1', () => {
  const d = wildPattern(), c = JSON.parse(JSON.stringify(T.pattern.toCommon(d))); assert.deepEqual(T.pattern.fromCommon(c, null).data, d);
  delete c.extra; const r = T.pattern.fromCommon(c, D.initPattern()); assert.ok(r.report.approximated.length && r.report.dropped.some((x) => /own samples/.test(x))); assert.equal(r.data.length, D.PATTERN);
  const s = D.songBytes([{ pattern: 9, events: [[1, 0x80, 0]] }], D.initSong()), cs = JSON.parse(JSON.stringify(T.song.toCommon(s))); assert.deepEqual(T.song.fromCommon(cs, null).data, s); assert.ok(T.song.fromCommon(c, null).report.dropped.length);
});

const tone = (n, f, a = 12000) => Int16Array.from({ length: n }, (_, i) => a * Math.sin(i * f) * Math.exp(-i / n * 3));
test('sample blocks: small loss, one block for 32 samples', async () => {
  for (const [n, f, a] of [[3200, 0.05, 20000], [1000, 0.9, 30000], [45, 0.01, 300]]) { const x = tone(n, f, a), b = await K.encode(x); assert.equal(b.length, Math.ceil(n / 32) * 32); const y = K.decode(b, n); let e = 0, s = 1; x.forEach((v, i) => { e += (v - y[i]) ** 2; s += v * v; }); assert.ok(10 * Math.log10(s / (e + 0.001)) > 30, `${n} ${f}: ${10 * Math.log10(s / (e + 0.001))} dB`); }
});

test('a card file: made, filled, changed, its WAV files back byte for byte', async () => {
  const p = { global: D.initGlobal(), patterns: new Uint8Array(D.PATTERN * 128), songs: D.joinSongs(D.upTo(16).map(() => D.initSong())) }; p.patterns.set(wildPattern(), 5 * D.PATTERN);
  const empty = C.newCard(p); assert.equal(empty.length, C.FILE_SIZE); assert.ok(C.isCard(empty)); assert.deepEqual(C.partsOf(empty), p); assert.equal(C.openCard(empty).samples.length, 0); assert.throws(() => C.openCard(new Uint8Array(100)), /not a card file/);
  const mono = { ...await C.sampleFrom([tone(5000, 0.1)]), n: 7, start: 20 }, two = { ...await C.sampleFrom([tone(999, 0.2), tone(999, 0.3)]), n: 7 }, file = C.buildCard(empty, [mono, two]), open = C.openCard(file);
  assert.deepEqual(open.samples.map(C.labelOf), ['07', '07.S']); assert.equal(open.samples[0].start, 20); assert.deepEqual(open.samples[1].data, two.data); assert.deepEqual(C.buildCard(file, open.samples), file); assert.deepEqual(C.partsOf(file), p);
  for (const s of open.samples) { const w = C.wavOfSample(s), own = C.ownSample(w); assert.deepEqual(own.data, s.data); assert.equal(own.start, s.start); w[60] ^= 64; assert.equal(C.ownSample(w), null, 'another sound'); }
  assert.throws(() => C.buildCard(empty, D.upTo(3).map((n) => ({ ...mono, n, frames: 32000 * 40, data: [new Uint8Array(32000 * 40)] }))), /do not fit/);
  const ch = await Pages.toUnit({ rate: 44100, channels: [Float32Array.from(tone(44100, 0.1), (v) => v / 8000), new Float32Array(44100)] }, 'left', () => true); assert.equal(ch.length, 1); assert.ok(Math.abs(ch[0].length - 32000) < 2); assert.ok(Math.max(...ch[0]) <= 32767);
  assert.equal(Pages.freeNumber([{ n: 0 }, { n: 1 }].map((s) => ({ ...s, stereo: false })), false), 2); assert.equal(Pages.freeNumber([], true, 9), 9);
});

test('the pages: Song events and Samples', async () => {
  const x = bench(), root = document.createElement('div'); let v = Pages.eventsPage(root, x.g, def); assert.match(root.textContent, /not read yet/);
  await T.readAll(x.api); x.g.emit('groove-batch', { reload: true }); assert.match(root.textContent, /0 here, 2 in the song/);
  x.g.grooveState.es1Events.step = 1; x.g.emit('groove-batch', { reload: true }); assert.match(root.textContent, /2 here/);
  byText(root, 'button', '＋ Add event').click(); assert.equal(D.eventsOf(def.es1.songAt(x.st, 0)), 3); assert.match(root.textContent, /1 change not sent/); byText(root, 'button', 'Clear song').click(); assert.equal(D.eventsOf(def.es1.songAt(x.st, 0)), 0); v.destroy();
  const r2 = document.createElement('div'); v = Pages.samplesPage(r2, x.g, def); byText(r2, 'button', 'New card file').click(); await settle(); const S = x.g.grooveState.es1Card; assert.ok(C.isCard(S.bytes)); assert.deepEqual(C.partsOf(S.bytes).patterns.slice(0, D.PATTERN), x.st.patterns.get(0));
  S.samples = [{ ...await C.sampleFrom([tone(640, 0.1)]), n: 2 }]; v.destroy(); r2.textContent = ''; v = Pages.samplesPage(r2, x.g, def); assert.match(r2.textContent, /1 samples/); byText(r2, 'button', 'Remove').click(); assert.match(r2.textContent, /No samples/); v.destroy();
});
void answer; void change;
