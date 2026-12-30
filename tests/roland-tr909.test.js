// Roland TR-909 editor against its simulated unit: the transfer of two memory banks, patterns, tracks, sending, the details page,
// the library. Against its own program: roland-tr909-emu.test.js.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, settle, byText } from './helpers/fakedom.js';
const restore = installFakeDom();
after(() => restore());
const M = await import('../js/devices/defs/roland-tr909-memory.js');
const S = await import('../js/devices/defs/roland-tr909-model.js');
const { bench: open, simPort, dumpOver } = await import('./helpers/roland-tr-bench.js');
const def = (await import('../js/devices/defs/roland-tr909.js')).default, T = def._test, { groove } = T;
const hex = (b) => Buffer.from(b).toString('hex'), u8 = (x) => Uint8Array.from(x), { upTo } = M;
const bench = (o) => { const sim = def.simulate(), x = open(def, simPort(sim), o); return { ...x, sim: sim.state, st: M.stateOf(x.g) }; };
const memoryOf = (x) => M.parseMemory(x.sim.image);
const hit = (v, tick, more = {}) => ({ part: S.PART, tick, note: S.NOTES[v], vel: 80, gate: 1, ...more });
const page = (events, more = {}) => ({ ...S.patternModel(M.emptyPattern()), events, ...more });
/** A repeatable random memory, every byte of it (the track ends fit, no edit in progress). */
function noise(seed = 1) {
  let r = seed; const d = u8(upTo(M.SIZE).map(() => (r = (r * 1103515245 + 12345) & 0x7fffffff) >> 16 & 255));
  upTo(2).forEach((k) => { [0xc63, 0xc63, 0xe00, 0xf7f].forEach((e, i) => { d[k * M.BANK + 0xf86 + 16 * i] = e & 255; d[k * M.BANK + 0xf87 + 16 * i] = e >> 8; }); d[k * M.BANK + 0xfef] = 0; });
  return d;
}

test('memory: every byte comes back, blocks and image', () => {
  for (let i = 1; i < 6; i++) {
    const d = noise(i), m = M.parseMemory(d);
    assert.deepEqual(M.buildMemory(m), d);
    assert.deepEqual(m.tracks.map(M.barsOf), [100, 0, 413, 383, 100, 0, 413, 383]); assert.equal(M.usedBars(m, 0), M.BARS);
    assert.deepEqual(M.differences(m, M.parseMemory(M.buildMemory({ ...m, raw: null }))), []);
    // an unchanged page gives the record back, whatever is in it
    m.patterns.forEach((rec, n) => assert.equal(S.patternBytes(S.patternModel(rec), rec).data, rec, `pattern ${n}`));
    m.tracks.forEach((rec, t) => { if (rec.subarray(1).every((b) => (b & 3) < 3)) assert.deepEqual(S.trackBytes(t, S.trackModel(t, rec), rec), rec); });
  }
  const bank = noise().slice(0, M.BANK), msgs = M.dataMessages(bank); assert.equal(msgs.length, 16); assert.ok(msgs.every((x) => x.length === 519)); assert.deepEqual(M.imageOf(msgs), bank);
  const hurt = u8(msgs[3]); hurt[200] ^= 1; assert.equal(M.parseData(hurt), null); assert.equal(M.imageOf([...msgs.slice(0, 3), hurt, ...msgs.slice(4)]), null); assert.equal(M.imageOf(msgs.slice(1)), null);
  const m = M.emptyMemory(); m.tracks[4] = new Uint8Array(501); m.tracks[7] = new Uint8Array(398); assert.throws(() => M.buildMemory(m), /Bank II hold 896 together, and these are 897/);
  // an edit that was going on when the memory was read does not go back
  const busy = noise(); busy[0xfef] = 0x5a; assert.equal(M.buildMemory(M.parseMemory(busy))[0xfef], 0);
});

test('patterns: voices, levels, flams, one hi-hat a step, external instruments', () => {
  const of = (events, base = M.emptyPattern(), more = {}) => S.patternBytes(page(events, more), base), back = (r) => S.patternModel(r.data).events.filter((e) => e.note !== undefined).map((e) => [e.part, e.note, e.vel, e.flam]);
  M.VOICES.forEach(([name, , , , kind], v) => {
    assert.deepEqual(back(of([hit(v, 3)])), [['R', S.NOTES[v], 80, 0]], name);
    assert.deepEqual(back(of([hit(v, 3, { vel: S.STRONG })])), [['R', S.NOTES[v], kind === 'flam' || kind === 'level' ? 127 : 80, 0]], name);
    assert.deepEqual(back(of([hit(v, 3, { flam: 1 })])), [['R', S.NOTES[v], 80, kind === 'flam' ? 1 : 0]], name);
  });
  const all = of(M.VOICES.map((_x, v) => hit(v, 0)).filter((_x, v) => v !== M.OPEN)); assert.equal(all.shared, 0); assert.equal(back(all).length, 10);
  for (const [had, now] of [[M.CLOSED, M.OPEN], [M.OPEN, M.CLOSED]]) {
    const base = of([hit(had, 0)]).data, r = of([hit(had, 0), hit(now, 0)], base); assert.equal(r.shared, 1); assert.deepEqual(M.decodePattern(r.data).steps[0].hits.map((x) => x.v), [now]);
  }
  const ext = of([...upTo(16).map((n) => ({ part: S.EXT, tick: n, note: 36 + n, vel: 64 })), { part: S.EXT, tick: 2, ctl: 'accent', value: 1 }, { part: S.EXT, tick: 0, note: 60, vel: 1 }, { part: S.PART, tick: 0, note: 20, vel: 1 }]);
  assert.equal(ext.foreign, 2); assert.deepEqual(M.decodePattern(ext.data).steps.map((s) => s.ext), upTo(16).map((n) => [n])); assert.deepEqual(M.decodePattern(ext.data).steps.map((s) => s.extAccent), upTo(16).map((n) => n === 2));
  assert.equal(S.patternModel(of([hit(5, 0), { part: 'R', tick: 0, ctl: 'accent', value: 1 }]).data).events.find((e) => e.note).vel, 100);
  // steps behind the last one stay
  const long = of([hit(0, 2), hit(5, 12)]).data, cut = S.patternBytes({ ...S.patternModel(long), length: 8 }, long).data;
  assert.equal(M.decodePattern(cut).last, 8); assert.deepEqual(M.decodePattern(cut).steps[12].hits.map((x) => x.v), [5]); assert.deepEqual(S.patternBytes({ ...S.patternModel(cut), length: 16 }, cut).data, long);
  assert.deepEqual([S.kitOf('R').map.length, S.kitOf('E').map.length], [11, 16]); assert.equal(S.kitOf('R').map[8].label, 'Open Hi-Hat (13 and 14)');
  assert.deepEqual(groove.audition({ key: 'R' }, 36, 99, { channel: 9 }), [[0x99, 36, 99], [0x89, 36, 0]]); assert.deepEqual(groove.audition({ key: 'E' }, 36, 99, { channel: 9 }), []); assert.equal(groove.preview.channel({ key: 'E' }), null);
});

test('read, change, send, read back: only the bank that changes; what changed on the unit stays; Put back', async () => {
  const x = bench(); assert.match(groove.batch.empty(x.api), /STOP\/CONT/); await T.readMemory(x.api);
  assert.deepEqual(x.g.objectData.memory, x.sim.image); assert.equal(x.sim.bank, 0); assert.deepEqual(x.sent.map(hex), ['f304', 'f04151f7', 'f300', 'f04151f7']);
  const before = u8(x.sim.image), p = groove.patterns.open(x.api, 3, 5); p.events.push(hit(0, 3, { vel: 110 }), { part: 'R', tick: 3, ctl: 'accent', value: 1 });
  groove.patterns.keep(x.api, 3, 5, p); assert.equal(p.events.find((e) => e.note).vel, 127);
  const song = groove.songs.open(x.api, 4); song.steps.push({ pattern: 48 + 17, repeats: 5 }); groove.songs.keep(x.api, 4, song);
  assert.deepEqual(T.pending(x.api).map((i) => i.label), ['Pattern II-1:6', 'Track II-1']); assert.equal(groove.songs.slotNote(x.api, 4, song).text, '889 bars free');
  x.sim.image[0x1605] ^= 1; x.sim.image[0x205] ^= 1; const from = x.sent.length; // both banks changed on the panel meanwhile
  assert.deepEqual(await T.sendChanges(x.api), []); assert.match(x.said.at(-1), /the same/); assert.equal(T.pending(x.api).length, 0);
  assert.equal(x.sent.slice(from).filter((m) => M.kindOf(m) === 'wsf').length, 1); assert.equal(x.sent.slice(from).filter((m) => M.kindOf(m) === 'dat').length, 16);
  assert.deepEqual(M.differences(M.parseMemory(before), memoryOf(x)), ['Pattern I-1:1', 'Pattern II-1:6', 'Pattern II-2:1', 'Track II-1']);
  assert.equal(x.sim.image[0x1605], before[0x1605] ^ 1); assert.equal(x.sim.image[0x205], before[0x205] ^ 1); assert.equal(M.barsOf(memoryOf(x).tracks[4]), 7);
  await T.memory.actions[1].run(x.api); assert.equal(x.said.at(-1), 'Put back.'); before[0x1605] ^= 1; before[0x205] ^= 1; assert.deepEqual(M.differences(M.parseMemory(before), memoryOf(x)), []);
  const y = bench({ ask: () => false }); await T.readMemory(y.api); M.keep(y.st, 'patterns', 9, y.st.copy.patterns[0]); const n = y.sent.length; assert.equal(await T.sendChanges(y.api), null); assert.equal(y.sent.length, n);
});

test('a refusal with the notes of a running pattern inside it is a refusal', () => {
  const kind = (...b) => M.kindOf(u8([0xf0, 0x41, ...b, 0xf7]));
  assert.equal(kind(0x70), 'rjc'); assert.equal(kind(0x70, 0x9a, 0x2c, 0x50), 'rjc'); assert.equal(kind(0x70, 0x9a, 0x33, 0x40, 0x9a, 0x2a, 0x40), 'rjc'); assert.equal(kind(0x70, 0x9a, 0x24, 0x40, 0x25, 0x40), 'rjc');
  assert.equal(kind(0x70, 0x2c, 0x50), null); assert.equal(kind(0x53, 0x9a, 0x2c, 0x50), null, 'no other word: nothing is taken for granted'); assert.equal(kind(0x55, 0x9a, 0x2c, 0x50), null);
});

test('any mode works when stopped; running, damaged, lost and bank messages', async () => {
  const x = bench(); x.sim.mode = 'pattern'; await T.readMemory(x.api); M.keep(x.st, 'patterns', 60, x.st.copy.patterns[0]); const before = u8(x.sim.image);
  x.sim.running = true; await assert.rejects(T.sendChanges(x.api), /refused.*STOP\/CONT/); x.sim.running = false; assert.deepEqual(x.sim.image, before); assert.ok(!x.sent.some((m) => M.kindOf(m) === 'wsf'));
  let hurt = 0, lost = 0;
  x.state.tamper = (m) => { if (M.kindOf(m) === 'dat' && (m[4] & 15) === 4 && hurt++ < 2) { const d = u8(m); d[30] ^= 3; return d; } if (M.kindOf(m) === 'dat' && (m[4] & 15) === 9 && !lost++) return null; return m; };
  await T.readMemory(x.api); assert.deepEqual(x.g.objectData.memory, before); assert.ok(hurt > 2 && lost > 1);
  x.state.tamper = (m) => { if (M.kindOf(m) !== 'dat') return m; const d = u8(m); d[30] ^= 3; return d; }; await assert.rejects(T.readMemory(x.api), /did not read whole\. Nothing was changed/);
  x.state.tamper = () => null; await assert.rejects(T.readMemory(x.api), /did not answer\. Stop it \(STOP\/CONT\) and check both MIDI cables\.$/); x.state.tamper = null; await T.readMemory(x.api);
  for (const cut of [(b) => { const d = u8(b); d[99] ^= 1; return d; }, () => null]) {
    const y = bench(); await T.readMemory(y.api); M.keep(y.st, 'patterns', 60, y.st.copy.patterns[0]);
    let once = false; y.state.cable = (b) => { if (M.kindOf(b) !== 'dat' || (b[4] & 15) !== 7 || once) return b; once = true; return cut(b); };
    assert.deepEqual(await T.sendChanges(y.api), []); assert.ok(once); assert.ok(!M.isEmptyPattern(memoryOf(y).patterns[60]));
  }
  // for good: told, and Put back repairs it
  const z = bench(); await T.readMemory(z.api); const was = memoryOf(z); M.keep(z.st, 'patterns', 0, z.st.copy.patterns[1]);
  z.state.cable = (b) => (M.kindOf(b) === 'dat' && (b[4] & 15) === 2 ? null : b); await assert.rejects(T.sendChanges(z.api), /part old, part new/); z.state.cable = null;
  assert.equal(T.pending(z.api).length, 1); await T.memory.actions[1].run(z.api); assert.deepEqual(M.differences(memoryOf(z), was), []);
  // an interface without song select: one bank twice, and nothing is written
  z.state.cable = (b) => (b[0] === 0xf3 ? null : b); const n = z.sent.length; await assert.rejects(T.sendChanges(z.api), /Song Select/); assert.ok(!z.sent.slice(n).some((m) => M.kindOf(m) === 'wsf'));
});

test('tracks: runs, room, chains with shuffle, the patterns of the own bank', async () => {
  const x = bench(); await T.readMemory(x.api);
  const p = groove.songs.pattern(x.api, 2); assert.equal(p.ppq, 48); assert.equal(p.length, 16 * 12 + 8 * 12); assert.deepEqual(groove.songs.pattern(x.api, 3), p); // I-1:3 is chained to I-1:4
  assert.ok(p.events.some((e) => e.note === 38 && e.tick === 12 * 12)); assert.ok(p.events.some((e) => e.tick === 9 * 12 + 3));
  groove.songs.open(x.api, 1); groove.songs.keep(x.api, 1, { steps: [{ pattern: 5, repeats: 896 }] }); assert.match(x.said.at(-1), /last 7 bars are left out/); assert.equal(M.barsOf(M.itemAt(x.st, 'tracks', 1)), 889);
  groove.songs.open(x.api, 5); const own = groove.songs.patternChoices(x.g.ctx); assert.equal(own.length, 48); assert.equal(own[0][0], 48); assert.match(own[0][1], /^II-1:1 16 steps 1\/16, \d+ hits/);
  groove.songs.open(x.api, 0); assert.equal(groove.songs.tempo(x.api), 120);
});

test('the details page', async () => {
  const x = bench(), { detailsPage } = await import('../js/devices/defs/roland-tr909-details.js'); await T.readMemory(x.api);
  const root = document.createElement('div'), view = detailsPage(root, x.g, def); await settle(); byText(root, 'button', 'Patterns').click();
  const find = (tag, re) => root.findAll((e) => e.tagName === tag && re.test(e.title ?? e.getAttribute?.('title') ?? ''))[0], set = (tag, re, v) => { const s = find(tag, re); s.value = String(v); s.dispatchEvent(new Event('change')); };
  set('SELECT', /^The number of steps/, 9); set('SELECT', /^The note value/, 1); set('SELECT', /every second step/, 3); set('SELECT', /two hits of a flam/, 6);
  const d = M.decodePattern(M.itemAt(x.st, 'patterns', 0)); assert.deepEqual([d.last, d.scale, d.shuffle, d.flam, d.chain], [9, 1, 3, 6, false]); assert.deepEqual([...M.itemAt(x.st, 'patterns', 0).slice(80)], [0x18, 0x63]);
  byText(root, 'button', 'Clear').click(); assert.deepEqual(M.itemAt(x.st, 'patterns', 0), M.emptyPattern());
  byText(root, 'button', 'Tracks').click(); set('INPUT', /^The tempo this track keeps/, 135); assert.equal(M.itemAt(x.st, 'tracks', 0)[0], 99); assert.equal(M.barsOf(M.itemAt(x.st, 'tracks', 0)), 7);
  set('INPUT', /^The tempo this track keeps/, 999); assert.equal(M.tempoOfTrack(M.itemAt(x.st, 'tracks', 0)), 290); set('INPUT', /^The tempo this track keeps/, ''); assert.equal(M.itemAt(x.st, 'tracks', 0)[0], 0);
  byText(root, 'button', 'Clear').click(); assert.equal(M.barsOf(M.itemAt(x.st, 'tracks', 0)), 0); assert.deepEqual(T.pending(x.api).map((i) => i.label), ['Pattern I-1:1', 'Track I-1']); view.destroy();
});

test('library: complete dump, one bank, files, questions, translator, registered', async () => {
  const image = def.simulate().state.image, half = (k) => image.slice(k * M.BANK, (k + 1) * M.BANK), blocks = upTo(2).flatMap((k) => M.dataMessages(half(k)));
  assert.deepEqual(def.libraryItems(blocks).map((i) => [i.label, i.object, i.msgs.length]), [['Whole memory', 'memory', 32]]); assert.match(def.libraryItems(blocks)[0].name, /^6 patterns, 13 bars$/);
  assert.deepEqual(def.libraryItems(blocks.slice(0, 16)).map((i) => [i.label, i.object, i.name]), [['Memory bank', 'bank', '5 patterns, 11 bars']]); assert.deepEqual(def.libraryItems(blocks.slice(2)).map((i) => i.object), [null, 'bank']);
  const whole = def.tidySend(blocks), one = def.tidySend(blocks.slice(0, 16));
  assert.deepEqual(whole.map((m) => (m[0] === 0xf3 ? `s${m[1]}` : M.kindOf(m))).filter((k) => !['dat', 'cnt'].includes(k)), ['s0', 'wsf', 'eof', 's4', 'wsf', 'eof', 's0']); assert.deepEqual(def.tidySend(whole).map(hex), whole.map(hex)); assert.deepEqual(one.map(hex), M.sendMessages(half(0)).map(hex));
  assert.deepEqual(def.tidySend(blocks.slice(0, 9)), []); assert.match(def.sendQuestion(whole).text, /both banks/); assert.match(def.sendQuestion(one).text, /bank that is selected/); assert.equal(def.sendQuestion([u8([0x90, 1, 2])]), null);
  assert.equal(def.gapAfter(u8([0xf3, 4])), 400); assert.equal(def.gapAfter(blocks[0]), 0);
  const ctx = { loaded: new Set() }, w = def.awaitOnSend(M.word(M.OP.wsf), ctx); assert.ok(w.ok(M.word(M.OP.rqf))); assert.ok(w.answer(M.word(M.OP.rjc)) && !w.ok(M.word(M.OP.rjc))); assert.equal(def.awaitOnSend(blocks[0], ctx), null);
  assert.equal(def.fullDump.length, 2); def.fullDump.forEach((step, k) => { assert.equal(step.entry, 'Whole memory'); assert.deepEqual(step.bytes().map(hex), [`f30${4 * k}`, 'f04151f7']); const own = blocks.slice(16 * k, 16 * k + 16), eof = M.word(M.OP.eof); assert.ok(step.expect([...own, eof]) && !step.expect(own) && !step.expect([...own.slice(1), eof]) && step.accept(eof)); assert.match(step.refusal(M.word(M.OP.rjc)), /it runs/); });
  const sim = def.simulate(), got = await dumpOver(def, simPort(sim)); assert.deepEqual(got.map((r) => r.count), [16, 16]); assert.deepEqual(def.libraryItems(got.flatMap((r) => r.messages))[0].data, sim.state.image);
  assert.equal(def.describe(blocks[14]), 'TR-909 memory, part 15 of 16'); assert.equal(def.recognise(u8([0xf0, 0x41, 0x52, 2, 0x40, 0xf7])), false); // (a TR-707's)
  for (const [obj, d, msgs] of [[T.memory, image, blocks], [T.bank, half(0), blocks.slice(0, 16)]]) {
    assert.deepEqual(obj.fromSyx(msgs), d); assert.deepEqual(obj.toSyx(d).map(hex), msgs.map(hex)); assert.equal(obj.fromSyx(msgs.slice(1)), null);
    assert.deepEqual(obj.fromCommon(obj.toCommon(d)).data, d); assert.ok(obj.fromCommon({ osc: [] }).report.dropped.length);
  }
  assert.ok(T.bank.fromCommon(T.memory.toCommon(image)).report.dropped.length); assert.deepEqual(T.memory.params.slice(0, 6).map((p) => p.dynamic(image).options[0][1]), ['5 of 48', '7 bars, tempo 120', '4 bars', '--', '--', '885 of 896']);
  // one bank to the other place
  const x = bench(); await T.readMemory(x.api); x.g.setObjectData('bank', half(0)); x.api.key = 'bank'; await T.replaceBank(x.api, 1); assert.match(x.said.at(-1), /the same/); assert.deepEqual(M.parseMemory(x.sim.image).patterns.slice(48), M.parseMemory(image).patterns.slice(0, 48));
  const { DEF_IDS, getDevice } = await import('../js/devices/registry.js'), { deviceFamily } = await import('../js/devices/families.js'); assert.ok(DEF_IDS.includes('roland-tr909')); assert.equal(deviceFamily(getDevice('roland-tr909')), 'drum');
});
