// Novation Bass Station II: parameters, messages, live edits, stores, tuning, simulator and translator. The unit's own system
// runs in tests/novation-bass-station-2-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { M, PARAMS, initPatch, initGlobal, kindOf, decodePatch, decodeGlobal, applyControl, patchName, tuningMessages, channelOf } from '../js/devices/defs/novation-bass-station-2.js';
import { ROWS, COARSE, WIDTH_BY, SYNC, defaultPatch } from '../js/devices/defs/novation-bass-station-2-data.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';

const ctx = (o = {}) => ({ deviceId: 0x7f, channel: 2, data: {}, loaded: new Set(), names: {}, ...o });
const [patch, global, tuning, os4] = def.objects;
const param = (key) => PARAMS.find((p) => p.key === key);
const now = (p, d) => ({ ...p, ...(p.dynamic ? p.dynamic(d, ctx()) : {}) });
const edit = (d, key, v, c = ctx()) => { const p = param(key); writeParam(d, p, v); return p.send(v, c, d); };

test('every bit of a patch and of the settings has one parameter; every group and section is listed', () => {
  for (const o of [patch, global]) {
    const seen = new Uint8Array(o.size), keys = new Set();
    for (const p of o.params) {
      const mask = p.bits ? ((1 << p.bits) - 1) << (p.shift ?? 0) : 255;
      assert.equal(seen[p.offset] & mask, 0, p.key); seen[p.offset] |= mask;
      assert.ok(!keys.has(p.key), p.key); keys.add(p.key);
      assert.ok(o.layout.some((l) => l.group === p.group), p.group);
      if (o.sections) assert.ok(o.sections.some((s) => s.key === p.section), p.section);
    }
    if (o === patch) seen.fill(255, 112, 128);
    assert.deepEqual([...seen.keys()].filter((i) => seen[i] !== 255), []);
  }
  assert.equal(new Set(ROWS.map((r) => r[1])).size, ROWS.length); assert.equal(ROWS.length, 98);
  assert.deepEqual([COARSE[0], COARSE[128], COARSE[255], WIDTH_BY[0], WIDTH_BY[63], WIDTH_BY[64], WIDTH_BY[127], SYNC.length], [-120, 0, 120, -90, 0, 0, 90, 36]);
});

test('messages: whole, 7 bits; harmful ones are left out', () => {
  const d = initPatch(); d[0x1f] = 255; d[0x5f] = 0xa5;
  assert.deepEqual(M.patch(d).slice(0, 9), [0xf0, 0, 0x20, 0x29, 0, 0x33, 0, 0, 0]);
  assert.equal(M.patch(d).length, 154); assert.ok(M.patch(d).slice(1, -1).every((x) => x < 128));
  assert.deepEqual([...decodePatch(M.patch(d))], [...d]);
  const s = patch.slots.store(0, 127, ctx(), d);
  assert.deepEqual(s.slice(7, 9), [1, 127]); assert.ok(def.gapAfter(s) >= 100);
  assert.deepEqual(patch.slots.recall(0, 5, ctx()), [[0xc2, 5]]);
  assert.equal(def.fullDump.length, 129);
  // a patch of an older system has no name; an empty memory answers with FF in the place of the name, or without these bytes
  const old = [...M.patch(d).slice(0, 121), 0xf7];
  assert.deepEqual([...decodePatch(old).subarray(0, 98)], [...d.subarray(0, 98)]); assert.equal(patchName(decodePatch(old)), '');
  for (const tail of [Array(16).fill(255), []]) { const e = [...M.askStored(4).slice(0, 7), 1, 4, ...Array(128).fill(127), ...tail, 0xf7]; assert.equal(kindOf(e), 1); assert.deepEqual([...decodePatch(e)], [...defaultPatch()]); }
  const H = [0xf0, 0, 0x20, 0x29, 0, 0x33, 0];
  for (const m of [[...H, 4, 0, ...initGlobal(), 0xf7], [...H, 0x45, 1, 0xf7], [...H, 0x46, 1, 0xf7], [...H.slice(0, 5), 0x71, 0x33, 0, 0xf7], [...H.slice(0, 5), 0x72, 1, 0xf7], [...H.slice(0, 5), 0x74, 1, 2, 0xf7], [...H.slice(0, 5), 0x75, 0xf7]]) assert.ok(def.skipOnSend(m), m.join());
  for (const m of [s, M.patch(d), M.askPatch(), M.askStored(1), M.askGlobal(), M.keepTunings(), M.greeting('abc')]) { assert.equal(def.skipOnSend(m), null); assert.ok(def.recognise(m)); assert.ok(def.describe(m)); }
  assert.equal(global.toSyx, undefined); assert.equal(global.sendAll, undefined);
});

test('live edits: CC, two CC, NRPN, the tuning table; what goes out comes back in the same way', () => {
  const d = initPatch();
  assert.deepEqual(edit(d, 'p20', 9), [[0xb2, 82, 9]]);
  assert.deepEqual(edit(d, 'p1f', 201), [[0xb2, 16, 100], [0xb2, 48, 64]]);
  assert.deepEqual(edit(d, 'p08.0', 3), [[0xb2, 99, 0], [0xb2, 98, 72], [0xb2, 6, 3]]);
  assert.deepEqual(edit(d, 'p15', 129), [[0xb2, 99, 0], [0xb2, 98, 84], [0xb2, 6, 64], [0xb2, 38, 64]]);
  assert.deepEqual(edit(d, 'p5d', 4), [[0xb2, 101, 0], [0xb2, 100, 3], [0xb2, 6, 4]]);
  assert.equal(edit(d, 'p12.2', 1).length, 154); assert.deepEqual(edit(d, 'p3d', 7), [[0xb2, 118, 7]]);
  for (const p of PARAMS.filter((x) => !x.readOnly)) {
    for (const v of [p.options ? p.options.at(-1)[0] : p.max, p.options ? p.options[0][0] : p.min]) {
      const a = Uint8Array.from(d);
      let b = Uint8Array.from(d);
      writeParam(a, p, v);
      const out = p.send(v, ctx(), a);
      for (const m of Array.isArray(out[0]) ? out : [out]) b = patch.receive(m, b, ctx()) ?? b;
      assert.deepEqual([...b], [...a], p.key);
    }
  }
  assert.equal(patch.receive([0xb5, 82, 9], d, ctx()), null, 'another channel'); assert.equal(applyControl(d, { c: 1, v: 3 }), false);
  const g = initGlobal(), c = ctx({ data: { global: g }, loaded: new Set(['global']) }), ch = global.params[0];
  assert.equal(channelOf(c), 0); writeParam(g, ch, 7);
  assert.deepEqual(ch.send(7, c, g), [[0xb0, 99, 64], [0xb0, 98, 4], [0xb0, 6, 7]], 'the new channel goes out on the old one');
  assert.equal(edit(d, 'p20', 9, c)[0][0], 0xb6);
  assert.equal(patch.receive([0xb2, 6, 1], patch.receive([0xb2, 98, 79], patch.receive([0xb2, 99, 0], d, ctx()) ?? d, ctx()) ?? d, ctx())[0x12] & 4, 4, 'the unit sends the number that it does not take');
  const tune = global.params.find((p) => p.key === 'tune'); writeParam(g, tune, 90); assert.deepEqual(tune.send(90, c, g)[2], [0xb6, 6, 26]); writeParam(g, tune, 30); assert.equal(g[1], 64);
  assert.deepEqual(os4.params[0].send(3, ctx()), [[0xb2, 99, 0], [0xb2, 98, 112], [0xb2, 6, 3]]);
});

test('the texts of the values; the third oscillator shows its values only while it is on', () => {
  const d = initPatch(), t = (k, v) => formatParam(now(param(k), d), v);
  assert.deepEqual([t('p0b', 0), t('p0b', 128), t('p0b', 255), t('p0c', 27), t('p0c', 128), t('p0c', 228), t('p09', 0), t('p09', 64), t('p09', 127)], ['-12.0', '0.0', '+12.0', '-100', '0', '+100', '5%', '50%', '95%']);
  assert.deepEqual([t('p54', 0), t('p54', 63), t('p54', 64), t('p54', 127), t('p4d', 0), t('p4d', 255), t('p23', 1), t('p06', 40)], ['-63', '0', '0', '+63', '-127', '+127', '-63', '-24']);
  const third = ['p12.0', 'p13', 'p14', 'p49', 'p4c', 'p50', 'p53'], hid = () => third.map((k) => now(param(k), d).hidden);
  assert.ok(hid().every(Boolean)); assert.equal(now(param('p17.0'), d).hidden, false);
  edit(d, 'p12.2', 1); assert.ok(hid().every((x) => !x)); assert.equal(now(param('p17.0'), d).hidden, true); assert.match(now(param('p15'), d).label, /Oscillator 3/);
  assert.deepEqual([now(param('p32'), d).hidden, now(param('p33'), d).hidden], [false, true]); edit(d, 'p34.0', 1); assert.deepEqual([now(param('p32'), d).hidden, now(param('p33'), d).hidden], [true, false]);
});

test('tuning tables: four messages of 32 keys, one key alone, read back from a file', () => {
  const d = tuning.init(), all = tuningMessages(d);
  assert.equal(all.length, 4); assert.ok(all.every((m) => m.length === 136 && m.length <= 256 && m.slice(1, -1).every((x) => x < 128)));
  d[0] = 5; writeParam(d, tuning.params[1 + 60], (60 << 14) + 8192);
  assert.deepEqual(tuning.params[1 + 60].send(0, ctx(), d), [[0xf0, 0x7f, 0x7f, 8, 2, 5, 1, 60, 60, 64, 0, 0xf7]]);
  const back = tuning.fromSyx(tuningMessages(d));
  assert.equal(back[0], 5); assert.equal(readParam(back, tuning.params[61]), (60 << 14) + 8192);
  assert.equal(def.libraryItems(all).length, 4);
  const c = JSON.parse(JSON.stringify(tuning.toCommon(d))); assert.deepEqual([...tuning.fromCommon(c, tuning.init()).data.slice(1)], [...d.slice(1)]);
  assert.deepEqual(tuning.params[0].options.map(([v]) => v), [1, 2, 3, 4, 5, 6, 7, 8]);
});

test('the simulator answers as the unit does; a store keeps a copy first and can be put back', async () => {
  const s = def.simulate(), put = [], was = Uint8Array.from(s.state.mem[5]), c = ctx();
  assert.equal(patchName(decodePatch(s.handle(M.askStored(9))[0])), patchName(s.state.mem[9]));
  assert.deepEqual([...decodeGlobal(s.handle(M.askGlobal())[0])], [...initGlobal()]);
  for (const m of global.params[0].send(4, c, initGlobal())) s.handle([m[0] & 0xf0, ...m.slice(1)]);
  assert.equal(s.state.global[0], 4); s.handle([0xc3, 9]); assert.deepEqual([...s.state.edit], [...s.state.mem[9]]);
  const api = { ctx: c, g: { entry: { id: 'novation-bass-station-2' }, host: { library: { put: async (x) => { put.push(x); } } }, emit() {}, client: { send: async (m) => { s.handle(m); } } }, toast() {}, confirm: async () => true,
    request: async (m, ok, dec) => { const r = s.handle(m).find(ok); if (!r) throw new Error('no answer'); return dec(r); } };
  const m = M.store(5, initPatch());
  assert.equal(await def.beforeWrite(api, [m]), true); assert.equal(put.length, 1); assert.deepEqual([...decodePatch(put[0].bytes)], [...was]);
  s.handle(m); assert.equal(await patch.slots.stored(api, 0, 5, initPatch()), true);
  await patch.actions[1].run(api); assert.deepEqual([...s.state.mem[5]], [...was]);
  assert.equal(await def.beforeWrite(api, [M.patch(initPatch())]), true); assert.equal(put.length, 1);
});

test('the shared model: a patch comes back exactly, another sound keeps its settings', () => {
  const s = def.simulate();
  for (const i of [0, 7, 40, 111]) { const d = s.state.mem[i], c = JSON.parse(JSON.stringify(patch.toCommon(d))); assert.deepEqual([...patch.fromCommon(c, initPatch()).data], [...d]); }
  const c = { model: 1, kind: 'patch', name: 'Three waves', voice: { mode: 'mono', bendUp: 2, bendDown: 2 }, osc: [{ wave: 'saw', coarse: 0, fine: -5, level: 1 }, { wave: 'square', pulseWidth: 0.4, pwmDepth: 0.3, coarse: 12, fine: 7, level: 0.5 }, { wave: 'triangle', coarse: -17, fine: 3, level: 0.6 }],
    filter: { type: 'hpf', slope: 12, cutoff: 0.5, resonance: 0.2, envDepth: 0.5, lfo2: 0.25, env: { attack: 0, decay: 0.5, sustain: 0.3, release: 0.4 } }, amp: { env: { attack: 0.1, decay: 0.2, sustain: 0.9, release: 0.3 } },
    lfo: [{ wave: 'triangle', rate: 0.6 }, { wave: 'square', rate: 0.3 }], pitch: { lfo1: 0.1 }, velocity: { on: true, depths: { level: 0.5 } }, effects: { distortion: { level: 0.4 } } };
  const { data, report } = patch.fromCommon(c, initPatch());
  assert.equal(patchName(data), 'Three waves'); assert.equal(report.dropped.length, 0, report.dropped.join());
  const b = patch.toCommon(data);
  assert.deepEqual([b.voice.mode, b.osc.map((o) => o.wave), b.osc.map((o) => o.coarse), b.osc.map((o) => o.fine), b.filter.type, b.filter.slope, b.lfo.map((x) => x.wave)], ['mono', ['saw', 'square', 'triangle'], [0, 12, -17], [-5, 7, 3], 'hpf', 12, ['triangle', 'square']]);
  for (const [x, y] of [[b.osc[1].pulseWidth, 0.4], [b.osc[1].pwmDepth, 0.3], [b.filter.cutoff, 0.5], [b.filter.lfo2, 0.25], [b.filter.envDepth, 0.5], [b.pitch.lfo1, 0.1], [b.velocity.depths.level, 0.5], [b.effects.distortion.level, 0.4]]) assert.ok(Math.abs(x - y) < 0.025, `${x} ${y}`);
});
