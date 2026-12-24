// Waldorf Quantum, Quantum MK2, Iridium, Iridium Keyboard, Iridium Core (js/devices/defs/waldorf-quantum*.js). The reference values come
// from OS 4.0.6 itself, run in an emulator (tests/waldorf-quantum-emu.test.js); docs/devices/waldorf-quantum.md.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TABLE } from '../js/devices/defs/waldorf-quantum-data.js';
import { shown, typed, TEXTS } from '../js/devices/defs/waldorf-quantum-texts.js';
import * as F from '../js/devices/defs/waldorf-quantum-file.js';
import * as W from '../js/devices/defs/waldorf-quantum-wavetable.js';
import * as L from '../js/devices/defs/waldorf-quantum-live.js';
import { makeParams, layoutOf } from '../js/devices/defs/waldorf-quantum-params.js';
import { DEVICE_IDS } from '../js/devices/defs/waldorf-quantum-common.js';
import { loadDef } from '../js/devices/registry.js';
import { writeShown, readParam, formatParam, parseParam } from '../js/core/model/memmap.js';
import { patchFromObject, objectFromPatch } from '../js/devices/patches.js';
import { sineTable } from '../js/core/wavetable/table.js';

const eq = (a, b, m) => assert.deepEqual([...a], [...b], m);
/** A file as an older OS wrote it: [key, value, text or bytes]. */
function oldFile(version, slots, { flag = 0 } = {}) {
  const b = new Uint8Array(0x200 + 68 * slots.length);
  const v = new DataView(b.buffer);
  v.setUint32(0, F.MAGIC, true); v.setUint32(4, version, true); v.setUint16(0xe8, slots.length, true); b[0x1b4] = flag;
  b.set(F.bytesOf('Old one', 32), 8);
  slots.forEach(([key, value, text = ''], i) => { const o = 0x200 + 68 * i; v.setFloat32(o, value, true); b.set(F.bytesOf(key, 32), o + 4); b.set(F.bytesOf(text, 32), o + 36); });
  return b;
}

test('each model has its own settings, lists and starting values', () => {
  assert.deepEqual(F.MODELS.map((m) => F.tableOf(m).length), [2665, 2670, 2670, 2679]);
  const has = (m, key) => F.tableOf(m).some((p) => p.key === key);
  assert.deepEqual([has('quantum', 'CV1Range'), has('iridium', 'CV1Range'), has('iridium', 'IRPadNotesMap4'), has('core', 'IRPadNotesMap4')], [false, true, false, true]);
  const names = (m, key) => { const p = F.byKey.get(key); const at = F.placesOf(p, m); return at ? at.map((i) => p.list[i]) : p.list; };
  assert.ok(!names('quantum', 'MatrixSrc1').includes('CV 1') && names('iridium', 'MatrixSrc1').includes('CV 1') && names('core', 'MatrixSrc1').includes('Pot 1'));
  assert.deepEqual([F.defaultOf(F.byKey.get('FilterDomain'), 'quantum'), F.defaultOf(F.byKey.get('FilterDomain'), 'iridium')], [0, 1]);
});

test('values read as on the unit, and typed texts find them again', () => {
  // from the OS's own text routines
  for (const [name, x, d, text] of [['env', 0, undefined, '0 secs'], ['vol', 0, undefined, '-inf dB'], ['pan', 0.5, undefined, 'Center'], ['cents', 0.5, undefined, '+0.0 cents'], ['cutoff', 0, 0, '8.1758 Hz'], ['pct', 1, undefined, '100.00 %']]) assert.equal(shown(name, x, d), text, name);
  for (const [name, text, d] of [['env', '1.5 s', undefined], ['cutoff', '1 kHz', 1], ['delay', '250 ms', undefined], ['bpm', '96', undefined], ['pan', '30 L', undefined]]) {
    const x = typed(name, text, d);
    assert.ok(x > 0 && x < 1, `${name} ${text}`);
  }
  assert.ok(Math.abs(TEXTS.env.amount(typed('env', '1.5 s')) - 1.5) < 1e-4);
  assert.ok(Math.abs(TEXTS.cutoff.amount(typed('cutoff', '1 kHz', 1), 1) - 1000) < 0.1);
});

test('a patch goes to a file and back; an unchanged one is the same file byte for byte', () => {
  for (const model of F.MODELS) {
    const d = F.initPatch(model);
    F.setHeadText(d, F.NAME, 'Test'); F.setName(d, 0, 'TimbreMode', 'Split'); F.setF(d, 1, 'Filter1CutOff', 0.25); F.setText(d, 1, 'V4Osc2Macro3Name', 'Metal');
    const file = F.encode(d, model);
    const parts = F.partsOf(file);
    assert.deepEqual([parts.length, parts[0].version, parts[1].at], [2, F.VERSION, parts[0].end]);
    // the Quantum writes empty places for the CV settings of the Iridiums
    assert.equal(parts[0].count, model === 'core' ? 2679 : 2670);
    eq(F.decode(file, model), d, model);
    const old = oldFile(11, [['Osc1Type', 1, 'Waveform'], ['Osc1Vol', 0.5]]);
    const o = F.open(old, model);
    eq(F.save(o, model), old);
    F.setF(o, 0, 'Osc1Vol', 0.25);
    assert.equal(F.partsOf(F.save(o, model))[0].version, F.VERSION);
  }
  assert.throws(() => F.decode(new Uint8Array(600)), /not a Quantum/);
  assert.throws(() => F.decode(F.encode(F.initPatch('quantum')).subarray(0, 5000)), /cut short|damaged/);
});

test('files of older systems are converted as the OS does it', () => {
  const at = (d, k) => F.getF(d, 0, k);
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ${b}`);
  let d = F.decode(oldFile(6, [['FX1Type', 3, 'Chorus'], ['FX1DryWet', 0.7], ['Osc1Type', 1, 'Waveform'], ['Osc1WaveformShape', 5, 'White Noise'], ['Osc1CoarsePitch', 24, '0 semi']]));
  near(at(d, 'ChorusDryWet'), Math.fround(0.7)); assert.equal(at(d, 'Osc1CoarsePitch'), 31);
  assert.equal(F.nameAt(d, 0, 'Filter1Model'), 'Quantum');
  d = F.decode(oldFile(11, [['DigiFormerType', 1, 'Drive'], ['DigiFormerColor', 0.42], ['DigiFormerLevel', 0.5], ['MatrixDst3', 197, 'Seq Length'], ['MatrixAmount3', 0.5], ['FilterDomain', 0, 'Analog']], { flag: 1 }));
  near(at(d, 'DigiFormerColor'), 0.2); near(at(d, 'DigiFormerLevel'), 0.25); near(at(d, 'MatrixAmount3'), 0.5);
  assert.equal(F.nameAt(d, 0, 'FilterDomain'), 'Digital');
  // a list goes by its text; the place counts only without one
  d = F.decode(oldFile(15, [['Osc2Type', 0, 'Resonator'], ['Osc3Type', 2], ['Osc1Type', 1, 'Unheard of'], ['NoSuchKey', 1]]));
  assert.deepEqual(['Osc1Type', 'Osc2Type', 'Osc3Type'].map((k) => F.nameAt(d, 0, k)), ['Waveform', 'Resonator', 'Particle']);
});

test('wavetables and sample maps travel with the oscillators that play them', () => {
  let d = F.initPatch('quantum');
  const table = { ...sineTable(64, 'Mine'), frames: [sineTable(64).frames[0], new Float32Array(64)] };
  d = F.withResource(d, 0, 'wavetable', 1, W.writeWavetable(table));
  const map = W.parseMap('"3:samples/a.wav"\t60.00000000\t0\t127\t1.00000000\t0\t127\t0.50000000\t0.00000000\t1.00000000\n');
  assert.equal(W.mapText(map), '"3:samples/a.wav"\t60.00000000\t0\t127\t1.00000000\t0\t127\t0.50000000\t0.00000000\t1.00000000\n');
  d = F.withResource(d, 0, 'map', 2, W.writeMap(map));
  assert.ok(F.isData(d));
  assert.equal(F.partsOf(F.encode(d))[0].resources.length, 0, 'nothing plays them');
  F.setName(d, 0, 'Osc2Type', 'Wavetable'); F.setF(d, 0, 'Osc2WavetableTable', F.byKey.get('Osc2WavetableTable').list.length - 1); F.setName(d, 0, 'Osc3Type', 'Particle');
  const file = F.encode(d);
  assert.deepEqual(F.partsOf(file)[0].resources.map((r) => r.type), [2, 6]);
  eq(F.decode(file), d);
  const t = W.readWavetable(F.getResource(d, 0, 'wavetable', 1));
  assert.deepEqual([t.name, t.frames.length, t.frameLength], ['Mine', 2, 64]);
  eq(t.frames[0], table.frames[0]);
  assert.deepEqual(W.readWavetable(W.writeWavetable(table, true)).frames.length, 2);
  assert.throws(() => W.readWavetable(new Uint8Array(200)), /not a Quantum/);
  d = F.withResource(d, 0, 'wavetable', 1, null);
  assert.equal(F.getResource(d, 0, 'wavetable', 1), null);
  assert.ok(F.getResource(d, 0, 'map', 2));
});

test('every setting of a patch is on a page, once, and holds what is set', () => {
  for (const model of F.MODELS) {
    const params = makeParams(model);
    assert.equal(new Set(params.map((p) => p.key)).size, params.length);
    const src = new Set(params.map((p) => p.src));
    const named = /^V4Osc\d(Macro\dName|TemplateName)$/; // text boxes
    assert.deepEqual(F.tableOf(model).filter((p) => p.scope <= 3 && !src.has(p.key) && !named.test(p.key)).map((p) => p.key), [], model);
    const groups = new Set(layoutOf(params).map((l) => l.group));
    assert.deepEqual([...new Set(params.filter((p) => !p.hidden && !groups.has(p.group)).map((p) => p.group))], []);
  }
  const params = makeParams('quantum');
  const d = F.initPatch('quantum');
  F.setName(d, 0, 'TimbreMode', 'Layered');
  for (const p of params) {
    const v = { ...p, ...p.dynamic?.(d) };
    if (v.hidden) continue;
    const before = F.getF(d, 0, 'Osc1Vol');
    const list = v.options?.map(([x]) => x);
    const want = list ? list[Math.min(1, list.length - 1)] : p.max === 1e6 ? 1e6 : 1;
    const e = Uint8Array.from(d);
    writeShown(e, p, want, {});
    assert.equal(readParam(e, p), want, p.key);
    assert.equal(typeof formatParam({ ...p, ...p.dynamic?.(e) }, want), 'string');
    assert.equal(F.getF(d, 0, 'Osc1Vol'), before);
  }
  const cut = params.find((p) => p.key === 'a.Filter1CutOff');
  const view = { ...cut, ...cut.dynamic(d) };
  assert.ok(Math.abs(Number.parseFloat(formatParam(view, parseParam(view, '440 Hz', 5e5))) - 440) < 1);
});

test('only what counts is shown: engine, clock, second layer, macro names', () => {
  const params = makeParams('quantum');
  const at = (key) => params.find((p) => p.key === key);
  const hidden = (d, key) => !!at(key).dynamic?.(d).hidden;
  const d = F.initPatch('quantum');
  assert.deepEqual(['a.Osc1WavetablePosition', 'a.Osc1WaveformPW', 'a.Lfo1Speed', 'a.Lfo1SyncRatio', 'b.Osc1Type', 'a.ReverbTime'].map((k) => hidden(d, k)), [false, true, false, true, true, true]);
  F.setName(d, 0, 'Osc1Type', 'Waveform'); F.setF(d, 0, 'Lfo1Sync', 1); F.setName(d, 0, 'TimbreMode', 'Split'); F.setName(d, 0, 'FX3Type', 'Reverb'); F.setText(d, 0, 'V4Osc1Macro1Name', 'Bite');
  assert.deepEqual(['a.Osc1WavetablePosition', 'a.Osc1WaveformPW', 'a.Lfo1Speed', 'a.Lfo1SyncRatio', 'b.Osc1Type', 'a.ReverbTime'].map((k) => hidden(d, k)), [true, false, true, false, false, false]);
  assert.ok(at('a.MatrixDst1').dynamic(d).options.some(([, l]) => l === 'KN1 Bite'));
});

test('controllers: the session\'s, a mapping file\'s, and nothing for the rest', () => {
  const d = F.initPatch('quantum');
  assert.equal(L.sessionControls(d).get(21), 'Osc1WavetableTable');
  F.setName(d, 0, 'Osc1Type', 'Resonator');
  assert.equal(L.sessionControls(d).get(21), 'Osc1ResonatorColor');
  const live = L.createLive('quantum');
  const ctx = { data: {}, channel: 2 };
  const p = { src: 'Filter1CutOff', layer: 0 };
  F.setF(d, 0, 'Filter1CutOff', 0.5);
  assert.equal(live.sendParam(p, 0, d, ctx), null, 'no session, no mapping');
  live.stateOf(ctx.data).session = {};
  assert.deepEqual(live.sendParam(p, 0, d, ctx), [0xb2, 15, 64]);
  assert.equal(live.sendParam({ src: 'AmpEnvAttack', layer: 0 }, 0, d, ctx), null);
  assert.equal(live.sendParam({ ...p, layer: 1 }, 0, d, ctx), null, 'the unit hears its selected layer only');
  for (const model of F.MODELS) {
    const own = L.ownMapping();
    const text = L.writeMapping(own, model);
    assert.deepEqual([...L.readMapping(text, model)].sort(), [...own].sort());
    assert.ok([...own.keys()].every((cc) => ![0, 1, 2, 4, 6, 7, 11, 32, 38, 64, 74, 98, 99, 100, 101].includes(cc) && cc < 120));
  }
  live.stateOf(ctx.data).mapping = L.ownMapping();
  assert.ok(live.sendParam({ src: 'AmpEnvAttack', layer: 0 }, 0, d, ctx)[1] > 0);
  assert.throws(() => L.readMapping('nothing', 'quantum'), /maps no controller/);
});

test('the five definitions: files, translation, demo unit, no SysEx of its own', async () => {
  for (const id of DEVICE_IDS) {
    const def = await loadDef(id);
    const obj = def.objects[0];
    const d = obj.init();
    F.setHeadText(d, F.NAME, 'Round'); F.setName(d, 0, 'FX1Type', 'Delay');
    eq(obj.fromCommon(obj.toCommon(d), obj.init()).data, d, 'its own patch comes back whole');
    const plain = obj.fromCommon({ ...obj.toCommon(d), extra: undefined }, obj.init());
    assert.ok(F.isData(plain.data) && F.nameAt(plain.data, 0, 'FX1Type') === 'Delay');
    const entry = { id, maker: 'Waldorf', model: 'x', type: 'syn' };
    const patch = patchFromObject(entry, def, obj, d);
    eq(objectFromPatch({ ...entry, id: 'waldorf-iridium-core' }, def, obj, patch).data, d, 'every model takes it');
    const file = F.encode(d, def._.model);
    assert.equal(def.files[0].identify(file, 'x.qpat').name, 'Round');
    assert.equal(def.files[0].identify(file, 'x.qpre'), null);
    assert.equal(def.readFile({ name: 'x.qpat' }, file)[0].name, 'Round');
    assert.ok(def.neverSend(Uint8Array.from([0xf0, 0x3e, 1, 0xf7])));
    assert.equal(def.neverSend(Uint8Array.from([0xb0, 12, 1])), null);
  }
});

test('demo: the session is opened, read and changed as on the unit', async () => {
  const def = await loadDef('waldorf-iridium');
  const sim = def.simulate();
  const out = [];
  const g = {
    ctx: { data: {} }, objectData: {}, transport: { output: { name: 'demo' } },
    client: { request: async (bytes, { match, collect }) => {
      const got = (sim.handle(bytes) || []).map((r) => ({ raw: Uint8Array.from(r) }));
      out.push(bytes);
      const hit = got.find((m) => match(m, m.raw));
      if (hit) return hit;
      return { messages: got.filter((m) => collect?.(m, m.raw)) };
    } },
  };
  const { live } = def._;
  const values = await live.readControls(g);
  assert.equal(values.length, 31, 'a waveform oscillator and two unassigned ones');
  assert.deepEqual([values[0].name, values[0].cc], ['Osc1 Vol', 12]);
  const d = F.initPatch('iridium');
  live.applyControls(d, values);
  assert.equal(F.nameAt(d, 0, 'Osc1Type'), 'Waveform');
  assert.ok(Math.abs(F.getF(d, 0, 'Filter1CutOff') - 0.62) < 0.0001, 'the text is finer than the controller');
  assert.equal(F.getF(d, 0, 'LayerPan'), 0.5);
  F.setF(d, 0, 'Filter1CutOff', 1);
  sim.handle(live.sendParam({ src: 'Filter1CutOff', layer: 0 }, 0, d, { ...g.ctx, channel: 0 }));
  assert.equal((await live.readControls(g)).find((x) => x.cc === 15).value, 127);
  assert.ok(out.every((b) => b[1] === 0x7e), 'only universal messages');
});

test('the table holds every setting once', () => {
  assert.equal(new Set(TABLE.map((p) => p.key)).size, TABLE.length);
  assert.ok(TABLE.every((p) => p.kind !== 'f' || TEXTS[p.text]));
});
