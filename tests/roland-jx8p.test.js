// Roland JX-8P (js/devices/defs/roland-jx8p.js, roland-jx-tone.js): settings, messages, reading and storing in demo mode, the
// translator. tests/roland-jx8p-emu.test.js checks the same against the unit's own OS.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../js/devices/defs/roland-jx-tone.js';
import def, { aprMsg, iprMsg, writeMsg, storeMsgs, parse } from '../js/devices/defs/roland-jx8p.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import { generatorOf } from '../js/devices/generic/generator.js';

const [tone, patch] = def.objects, { tidyPatch, fw } = def._test, P = (k) => T.PARAMS.find((p) => p.key === k), Q = (k) => patch.params.find((p) => p.key === k);
const values = (p) => { const { min, max } = paramRange(p); return p.options ? p.options.map(([v]) => v) : T.upTo(max - min + 1).map((i) => min + i); };
const set = (d, o, f = P) => { for (const [k, v] of Object.entries(o)) writeParam(d, f(k), v); return d; };
function open(sim = def.simulate()) {
  const on = new Set(), said = [], g = { ctx: { channel: 0, loaded: new Set(), names: {} }, emit() {}, transport: { sim, on: (_t, f) => { on.add(f); return () => on.delete(f); }, _reply: (m) => setTimeout(() => [...on].forEach((f) => f(m)), 1) } };
  g.loadedKeys = g.ctx.loaded;
  return { g, sim, said, on, api: { g, ctx: g.ctx, toast: (t) => said.push(t) } };
}
const give = (sim, msgs) => msgs.forEach((m) => sim.handle(Uint8Array.from(m)));

test('JX-8P settings: every value kept, in its own place', () => {
  assert.deepEqual(T.PARAMS.map((p) => p.number).sort((a, b) => a - b), T.upTo(48).filter((n) => ![12, 13, 14, 46].includes(n)));
  for (const [params, init, tidy] of [[T.PARAMS, T.initTone, T.tidyTone], [patch.params, patch.init, tidyPatch]]) {
    const base = init(); assert.deepEqual(tidy(base), base);
    for (const p of params) for (const v of values(p)) {
      const d = base.slice(); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); assert.deepEqual(tidy(d), d, `${p.key} ${v}`);
      for (const q of params) if (q !== p && !(p.key === 'porta' && q.key === 'assign')) assert.equal(readParam(d, q), readParam(base, q), `${p.key} moves ${q.key}`);
    }
  }
  assert.equal(T.getName(T.setName(T.initTone(), 'A/B-1.*')), 'A/B-1.*'); assert.equal(T.PRESET_NAMES.length, 64); assert.ok(T.PRESET_NAMES.every((n) => n.length <= 10));
  const d = patch.init(); writeParam(d, Q('porta'), 1); assert.deepEqual([d[2], d[3]], [127, 4]); writeParam(d, Q('porta'), 0); assert.equal(d[3], 0);
  assert.deepEqual([0, 32, 64, 96].map((v) => { const x = patch.init(); writeParam(x, Q('tone'), v); return [x[8], x[7]]; }), [[1, 0], [0, 0], [2, 0], [3, 0]]);
});

test('JX-8P messages', () => {
  const ctx = { channel: 2 }, d = tone.init();
  assert.deepEqual(tone.sendParam(P('cutoff'), 5, set(d.slice(), { cutoff: 5 }), ctx), [0xf0, 0x41, 0x36, 2, 0x21, 0x20, 1, 34, 5, 0xf7]);
  assert.deepEqual(tone.sendParam(P('vcfMode'), 3, set(d.slice(), { vcfMode: 3 }), ctx).slice(7, 9), [40, 96]);
  const apr = tone.toSyx(d, ctx); assert.equal(apr.length, 67); assert.deepEqual(tone.fromSyx([apr]), d); assert.equal(patch.fromSyx([apr]), null); assert.equal(def.describe(apr), 'JX-8P tone "INIT TONE" (channel 3)');
  assert.deepEqual(tone.receive(iprMsg(0, 0x20, 34, 7), d), set(d.slice(), { cutoff: 7 })); assert.equal(patch.receive(apr, patch.init()), null);
  assert.deepEqual(patch.sendParam(Q('porta'), 1, set(patch.init(), { porta: 1 }, Q), {}).slice(7, -1), [2, 127, 3, 4]); assert.deepEqual(patch.sendParam(Q('tone'), 70, set(patch.init(), { tone: 70 }, Q), {}).slice(7, -1), [8, 2, 7, 6]);
  assert.equal(def.describe(writeMsg(0, 33)), 'JX-8P: store the tone in C2 (channel 1)'); assert.equal(def.describe(iprMsg(0, 0x20, 34, 9)), 'JX-8P VCF FREQ 9 (channel 1)');
  assert.deepEqual(tone.slots.recall(3, 1, ctx), [0xc2, 97]); assert.equal(tone.slots.store(2, 0, open().g.ctx, d), null);
  for (const bad of [apr.slice(0, -2), Object.assign(apr.slice(), { 20: 200 }), writeMsg(0, 64), Object.assign(apr.slice(), { 4: 0x23 })]) assert.equal(parse(bad), null);
  assert.deepEqual([...def.rewriteOnSend(apr, { channel: 0 })[0]].slice(3, 5), [0, 0x21]); assert.ok(generatorOf(tone));
});

test('JX-8P memory: the tones chosen on the panel are read with their places; storing one', async () => {
  const x = open(), st = x.sim.state, was = st.tones.map((d) => d.slice()), names = [];
  assert.equal(tone.slots.names(0, x.g.ctx), null); await tone.slots.scanBank(x.api, 0, (i, n) => { names[i] = n; });
  assert.match(x.said[0], /press I.*1 to 32/); assert.deepEqual(names, was.slice(0, 32).map(T.getName)); assert.equal(x.on.size, 0);
  x.g.transport.sim = null; assert.deepEqual(await tone.slots.fetch(x.api, 0, 9), was[9]); x.g.transport.sim = x.sim;
  assert.deepEqual(await tone.slots.fetch(x.api, 1, 4), was[36]); assert.equal(tone.slots.names(1, x.g.ctx)[4], T.getName(was[36])); assert.equal(tone.slots.names(1, x.g.ctx)[5], '');
  const d = set(tone.init(), { cutoff: 3 }); give(x.sim, tone.slots.store(1, 4, x.g.ctx, d)); was[36] = d; assert.deepEqual(st.tones, was); assert.deepEqual(await tone.slots.fetch(x.api, 1, 4), d);
  assert.deepEqual(await tone.fetch(x.api), st.tone); assert.deepEqual(await patch.fetch(x.api), st.patch);
  assert.equal(tone.slots.names(3, x.g.ctx)[31], 'JX-JET'); assert.equal(T.getName(await tone.slots.fetch(x.api, 2, 0)), 'PIANO 1');
});

test('JX-8P: a recording goes back into the memory, each tone twice, without the messages of the panel', () => {
  const x = open(), list = [...x.sim.panel(0), ...x.sim.panel(1), ...x.sim.panel(2, 3)], items = def.libraryItems(list), was = x.sim.state.tones.map((d) => d.slice());
  assert.equal(items.length, 65); assert.deepEqual([items[0].label, items[31].label, items[63].label, items[64].label], ['Tone I1', 'Tone I32', 'Tone C32', 'Tone P4']); assert.equal(items[64].msgs.length, 1);
  assert.deepEqual(items.slice(0, 64).map((i) => i.data), was);
  const held = new Set(items.flatMap((i) => i.msgs).map((m) => Array.from(m).join())), all = [...items.flatMap((i) => i.msgs), ...list.filter((m) => !held.has(Array.from(m).join()))], out = def.tidySend(all, {});
  assert.equal(out.length, 4 * 64); assert.match(def.sendQuestion(out, x.g.ctx), /64 tones/); assert.equal(def.sendQuestion([items[64].msgs[0]], x.g.ctx), null);
  const other = def.simulate(); other.state.tones.forEach((d) => d.fill(0)); give(other, out); assert.deepEqual(other.state.tones, was);
  // the messages that store are known again when they were saved
  const again = def.libraryItems(out); assert.equal(again.length, 64); assert.deepEqual(again.map((i) => [i.label, i.data]), items.slice(0, 64).map((i) => [i.label, i.data]));
  assert.deepEqual(def.tidySend([aprMsg(0, tone.init())], {}).length, 1); assert.equal(storeMsgs(0, 0, tone.init()).length, 4);
});

test('JX-8P presets: found in an EPROM image by their form', async () => {
  const image = new Uint8Array(0x4000).fill(0xff); assert.equal(T.findPresets(image), null);
  for (let i = 0; i < 64; i++) image.set(T.makeTone({ cutoff: i }, `MADE UP ${i}`), 0x3000 + 59 * i);
  fw.use(T.findPresets(image)); try { assert.equal(T.getName(await tone.slots.fetch({}, 3, 1)), 'MADE UP 33'); } finally { fw.use(null); }
});

test('JX-8P translator: its own tones exactly, other synths by meaning', () => {
  const d = T.makeTone({ range1: 0, wave1: 2, tune1: 3, range2: 2, wave2: 1, fine2: 70, xmod: 1, mix1: 100, mix2: 80, cutoff: 71, reso: 20, vcfEnv: 50, vcfMode: 2, envTo1: 9, envTo2: 9, dcoMode: 2, env1a: 5, env1d: 50, env1s: 64, env1r: 33, env2a: 3, env2d: 44, env2s: 55, env2r: 66, chorus: 2, lfoRate: 80, lfoDelay: 12, lfo1: 6, lfo2: 6, lfoWave: 0 }, 'TEST.TONE1');
  const c = T.toCommon(d); assert.deepEqual(T.fromCommon(c, T.initTone()).data, d);
  const e = T.fromCommon({ ...c, extra: undefined }, T.initTone()).data;
  for (const p of T.PARAMS) if (!['mixEnv', 'mixMode', 'mixDyna', 'dcoDyna', 'hpf', 'env1Key', 'env2Key'].includes(p.key)) assert.equal(readParam(e, p), readParam(d, p), p.key);
  assert.equal(T.getName(e), 'TEST.TONE1');
  const r = T.fromCommon({ model: 1, kind: 'patch', name: 'a/b "long name"', osc: [{ wave: 'supersaw', coarse: 0 }, { wave: 'saw', coarse: 7 }, { wave: 'square' }], filter: { type: 'hpf', cutoff: 1 }, effects: { delay: { type: 'Echo', level: 0.5 } } }, T.initTone());
  assert.ok(r.report.approximated.some((s) => /supersaw/.test(s)) && r.report.dropped.some((s) => /Echo/.test(s)) && r.report.dropped.some((s) => /third oscillator/.test(s))); assert.equal(T.getName(r.data), 'A/B LONG N'); assert.equal(readParam(r.data, P('tune2')), -5);
});
