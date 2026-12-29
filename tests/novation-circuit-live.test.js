// Novation Circuit Mono Station and Circuit Rhythm: the maker's lists, the messages, both ways, the translator.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import mono, { ROWS, initSound } from '../js/devices/defs/novation-circuit-mono-station.js';
import rhythm, { TRACK_ROWS, PROJECT_ROWS } from '../js/devices/defs/novation-circuit-rhythm.js';
import { paramRange, writeParam } from '../js/core/model/memmap.js';

let seed = 7;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const fill = (o) => { const d = o.init(); for (const p of o.params) { const { min, max } = paramRange(p); writeParam(d, p, min + rnd(max - min + 1)); } return d; };
const ctx = (settings = {}, channel = 0) => ({ channel, settings });
const csv = (dir) => fs.readFileSync(`re/docs_found/Novation/${dir}/midi-guide.csv`, 'utf8').trim().split(/\r?\n/).slice(1).map((l) => (l.match(/("[^"]*"|[^,]*)(,|$)/g) || []).map((x) => x.replace(/,$/, '').replace(/"/g, '')));
const HERE = fs.existsSync('re/docs_found/Novation/Circuit Rhythm/midi-guide.csv');

test('the published numbers and ranges', { skip: !HERE }, () => {
  const T = mono._test.T, seen = new Set(), range = (r) => (r.options ? [r.options[0][0], r.options.at(-1)[0]] : [r.min ?? 0, r.max ?? (r.cc8 ? 255 : 127)]);
  for (const [, , , name, , a, b, lo, hi, def] of csv('Circuit Mono Station')) {
    if (name === 'Category' || name === 'Trigger') continue;
    const r = ROWS.find((x) => (b === '' ? x.cc === Number(a) : x.cc8?.[0] === Number(a) && x.cc8[1] === Number(b)));
    assert.ok(r, name); seen.add(r.key);
    assert.deepEqual(range(r), name === 'Slope' ? [0, 1] : [Number(lo), Number(hi)], name); assert.equal(T.get(T.init(), r.key), Number(def), name);
  }
  assert.equal(seen.size, ROWS.length);
  const all = [...TRACK_ROWS.filter((r) => r.section === 't1'), ...PROJECT_ROWS], got = new Set();
  for (const [, , , name, , a, , lo, hi, def] of csv('Circuit Rhythm')) {
    const r = all.find((x) => x.cc === Number(a)); assert.ok(r, name); got.add(r.key);
    if (name !== 'Slope' && name !== '1. Tune') assert.deepEqual([...range(r), r.def ?? r.min ?? r.options?.[0][0] ?? 0], [Number(lo), Number(hi), Number(def)], name);
  }
  assert.equal(all.filter((r) => r.cc !== undefined && !got.has(r.key)).length, 0);
});

test('every value reaches the unit and comes back; no controller twice on a channel', () => {
  for (const [def, key, part] of [[mono, 'sound', 'sound'], [rhythm, 'tracks', 'tracks'], [rhythm, 'project', 'project']]) {
    const o = def.objects.find((x) => x.key === key), unit = def.simulate(), d = fill(o), msgs = o.sendAll.build(d, ctx());
    for (const m of msgs) { assert.ok(m.every((b) => b >= 0 && b < 256) && m[1] < 120); unit.handle(m); }
    assert.deepEqual(unit.state[part], d, key);
    let back = o.init(); for (const m of msgs) back = o.receive(m, back, ctx()) ?? back;
    assert.deepEqual(back, d);
  }
  for (const rows of [ROWS, TRACK_ROWS.filter((r) => r.section === 't1'), PROJECT_ROWS]) { const c = rows.flatMap((r) => (r.nrpn ? [r.nrpn.join(':')] : r.cc8 ?? [r.cc])); assert.equal(new Set(c).size, c.length); }
});

test('channels', async () => {
  const p = (def, o, key) => def.objects.find((x) => x.key === o).params.find((x) => x.key === key);
  assert.deepEqual(p(mono, 'sound', 'osc1.wave').send(3, ctx({}, 4)), [[0xb4, 80, 3]]);
  assert.deepEqual(p(mono, 'sound', 'osc2.coarse').send(129, ctx({ circuitMono: { osc2: 6 } }, 4)), [[0xb6, 30, 64], [0xb6, 62, 64]]);
  assert.deepEqual(p(rhythm, 'tracks', 't8.level').send(9, ctx()), [[0xb7, 29, 9]]); assert.deepEqual(p(rhythm, 'tracks', 't2.side.depth').send(9, ctx({ circuitRhythm: [0, 9] })), [[0xb9, 99, 1], [0xb9, 98, 4], [0xb9, 6, 9]]);
  assert.deepEqual(p(rhythm, 'project', 'flt.freq').send(9, ctx({}, 3)), [[0xbf, 79, 9]]);
  let kept; const set = { host: { device: { update: (x) => { kept = x; } } } };
  await rhythm.objects[0].actions[1].run({ ctx: ctx(), form: async (_t, f) => Object.fromEntries(f.map((x, i) => [x.key, i === 0 ? '12' : i === 1 ? '40' : x.value])), g: set });
  assert.deepEqual(kept, { circuitRhythm: [12, 14, 2, 3, 4, 5, 6, 7] });
  await mono.objects[0].actions[1].run({ ctx: ctx(), form: async () => ({ osc2: '3' }), g: set }); assert.deepEqual(kept, { circuitMono: { osc2: 3 } });
  const out = []; await mono.objects[0].actions[2].run({ ctx: ctx({}, 2), form: async () => ({ n: '63' }), send: (m) => out.push(m) }); assert.deepEqual(out, [[0xc2, 63]]);
});

test('translator of the Mono Station', () => {
  const o = mono.objects[0];
  for (let i = 0; i < 20; i++) { const d = fill(o); assert.deepEqual(o.fromCommon(o.toCommon(d), initSound()).data, d); }
  const { data, report } = o.fromCommon({ kind: 'patch', osc: [{ on: true, wave: 'square', coarse: -12, fine: 5, level: 1, pulseWidth: 0.5 }, { on: true, wave: 'saw', coarse: 7, fine: 0, level: 0.5 }, { on: true, wave: 'noise', level: 0.5 }], filter: { type: 'hpf', slope: 12, cutoff: 0.5, resonance: 1, envDepth: 1 }, voice: { mode: 'poly' }, amp: { env: { attack: 0, decay: 1, sustain: 0.5, release: 0.25 } }, lfo: [{ wave: 'sine', rate: 0.5 }] }, initSound());
  const g = (k) => mono._test.T.get(data, k), c = o.toCommon(data);
  assert.deepEqual(['osc1.wave', 'osc1.range', 'osc2.range', 'mix.osc1', 'mix.noise', 'flt.shape', 'flt.slope', 'flt.reso', 'env.5', 'env.decay'].map(g), [3, 0, 1, 255, 128, 2, 0, 127, 255, 127]);
  assert.deepEqual(c.osc.slice(0, 2).map((x) => [x.coarse, x.fine]), [[-12, 5], [7, 0]]);
  assert.ok(report.approximated.some((x) => /one voice/.test(x)) && report.approximated.some((x) => /LFO sine/.test(x)));
});
