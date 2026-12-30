// Crumar Bit 99 and Bit 01 (js/devices/defs/crumar-bit*.js): bytes, messages, Hear edits, dumps, translator.
// tests/crumar-bit-emu.test.js checks the same against the units' own OS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def99, { bit01 as def01 } from '../js/devices/defs/crumar-bit99.js';
import * as M from '../js/devices/defs/crumar-bit-data.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import { generatorOf, sendMode } from '../js/devices/generic/generator.js';

const P = (k) => M.PARAMS.find((p) => p.key === k);
function open(def, saved = {}) {
  const sim = def.simulate(), sent = [], g = { objectData: {}, host: { device: { value: { ...saved }, update(o) { Object.assign(this.value, o); } } }, emit() {} };
  g.loadedKeys = new Set(); g.ctx = { channel: 0, loaded: g.loadedKeys, names: {} };
  const send = (list) => { for (const m of list) { sent.push(m); sim.handle(Uint8Array.from(m)); } };
  const api = { g, ctx: g.ctx, send, confirm: async (_t, text) => { api.asked = text; return true; }, refresh() {}, request: async (b, match, map) => { const r = sim.handle(Uint8Array.from(b))?.find(match); if (!r) throw new Error('no answer'); return map(r); } };
  return { g, sim, sent, api, send };
}

test('Bit settings: 63 numbers of the panel, every value kept and in its own place', () => {
  const numbers = M.PARAMS.flatMap(({ number }) => { const [a, b = a] = String(number).split('-').map(Number); return M.upTo(b - a + 1).map((i) => a + i); });
  assert.deepEqual(numbers.sort((a, b) => a - b), M.upTo(63).map((i) => i + 1));
  const split = () => { const d = M.initCombo(); d[2] = 1; return d; };
  for (const [list, base] of [[M.PARAMS, M.initProgram()], [M.COMBO_PARAMS, split()]]) for (const p of list) {
    const { min, max } = paramRange(p);
    for (const v of p.options ? p.options.map(([x]) => x) : M.upTo(max - min + 1).map((i) => i + min)) {
      const d = base.slice(); writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key);
      for (const q of list) if (q !== p) assert.equal(readParam(d, q), readParam(base, q), `${p.key} moves ${q.key}`);
    }
  }
  const d = M.initProgram(); writeParam(d, P('cutoff'), 63); assert.equal(d[14], 255); writeParam(d, P('detune'), 3); assert.deepEqual([d[5], d[36] >> 7], [134, 0]); writeParam(d, P('detune'), 0); assert.deepEqual([d[5], d[36] >> 7], [128, 1]);
});

test('Bit messages: one whole program, low nibble first, on the unit\'s own channel', () => {
  const [prog, combo] = def99.objects, d = prog.init(), m = prog.toSyx(d, { channel: 2 });
  assert.deepEqual([m.length, ...m.slice(0, 7)], [80, 0xf0, 0x25, 0x22, 7, 74, d[0] & 15, d[0] >> 4]);
  assert.ok(def99.recognise(m)); assert.ok(!def01.recognise(m)); assert.deepEqual(prog.fromSyx([m]), d); assert.equal(combo.fromSyx([m]), null);
  assert.deepEqual(M.askMsg(0x20, 5), [0xf0, 0x25, 0x20, 9, 0x20, 5, 0xf7]);
  for (const bad of [m.slice(0, -3).concat(0xf7), m.with(9, 16), m.with(4, 99), m.with(4, 80)]) assert.ok(!def99.recognise(bad));
  assert.throws(() => M.storeMsg(0x20, 3, new Uint8Array(74))); // it would run into the next program
  // sent back: the other model's sounds too, on the channel in use
  const back = def01.rewriteOnSend(m, { channel: 5 }); assert.equal(back[0][2], 0x15); assert.deepEqual(back[0].slice(3), m.slice(3));
  assert.match(def01.sendQuestion([m], {}), /program 75 .*cannot be read back/); assert.match(def99.describe(m), /Bit 99 program 75: .*channel 3/);
  assert.equal(def99.libraryItems([m, combo.toSyx(combo.init(), {})]).map((x) => x.object).join(), 'program,combo');
  assert.equal(def99.skipOnSend([0xf0, 0x25, 0x20, 8, 1, 0xf7]), 'not a whole program');
  // the Bit One's upper program: any number past its 63 programs, not only the first, from a file and from the Console
  for (const d of [def99, def01]) {
    for (const bad of [[63], [5, 0x7f], [5, 6, 7, 99, 1]]) { const m = [0xf0, 0x25, 3, ...bad, 0xf7]; assert.match(d.skipOnSend(m), /Bit One/); assert.match(d.neverSend(m), /Bit One/); }
    for (const fine of [[5], [62], [5, 6]]) { const m = [0xf0, 0x25, 3, ...fine, 0xf7]; assert.equal(d.skipOnSend(m), null); assert.equal(d.neverSend(m), null); }
    assert.equal(d.neverSend([0xc0, 99]), null);
  }
});

test('Bit 99: reads, stores with a check, dumps by bank; Hear edits puts program 75 back', async () => {
  const x = open(def99), [prog, combo] = def99.objects, before = x.sim.state.mem.map((d) => d.slice()), d = prog.init();
  assert.deepEqual(await prog.slots.fetch(x.api, 0, 7), before[7]); assert.deepEqual(await combo.slots.fetch(x.api, 0, 3), before[78]);
  x.send([prog.slots.store(0, 7, x.g.ctx, d)]); assert.ok(await prog.slots.stored(x.api, 0, 7, d)); assert.ok(!(await prog.slots.stored(x.api, 0, 8, d)));
  assert.deepEqual([def99.fullDump.length, [...new Set(def99.fullDump.map((s) => s.entry))].join()], [99, 'Programs,Splits and doubles']);
  for (const s of def99.fullDump) assert.ok(x.sim.handle(Uint8Array.from(s.bytes(x.g.ctx))).every(s.accept));
  assert.equal(prog.sendParam(null, 0, d, x.g.ctx), null); assert.match(prog.sendAll.question(d, x.g.ctx), /overwrites program 75/);
  for (const [o, n] of [[prog, 74], [combo, 98]]) {
    const e = o.init(); await o.actions[0].run(x.api);
    x.send(o.sendParam(null, 0, e, x.g.ctx));
    assert.deepEqual(x.sim.state.edit, e); assert.deepEqual(x.sim.state.mem[n], before[n]); assert.equal(o.sendAll.question(e, x.g.ctx), null);
    await o.actions[1].run(x.api); assert.equal(o.sendParam(null, 0, e, x.g.ctx), null);
  }
  assert.ok(generatorOf(prog)); assert.equal(sendMode(prog), 'all');
});

test('Bit 01: never reads; what was stored from here is remembered, over sessions too', async () => {
  const x = open(def01), [prog] = def01.objects, d = prog.init(); await def01.restore(x.g);
  assert.equal(def01.fullDump, undefined); assert.equal(prog.slots.stored, undefined);
  await assert.rejects(prog.slots.fetch(x.api, 0, 4), /cannot send its programs/);
  await prog.actions[0].run(x.api); assert.match(x.api.asked, /is lost/); assert.equal(prog.sendParam(null, 0, d, x.g.ctx).length, 2);
  x.send([prog.slots.store(0, 74, x.g.ctx, d)]); assert.equal(prog.sendParam(null, 0, d, x.g.ctx).length, 3);
  assert.equal(prog.slots.names(0, x.g.ctx)[74], M.programWord(d));
  const y = open(def01, x.g.host.device.value); await def01.restore(y.g); assert.deepEqual(await prog.slots.fetch(y.api, 0, 74), d);
  def01.sendQuestion([prog.toSyx(d, {})], y.g.ctx); await assert.rejects(prog.slots.fetch(y.api, 0, 74));
});

test('Bit translator: through the common format and back', () => {
  const d = M.make({ oct1: 1, oct2: 2, freq2: 7, saw1: 1, tri1: 1, pulse2: 1, pw2: 9, detune: 12, noise: 20, cutoff: 30, reso: 12, envAmt: 44, invert: 1, track: 32, fA: 3, fD: 20, fS: 33, fR: 12, aA: 9, aD: 8, aS: 50, aR: 22, volume: 60, volDyn: 25, wave1: 2, rate1: 33, depth1: 18, to12: 1, wave2: 1, rate2: 12, depth2: 40, to20: 1, to21: 1 });
  const c = M.toCommon(d); assert.deepEqual(M.fromCommon(c, M.initProgram()).data, d);
  delete c.extra; const back = M.fromCommon(c, M.initProgram()).data;
  for (const k of ['oct1', 'oct2', 'freq2', 'saw1', 'pulse1', 'pulse2', 'pw2', 'detune', 'noise', 'cutoff', 'reso', 'envAmt', 'invert', 'track', 'fA', 'fS', 'aD', 'aR', 'volume', 'volDyn', 'wave1', 'rate1', 'depth1', 'to12', 'wave2', 'depth2', 'to20', 'to21', 'to22', 'tri1']) assert.equal(readParam(back, P(k)), readParam(d, P(k)), k);
  const low = M.fromCommon({ osc: [{ wave: 'saw', coarse: -36, fine: 0 }, { wave: 'square', coarse: 30, fine: -10 }] }, M.initProgram());
  assert.ok(low.report.approximated.some((t) => /range/.test(t))); assert.ok(readParam(low.data, P('detune')) > 0);
  const e = M.initCombo(); assert.deepEqual(M.nativeCombo.fromCommon(M.nativeCombo.toCommon(e), null).data, e);
  assert.ok(M.nativeCombo.fromCommon({ kind: 'performance' }, e).report.dropped.length);
});
