// Dynacord ADS and ADS-K (js/devices/defs/dynacord-ads*.js): bytes, messages, sample groups, mixes chosen and stored, dumps, translator.
// tests/dynacord-ads-emu.test.js checks the same against the units' own OS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import ads from '../js/devices/defs/dynacord-ads.js';
import adsk from '../js/devices/defs/dynacord-ads-k.js';
import addTwo from '../js/devices/defs/dynacord-addtwo.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { generatorOf } from '../js/devices/generic/generator.js';
import { step as nextSeed } from './helpers/random.js';

const BOTH = [ads, adsk], M = ads._test.M, K = adsk._test.M, { upTo } = M, P = (k, m = M) => m.PARAMS.find((p) => p.key === k);
let seed = 5; const rnd = (n) => { seed = nextSeed(seed); return (seed >> 8) % n; };
function anyMix(m, name) {
  const d = m.emptyMix(name);
  for (const p of m.PARAMS) if (!p.readOnly) { const { min, max } = paramRange(p); writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : min + rnd(max - min + 1)); }
  for (let c = 0; c < 8; c++) m.setDrumName(d, c, c === 6 ? '' : `${name} ${c + 1}`);
  return d;
}
function open(def) {
  const sim = def.simulate(), g = { loadedKeys: new Set() };
  g.ctx = { channel: 0, loaded: g.loadedKeys, names: {}, data: {} };
  const send = (l) => { for (const m of l) sim.handle(Uint8Array.from(m)); };
  const api = { g, ctx: g.ctx, send, form: async (_t, fields) => { api.fields = fields; return api.answer; }, confirm: async (_t, x) => { api.asked = x; return true; }, setData(d) { api.data = d; }, request: async (b, match, map) => { const r = sim.handle(Uint8Array.from(b))?.find(match); if (!r) throw new Error('no answer'); return map(r); } };
  return { sim, st: sim.state, g, api };
}

test('ADS: every value kept in its own bits; the bytes left are the ones the units never show', () => {
  const mask = (p) => (p.size === 2 ? [[p.offset, 3], [p.offset + 1, 255]] : [[p.offset, (((1 << (p.bits || 8)) - 1) << (p.shift || 0)) & 255]]);
  for (const def of BOTH) for (const o of def.objects.slice(0, 3)) {
    const bits = new Uint8Array(o.size), base = o.init();
    for (const p of o.params.filter((q) => !q.readOnly)) {
      for (const [i, m] of mask(p)) { assert.equal(bits[i] & m, 0, p.key); bits[i] |= m; }
      const { min, max } = paramRange(p);
      for (const v of new Set(p.options ? [p.options[0][0], p.options.at(-1)[0]] : [min, min + 1, (min + max) >> 1, max])) { const d = base.slice(); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); assert.ok(d.every((x, i) => x === base[i] || mask(p).some(([k]) => k === i)), p.key); }
    }
    if (o.key === 'mix') for (let c = 0; c < 8; c++) assert.deepEqual(upTo(384).filter((i) => i > 9 && !bits[10 + 384 * c + i]), def === ads ? [0x120, 0x145, 0x17f] : [0x120, 0x145]);
    if (o.key === 'global') assert.deepEqual(upTo(M.GLOBAL).filter((i) => !bits[i]), upTo(10));
  }
  const show = (k, v, m) => formatParam(P(k, m), v);
  assert.deepEqual([show('c1.volume', 0), show('c8.pan', -20), show('c1.z3high', 60), show('c1.z3high', 128), show('c1.m1Source', 19), show('c1.m1Source', 19, K), show('c1.z20loudBack', 1)], ['-INFINITY', '-20', '60 (C3)', 'to the top', 'MIDI CONTROL D', 'MOD PEDAL', 'BACK']);
  assert.ok(!P('c1.keyboard') && P('c1.keyboard', K)); assert.ok(ads.objects[0].multi.columns.length + 4 === adsk.objects[0].multi.columns.length);
});

test('ADS: sample groups shown while they have keys, kept in rising order, inserted and deleted', async () => {
  const d = M.initMix(), view = (k) => P(k).dynamic(d, {}), hidden = (z) => ['low', 'high', 'softSample', 'loudRef', 'mediumFrom'].map((k) => !!view(`c1.z${z}${k}`).hidden);
  assert.deepEqual([1, 2, 3].map(hidden), [Array(5).fill(false), Array(5).fill(true), Array(5).fill(true)]); assert.equal(readParam(d, P('c1.z1low')), 0);
  writeParam(d, P('c1.z1high'), 40); assert.ok(!hidden(2)[0] && hidden(3)[0]); assert.equal(readParam(d, P('c1.z2low')), 41); assert.deepEqual([view('c1.z2high').min, view('c1.z2high').max], [41, 128]);
  writeParam(d, P('c1.z2high'), 60); assert.deepEqual([view('c1.z1high').min, view('c1.z1high').max], [0, 59]); assert.ok(!hidden(3)[0]);
  const i = M.insertZone(d, 0, 2); assert.deepEqual([1, 2, 3, 4].map((z) => M.channelBytes(i, 0)[0x16 + 14 * (z - 1)]), [40, 60, 62, 128]); assert.deepEqual([1, 2, 3].map((z) => M.channelBytes(M.deleteZone(i, 0, 2), 0)[0x16 + 14 * (z - 1)]), [40, 62, 128]);
  // the last group: never a key of its own, in a message or in what is read from one
  d[10 + 0x120] = 60; const m = M.writeMsg(1, 0, M.channelBytes(d, 0)); assert.equal((m[10 + 2 * 0x120] << 7) | m[11 + 2 * 0x120], 128); assert.equal(ads.rewriteOnSend(m), null);
  const raw = m.with(10 + 2 * 0x120, 0).with(11 + 2 * 0x120, 60); assert.deepEqual([...ads.rewriteOnSend(raw)[0]], m); assert.equal(M.mixPart(raw).data[0x120], 128);
  const x = open(ads), mix = ads.objects[0]; x.api.data = M.initMix(); M.write(x.api.data, 1, 'z1high', 50); x.api.answer = { channel: 1, zone: 1 };
  await mix.actions.find((a) => /^Insert/.test(a.label)).run(x.api); assert.deepEqual([M.highOf(x.api.data, 1, 1), M.highOf(x.api.data, 1, 2)], [50, 52]); assert.equal(x.st.edit[10 + 384 + 0x16 + 14], 52);
  await mix.actions.find((a) => /^Delete/.test(a.label)).run(x.api); assert.equal(M.highOf(x.api.data, 1, 1), 52);
});

test('ADS: messages as the units make them; the ADD-two\'s, damaged and harmful ones', () => {
  const d = anyMix(M, 'A'), [mix, global] = ads.objects, m = M.writeMsg(3, 0, M.channelBytes(d, 2)), T = addTwo._test.M;
  assert.deepEqual([m.length, ...m.slice(0, 10)], [779, 0xf0, 0x30, 2, 0x7f, 0, 3, 0, 0, 3, 0]); assert.deepEqual(M.mixPart(m), { part: 2, data: M.channelBytes(d, 2).slice() });
  assert.deepEqual(mix.sendParam(P('c3.z20softSample'), 0, d)[0].slice(5, 10), [3, 2, 0x22, 0, 2]); assert.deepEqual(mix.sendParam(P('c3.pan'), 0, d).map((x) => x.length), [13, 7]);
  for (const bad of [m.slice(0, -3).concat(0xf7), m.with(10, 2), m.with(2, 3), m.with(3, 20), m.with(5, 9)]) assert.ok(!ads.recognise(bad));
  assert.ok(!ads.recognise(T.writeMsg(1, 0, T.channelBytes(T.initMix(), 0))) && !addTwo.recognise(m)); assert.ok(adsk.recognise(m));
  assert.throws(() => M.storeMixMsg(51)); assert.throws(() => M.storeMixMsg(0));
  for (const cmd of [7, 8, 0x11, 0x14, 0x15, 0x16, 0x17, 0x18]) assert.match(ads.skipOnSend(M.message(cmd, [1])), /erases, loads or saves/);
  assert.ok(ads.skipOnSend(M.message(M.CMD.storeMix, [51])) && ads.skipOnSend(M.storeDrumMsg(8)) && ads.skipOnSend(M.applyMsg(9))); assert.equal(ads.skipOnSend(m), null);
  const all = M.message(M.CMD.write, [0, 0, 0, 3, 0, ...[...d.subarray(10)].flatMap((v) => [v >> 7, v & 127])]), x = open(ads);
  assert.equal(ads.skipOnSend(all), null); const l = ads.rewriteOnSend(all); assert.equal(l.length, 9); x.api.send(l); assert.deepEqual(x.st.edit.subarray(10), d.subarray(10));
  const list = [...M.storeMsgs(d, 7), ...M.mixMsgs(d), ...global.toSyx(M.initGlobal()), M.chainMsg(M.initChain()), M.sampleMsg(M.initSample(4, 'RIM', 99))];
  assert.deepEqual(ads.libraryItems(list).map((i) => [i.label, i.object]), [['Mix 07', 'mix'], ['Mix', 'mix'], ['Settings', 'global'], ['Chain', 'chain'], ['Sample 6', 'sample']]);
  assert.match(ads.sendQuestion(list), /mix \(07\) and their sounds, the mix being played, the settings, the chain, the settings of 1 sample of the ADS/);
  assert.match(adsk.describe(m), /ADS-K mix data, channel 3/); assert.ok(ads.gapAfter(M.applyMsg(0)) > 105 && ads.gapAfter(M.applyMsg(2)) < 40);
});

for (const def of BOTH) test(`${def.deviceIds[0]}: mixes read, listed, stored and dumped, with the settings put back; settings sent only once read`, async () => {
  const m = def._test.M, x = open(def), [mix, global, chain, sample] = def.objects, d = anyMix(m, 'B'), now = anyMix(m, 'C'); x.st.setup[13] = 6; x.st.setup[14] = 0; x.st.chain[0] = 1; x.st.chain[3] = 44;
  const set = x.st.setup.slice(), steps = x.st.chain.slice();
  x.api.send(mix.slots.store(0, 8, x.g.ctx, d)); assert.ok(await mix.slots.stored(x.api, 0, 8, d)); assert.deepEqual([x.st.setup, x.st.chain], [set, steps]);
  x.api.send(mix.sendAll.build(now)); const names = []; await mix.slots.scanBank(x.api, 0, (i, n) => { names[i] = n; }); assert.deepEqual([names.length, names[0], names[8]], [50, 'DEMO KEYS', 'B']); assert.deepEqual(x.st.edit, now);
  assert.equal(def.fullDump.length, 53); assert.ok(def.fullDump.every((s) => s.entry));
  const results = def.fullDump.map((step) => { const b = step.bytes(x.g.ctx), l = (Array.isArray(b[0]) ? b : [b]).flatMap((q) => x.sim.handle(Uint8Array.from(q)) ?? []).filter(step.accept); return { step, messages: l, count: l.length }; });
  def.afterFullDump({ results, send: (q) => x.api.send([q]) }); assert.deepEqual([x.st.edit, x.st.setup, x.st.chain], [now, set, steps]);
  const msgs = results.flatMap((r) => r.messages), items = def.libraryItems(msgs); assert.equal(items.length, 53); assert.ok(m.heldAs(d, items.find((i) => i.label === 'Mix 09').data)); assert.ok(msgs.every((q) => !def.skipOnSend(q) && !def.rewriteOnSend(q)));
  for (const o of [global, chain, sample]) { const e = o.key === 'sample' ? m.initSample(1, 'X', 9) : o.init(), p = o.params.at(-1); assert.equal(o.sendParam(p, 0, e, x.g.ctx), null); x.g.loadedKeys.add(o.key); assert.ok(o.sendParam(p, 0, e, x.g.ctx).flat().length > 30); }
  assert.ok(generatorOf(mix)); x.st.page = false; await assert.rejects(mix.fetch(x.api), /no answer/); await assert.rejects(mix.actions.at(-1).run(x.api), /all 100 sounds/);
});

test('ADS: what a store changes is said: one sound name twice, and long gate times', () => {
  const mix = ads.objects[0], ask = (e) => mix.slots.storeQuestion(0, 0, {}, e), d = M.initMix(); assert.ok(!/several|gate/.test(ask(d)));
  M.setDrumName(d, 7, 'SINE SOFT'); assert.match(ask(d), /"SINE SOFT" is on several channels/);
  const e = M.initMix(); M.write(e, 0, 'e1Gate', 70); M.write(e, 1, 'e2Gate', 70); assert.deepEqual(M.cutGates(e), ['SINE SOFT']); assert.match(ask(e), /64 lower/); const s = M.settled(e); assert.deepEqual([M.read(s, 0, 'e1Gate'), M.read(s, 1, 'e2Gate')], [6, 70]); assert.ok(M.heldAs(e, s) && !M.heldAs(e, e));
});

test('ADS: copy channel, and the translator there and back, between both models and from other kits', () => {
  const d = anyMix(M, 'F'), c = M.copyChannel(d, 1, 5, { midi: false }); assert.equal(M.read(c, 5, 'low'), M.read(d, 5, 'low')); assert.equal(M.read(c, 5, 'ramp'), M.read(d, 1, 'ramp'));
  assert.deepEqual(K.fromCommon(M.toCommon(d), null).data, d); assert.deepEqual(M.toCommon(d).extra.model, 'dynacord-ads'); assert.equal(K.toCommon(d).extra.model, 'dynacord-ads-k');
  const from = (n) => M.fromCommon({ kind: 'rhythm', name: 'Kit', notes: n }, null), few = [{ note: 36, name: 'Kick', level: 0.5, coarse: -3 }, { note: 38, name: 'Snare', pan: 0.5 }, { note: 42, name: 'Closed Hat', muteGroup: 1 }], a = from(few), back = M.toCommon(a.data).notes;
  assert.deepEqual(back.map((n) => [n.note, n.name, n.coarse, n.pan]), [[36, 'Kick', -3, 0], [38, 'Snare', 0, 0.5], [42, 'Closed Hat', 0, 0]]); assert.equal(a.report.dropped.length, 1);
  const many = upTo(30).map((i) => ({ note: 30 + 2 * i, name: `${['Kick', 'Snare', 'Tom', 'Hat', 'Crash', 'Conga'][i % 6]}${i}`, level: 0.4 + 0.02 * i, coarse: i % 3 })), b = from(many), list = M.toCommon(b.data).notes;
  assert.equal(list.length, 30); assert.ok(list.every((n, i) => n.note === many[i].note && Math.abs(n.level - many[i].level) < 0.03 && n.coarse === many[i].coarse)); assert.deepEqual(M.clashes(b.data), []);
  const full = from(upTo(80).map((i) => ({ note: 20 + i, name: `Kick ${i}` }))); assert.equal(M.toCommon(full.data).notes.length, 20); assert.match(full.report.dropped[0], /^60 drum/); assert.equal(full.data[10 + 0x120], 0x80);
});
