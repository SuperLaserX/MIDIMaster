// Schmidt Eightvoice: the NRPN list against the public one, both ways, the two value orders, shared numbers, ranges, the translator.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, { message, select } from '../js/devices/defs/schmidt-eightvoice.js';
import { ROWS } from '../js/devices/defs/schmidt-eightvoice-data.js';
import { paramRange, readParam, writeParam } from '../js/core/model/memmap.js';
import { step } from './helpers/random.js';

let seed = 9;
const rnd = (n) => { seed = step(seed); return (seed >> 8) % n; };
const [preset, controls] = def.objects, T = def._test, ctx = { channel: 2, settings: {} }, LIST = 're/docs_found/Schmidt/Eightvoice/midi-guide.csv';
const fill = (o) => { const d = o.init(); for (const p of o.params) { const { min, max } = paramRange(p); writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : min + rnd(max - min + 1)); } return d; };
const p = (k) => preset.params.find((x) => x.key === k);

test('every number of the public list is there, with every bit once', { skip: !fs.existsSync(LIST) }, () => {
  const book = new Set(fs.readFileSync(LIST, 'utf8').trim().split(/\r?\n/).slice(1).map((l) => /,(\d+),(\d+),0?\d*,(\d+),/.exec(l.replace(/^[^,]*,[^,]*,[^,]*,[^,]*,/, ''))).filter(Boolean).map((m) => +m[1] * 128 + +m[2]));
  assert.ok(book.size > 190); assert.deepEqual([...book].filter((n) => !T.numbers.includes(n)), []); assert.deepEqual(T.numbers.filter((n) => !book.has(n)), []);
  for (const n of T.numbers) { let seen = 0; const rows = ROWS.filter((r) => r.n === n); for (const r of rows) { const m = r.mask ?? (r.bits ? (2 ** r.bits - 1) << r.shift : 0xffff); assert.equal(seen & m, 0, `${n} ${r.key}`); seen |= m; for (const [v] of r.options || []) assert.ok(r.mask ? (v & ~r.mask) === 0 : v < 2 ** (r.bits || 8), `${r.key} ${v}`); } }
  assert.equal(new Set(ROWS.map((r) => r.key)).size, ROWS.length);
});

test('a value goes and comes back, in both orders; the editor learns the order from the unit', () => {
  for (const low of [6, 38]) {
    T.heard.low = null; const c = { channel: 2, settings: { [T.ORDER]: String(low) } }, d = fill(preset), sent = preset.sendAll.build(d, c); let back = preset.init(); const rx = T.receiver();
    assert.equal(sent.length, 4 * T.numbers.length); for (const m of sent) { assert.ok(m[0] === 0xb2 && m[2] < 128); back = rx(m, back, c) ?? back; } assert.deepEqual(back, d);
  }
  T.heard.low = null; assert.deepEqual(message(150, 197, ctx), [[0xb2, 99, 1], [0xb2, 98, 22], [0xb2, 38, 1], [0xb2, 6, 69]]);
  const rx = T.receiver(); let d = preset.init(); for (const m of [[0xb2, 99, 0], [0xb2, 98, 75], [0xb2, 6, 1], [0xb2, 38, 100]]) d = rx(m, d, ctx) ?? d;
  assert.equal(T.get(d, 75), 228); assert.deepEqual(message(75, 228, ctx).slice(2), [[0xb2, 6, 1], [0xb2, 38, 100]]);
  for (const m of [[0xb2, 6, 0], [0xb2, 38, 9]]) d = rx(m, d, ctx) ?? d; assert.equal(T.get(d, 75), 9, 'the same setting again: only the value');
  assert.equal(rx([0xb1, 6, 1], d, ctx), null); for (const m of [[0xb2, 99, 127], [0xb2, 98, 127], [0xb2, 6, 1], [0xb2, 38, 1]]) assert.equal(rx(m, d, ctx), null); T.heard.low = null;
});

test('the bits as the manual prints them', () => {
  const d = preset.init(), set = (k, v) => writeParam(d, p(k), v), n = (x) => T.get(d, x);
  assert.equal(n(109) & 0b10001, 0, 'Init is heard: both VCF outputs are on'); assert.equal(n(110), 1); set('g2.vcf3', 1); assert.equal(n(110), 129);
  set('o1.wave', 7); set('o1.fine', 0); set('o1.keys', 3); assert.equal(n(150), 0b11000111); set('o1.fine', 1); assert.equal(n(150), 0b11100111);
  set('pwm.mode', 64); set('pwm.limit', 1); assert.equal(n(154), 0b11000000); set('o1.envMode', 1); set('o1.envDest', 3); assert.equal(n(218), 0b11000001);
  set('pan.dest', 97); set('pan.mode', 2); assert.equal(n(52), 0b01101001); set('f2.lfoRamp', 36); set('f2.lfoWave', 3); assert.equal(n(102) & 0x7f, 0b0100111);
  set('voice.mode', 136); set('voice.trig', 0); set('glide.mode', 0); assert.equal(n(145), 0b10001000); set('f1.lfoSync', 13); assert.equal(n(31), 13);
  set('d2.reso', 7); assert.equal(n(131), 0b111000); set('all.transpose', 244); assert.equal(n(74), 244); assert.equal(p('all.transpose').options[0][1], '-12');
});

test('texts and ranges', () => {
  const d = preset.init(), f = (k, v) => p(k).format(v);
  assert.equal(f('o1.envDepth', 0), '-15.0 semitones'); assert.equal(f('o1.envDepth', 255), '+15.0 semitones'); assert.equal(f('o1.envDepth', 128), '0.0 semitones'); assert.equal(f('f1.keys', 255), '+216 %');
  T.put(d, 148, 31); assert.equal(readParam(d, p('voice.bend')), 30); T.put(d, 148, 16); assert.equal(p('voice.bend').options.find((o) => o[0] === readParam(d, p('voice.bend')))[1], 'Off');
  const dyn = p('o1.detune').dynamic; assert.equal(dyn(d).format(255), '+75.0 cents'); writeParam(d, p('o1.fine'), 0); assert.equal(dyn(d).format(255), '+15.0 cents');
  assert.deepEqual(p('d1.release').dynamic(d), {}); writeParam(d, p('d1.type'), 1); const r = p('d1.release').dynamic(d); assert.equal(r.label, 'Repeats'); assert.equal(r.format(225), '8'); assert.equal(r.format(255), 'Continuous'); assert.equal(r.parse('3'), 64);
  for (const x of preset.params) { const q = { ...x, ...(x.dynamic?.(d) || {}) }; if (q.format && q.parse && !q.options) for (const v of [0, 1, 100, 128, 200, 255]) assert.equal(q.format(q.parse(q.format(v))), q.format(v), `${x.key} ${v}`); }
  assert.deepEqual(select(ctx, 7, 31), [[0xb2, 0, 0], [0xb2, 32, 7], [0xc2, 31]]);
  assert.deepEqual(controls.params[2].send(5, ctx), [[0xb2, 102, 5]]);
});

test('translator', () => {
  const d = fill(preset), c = JSON.parse(JSON.stringify(preset.toCommon(d))); assert.deepEqual(preset.fromCommon(c, preset.init()).data, d);
  const s = { model: 1, kind: 'patch', name: 'Test', voice: { mode: 'mono', portamento: { on: true, time: 0.5 } }, osc: [{ on: true, wave: 'pulse', pulseWidth: 0.25, level: 1, coarse: -12 }, { on: true, wave: 'saw', fine: 40, level: 0.5, coarse: 7 }], filter: { type: 'hpf', slope: 24, cutoff: 0.5, resonance: 0.3, envDepth: -0.4, lfo1: 0.2, keyTrack: 1, env: { attack: 0, decay: 0.3, sustain: 0.6, release: 0.2 } }, amp: { level: 0.8, env: { attack: 0.1, decay: 0.2, sustain: 0.7, release: 0.3 } }, lfo: [{ wave: 'square', rate: 0.4 }] };
  const { data, report } = preset.fromCommon(s, preset.init()), b = preset.toCommon(data), near = (x, y) => assert.ok(Math.abs(x - y) < 0.02, `${x} ${y}`);
  assert.deepEqual(report.approximated, []);
  assert.deepEqual([b.osc[0].wave, b.osc[0].coarse, b.osc[1].wave, b.osc[1].coarse, b.osc[1].fine, b.osc[2].on, b.filter.type, b.voice.mode, b.lfo[0].wave], ['pulse', -12, 'saw', 7, 40, false, 'hpf', 'mono', 'square']);
  near(b.osc[0].pulseWidth, 0.25); near(b.osc[1].level, 0.5); near(b.filter.cutoff, 0.5); near(b.filter.envDepth, -0.4); near(b.filter.keyTrack, 1); near(b.voice.portamento.time, 0.5); near(b.amp.env.sustain, 0.7);
  const y = preset.toCommon(preset.fromCommon({ ...s, osc: [{ on: true, wave: 'saw', level: 1 }, { on: true, wave: 'saw', level: 1, sync: true }] }, preset.init()).data); assert.deepEqual([y.osc[0].on, y.osc[1].on, y.osc[2].sync], [false, true, true]);
});
