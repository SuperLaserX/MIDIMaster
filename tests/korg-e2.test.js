// Korg electribe 2 and electribe sampler (js/devices/defs/korg-e2*.js): messages, patterns, the groove pages, files, samples.
// tests/korg-e2-emu.test.js runs the same scene on the units' own programs.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, settle, byText } from './helpers/fakedom.js';
const restore = installFakeDom();
after(() => restore());
const { DEFS, bench, scene, wildPattern } = await import('./helpers/korg-e2-bench.js');
const B = await import('../js/devices/defs/korg-e2-data.js'), C = await import('../js/devices/defs/korg-e2-card.js'), Pages = await import('../js/devices/defs/korg-e2-pages.js');
const { readParam, writeParam, paramRange, formatParam } = await import('../js/core/model/memmap.js');
const G = await import('../js/devices/generic/groove/model.js');
const { findStepLanes } = await import('../js/devices/generic/step-lanes.js');
const ctx = { channel: 3 }, u8 = (b) => Uint8Array.from(b), OTHER = { synth: 'sampler', sampler: 'synth' };

for (const which of ['synth', 'sampler']) {
  const def = DEFS[which], D = def.e2.D, T = def._test, { M, id } = D;

  test(`${which}: messages; what never goes out`, () => {
    const d = wildPattern(D), raw = M.pattern(ctx, d); assert.deepEqual([...raw.slice(0, 7)], [0xf0, 0x42, 0x33, 0, 1, id, 0x40]); assert.equal(raw.length, 18733); assert.ok(raw.slice(1, -1).every((v) => v < 128)); assert.deepEqual(D.dump(raw), d);
    const cut = u8([...raw.slice(0, 900), 0xf7]); assert.equal(D.dump(cut), null); assert.equal(def.skipOnSend(cut), 'damaged dump'); assert.equal(def.skipOnSend(raw), null);
    assert.deepEqual([...M.store(ctx, 200, d).slice(6, 9)], [0x4c, 72, 1], 'number, then bank'); assert.deepEqual([...M.select(ctx, 200)], [0xb3, 0, 0, 0xb3, 32, 1, 0xc3, 72]);
    const own = [0xf0, 0x42, 0x33, 0, 1, id], no = [[...own, 0x11, 1, 0, 0xf7], [...own, 0x30, 0xf7], [...own, 0x77, 0xf7], [0xf0, 0x42, 0x30, 0, 1, 0x18, 0x40, 0xf7], [0xf0, 0x42, 0x78, 0x7f, 0x72, 0xf7], [...own, 0x1c, 122, 1, 0xf7], [...own, 0x23, 0xf7], [0xf0, 0x42, 0x30, 0, 1, id ^ 7, 0x10, 0xf7], [...M.set(ctx, 0, 0, 0x18, -1)], [...M.set(ctx, 0x10, 0, 0x0a, 17)], [...M.set(ctx, 0x20, 0, 0x0b, 1)], [...M.set(ctx, 24, 2, 0, 1)], [...M.set(ctx, 0, 1, 0, 1)]];
    for (const b of no) assert.ok(def.skipOnSend(u8(b)), b.map((v) => v.toString(16)).join(' '));
    assert.equal(def.rewriteOnSend(raw, { channel: 9 })[0][2], 0x39); assert.equal(def.rewriteOnSend(raw, ctx), null);
    const who = def.simulate().handle(u8([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]))[0]; assert.ok(def.identity(who)); assert.ok(def.describeIdentity(who)); assert.ok(!DEFS[OTHER[which]].identity(who));
  });

  test(`${which}: every setting of a pattern and the global: read, written, shown`, () => {
    const seen = new Uint8Array(B.PATTERN), groups = new Set(T.pattern.layout.map((l) => l.group));
    for (const p of D.PATTERN_PARAMS) {
      const { min, max } = paramRange(p), zero = B.initPattern();
      for (const v of p.options ? [p.options[0], p.options[p.options.length >> 1], p.options.at(-1)].map((o) => o[0]) : [min, max, (min + max) >> 1]) {
        if (/^mo\d+(part|dest)$/.test(p.key) && v) continue; const d = Uint8Array.from(zero); d[0x100] = 1; writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); const t = formatParam({ ...p, ...(p.dynamic?.(d) ?? {}) }, v); assert.ok(t !== undefined && !/undefined|NaN/.test(String(t)), `${p.key} ${v}: ${t}`);
      }
      for (let i = 0; i < (p.size ?? 1); i++) seen[p.offset + i] = 1; assert.ok(groups.has(p.group), p.group);
    }
    assert.ok(seen.subarray(0x100, 0x730).every((b) => b), 'every byte of the motion sequences');
    for (const p of D.GLOBAL_PARAMS) for (const v of p.options ? p.options.map((o) => o[0]) : [p.min, p.max]) { const d = D.initGlobal(); writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key); }
    for (const group of ['Steps Part 1', 'Steps Part 16 (33-64)', 'Motion 1', 'Motion 24 (33-64)']) { const f = findStepLanes(T.pattern.params.filter((p) => p.group === group), group, true); assert.equal(f?.length, 32, group); }
    const d = B.initPattern(), at = D.PATTERN_PARAMS.find((p) => p.key === 'mo0part'); writeParam(d, at, B.MFX_SLOT); assert.equal(D.motionName(d, 0), 'MFX X'); writeParam(d, at, 4); assert.equal(D.motionName(d, 0), 'Part 4 Cutoff'); writeParam(d, at, 0); assert.equal(D.motionName(d, 0), 'Free');
  });

  test(`${which}: patterns on the groove pages keep every byte; edits change only theirs`, () => {
    for (const bars of [1, 2, 3, 4]) for (const _k of [1, 2, 3]) { const d = wildPattern(D, bars), m = D.toModel(d), r = D.fromModel(m, d); assert.deepEqual(r.data, d); assert.equal(r.other + r.more, 0); for (const p of m.parts) { const keys = new Set(D.controls(m, p).map((c) => c.key)); assert.ok(m.events.filter((e) => e.ctl && e.part === p.key).every((e) => keys.has(e.ctl)), p.key); } }
    const d = B.initPattern(), m = D.toModel(d); const n = (part, step, note, gate, vel = 90) => m.events.push({ part, tick: step * B.TICKS, note, vel, gate }); n('p0', 0, 60, 48); n('p2', 4, 64, 3.5 * B.TICKS); n('p2', 4, 67, 100); n('p2', 8, 64, B.TICKS); for (const k of [1, 2, 3, 4, 5]) n('p3', 0, 40 + k, 20); n('D', 0, 36, 1);
    const r = D.fromModel({ ...m, tempo: 100.5, length: 32 * B.TICKS }, d), row = (p, s) => [...r.data.slice(B.stepAt(p, s), B.stepAt(p, s) + 8)]; assert.equal(r.more, 1); assert.equal(r.other, 1); assert.equal(B.tempoOf(r.data), 100.5); assert.equal(B.bars(r.data), 2);
    assert.deepEqual([row(0, 0), row(2, 4), row(2, 5), row(2, 7), row(2, 8), row(3, 0)], [[1, 48, 90, 1, 61, 0, 0, 0], [1, 127, 90, 1, 65, 68, 0, 0], [1, 127, 90, 0, 65, 68, 0, 0], [1, 48, 90, 0, 65, 68, 0, 0], [1, 96, 90, 1, 65, 0, 0, 0], [1, 20, 90, 1, 42, 43, 44, 45]]);
    const back = G.smfToPattern(G.patternToSmf(D.toModel(r.data), {}).bytes, D.toModel(B.initPattern()), { limits: { length: 32 * B.TICKS, ...def.groove.patterns.limits } }); const again = D.fromModel(back.pattern, B.initPattern()); assert.deepEqual([...again.data.slice(B.stepAt(2, 4), B.stepAt(2, 9))], [...r.data.slice(B.stepAt(2, 4), B.stepAt(2, 9))]);
  });

  test(`${which}: read, edit, store, select: on the simulated unit`, () => scene(bench(def)));

  test(`${which}: the pattern being edited on the groove page: a value alone, a step with the whole pattern`, async () => {
    const x = bench(def), first = x.g.unit.state.edit; first[0x102] = 3; first[0x11a] = 5; first.fill(50, 0x1b0, 0x1c0); // sequence 3: the unit takes its values alone
    x.g.setObjectData('pattern', await T.pattern.fetch(x.api)); const m = def.groove.patterns.open(x.api, 'E', 0), n = x.sent.length, unit = x.g.unit.state;
    const e = m.events.find((y) => y.ctl === 'm2'); def.groove.patterns.keep(x.api, 'E', 0, { ...m, tempo: 99, events: m.events.map((y) => (y === e ? { ...y, value: 9 } : y)) }); await settle(); assert.deepEqual(x.sent.slice(n).map((b) => [b[6], b.length]), [[0x41, 15], [0x41, 15]]); assert.equal(B.tempoOf(unit.edit), 99); assert.equal(unit.edit[0x1b0], 10);
    const p = def.groove.patterns.open(x.api, 'E', 0); p.events.push({ part: 'p5', tick: 0, note: 50, vel: 90, gate: 48 }); def.groove.patterns.keep(x.api, 'E', 0, p); await settle(); assert.equal(x.sent.at(-1)[6], 0x40); assert.deepEqual(unit.edit, x.g.objectData.pattern); assert.ok(B.plays(unit.edit, 5, 0));
    const no = bench(def, def.simulate(), { ask: () => false }); no.st.edits.set(3, wildPattern(D)); assert.equal(await T.sendChanges(no.api), null); assert.equal(no.st.edits.size, 1); assert.equal(no.sent.length, 0);
    const pv = def.groove.preview, was = u8(unit.edit); await pv.prepare(x.api, D.toModel(wildPattern(D))); assert.notDeepEqual(unit.edit, was); await pv.finish(x.api); assert.deepEqual(unit.edit, was);
    pv.setup(null, { dests: [{ part: 3, key: 'pan' }, { part: 17, key: 'mfxx' }] }); assert.deepEqual(pv.knob(null, 'm0', 64), [u8([0xb2, 10, 64])]); assert.deepEqual(pv.knob(null, 'm1', 64), []);
    const heard = T.pattern.receive(u8([0xb4, 74, 12]), was, x.g.ctx); assert.equal(D.valueAt(heard, 4, 'cutoff'), 12); assert.equal(T.pattern.receive(u8([0xb4, 106, 12]), was, x.g.ctx), null);
  });

  test(`${which}: a unit that does not give its old pattern: asked before the store`, async () => {
    const unit = def.simulate(), mute = { state: unit.state, handle: (b) => (b[6] === 0x1c ? [] : unit.handle(b)) };
    for (const yes of [true, false]) { const x = bench(def, mute, { ask: () => yes }); assert.equal(await def.beforeWrite(x.api, [M.store({}, 3, wildPattern(D))]), yes); assert.match(x.asked[0][0], /without a copy/); }
    const x = bench(def); assert.equal(await def.beforeWrite(x.api, [M.pattern({}, wildPattern(D))]), true); assert.equal(x.sent.length, 0);
    await def.beforeWrite(x.api, [M.store({}, 0, wildPattern(D))]); assert.equal(x.kept.length, 1); await def.beforeWrite(x.api, [M.store({}, 0, wildPattern(D))]); assert.equal(x.kept.length, 1, 'once'); assert.equal(B.nameOf(D.dump(x.kept[0].bytes)), 'Demo 1');
    assert.equal(await def.beforeWrite(x.api, B.upTo(40).map((i) => M.store({}, i, wildPattern(D))), { dumpAsked: true }), true); assert.equal(x.kept.length, 1);
  });

  test(`${which}: files: a dump as its items, questions, pattern files`, () => {
    const sim = def.simulate(), c = { channel: 0 }, msgs = [sim.handle(M.askStored(c, 1))[0], sim.handle(M.askGlobal(c))[0], sim.handle(M.askPattern(c))[0]], items = def.libraryItems(msgs);
    assert.deepEqual(items.map((i) => i.label), ['Pattern 002', 'Global settings', 'Pattern']); for (const it of items) { const o = def.objects.find((y) => y.key === it.object); assert.deepEqual(o.fromSyx(it.msgs), it.data); assert.deepEqual(o.fromSyx([o.toSyx(it.data, ctx)].flat()), it.data); }
    assert.match(def.sendQuestion(msgs).text, /pattern 002 and the global settings/); assert.equal(def.sendQuestion([msgs[2]]), null); assert.ok(def.sendQuestion(B.upTo(40).map((i) => M.store(c, i, wildPattern(D)))).dumpFirst);
    for (const s of def.fullDump) assert.ok(def.requests.some((r) => r.label === s.request), s.request); assert.equal(def.fullDump.length, 251);
    const one = wildPattern(D), all = B.upTo(250).map((i) => (i % 50 ? B.initPattern() : wildPattern(D))), f1 = D.file.buildOne(one), fa = D.file.buildAll(all, D.initGlobal()); assert.equal(fa.length, 4161792); assert.equal(f1.length, 0x4100);
    assert.deepEqual(D.file.open(fa).patterns, all); assert.deepEqual(D.file.open(f1).patterns, [one]); assert.equal(DEFS[OTHER[which]].e2.D.file.open(fa), null); assert.equal(def.readFile('x', f1.slice(0, 900)), null); assert.equal(def.readFile('x', fa)[249].label, 'Pattern 250'); assert.deepEqual(D.dump(def.readFile('x', f1)[0].msgs[0]), one);
    assert.match(def.describe(M.set(c, 0x12, 0, 0x0b, 5)), /part 3 Cutoff: 5/); assert.match(def.describe(M.set(c, 0x12, 0, 0x14, -5)), /Pan: -5/); assert.match(def.describe(M.askStored(c, 249)), /250/);
  });

  test(`${which}: sounds of other models: an own pattern whole; of the ${OTHER[which]} all but the oscillators`, () => {
    const o = DEFS[OTHER[which]], d = wildPattern(D), c = JSON.parse(JSON.stringify(T.pattern.toCommon(d))); assert.deepEqual(T.pattern.fromCommon(c, null).data, d);
    const theirs = wildPattern(o.e2.D, 2); B.put16(theirs, B.partAt(4) + 8, o.e2.D.S ? 11 : 345); const r = T.pattern.fromCommon(JSON.parse(JSON.stringify(o._test.pattern.toCommon(theirs))), B.initPattern()), mask = (x) => { x = u8(x); for (const n of B.upTo(16)) for (const k of [8, 9, 11]) x[B.partAt(n) + k] = 0; return x; };
    assert.deepEqual(mask(r.data), mask(D.taken(theirs))); assert.equal(D.oscText(B.u16(r.data, B.partAt(4) + 8)), o.e2.D.oscText(B.u16(theirs, B.partAt(4) + 8)), 'an oscillator that both have'); assert.ok(r.report.dropped.length);
    const kit = T.pattern.fromCommon({ kind: 'rhythm', notes: [{ note: 38, name: 'Snare', level: 0.5, pan: -1 }, { note: 99, name: 'x', level: 1 }] }, null); assert.equal(D.valueAt(kit.data, 1, 'level'), 64); assert.equal(D.valueAt(kit.data, 1, 'pan'), -63); assert.equal(D.valueAt(kit.data, 0, 'level'), 127);
  });

  test(`${which}: the page Pattern files`, async () => {
    const x = bench(def), root = document.createElement('div'), all = B.upTo(250).map((i) => B.setName(B.initPattern(), `File ${i}`));
    x.g.grooveState = { e2File: { name: 'A.e2allpat', patterns: all, global: D.initGlobal(), to: 0 } }; const v = Pages.filesPage(root, x.g, def); assert.ok(!/undefined|NaN/.test(root.textContent)); assert.match(root.textContent, /File 249/);
    root.findAll((e) => e.tagName === 'BUTTON' && e.textContent === 'Take')[0].click(); assert.equal(x.st.edits.size, 1); assert.match(T.pending(x.api)[0].label, /001/); byText(root, 'button', 'Take global settings').click(); assert.deepEqual(x.g.objectData.global, D.initGlobal()); v.destroy();
  });
}

const tone = (n, f, a = 12000) => Int16Array.from({ length: n }, (_, i) => a * Math.sin(i * f) * Math.exp(-i / n * 3));
test('sampler: a card file: filled, changed, its WAV files back byte for byte', async () => {
  const one = C.change(C.sampleFrom([tone(5000, 0.1)], 44100, { name: 'Kick with a long name', n: 18 }), { start: 20, end: 4000, loop: 100, tune: -7, loud: true, category: 2 }), two = C.sampleFrom([tone(999, 0.2), tone(999, 0.3)], 22050, { name: 'Pair', n: 998 }), three = C.sampleFrom([tone(77, 0.2)], 48000, { name: 'Loop', n: 500, loop: { start: 7, end: 70 } });
  assert.deepEqual(C.read(one), { name: 'Kick with a long', category: 2, stereo: false, frames: 5000, rate: 44100, start: 20, end: 4000, loop: 100, tune: -7, loud: true, slices: 0 }); assert.equal(C.read(three).loop, 7); assert.equal(C.read(three).end, 70); assert.equal(C.read(two).loop, null);
  const file = C.buildCard([two, one, three]), open = C.openCard(file); assert.deepEqual(open.samples.map(C.labelOf), ['019', '501', '999']); assert.deepEqual(open.bad, []); assert.deepEqual(C.buildCard(open.samples), file, 'opened and saved: the same');
  for (const s of open.samples) { const own = C.ownSample(C.wavOfSample(s)); assert.deepEqual(own.wav, s.wav); assert.equal(own.n, s.n); }
  assert.deepEqual(C.soundOf(open.samples[2]), [tone(999, 0.2), tone(999, 0.3)]);
  assert.deepEqual(C.sampleFrom(C.soundOf(open.samples[0]), 44100, { old: open.samples[0] }).wav, open.samples[0].wav, 'the same sound again: nothing changes'); assert.equal(C.read(C.sampleFrom([tone(500, 0.3)], 32000, { old: open.samples[0], n: 18 })).name, 'Kick with a long');
  const moved = C.wavOfSample({ ...open.samples[0], n: 600 }); assert.equal(C.ownSample(moved).n, 600);
  assert.throws(() => C.openCard(new Uint8Array(9000)), /not a sample file/); const hurt = u8(file); hurt[0x1000] = 0; assert.deepEqual(C.openCard(hurt).bad, ['019']); assert.throws(() => C.buildCard(B.upTo(3).map((n) => ({ n: 500 + n, wav: Object.assign(new Uint8Array(0x900000), {}) }))));
  const u = await Pages.toUnit({ rate: 44100, channels: [Float32Array.from(tone(4410, 0.1), (v) => v / 32768), new Float32Array(4410)] }, 'left', () => true); assert.deepEqual(u.channels, [tone(4410, 0.1)], '16-bit values stay');
  const high = await Pages.toUnit({ rate: 96000, channels: [new Float32Array(960).fill(0.1)], loop: { start: 96, end: 959 } }, 'stereo', () => true); assert.equal(high.rate, 48000); assert.ok(Math.abs(high.channels[0].length - 480) < 3); assert.equal(high.loop.start, 48);
  assert.equal(Pages.freeNumber([{ n: 500 }, { n: 501 }]), 502); assert.equal(Pages.freeNumber([], 18), 18); assert.equal(Pages.freeNumber([{ n: 998 }], 998), 18);
});

test('sampler: the page Samples', async () => {
  const def = DEFS.sampler, D = def.e2.D, x = bench(def), root = document.createElement('div'); x.g.grooveState = { e2Card: { samples: [C.sampleFrom([tone(640, 0.1)], 44100, { name: 'Snare', n: 502 })], name: 'e2sSample.all', changed: false } };
  const v = Pages.samplesPage(root, x.g, def); assert.match(root.textContent, /1 samples/); assert.ok(!/undefined|NaN/.test(root.textContent)); assert.equal(D.oscText(502), '503 Snare'); assert.match(String(D.PATTERN_PARAMS.find((p) => p.key === 'p0osc').dynamic().options[502][1]), /503 Snare/);
  byText(root, 'button', 'Remove').click(); assert.ok(!/1 samples/.test(root.textContent)); assert.match(root.textContent, /not saved/); v.destroy(); D.names.list = null;
});
