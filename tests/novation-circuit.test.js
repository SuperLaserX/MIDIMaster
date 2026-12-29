// Novation Circuit and Circuit Tracks: the patch layout and the numbers of the guides, messages, the demo unit, storing, translator.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import circuit from '../js/devices/defs/novation-circuit.js';
import tracks from '../js/devices/defs/novation-circuit-tracks.js';
import { PARAMS, initPatch, patchName } from '../js/devices/defs/novation-circuit-common.js';
import { ROWS, RESERVED, PSIZE, projectRows, drumRows } from '../js/devices/defs/novation-circuit-data.js';
import { liveTable, listener, messages } from '../js/devices/defs/cc-live.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

const DEFS = [circuit, tracks], ctx = (settings = {}) => ({ channel: 5, settings });
let seed = 11;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const random = () => { const d = initPatch(); for (const p of PARAMS) { const { min, max } = paramRange(p); writeParam(d, p, min + rnd(max - min + 1)); } return d; };
const obj = (def, key) => def.objects.find((o) => o.key === key);

test('the patch: every byte once, all laid out, the init values of the guide', () => {
  const bits = new Uint8Array(PSIZE);
  for (const p of PARAMS) { const m = p.bits ? ((1 << p.bits) - 1) << p.shift : 255; assert.equal(bits[p.offset] & m, 0, p.key); bits[p.offset] |= m; }
  for (const b of RESERVED) { assert.equal(bits[b], 0); bits[b] = 255; }
  for (let b = 0; b < PSIZE; b++) assert.equal(bits[b], b < 16 ? 0 : b === 91 || b === 99 ? 63 : 255, String(b));
  const groups = new Set(obj(circuit, 'synth1').layout.map((l) => l.group)), sections = new Set(obj(circuit, 'synth1').sections.map((s) => s.key));
  for (const p of obj(circuit, 'synth1').params) assert.ok(groups.has(p.group) && sections.has(p.section), p.key);
  const d = initPatch();
  assert.deepEqual([32, 34, 36, 37, 38, 44, 54, 63, 64, 65, 69, 71, 73, 79, 80, 89, 109, 117, 119, 121, 126, 207, 208, 338, 339].map((b) => d[b]), [2, 64, 2, 127, 64, 76, 127, 1, 127, 127, 64, 90, 40, 0, 10, 68, 125, 100, 20, 74, 64, 127, 64, 127, 64]);
  assert.equal(patchName(d), 'Init');
});

const CSV = 're/docs_found/Novation/Circuit/midi-guide.csv';
test('numbers and ranges are the published ones', { skip: !fs.existsSync(CSV) }, () => {
  let n = 0;
  for (const line of fs.readFileSync(CSV, 'utf8').split(/\r?\n/)) {
    const m = /^Novation,Circuit,[^,]*,([^,]*),sysex patch address: (\d+),(\d*),,(\d*),(\d*),,(\d*),(\d*),(\d*),(\d*),/.exec(line);
    if (!m) continue;
    const [, name, at, cc, lo, hi, a, b, nlo, nhi] = m, all = PARAMS.filter((p) => p.offset === Number(at));
    assert.ok(all.length, name);
    if (all.length > 1) { const got = all.some((p) => (p.where.flag !== undefined ? Number(b) === 122 && Number(nlo) === p.where.flag : Number(b) === 123 && Number(nlo) === p.where.fade)); assert.ok(got, name); n++; continue; }
    const p = all[0], { min, max } = paramRange(p);
    assert.deepEqual(cc !== '' ? [p.where.cc, min, max] : [...p.where.nrpn, min, max], cc !== '' ? [Number(cc), Number(lo), Number(hi)] : [Number(a), Number(b), Number(nlo), Number(nhi)], name);
    n++;
  }
  assert.ok(n > 280, String(n));
});

test('each value alone reaches the synth it is for; the demo unit holds what the page shows', () => {
  for (const def of DEFS) for (const part of [0, 1]) {
    const unit = def.simulate(), o = obj(def, `synth${part + 1}`), want = random(), start = Uint8Array.from(unit.state.edit[1 - part]);
    const d = Uint8Array.from(unit.state.edit[part]);
    for (const p of o.params) { if (p.readOnly) continue; const v = readParam(want, p); writeParam(d, p, v); const out = p.send(v, ctx(), d); for (const m of out[0]?.length ? out : [out]) unit.handle(m); }
    assert.deepEqual(unit.state.edit[part], d); assert.deepEqual(unit.state.edit[1 - part], start);
  }
  const p = obj(circuit, 'synth2').params;
  assert.deepEqual(p.find((x) => x.key === 'p64').send(9, ctx()), [[0xb1, 74, 9]]);
  assert.deepEqual(p.find((x) => x.key === 'p91.1').send(1, ctx()), [[0xb1, 99, 0], [0xb1, 98, 122], [0xb1, 6, 15]]);
  assert.deepEqual(p.find((x) => x.key === 'p99.4').send(2, ctx()), [[0xb1, 99, 0], [0xb1, 98, 123], [0xb1, 6, 6]]);
  assert.equal(p.find((x) => x.key === 'p16').send(3, ctx(), initPatch()).length, 350);
});

test('messages of the guide: both products, replace, store, ask', () => {
  for (const [def, product] of [[circuit, 0x60], [tracks, 0x64]]) {
    const { M, kindOf } = def._test, d = random();
    assert.deepEqual(M.ask(1), [0xf0, 0, 0x20, 0x29, 1, product, 0x40, 1, 0xf7]);
    assert.equal(M.patch(0, d).length, 350); assert.deepEqual(M.store(63, d).slice(0, 9), [0xf0, 0, 0x20, 0x29, 1, product, 1, 63, 0]);
    assert.equal(kindOf(M.store(1, d)), 1); assert.equal(kindOf([...M.patch(0, d).slice(0, -2), 0xf7]), null);
    assert.ok(def.recognise(M.patch(1, d))); assert.ok(!def.recognise((def === circuit ? tracks : circuit)._test.M.patch(1, d)));
    assert.ok(def.skipOnSend([0xf0, 0, 0x20, 0x29, 1, product, 0x71, 0xf7])); assert.equal(def.skipOnSend(M.store(1, d)), null);
    assert.ok(M.patch(0, new Uint8Array(PSIZE).fill(255)).slice(1, -1).every((b) => b < 128));
  }
});

test('channels: fixed on the Circuit, those of Setup View on the Tracks', async () => {
  const own = ctx({ circuit: { synth1: 3, synth2: 4, drums: 8 } }), ch = (def, key, i = 0) => obj(def, key).params[i].send(1, own)[0][0] & 15;
  assert.deepEqual([ch(circuit, 'synth1'), ch(circuit, 'synth2'), ch(circuit, 'drums'), ch(circuit, 'project')], [0, 1, 9, 15]);
  assert.deepEqual([ch(tracks, 'synth1'), ch(tracks, 'synth2'), ch(tracks, 'drums'), ch(tracks, 'project')], [3, 4, 8, 15]);
  assert.deepEqual(obj(tracks, 'synth2').slots.recall(0, 7, own), [[0xc4, 7]]);
  let saved; const act = obj(tracks, 'synth1').actions.find((a) => a.label === 'MIDI channels');
  await act.run({ ctx: ctx(), form: async () => ({ synth1: '2', synth2: '99', drums: 'x' }), g: { host: { device: { update: (x) => { saved = x; } } } } });
  assert.deepEqual(saved, { circuit: { synth1: 2, synth2: 14, drums: 0 } });
  assert.ok(!obj(circuit, 'synth1').actions.some((a) => a.label === 'MIDI channels'));
});

test('drums, effects and mixer: no controller twice on a channel, the page and the demo unit agree', () => {
  for (const def of DEFS) {
    const isTracks = def === tracks, seen = new Set();
    for (const r of projectRows(isTracks)) { const k = r.cc ?? r.nrpn.join(':'); assert.ok(!seen.has(k), String(k)); seen.add(k); }
    assert.equal(new Set(drumRows(() => 9).map((r) => r.cc)).size, 28);
    for (const [key, part] of [['drums', 'drums'], ['project', 'project']]) {
      const unit = def.simulate(), o = obj(def, key), d = o.init();
      for (const p of o.params) { const { min, max } = paramRange(p); writeParam(d, p, min + rnd(max - min + 1)); }
      for (const m of o.sendAll.build(d, ctx())) unit.handle(m);
      assert.deepEqual(unit.state[part], d, key);
      let back = o.init(); for (const m of o.sendAll.build(d, ctx())) back = o.receive(m, back, ctx()) ?? back;
      assert.deepEqual(back, d);
    }
  }
  assert.equal(obj(tracks, 'project').params.length - obj(circuit, 'project').params.length, 8);
  assert.deepEqual(obj(circuit, 'project').params.find((p) => p.key === 'side1.depth').send(5).map((m) => m.slice(1)), [[99, 2], [98, 69], [6, 5], [99, 1], [98, 69], [6, 5]]);
});

test('controls of the unit show on the page; other channels do not', () => {
  const o = obj(circuit, 'synth1'), d = initPatch();
  assert.equal(o.receive([0xb0, 74, 33], d, ctx())[64], 33); assert.equal(o.receive([0xb1, 74, 33], d, ctx()), null); assert.equal(o.receive([0x90, 60, 1], d, ctx()), null);
  assert.equal(o.receive([0xb0, 80, 99], d, ctx())[204], 99);
  assert.equal(o.receive(circuit._test.M.patch(1, d), d, ctx()), null);
  assert.equal(o.receive([0xb0, 99, 0], d, ctx()), null); o.receive([0xb0, 98, 122], d, ctx()); assert.equal(o.receive([0xb0, 6, 15], d, ctx())[91], 2);
});

test('the memory: read by selecting, a store keeps a copy, a dump becomes stored patches', async () => {
  const def = circuit, unit = def.simulate(), o = obj(def, 'synth1'), M = def._test.M, lib = [], sent = [];
  const send = async (m) => { sent.push(m); return unit.handle(Array.from(m)); };
  const api = { ctx: ctx(), confirm: async () => true, toast() {}, request: async (m, match, take) => take((await send(m)).find((r) => match(r))), g: { entry: { id: 'novation-circuit' }, client: { send }, host: { library: { put: async (x) => lib.push(x) } }, emit() {} } };
  const played = random(), was = Uint8Array.from(unit.state.mem[9]), mine = random();
  await send(M.patch(0, played));
  assert.deepEqual(await o.slots.fetch(api, 0, 9), was);
  await send(M.patch(0, played));
  const store = o.slots.store(0, 9, ctx(), mine);
  assert.equal(await def.beforeWrite(api, [store]), true);
  assert.deepEqual(unit.state.edit[0], played, 'the synth plays again what it played'); assert.deepEqual(Array.from(lib[0].bytes), M.store(9, was));
  await send(store); assert.deepEqual(unit.state.mem[9], mine);
  const back = o.actions.find((a) => a.label === 'Put back'); assert.ok(back.available()); await back.run(api); assert.deepEqual(unit.state.mem[9], was);
  api.request = async () => { const e = new Error('x'); e.cancelled = true; throw e; };
  await assert.rejects(def.beforeWrite(api, [store]), (e) => e.cancelled === true);

  const results = [];
  for (const s of def.fullDump) { const out = s.bytes(ctx()), got = []; for (const m of Array.isArray(out[0]) ? out : [out]) got.push(...unit.handle(m)); assert.equal(got.length, 1); assert.ok(s.accept(got[0])); results.push({ label: s.label, messages: got }); }
  await def.afterFullDump({ results, send });
  assert.equal(results.length, 65); assert.deepEqual(results[64].messages.map((m) => Array.from(m)), [M.store(63, unit.state.mem[63])]);
  assert.deepEqual(unit.state.edit[0], played);
  assert.equal(def.libraryItems([M.store(5, mine)])[0].label, 'Patch 6');
});

test('pairs of controllers: 14 and 8 bits, and NRPN with a low half', () => {
  const T = liveTable([{ key: 'a', group: 'g', label: 'A', cc2: [16, 48] }, { key: 'b', group: 'g', label: 'B', cc8: [17, 49] }, { key: 'c', group: 'g', label: 'C', nrpn2: [1, 2], max: 9999 }]);
  const d = T.init(), rx = T.receiver(); T.set(d, 'a', 12345); T.set(d, 'b', 201); T.set(d, 'c', 9001);
  assert.deepEqual(messages(T.rows[1], 201, 2), [[0xb2, 17, 100], [0xb2, 49, 64]]);
  let o = T.init(); for (const m of T.all(d, { channel: 2 })) o = rx(m, o, { channel: 2 }) ?? o;
  assert.deepEqual(o, d); assert.deepEqual(listener(T.rows, () => 0)([0xb0, 48, 1]), []);
});

test('translator: a patch comes back exactly, between the models too; a foreign one gets its values', () => {
  for (const def of DEFS) for (let i = 0; i < 10; i++) { const d = random(), o = obj(def, 'synth1'); assert.deepEqual(obj(def === circuit ? tracks : circuit, 'synth2').fromCommon(o.toCommon(d), initPatch()).data, d); }
  const o = obj(circuit, 'synth1');
  const { data, report } = o.fromCommon({ kind: 'patch', name: 'Test', osc: [{ on: true, wave: 'square', coarse: -12, fine: 5, level: 1 }, { on: true, wave: 'sine', level: 0.5 }, { on: true, wave: 'noise', level: 0.5 }], filter: { type: 'hpf', slope: 24, cutoff: 0.5, resonance: 1, envDepth: 1, lfo1: 0.5 }, voice: { mode: 'mono' }, effects: { reverb: { type: 'hall', level: 1 } } }, initPatch());
  assert.deepEqual([36, 42, 43, 45, 57, 63, 66, 32, 124, 126, 127].map((b) => data[b]), [13, 52, 69, 0, 64, 5, 127, 0, 7, 96, 12]);
  assert.ok(report.dropped.some((x) => /hall|reverb/i.test(x))); assert.equal(patchName(data), 'Test');
  const c = o.toCommon(data); assert.equal(c.filter.type, 'hpf'); assert.equal(c.osc.length, 3); assert.equal(c.voice.mode, 'mono');
});
