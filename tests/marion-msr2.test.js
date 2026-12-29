// The MSR-2 editor by itself: messages, settings, translator, demo unit, files. Against the unit's programs: marion-msr2-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../js/devices/defs/marion-msr2-data.js';
import def, { _test as E, selectSuper } from '../js/devices/defs/marion-msr2.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

const ctx = { deviceId: 127, channel: 0, data: {}, names: {} }, { KIND, FRAME_KIND } = D;
const noise = (n, seed = 7) => Uint8Array.from({ length: n }, () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 16 & 255);
/** The demo unit as the editor's api. */
function demo() {
  const sim = def.simulate(), put = (l) => (Array.isArray(l?.[0]) || l?.[0] instanceof Uint8Array ? l : [l]).flatMap((b) => sim.handle(Uint8Array.from(b)) ?? []);
  return { sim, st: sim.state, put, api: { ctx, send: put, request: async (b, match, decode) => { const r = put(b).find((m) => match(m)); assert.ok(r, 'an answer'); return decode(r); } } };
}

test('messages: the bytes as the unit has them, both ways', () => {
  assert.deepEqual(D.single({ deviceId: 0 }, 12, -1), [0xf0, 0, 0, 0x59, 1, 1, 0, 3, 7, 0, 12, 0x7f, 0x7f, 0xf7]); assert.deepEqual(D.ask(ctx, KIND.preset, D.EDIT), [0xf0, 0, 0, 0x59, 1, 1, 0x7f, 4, 1, 0x7f, 0x7f, 0xf7]);
  for (const [kind, n, size] of [[KIND.preset, 199, D.PRESET], [KIND.layer, 499, D.LAYER], [KIND.system, 0, D.SYSTEM], [KIND.tuning, 3, 256], [KIND.map, 0, 256], [KIND.curve, 0, 128]]) { const d = noise(size), m = D.write(ctx, kind, n, d); assert.ok(m.slice(1, -1).every((b) => b < 128)); assert.deepEqual(D.dataOf(m, kind), d); assert.equal(D.dataOf(m.slice(0, -9), kind), null); assert.equal(D.parse(m).n, kind === KIND.system ? null : n); }
  const s = noise(D.SUPER); assert.deepEqual(D.frameData(D.frameWrite(FRAME_KIND.super, 7, s), FRAME_KIND.super), s); assert.equal(D.frameData(D.write(ctx, 2, 7, s), FRAME_KIND.super), null);
  assert.equal(D.parse(D.single(ctx, 200, -99)).value, -99); assert.equal(D.isOwn([0xf0, 0x59, 1, 3, 1, 0, 0, 0, 0, 0xf7]), false);
});

test('every setting has bits of its own, and all its values come back', () => {
  for (const [params, make] of [[D.PRESET_PARAMS, D.initPreset], [D.LAYER_PARAMS, D.initLayer], [D.SYSTEM_PARAMS, D.initSystem], [D.MAP_PARAMS, D.initMap], [D.TUNING_PARAMS, D.initTuning], [D.CURVE_PARAMS, D.initCurve], [D.SUPER_PARAMS, D.initSuper], [D.SETUP_PARAMS, D.initSetup]]) {
    assert.equal(new Set(params.map((p) => p.key)).size, params.length); const start = make();
    for (const p of params) {
      const { min, max } = paramRange(p); assert.ok(readParam(start, p) >= min && readParam(start, p) <= max, `${p.key} at the start`);
      for (const v of [min, max]) { const d = make(); writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key); writeParam(d, p, readParam(start, p)); assert.deepEqual(d, start, p.key); }
    }
  }
  const used = new Set(D.PRESET_PARAMS.map((p) => p.offset)), spare = Array.from({ length: D.PRESET }, (_, i) => i).filter((i) => i > 11 && !used.has(i)).map((i) => i.toString(16));
  assert.equal(spare.join(' '), '13 14 15 1a 1d 1e 1f 2a 2f 30 31 32 33 34 49 4a 4b 55 56 57 61 62 63 6b 6e 6f 77 7a 7b 9c a2 a3'.replace(' 1a', ''), 'bytes that the voices never read, and the line that the display shows');
});

test('each change of a page does the same in the demo unit', () => {
  const { st, put } = demo();
  for (const [obj, params, get] of [[E.preset, D.PRESET_PARAMS, () => st.edit], [E.layer, D.LAYER_PARAMS, () => st.layer], [E.system, D.SYSTEM_PARAMS, () => st.system], [E.map, D.MAP_PARAMS, () => st.maps[0]], [E.tuning, D.TUNING_PARAMS, () => st.tunings[0]], [E.curve, D.CURVE_PARAMS, () => st.curve], [E.setup, D.SETUP_PARAMS, () => st.setup]]) {
    const d = Uint8Array.from(get());
    for (const p of params) { const { min, max } = paramRange(p); if (p.key === 's180') continue; for (const v of [min, max]) { writeParam(d, p, v); put(obj.sendParam(p, v, d, ctx)); assert.equal(readParam(get(), p), v, `${obj.key} ${p.key}`); } }
    if (obj !== E.system) assert.deepEqual(get(), d, obj.key);
  }
});

test('read, store and select in the demo unit', async () => {
  const { st, put, api } = demo(), A = D.initPreset('Mine');
  put(E.preset.slots.store('ram', 9, ctx, A)); put(E.preset.slots.recall('ram', 9, ctx)); assert.deepEqual(await E.preset.fetch(api), A); assert.deepEqual(await E.preset.slots.fetch(api, 'ram', 9), A); assert.equal(await E.preset.slots.fetchName(api, 'ram', 9), 'Mine');
  put(E.preset.nameField.send(D.putName(Uint8Array.from(A), 'Minor'), ctx, A)); assert.equal(D.nameOf(st.edit), 'Minor'); assert.equal(D.nameOf(st.presets[9]), 'Mine');
  put(E.preset.sendAll.build(D.initPreset('Heard'), ctx)); assert.equal(D.nameOf(st.edit), 'Heard'); assert.equal(D.nameOf(st.presets[9]), 'Mine');
  const L = D.initLayer('Lay'); put(E.layer.sendAll.build(L, ctx)); assert.deepEqual(st.layer, L); assert.notDeepEqual(st.layers[0], L); put(E.layer.slots.store('layer', 3, ctx, L)); assert.deepEqual(await E.layer.slots.fetch(api, 'layer', 3), L);
  put(E.layer.slots.recall('layer', 3, ctx)); assert.equal(readParam(st.system, D.SYSTEM_PARAMS.find((p) => p.key === 'c0prog')), 403);
  const S = D.fill(D.initSuper('Sup'), D.SUPER_PARAMS, { m0c2: 44, mix1: 3 }); put(E.superpatch.slots.store('super', 6, ctx, S)); assert.deepEqual(await E.superpatch.fetch(api), S); assert.equal(st.setup[0x11], 3); assert.equal(await E.setup.fetch(api).then((d) => d[0x11]), 3);
  assert.deepEqual(selectSuper({ data: { setup: D.fill(D.initSetup(), D.SETUP_PARAMS, { f38: 4, f29: 90 }) } }, 8), [[0xb4, 90, 8]]); assert.deepEqual(selectSuper({ data: { setup: D.fill(D.initSetup(), D.SETUP_PARAMS, { f29: -1 }) } }, 8), [[0xf3, 8]]);
});

test('nothing goes over the ROM, and no function that is closed is ever sent', () => {
  assert.equal(E.preset.slots.writable('rom'), false); assert.match(def.skipOnSend(D.write(ctx, KIND.preset, 200, D.initPreset())), /ROM/); assert.match(def.skipOnSend(D.write(ctx, KIND.layer, -1, D.initLayer())), /Layer page/); assert.equal(def.skipOnSend(D.write(ctx, KIND.preset, 199, D.initPreset())), null);
  const all = [...def.fullDump.map((s) => s.bytes(ctx)), ...def.requests.map((r) => r.bytes(ctx)), ...E.preset.sendAll.build(D.initPreset(), ctx), ...E.layer.sendAll.build(D.initLayer(), ctx), ...E.system.sendAll.build(D.initSystem(), ctx)].map((m) => D.parse(m));
  for (const m of all) if (m.cmd === D.CMD.command) assert.ok([5, 0x1f].includes(m.kind)); for (const list of [D.PRESET_PARAMS, D.LAYER_PARAMS, D.SYSTEM_PARAMS]) for (const p of list) assert.ok(p.num < 181 && p.num > 11, p.key);
});

test('the complete dump of the demo unit, and its files', () => {
  const { put } = demo(), msgs = def.fullDump.flatMap((s) => { const r = put(s.bytes(ctx)).filter((m) => s.accept(m)); assert.equal(r.length, 1, s.label); assert.ok(s.entry); return r; }); assert.equal(msgs.length, 200 + 100 + 4 + 4 + 2 + 50 + 1);
  const items = def.libraryItems(msgs); assert.equal(items.length, msgs.length); assert.deepEqual(new Set(items.map((i) => i.object)), new Set(def.objects.map((o) => o.key))); assert.equal(items[0].name, 'Demo Brass 1');
  for (const o of def.objects) { const d = o.init(), back = o.fromSyx([o.toSyx(d, ctx)]); assert.deepEqual(back, d, o.key); assert.ok(def.recognise(o.toSyx(d, ctx))); }
  const other = demo(); other.put(msgs); assert.deepEqual(other.st.presets.slice(0, 200), demo().st.presets.slice(0, 200));
  for (const m of [...msgs.slice(0, 3), D.single(ctx, 114, 5), D.follow(ctx), D.program(ctx, 3, 7), D.frameSingle(16, 5)]) assert.doesNotMatch(def.describe(Uint8Array.from(m)), /undefined|null|NaN/);
  assert.equal(def.describe(D.single(ctx, 14, 2)), 'MSR-2: setting HRO 1, Wave = 2');
});

test('translators: their own data exactly, other sounds in range', () => {
  const p = noise(D.PRESET); assert.deepEqual(E.preset.fromCommon(E.preset.toCommon(p), D.initPreset()).data, p); const l = D.initLayer('L'); l[36] = 60; assert.deepEqual(E.layer.fromCommon(E.layer.toCommon(l), D.initLayer()).data, l);
  const d = D.fill(D.initPreset('Same'), D.PRESET_PARAMS, { p19: 7, p20: 12, p29: 44, p31: 33, p32: -20, p17: 9, p24: 9, p73: 4, p26: 30, m0src: 4, m0dst: 8, m0amt: 21 }), c = E.preset.toCommon(d); delete c.extra;
  const { data, report } = E.preset.fromCommon(c, D.initPreset()), get = (x, k) => readParam(x, D.PRESET_PARAMS.find((q) => q.key === k)); assert.ok(report.mapped.length > 10);
  for (const k of ['p12', 'p14', 'p19', 'p20', 'p21', 'p26', 'p29', 'p31', 'p32', 'p17', 'p24', 'p36', 'p37', 'p38', 'p39', 'p53', 'p54', 'p55', 'p56', 'p73', 'p74', 'p83', 'p111', 'm0src', 'm0dst', 'm0amt']) assert.equal(get(data, k), get(d, k), k);
  assert.equal(D.nameOf(data), 'Same');
  const odd = E.preset.fromCommon({ osc: [{ wave: 'supersaw' }, { wave: 'square', coarse: 'wide+' }, { wave: 'noise', level: 0.5 }, { wave: 'sine' }], voice: { mode: 'unison' }, filter: { type: 'bpf', cutoff: 2 }, pitch: { envDepth: 1, env: { attack: 0, decay: 1 }, lfo2: 1 }, amp: { lfo1: 1, lfo2: 1 }, mix: { ring: 1 }, effects: { delay: { level: 1 } } }, D.initPreset());
  for (const q of D.PRESET_PARAMS) { const { min, max } = paramRange(q), v = readParam(odd.data, q); assert.ok(v >= min && v <= max, q.key); } assert.ok(odd.report.dropped.length >= 3);
  const perf = E.layer.fromCommon({ kind: 'performance', keyMode: 'split', splitPoint: 60, parts: [{ level: 1, transpose: 12 }, { level: 0.5, pan: 1, transpose: -7 }] }, D.initLayer()).data, at = (k) => readParam(perf, D.LAYER_PARAMS.find((q) => q.key === k));
  assert.deepEqual(['e0n134', 'e1n133', 'e0n142', 'e1n141', 'e1n140', 'e2n135'].map(at), [59, 60, 1, -7, 127, -1]);
});
