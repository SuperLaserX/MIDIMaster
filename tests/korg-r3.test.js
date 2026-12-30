// Korg R3: the controller list both ways, texts, the demo unit, the translator.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, { FACTORY, slotName } from '../js/devices/defs/korg-r3.js';
import { formatParam, parseParam, readParam, writeParam } from '../js/core/model/memmap.js';
import { rng } from '../js/devices/generic/generator.js';

const T = def._test, ctx = { channel: 3, settings: {} }, [timbre, program] = def.objects, random = rng(5);
const fill = (t) => { const d = t.plain(); for (const r of t.rows) { const vs = r.options ? r.options.map(([v]) => v) : Array.from({ length: 128 }, (_, i) => i); t.set(d, r.key, vs[Math.floor(random() * vs.length)]); } return d; };
const CSV = ['', '../../../../'].map((r) => `${r}re/docs_found/Korg/R3/midi-guide.csv`).find((f) => fs.existsSync(f));

test('R3: every controller of the list is there or left out on purpose', { skip: !CSV }, () => {
  const rows = [...T.timbre.rows, ...T.program.rows], cc = rows.filter((r) => r.cc !== undefined).map((r) => r.cc), nr = new Set(rows.filter((r) => r.nrpn).map((r) => r.nrpn.join()));
  assert.equal(new Set(cc).size, cc.length); const c1 = new Set(), n1 = new Set();
  for (const l of fs.readFileSync(CSV, 'utf8').trim().split(/\r?\n/).slice(1)) { const c = (l.match(/("[^"]*"|[^,]*)(,|$)/g) || []).map((x) => x.replace(/,$/, '')); if (/^\d+$/.test(c[5])) c1.add(Number(c[5])); if (/^\d+$/.test(c[10])) n1.add(`${c[10]},${c[11]}`); }
  assert.deepEqual([...c1].filter((n) => !cc.includes(n)).sort((a, b) => a - b), [1, 11, 64, 120, 121, 123]); assert.deepEqual(cc.filter((n) => !c1.has(n)), []);
  assert.deepEqual([[...n1].filter((n) => !nr.has(n)), [...nr].filter((n) => !n1.has(n))], [[], []]);
});

test('R3: every setting goes out and comes back, on its channel only', () => {
  for (const [o, t] of [[timbre, T.timbre], [program, T.program]]) {
    const d = fill(t), msgs = o.sendAll.build(d, ctx); let back = o.init(); assert.deepEqual(o.sendAll.build(back, ctx), []);
    for (const m of msgs) { assert.ok(m[0] === 0xb3 && m[1] < 120 && m[2] < 128); back = o.receive(m, back, ctx) ?? back; } assert.deepEqual(back, d); assert.equal(o.receive([0xb2, ...msgs[0].slice(1)], d, ctx), null);
    for (const p of o.params) for (const [i, r] of [t.rows.find((x) => x.key === p.key)].entries()) { assert.equal(i, 0); for (const v of r.options ? r.options.map(([x]) => x) : [0, 1, 40, 64, 90, 127]) { const e = Uint8Array.from(d); writeParam(e, p, v); assert.equal(readParam(e, p), v, p.key); assert.ok(!/undefined|NaN/.test(formatParam({ ...p, ...p.dynamic(e) }, v)), p.key); } }
    assert.deepEqual(o.receive([0xc3, 5], d, ctx), o.init(), 'another program: nothing is known');
  }
  const sim = def.simulate(), s = fill(T.timbre); for (const m of timbre.sendAll.build(s, { channel: 0 })) assert.deepEqual(sim.handle(m), []); assert.deepEqual(sim.state.timbre.data, s);
});

test('R3: values as the unit shows them', () => {
  const f = (o, key, v) => { const p = o.params.find((x) => x.key === key), t = (o === timbre ? T.timbre : T.program).plain(); T[o.key].set(t, key, v); return formatParam({ ...p, ...p.dynamic(t) }, v); };
  assert.deepEqual([0, 64, 127].map((v) => f(timbre, 'o2.semi', v)), ['-24', '0', '+24']); assert.deepEqual([0, 64, 127].map((v) => f(timbre, 'eq.low', v)), ['-15 dB', '0 dB', '+15 dB']); assert.deepEqual([0, 1, 63, 64, 65, 127].map((v) => f(timbre, 'a.pan', v)), ['L63', 'L63', 'L1', 'center', 'R1', 'R63']);
  assert.deepEqual([0, 15, 31, 33, 50, 64, 96, 100, 127].map((v) => f(timbre, 'f1.type', v)), ['LPF 24', 'LPF 24 > LPF 12 15', 'LPF 12', 'LPF 12', 'LPF 12 > HPF 50', 'HPF', 'BPF', 'BPF > Thru 100', 'Thru']);
  for (const [k, text, v] of [['o2.semi', '+12', 95], ['eq.low', '-15 dB', 0], ['a.pan', 'R20', 84], ['a.pan', 'L63', 1], ['f1.eg', '-10', 54]]) assert.equal(parseParam(timbre.params.find((p) => p.key === k), text), v, `${k} ${text}`);
  assert.equal(FACTORY.length, 128); assert.deepEqual([[0, 'Hypnotic'], [31, 'HPF Fall'], [32, 'Strings'], [63, 'Octagon'], [64, 'ChordHit'], [95, 'VPM Bass'], [127, 'Audio In']].map(([i, t]) => [slotName(i), FACTORY[i] === t]), [['A-1', true], ['D-8', true], ['E-1', true], ['H-8', true], ['I-1', true], ['L-8', true], ['P-8', true]]);
});

test('R3: translator', () => {
  const d = fill(T.timbre); assert.deepEqual(timbre.fromCommon(JSON.parse(JSON.stringify(timbre.toCommon(d))), timbre.init()).data, d);
  const c = { model: 1, kind: 'patch', osc: [{ on: true, wave: 'triangle', level: 1 }, { on: true, wave: 'square', level: 0.5 }], filter: { type: 'hpf', cutoff: 0.5, resonance: 0.25, envDepth: -0.5, env: { attack: 0, decay: 0.5, sustain: 0.5, release: 0.25 } }, amp: { level: 1, env: { attack: 0.1, decay: 0.2, sustain: 0.8, release: 0.4 } } };
  const b = timbre.toCommon(timbre.fromCommon(c, timbre.init()).data); assert.deepEqual([b.osc[0].wave, b.osc[1].wave, b.filter.type], ['triangle', 'square', 'hpf']); for (const [x, y] of [[b.filter.cutoff, 0.5], [b.filter.envDepth, -0.5], [b.amp.env.sustain, 0.8], [b.osc[1].level, 0.5]]) assert.ok(Math.abs(x - y) < 0.02, `${x} ${y}`);
});
