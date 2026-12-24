// The Alesis QuadraSynth, S4 and S4 Plus (js/devices/defs/alesis-quadra.js), built from documents and EPROM data: every
// parameter's place, the message formats, the demo units, the program with its effect's number, and the exchange with the QS line.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import { firmware, NO_FIRMWARE } from './helpers/firmware.js';
import { msg, getName } from '../js/devices/defs/alesis-qs-common.js';
import { getBits } from '../js/devices/defs/alesis-qs-params.js';
import * as DATA from '../js/devices/defs/alesis-quadra-data.js';
import quadra from '../js/devices/defs/alesis-quadrasynth.js';
import s4 from '../js/devices/defs/alesis-s4.js';
import s4plus from '../js/devices/defs/alesis-s4plus.js';
import qs8 from '../js/devices/defs/alesis-qs8.js';

const ALL = { quadra, s4, s4plus }, OLD = { quadra, s4 };
const obj = (def, key) => def.objects.find((o) => o.key === key), par = (def, o, key) => obj(def, o).params.find((p) => p.key === key);
const eq = (a, b, m = 'the same bytes') => assert.deepEqual(Array.from(a), Array.from(b), m);
const list = (o) => (!o ? [] : Array.isArray(o[0]) ? o : [o]);
function device(def) {
  def._test.unit.part = 0; def._test.last.at = -Infinity; def._test.last.mode = null;
  const sim = def.simulate(), sent = [], run = (b) => { sent.push(Array.from(b)); return sim.handle(Uint8Array.from(b)) || []; };
  const g = { objectData: {}, setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); } }, ctx = { channel: 0, data: g.objectData, loaded: new Set(['program', 'mix', 'global']) };
  const api = { g, ctx, send: (o) => { for (const m of list(o)) run(m); }, request: async (b, match, decode) => { const r = run(b).find((x) => match(Uint8Array.from(x))); if (!r) throw new Error('no reply'); return decode(Uint8Array.from(r), ctx); }, setData() {} };
  const set = (o, key, v) => { const p = par(def, o, key), d = (g.objectData[o] ??= obj(def, o).init()); writeParam(d, p, v); const out = list(p.send(readParam(d, p), ctx, d)); api.send(out); return out; };
  return { sim, sent, g, api, ctx, set };
}
async function fast(f) { const real = globalThis.setTimeout; globalThis.setTimeout = (cb, _ms, ...a) => real(cb, 0, ...a); try { return await f(); } finally { globalThis.setTimeout = real; } }

test('QuadraSynth: every parameter reads back what is written and touches no other bit', () => {
  for (const def of Object.values(ALL)) for (const o of def.objects) {
    const bases = [o.init()];
    if (o.key === 'program') { const d = o.init(); writeParam(d, o.params.find((p) => p.key === 's1.type'), 1); bases.push(d); for (const [c] of o.params.find((p) => p.key === 'fx.config').options) { const e = o.init(); writeParam(e, o.params.find((p) => p.key === 'fx.config'), c); bases.push(e); } }
    for (const base of bases) for (const p of o.params) {
      if (p.relayout || /^s[234]\./.test(p.key) || p.dynamic?.(base, {}).hidden) continue;
      const d = Uint8Array.from(base), { min, max } = paramRange(p), was = readParam(d, p);
      for (const v of [min, max]) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${def.objects[0].size} ${p.key} ${v}`); }
      writeParam(d, p, was); eq(d, base, p.key);
    }
  }
});

test('QuadraSynth: the places, limits and addresses of the maker\'s document', () => {
  const p = obj(quadra, 'program'), at = (o, key, v) => { const d = new Uint8Array(o.size); writeParam(d, o.params.find((x) => x.key === key), v); return [...d].flatMap((b, i) => (b ? [[i, b]] : [])); };
  const m = obj(quadra, 'mix'), sound1 = 10; // sound 1 starts at byte 10; the mix's channels at byte 11
  assert.deepEqual(at(p, 's1.vol', 1), [[sound1 + 1, 0x40]]); // 1:6
  assert.deepEqual(at(p, 's1.aenv.level', 1), [[sound1 + 73, 0x04]]); // 73:2
  assert.deepEqual(at(m, 'ch1.vol', 1), [[12, 0x02]]); // 12:1
  assert.deepEqual(at(m, 'ch1.group', 1), [[17, 0x80]]); // 17:7
  assert.deepEqual(at(m, 'ch2.on', 1), [[19, 0x01]]); // 7 bytes on
  assert.deepEqual(at(m, 'fxpc', 1), [[1, 0x01]]);
  assert.deepEqual(at(m, 'fxch', 15), [[1, 0x1e]]);
  for (const def of Object.values(OLD)) {
    const { set } = device(def), body = (r) => r.at(-1).slice(5, -1);
    eq(body(set('program', 's1.aenv.attack', 50)), [0x10, 0x4f, 0, 0, 50]); // function 15
    eq(body(set('program', 's1.plfo.speed', 9)), [0x10, 0x4a, 0, 2, 9]); // function 10
    eq(body(set('mix', 'ch3.group', 0)), [0x10, 0x24, 1, 0x16, 0]);
    eq(body(set('mix', 'ch1.program', 128 + 7)), [0x10, 0x20, 0, 0, 7]); // the bank first, then the number
    eq(body(set('mix', 'fxch', 4)), [0x10, 0x25, 0, 6, 4]);
    eq(body(set('global', 'prgsel', 1)), [0x10, 0, 4, 0, 1]);
    assert.deepEqual([par(def, 'program', 's1.keymode').options.length, par(def, 'program', 's1.m1.src').options.length, par(def, 'program', 's1.plfo.shape').options.length], [3, 24, 7]);
    assert.equal(par(def, 'program', 's1.aenv.delay').max, 99); assert.equal(par(def, 'program', 's1.d1.decay').max, 99);
    assert.equal(par(def, 'program', 's1.d1.range'), undefined);
    assert.equal(par(def, 'program', 's1.f.wheel').label, 'Pitch wheel');
  }
  eq(device(s4).set('global', 'mixgroup', 3).at(-1).slice(5, -1), [0x10, 0, 1, 4, 3]);
});

test('QuadraSynth: a live change reaches the demo unit\'s edit buffer', () => {
  for (const def of Object.values(ALL)) {
    const { sim, g, set } = device(def);
    g.objectData.program = Uint8Array.from(def._test.demo().programs[0]); sim.state.edit[0] = Uint8Array.from(g.objectData.program.subarray(0, 350)); sim.state.fx[0] = Uint8Array.from(g.objectData.program.subarray(350));
    g.objectData.mix = Uint8Array.from(sim.state.mix);
    const drums = obj(def, 'program').init(); // a drum's edits go to the drum that was chosen
    for (const [k, v] of [['s1.vol', 40], ['s1.f.env', -20], ['s1.aenv.attack', 12], ['s1.tg.p10', 77], ['fx.config', 1], ['c1.mod1.level', 25], ['c1.p1.speed', 33]]) set('program', k, v);
    eq(sim.state.edit[0], g.objectData.program.subarray(0, 350)); eq(sim.state.fx[0], g.objectData.program.subarray(350));
    g.objectData.program = drums; set('program', 's2.type', 1); set('program', 's2.d7.decay', 55); set('program', 's2.d7.sound', 3);
    eq(sim.state.edit[0], drums.subarray(0, 350));
    for (const [k, v] of [['ch5.vol', 20], ['ch16.group', 0], ['ch2.oct', -1], ['ch3.program', 128 + 9]]) set('mix', k, v);
    eq(sim.state.mix, g.objectData.mix);
  }
});

test('QuadraSynth: factory names, preset effects and the dump formats', () => {
  assert.equal(DATA.PROGRAMS_QUADRA[0].length, 128); assert.equal(DATA.PROGRAMS_S4P.length, 4);
  for (const def of Object.values(OLD)) assert.equal(def.firmware.tables().length, 128 * 65);
  for (const def of Object.values(ALL)) for (const d of def._test.demo().programs) { assert.equal(d.length, 415); assert.match(getName(d, 8), /^Demo/); }
  assert.deepEqual([obj(quadra, 'mix').size, obj(s4, 'mix').size, obj(s4plus, 'mix').size, obj(quadra, 'global').size, obj(s4plus, 'global').size], [123, 123, 138, 17, 20]);
  for (const [def, op, n] of [[quadra, 4, 149], [s4plus, 0x0e, 166]]) { const raw = msg.dump(op, 3, obj(def, 'mix').init()); assert.equal(raw.length, n); assert.ok(def.recognise(raw)); }
  assert.ok(!quadra.recognise(msg.dump(0x0e, 3, new Uint8Array(138))), 'a QS mix is not a QuadraSynth mix');
  assert.equal(device(quadra).sim.handle(Uint8Array.from(msg.request(0x0b)))[0].length, 28);
});

test('QuadraSynth: a stored program names its own effect, and reading follows the name', async () => {
  for (const def of Object.values(OLD)) {
    const { sim, api, g } = device(def), slots = obj(def, 'program').slots, d = Uint8Array.from(def._test.demo().programs[1]);
    d[0] = 0x85; // preset effect 5, as the factory programs have it
    api.send(slots.store(0, 9, api.ctx, d));
    assert.equal(sim.state.programs[9][0], 9, 'user effect 9'); eq(sim.state.effects[9], d.subarray(350));
    eq((await slots.fetch(api, 0, 9)).subarray(1), d.subarray(1));
    sim.state.programs[4][0] = 0x82; // a preset effect: the unit cannot be asked for it
    eq((await slots.fetch(api, 0, 4)).subarray(350), def.firmware.tables().slice(130, 195));
    sim.state.programs[4][0] = 9; // another program's user effect
    eq((await slots.fetch(api, 0, 4)).subarray(350), d.subarray(350));
    await fast(() => slots.play(api, 1, 12)); assert.equal(getName(g.objectData.program, 8).trimEnd(), def._test.PROGRAM_NAMES[0][12]);
  }
});

test('QuadraSynth: the complete dump, its bank in the library, and the global settings', async () => {
  for (const def of Object.values(ALL)) {
    const { sim, api, sent } = device(def), msgs = [];
    for (const s of def.fullDump) { const r = sim.handle(Uint8Array.from(s.bytes())).filter((x) => s.accept(Uint8Array.from(x))); assert.equal(r.length, 1, s.label); msgs.push(Uint8Array.from(r[0])); }
    const items = def.libraryItems(msgs); assert.equal(items.filter((x) => x.object === 'program').length, 128); assert.equal(items.filter((x) => x.object === 'mix').length, 100);
    assert.equal(items.filter((x) => !x.object).length, 0);
    const act = obj(def, 'global').actions[0]; sent.length = 0;
    await assert.rejects(act.run({ ...api, data: obj(def, 'global').init(), request: async () => { throw new Error('no reply'); } })); assert.equal(sent.length, 0);
    await act.run({ ...api, data: obj(def, 'global').init() }); assert.ok(sent.length > 1);
  }
});

test('QuadraSynth: programs and mixes go between these units and the QS line', () => {
  const units = { ...ALL, qs8 };
  for (const [a, from] of Object.entries(units)) for (const [b, to] of Object.entries(units)) {
    for (const d of from._test.demo().programs) {
      const c = JSON.parse(JSON.stringify(obj(from, 'program').toCommon(d))), { data, report } = obj(to, 'program').fromCommon(c);
      assert.equal(data.length, 415); if (a === b) { eq(data, d); continue; }
      assert.equal(getName(data, 8), getName(d, 8)); assert.ok(report.mapped.length);
      assert.equal(data[9] >> 6, to === qs8 ? 2 : 0);
      for (const p of obj(to, 'program').params) if (!p.dynamic?.(data, {}).hidden && !/\.(sound|group)$/.test(p.key)) { const v = readParam(data, p), { min, max } = paramRange(p); if (to !== s4plus && to !== qs8) assert.ok(v >= min && v <= max, `${a} > ${b} ${p.key} ${v}`); }
    }
    for (const d of from._test.demo().mixes) {
      const { data } = obj(to, 'mix').fromCommon(JSON.parse(JSON.stringify(obj(from, 'mix').toCommon(d))));
      assert.equal(data.length, obj(to, 'mix').size); for (const k of ['ch1.vol', 'ch4.pan', 'ch16.hi', 'ch7.on', 'fxch']) assert.equal(readParam(data, par(to, 'mix', k)), readParam(d, par(from, 'mix', k)), `${a} > ${b} ${k}`);
      if (from.objects[1].size === to.objects[1].size && a !== b) eq(data, d);
    }
  }
  // the modulation of the second effect configuration has another place on the older units
  const d = obj(qs8, 'program').init(); writeParam(d, par(qs8, 'program', 'fx.config'), 1); for (const [k, v] of [['src', 3], ['dst', 17], ['level', -40]]) writeParam(d, par(qs8, 'program', `c1.mod2.${k}`), v);
  const old = obj(s4, 'program').fromCommon(obj(qs8, 'program').toCommon(d)).data, back = obj(qs8, 'program').fromCommon(obj(s4, 'program').toCommon(old)).data;
  for (const [k, v] of [['src', 3], ['dst', 17], ['level', -40]]) assert.equal(readParam(old, par(s4, 'program', `c1.mod2.${k}`)), v);
  eq(back.subarray(350, 408), d.subarray(350, 408)); assert.equal(getBits(old, 2800 + 39 * 8, 8), 0);
});

for (const [def, file] of [[quadra, 'Alesis/Alesis Quadrasynth v1.04.bin.zip'], [s4, 'Alesis/Alesis S4 v1.07.zip']]) {
  const files = firmware(file);
  test(`${def._test.PROGRAM_NAMES[0][0]}: the shipped preset effects are those of the firmware, which can be loaded`, { skip: !files && NO_FIRMWARE }, async () => {
    const t = await def.firmware.read(files); eq(t, def.firmware.tables()); assert.equal(t.length, 128 * 65);
    await assert.rejects((def === s4 ? quadra : s4).firmware.read(files), /no .* preset effects/);
    assert.ok(obj(def, 'program').actions.some((a) => a.label === 'Load from firmware…'));
  });
}
