// Elka EM-22 (js/devices/defs/elka-em22*.js): settings, messages, Hear edits, the memory, the translator. The checks against the unit's own
// OS: elka-em22-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/elka-em22.js';
import * as D from '../js/devices/defs/elka-em22-data.js';
import { message, parse, askFor } from '../js/devices/defs/elka-em22-messages.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

const [preset, program] = def.objects, P = (k) => D.PARAMS.find((p) => p.key === k), hex = (m) => Buffer.from(m).toString('hex');
/** An open device in demo mode, with what its pages sent. */
function open(channel = 0) {
  const sim = def.simulate(), sent = [], said = [], at = { channel, loaded: new Set() }, g = { get ctx() { return { ...at }; }, objectData: {}, leaveGuards: new Map() };
  const give = (m) => (sim.handle(Uint8Array.from(m)) || []);
  const send = (l) => { for (const m of l ?? []) { sent.push(m); give(m); } };
  return { sim, sent, said, g, send, at, api: { g, get ctx() { return g.ctx; }, send, toast: (t) => said.push(t), confirm: async () => true, refresh() {}, request: async (m, match, dec) => { const a = give(m).find(match); if (!a) throw new Error('no answer'); return dec(a); } } };
}

test('EM-22 settings: 60 of a preset, 15 of a program, every value kept and in its own place', () => {
  assert.deepEqual(D.PARAMS.map((p) => p.number), Array.from({ length: 60 }, (_, i) => i + 1)); assert.equal(D.PROGRAM_PARAMS.length, 15);
  for (const [list, init, tidy] of [[D.PARAMS, D.initPreset, D.tidyPreset], [D.PROGRAM_PARAMS, D.initProgram, D.tidyProgram]]) {
    const base = init(); assert.deepEqual(tidy(base), base);
    for (const p of list) {
      const { min, max } = paramRange(p);
      for (const v of p.options ? p.options.map(([x]) => x) : Array.from({ length: max - min + 1 }, (_, i) => min + i)) {
        const d = base.slice(); writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key); assert.deepEqual(tidy(d), d, `${p.key} ${v}`);
        assert.ok(d.every((x, i) => i === p.offset || x === base[i]), p.key);
      }
    }
  }
  const wild = D.tidyPreset(new Uint8Array(75).fill(255)); assert.equal(wild[74], 0); assert.equal(readParam(wild, P('saw1')), 15);
});

test('EM-22 messages', () => {
  const d = D.initPreset(), m = message('preset', 70, d, { channel: 4 });
  assert.deepEqual([m.length, hex(m.slice(0, 5)), m.at(-1)], [82, 'f02f440646', 0xf7]);
  assert.deepEqual(parse(m).data, d); assert.equal(def.describe(m), 'EM-22 preset 71 INIT');
  assert.deepEqual([askFor('preset', 95, {}), askFor('program', 2, { channel: 1 })].map(hex), ['f02f50065ff7', 'f02f310602f7']);
  for (const bad of [m.slice(0, -1), Uint8Array.from([...m.slice(0, -2), 0xf7]), Uint8Array.from(m, (x, i) => (i === 10 ? x ^ 1 : x)), Uint8Array.from(m, (x, i) => (i === 4 ? 96 : x))]) assert.ok(!def.recognise(bad));
  assert.throws(() => message('preset', 96, d, {})); assert.throws(() => message('program', 0, d, {}));
  // files made on another channel, ROM presets in them, and the question before they are sent
  assert.equal(def.rewriteOnSend(m, { channel: 0 })[0][2], 0x40);
  const rom = message('preset', 3, d, {}), pr = message('program', 0, D.initProgram(), {});
  assert.ok(def.skipOnSend(rom)); assert.ok(!def.skipOnSend(m)); assert.equal(def.sendQuestion([rom]), null);
  assert.equal(def.sendQuestion([m, rom, pr]), 'This replaces preset 71 and program PR 1 of the EM-22. Go on?');
  assert.deepEqual(def.libraryItems([m, pr]).map((x) => [x.label, x.name, x.object]), [['Preset 71', 'INIT', 'preset'], ['Program PR 1', '', 'program']]);
});

test('EM-22 memory: read, store, play', async () => {
  const x = open(1); x.sim.state.now[D.P.ch1] = 3; // listens on channel 2
  assert.equal(D.nameOf(await preset.slots.fetch(x.api, 1, 5)), 'EL PIANO 3');
  const d = D.setName(D.initPreset(), 'MINE'); x.send([preset.slots.store(0, 5, x.g.ctx, d)]);
  assert.deepEqual(x.sim.state.presets[69], d); assert.ok(await preset.slots.stored(x.api, 0, 5, d));
  assert.deepEqual([preset.slots.recall(0, 5, x.g.ctx), preset.slots.recall(1, 5, x.g.ctx)], [[0xc1, 69], [0xc1, 5]]); assert.ok(!preset.slots.writable(1));
  const q = D.initProgram(); q[0] = 70; x.send([program.slots.store(0, 9, x.g.ctx, q)]); x.send(program.slots.recall(0, 9, x.g.ctx));
  assert.deepEqual([x.sim.state.at, x.sim.state.sound], [9, 70]);
  assert.equal(program.slots.name(Uint8Array.from(q, (v, i) => (i === 15 ? 1 : v))), 'Preset 70 + BASS 1');
  x.at.channel = 5; await assert.rejects(preset.slots.fetch(x.api, 0, 0), 'another channel: silent');
});

test('EM-22 Hear edits: plays from the last place, which comes back', async () => {
  for (const [obj, list, at] of [[preset, 'presets', 95], [program, 'programs', 15]]) {
    const x = open(2); x.sim.state.now[D.P.ch1] = 5; const before = x.sim.state[list][at].slice(), d = obj.init(), [on, off] = obj.actions;
    const p = obj.params.find((q) => q.key === (at === 95 ? 'cutoff' : 'balance')); writeParam(d, p, 11);
    assert.equal(obj.sendParam(p, 11, d, x.g.ctx), null, 'silent until it is switched on');
    x.g.objectData[obj.key] = obj.init(); await on.run(x.api); assert.ok(off.available(x.g) && !on.available(x.g));
    x.send(obj.sendParam(p, 11, d, x.g.ctx));
    if (at === 95) assert.deepEqual(x.sim.state.edit, d); else { assert.equal(x.sim.state.now[2], 11); assert.equal(x.sim.state.now[D.P.ch1], 5, 'on the channel of the page'); }
    if (at === 95) assert.deepEqual(await obj.generator.playInto.read(x.api, 95), before, 'the generator keeps the same');
    const mine = obj.init(); x.send([obj.slots.store(0, at === 95 ? 31 : 15, x.g.ctx, mine)]); // stored there meanwhile: that comes back
    const [guard] = [...x.g.leaveGuards.values()]; assert.ok(guard.asks()); await guard.ask();
    assert.deepEqual(x.sim.state[list][at], mine); assert.ok(!off.available(x.g)); assert.equal(x.g.leaveGuards.size, 0);
  }
});

test('EM-22 names', () => {
  const n = preset.nameField, d = D.initPreset(); assert.equal(n.length, 10); assert.ok(n.allow(65) && !n.allow(97));
  n.set(d, 'LONG NAME 1'); assert.equal(n.get(d), 'LONG NAME'); n.set(d, 'A'); assert.equal(n.get(d), 'A'); assert.equal(d[74], 0);
});

test('EM-22 complete dump: 112 answers of the demo unit', () => {
  const sim = def.simulate(), all = def.fullDump.map((s) => { const [a] = sim.handle(Uint8Array.from(s.bytes({ channel: 0 }))); assert.ok(s.accept(a), s.label); return a; });
  assert.equal(all.length, 112); assert.equal(def.libraryItems(all).length, 112); assert.deepEqual([...new Set(def.fullDump.map((s) => s.entry))], ['Presets 65-96', 'Programs', 'ROM presets 1-64']);
});

test('EM-22 translator: its own back unchanged, others near', () => {
  const sim = def.simulate();
  for (const d of sim.state.presets) {
    const c = preset.toCommon(d); assert.equal(c.kind, 'patch'); assert.deepEqual(preset.fromCommon(JSON.parse(JSON.stringify(c)), D.initPreset()).data, d);
    const { extra, ...plain } = c, { data } = preset.fromCommon(plain, D.initPreset()); assert.deepEqual(D.tidyPreset(data), data);
    for (const k of ['cutoff', 'reso', 'a1', 's1', 'r1', 'lfoRate', 'fDep', 'fPol']) assert.equal(readParam(data, P(k)), readParam(d, P(k)), k);
  }
  const { data, report } = preset.fromCommon({ model: 1, kind: 'patch', name: 'Bass #1', osc: [{ wave: 'saw', level: 1, coarse: -12 }, { wave: 'square', level: 0.5, coarse: 7, fine: 10 }], filter: { cutoff: 0.5, envDepth: -0.4, env: { attack: 0, decay: 0.5, sustain: 0.2, release: 0.3 } }, lfo: [{ wave: 'square', rate: 0.5 }] }, D.initPreset());
  const v = (k) => readParam(data, P(k));
  assert.equal(D.nameOf(data), 'BASS #1'); assert.deepEqual([v('range1'), v('saw1'), v('pulse1'), v('saw2'), v('range2'), D.SHOWN.semi(v('tune2')), v('fPol'), v('lfoWave'), v('a2')], [0, 2, 0, 0, 1, 7, 0, 2, 127]); assert.ok(v('pulse2') > 0 && v('bal') > 32 && v('detune') > 0);
  assert.ok(report.mapped.length > 5);
  const q = D.initProgram(); q[13] = 40; assert.deepEqual(program.fromCommon(program.toCommon(q), D.initProgram()).data, q);
  assert.ok(program.fromCommon({ kind: 'performance' }, D.initProgram()).report.dropped.length);
});
