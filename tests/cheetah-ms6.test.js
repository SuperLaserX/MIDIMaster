// Cheetah MS-6 (js/devices/defs/cheetah-ms6*.js): settings, messages, the editor's copy of the memory, the translator.
// tests/cheetah-ms6-emu.test.js checks the same against the unit's own OS.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { PERF_PARAMS, dumpSteps, toneWord, perfWord } from '../js/devices/defs/cheetah-ms6.js';
import * as M from '../js/devices/defs/cheetah-ms6-memory.js';
import { PARAMS } from '../js/devices/defs/cheetah-ms6-translate.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import { generatorOf, sendMode } from '../js/devices/generic/generator.js';

const [tone, perf] = def.objects, P = (k) => PARAMS.find((p) => p.key === k), Q = (k) => PERF_PARAMS.find((p) => p.key === k);
const set = (d, o) => { for (const [k, v] of Object.entries(o)) writeParam(d, P(k), v); return d; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** An open device in demo mode, with what its pages sent. */
function open(sim = def.simulate()) {
  const on = new Set(), sent = [], said = [];
  const g = { ctx: { channel: 0, loaded: new Set() }, objectData: {}, loadedKeys: null, leaveGuards: new Map(), emit() {}, transport: { sim, on: (_t, f) => { on.add(f); return () => on.delete(f); }, _reply: (m) => setTimeout(() => [...on].forEach((f) => f(m)), 1) } };
  g.loadedKeys = g.ctx.loaded;
  const send = (list) => { for (const m of list ?? []) { sent.push(m); sim.handle(Uint8Array.from(m)); } };
  return { g, sim, sent, said, send, api: { g, get ctx() { return g.ctx; }, get data() { return g.objectData.tone ?? tone.init(); }, send, toast: (t) => said.push(t), confirm: async () => true, refresh() {} } };
}

test('MS-6 settings: 59 of a tone and 42 of a performance, every value kept and in its own place', () => {
  assert.equal(PARAMS.length, 59); assert.equal(new Set(PARAMS.map((p) => p.number)).size, 59); assert.equal(PERF_PARAMS.length, 42);
  for (const [list, init, tidy] of [[PARAMS, M.initTone, M.tidyTone], [PERF_PARAMS, () => { const d = M.initPerf(); for (let n = 0; n < 6; n++) d[5 * n + 1] = 0x60; return d; }, M.tidyPerf]]) {
    const base = init(); assert.deepEqual(tidy(base), base);
    for (const p of list) {
      const { min, max } = paramRange(p), values = p.options ? p.options.map(([v]) => v) : Array.from({ length: max - min + 1 }, (_, i) => min + i);
      for (const v of values) {
        const d = base.slice(); writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key); assert.deepEqual(tidy(d), d, `${p.key} ${v}`);
        for (const q of list) if (q !== p) assert.equal(readParam(d, q), readParam(base, q), `${p.key} moves ${q.key}`);
      }
    }
  }
  assert.ok(generatorOf(tone)); assert.equal(sendMode(tone), 'into');
});

test('MS-6 messages: tones, performances, short ones, and nothing broken', () => {
  const d = tone.init(), m = tone.toSyx(d);
  assert.deepEqual([m.length, ...m.slice(0, 7)], [96, 0xf0, 0x36, 2, 0, 0, 2, 2]);
  assert.ok(def.recognise(m)); assert.deepEqual(tone.fromSyx([m]), d); assert.equal(perf.fromSyx([m]), null); assert.equal(def.describe(m), 'MS-6 tone 6-11');
  const sim = def.simulate(), all = sim.panel('tones'), perfs = sim.panel('perfs');
  assert.deepEqual([all.length, perfs.length], [8646, 3846]); assert.equal(def.describe(all), 'MS-6 tones 6-11 to 7-48'); assert.equal(def.describe(perfs), 'MS-6 performances 8-11 to 8-88');
  assert.throws(() => M.message('tones', new Uint8Array(45 * 97))); // it would run on into other memory
  for (const bad of [all.slice(0, -2), Uint8Array.from([...m.slice(0, -1), 0, 0xf7]), Uint8Array.from(m, (v, i) => (i === 9 ? 16 : v))]) assert.ok(!def.recognise(bad));
  const items = def.libraryItems([all, perfs]); assert.equal(items.length, 160);
  assert.deepEqual([items[95].label, items[95].object, items[96].label], ['Tone 7-48', 'tone', 'Performance 8-11']);
  assert.match(def.sendQuestion([all], {}), /6-11 to 7-48/);
});

test('MS-6 memory: Edit reads it once, Store sends the places up to the one chosen', async () => {
  const x = open(), before = x.sim.state.tones.slice(), d = set(tone.init(), { cutoff: 11 });
  assert.deepEqual(await tone.slots.fetch(x.api, 1, 5), M.partFrom('tones', before, 69));
  assert.ok(x.said[0].includes(dumpSteps('tones')));
  x.g.transport.sim = null; await tone.slots.fetch(x.api, 0, 9); // from the copy, nothing asked
  assert.match(tone.slots.storeQuestion(0, 9, x.g.ctx, d), /all up to 6-22/);
  const m = tone.slots.store(0, 9, x.g.ctx, d); assert.equal(m.length, 6 + 90 * 10); x.sim.handle(m);
  const want = before.slice(); want.set(d, 9 * 45); assert.deepEqual(x.sim.state.tones, want);
  assert.equal(tone.slots.names(0, x.g.ctx)[9], toneWord(d));
  assert.deepEqual([tone.slots.recall(0, 9, { channel: 2 }), tone.slots.recall(1, 5, {}), tone.slots.recall(-3, 7, {})], [[0xc2, 9], [0xc0, 69], [0xc0, 7]]);
});

test('MS-6 memory not read: a Store is kept, marked, and goes with Send changes', async () => {
  const x = open(), before = x.sim.state.perfs.slice(), d = perf.init(); writeParam(d, Q('tone0'), 0x34);
  assert.match(perf.slots.storeQuestion(0, 20, x.g.ctx, d), /not been read/);
  assert.equal(perf.slots.store(0, 20, x.g.ctx, d), null); assert.match(perf.slots.names(0, x.g.ctx)[20], /not sent/);
  const act = perf.actions.find((a) => a.label === 'Send changes'); assert.ok(act.available(x.g));
  await act.run(x.api);
  const want = before.slice(); want.set(d, 20 * 30); assert.deepEqual(x.sim.state.perfs, want); assert.ok(!act.available(x.g));
  assert.equal(perfWord(d), '6-34 x6');
});

test('MS-6 Hear edits: each change plays from 6-11, which comes back', async () => {
  const x = open(), before = x.sim.state.tones.slice(), d = set(tone.init(), { cutoff: 5 }), [on, off] = ['Hear edits', 'Stop hearing edits'].map((l) => tone.actions.find((a) => a.label === l));
  assert.equal(tone.sendParam(P('cutoff'), 5, d, x.g.ctx), null, 'silent until it is switched on');
  x.g.objectData.tone = tone.init(); await on.run(x.api); assert.ok(off.available(x.g) && !on.available(x.g));
  x.send(tone.sendParam(P('cutoff'), 5, d, x.g.ctx)); assert.deepEqual(x.sim.state.edit, d);
  const [guard] = [...x.g.leaveGuards.values()]; assert.ok(guard.asks()); assert.ok(await guard.ask());
  assert.deepEqual(x.sim.state.tones, before); assert.ok(!off.available(x.g)); assert.equal(x.g.leaveGuards.size, 0);
  // the Generator plays through the same place, and reads the unit again before it says a sound is back
  const into = tone.generator.playInto, kept = await into.read(x.api, 0); x.send(into.write(d, 0, x.g.ctx)); assert.deepEqual(x.sim.state.edit, d);
  x.send(into.write(kept, 0, x.g.ctx)); assert.deepEqual(await into.read(x.api, 0), kept); assert.deepEqual(x.sim.state.tones, before);
  await wait(1);
});

test('MS-6 performances: six voices in all, tones by bank', () => {
  const d = perf.init(), v = (n) => Q(`voices${n}`).dynamic(d).max;
  assert.deepEqual([v(0), v(1)], [6, 0]); writeParam(d, Q('voices0'), 2); assert.deepEqual([v(0), v(1)], [6, 4]);
  const over = perf.init(); over[1] = 0x64; over[6] = 0x64; assert.equal(M.tidyPerf(over)[6] & 15, 0);
  assert.equal(def._test.toneChoices(7, null).length, 32); assert.match(def._test.toneChoices(1, null)[0][1], /^11 Strings/);
  assert.equal(readParam(d, Q('channel3')), 3); assert.ok(perf.multi.on(0, d) && !perf.multi.on(1, d));
});

test('MS-6 presets: none in the editor, read from a firmware file by their form', async () => {
  const { fw } = def._test, x = open(); assert.equal(fw.tables(), null);
  await assert.rejects(() => tone.slots.fetch(x.api, -1, 0), /does not send its presets/); assert.ok(!tone.slots.readable(-1) && !tone.slots.writable(-1));
  const image = new Uint8Array(32768).fill(0xff), at = 0x1234; // a made-up EPROM
  for (let i = 0; i < 320; i++) image.set(set(tone.init(), { cutoff: i % 100, reso: i % 60, lfoRate: i >> 3 }), at + 45 * i);
  const t = await fw.read([{ name: 'eprom.bin', bytes: image }]); fw.use(t);
  assert.equal(readParam(await tone.slots.fetch(x.api, -5, 3), P('cutoff')), 259 % 100); fw.use(null);
  await assert.rejects(() => fw.read([{ name: 'x.bin', bytes: new Uint8Array(32768) }]), /no MS-6/);
});

test('MS-6 translator: itself exactly; another synth\'s sound', () => {
  const d = set(tone.init(), { shapeA: 0, widthA: 4, sync: 1, coarseB: 7, fine: -9, mix: 10, cutoff: 71, fEnv: -20, lfoShape: 3, velAmp1: 9 });
  const c = tone.toCommon(d); assert.deepEqual(tone.fromCommon(c, tone.init()).data, d);
  const e = tone.fromCommon({ ...c, extra: undefined }, tone.init()).data;
  for (const k of ['shapeA', 'widthA', 'rangeA', 'coarseA', 'sync', 'shapeB', 'rangeB', 'coarseB', 'fine', 'mix', 'cutoff', 'reso', 'fEnv', 'a1', 's1', 'r2', 'lfoShape', 'lfoRate', 'volume', 'velAmp1']) assert.equal(readParam(e, P(k)), readParam(d, P(k)), k);
  const r = tone.fromCommon({ model: 1, kind: 'patch', name: 'X', osc: [{ wave: 'supersaw', coarse: 0 }, { wave: 'noise' }], filter: { type: 'hpf', cutoff: 1 }, effects: { delay: { type: 'Echo', level: 0.5 } } }, tone.init());
  assert.deepEqual([readParam(r.data, P('shapeA')), readParam(r.data, P('shapeB'))], [2, 3]);
  assert.ok(r.report.approximated.some((s) => /supersaw/.test(s)) && r.report.dropped.some((s) => /Echo/.test(s)));
  const p = perf.init(); assert.deepEqual(perf.fromCommon(perf.toCommon(p), perf.init()).data, p);
});
