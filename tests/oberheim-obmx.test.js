// The OB-Mx editor by itself: messages, settings, translator, demo unit, files. Against the unit's programs: oberheim-obmx-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../js/devices/defs/oberheim-obmx-data.js';
import def, { _test as E } from '../js/devices/defs/oberheim-obmx.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';

const ctx = { channel: 0, data: {}, names: {} }, by = (params, k) => params.find((p) => p.key === k);
/** The demo unit as the editor's api: what it sends arrives at once. */
function demo(answer = null) {
  const sim = def.simulate(), subs = new Set(), sent = [], tr = { on: (_e, f) => { subs.add(f); return () => subs.delete(f); }, sim: { dump: (...a) => (answer ?? sim.dump)(...a) }, _reply: (m) => queueMicrotask(() => [...subs].forEach((f) => f(Uint8Array.from(m)))) };
  const g = { transport: tr, connected: true, ctx: { ...ctx, names: {} }, setSlotName: (o, b, i, n) => (g.ctx.names[o] ??= new Map()).set(`${b}:${i}`, n) }, put = (l) => { for (const m of l ?? []) { sent.push(m); sim.handle(Uint8Array.from(m)); } };
  return { sim, st: sim.state, g, put, sent, subs, api: { g, ctx: g.ctx, data: null, send: put, confirm: async () => true, toast() {} } };
}

test('messages: blocks both ways, damaged ones refused', () => {
  const d = D.fill(D.initInstrument('Bytes'), D.INSTRUMENT_PARAMS, { m11src: 19, m11amt: 127, m11dst: 65 }), m = D.wrap(...D.instrumentBlocks(5, d));
  assert.equal(m.length, 183); assert.deepEqual(m.slice(0, 8), [0xf0, 0x10, 0x0a, 0x0b, 0, 0x1b, 5, 66]); assert.ok(m.slice(1, -1).every((b) => b < 128)); assert.deepEqual(D.collect([m]).instrument.get(5), d);
  const mu = D.fill(D.initMulti('Many'), D.MULTI_PARAMS, { c2prog: 200, c5bend: 3, user: 1, v0: 5, v11: 0 }); assert.deepEqual(D.collect([D.wrap(...D.multiBlocks(127, mu))]).multi.get(127), mu); assert.equal(D.wrap(...D.multiBlocks(0, mu)).length, 122);
  assert.equal(D.parse(m.slice(0, -2)), null); assert.equal(D.parse([...m.slice(0, 40), ...m.slice(41)]), null); assert.equal(D.isOwn([0xf0, 0x10, 0x06, 0x0b, 0, 1, 0, 0, 0xf7]), false); assert.equal(D.isOwn([0xf0, 0x10, 0x0a, 0x01, 0, 1, 0, 0, 0xf7]), false); assert.match(def.describe(m.slice(0, -2)), /damaged/);
  assert.deepEqual(D.globalBlock(1, 200), [15, 0, 3, 1, 1, 72]);
});

test('every setting has bits of its own, and all its values come back with a text', () => {
  for (const [params, make] of [[D.INSTRUMENT_PARAMS, D.initInstrument], [D.MULTI_PARAMS, D.initMulti], [D.TUNING_PARAMS, D.equalTuning], [D.GLOBAL_PARAMS, D.initGlobals]]) {
    assert.equal(new Set(params.map((p) => p.key)).size, params.length); const start = make();
    for (const p of params) {
      const { min, max } = paramRange(p); assert.ok(readParam(start, p) >= min && readParam(start, p) <= max, `${p.key} at the start`);
      for (const v of p.options ? p.options.map(([x]) => x) : [min, max]) { const d = make(); writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key); assert.doesNotMatch(String(formatParam(p, v)), /undefined|NaN/); writeParam(d, p, readParam(start, p)); assert.deepEqual(d, start, p.key); }
    }
  }
  const spare = (params, from, to) => { const u = new Set(params.map((p) => p.offset)); return Array.from({ length: to - from }, (_, i) => from + i).filter((i) => !u.has(i)); };
  assert.deepEqual(spare(D.INSTRUMENT_PARAMS, 0x1a, 0x77), []); assert.deepEqual(spare(D.GLOBAL_PARAMS, 0, D.GLOBALS), [7]); assert.deepEqual(spare(D.MULTI_PARAMS, 0x1a, 0x63), []);
  assert.equal(D.TIMES.length, 122); assert.deepEqual(['C4 +28', 'C4', '60.50', 'A#3 +97', 'x', '200'].map(D.pitchValue).map((v) => (v >= 0 ? D.pitchText(v) : 'no')), ['C4 +28', 'C4', 'C4 +50', 'A#3 +97', 'no', 'no']);
  for (let v = 0; v < 4096; v++) assert.equal(D.pitchValue(D.pitchText(v)), v);
});

test('nothing is stored before the person says so; Edit live then stores each change', async () => {
  const { st, put, api, g, sent } = demo(), d = D.initInstrument('Mine'), cut = by(E.instrument.params, 'p23'); api.data = d; E.work.instrument = 9;
  assert.equal(E.instrument.notLive, true); assert.equal(E.instrument.sendParam(cut, 3, d, ctx), null); assert.equal(E.instrument.nameField.send(d), null); assert.equal(E.multi.notLive, true);
  await E.instrument.actions[0].run({ ...api, confirm: async (_t, text) => { assert.match(text, /instrument 10.*replaced/); return false; } }); assert.equal(sent.length, 0); assert.equal(E.instrument.notLive, true);
  await E.instrument.actions[0].run(api); assert.equal(E.instrument.notLive, false); assert.equal(D.nameOf(st.instrument[9]), 'Mine'); assert.equal(st.globals[1], 9); assert.match(E.instrument.warning(), /instrument 10/);
  for (const p of E.instrument.params) for (const v of [paramRange(p).min, paramRange(p).max]) { writeParam(d, p, v); put(E.instrument.sendParam(p, v, d, ctx)); assert.equal(readParam(st.instrument[9], p), v, p.key); } put(E.instrument.nameField.send(D.putName(d, 'Other'))); assert.deepEqual(st.instrument[9], d);
  E.instrument.target.set(3); assert.equal(E.instrument.notLive, true, 'another number stops it'); await E.instrument.actions[0].run(api); g.transport = {}; assert.equal(E.instrument.notLive, true, 'another connection stops it'); E.live.instrument = null;
  const m = D.initMulti('Six'); api.data = m; g.transport = demo().g.transport; E.work.multi = 2; await E.multi.actions[0].run(api); for (const p of E.multi.params) for (const v of [paramRange(p).min, paramRange(p).max]) { writeParam(m, p, v); put(E.multi.sendParam(p, v, m, ctx)); assert.equal(readParam(st.multi[2], p), v, p.key); } assert.equal(st.globals[0], 1); E.live.multi = null;
});

test('reading waits for the Send page of the unit; storing and selecting', async () => {
  const { st, put, api, g, subs } = demo(); Object.assign(E.unit, { tr: null, got: null }); const i = E.instrument.slots;
  assert.deepEqual(await i.fetch(api, 'user', 4), st.instrument[4]); assert.equal(E.work.instrument, 4); assert.equal(g.ctx.names.instrument.get('user:4'), D.nameOf(st.instrument[4])); assert.equal(subs.size, 0);
  const A = D.initInstrument('Stored'); put(i.store('user', 20, ctx, A)); assert.deepEqual(st.instrument[20], A); assert.equal(st.globals[1], 20); g.transport.sim.dump = () => assert.fail('it is known already'); assert.deepEqual(await i.fetch(api, 'user', 20), A);
  await assert.rejects(i.fetch(api, 'rom', 3), /ROM/); assert.equal(i.writable('rom'), false); put(i.recall('rom', 3)); assert.equal(st.globals[1], 131); put(E.multi.slots.recall('user', 7)); assert.deepEqual([st.globals[0], st.globals[5]], [1, 7]);
  const other = demo(() => [D.wrap(D.tuningBlock(0, D.equalTuning()))]); await assert.rejects(i.fetch(other.api, 'user', 1), /something else.*Instr:2/);
  const more = demo(); E.work.tuning = 5; assert.deepEqual(await E.tuning.fetch(more.api), more.st.tuning[5]); assert.deepEqual(await E.settings.fetch(more.api), more.st.globals); await assert.rejects(E.settings.fetch({ g: {} }), /No MIDI input/);
});

test('SysEx is never switched off, and the pauses of the unit are kept', () => {
  const { st, put } = demo(), g = D.initGlobals(); g[7] = 0; g[13] = 5; put(E.settings.sendAll.build(g)); assert.equal(st.globals[7], 1); assert.equal(st.globals[13], 5); assert.ok(D.GLOBAL_PARAMS.every((p) => p.offset !== 7)); assert.equal(D.collect([E.settings.toSyx(g)]).globals.get(7), 1);
  for (const p of D.GLOBAL_PARAMS) { const { min, max } = paramRange(p); for (const v of [min, max]) { put(E.settings.sendParam(p, v)); assert.equal(st.globals[p.offset], v); } }
  assert.equal(def.gapAfter(D.wrap(D.globalBlock(1, 1))), 400); assert.equal(def.gapAfter(D.wrap(D.paramBlock(1, D.initInstrument()))), 300); assert.equal(def.gapAfter([0x90, 60, 1]), 0);
  assert.ok([...E.instrument.slots.recall('user', 1), ...E.instrument.sendAll.build(D.initInstrument())].every((m) => m[0] === 0xf0), 'no program change next to SysEx');
});

test('a dump of everything as files', () => {
  const { sim, st } = demo(), all = D.wrap(...['multi', 'instrument'].flatMap((k) => sim.dump(k, 0, 128)[0].slice(3, -1)), ...st.tuning.map((d, i) => D.tuningBlock(i, d)), D.tuningBlock(12, D.equalTuning('ROM')), ...Array.from(st.globals, (v, i) => D.globalBlock(i, v)));
  const items = def.libraryItems([all]); assert.equal(items.length, 128 + 128 + 9 + 1); assert.deepEqual(new Set(items.map((i) => i.object)), new Set(def.objects.map((o) => o.key))); assert.deepEqual(items[7].data, st.instrument[7]); assert.deepEqual(items[7].msgs.map((m) => D.collect([m]).instrument.get(7)), [st.instrument[7]]);
  for (const o of def.objects) { const d = o.init(), raw = o.toSyx(d); assert.deepEqual(o.fromSyx([raw]), d, o.key); assert.ok(def.recognise(raw)); assert.doesNotMatch(def.describe(raw), /undefined|null|NaN/); assert.match(def.sendQuestion([raw]), /replaces/); }
  assert.match(def.sendQuestion([all]), /instruments 1 to 128, multis 1 to 128/); assert.equal(def.describe(D.wrap(D.globalBlock(15, 41))), 'OB-Mx: global setting Tune A'); assert.equal(def.sendQuestion([[0xf0, 0x41, 1, 2, 3, 4, 5, 6, 0xf7]]), null);
});

test('translators: their own data exactly, other sounds in range', () => {
  const d = D.fill(D.initInstrument('Same'), D.INSTRUMENT_PARAMS, { p10: 71, p11: 72, p23: 80, p24: 33, p25: 90, p18: 70, p8: 70, p20: 127, p21: 90, p22: 20, p52: 9, p54: 50, p56: 40, p58: 30, p79: 12, p81: 77, p83: 99, p85: 20, p86: 100, p36: 3, p37: 60, p40: 2, p92: 101, m0src: 13, m0dst: 32, m0amt: 90 }), c = E.instrument.toCommon(d);
  assert.deepEqual(E.instrument.fromCommon(c, D.initInstrument()).data, d); delete c.extra; const { data, report } = E.instrument.fromCommon(c, D.initInstrument()); assert.ok(report.mapped.length > 10); assert.equal(D.nameOf(data), 'Same');
  for (const k of ['p0', 'p10', 'p11', 'p5b0', 'p5b2', 'p15b2', 'p23', 'p24', 'p25', 'p27', 'p18', 'p8', 'p20', 'p21', 'p22', 'p52', 'p54', 'p56', 'p79', 'p81', 'p83', 'p36', 'p37', 'p40', 'p92', 'm0src', 'm0dst', 'm0amt']) assert.equal(readParam(data, by(D.INSTRUMENT_PARAMS, k)), readParam(d, by(D.INSTRUMENT_PARAMS, k)), k);
  for (const x of [{ filter: { type: 'bpf', cutoff: 0.5, resonance: 0.4 }, want: ['p31', 64, 'p88', 127, 'p90', 0] }, { filter: { type: 'lpf', slope: 12, cutoff: 1 }, want: ['p31', 127, 'p87', 127, 'p90', 0] }, { filter: { type: 'lpf', slope: 24, cutoff: 0 }, want: ['p23', 0, 'p87', 0, 'p90', 127] }]) { const r = E.instrument.fromCommon({ osc: [{ wave: 'saw' }], filter: x.filter }, D.initInstrument()).data; for (let i = 0; i < 6; i += 2) assert.equal(readParam(r, by(D.INSTRUMENT_PARAMS, x.want[i])), x.want[i + 1], x.want[i]); }
  const odd = E.instrument.fromCommon({ osc: [{ wave: 'supersaw' }, { wave: 'square', coarse: 'wide+' }, { wave: 'noise', level: 0.5 }, { wave: 'sine', coarse: 5 }], voice: { mode: 'unison' }, filter: { type: 'hpf', cutoff: 2, lfo1: 1 }, pitch: { envDepth: 1, env: { attack: 0, decay: 1 }, lfo2: 1 }, amp: { lfo1: 1, lfo2: 1, env: { attack: 2, decay: -1, sustain: 1, release: 9 } }, mix: { ring: 1 }, effects: { delay: { level: 1 } } }, D.initInstrument());
  for (const q of D.INSTRUMENT_PARAMS) { const { min, max } = paramRange(q), v = readParam(odd.data, q); assert.ok(v >= min && v <= max, q.key); } assert.ok(odd.report.dropped.length >= 4);
  const mu = D.fill(D.initMulti('M'), D.MULTI_PARAMS, { c3prog: 222 }); assert.deepEqual(E.multi.fromCommon(E.multi.toCommon(mu), D.initMulti()).data, mu);
  const perf = E.multi.fromCommon({ kind: 'performance', keyMode: 'split', splitPoint: 60, parts: [{ level: 1, transpose: 12, channel: 2 }, { level: 0.5, pan: 1, transpose: -7 }] }, D.initMulti()).data; assert.deepEqual(['c0high', 'c1low', 'c0tr', 'c1tr', 'c0ch', 'c1pan', 'c2on', 'c1on'].map((k) => readParam(perf, by(D.MULTI_PARAMS, k))), [59, 60, 76, 57, 2, 112, 0, 1]);
});
