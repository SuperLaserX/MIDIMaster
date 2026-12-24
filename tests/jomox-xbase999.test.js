// JoMoX XBase 999 and XBase 888 editors (js/devices/defs/jomox-xbase999*.js): the parameters, the copy of their memory, the
// demo unit, sending changes a bank at a time, storing kits, the groove page, the library and the translator. The checks
// against the units' own OS: jomox-xbase999-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def999 from '../js/devices/defs/jomox-xbase999.js';
import def888 from '../js/devices/defs/jomox-xbase888.js';
import xbase09 from '../js/devices/defs/jomox-xbase09.js';
import * as M from '../js/devices/defs/jomox-xbase999-memory.js';
import * as G from '../js/devices/defs/jomox-xbase999-groove.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';

const u8 = (x) => Uint8Array.from(x), eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), ...(m ? [m] : []));
const same = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;
const { L, H, REC, S, P, DRUMS } = M;

/** g and api with the demo unit behind them. */
function device(def, { confirm = (title) => title !== 'Check it?' } = {}) {
  const sim = def.simulate(), sent = [], live = [], said = [], asked = [], subs = new Set(), state = { tamper: null };
  const give = (list) => list.forEach((m) => queueMicrotask(() => [...subs].forEach((cb) => cb(state.tamper ? state.tamper(m) : m))));
  const g = { objectData: {}, loadedKeys: new Set(), ctx: { channel: 0 }, setObjectData(k, d) { this.objectData[k] = u8(d); this.loadedKeys.add(k); }, emit() {}, setBusy() {} };
  g.ctx.loaded = g.loadedKeys;
  g.client = { send: async (b) => { sent.push(b); give(sim.handle(b)); } };
  g.transport = { sim, on: (_e, cb) => { subs.add(cb); return () => subs.delete(cb); } };
  const api = { g, get data() { return g.objectData.memory; }, ctx: g.ctx, send: (m) => { live.push(...m); m.forEach((x) => sim.handle(x)); }, confirm: async (...a) => { asked.push(a); return confirm(a[0]); }, toast: (t) => said.push(t), refresh() {} };
  return { sim, g, api, sent, live, said, asked, state, st: M.stateOf(g), dumps: () => sent.filter((b) => b.length > 100) };
}

for (const [unit, def, product] of [[999, def999, 0x59], [888, def888, 0x38]]) {
  const T = def._test, N = `XBase ${unit}`, obj = (key) => def.objects.find((o) => o.key === key);

  test(`${N}: every parameter reads back what is written and touches no other`, () => {
    for (const key of ['kit', 'pattern', 'mix', 'global']) {
      const o = obj(key), ps = o.params; assert.equal(new Set(ps.map((p) => p.key)).size, ps.length);
      assert.deepEqual([...new Set(o.layout.map((x) => x.group))].sort(), [...new Set(ps.map((p) => p.group))].sort());
      for (const p of ps.filter((q) => !q.readOnly && (key !== 'pattern' || !/\D([2-9]|1[0-5])$/.test(q.key)))) {
        const d = o.init(), before = ps.map((q) => readParam(d, q)), r = { ...paramRange(p, d), ...p.dynamic?.(d) };
        for (const v of p.options ? p.options.map(([x]) => x) : [r.min, r.max]) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); }
        const shares = (q) => q.offset % REC === H(0x12) && p.offset % REC === H(0x12) && key === 'pattern'; // Midi Track 3's note and the HiHat's Source
        ps.forEach((q, i) => { if (q !== p && !shares(q)) assert.equal(readParam(d, q), before[i], `${p.key} changed ${q.key}`); });
      }
    }
  });

  test(`${N}: every byte of a kit and of a step has a setting, but for those the unit does not use`, () => {
    const covered = (o) => { const seen = new Set(); for (const fill of [0, 0xff]) { const was = o.init().fill(fill); for (const p of o.params) { const r = { ...paramRange(p, was), ...p.dynamic?.(was) }; for (const v of p.options ? p.options.map(([y]) => y) : [r.min, r.max]) { const x = u8(was); writeParam(x, p, v); x.forEach((b, i) => { if (b !== was[i]) seen.add(i); }); } } } return seen; };
    const kit = covered(obj('kit')), names = new Set(Array.from({ length: 8 }, (_, i) => 2 * 0x2b + i));
    const unusedKit = [...Array(REC).keys()].filter((i) => !kit.has(i) && !names.has(i)).map((i) => `${(i >> 1).toString(16)}${i & 1 ? 'H' : 'L'}`);
    const notes = ['bH', 'fH', '15L', '16H', '19L', '1aH', '1dL', '1eH', '21L', '22H', '2fL', '2fH', '30L', '30H'];
    eq(unusedKit, unit === 999 ? notes : ['9H', 'bH', 'fH', '15L', '16H', '19L', '1aH', '1dL', '1eH', '21L', '22H', '26H', '29L', '29H', '2aL', '2aH', '2fL', '2fH', '30L', '30H']);
    const step = covered(obj('pattern')), free = new Set([...Array(M.PATTERN).keys()].filter((i) => !step.has(i)).map((i) => i % REC));
    // edit marks (2C, 2F) belong to the panel; the words 25, 26 and 2A hold the pattern's own settings in the first steps
    for (const i of free) assert.ok([H(0x0f), L(0x15), L(0x19), L(0x1d), L(0x21), H(0x1a), H(0x1e), H(0x22), L(0x25), H(0x25), H(0x26), L(0x2a), H(0x2a), L(0x29), H(0x29), L(0x2c), H(0x2c), L(0x2f), H(0x2f), H(0x2b), H(0x2d), H(0x2e), H(0x30)].includes(i), `byte ${(i >> 1).toString(16)}${i & 1 ? 'H' : 'L'} of a step has no setting`);
  });

  test(`${N}: notes on the grid`, () => {
    const was = M.initPattern(unit), p = G.patternModel(was), e = (part, tick, note, vel = 64, gate = 12) => ({ part, tick, note, vel, gate });
    p.length = 24 * 12; p.events = [e('D', 0, 36, 127), e('D', 13, 42), e('D', 12, 42), e('D', 24, 99), e('T1', 0, 60, 127), e('T1', 12, 20), e('T2', 13 * 12, 60), e('D', 13 * 12, 53, 100)];
    const r = G.patternBytes(p, was);
    assert.deepEqual([r.moved, r.dropped, r.foreign, r.second], [1, 1, 2, 1]);
    assert.ok(M.isAlt(r.d)); assert.equal(M.lastOf(r.d), 12);
    assert.ok(M.isOn(r.d, 'hits', 0, 0, 0) && M.isOn(r.d, 'accents', 0, 0, 0) && M.isOn(r.d, 'hits', 0, 1, DRUMS.indexOf('ch')) && M.isOn(r.d, 'hits', 1, 1, DRUMS.indexOf('ride')) && M.isOn(r.d, 'accents', 1, 1, DRUMS.indexOf('ride')));
    assert.equal(r.d[H(S.notes[0])], 0x80 | 0x40 | 24);
    // the page's own pattern changes nothing, in any scale and part
    for (let i = 0; i < 24; i++) {
      const d = M.initPattern(unit); d[P.scale] = i & 3; d[P.last] = 1 + (i * 7) % 16; d[P.flags] = [0, 0x40, 1][i % 3]; if (i & 4) d[P.tracks[1]] |= 0x80;
      for (let k = 0; k < M.lastOf(d); k++) { for (const part of [0, 1]) for (let n = 0; n < 10; n++) if (((k + 3) * (n + 2) + i + part) % 5 === 0) { M.setOn(d, 'hits', part, k, n, true); if ((k + n) & 1) M.setOn(d, 'accents', part, k, n, true); } if (k % 3) for (const w of S.notes) d[k * REC + H(w)] = 0x80 | (k * 5 + w) & 63; }
      const back = G.patternBytes(G.patternModel(d), d); assert.ok(same(back.d, d), `pattern ${i}`); assert.deepEqual([back.moved, back.dropped, back.foreign, back.second], [0, 0, 0, 0]);
    }
    const grown = G.patternBytes({ ...G.patternModel(was), length: 20 * 12 }, was).d; assert.equal(M.lastOf(grown), 10); assert.ok(M.isAlt(grown));
    for (const [ticks] of G.lengthsOf(G.patternModel(was))) assert.equal(G.patternModel(G.patternBytes({ ...G.patternModel(was), length: ticks }, was).d).length, ticks);
  });

  test(`${N}: changes go into a fresh read of their banks, and only those are sent`, async () => {
    const x = device(def), { groove } = T;
    await T.readAll(x.api); assert.equal(x.g.objectData.memory.length, M.MEMORY); assert.ok(x.st.banks.every(Boolean));
    const p = groove.patterns.open(x.api, 0, 0); p.events = p.events.filter((e) => e.note !== 36); groove.patterns.keep(x.api, 0, 0, p);
    const q = groove.patterns.open(x.api, 2, 5); q.events.push({ part: 'D', tick: 0, note: 49, vel: 64, gate: 6 }); groove.patterns.keep(x.api, 2, 5, q);
    assert.deepEqual(T.pending(x.api).map((i) => i.label), ['Pattern 001', 'Pattern 038']);
    assert.match(obj('pattern').slots.names(2, x.g.ctx)[5], /not sent/); x.sent.length = 0;
    // something changed on the unit meanwhile stays
    x.sim.state.banks[0][M.AREAS.kits.at(40)] = 200; x.sim.state.banks[0][M.SETTINGS + H(2)] = 11; x.sim.state.banks[2][M.AREAS.patterns.at(3)] = 77;
    assert.deepEqual(await T.sendChanges(x.api), []); assert.equal(x.dumps().length, 2); assert.equal(x.dumps()[0].length, 130950 - 0);
    assert.deepEqual(x.asked.map((a) => a[0]), [`Send to the ${N}`, 'Now the way back: bank 1', 'Check it?', 'Now the way back: bank 3', 'Check it?']); assert.match(x.asked[1][1], /BloadRDY/);
    const [a, , c] = x.sim.state.banks; assert.equal(a[M.AREAS.kits.at(40)], 200); assert.equal(a[M.SETTINGS + H(2)], 11); assert.equal(c[M.AREAS.patterns.at(3)], 77);
    assert.ok(!M.isOn(M.partFrom(a, 'patterns', 0), 'hits', 0, 0, 0)); assert.ok(M.isOn(M.partFrom(c, 'patterns', 37), 'hits', 0, 0, DRUMS.indexOf('crash')));
    assert.equal(T.pending(x.api).length, 0); await T.readBank(x.api, 0); assert.equal(T.pending(x.api).length, 0);
  });

  test(`${N}: nothing is sent when a read fails or the way back is refused; a bad check keeps the changes`, async () => {
    const pat = M.initPattern(unit); M.setOn(pat, 'hits', 0, 3, 1, true);
    const a = device(def, { confirm: (t) => !/way back/.test(t) }); obj('pattern').slots.store(1, 2, a.g.ctx, pat);
    assert.equal(await T.sendChanges(a.api), null); assert.equal(a.dumps().length, 0); assert.equal(T.pending(a.api).length, 1);
    a.state.tamper = (m) => u8([...m.slice(0, 900), 0xf7]); await assert.rejects(T.sendChanges(a.api), /incomplete/); assert.equal(a.dumps().length, 0);
    const b = device(def, { confirm: () => true }); obj('pattern').slots.store(1, 2, b.g.ctx, pat); b.sim.state.ready = false; // BloadRDY was not entered
    assert.match((await T.sendChanges(b.api))[0], /Pattern 019/); assert.equal(T.pending(b.api).length, 1);
    // the wrong bank: the unit goes on sending bank 1
    const c = device(def, { confirm: () => false }); await T.readBank(c.api, 0); const h = c.sim.handle.bind(c.sim); c.sim.handle = (m) => { const r = h(m); c.sim.state.pattern = 0; return r; };
    await assert.rejects(T.readBank(c.api, 2), /not read/); assert.equal(c.st.banks[2], null);
  });

  test(`${N}: the kit page live: chosen on the unit, controllers out and in, stored at once`, async () => {
    const x = device(def), kit = obj('kit'), d = await kit.slots.fetch(x.api, 0, 1);
    assert.deepEqual(x.live.map((m) => [...m]), [[0xb0, 32, 0], [0xc0, 1]]); assert.equal(M.nameOf(d), 'Short'); assert.equal(x.sim.state.kit, 1);
    const tune = kit.params.find((p) => p.key === 'kick.tune'); writeParam(d, tune, 201); assert.deepEqual([...tune.send(201, x.g.ctx, d)], [0xb0, 100, 100]); assert.equal(formatParam(tune, 201, d), '100.5');
    assert.equal(kit.receive([0xb0, 100, 100], d, x.g.ctx), null, 'the half step stays'); assert.equal(kit.receive([0xb0, 100, 5], d, x.g.ctx)[tune.offset], 10); assert.equal(kit.receive([0xb1, 100, 5], d, x.g.ctx), null); assert.equal(kit.receive([0xb0, 7, 1], d, x.g.ctx), null);
    for (const p of kit.params) { const m = p.send(readParam(d, p), x.g.ctx, d); if (m) { assert.ok(m.every((b) => b >= 0) && m[2] < 128, p.key); assert.equal(kit.receive(m, d, x.g.ctx), null, p.key); } else assert.match(p.help, /no controller/); }
    x.live.length = 0; M.setName(d, 'Mine'); x.api.send(kit.slots.store(1, 2, x.g.ctx, d)); assert.deepEqual([...x.live.at(-1)], [0xb0, 62, 64]);
    const at = M.partFrom(x.sim.state.banks[0], 'kits', 130); assert.equal(at[0], 200); assert.notEqual(M.nameOf(at), 'Mine');
    assert.deepEqual(T.pending(x.api).map((i) => i.label), ['Kit 130']); await T.sendChanges(x.api); eq(M.partFrom(x.sim.state.banks[0], 'kits', 130), d);
    assert.deepEqual(def.groove.transport.start(x.g.ctx).map((m) => [...m]), [[0xb0, 32, 8], [0xc0, 0], [0xfa]]);
  });

  test(`${N}: pans${unit === 999 ? ' and mutes' : ''}`, () => {
    const x = device(def), mix = obj('mix'), d = mix.init(), pan = mix.params[7]; assert.equal(d.length, unit === 999 ? 17 : 8);
    assert.deepEqual([64, 0, 127].map((v) => formatParam(pan, v, d)), ['c', '< 64', '> 63']); assert.deepEqual([...pan.send(3, x.g.ctx)], [0xb0, 40, 3]);
    d[7] = 3; if (unit === 999) d[8] = d[16] = 1;
    x.api.send(mix.sendAll.build(d, x.g.ctx)); eq(x.sim.state.mix, d); eq(x.sim.state.edit, M.partFrom(x.sim.state.banks[0], 'kits', 0), 'the kit is left alone');
    let seen = mix.init(); for (const m of mix.sendAll.build(d, x.g.ctx)) seen = mix.receive(m, seen, x.g.ctx) ?? seen; eq(seen, d);
  });

  test(`${N}: a kit goes into all steps of a pattern`, async () => {
    const x = device(def), kit = M.initKit(unit).map((_, i) => i + 1), was = obj('pattern').init(), api = { ...x.api, data: was };
    await T.kitIntoSteps(api); assert.match(x.said[0], /Read a kit/);
    x.g.setObjectData('kit', kit); await T.kitIntoSteps(api); const d = x.g.objectData.pattern;
    for (const p of T.X.SOUNDS.filter((q) => q.part !== 'lfo' && q.group !== 'Filter wiring')) for (const k of [0, 15]) if (p.key === 'hihat.source') assert.equal(d[k * REC + p.at] & 0x18, kit[p.at] & 0x18); else assert.equal(d[k * REC + p.at], kit[p.at], p.key);
    for (const at of [P.last, P.flags, P.scale, ...P.tracks, ...[9, 11, 22].map(H), L(S.hits[0])]) assert.equal(d[at], was[at]);
  });

  test(`${N}: the whole memory, put back, files, the monitor and the library`, async () => {
    const x = device(def), mem = obj('memory'), first = x.sim.state.banks.map((b) => u8(b));
    await mem.fetch(x.api); const all = u8(x.g.objectData.memory), files = mem.toSyx(all); assert.equal(files.length, 4); files.forEach((m, n) => { assert.ok(M.isDump(m, product)); assert.equal(M.bankIn(m), n); assert.ok(def.recognise(m)); });
    assert.ok(same(mem.fromSyx(files), all)); assert.equal(mem.fromSyx([[0xf0, 1, 0xf7]]), null);
    const other = M.initMemory(unit); x.g.setObjectData('memory', other); x.sent.length = 0; await T.replaceAll(x.api); assert.equal(x.dumps().length, 2, 'banks 3 and 4 were empty already');
    assert.equal(M.nameOf(M.partFrom(x.sim.state.banks[0], 'kits', 0)), 'Init'); await T.putBack(x.api); x.sim.state.banks.forEach((b, n) => assert.ok(same(b, first[n]), `bank ${n + 1}`));
    const raw = files[0]; assert.match(def.describe(raw), /Bank 1: 3 patterns, 256 kits/); assert.match(def.describe(raw.slice(0, 99)), /incomplete/); assert.match(def.describe(M.request(product)), /request/); assert.equal(def.describe([0xf0, 0x31, 0x41, 0x11, 0, 0xf7]), null);
    const items = def.libraryItems(files); assert.equal(items.filter((i) => i.object === 'kit').length, 4); assert.equal(items.filter((i) => i.object === 'pattern').length, 4); assert.equal(items.filter((i) => i.object === 'memory').length, 1); assert.equal(def.libraryItems([raw]).filter((i) => i.object === 'memory').length, 0);
    assert.deepEqual(def.rewriteOnSend(files[2], { channel: 1 }).slice(0, 2), [[0xb1, 32, 8], [0xc1, 32]]); assert.equal(def.rewriteOnSend([0xf0, 0xf7], {}), null);
    for (const s of def.fullDump) assert.ok(s.entry && s.accept(raw) && s.bytes({ channel: 0 }).length === 3);
    for (const key of ['pattern', 'memory']) { const o = obj(key), d = items.find((i) => i.object === key).data; assert.ok(same(o.fromCommon(o.toCommon(d)).data, d)); assert.ok(o.fromCommon({ osc: [] }).report.dropped.length); }
  });

  test(`${N}: kits translate`, () => {
    const kit = obj('kit'), d = M.setName(M.initKit(unit).map((v, i) => (i * 37) & 255), 'Test kit'), c = kit.toCommon(d);
    assert.equal(c.kind, 'rhythm'); eq(kit.fromCommon(c, kit.init()).data, d);
    delete c.extra; const back = kit.fromCommon(c, kit.init()).data; assert.equal(M.nameOf(back), 'Test kit'); for (const i of [H(0), H(1), L(3), H(4), H(5), L(6), H(7)]) assert.ok(Math.abs(back[i] - d[i]) <= 1, `byte ${i}: ${back[i]} for ${d[i]}`);
    const r = kit.fromCommon({ kind: 'rhythm', notes: [{ note: 36, name: 'Kick', sound: { osc: [{ on: true, wave: 'sine', coarse: -12 }], amp: { env: { decay: 0.5, sustain: 0 } } } }, { note: 56, name: 'Cowbell' }] }, d);
    assert.equal(r.data[H(1)], 128); assert.match(r.report.dropped.join(), /1 drum/);
    const o9 = xbase09.objects.find((o) => o.key === 'kit'); assert.ok(kit.fromCommon(o9.toCommon(o9.init()), d).report.approximated.length);
  });
}

test('XBase 999 and 888 take each other\'s kits', () => {
  const [a, b] = [def999, def888].map((d) => d.objects.find((o) => o.key === 'kit')), d = M.setName(M.initKit(999).map((v, i) => (i * 29) & 255), 'Sister');
  const there = b.fromCommon(a.toCommon(d), b.init()); assert.equal(M.nameOf(there.data), 'Sister'); eq(there.data.slice(0, H(9)), d.slice(0, H(9))); assert.match(there.report.dropped.join(), /filter/);
  const home = a.fromCommon(b.toCommon(there.data), a.init()); eq(home.data.slice(L(0x26), L(0x2b)), M.initKit(999).slice(L(0x26), L(0x2b)));
});
