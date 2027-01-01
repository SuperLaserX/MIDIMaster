// Novation Peak and Summit: parameters, messages, live edits, stores, user waves, tuning, simulator and translator. The units' own
// systems run in tests/novation-peak-emu.test.js and tests/novation-summit-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { def as peak, internals as P } from '../js/devices/defs/novation-peak.js';
import { def as summit, internals as S } from '../js/devices/defs/novation-summit.js';
import { convertPatch, partToFrame, frameToPart } from '../js/devices/defs/novation-peak-common.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';

const UNITS = [[peak, P], [summit, S]];
const ctx = (o = {}) => ({ deviceId: 0, channel: 2, data: {}, loaded: new Set(), names: {}, ...o });
const param = (list, key) => list.find((p) => p.key === key);
const edit = (list, d, key, v, c = ctx()) => { const p = param(list, key); writeParam(d, p, v); return [...p.send(v, c, d)]; };
const sample = (I, seed) => { const d = I.initPatch(); for (const p of I.PARAMS) if (!p.readOnly) writeParam(d, p, p.options ? p.options[(seed * 7 + p.offset) % p.options.length][0] : p.min + ((seed * 31 + p.offset * 13) % (p.max - p.min + 1))); return d; };
const pick = (d, bytes) => bytes.map((b) => d[b]);

for (const [def, I] of UNITS) {
  const { M, PARAMS, kindOf } = I, N = def === peak ? 'Peak' : 'Summit', [patch] = def.objects, tuning = def.objects.at(-1), global = def.objects.at(-2), HDR = def === peak ? [0xf0, 0, 0x20, 0x29, 1, 0x10, 0, 0x7e] : [0xf0, 0, 0x20, 0x29, 1, 0x11, 1, 0x33];

  test(`${N}: every byte of a patch, a multi and the settings has one parameter; every group and section is listed`, () => {
    for (const o of def.objects.slice(0, -1)) {
      const seen = new Uint8Array(o.size), keys = new Set();
      for (const p of o.params) {
        const n = p.size ?? (p.fine ? 2 : p.set && p.max > 127 ? 2 : 1);
        for (let k = 0; k < n; k++) { assert.equal(seen[p.offset + k], 0, p.key); seen[p.offset + k] = 1; }
        assert.ok(!keys.has(p.key), p.key); keys.add(p.key);
        assert.ok(o.layout.some((l) => l.group === p.group), p.group);
        if (o.sections) assert.ok(o.sections.some((s) => s.key === p.section), `${p.key} ${p.section}`);
      }
      const names = (o.nameField ? [].concat(o.nameField) : []).length ? (o.key === 'multi' ? [2, 0x18d, 0x202] : [2]) : [];
      for (const a of names) seen.fill(1, a, a + 16);
      assert.deepEqual([...seen.keys()].filter((i) => !seen[i]).map((i) => i.toString(16)), [], o.key);
    }
  });

  test(`${N}: messages are whole and have 7 bits; updates and test messages are left out`, () => {
    const d = sample(I, 3); d[5] = 200;
    for (const m of [M.patch(d), M.store(4, 127, d)]) { assert.equal(m.length, 527); assert.deepEqual(m.slice(0, 8), HDR); assert.ok(m.slice(1, -1).every((x) => x < 128)); }
    assert.deepEqual(M.store(4, 127, d).slice(8, 14), [1, 0, 0, 0, 4, 127]); assert.ok(def.gapAfter(M.store(1, 0, d)) >= 100);
    assert.deepEqual(patch.slots.recall(2, 5, ctx()), [[0xb2, 32, 2], [0xc2, 5]]);
    for (const m of [M.patch(d), M.store(1, 2, d), M.global(I.initGlobal()), M.askPatch(), M.askStored(1, 5), M.askGlobal(), M.askWave(9, 4), M.askWaveName(9), M.keepWave(9)]) { assert.equal(def.skipOnSend(m), null); assert.ok(def.recognise(m)); assert.ok(def.describe(m)); }
    for (const m of [[...HDR.slice(0, 4), 0, 0x71, 0, 0xf7], [...HDR.slice(0, 4), 0, 0x72, 0, 0xf7], [...HDR.slice(0, 4), 0, 0x7c, 0, 0xf7], [...HDR.slice(0, 4), 1, 0x11, 0x70, 1, 2, 0xf7], M.wave(10, 0, frameToPart(new Float32Array(256))), M.wave(0, 5, frameToPart(new Float32Array(256))), M.keepWave(10)]) assert.ok(def.skipOnSend(m), m.slice(0, 16).join());
    for (let at = 1; at < 8; at++) { const m = M.patch(d); m[at] ^= 0x15; assert.equal(kindOf(m), null, `header ${at}`); }
    // a file of another program: the unit's flag for its own banks goes out as a plain store, a wave name with the number the unit takes
    const own = M.store(2, 3, d); own[11] = 1; assert.equal(def.rewriteOnSend(own)[0][11], 0); const nm = M.waveName(4, 'Abc'); nm[14] = 0x44; assert.equal(def.rewriteOnSend(nm)[0][14], 4);
    assert.equal(def.fullDump.length, (def === peak ? 512 : 1024) + 60 + 16 + 1);
  });

  test(`${N}: live edits: CC, NRPN, the whole patch where the unit takes nothing else; what goes out comes back`, () => {
    const d = I.initPatch();
    assert.deepEqual(edit(PARAMS, d, 'p0da', 2), [[0xb2, 99, 0], [0xb2, 98, 101], [0xb2, 6, 2]]); assert.equal(d[0xde], 127, 'the type sets the size, as in the unit');
    assert.deepEqual(edit(PARAMS, d, 'p031', 202), [[0xb2, 14, 101]]);
    let out = edit(PARAMS, d, 'p031', 201); assert.equal(out.length, 1); assert.equal(out[0].length, 527, 'an odd value needs the lowest bit: the whole patch'); assert.deepEqual([out[0][14 + 0x31], out[0][14 + 0x32]], [100, 64]);
    edit(PARAMS, d, 'p0de', 50); out = edit(PARAMS, d, 'p031', 202); assert.equal(out.length, 4); assert.deepEqual(out.slice(1), [[0xb2, 99, 0], [0xb2, 98, 104], [0xb2, 6, 50]], 'after a whole patch the size goes out again');
    assert.deepEqual(patch.sendAll.build(d, ctx()).slice(1), out.slice(1));
    assert.equal(edit(PARAMS, d, 'p033', 30)[0].length, 527, 'the unit refuses the lowest values of Fine by CC'); assert.deepEqual(edit(PARAMS, d, 'p033', 60), [[0xb2, 15, 30]]);
    for (const p of PARAMS.filter((x) => !x.readOnly)) for (const v of p.options ? [p.options.at(-1)[0], p.options[0][0]] : [p.max, p.min]) {
      const a = Uint8Array.from(d); let b = Uint8Array.from(d);
      writeParam(a, p, v); assert.equal(readParam(a, p), v);
      const c = ctx(); for (const m of p.send(v, c, a)) b = patch.receive(m, b, c) ?? b;
      if (p.offset === 0xda) b[0xde] = a[0xde];
      assert.deepEqual([...b], [...a], p.key);
    }
    assert.equal(patch.receive([0xb5, 14, 9], d, ctx()), null, 'another channel');
    const g = I.initGlobal(), c = ctx({ data: { global: g }, loaded: new Set(['global']) }); assert.equal(edit(PARAMS, d, 'p031', 200, c)[0][0], 0xb0 | (g[0x11] & 15));
    assert.equal(global.sendAll.memory, true); assert.equal(global.sendAll.build(g).length, 527); assert.ok(global.params.every((p) => p.send(0, c, g) === null));
  });

  test(`${N}: the texts of the values`, () => {
    const t = (k, v) => formatParam(param(PARAMS, k), v);
    assert.deepEqual([t('p031', 0), t('p031', 127), t('p031', 138), t('p031', 255), t('p033', 28), t('p033', 128), t('p033', 228)], ['-12 st', '0 st', '+1 st', '+12 st', '-100 ct', '0 ct', '+100 ct']);
  });

  test(`${N}: a user wave: five parts of 256 samples there and back, through a file and through the unit`, async () => {
    const frames = [0, 1, 2, 3, 4].map((p) => Float32Array.from({ length: 256 }, (_, i) => 0.55 * Math.sin((2 * Math.PI * (p + 1) * i) / 256) + (i < 90 ? 0.2 : -0.1))), msgs = def.wavetables.toDevice({ name: 'MyWave', frames }, { slot: 3 });
    assert.equal(msgs.length, 7); assert.ok(msgs.flat().every((x) => x < 128 || x === 0xf0 || x === 0xf7));
    const back = def.wavetables.fromDevice(msgs); assert.equal(back.name, 'MyWave');
    back.frames.forEach((f, p) => { assert.ok(Math.max(...f.map((x, i) => Math.abs(x - frames[p][i]))) < 0.012, `part ${p}`); assert.deepEqual(frameToPart(f), msgs[p].slice(16, -1), 'the unit\'s own bytes'); });
    const [syx] = def.wavetables.files, [again] = syx.read(syx.write({ name: 'MyWave', frames }, { slot: 3 })); assert.deepEqual([...again.frames[4]], [...back.frames[4]]); assert.throws(() => syx.read(Uint8Array.from([0xf0, 0xf7])));
    const s = def.simulate(), g = { client: { send: async (m) => { s.handle([...m]); }, request: async (m, { match }) => ({ raw: Uint8Array.from(s.handle([...m]).find((x) => match(null, x))) }) }, slotNames: {}, setSlotName(...a) { this.name = a; } };
    await def.wavetables.send(g, { name: 'MyWave', frames }, 3); assert.deepEqual(s.state.kept, [3]); assert.deepEqual(g.name, ['userwave', 0, 3, 'MyWave']);
    const read = await def.wavetables.read(g, 3); assert.equal(read.name, 'MyWave'); assert.deepEqual([...read.frames[2]], [...partToFrame(msgs[2].slice(16, -1))]);
    const results = [{ messages: [...[0, 1, 2, 3, 4].map((p) => Uint8Array.from(s.handle(M.askWave(3, p))[0])), Uint8Array.from(s.handle(M.askWaveName(3))[0])] }]; await def.afterFullDump({ results });
    assert.deepEqual([...results[0].messages.at(-1)], M.keepWave(3)); assert.equal(results[0].messages.at(-2)[14], 3); assert.ok(def.libraryItems(results[0].messages.map((m) => [...m])).some((x) => x.name === 'MyWave' && x.msgs.length === 7));
  });

  test(`${N}: tuning tables: 128 keys, one key alone, read back`, () => {
    const d = tuning.init(); d[0] = 5; writeParam(d, tuning.params[61], (60 << 14) + 8192);
    assert.equal(tuning.sendAll.build(d).length, 408); assert.deepEqual(tuning.params[61].send(0, ctx(), d), [[0xf0, 0x7f, 0, 8, 2, 5, 1, 60, 60, 64, 0, 0xf7]]);
    const b = tuning.fromSyx([tuning.toSyx(d)]); assert.equal(b[0], 5); assert.equal(readParam(b, tuning.params[61]), (60 << 14) + 8192);
    const c = JSON.parse(JSON.stringify(tuning.toCommon(d))); assert.deepEqual([...tuning.fromCommon(c, tuning.init()).data.slice(1)], [...d.slice(1)]);
  });

  test(`${N}: the simulator answers as the unit; a store keeps a copy first and can be put back; Protect stops it`, async () => {
    const s = def.simulate(), put = [], bad = [], was = Uint8Array.from(s.state.mem[133]), c = ctx();
    const api = { ctx: c, g: { entry: { id: def.id ?? 'x' }, host: { library: { put: async (x) => { put.push(x); } } }, emit() {}, client: { send: async (m) => { s.handle([...m]); } } }, toast(...a) { bad.push(a); }, confirm: async () => true, send: async () => {},
      request: async (m, ok, dec) => { const r = s.handle(m).find(ok); if (!r) throw new Error('no answer'); return dec(r); } };
    s.state.global[0x0b] = 0; const m = patch.slots.store(2, 5, c, sample(I, 2));
    assert.equal(await def.beforeWrite(api, [m]), true); assert.equal(put.length, 1); assert.deepEqual([...I.patchOf([...put[0].bytes])], [...was]);
    s.handle(m); assert.equal(await patch.slots.stored(api, 2, 5, sample(I, 2)), true); assert.equal(await patch.slots.stored(api, 2, 6, sample(I, 2)), false);
    await patch.actions.at(-1).run(api); assert.deepEqual([...s.state.mem[133]], [...was]);
    assert.equal(await def.beforeWrite(api, [M.patch(sample(I, 1))]), true); assert.equal(put.length, 1);
    const g = I.initGlobal(); g[0x0b] = 1; api.ctx = ctx({ data: { global: g }, loaded: new Set(['global']) }); assert.equal(await def.beforeWrite(api, [m]), false); assert.equal(bad.at(-1)[1], 'bad');
    assert.equal(await def.beforeWrite(api, [M.global(g)]), true, 'the settings go in, so Protect can be switched off');
  });

  test(`${N}: the shared model: a patch comes back exactly, another sound keeps its settings`, () => {
    for (const seed of [1, 2, 8]) { const d = sample(I, seed), c = JSON.parse(JSON.stringify(patch.toCommon(d))); assert.deepEqual([...patch.fromCommon(c, I.initPatch()).data], [...d]); }
    const c = { model: 1, kind: 'patch', name: 'Three waves', voice: { mode: 'mono', bendUp: 2, bendDown: 2 }, osc: [{ wave: 'saw', coarse: 0, fine: -5, level: 1 }, { wave: 'square', pulseWidth: 0.4, coarse: 12, fine: 7, level: 0.5 }, { wave: 'triangle', coarse: 0, fine: 3, level: 0.6 }],
      filter: { type: 'hpf', slope: 12, cutoff: 0.5, resonance: 0.2, envDepth: 0.5, env: { attack: 0, decay: 0.5, sustain: 0.3, release: 0.4 } }, amp: { env: { attack: 0.1, decay: 0.2, sustain: 0.9, release: 0.3 } }, lfo: [{ wave: 'triangle', rate: 0.6 }, { wave: 'square', rate: 0.3 }], effects: { distortion: { level: 0.4 } } };
    const { data, report } = patch.fromCommon(c, I.initPatch()), b = patch.toCommon(data);
    assert.equal(b.name, 'Three waves'); assert.equal(report.dropped.length, 0, report.dropped.join());
    assert.deepEqual([b.osc.map((o) => o.wave), b.osc.map((o) => o.coarse), b.osc.map((o) => Math.round(o.fine)), b.filter.type, b.filter.slope, b.lfo.slice(0, 2).map((x) => x.wave)], [['saw', 'square', 'triangle'], [0, 12, 0], [-5, 7, 3], 'hpf', 12, ['triangle', 'square']]);
    for (const [x, y] of [[b.osc[1].pulseWidth, 0.4], [b.filter.cutoff, 0.5], [b.filter.resonance, 0.2], [b.filter.envDepth, 0.5], [b.filter.env.sustain, 0.3], [b.effects.distortion.level, 0.4]]) assert.ok(Math.abs(x - y) < 0.03, `${x} ${y}`);
  });
}

test('Peak and Summit read each other\'s patches; what the Peak does not have is reported', () => {
  const p = sample(P, 4); p[0xf2] %= 6; const s = convertPatch(p, true); assert.deepEqual(s.lost, []);
  const back = convertPatch(s.data, false).data; const own = P.PARAMS.filter((x) => !x.readOnly).map((x) => x.offset); assert.deepEqual(pick(back, own), pick(p, own));
  const d = sample(S, 4); d[0x80] = 3; assert.ok(convertPatch(d, false).lost.some((x) => /filter/i.test(x)));
  const c = JSON.parse(JSON.stringify(peak.objects[0].toCommon(p))), r = summit.objects[0].fromCommon(c, S.initPatch()); assert.deepEqual([...r.data], [...s.data]);
  assert.equal(kindDiffers(), true);
  function kindDiffers() { return S.kindOf(P.M.patch(p)) === null && P.kindOf(S.M.patch(d)) === null; }
});

test('Summit: a multi: parts, the mode with the whole multi, both parts on their channels', () => {
  const { M, MULTI_PARAMS } = S, multi = summit.objects[1], d = S.initMulti(), c = ctx();
  assert.equal(M.multi(d).length, 1039); assert.equal(edit(MULTI_PARAMS, d, 'a19f', 1)[0].length, 1039);
  assert.deepEqual(edit(MULTI_PARAMS, d, 'a1a0', 48), [[0xb1, 99, 25], [0xb1, 98, 52], [0xb1, 6, 48]]); assert.deepEqual(edit(MULTI_PARAMS, d, 'b19e', 90), [[0xb2, 99, 25], [0xb2, 98, 50], [0xb2, 6, 90]]);
  assert.deepEqual(edit(MULTI_PARAMS, d, 'b031', 202), [[0xb2, 14, 101]]); assert.equal(d[512 + 0x31], 101);
  const now = [[0xb2, 14, 7]].reduce((x, m) => multi.receive(m, x, c) ?? x, d); assert.equal(now[512 + 0x31], 7); assert.equal(now[0x31], d[0x31]);
  const p = sample(S, 6), m = S.putPart(d, 1, p); assert.deepEqual([...S.partIn(m, 1).slice(0, 0x18d)], [...p.slice(0, 0x18d)]); assert.equal(m[512 + 0x19e], 90, 'level and octave belong to the multi');
  const k = JSON.parse(JSON.stringify(multi.toCommon(m))); assert.deepEqual([...multi.fromCommon(k, S.initMulti()).data], [...m]);
  const one = multi.fromCommon(JSON.parse(JSON.stringify(summit.objects[0].toCommon(p))), d).data; assert.deepEqual([...S.partIn(one, 0).slice(0, 0x18d)], [...p.slice(0, 0x18d)]); assert.deepEqual([...S.partIn(one, 1)], [...S.partIn(d, 1)]);
});

for (const [def, I] of UNITS) test(`${def === peak ? 'Peak' : 'Summit'}: reading names sends requests only; the edit buffer stays`, async () => {
  const s = def.simulate(), sent = [], held = JSON.stringify([s.state.edit, s.state.multi]);
  const api = { ctx: ctx(), send: () => assert.fail('a name read sends nothing'), request: async (m, match, decode) => { sent.push([...m]); return decode(Uint8Array.from(s.handle([...m]).find((x) => match(x)))); } };
  for (const o of def.objects.filter((x) => ['patch', 'multi'].includes(x.key))) for (const [bank, i] of [[1, 0], [4, 127]]) assert.equal(await o.slots.fetchName(api, bank, i), o.name(await api.request(o.key === 'patch' ? I.M.askStored(bank, i) : I.M.askStoredMulti(bank, i), (raw) => I.kindOf(raw) === (o.key === 'patch' ? 1 : 3), (raw) => raw.slice(14, -1))));
  assert.ok(sent.length && sent.every((m) => m.length < 20 && I.kindOf(m) >= 0x40)); assert.equal(JSON.stringify([s.state.edit, s.state.multi]), held);
});

test('Summit: a Local value without a text (9 in a real unit) is shown as unknown and kept when the settings are stored', () => {
  const global = summit.objects.find((o) => o.key === 'global'), p = global.params.find((x) => x.offset === 0x12), d = S.initGlobal?.() ?? global.init();
  assert.deepEqual(p.dynamic(d), {}); d[0x12] = 9;
  const view = { ...p, ...p.dynamic(d) };
  assert.deepEqual(view.options.map(([v, t]) => [v, t]), [[0, 'Off'], [1, 'On'], [2, 'Seq'], [9, 'Unknown (9)']]); assert.equal(formatParam(view, 9), 'Unknown (9)');
  assert.equal(global.decode(Uint8Array.from(global.sendAll.build(d, ctx()).flat()))[0x12], 9);
});
