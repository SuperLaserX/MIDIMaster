// Behringer UB-Xa: the NRPN list of the manual, both ways, the controllers of the knobs, the name, what stays on the unit, the translator.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, { select, SOURCES, DESTS } from '../js/devices/defs/behringer-ub-xa.js';
import { paramRange, readParam, writeParam } from '../js/core/model/memmap.js';

let seed = 5;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const fill = (o) => { const d = o.init(); for (const p of o.params) { if (p.hidden) continue; const { min, max } = paramRange(p); writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : min + rnd(max - min + 1)); } return d; };
const { T, ROWS, nameOf, putName, stored } = def._test, ctx = { channel: 2, settings: {} }, LIST = 're/circuit/ubnrpn.txt';
const obj = (key) => def.objects.find((o) => o.key === key), patch = obj('patch');

test('every NRPN of the manual is there with its range, or left out on purpose', { skip: !fs.existsSync(LIST) }, () => {
  const mine = new Map(Object.values(ROWS).flat().filter((r) => r.nrpn2).map((r) => [r.nrpn2.join(':'), r])), book = new Map();
  for (const l of fs.readFileSync(LIST, 'utf8').trim().split(/\r?\n/)) { const m = /^(\d+:\d+) (\w+)\|(\d+)~(\d+)\|(\w+)/.exec(l.replace('|sitivity|', 'sitivity|')); assert.ok(m, l); book.set(m[1], { name: m[2], min: +m[3], max: +m[4], scope: m[5] }); }
  assert.equal(book.size, 224);
  const out = [];
  for (const [at, b] of book) {
    const r = mine.get(at); if (!r) { out.push(b.name); continue; }
    const lo = r.options ? r.options[0][0] : r.min ?? 0, hi = r.options ? r.options.at(-1)[0] : r.max ?? 16383;
    if (/Destination$/.test(b.name)) assert.equal(hi, 38); else assert.deepEqual([lo, hi], [b.min, b.max], b.name);
    assert.equal(ROWS.patch.includes(r), b.scope === 'patch', `${b.name}: ${b.scope}`);
  }
  assert.deepEqual([...mine.keys()].filter((k) => !book.has(k)), []);
  // calibration, trims and offsets, profile names, the counters of the screen, the fan, channels and MIDI switches stay on the unit
  const LEFT = /Trim|Calibration|^Atrophy|^UILast|^Surface|^MidiChannel|^MidiLocal|^MidiForward|^MidiUSBC|^MidiDinC|^MidiSong|^MidiMpeProfile|^SysexDevice|^VoiceToggle|^AmplifierOffset|InitF|VPOError$/;
  assert.deepEqual(out.filter((n) => !LEFT.test(n)), []); assert.ok([...mine.keys()].every((k) => !LEFT.test(book.get(k).name)));
});

test('every value reaches the unit and comes back', () => {
  for (const o of def.objects) {
    const t = Object.values(T).find((x) => x.params === o.params), d = fill(o), msgs = o.params.flatMap((p) => p.send(readParam(d, p), ctx, d));
    for (const m of msgs) assert.ok(m[0] === 0xb2 && m[1] < 120 && m[2] < 128);
    let back = o.init(); for (const m of msgs) back = o.receive(m, back, ctx) ?? back;
    assert.deepEqual(back, d, o.key); assert.equal(o.receive([0xb1, 99, 1], d, ctx), null); assert.ok(t);
  }
  const d = fill(patch), sent = patch.sendAll.build(d, ctx); let back = patch.init(); T.patch.set(back, 'seq.steps', T.patch.get(d, 'seq.steps')); for (const m of sent) back = patch.receive(m, back, ctx) ?? back;
  assert.deepEqual(back, d); assert.equal(sent.length, 4 * stored.length); assert.ok(!sent.some((m, i) => m[1] === 98 && m[2] === 0 && sent[i - 1][2] === 19), 'the length of the sequence is not sent with a patch');
});

test('switches share a number; the knobs as controllers; the name; the bank', () => {
  const d = patch.init(), p = (k) => patch.params.find((x) => x.key === k); writeParam(d, p('flt.poles'), 1); writeParam(d, p('flt.track'), 1);
  assert.deepEqual(p('flt.poles').send(1, ctx, d), [[0xb2, 99, 5], [0xb2, 98, 4], [0xb2, 6, 0], [0xb2, 38, 3]]);
  let a = patch.receive([0xb2, 26, 100], d, ctx); assert.equal(T.patch.get(a, 'flt.cutoff'), 12800); a = patch.receive([0xb2, 58, 5], a, ctx); assert.equal(T.patch.get(a, 'flt.cutoff'), 12805);
  a = patch.receive([0xb2, 105, 64], a, ctx); assert.equal(T.patch.get(a, 'm1.amount'), 8192); assert.equal(p('m1.amount').format(8192), '0'); assert.equal(p('m1.amount').format(0), '-127'); assert.equal(p('m1.amount').format(16383), '+127');
  assert.equal(patch.receive([0xb2, 74, 5], d, ctx), null, 'the filter pedal is played');
  putName(d, 'Brass Pad 1'); assert.equal(nameOf(d), 'Brass Pad 1'); assert.equal(T.patch.get(d, 'name.0'), (66 << 7) | 114);
  assert.deepEqual(patch.nameField.send(d, ctx, d), []); assert.equal(patch.nameField.send(d, ctx).length, 32);
  assert.deepEqual(select(ctx, 3, 127), [[0xb2, 0, 0], [0xb2, 32, 3], [0xc2, 127]]);
  assert.deepEqual([SOURCES.length, DESTS.length, SOURCES[29], DESTS[29]], [42, 39, 'Butter: rises with each voice', 'Volume']);
});

test('the numbers read as in the manual', () => {
  const f = (o, k, v) => obj(o).params.find((p) => p.key === k).format(v);
  assert.equal(f('voices', 'v.floor2', 0), '8.18 Hz'); assert.equal(f('voices', 'v.floor2', 48), '130.81 Hz'); assert.equal(f('voices', 'v.frange', 63), '111 semitones'); assert.equal(f('voices', 'v.fenv', 127), '175 semitones');
  assert.equal(f('voices', 'v.fdrift', 63), '400.0 cents'); assert.equal(f('voices', 'v.pwshift', 0), '-50.2 %'); assert.equal(f('voices', 'v.pwshift', 255), '49.8 %'); assert.equal(f('voices', 'v.ftrack', 63), '-63 semitones'); assert.equal(f('voices', 'v.ftrack', 0), '0 semitones');
  assert.equal(f('patch', 'osc2.detune', 0), '-50.0'); assert.equal(f('performance', 'perf.split', 60), 'C4');
  for (const o of def.objects) for (const p of o.params) if (p.format && p.parse) { const { min, max } = paramRange(p); for (const v of [min, max, Math.round((min + max) / 2)]) { const x = p.parse(p.format(v)); assert.ok(p.format(x) === p.format(v), `${p.key} ${v} ${x}`); } }
});

test('translator', () => {
  const d = putName(fill(patch), 'Round trip'), c = JSON.parse(JSON.stringify(patch.toCommon(d))); assert.deepEqual(patch.fromCommon(c, patch.init()).data, d);
  const plain = patch.toCommon(patch.init()); delete plain.extra; const r = patch.fromCommon(plain, patch.init()); assert.deepEqual(r.report.approximated, []); assert.deepEqual(patch.toCommon(r.data).osc, plain.osc);
  const s = { model: 1, kind: 'patch', name: 'Test', osc: [{ on: true, wave: 'square', pulseWidth: 0.25, level: 1 }, { on: true, wave: 'triangle', fine: 10, level: 0.5, sync: true }], filter: { type: 'lpf', slope: 24, cutoff: 0.5, resonance: 0.3, envDepth: 0.4, lfo1: 0.2, env: { attack: 0, decay: 0.3, sustain: 0.6, release: 0.2 } }, amp: { level: 0.8, env: { attack: 0.1, decay: 0.2, sustain: 0.7, release: 0.3 } }, lfo: [{ wave: 'triangle', rate: 0.4 }] };
  const back = patch.toCommon(patch.fromCommon(s, patch.init()).data);
  assert.deepEqual([back.name, back.osc[0].wave, back.osc[1].wave, back.osc[1].fine, back.osc[1].level, back.osc[1].sync, back.filter.slope, back.lfo[0].wave], ['Test', 'square', 'triangle', 10, 0.5, true, 24, 'triangle']);
  assert.ok(Math.abs(back.osc[0].pulseWidth - 0.25) < 0.01 && Math.abs(back.filter.cutoff - 0.5) < 0.01 && Math.abs(back.filter.lfo1 - 0.2) < 0.01 && back.pitch.lfo1 === 0);
});
