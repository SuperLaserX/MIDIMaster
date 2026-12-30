// Korg ER-1: the NRPN list both ways, the mutes in one message, patterns, the demo unit, the translator.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, { select } from '../js/devices/defs/korg-electribe-er-1.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';
import { rng } from '../js/devices/generic/generator.js';

const T = def._test, ctx = { channel: 9, settings: {} }, [part, pattern] = def.objects, random = rng(9);
const fill = (t) => { const d = t.plain(); for (const r of t.rows) { const vs = r.options ? r.options.map(([v]) => v) : Array.from({ length: (r.max ?? 127) + 1 }, (_, i) => i); t.set(d, r.key, vs[Math.floor(random() * vs.length)]); } return d; };
const CSV = ['', '../../../../'].map((r) => `${r}re/docs_found/Korg/Electribe ER-1/midi-guide.csv`).find((f) => fs.existsSync(f));

test('ER-1: every number of the list', { skip: !CSV }, () => {
  const mine = [...T.part.rows, ...T.pattern.rows].map((r) => r.nrpn.join()), theirs = fs.readFileSync(CSV, 'utf8').trim().split(/\r?\n/).slice(1).map((l) => { const c = (l.match(/("[^"]*"|[^,]*)(,|$)/g) || []).map((x) => x.replace(/,$/, '')); return `${c[10]},${c[11]}`; });
  assert.deepEqual([...mine].sort(), theirs.sort());
});

test('ER-1: settings out and back, mutes, patterns, demo unit', () => {
  for (const [o, t] of [[part, T.part], [pattern, T.pattern]]) {
    const d = fill(t), msgs = o.sendAll.build(d, ctx); assert.equal(msgs.length, 3 * t.rows.length); let back = o.init();
    for (const m of msgs) { assert.ok(m[0] === 0xb9 && [99, 98, 6].includes(m[1])); back = o.receive(m, back, ctx) ?? back; } assert.deepEqual(back, d); assert.deepEqual(o.sendAll.build(o.init(), ctx), []);
    for (const p of o.params) for (const v of p.options ? p.options.map(([x]) => x) : [0, 64, 127]) { const e = Uint8Array.from(d); writeParam(e, p, v); assert.equal(readParam(e, p), v, p.key); assert.ok(!/undefined|NaN/.test(formatParam({ ...p, ...p.dynamic?.(e) }, v))); }
  }
  let d = pattern.init(); for (const n of [0, 1]) writeParam(d, T.mutes[n], 1); assert.deepEqual(T.mutes[1].send(1, ctx, d), [[0xb9, 99, 2], [0xb9, 98, 109], [0xb9, 6, 3]]); writeParam(d, T.mutes[0], 0); assert.deepEqual(T.mutes.map((p) => readParam(d, p)), [0, 1, 0, 0]);
  assert.deepEqual([0, 64, 128, 255].map(T.patternName), ['A01', 'B01', 'C01', 'D64']); assert.deepEqual(select(130, 9), [[0xb9, 0, 0], [0xb9, 32, 1], [0xc9, 2]]);
  const sim = def.simulate(); d = fill(T.pattern); for (const m of pattern.sendAll.build(d, { channel: 0 })) sim.handle(m); assert.deepEqual(sim.state.pattern.data, d);
});

test('ER-1: translator', () => {
  const d = fill(T.part); assert.deepEqual(part.fromCommon(JSON.parse(JSON.stringify(part.toCommon(d))), part.init()).data, d);
  const c = part.toCommon(part.fromCommon({ model: 1, kind: 'patch', osc: [{ on: true, wave: 'triangle', level: 1 }], amp: { level: 0.5, env: { attack: 0, decay: 0.25, sustain: 0, release: 0.1 } } }, part.init()).data); assert.equal(c.osc[0].wave, 'triangle'); assert.ok(Math.abs(c.amp.env.decay - 0.25) < 0.01);
});
