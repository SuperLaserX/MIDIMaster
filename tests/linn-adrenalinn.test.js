// The Roger Linn AdrenaLinn, II and III editors without a unit: values, texts, messages, files, the demo unit. The III against its own OS: linn-adrenalinn-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import one, { MODEL as M1 } from '../js/devices/defs/linn-adrenalinn.js';
import two, { MODEL as M2, EFFECTS as E2 } from '../js/devices/defs/linn-adrenalinn-ii.js';
import three, { MODEL as M3, EFFECTS as E3, SWITCH } from '../js/devices/defs/linn-adrenalinn-iii.js';
import { ID, pack, unpack, heard, delayMs } from '../js/devices/defs/linn-adrenalinn-common.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';

const MODELS = [[one, M1], [two, M2], [three, M3]], view = (p, d, ctx = {}) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p), hex = (b) => [...b].map((x) => x.toString(16).padStart(2, '0')).join(' ');
function rig(def) {
  const { preset, beat, system } = def._test, sim = def.simulate(), on = new Set(), sent = [], g = { objectData: {}, def, transport: { on: (_, f) => (on.add(f), () => on.delete(f)) } }; g.ctx = { channel: 0, names: {}, loaded: new Set(), get data() { return g.objectData; } };
  g.client = { send: async (b) => { sent.push(b); assert.equal(def.skipOnSend(b), null, hex(b).slice(0, 60)); for (const r of sim.handle(b)) for (const f of [...on]) f(r); } };
  const run = async (l) => { for (const b of l[0]?.length ? l : [l]) await g.client.send(b); };
  return { sim, g, sent, run, preset, beat, system, api: { g, get ctx() { return g.ctx; }, toast() {} } };
}

test('AdrenaLinn: packing and the documented messages', () => {
  assert.deepEqual(pack([0x80, 1, 0x82, 3, 4, 5, 0x86, 0xff]), [0x45, 0, 1, 2, 3, 4, 5, 6, 1, 0x7f]);
  for (const n of [14, 44, 46, 56, 64]) { const d = Uint8Array.from({ length: n }, (_, i) => (i * 37) & 255); assert.deepEqual(unpack(pack(d), n), d); assert.equal(unpack(pack(d).slice(1), n), null); }
  assert.equal(hex(three._test.X.pick(ID.pickPreset, 137)), 'f0 00 01 37 03 01 09 09 08 f7'); assert.equal(hex(two._test.X.pick(ID.pickPreset, 99)), 'f0 00 01 37 02 01 09 63 f7'); assert.equal(hex(one._test.X.one(3, 1, 3)), 'f0 00 01 37 01 01 01 03 01 03 00 f7');
  assert.equal(one._test.preset.toSyx(one._test.preset.init()).length, 64 + 8); assert.equal(two._test.preset.toSyx(two._test.preset.init()).length, 74 + 8); assert.equal(two._test.beat.toSyx(two._test.beat.init()).length, 51 + 8); assert.equal(two._test.system.toSyx(two._test.system.init()).length, 16 + 8);
});

test('AdrenaLinn: every setting has a text, keeps its value, and the text gives it back', () => {
  for (const [def] of MODELS) for (const o of def.objects) for (let round = 0; round < 3; round++) {
    const d = o.init(); if (o.key === 'preset') writeParam(d, o.params[0], round * 2);
    for (const p of o.params) {
      const v = view(p, d); assert.ok(p.help !== p.label); if (v.hidden) continue; const values = v.options ? v.options.map(([x]) => x) : Array.from({ length: v.max - v.min + 1 }, (_, i) => v.min + i);
      const keep = readParam(d, v); for (const x of values.length > 40 ? values.filter((_, i) => i % 7 === 0 || i > values.length - 25) : values) { writeParam(d, v, x); assert.equal(readParam(d, v), x, `${def.coverage.slice(-40)} ${p.key} ${x}`); const t = formatParam(v, x); assert.ok(t && !/undefined|NaN/.test(t), `${p.key} ${x} ${t}`); if (v.parse && !v.options) assert.equal(v.parse(t), x, `${p.key} ${t}`); }
      writeParam(d, v, keep);
    }
  }
  assert.equal(new Set(SWITCH).size, 55); assert.deepEqual(E3.map((e) => e[1].length), [6, 7, 7, 2, 3, 6, 3, 21, 21, 21, 12, 7, 2, 6, 5, 6, 5, 5]); assert.deepEqual(E2.map((e) => e[1].length), [4, 7, 7, 2, 3, 4, 3, 21, 21, 21, 12, 7, 2, 14]); assert.deepEqual([0, 10, 11, 99].map(delayMs), [0, 100, 130, 2800]);
});

test('AdrenaLinn: the demo units read, edit, send, store, fetch and name', async () => {
  for (const [def, M] of MODELS) {
    const { sim, g, api, run, sent, preset, beat, system } = rig(def), all = [[system, 'system'], [preset, 'edit'], [beat, 'beat']];
    const get = async (o) => { if (o.fetch) return o.fetch(api); let got = null; const f = (b) => { if (o.match(b)) got = o.decode(b); }; const off = g.transport.on('', f); await run(o.request()); off(); return got; };
    for (const [o, k] of all) { const d = await get(o); assert.deepEqual(d, sim.state[k], `${M.name} ${k}`); g.objectData[o.key] = Uint8Array.from(d); g.ctx.loaded.add(o.key); }
    for (const [o, k] of all) { // one setting by itself, then the whole page
      const p = o.params.find((q) => ({ preset: 'drive', beat: 'volume', system: 'volume' })[o.key] === q.key), d = g.objectData[o.key]; writeParam(d, p, 17); sent.length = 0; await run(o.sendParam(p, 17, d, g.ctx)); assert.equal(sent[0][6], ID.one); assert.equal(sim.state[k][p.at], d[p.at]);
      for (const q of o.params) { const v = view(q, d); if (!v.hidden && !['preset', 'beat', 'drumbeat', 'tempo', 'tempo_source', 'sets_beat'].includes(q.key)) writeParam(d, v, v.options ? v.options.at(-1)[0] : v.max); } await run(o.sendAll.build(d, g.ctx)); assert.deepEqual(sim.state[k], d, `${M.name} ${k} whole`);
      assert.deepEqual(o.fromSyx(o.toSyx(d).join(' ').split(/(?<= 247) /).map((t) => Uint8Array.from(t.split(' ').map(Number)))), d, `${M.name} ${k} file`);
    }
    for (const o of [preset, beat]) {
      const d = Uint8Array.from(g.objectData[o.key]); if (o === beat) d[8] = 77; else if (M.presetTempo) d[M.presetTempo] = 88;
      await run(o.slots.store(0, 9, g.ctx, d)); assert.equal(await o.slots.stored(api, 0, 9, d), true, `${M.name} ${o.key}`); assert.deepEqual(await o.slots.fetch(api, 0, 9), d); assert.match(o.slots.storeQuestion(0, 9), M === M3 ? / 9\?/ : / U09\?/);
      const names = []; await o.slots.scanBank(api, 0, (i, t) => { names[i] = t; }); assert.equal(names.length, M.count); assert.equal(names[9], o.name(d)); assert.ok(names.every(Boolean));
      if (M.banks[1]) { assert.equal(o.slots.writable(1), false); assert.deepEqual(o.slots.store(1, 3, g.ctx, d), []); await o.slots.fetch(api, 1, 3); assert.equal(sim.state.system[o === preset ? 0 : 1], 3); await run(o.sendAll.build(d, g.ctx)); }
    }
    for (const s of def.fullDump) { let got = null; const off = g.transport.on('', (b) => { got = b; }); await run(s.bytes); off(); assert.ok(got && s.accept(got) && def.recognise(got), s.label); }
  }
});

test('AdrenaLinn (first): a factory number in use, everything in one message', async () => {
  const { sim, g, api, preset, beat, system, run } = rig(one); let dump = null; const off = g.transport.on('', (b) => { dump = b; }); await run(one._test.X.msg(ID.askAll)); off();
  assert.deepEqual(one.libraryItems([dump]).map((x) => x.label), ['Whole memory']); assert.match(one.sendQuestion([dump]).title, /Replace the memory/); assert.equal(one.skipOnSend(dump), null); assert.match(one.skipOnSend(dump.slice(0, 200).fill(0xf7, 199)), /damaged/); assert.deepEqual(system.fromSyx([dump]), sim.state.system);
  sim.state.system[0] = 4; await assert.rejects(preset.fetch(api), /factory preset/); await beat.fetch(api); const d = Uint8Array.from(sim.state.system); d[0] = 142; await run(system.sendParam(system.params[0], 142, d, g.ctx)); assert.deepEqual(await preset.fetch(api), sim.state.edit);
});

test('AdrenaLinn: factory start, updates, raw access and damaged messages are never sent', () => {
  for (const [def, M] of MODELS) {
    const { X } = def._test; for (const i of [0x13, 0x7a, 0x16, 0x10, 0x12, 0x20, 0x00]) assert.ok(def.skipOnSend(X.msg(i, [0])), `${M.name} ${i}`); assert.ok(def.skipOnSend(X.one(7, 0, 0))); assert.ok(def.skipOnSend(X.msg(ID.one, [0, 1])));
    assert.match(def.skipOnSend(X.msg(ID.preset, [1, 2, 3])), /damaged/); assert.equal(def.skipOnSend([0xf0, 0x41, 0xf7]), null); assert.equal(def.skipOnSend(def._test.preset.toSyx(def._test.preset.init())), null); assert.match(def.sendQuestion([X.all(ID.preset, def._test.preset.init())]).text, /one in use/);
  }
  for (const def of [two, three]) for (const i of [ID.all, ID.askAll]) assert.ok(def.skipOnSend(def._test.X.msg(i))); assert.equal(one.recognise(three._test.preset.toSyx(three._test.preset.init())), false);
});

test('AdrenaLinn: a pattern there and back at each timebase, stored on the unit', async () => {
  for (const [def, M] of MODELS) {
    const { api, g, sim } = rig(def), G = def.groove.patterns;
    for (const [base, steps] of [[0, 16], [1, 24], [2, 32], [4, 32]]) {
      const v = M.user + base, d = def._test.beat.init(); d[3] = base; sim.state.beats.set(v, d); const p = await G.read(api, 0, base); assert.equal(p.length, steps); assert.equal(heard(base).length, steps);
      p.tempo = 97; p.events = Array.from({ length: steps }, (_, tick) => ({ part: 'drums', tick, gate: 1, note: [36, 38, 40, 41, 43, 45][tick % 6], vel: 100 })); assert.deepEqual(await G.write(api, 0, base, p), []);
      const back = G.open({ g }, 0, base); assert.equal(back.tempo, 97); assert.deepEqual(back.events.map((e) => [e.tick, e.note]), p.events.map((e) => [e.tick, e.note])); assert.equal(sim.state.beats.get(v)[8], 97); assert.deepEqual(await G.current(api), { bank: 0, index: base });
    }
    assert.equal(def.groove.kits(null, { g }).map.length, 6); assert.equal(def.groove.audition('drums', 36, 100, g.ctx).length, M === M3 ? 2 : 0);
  }
});

test('AdrenaLinn: erased memory of the unit is shown as empty', async () => {
  const { sim, api, beat, preset } = rig(three); sim.state.beats.set(199, new Uint8Array(44).fill(255)); const names = []; await beat.slots.scanBank(api, 0, (i, t) => { names[i] = t; }); assert.equal(names[199], 'Empty'); assert.deepEqual((await three.groove.patterns.read(api, 0, 199)).events, []);
  assert.deepEqual(three.libraryItems([three._test.X.all(ID.beat, new Uint8Array(44).fill(255)), preset.toSyx(preset.init())]).map((x) => x.object), ['preset']);
});

test('AdrenaLinn: the Head Library form keeps own presets exactly and takes effects of others', () => {
  for (const [def, M] of MODELS) {
    const { preset, beat } = def._test; for (let n = 0; n < 60; n++) { const d = M.demoPreset(M.user + n), c = preset.toCommon(d); assert.ok(Object.keys(c.effects).length && c.name, `${M.name} ${n}`); assert.deepEqual(preset.fromCommon(c, preset.init()).data, d); }
    const f = preset.fromCommon({ kind: 'effect', name: 'X', effects: { chorus: { type: 'CHORUS', level: 0.5 }, delay: { type: 'DELAY', level: 0.4, ms: 400, feedback: 0.3 }, reverb: { type: 'HALL', level: 0.3, seconds: 2 }, drive: { type: 'OVERDRIVE', level: 0.6 } } }), c = preset.toCommon(f.data);
    assert.ok(Math.abs(c.effects.delay.ms - 400) < 20); assert.ok(Math.abs(c.effects.drive.level - 0.6) < 0.02); assert.match(c.effects.modulation.type, /CHORUS|FLANGER/); assert.equal(!!c.effects.reverb, M === M3); assert.equal(f.report.dropped.length > 0, M !== M3);
    for (const p of preset.params) { const v = view(p, f.data); if (v.hidden) continue; const x = readParam(f.data, v); assert.ok(v.options ? v.options.some(([y]) => y === x) : x >= v.min && x <= v.max, `${M.name} ${p.key} ${x}`); }
    assert.ok(preset.fromCommon({ kind: 'effect', effects: {} }).report.dropped.length); const b = beat.toCommon(beat.init()); assert.deepEqual(beat.fromCommon(b).data, beat.init()); for (const [other] of MODELS) { const x = other._test.beat.fromCommon(b).data; assert.equal(x[1], other._test.beat.init()[1]); }
  }
});
