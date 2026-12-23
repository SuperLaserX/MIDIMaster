// Arturia MiniFreak: the knobs over MIDI, their names and values with the panel choices, the demo unit, translator. The unit's
// own program: arturia-minifreak-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { applyCc, presetMsgs } from '../js/devices/defs/arturia-minifreak.js';
import * as P from '../js/devices/defs/arturia-minifreak-params.js';
import { TABLES, OSC1, OSC2, FX } from '../js/devices/defs/arturia-minifreak-data.js';
import { formatParam, readParam, writeShown } from '../js/core/model/memmap.js';

const sound = def.objects.find((o) => o.key === 'sound');
const ctx = { channel: 3, data: {}, names: {} };
const p = (k) => P.PARAMS.find((x) => x.key === k);
const now = (d, k) => ({ ...p(k), ...(p(k).dynamic?.(d, ctx) ?? {}) });
const text = (d, k) => formatParam(now(d, k), readParam(d, p(k)));

test('one control change for each control, none twice, no other messages', () => {
  const d = sound.init();
  assert.equal(new Set(P.CONTROLS.map((c) => c[1])).size, P.LIVE);
  const out = sound.sendAll.build(d, ctx);
  assert.equal(out.length, P.LIVE);
  assert.ok(out.every((m) => m[0] === 0xb3 && m.length === 3));
  for (const q of P.PARAMS.filter((x) => x.cc !== undefined)) { d[q.offset] = 77; assert.deepEqual(sound.sendParam(q, 77, d, ctx), [0xb3, q.cc, 77]); }
  for (const q of P.PARAMS.filter((x) => x.local)) assert.equal(sound.sendParam(q, 1, d, ctx), null, `${q.key} stays here`);
});

test('presets by number: 1-512, bank select and program change', () => {
  const d = sound.init();
  writeShown(d, p('preset'), 300, ctx);
  assert.equal(text(d, 'preset'), '301');
  assert.deepEqual(sound.sendParam(p('preset'), 300, d, ctx), [[0xb3, 0, 2], [0xc3, 44]]);
  const sim = def.simulate();
  for (const n of [0, 127, 128, 511]) { for (const m of presetMsgs(n, { channel: 0 })) sim.handle(Uint8Array.from(m)); assert.equal(sim.state.preset, n); }
});

test('names and values follow the choices made on the unit', () => {
  const d = sound.init();
  d[P.AT.osc1] = OSC1.findIndex((x) => x[0] === 'SuperWave');
  assert.equal(now(d, 'wave1').label, 'Wave'); assert.equal(now(d, 'wave1').control, 'list');
  assert.deepEqual(now(d, 'wave1').options.map((o) => o[1]), ['Saw', 'Square', 'Triangle', 'Sine']);
  d[P.AT.osc2] = OSC2.findIndex((x) => x[0] === 'Chords'); assert.equal(now(d, 'shape2').label, 'Waveform');
  d[P.AT.fx1] = FX.findIndex((x) => x[0] === 'Delay'); d[P.AT.fx1p] = 1; assert.equal(now(d, 'fx1time').label, 'Time'); assert.match(text(d, 'fx1time'), /^1\//);
  d[P.AT.fx1] = FX.findIndex((x) => x[0] === 'Peak EQ'); p('fx1').after(d); assert.equal(now(d, 'fx1p').hidden, true); assert.match(text(d, 'fx1intensity'), / dB$/);
  assert.equal(now(d, 'cychold').label, 'Sustain'); d[P.AT.cyc] = 2; assert.equal(now(d, 'cychold').label, 'Hold');
  d[P.AT.cycSync] = 1; assert.match(text(d, 'cycrise'), /\/16th$/);
});

test('every value of every table can be typed, and a list always holds the value as it is', () => {
  TABLES.forEach((_t, i) => {
    for (let v = 0; v < 128; v++) { const t = P.textOf(i, v); const x = P.valueFrom(i, t); assert.equal(P.textOf(i, x), t, `table ${i}, ${v}: ${t}`); }
  });
  const g = P.shown(sound.init(), 'glide')[1];
  assert.equal(P.textOf(g, P.valueFrom(g, '1200 ms')), '1.2s'); assert.equal(P.valueFrom(g, 'nothing'), null);
  const d = sound.init(); d[P.AT.osc1] = 1;
  for (let v = 0; v < 128; v++) { d[P.AT.wave1] = v; assert.ok(now(d, 'wave1').options.some((o) => o[0] === v)); }
  assert.equal(TABLES.filter((t) => t.length !== 128).length, 0);
});

test('the unit\'s knobs are followed; the demo unit takes them all', () => {
  const heard = []; const d = sound.init(); const said = [];
  const g = { objectData: { sound: d }, transport: { on: (_e, f) => { heard.push(f); return () => {}; } }, emit: (...a) => said.push(a) };
  def.status(g); def.status(g);
  assert.equal(heard.length, 1);
  heard[0](Uint8Array.of(0xb0, 74, 12)); assert.equal(d[P.AT.cutoff], 12);
  assert.equal(applyCc(d, 1, 5), false);
  const sim = def.simulate();
  P.CONTROLS.forEach((_c, i) => { d[i] = (i * 3) & 127; });
  for (const m of sound.sendAll.build(d, { channel: 0 })) sim.handle(Uint8Array.from(m));
  assert.deepEqual([...sim.state.knobs], [...d.slice(0, P.LIVE)]);
  const id = sim.handle(Uint8Array.of(0xf0, 0x7e, 0x7f, 6, 1, 0xf7))[0];
  assert.ok(def.identity(id));
  assert.equal(def.describe(Uint8Array.of(0xb0, 74, 127)), 'MiniFreak Filter Cutoff 100');
  def.status({ transport: null });
});

test('translator: itself whole, others by what MIDI reaches', () => {
  const d = sound.init().map((_v, i) => (i < P.LIVE ? (i * 7) & 127 : 0));
  assert.deepEqual([...sound.fromCommon(sound.toCommon(d), sound.init()).data], [...d]);
  const c = sound.toCommon(d); delete c.extra;
  const back = sound.fromCommon(c, sound.init());
  for (const k of ['cutoff', 'reso', 'envamt', 'attack', 'decay', 'sustain', 'release', 'glide', 'lfo1rate', 'lfo2rate', 'volume1']) assert.ok(Math.abs(back.data[P.AT[k]] - d[P.AT[k]]) <= 1, `${k} ${back.data[P.AT[k]]} ${d[P.AT[k]]}`);
  assert.ok(back.report.dropped.some((x) => /choose the type on the unit/.test(x)));
});
