// Alpha Juno 1 / 2, HS-80, MKS-50 (js/devices/defs/roland-alphajuno*.js): settings, messages, memory records, reading and
// storing in demo mode, the translator. tests/roland-alphajuno-emu.test.js checks the same against the units' own OS.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../js/devices/defs/roland-alphajuno-data.js';
import ju1 from '../js/devices/defs/roland-alphajuno1.js';
import ju2 from '../js/devices/defs/roland-alphajuno2.js';
import hs80 from '../js/devices/defs/roland-hs80.js';
import mks from '../js/devices/defs/roland-mks50.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import { generatorOf } from '../js/devices/generic/generator.js';

const obj = (def, key) => def.objects.find((o) => o.key === key), P = (k) => M.PARAMS.find((p) => p.key === k);
const set = (d, o) => { for (const [k, v] of Object.entries(o)) writeParam(d, P(k), v); return d; };
function open(def, sim = def.simulate()) {
  const on = new Set(), sent = [], said = [], g = { ctx: { channel: 0, loaded: new Set() }, objectData: {}, emit() {}, transport: { sim, on: (_t, f) => { on.add(f); return () => on.delete(f); }, _reply: (m) => setTimeout(() => [...on].forEach((f) => f(m)), 1) } };
  g.loadedKeys = g.ctx.loaded;
  return { g, sim, sent, said, api: { g, ctx: g.ctx, send: (m) => sent.push(m), toast: (t) => said.push(t), confirm: async () => true, refresh() {} } };
}
const give = (sim, out) => { for (const m of Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]) sim.handle(Uint8Array.from(m)); };

test('Alpha Juno settings: 36 of a tone, 18 of a patch, every value kept, in its own place, through the memory record and back', () => {
  assert.deepEqual(M.PARAMS.map((p) => p.number), M.upTo(36)); assert.equal(M.patchParams(() => '').length, 19);
  for (const [params, init, K] of [[M.PARAMS, M.initTone, M.KIND.tone], [M.patchParams(() => ''), M.initPatch, M.KIND.patch], [M.CHORD_PARAMS, M.initChord, M.KIND.chord]]) {
    const base = init(); assert.deepEqual(K.tidy(base), base); assert.equal(base.length, K.size); assert.equal(K.pack(base).length, K.bytes);
    for (const p of params) {
      const { min, max } = paramRange(p), values = p.options ? p.options.map(([v]) => v) : M.upTo(max - min + 1).map((i) => min + i);
      for (const v of values) {
        const d = base.slice(); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`);
        assert.deepEqual(K.tidy(d), d, `${p.key} ${v}`); assert.deepEqual(K.unpack(K.pack(d)), d, `${p.key} ${v}`);
        for (const q of params) if (q !== p) assert.equal(readParam(d, q), readParam(base, q), `${p.key} moves ${q.key}`);
      }
    }
  }
  assert.equal(M.getName(M.setName(M.initTone(), 36, 'Az 09-x'), 36), 'Az 09-x');
  assert.equal(P('dcoAftr').max, 15); assert.equal(readParam(M.unpackTone(M.packTone(set(M.initTone(), { dcoAftr: 9 }))), P('dcoAftr')), 9);
});

test('Alpha Juno messages', () => {
  const tone = obj(ju2, 'tone'), d = tone.init(), ctx = { channel: 2 };
  assert.deepEqual(tone.sendParam(P('cutoff'), 5, set(d.slice(), { cutoff: 5 }), ctx), [0xf0, 0x41, 0x36, 2, 0x23, 0x20, 1, 16, 5, 0xf7]);
  assert.deepEqual(tone.sendParam(P('vcfKybd'), 3, set(d.slice(), { vcfKybd: 3 }), ctx).slice(7, 9), [20, 24]);
  const apr = tone.toSyx(d, ctx); assert.equal(apr.length, 54); assert.deepEqual(tone.fromSyx([apr]), d); assert.equal(ju2.describe(apr), 'Alpha Juno 2 tone "INIT TONE" (channel 3)');
  assert.deepEqual(tone.receive(M.iprMsg(0, 'tone', 16, 7), d), set(d.slice(), { cutoff: 7 })); assert.equal(tone.receive(M.iprMsg(0, 'tone', 0x30, 0x11), d), null, 'the tone modify buttons change no setting');
  const patch = obj(mks, 'patch'); assert.equal(patch.toSyx(patch.init(), {}).length, 31); assert.equal(patch.receive(apr, patch.init()), null);
  // a dump message from a unit, one place, the end
  const [store, end] = tone.slots.store(0, 5, ctx, d); assert.equal(store.length, 9 + 64 + 1); assert.deepEqual(M.parse(store), { op: 'bulk', kind: 'tone', first: 5, items: [d] }); assert.ok(M.parse(end).end);
  assert.ok(!M.parse(M.bulkMsg(0, 'tone', 62, [d, d, d])), 'past the last place');
  for (const bad of [apr.slice(0, -2), [...apr.slice(0, -1), 0, 0xf7], Object.assign(apr.slice(), { 9: 200 })]) assert.equal(M.parse(bad), null);
  assert.deepEqual([...ju1.rewriteOnSend(apr, { channel: 0 })[0]].slice(3, 5), [0, 0x23]); assert.equal(ju1.rewriteOnSend(patch.toSyx(patch.init(), {}), {}), null); assert.match(ju1.skipOnSend(patch.toSyx(patch.init(), {})), /MKS-50/);
  assert.equal(mks.describe(M.iprMsg(0, 'patch', 12, 0x60)), 'MKS-50 Assign Mode 96 (channel 1)');
  assert.deepEqual([tone.slots.recall(0, 9, ctx), tone.slots.recall(1, 9, ctx)], [[0xc2, 9], [0xc2, 73]]); assert.deepEqual(obj(mks, 'tone').slots.recall(1, 9, {}), M.iprMsg(0, 'patch', 0, 73));
  assert.ok(generatorOf(tone));
});

test('Alpha Juno memory: the unit sends it once from its panel; one tone is stored alone', async () => {
  for (const def of [ju1, ju2, hs80]) {
    const x = open(def), tone = obj(def, 'tone'), was = x.sim.state.tone.map((d) => d.slice()), d = set(tone.init(), { cutoff: 11 });
    assert.deepEqual(await tone.slots.fetch(x.api, 0, 12), was[12]); assert.match(x.said[0], /Bulk Dump MIDI\.o/);
    x.g.transport.sim = null; assert.deepEqual(await tone.slots.fetch(x.api, 0, 63), was[63]);
    assert.match(tone.slots.storeQuestion(0, 9, x.g.ctx, d), /Bulk Load MIDI\.o.*M-22 only/);
    give(x.sim, tone.slots.store(0, 9, x.g.ctx, d)); was[9] = d; assert.deepEqual(x.sim.state.tone, was); assert.equal(tone.slots.names(0, x.g.ctx)[9], 'INIT TONE');
    assert.ok(!tone.slots.writable(1) && !tone.slots.readable(1)); await assert.rejects(() => tone.slots.fetch(x.api, 1, 0), /presets/);
  }
});

test('MKS-50 memory: groups by themselves, chords only all together', async () => {
  const x = open(mks), tone = obj(mks, 'tone'), patch = obj(mks, 'patch'), chord = obj(mks, 'chord'), st = x.sim.state;
  assert.deepEqual(await tone.slots.fetch(x.api, 1, 3), st.tone[67]); assert.match(x.said.at(-1), /\[T-b\]/); assert.equal(tone.slots.names(0, x.g.ctx), null);
  assert.equal(patch.params[0].dynamic(null, x.g.ctx).options[67][1], `b14 ${M.getName(st.tone[67], 36)}`);
  assert.deepEqual(await patch.slots.fetch(x.api, 0, 8), st.patch[8]);
  assert.throws(() => chord.slots.store(0, 2, x.g.ctx, chord.init()), /Read the chord memories first/);
  const was = st.chord.map((d) => d.slice()); await chord.slots.fetch(x.api, 0, 0); give(x.sim, chord.slots.store(0, 2, x.g.ctx, chord.init())); was[2] = chord.init(); assert.deepEqual(st.chord, was);
  assert.deepEqual(await tone.fetch(x.api), st.now.tone);
  // a complete dump: the second group of a kind is known by its order
  const all = [['tone', 0], ['tone', 1], ['patch', 0], ['patch', 1], ['chord', 0]].flatMap(([k, b]) => x.sim.panel(k, b)), items = mks.libraryItems(all);
  assert.equal(all.length, mks.panelDump.expect); assert.equal(items.length, 128 + 128 + 16);
  assert.deepEqual([items[0].label, items[127].label, items[128].label, items[255].label, items[271].label], ['Tone a11', 'Tone b88', 'Patch A11', 'Patch B88', 'Chord memory 16']);
  assert.match(mks.sendQuestion(all, x.g.ctx), /128 tones and 128 patches and 16 chords/); assert.equal(mks.sendQuestion([M.aprMsg(0, 'tone', M.initTone())], x.g.ctx), null);
  assert.equal(ju2.libraryItems(all).filter((i) => i.object !== 'tone').length, 0);
});

test('Alpha Juno presets: found in an EPROM image by their form', () => {
  const image = new Uint8Array(0x4000).fill(0xff); assert.equal(M.findPresets(image), null);
  for (let i = 0; i < 64; i++) image.set(M.packTone(M.makeTone({ cutoff: i }, `Made up ${i}`)), 0x3800 + 31 * i);
  const { fw } = ju2._test, tone = obj(ju2, 'tone'); assert.equal(fw.tables(), null); fw.use(M.findPresets(image));
  assert.equal(tone.slots.names(1, {})[7], 'Made up 7'); assert.ok(tone.slots.readable(1)); fw.use(null);
});

test('Alpha Juno translator: the family exactly, other synths by meaning', () => {
  const d = M.makeTone({ saw: 1, pulse: 3, pw: 60, pwmRate: 30, sub: 0, subLevel: 2, noise: 1, range: 2, cutoff: 71, reso: 20, vcfEnv: 50, vcfEnvMode: 1, t1: 5, t2: 50, l2: 64, l3: 64, t4: 33, chorus: 1, lfoRate: 80, dcoLfo: 9, bend: 7 }, 'Test-Tone1');
  const c = M.toCommon(d); assert.deepEqual(M.fromCommon(c, M.initTone()).data, d);
  const e = M.fromCommon({ ...c, extra: undefined }, M.initTone()).data;
  for (const k of ['saw', 'pulse', 'pw', 'sub', 'subLevel', 'noise', 'range', 'cutoff', 'reso', 'vcfEnv', 'vcfEnvMode', 't1', 't2', 'l3', 't4', 'chorus', 'lfoRate', 'dcoLfo', 'bend']) assert.equal(readParam(e, P(k)), readParam(d, P(k)), k);
  assert.equal(M.getName(e, 36), 'Test-Tone1');
  const r = M.fromCommon({ model: 1, kind: 'patch', name: 'A/B "long name"', osc: [{ wave: 'supersaw', coarse: 0 }, { wave: 'saw', coarse: 7 }], filter: { type: 'hpf', cutoff: 1 }, effects: { delay: { type: 'Echo', level: 0.5 } } }, M.initTone());
  assert.ok(r.report.approximated.some((s) => /supersaw/.test(s)) && r.report.dropped.some((s) => /Echo/.test(s)) && r.report.dropped.some((s) => /another pitch/.test(s))); assert.equal(M.getName(r.data, 36), 'AB long na');
  for (const [k, init] of [['patch', M.initPatch], ['chord', M.initChord]]) { const o = obj(mks, k), v = init(); v[0] = 40; assert.deepEqual(o.fromCommon(o.toCommon(v), init()).data, v); }
});
