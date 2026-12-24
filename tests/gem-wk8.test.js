// GEM WK8 and PS2600 without their firmware: messages, stores, the demo units, names, dumps and the Head Library.
// Against the units' own OS: gem-wk8-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';

const restore = installFakeDom(); test.after(() => restore());
const X = await import('../js/devices/defs/gem-equinox-protocol.js');
const P = await import('../js/devices/defs/gem-wk-params.js');
const D = await import('../js/devices/defs/gem-wk-data.js');
const { placeSounds } = await import('../js/devices/defs/gem-wk-common.js');
const { readParam, writeParam } = await import('../js/core/model/memmap.js');
const { runFullDump, fullDumpSteps } = await import('../js/devices/generic/fulldump.js');
const { Emitter } = await import('../js/core/emitter.js');

test('every kind of effect has names, three settings at most and its own first values within them', () => {
  assert.deepEqual([D.REVERBS.length, D.MULTIS.length], D.EFFECT_DEFAULTS.map((l) => l.length));
  [[D.REVERBS, D.reverbSetting], [D.MULTIS, D.multiSetting]].forEach(([types, setting], k) => types.forEach((_, t) => [0, 1, 2].forEach((i) => {
    const s = setting(t, i); if (s) assert.ok(s.label && s.options.some(([v]) => v === D.EFFECT_DEFAULTS[k][t][i]), `${types[t]} ${s.label}`);
  })));
});

for (const id of ['gem-wk8', 'gem-ps2600']) {
  const def = (await import(`../js/devices/defs/${id}.js`)).default, [sound, performance, global] = def.objects, ps = id === 'gem-ps2600';
  const bench = (deviceId = 0) => {
    const unit = def.simulate(), ctx = { deviceId, data: {}, names: {} }, send = (b) => (unit.handle(Uint8Array.from(b)) ?? []).map((m) => Uint8Array.from(m));
    const client = { request: async (b, o) => { const got = []; for (const r of send(b)) { if (o.collect?.(null, r)) { got.push(r); if (o.complete?.(got)) return { messages: got }; } else if (o.match?.(null, r)) return { raw: r }; } if (!got.length) throw new Error('No reply'); return { messages: got }; } };
    return { unit, ctx, send, api: { ctx, g: { client }, request: async (b, match, decode) => { const r = send(b).find((x) => match(x)); assert.ok(r); return decode(r); } } };
  };
  const P2 = (k) => performance.params.find((p) => p.key === k);

  test(`${id}: user sounds: read, changed, and stored with the rest of their bank`, async () => {
    const { api, ctx, send } = bench(3), names = [];
    assert.deepEqual(sound.slots.store(0, 0, ctx, sound.init()), [], 'a sound without a wave is not sent');
    await sound.slots.scanBank(api, 0, (i, n) => { names[i] = n; }); assert.deepEqual(names.slice(0, 4), ['Demo Keys', 'Demo Pad', 'Demo Duo', '']); assert.equal(names.length, ps ? 112 : 128);
    const d = await sound.slots.fetch(api, 0, 1); P.nameSound(d, 'Changed');
    assert.match(sound.slots.storeQuestion(0, 7, ctx), /the 3 others/);
    const out = sound.slots.store(0, 7, ctx, d); assert.ok(out.every((m) => (m[2] & 15) === 3 && m[4] === 0));
    assert.deepEqual(X.readDumps(out)[0].files.map((f) => [f.bank, f.program]), [[0, 0], [0, 1], [0, 2], [0, 7]]);
    out.forEach(send); ctx.data = {};
    assert.equal(P.soundName(await sound.slots.fetch(api, 0, 7)), 'Changed'); await assert.rejects(sound.slots.fetch(api, 5, 5), /no user sound/);
    assert.deepEqual(sound.slots.store(0, 1, { deviceId: 0, data: {} }, d), [], 'nothing goes out before the bank was read');
  });

  test(`${id}: Take wave gives a new sound the wave of a user sound`, async () => {
    const { api, ctx } = bench(); let got = null;
    await sound.actions[1].run({ ...api, data: sound.init(), form: async (_t, f) => ({ from: f[0].options[0].value, to: f[1].options[0].value }), setData: (d) => { got = d; } });
    assert.ok(P.part.hasWaves(got)); assert.ok(sound.slots.store(0, 0, ctx, got).length > 2);
  });

  test(`${id}: stored performances: a bank at a time, one for a style alone, none before the bank was read`, async () => {
    const { api, ctx, send } = bench(), d = performance.init(); assert.deepEqual(performance.slots.store(0, 5, ctx, d), []);
    await performance.slots.scanBank(api, 0, () => {}); const L = performance.slots.store(0, 5, ctx, d); assert.deepEqual(X.readDumps(L)[0].files.map((f) => [f.bank, f.program]), [[0, 0], [0, 1], [0, 5]]);
    L.forEach(send); assert.equal(P.performanceName(await performance.slots.fetch(api, 0, 5)), 'Init'); assert.equal(P.performanceName(await performance.slots.fetch(api, 2, 4)), 'Demo Split');
    const one = X.readDumps(performance.slots.store(8, 100, ctx, d))[0]; assert.equal(one.type, 3); assert.deepEqual(one.files.map((f) => [f.bank, f.program]), [[100, 0]]);
    assert.equal(P.performanceName(await performance.slots.fetch(api, 8, 9)), 'Demo Style');
  });

  test(`${id}: a changed setting of a performance goes out by itself`, () => {
    const d = performance.init(), ctx = { deviceId: 2 }, sent = (k, v) => { writeParam(d, P2(k), v); return performance.sendParam(P2(k), v, d, ctx); };
    assert.deepEqual(sent('t3.volume', 0x5a), [0xf0, 0x2f, 0x32, 1, 1, 4, 2, 0x17, 0, 5, 10, 0xf7]);
    assert.deepEqual(sent('t1.program', 5), ps ? [] : [0xf0, 0x2f, 0x32, 1, 1, 4, 0, 0x15, 0, 0, 6, 0, 1, 0xf7]);
    assert.deepEqual(sent('fxA.type1', 4), [0xf0, 0x2f, 0x32, 1, 1, 4, 0, 0x13, 0, 0, 4, 0xf7]); assert.deepEqual(Array.from(d.slice(0x48, 0x4b)), [58, 65, 10], 'the settings the unit takes with the new kind');
    assert.deepEqual(sent('play', 2), []); assert.deepEqual(sent('t2.keys', 1).slice(7, -1), [0x16, 0, 0, 3, 0, 3]);
    assert.equal(P2('t1.out') === undefined, ps); assert.equal(performance.params.some((p) => p.key.startsWith('pad')), !ps);
    assert.deepEqual(P2('style.number').dynamic(d), { hidden: true, max: 223 });
  });

  test(`${id}: global settings: read and set one by one, never the SysEx switch or number`, async () => {
    const { api, ctx, send } = bench(), d = await global.fetch(api), by = (l, s) => global.params.find((p) => p.label === l && (!s || p.group === s));
    for (const [p, v] of [[by('Keyboard scale'), 3], [by('Master pitch'), -9], [by('M.Transpose'), -5], [by('In 1', 'In filters'), global.params.find((x) => x.label === 'In 1').options[3][0]]]) { writeParam(d, p, v); send(global.sendParam(p, v, d, ctx)); }
    assert.deepEqual(await global.fetch(api), d);
    writeParam(d, by('Vocal P.'), 1); writeParam(d, by('E1.Send', 'Input 1'), 33); assert.equal(d[0xe90], 33, 'with Vocal P. on both inputs get it'); assert.ok(by('E1.Send', 'Input 2').dynamic(d).hidden);
    for (const p of global.params) { const o = P.globalPlace(p.offset); assert.ok(o, p.label); assert.ok(!(o.object === 10 && (o.field === 8 || p.offset === 0x225)), p.label); }
  });

  test(`${id}: names of all sounds for the Program lists`, async () => {
    const { api, ctx } = bench(); let set = false; await performance.actions[1].run({ ...api, data: performance.init(), setData: () => { set = true; } });
    assert.ok(set); assert.equal(ctx.names.unit.get('0:1'), 'Demo Pad'); const d = performance.init(); assert.ok(P2('t1.program').dynamic(d, ctx).options.some(([v, t]) => v === 1 && t === '002 Demo Pad'));
  });

  test(`${id}: complete dump, its parts, and sending it back`, async () => {
    const { unit } = bench(), transport = new Emitter(), client = { send: async (b) => { for (const r of unit.handle(b) ?? []) transport.emit('sysex', Uint8Array.from(r)); } };
    const steps = fullDumpSteps(def).filter((s) => /^(Setup|User sounds|User (performances|presets))$/.test(s.label)).map((s) => ({ ...s, gap: 0 })); assert.equal(steps.length, 3);
    const { results } = await runFullDump({ transport, client, ctx: { deviceId: 0 } }, steps), ctx = { deviceId: 5 }, all = results.flatMap((r) => r.messages);
    const items = def.libraryItems(all, ctx); assert.deepEqual(items.slice(1).map((i) => [i.label, i.name]), [['Bank 1 001', 'Demo Keys'], ['Bank 1 002', 'Demo Pad'], ['Bank 1 003', 'Demo Duo'], ['Bank 1-1', 'Demo One'], ['Bank 1-2', 'Demo Two'], ['Bank 3-5', 'Demo Split']]);
    const back = def.tidySend(results[1].messages, ctx); assert.deepEqual(X.readDumps(back)[0].files.map((f) => [f.bank, f.program]), [[0, 0], [0, 1], [0, 2]]); assert.ok(back.every((m) => (m[2] & 15) === 5));
    assert.deepEqual(def.tidySend(all, ctx), []); assert.deepEqual(def.tidySend(results[1].messages.slice(0, -1), ctx), []);
    assert.match(def.sendQuestion(results[1].messages).text, /bank 1.*deletes/s); assert.ok(all.every((m) => def.recognise(m)));
  });

  test(`${id}: Head Library: whole within the family; from elsewhere settings, a report and no wave`, async () => {
    const { api } = bench(), d = await sound.slots.fetch(api, 0, 2), c = sound.toCommon(d); assert.deepEqual(sound.fromCommon(c).data, d);
    const { extra: _x, ...plain } = c, r = sound.fromCommon(plain); assert.equal(r.data.length, sound.size); assert.ok(r.report.dropped.some((x) => /Take wave/.test(x)));
    const f = await performance.slots.fetch(api, 0, 0); assert.deepEqual(performance.fromCommon(performance.toCommon(f)).data, f);
  });
}

test('sounds of a PS2600 dump: places 16 too high are put right, right ones stay', () => {
  const f = (bank, program, b, p) => ({ bank, program, content: [0, 0, 0, 4, b, p] });
  assert.deepEqual(placeSounds([f(2, 19, 2, 3), f(3, 5, 2, 117)], 16).map((x) => [x.bank, x.program]), [[2, 3], [2, 117]]);
  assert.deepEqual(placeSounds([f(2, 3, 2, 3)], 16).map((x) => [x.bank, x.program]), [[2, 3]]); assert.deepEqual(placeSounds([f(2, 19, 2, 3)], 0)[0].program, 19);
});

test('effect values and connections read back as written', () => {
  const d = P.initPerformance(), params = P.performanceParams({ pads: true, outs: true });
  for (const p of params) { const q = { ...p, ...(p.dynamic?.(d, {}) ?? {}) }; if (q.hidden || !q.options) continue; for (const [v] of [q.options[0], q.options.at(-1)]) { const c = Uint8Array.from(d); writeParam(c, q, v); assert.equal(readParam(c, q), v, `${p.key} ${v}`); } }
});
