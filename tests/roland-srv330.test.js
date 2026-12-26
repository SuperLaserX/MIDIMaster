// Roland SRV-330, SDE-330 and SDX-330: the program format, the messages, what the units change by themselves, the page's
// settings, files, the translator and demo mode. The units' own programs in an emulator check the same:
// tests/roland-srv330-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeShown, formatParam } from '../js/core/model/memmap.js';
import srv, { _test as S } from '../js/devices/defs/roland-srv330.js';
import sde, { _test as E } from '../js/devices/defs/roland-sde330.js';
import sdx, { _test as X } from '../js/devices/defs/roland-sdx330.js';

const UNITS = [['SRV-330', srv, S, 0x59, 425], ['SDE-330', sde, E, 0x5a, 221], ['SDX-330', sdx, X, 0x66, 272]];
const range = (n) => Array.from({ length: n }, (_, i) => i);
const P = (T, id) => T.params.find((p) => p.id === id);
const view = (p, d) => ({ ...p, ...p.dynamic?.(d, {}) });
const change = (T, d, id, v, ctx = {}) => { writeShown(d, P(T, id), v, {}); return T.program.sendParam(P(T, id), v, d, ctx); };
const liveIds = (T, msgs) => msgs.map((m) => { const p = T.parse(m); assert.equal(p.addr, 0x80000); return p.data[0] | p.data[1] << 4; });
const fakeApi = (def) => {
  const sim = def.simulate(), sent = []; const client = { send: async (m) => { sent.push([...m]); sim.handle(m); }, request: async (m, { collect, complete }) => { sent.push([...m]); for (const r of sim.handle(m)) collect({ raw: r }, r); assert.ok(complete()); } };
  return { sim, sent, api: { ctx: {}, toasts: [], toast(t) { this.toasts.push(t); }, g: { client, demo: true } } };
};

for (const [name, def, T, code, bytes] of UNITS) {
  test(`${name}: messages`, () => {
    assert.deepEqual(T.rq1(0, 5, { deviceId: 2 }), [0xf0, 0x41, 2, code, 0x11, 0, 0, 0, 0, 0, 5, 0x7b, 0xf7]);
    const one = T.dt1(3, [1], {}); assert.equal(one.length, 11); assert.deepEqual(T.parse(one), { dev: 0, ask: false, addr: 3, data: [1] });
    assert.equal(T.parse(one.with(-2, 5)), null, 'a wrong sum'); assert.equal(T.parse(one.with(3, 0x60)), null, 'another model');
    assert.deepEqual(T.liveMsg(20, -2, {}).slice(5, -2), [0x20, 0, 0, 4, 1, 14, 15, 15, 15]);
    const msgs = T.storeMsgs(9, T.blank(0), {}); assert.equal(T.BYTES, bytes);
    assert.deepEqual(T.parse(msgs.at(-1)), { dev: 0, ask: false, addr: 0x3ffff, data: [0] }); assert.equal(T.parse(msgs[0]).addr, 0x400 * 10); assert.ok(msgs.every((m) => m.length <= 138));
    assert.ok(def.gapAfter(msgs.at(-1)) >= 1000); assert.equal(def.gapAfter(msgs[0]), 0); assert.equal(def.gapAfter([0xc0, 1]), 300); assert.ok(def.gapAfter(T.liveMsg(20, 1, {})) >= 70); assert.equal(def.gapAfter(T.rq1(0, 5, {})), 0);
  });

  test(`${name}: every algorithm packs, comes back and keeps its settings in range`, () => {
    for (const alg of range(T.ALGORITHMS.length)) {
      const d = T.legal(T.blank(alg, 'Echo 123')), b = T.pack(d), e = T.unpack(b);
      assert.deepEqual([...T.pack(e)], [...b]); assert.equal(T.program.name(e), 'Echo 123'); assert.equal(e[17], alg);
      const wild = Uint8Array.from(d); for (const id of T.LISTS[alg]) T.put(wild, id, 32767);
      const x = T.legal(wild); for (const id of T.LISTS[alg]) { const p = view(P(T, id) || {}, x), v = T.val(x, id); if (p.options) assert.ok(p.options.some(([o]) => o === v), `${alg} ${id} ${v}`); else if (p.max !== undefined) assert.ok(v >= p.min && v <= p.max, `${alg} ${id} ${v}`); }
    }
  });

  test(`${name}: every setting of every algorithm is on a page, once`, () => {
    const seen = T.params.filter((p) => p.id !== undefined).map((p) => p.id); assert.equal(new Set(seen).size, seen.length);
    const all = new Set(T.LISTS.flat()), missing = [...all].filter((id) => !seen.includes(id)).map((id) => T.PARAMS[id][0]);
    assert.deepEqual(missing.filter((t) => !/^(\[|DBug)/.test(t)), []);
    for (const alg of range(T.ALGORITHMS.length)) { const d = T.blank(alg); for (const p of T.params) if (p.id !== undefined) assert.equal(!view(p, d).hidden, T.has(d, p.id), `${alg} ${p.label}`); }
  });

  test(`${name}: changes go out live only to the algorithm that plays`, () => {
    const d = T.legal(T.blank(1)), ctx = {}, C = T.u.control, lvl = T.LISTS[1].includes(C.level) ? C.level : T.TARGETS[1][0];
    assert.deepEqual(change(T, d, lvl, 40, ctx), []); T.stateOf(ctx).live = 1; assert.deepEqual(liveIds(T, change(T, d, lvl, 41, ctx)), [lvl]); T.stateOf(ctx).live = 2; assert.deepEqual(change(T, d, lvl, 42, ctx), []);
    // a new target opens the whole range of its setting
    T.stateOf(ctx).live = 1; const t = T.TARGETS[1][1], ids = liveIds(T, change(T, d, C.trg, t, ctx)), [lo, hi] = T.limits(t, 1);
    assert.deepEqual([T.val(d, C.trg + 1), T.val(d, C.trg + 2)], [lo, hi]); assert.equal(ids[0], C.trg);
    assert.deepEqual(ids.slice(1, 3), T === E ? [] : [C.trg + 1, C.trg + 2]); assert.deepEqual(change(T, d, C.trg + 1, lo, ctx).length, T === E ? 0 : 1);
  });

  test(`${name}: demo mode opens, stores and tells when Memory Protect is on`, async () => {
    const { sim, api, sent } = fakeApi(def), slots = T.program.slots;
    const d = await slots.fetch(api, 0, 4); assert.ok(sent.some((m) => m[0] === 0xc0 && m[1] === 4)); assert.equal(T.stateOf(api.ctx).live, d[17]);
    const n = T.legal(T.blank(3, 'Mine')); for (const m of slots.store(0, 7, api.ctx, n)) sim.handle(Uint8Array.from(m));
    assert.equal(await slots.stored(api, 0, 7, n), true); assert.equal(T.program.name(await slots.fetch(api, 0, 7)), 'Mine');
    sim.state.protect = true; n[0] = 90; for (const m of slots.store(0, 7, api.ctx, n)) sim.handle(Uint8Array.from(m)); assert.equal(await slots.stored(api, 0, 7, n), false); assert.match(api.toasts.at(-1), /Memory Protect/);
    await assert.rejects(slots.fetch(api, 1, 0), /does not send its presets/); assert.equal(slots.names(1).length, T.u.data.PRESETS.length);
  });

  test(`${name}: the system settings and the program change map`, () => {
    const s = T.system, d = s.init(), p = (k) => s.params.find((x) => x.key === k), msgs = s.sendAll.build(d, {});
    assert.deepEqual([...T.collect(msgs).system], [...d]);
    const v = T.u.programs + 3, one = (writeShown(d, p('pc2'), v, {}), s.sendParam(p('pc2'), v, d, {})); assert.deepEqual(T.parse(one), { dev: 0, ask: false, addr: 0x84, data: [v >> 12, v >> 8 & 15, v >> 4 & 15, v & 15] });
    assert.equal(T.parse(s.sendParam(p('bypass'), 1, Uint8Array.from(d).fill(1, 3, 4), {})).addr, 3);
    assert.equal(s.params.some((x) => x.key === 'direct'), T === X);
  });

  test(`${name}: a complete dump gives one entry per bank and reads back`, () => {
    const sim = def.simulate(), all = []; for (const st of def.fullDump) { const got = sim.handle(Uint8Array.from(st.bytes({}))).filter(st.accept); assert.ok(st.expect(got), st.label); assert.ok(st.entry); all.push(...got); }
    assert.equal(new Set(def.fullDump.map((x) => x.entry)).size, T === S ? 3 : 2);
    const items = def.libraryItems(all); assert.equal(items.filter((i) => i.object === 'program').length, T.u.programs); assert.ok(items.some((i) => i.object === 'system'));
    assert.match(def.sendQuestion(all), new RegExp(`${T.u.programs} programs`)); assert.equal(def.sendQuestion(items[0].msgs), null);
    assert.ok(all.every((m) => def.recognise(m) && def.describe(m)));
    for (const [, other] of UNITS) if (other !== def) assert.ok(!other.recognise(all[0]));
  });

  test(`${name}: programs translate, exactly to itself and by effect to others`, () => {
    for (const alg of range(T.ALGORITHMS.length)) { const d = T.legal(T.blank(alg, `Alg ${alg}`)), r = T.fromCommon(T.toCommon(d)); assert.deepEqual([...r.data], [...d]); }
    const c = { kind: 'effect', name: 'From elsewhere', effects: { delay: { type: 'Delay', ms: 250, feedback: 0.3, level: 0.5 }, chorus: { type: 'Chorus', hz: 0.5, depth: 0.4, level: 1 }, reverb: { type: 'Hall', seconds: 2.4, preDelayMs: 30, level: 1 }, eq: { bands: [{ name: 'LOW', hz: 200, gain: 3 }] } } };
    const r = T.fromCommon(c); assert.deepEqual([...T.legal(r.data)], [...r.data]); assert.equal(T.program.name(r.data), 'From elsewhere'); assert.ok(r.report.approximated.length);
    const back = T.toCommon(r.data).effects; if (T === S) assert.ok(Math.abs(back.reverb.seconds - 2.4) < 0.01); if (T === E) assert.equal(back.delay.ms, 250); assert.ok(back.eq.bands[0].gain === 3);
  });
}

test('SRV-330: a new target sends Diffusion again, which the unit changes', () => {
  const d = S.legal(S.blank(0)), ctx = {}; S.stateOf(ctx).live = 0; assert.equal(liveIds(S, change(S, d, S.u.control.trg, 4, ctx)).at(-1), 2);
});

test('SRV-330: Size follows the algorithm, and a value above 32 is not live', () => {
  const at = (alg) => view(P(S, 124), S.blank(alg)).max; assert.deepEqual([at(3), at(37)], [34, 38]);
  const d = S.legal(S.blank(37)), ctx = {}; S.stateOf(ctx).live = 37; assert.deepEqual(change(S, d, 124, 36, ctx), []); assert.equal(change(S, d, 124, 30, ctx).length, 1);
});

test('SRV-330: the reflection tables pack, store and stay in range', async () => {
  const { sim, api } = fakeApi(srv);
  for (const k of S.more.tables) { assert.equal(k.obj.slots.banks.length, 1); const d = k.make(2); assert.deepEqual([...k.legal(d)], [...d]); for (const m of k.store(k.count - 1, d, {})) sim.handle(Uint8Array.from(m)); assert.deepEqual([...await k.obj.slots.fetch(api, 0, k.count - 1)], [...d]); assert.deepEqual([...k.obj.fromSyx(k.store(3, d, {}))], [...d]); }
});

test('SDE-330: times and notes follow each other as in the unit', () => {
  const T = E, d = T.legal(T.blank(1)), t = 15, n = 92, ctx = {}; T.stateOf(ctx).live = 1;
  change(T, d, 138, 0); change(T, d, 136, 120); change(T, d, n, 7); assert.equal(T.val(d, t), 5000); change(T, d, t, 2500); assert.equal(T.val(d, n), 4);
  change(T, d, t, 2600); assert.equal(T.val(d, n), 68); const p = view(P(T, n), d); assert.match(formatParam(p, readParam(d, p)), /Above 1\/8/);
  // with a source the notes hold and the times move, and the times go out as well
  change(T, d, n, 7, ctx); change(T, d, 138, 1, ctx); assert.deepEqual(liveIds(T, change(T, d, 136, 60, ctx)).slice(0, 2), [136, 15]); assert.equal(T.val(d, t), 10000);
  assert.deepEqual(view(P(T, 15), T.blank(18)).min, 65);
});

test('SDE-330: only one of the two LFOs follows the other', () => {
  const d = E.legal(E.blank(2)); change(E, d, 79, 2); assert.equal(view(P(E, 80), d).options.length, 2); E.put(d, 79, 0); change(E, d, 80, 3); assert.equal(E.val(d, 80), 3); change(E, d, 79, 3); assert.equal(E.val(d, 79), 1);
});

test('SDX-330: Space chorus Mode waits for the unit', () => {
  assert.equal(sdx.gapAfter(X.liveMsg(93, 1, {})), 800);
});
