// Dynacord ADD-two (js/devices/defs/dynacord-addtwo*.js): bytes, messages, mixes chosen and stored, dumps, translator.
// tests/dynacord-addtwo-emu.test.js checks the same against the unit's own OS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/dynacord-addtwo.js';
import addOne from '../js/devices/defs/dynacord-addone.js';
import * as M from '../js/devices/defs/dynacord-addtwo-data.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { generatorOf } from '../js/devices/generic/generator.js';
import { step as nextSeed } from './helpers/random.js';

const [mix, global, chain, sample] = def.objects, P = (k) => M.PARAMS.find((p) => p.key === k);
let seed = 5; const rnd = (n) => { seed = nextSeed(seed); return (seed >> 8) % n; };
function anyMix(name) {
  const d = M.emptyMix(name);
  for (const p of M.PARAMS) { const { min, max } = paramRange(p); writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : min + rnd(max - min + 1)); }
  for (let c = 0; c < 16; c++) M.setDrumName(d, c, c === 6 ? '' : `${name} ${c + 1}`);
  return d;
}
function open() {
  const sim = def.simulate(), sent = [], g = { loadedKeys: new Set() };
  g.ctx = { channel: 0, loaded: g.loadedKeys, names: {}, data: {} };
  const send = (l) => { for (const m of l) { sent.push(m); sim.handle(Uint8Array.from(m)); } };
  const api = { g, ctx: g.ctx, send, confirm: async (_t, x) => { api.asked = x; return true; }, setData(d) { api.data = d; }, request: async (b, match, map) => { const r = sim.handle(Uint8Array.from(b))?.find(match); if (!r) throw new Error('no answer'); return map(r); } };
  return { sim, st: sim.state, sent, g, api };
}

test('ADD-two: every value kept in its own bits; the bytes left are the ones the unit never shows', () => {
  const mask = (p) => (p.size === 2 ? [[p.offset, 3], [p.offset + 1, 255]] : p.size ? M.upTo(p.size).map((i) => [p.offset + i, 127]) : [[p.offset, (((1 << (p.bits || 8)) - 1) << (p.shift || 0)) & 255]]);
  for (const o of def.objects) {
    const bits = new Uint8Array(o.size), base = o.key === 'sample' ? M.initSample(3, 'A', 5000) : o.init();
    for (const p of o.params) {
      if (o.key !== 'sample') for (const [i, m] of mask(p)) { assert.equal(bits[i] & m, 0, p.key); bits[i] |= m; }
      const { min, max } = paramRange(p);
      for (const v of new Set(p.options ? [p.options[0][0], p.options.at(-1)[0]] : [min, min + 1, (min + max) >> 1, max])) { const d = base.slice(); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); if (o.key !== 'sample') assert.ok(d.every((x, i) => x === base[i] || mask(p).some(([k]) => k === i)), p.key); }
    }
    if (o.key === 'mix') for (let c = 0; c < 16; c++) assert.deepEqual(M.upTo(128).filter((i) => i > 9 && !bits[10 + 128 * c + i]), [0x3f, 0x79, 0x7a, 0x7b, 0x7c, 0x7d, 0x7e, 0x7f]);
    if (o.key === 'global') assert.deepEqual(M.upTo(M.GLOBAL).filter((i) => !bits[i]), M.upTo(10));
    if (o.key === 'chain') assert.ok(bits.every(Boolean));
  }
  const show = (k, v) => formatParam(P(k), v);
  assert.deepEqual([show('c1.volume', 0), show('c1.volume', 40), show('c16.pan', -20), show('c1.repeats', 63), show('c1.octave', -4), show('c1.low', 60), show('c2.l1Trig', 3)], ['-INFINITY', '+00 dB', '-20', 'INF', '-4', '60 (C3)', 'SYNC & RETRIGGER']);
});

test('ADD-two: messages as the unit makes them; the Add One\'s, damaged and harmful ones', () => {
  const d = anyMix('A'), m = M.writeMsg(3, 0, M.channelBytes(d, 2));
  assert.deepEqual([m.length, ...m.slice(0, 9)], [266, 0xf0, 0x30, 3, 0x7f, 0, 3, 0, 1, 0]); assert.deepEqual(M.mixPart(m), { part: 2, data: M.channelBytes(d, 2).slice() });
  assert.deepEqual(mix.sendParam(P('c3.softSample'), 0, d).map((x) => x.length), [14, 7]); assert.deepEqual(mix.sendParam(P('c3.pan'), 0, d)[1], [0xf0, 0x30, 3, 0x7f, 1, 3, 0xf7]);
  for (const bad of [m.slice(0, -3).concat(0xf7), m.with(9, 2), m.with(2, 2), m.with(1, 0x33), m.with(3, 20), m.with(5, 17)]) assert.ok(!def.recognise(bad));
  assert.ok(!def.recognise(addOne.objects[0].slots.store(0, 5, {}, addOne.objects[0].init()))); assert.ok(!addOne.recognise(m));
  assert.throws(() => M.storeMixMsg(51)); assert.throws(() => M.storeMixMsg(0));
  for (const cmd of [7, 8, 0x11, 0x14, 0x16, 0x17, 0x18]) assert.match(def.skipOnSend(M.message(cmd, [1])), /erases, loads or saves/);
  assert.ok(def.skipOnSend(M.message(M.CMD.storeMix, [51]))); assert.equal(def.skipOnSend(m), null);
  // the unit's answer with all channels becomes one message a channel
  const all = M.message(M.CMD.write, [0, 0, 1, 0, ...[...d.subarray(10)].flatMap((v) => [v >> 7, v & 127])]), x = open();
  assert.equal(def.skipOnSend(all), null); const l = def.rewriteOnSend(all); assert.equal(l.length, 17); x.api.send(l); assert.deepEqual(x.st.edit.subarray(10), d.subarray(10));
  const list = [...M.storeMsgs(d, 7), ...M.mixMsgs(d), ...global.toSyx(M.initGlobal()), M.chainMsg(M.initChain()), M.sampleMsg(M.initSample(4, 'RIM', 99))];
  assert.deepEqual(def.libraryItems(list).map((i) => [i.label, i.object]), [['Mix 07', 'mix'], ['Mix', 'mix'], ['Settings', 'global'], ['Chain', 'chain'], ['Sample 6', 'sample']]);
  assert.match(def.sendQuestion(list), /mix \(07\) and their drums, the mix being played, the settings, the chain, the settings of 1 sample of/);
  assert.match(def.describe(m), /channel 3/); assert.ok(def.gapAfter(M.applyMsg(0)) > 170 && def.gapAfter(M.applyMsg(2)) < 40);
});

test('ADD-two: mixes read, listed and stored through program changes, with its settings put back', async () => {
  const x = open(), d = anyMix('B'), now = anyMix('C'); x.st.setup[M.SET.programChange] = 0; x.st.setup[M.SET.basic] = 6; x.st.chain[0] = 1; x.st.chain[3] = 44;
  const set = x.st.setup.slice(), steps = x.st.chain.slice();
  x.api.send(mix.slots.store(0, 8, x.g.ctx, d)); assert.ok(await mix.slots.stored(x.api, 0, 8, d)); assert.deepEqual([x.st.setup, x.st.chain], [set, steps]);
  x.api.send(mix.sendAll.build(now)); const names = []; await mix.slots.scanBank(x.api, 0, (i, n) => { names[i] = n; });
  assert.deepEqual([names.length, names[0], names[8]], [50, 'DEMO KIT', 'B']); assert.deepEqual(x.st.edit, now); assert.deepEqual([x.st.setup, x.st.chain], [set, steps]);
  await mix.actions[2].run(x.api); assert.match(x.api.asked, /^\d+ of 100: /);
  x.st.page = false; await assert.rejects(mix.fetch(x.api), /no answer/);
});

test('ADD-two: what a store changes is said and expected: one drum name twice, and long gate times', () => {
  const d = M.initMix(), ask = (e) => mix.slots.storeQuestion(0, 0, {}, e); assert.ok(!/several|gate/.test(ask(d)));
  M.setDrumName(d, 9, 'SINE LOW'); M.write(d, 9, 'ramp', 5); assert.deepEqual(M.clashes(d), ['SINE LOW']); assert.match(ask(d), /"SINE LOW" is on several channels/); assert.equal(M.read(M.settled(d), 0, 'ramp'), 5);
  const e = M.initMix(); M.write(e, 1, 'e1Gate', 70); M.write(e, 2, 'e2Gate', 70); M.write(e, 3, 'e3Gate', 99); assert.deepEqual(M.cutGates(e), ['SINE MID', 'SINE TICK']); assert.match(ask(e), /64 lower/);
  const s = M.settled(e); assert.deepEqual([M.read(s, 1, 'e1Gate'), M.read(s, 2, 'e2Gate'), M.read(s, 3, 'e3Gate')], [6, 70, 35]); assert.ok(M.heldAs(e, s) && !M.heldAs(e, e));
  // every one of channels 1-8 is stored by itself, empty or not: else the unit stores 8 to 1 over the others
  assert.deepEqual(M.storeMsgs(e, 1).filter((m) => m[4] === M.CMD.storeDrum).map((m) => m[5]), M.upTo(8));
});

test('ADD-two: the complete dump holds messages that store what was read', async () => {
  const x = open(), d = anyMix('D'); x.api.send(mix.slots.store(0, 49, x.g.ctx, d)); const now = anyMix('E'); x.api.send(M.mixMsgs(now)); x.st.chain[0] = 1;
  assert.equal(def.fullDump.length, 53); assert.ok(def.fullDump.every((s) => s.entry));
  const results = def.fullDump.map((step) => { const messages = step.bytes(x.g.ctx); const l = (Array.isArray(messages[0]) ? messages : [messages]).flatMap((m) => x.sim.handle(Uint8Array.from(m)) ?? []).filter(step.accept); return { step, messages: l, count: l.length }; });
  def.afterFullDump({ results, send: (m) => x.api.send([m]) }); assert.deepEqual(x.st.edit, now); assert.equal(x.st.chain[0], 1);
  const msgs = results.flatMap((r) => r.messages), items = def.libraryItems(msgs); assert.equal(items.length, 53); assert.ok(M.heldAs(d, items.find((i) => i.label === 'Mix 50').data)); assert.ok(msgs.every((m) => !def.skipOnSend(m) && !def.rewriteOnSend(m)));
});

test('ADD-two: settings, chain and samples are sent only once read; samples by their numbers', async () => {
  const x = open();
  for (const o of [global, chain, sample]) {
    const e = o.key === 'sample' ? M.initSample(1, 'X', 9) : o.init(), p = o.params.at(-1); assert.equal(o.sendParam(p, 0, e, x.g.ctx), null); assert.ok(o.warning(x.g.ctx));
    x.g.loadedKeys.add(o.key); assert.equal(o.warning(x.g.ctx), null); assert.ok(o.sendParam(p, 0, e, x.g.ctx).length > 40);
  }
  const names = []; await sample.slots.scanBank(x.api, 0, (i, n) => { names[i] = n; }); assert.deepEqual(names, ['BASSDRUM', 'SNARE 1', 'HIHAT CL', 'TOM LOW']);
  const d = await sample.slots.fetch(x.api, 0, 2); assert.equal(sample.slots.slotLabel(0, 2), '4'); M.sampleName.set(d, 'HAT'); x.api.send([sample.nameField.send(d, x.g.ctx)]); assert.equal(M.sampleName.get(x.st.samples[2]), 'HAT');
  const o = P('c1.softSample').dynamic(M.initMix(), { names: { sample: new Map(names.map((n, i) => [`0:${i}`, n])) } }).options; assert.deepEqual(o.map(([, t]) => t), ['no sample', '1 SINE WAVE', '2 BASSDRUM', '3 SNARE 1', '4 HIHAT CL', '5 TOM LOW']);
  assert.ok(generatorOf(mix)); assert.equal(chain.params[1].dynamic(null, { names: { mix: new Map([['0:3', 'ROCK']]) } }).options.find(([v]) => v === 4)[1].includes('ROCK'), true);
});

test('ADD-two: copy channel, and the translator there and back', () => {
  const d = anyMix('F'), c = M.copyChannel(d, 1, 5, { midi: false }); assert.equal(M.read(c, 5, 'low'), M.read(d, 5, 'low')); assert.equal(M.read(c, 5, 'ramp'), M.read(d, 1, 'ramp')); assert.deepEqual(M.channelBytes(M.copyChannel(d, 1, 5), 5), M.channelBytes(d, 1));
  const common = M.toCommon(d); assert.deepEqual(M.fromCommon(common, null).data, d);
  const i = M.initMix(); assert.ok(M.upTo(16).every((k) => formatParam(P(`c${k + 1}.volume`), M.read(i, k, 'volume')) === '+00 dB'), 'Init is heard'); assert.ok(Object.values(chain.groupInfo).every((x) => x.steps === false));
  const plain = M.toCommon(i); assert.deepEqual(plain.notes.map((n) => [n.note, n.name, n.coarse]), [[36, 'SINE LOW', -12], [41, 'SINE MID', 0], [42, 'SINE TICK', 12], [45, 'SINE HIGH', 7]]);
  delete plain.extra; const again = M.toCommon(M.fromCommon(plain, i).data); assert.deepEqual(again.notes, plain.notes);
  const r = M.fromCommon({ kind: 'rhythm', name: 'Kit', notes: M.upTo(20).map((k) => ({ note: 35 + k, name: ['Kick 1', 'Snare A', 'Closed Hat', 'Low Tom', 'Conga'][k % 5], muteGroup: 1 })) }, null);
  assert.equal(M.upTo(16).filter((k) => M.inUse(r.data, k)).length, 16); assert.equal(new Set(M.upTo(16).map((k) => M.drumName(r.data, k))).size, 16); assert.deepEqual(M.clashes(r.data), []); assert.equal(r.report.dropped.length, 2);
});
