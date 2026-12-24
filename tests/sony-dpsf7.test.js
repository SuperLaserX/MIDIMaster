// Sony DPS-F7: the record format, every parameter of every effect, one's complement levels and bands, a change of the effect,
// MIDI controls with their ranges, live messages, synthesizer settings, the one-message dump, translator, demo-mode model, files.
// What it shares with the other units is in tests/sony-dps.test.js; the OS in an emulator: tests/sony-dpsf7-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readParam, writeParam, formatParam, paramRange } from '../js/core/model/memmap.js';
import f7, * as D from '../js/devices/defs/sony-dpsf7.js';
import * as FW from '../js/devices/defs/sony-dpsf7-fw.js';
import * as M from '../js/devices/defs/sony-dps-common.js';

const { _test: T } = D, { unit, program, midi, system, synth } = T, U8 = (m) => Uint8Array.from(m), hex = M.hex;
const reset = () => Object.assign(unit, T.fresh());
const ctx = (names = new Map()) => ({ channel: 0, data: { midi: midi.init(), system: system.init(), synth: synth.init() }, names: { program: names } });
const view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx()) } : p);
const P = (key) => program.params.find((p) => p.key === key);
const row = (kind, title, name, ch) => program.params.find((p) => p.kind === kind && p.title === title && p.name === name && (ch === undefined || p.ch === ch));
const set = (d, key, v) => { writeParam(d, view(P(key), d), v); return d; };
const show = (d, p) => { const v = view(p, d); return formatParam(v, readParam(d, v)); };
const whole = (d, what) => { assert.equal(hex(D.fit(d)), hex(d), `${what}: inside the ranges`); assert.equal(hex(D.expand(D.compress(d))), hex(d), `${what}: stored whole`); };
const of = (kind) => set(D.preset(0), 'kind', kind);
const KINDS = FW.KINDS.map(([n]) => n).filter(Boolean);

// D.preset: the demo unit's presets, made up; the unit's own are compared in the emulator
test('DPS-F7: every program comes back from its stored form, byte for byte, and its message', () => {
  for (let i = 0; i < D.ROM; i++) {
    const d = D.preset(i), r = D.compress(d); whole(d, `P${i + 1}`);
    assert.equal(T.recordLength(r, 0), r.length); assert.ok(T.genuine(r)); assert.equal(r.length % 2, 0);
    const x = D.parse(U8(D.programDump(5, 130, d))); assert.deepEqual([x.kind, x.n, x.ch, hex(x.data)], ['program', 130, 5, hex(d)]);
  }
  assert.equal(D.expand(U8([0, 3, ...Array(200).fill(0)])), null, 'no such effect');
  assert.equal(D.expand(D.compress(D.preset(0)).slice(0, 40)), null, 'cut short');
  assert.deepEqual(program.nameField.map((f) => f.get(D.preset(0)).trim()), ['Guitar EQ Standard', '>E.Guitar'], 'the lines as on the display');
});

test('DPS-F7: every parameter of every effect reads, shows, writes and takes its text', () => {
  reset();
  assert.equal(new Set(program.params.map((p) => p.key)).size, program.params.length);
  const seen = new Set(), dead = program.params.filter((p) => p.section === 'control').length;
  assert.equal(dead, 24);
  for (const k of [0, ...KINDS]) for (const filters of k === 6 ? [0, 1, 2, 3] : k === 5 || k === 12 ? [0, 1] : [0]) {
    const d = of(k); whole(d, `effect ${k}`);
    if (k === 6) for (const p of program.params) if (p.kind === 6 && p.name === 'EF sidechain filter') writeParam(d, p, filters);
    if (k === 12) writeParam(d, program.params.find((p) => /^LPF-BPF1 link/.test(p.name)), filters);
    if (k === 5) d[2] = d[3] = filters;
    for (const p of program.params) {
      const v = view(p, d); if (v.hidden) continue; seen.add(p.key);
      for (const mode of ['now', 'min', 'max']) {
        if (mode !== 'now' && (p.readOnly || p.key === 'kind')) continue;
        const o = U8(d), r = v.options ? { min: v.options[0][0], max: v.options.at(-1)[0] } : paramRange(v); if (mode !== 'now') writeParam(o, v, r[mode]);
        const w = p.type === 0x160 ? view(p, o) : v, x = readParam(o, w), t = formatParam(w, x); if (mode !== 'now') { assert.equal(x, r[mode], p.key); whole(o, p.key); }
        assert.ok(t && !/undefined|NaN/.test(t), `${p.key} ${t}`);
        if (w.options) assert.ok(w.options.some(([y]) => y === x), `${p.key} ${x}`); else { assert.ok(x >= r.min && x <= r.max, `${p.key} ${x}`); assert.equal(w.format(w.parse(t)), t, `${p.key}: ${t} typed`); }
      }
      assert.ok(p.section && p.group && p.label && p.help && program.sections.some((s) => s.key === p.section), p.key);
      assert.match(p.label, /^[A-Z]/, `${p.key} ${p.label}`);
    }
  }
  assert.deepEqual(program.params.filter((p) => !seen.has(p.key)).map((p) => `${p.title} ${p.name}`), [], 'never shown');
});

test('DPS-F7: signed levels are one\'s complement, a phase turns the whole byte, cut and boost mirror both levels', () => {
  const p = program.params.find((x) => x.type === 0x88 && x.kind === 2), d = of(2), l = program.params.find((x) => x.kind === 2 && x.offset === p.offset && x !== p);
  const level = readParam(d, l), was = readParam(d, p), byte = d[p.offset]; writeParam(d, p, was ^ 1); assert.deepEqual([d[p.offset], readParam(d, l)], [byte ^ 0xff, level], 'the level stays');
  const e = of(6), m = program.params.find((x) => x.kind === 6 && x.type === 0x15c), a = m.offset, both = [e[a] & 0x7f, e[a + 1] & 0x7f], mode = readParam(e, m);
  writeParam(e, m, mode ^ 1); assert.deepEqual([e[a], e[a + 1]], both.map((x) => (36 - x) | (mode ? 0 : 0x80))); whole(e, 'mode'); writeParam(e, m, mode); assert.deepEqual([e[a] & 0x7f, e[a + 1] & 0x7f], both);
});

test('DPS-F7: a new effect starts with neutral values and keeps the name and protection', () => {
  const d = D.preset(9); T.setName(d, 'Mine'); set(d, 'protect', 1);
  for (const k of [12, 0, 11, 9, 8, 7, 6, 5, 4, 2, 1]) { set(d, 'kind', k); assert.equal(d[1], k); whole(d, `effect ${k}`); assert.deepEqual([D.nameOf(d), readParam(d, P('protect'))], ['Mine', 1]); }
  const was = hex(set(d, 'kind', 5)); d[2] ^= 1; const changed = hex(d); set(d, 'kind', 5); assert.equal(hex(d), changed, 'the same effect changes nothing'); assert.notEqual(changed, was);
});

test('DPS-F7: MIDI controls: targets by the unit\'s names, ranges in their own values', () => {
  for (let i = 0; i < D.ROM; i++) { const x = D.preset(i), n = D.targetsOf(x); if (n.size) for (let c = 1; c < 5; c++) assert.ok(n.has(x[T.controlAt(c) + 3]), `P${i + 1}`); }
  const d = D.preset(0), names = [...D.targetsOf(d)], to = names.find(([, t]) => t === 'PEQ1 level sync')[0];
  set(d, 'to1', to); assert.deepEqual([show(d, P('from1')), show(d, P('upto1'))], ['-12.0 dB', '+12.0 dB'], 'the whole range of what it moves');
  set(d, 'midifrom1', 90); set(d, 'midito1', 40); assert.deepEqual([d[T.controlAt(1) + 1], d[T.controlAt(1) + 2]], [40, 40], 'the MIDI values stay in order');
  set(d, 'from1', 20); set(d, 'upto1', 3); assert.deepEqual([readParam(d, view(P('from1'), d)), readParam(d, view(P('upto1'), d))], [20, 3], 'a range may run down'); whole(d, 'controls');
  for (const [k, cc, target] of [[0, false, false], [6, true, false], [7, true, false], [8, false, false], [11, true, true], [12, true, true]]) assert.deepEqual([!view(P('cc1'), of(k)).hidden, !view(P('to1'), of(k)).hidden], [cc, target], `effect ${k}`);
});

test('DPS-F7: live: one value, a control as its six bytes, another effect as the whole program', async () => {
  reset(); const said = (d, p, v) => { const o = U8(d); writeParam(o, view(p, o), v); return program.sendParam(p, v, o, ctx()).map((x) => { const y = D.parse(U8(x)); return y.kind === 'edit' ? [y.at, hex(y.data) === hex(o.subarray(y.at, y.at + y.data.length)) && y.data.length] : y.kind; }); };
  const d = D.preset(0), l = row(1, 'PEQ1', 'PEQ1 level', 1);
  assert.deepEqual(said(d, l, 3), [[l.offset, 1]]); assert.deepEqual(said(d, P('kind'), 5), ['buffer']); assert.deepEqual(said(d, P('upto2'), 7), [[T.controlAt(2), 6]]);
  const m = program.params.find((x) => x.type === 0x15c); assert.deepEqual(said(of(6), m, 1), [[m.offset, 2]], 'both levels');
  assert.deepEqual(program.nameField[1].send(d, ctx()).map((x) => D.parse(U8(x)).kind), ['buffer']);
  const sim = f7.simulate(), asked = [], c = ctx(), api = { ctx: c, send: (o) => { for (const x of o) { asked.push(x[4]); sim.handle(U8(x)); } }, g: { client: { request: async (msg, { match }) => { asked.push(msg[4]); for (const x of sim.handle(U8(msg))) if (match(null, U8(x))) return { raw: U8(x) }; throw new Error('no answer'); } } } };
  assert.equal(hex(await program.slots.fetch(api, 0, 55)), hex(D.preset(55))); assert.equal(hex(await program.fetch(api)), hex(D.preset(55)));
  const e = D.preset(66); api.send(program.slots.store(1, 40, c, e)); assert.equal(hex(sim.state.buffer), hex(e)); assert.equal(hex(await program.slots.fetch(api, 1, 40)), hex(e));
  assert.ok(asked.every((x) => x !== 0x20 && x !== 0x40 && x !== 0x7f));
  reset();
});

test('DPS-F7: synthesizer settings and everything in one message', () => {
  reset(); const s = synth.init(), c = ctx();
  assert.deepEqual(synth.sendParam(synth.params[0], 1, s, c), [], 'not sent before they are read');
  assert.equal(hex(synth.receive(U8(synth.toSyx(s, c)))), hex(s)); assert.ok(unit.synthRead);
  for (const p of synth.params) { const r = p.options ? [p.options[0][0], p.options.at(-1)[0]] : [p.min, p.max]; for (const v of r) { const o = U8(s); writeParam(o, p, v); assert.equal(readParam(o, p), v); const y = D.parse(U8(synth.sendParam(p, v, o, c)[0])); assert.deepEqual([y.kind, hex(y.data)], ['synth', hex(o)]); } }
  assert.equal(formatParam(synth.params[0], readParam(s, synth.params[0])), '440.0 Hz');
  const sim = f7.simulate(), raw = U8(sim.handle(U8(T.request(0, 'all')))[0]), x = D.parse(raw);
  assert.deepEqual([raw.length, x.kind, hex(x.synth), hex(x.system), hex(x.midi)], [32507, 'all', hex(sim.state.synth), hex(sim.state.system), hex(sim.state.midi)]);
  assert.equal(x.records.filter(Boolean).length, 10); assert.equal(hex(synth.fromSyx([raw])), hex(sim.state.synth));
  const items = f7.libraryItems([raw]); assert.deepEqual(['midi', 'system', 'synth'].map((k) => items.filter((i) => i.object === k).length), [1, 1, 1]);
  sim.handle(U8(T.request(0, 'midi'))); assert.equal(midi.params.filter((p) => /^rx/.test(p.key)).length, 4);
  reset();
});

test('DPS-F7: translator: exact within the unit; EQ, dynamics and saturation from others', () => {
  for (const i of [0, 1, 2, 3, 5]) assert.equal(hex(program.fromCommon(program.toCommon(D.preset(i)), program.init()).data), hex(D.preset(i)));
  const from = (effects) => { const { data, report } = program.fromCommon({ kind: 'effect', name: 'X', effects }, program.init()); whole(data, 'translated'); return { d: data, c: program.toCommon(data).effects, report }; };
  const q = from({ eq: { bands: [{ kind: 'peak', hz: 1000, gain: -4, q: 1 }, { kind: 'lowshelf', hz: 100, gain: 3 }] } });
  assert.equal(q.d[1], 1); assert.deepEqual(q.c.eq.bands.filter((x) => x.gain).map((x) => [x.hz, x.gain]).sort((a, b) => a[0] - b[0]), [[100, 3], [1000, -4]]);
  const s = from({ dynamics: { stages: [{ type: 'compressor', threshold: -20, ratio: 4, attack: 10, release: 200 }] } }); assert.equal(s.d[1], 5);
  const g = s.c.dynamics.stages[0]; assert.ok(Math.abs(g.threshold + 20) < 1 && Math.abs(g.ratio - 4) < 0.5 && Math.abs(g.release - 200) < 20, JSON.stringify(g));
  assert.ok(from({ reverb: { level: 1 }, distortion: { type: 'Overdrive', level: 1 } }).report.dropped.some((x) => /reverb/i.test(x)));
});

test('DPS-F7: demo model, files, descriptions, pacing', () => {
  reset(); const sim = f7.simulate(), raws = f7.fullDump.map((s) => { const r = U8(sim.handle(U8(s.bytes({ channel: 0 })))[0]); assert.ok(s.entry && s.accept(r)); assert.ok(r.length * 0.32 < s.timeout); return r; });
  assert.deepEqual(raws.map((r) => r.length).sort((a, b) => b - a)[0], 32137); assert.equal(raws.length, 4);
  const items = f7.libraryItems(raws); assert.deepEqual([items.length, items[0].name], [13, D.nameOf(D.preset(0))]);
  assert.match(f7.describe(items[0].msgs[0]), /^DPS-F7 program U1: .+ \(PEQ\)/); assert.match(f7.describe(U8(T.loadMessage(0, 256))), /load P1$/);
  const buf = U8(T.bufferDump(0, D.preset(4))); assert.equal(hex(program.fromSyx([buf])), hex(D.preset(4))); assert.ok(f7.gapAfter(buf) > buf.length * 0.32);
  assert.ok(f7.skipOnSend(U8(D.programDump(0, 300, D.preset(0)))) && !f7.skipOnSend(buf));
  assert.ok(f7.unitSetup.length);
});
