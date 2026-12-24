// Roland Juno-106 and MKS-7 (js/devices/defs/roland-juno106*.js, roland-mks7.js): settings, messages, reading in demo mode, the tones of the MKS-7
// from its firmware's form, the translators. tests/roland-juno106-emu.test.js checks the same against the units' own programs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import './helpers/fakedom.js';
import * as T from '../js/devices/defs/roland-juno106-tone.js';
import juno, { place } from '../js/devices/defs/roland-juno106.js';
import mks, { BASS_PARAMS, makeBass, tidyBass, findTones, toneOfRecord, bassOfRecord } from '../js/devices/defs/roland-mks7.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import { generatorOf } from '../js/devices/generic/generator.js';

const [patch] = juno.objects, [tone, bass] = mks.objects, { unit, fw, START } = mks._test;
const values = (p) => { const { min, max } = paramRange(p); return p.options ? p.options.map(([v]) => v) : T.upTo(max - min + 1).map((i) => min + i); };
const get = (params, d, k) => readParam(d, params.find((p) => p.key === k));
function open(sim) {
  const on = new Set(), said = [], g = { ctx: { channel: 0, loaded: new Set(), names: {} }, emit() {}, transport: { sim, on: (_t, f) => { on.add(f); return () => on.delete(f); }, _reply: (m) => setTimeout(() => [...on].forEach((f) => f(m)), 1) } };
  g.loadedKeys = g.ctx.loaded;
  return { g, said, on, api: { g, ctx: g.ctx, toast: (t) => said.push(t) } };
}

test('every value kept, in its own place', () => {
  for (const [params, init, tidy, n] of [[T.PARAMS_106, T.make106, T.tidy106, 24], [T.PARAMS_MKS7, T.makeMks7, T.tidyMks7, 25], [BASS_PARAMS, makeBass, tidyBass, 11]]) {
    assert.equal(params.length, n); const base = init(); assert.deepEqual(tidy(base), base);
    for (const p of params) for (const v of values(p)) {
      const d = base.slice(); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); assert.deepEqual(tidy(d), d, `${p.key} ${v}`);
      for (const q of params) if (q !== p) assert.equal(readParam(d, q), readParam(base, q), `${p.key} moves ${q.key}`);
    }
  }
  for (const o of [patch, tone, bass]) { assert.deepEqual(o.layout.flatMap((g) => g.rows.flatMap((r) => r.keys)).sort(), o.params.map((p) => p.key).sort()); assert.ok(generatorOf(o)); }
  // combinations the panels never make are read as the voice board plays them
  const odd = new Uint8Array(18); odd[16] = 7; assert.equal(T.tidy106(odd)[16], 4); odd[16] = 0x60; assert.equal(T.tidy106(odd)[16], 0x21);
});

test('messages', () => {
  const ctx = { channel: 2 }, d = patch.init(), msg = patch.toSyx(d, ctx);
  assert.deepEqual(patch.sendParam({ offset: 5 }, 0, d, ctx), [0xf0, 0x41, 0x32, 2, 5, 90, 0xf7]);
  assert.equal(msg.length, 24); assert.deepEqual(patch.fromSyx([msg]), d); assert.deepEqual(patch.receive([0xf0, 0x41, 0x32, 0, 5, 7, 6, 8, 0xf7], d).slice(5, 7), Uint8Array.of(7, 8));
  assert.equal(juno.describe(T.wholeMsg(2, d, 74)), 'Juno-106 patch B23 (channel 3)'); assert.equal(juno.describe(T.wholeMsg(0, d, null)), 'Juno-106 sound of the sliders (channel 1)'); assert.equal(juno.describe(T.oneMsg(0, 7, 3)), 'Juno-106 VCF ENV 3 (channel 1)');
  for (const bad of [msg.slice(0, -2), [...msg.slice(0, -1), 1, 0xf7], [0xf0, 0x41, 0x32, 0, 18, 1, 0xf7], [0xf0, 0x41, 0x35, 0, 0, 0xf7], [0xf0, 0x41, 0x32, 0, 5, 0xf7]]) assert.equal(T.parse(bad), null);
  assert.deepEqual(patch.slots.recall(1, 3, ctx), [0xc2, 67]); assert.equal(place(127), 'B88'); assert.equal(juno.rewriteOnSend(msg, { channel: 0 })[0][3], 0);
});

test('Juno-106: patches chosen on the panel are read with their places', async () => {
  const x = open(juno.simulate()), st = x.g.transport.sim.state; let n = 0;
  await patch.slots.scanBank(x.api, 1, () => n++); assert.equal(n, 64); assert.match(x.said[0], /GROUP B/); assert.equal(x.on.size, 0);
  assert.deepEqual(await patch.slots.fetch(x.api, 1, 9), st.patches[73]); assert.equal(x.said.length, 1); // kept from the scan
  assert.deepEqual(await patch.slots.fetch(x.api, 0, 9), st.patches[9]); assert.match(x.said[1], /GROUP A, BANK 2, PATCH NUMBER 2/);
  assert.deepEqual(await patch.fetch(x.api), st.sound);
  const all = [...x.g.transport.sim.panel(0), ...x.g.transport.sim.panel(1), ...x.g.transport.sim.panel(0, 5)], items = juno.libraryItems(all);
  assert.equal(items.length, 128); assert.equal(items[127].label, 'Patch B88'); assert.match(juno.sendQuestion(all), /129 sounds/); assert.equal(juno.sendQuestion([all[0]]), null);
});

test('MKS-7: a channel for each section, the tones from a program of the known form', async () => {
  const d = tone.init(), low = bass.init(), sim = mks.simulate(), give = (m) => sim.handle(Uint8Array.from(m));
  tone.target.set('chord'); assert.equal(tone.sendAll.build(d)[3], 2); assert.deepEqual(tone.slots.recall(0, 99), [0xc2, 99]); give(tone.sendAll.build(T.makeMks7({ dyna: 3 }))); assert.equal(sim.state.sound.chord[4], 0x60); tone.target.set('melody');
  assert.equal(tone.sendAll.build(d)[3], 0); assert.deepEqual(bass.sendParam(BASS_PARAMS[1], 0, low, {}), [0xf0, 0x41, 0x32, 1, 3, 0, 0xf7]); give(bass.sendParam(BASS_PARAMS[2], 0, low, {})); assert.equal(sim.state.sound.bass[5], low[5]);
  unit.bass = 8; assert.equal(bass.toSyx(low)[3], 8); Object.assign(unit, START); assert.match(mks.describe(bass.toSyx(low)), /MKS-7 Bass: whole sound \(channel 2\)/);
  assert.deepEqual(mks.libraryItems([tone.toSyx(d), bass.toSyx(low)]).map((i) => [i.label, i.object]), [['Melody', 'tone'], ['Bass', 'bass']]);
  await assert.rejects(tone.slots.fetch({}, 0, 3), /Load from firmware/);
  // a made-up program
  const image = new Uint8Array(0x2000).fill(0xff); assert.equal(findTones(image), null);
  for (let i = 0; i < 100; i++) image.set([0x05 | (i & 3) << 5, 0x20 | i & 0x1f, ...T.upTo(14).map((k) => (i * 7 + k) & 127), i & 3], 0x1800 + 17 * i);
  for (let i = 0; i < 20; i++) image.set([i | (i & 3) << 6, 40 | (i & 1) << 7, 63, 60, i, 9, 30, (i & 3) << 4, 1 + i], 0x1f3d + 9 * i);
  fw.use(findTones(image));
  try {
    const t = await tone.slots.fetch({}, 0, 7), b = await bass.slots.fetch({}, 0, 3);
    assert.deepEqual(t, toneOfRecord(image.subarray(0x1800 + 17 * 7, 0x1800 + 17 * 8))); assert.deepEqual(['range', 'chorus', 'hpf', 'noise', 'dyna', 'lfoRate', 'cutoff', 'release'].map((k) => get(T.PARAMS_MKS7, t, k)), [2, 1, 1, 1, 3, 49, 53, 62]);
    assert.deepEqual(b, bassOfRecord(image.subarray(0x1f3d + 27, 0x1f3d + 36))); assert.deepEqual(BASS_PARAMS.map((p) => readParam(b, p)), [1, 96, 3, 40, 63, 60, 3, 9, 30, 3, 4]);
  } finally { fw.use(null); }
});

test('translators: own sounds exactly, between the two units and the plain model by meaning', () => {
  const v = { range: 4, saw: 1, pulse: 1, pwmBy: 0, pw: 70, sub: 127, noise: 50, hpf: 2, cutoff: 77, reso: 20, polarity: 1, vcfEnv: 60, vcfLfo: 9, vcfKey: 100, level: 90, attack: 3, decay: 44, sustain: 50, release: 33, chorus: 2, lfoRate: 80, lfoDelay: 10, dcoLfo: 12 };
  const d = T.make106(v), c = patch.toCommon(d), plain = (x) => ({ ...x, extra: undefined });
  assert.deepEqual(patch.fromCommon(c, patch.init()).data, d);
  const e = patch.fromCommon(plain(c), patch.init()).data; for (const p of T.PARAMS_106) if (p.key !== 'hpf') assert.equal(readParam(e, p), readParam(d, p), p.key);
  const m = tone.fromCommon(c, tone.init()); for (const k of ['range', 'saw', 'pulse', 'pwmBy', 'pw', 'cutoff', 'polarity', 'gate', 'attack', 'release']) assert.equal(get(T.PARAMS_MKS7, m.data, k), get(T.PARAMS_106, d, k), k);
  assert.deepEqual(['sub', 'noise', 'hpf', 'chorus', 'dyna'].map((k) => get(T.PARAMS_MKS7, m.data, k)), [3, 1, 0, 0, 0]); assert.ok(m.report.approximated.some((s) => /noise/.test(s)));
  const k = T.makeMks7({ dyna: 3, sub: 2, noise: 0, hpf: 1, chorus: 0 }), back = tone.fromCommon(plain(tone.toCommon(k)), tone.init()).data; for (const p of T.PARAMS_MKS7) if (p.key !== 'hpf') assert.equal(readParam(back, p), readParam(k, p), p.key);
  assert.ok(patch.fromCommon(tone.toCommon(k), patch.init()).report.dropped.includes('dynamics'));
  const b = makeBass({ wave: 0, pw: 64, cutoff: 11, sustain: 3 }); assert.deepEqual(bass.fromCommon(bass.toCommon(b), makeBass()).data, b); assert.deepEqual(bass.fromCommon(plain(bass.toCommon(b)), makeBass()).data, b);
  assert.ok(bass.fromCommon(c, makeBass()).report.dropped.length);
});
