// Kurzweil PC88, ME-1, MicroPiano: programs, controllers, registered parameters, both ways; the values of the manuals.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import pc88, { VOICES, ALGORITHMS } from '../js/devices/defs/kurzweil-pc88.js';
import me1, { VOICES as ME, PANEL } from '../js/devices/defs/kurzweil-me-1.js';
import micro, { PROGRAMS } from '../js/devices/defs/kurzweil-micro-piano.js';
import { formatParam, parseParam, writeParam } from '../js/core/model/memmap.js';
import { rng } from '../js/devices/generic/generator.js';

const ctx = { channel: 4, settings: {} }, random = rng(3), P = (o, k) => o.params.find((p) => p.key === k);
const fill = (o) => { const d = o.init(), late = o._rows.map((r, i) => [r, i]).sort((a, b) => !!b[0].resets - !!a[0].resets); for (const [r, i] of late) { const n = r.options ? r.options.length : (r.max ?? 127) - (r.min ?? 0) + 1, k = Math.floor(random() * n); writeParam(d, o.params[i], r.options ? r.options[k][0] : (r.min ?? 0) + k); } return d; };

test('every setting out and back; an untouched page sends nothing', () => {
  for (const def of [pc88, me1, micro]) for (const o of def.objects) {
    assert.deepEqual(o.sendAll.build(o.init(), ctx), []);
    for (let i = 0; i < 5; i++) {
      const d = fill(o), msgs = o.sendAll.build(d, ctx); let back = o.init(); assert.ok(msgs.every((m) => m[0] >= 0xb0 && m[0] < 0xd0 && m.slice(1).every((x) => x >= 0 && x < 128)));
      for (const m of msgs) back = o.receive(m, back, ctx) ?? back; assert.deepEqual(back, d, o.key);
    }
    for (const p of o.params) for (const v of p.options ? p.options.map(([x]) => x) : [p.min, p.max]) { const t = formatParam(p, v); assert.ok(!/undefined|NaN/.test(t), `${p.key} ${v} ${t}`); if (p.parse) assert.equal(parseParam(p, t), v, `${p.key} ${t}`); }
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
  }
  const sim = pc88.simulate(), d = fill(pc88.objects[0]); for (const m of pc88.objects[0].sendAll.build(d, { channel: 0 })) assert.deepEqual(sim.handle(m), []); assert.deepEqual(sim.state[0], d);
});

test('PC88: the numbers of the guide', () => {
  const [c, u] = pc88.objects, alg = (v) => ALGORITHMS.options.find(([x]) => x === v)[1];
  assert.equal(VOICES.length, 64 + 128 + 77); assert.equal(ALGORITHMS.options.length, 48); assert.deepEqual([65, 77, 86, 112].map(alg), ['No reverb, bright', 'Hall, bright', 'Room, normal + Chorus 1', 'Hall, warm + Delay']);
  assert.deepEqual(P(c, 'c10.voice').send(2 * 128 + 74, ctx), [[0xb9, 0, 0], [0xb9, 32, 2], [0xc9, 74]]); assert.equal(VOICES.find(([v]) => v === 330)[1], 'VGM exp 74 Kurz Clean Kit'); assert.deepEqual(P(u, 'int.type').send(77, ctx), [[0xb4, 83, 77]]);
  assert.deepEqual([0, 100, 200].map((v) => P(u, 'tune').send(v, ctx).slice(2).map((m) => m[2])), [[0, 0], [64, 0], [127, 127]]); assert.equal(formatParam(P(u, 'transpose'), 52), '-12 semitones');
  let d = u.receive([0xb4, 91, 50], u.init(), ctx); d = u.receive([0xb4, 83, 70], d, ctx); assert.deepEqual(u.sendAll.build(d, ctx), [[0xb4, 83, 70]], 'another effect has levels of its own');
  assert.deepEqual(c.sendAll.build(c.receive([0xc2, 5], c.init(), ctx), ctx).at(-1), [0xc2, 5]);
});

test('ME-1 and MicroPiano: programs as the panel and MIDI count them', () => {
  const at = (panel) => ME[PANEL.findIndex((x) => x.panel === panel)]; assert.equal(new Set(ME.map(([v]) => v)).size, 256);
  // page 9 of the guide against page 11, and the examples of the addendum
  for (const [p, bank, n, name] of [['A1', 0, 0, 'Stereo Grand'], ['A9', 6, 0, 'Sweet Ivories'], ['J6', 0, 77, 'Scatman'], ['G8', 0, 55, 'Pipe Organ'], ['N14', 6, 109, 'Mono Synth Bass'], ['P16', 6, 127, 'Perc Circle'], ['H16', 6, 63, 'Classical Brass'], ['M1', 0, 96, 'Acoustic Guitar']]) assert.deepEqual(at(p), [bank * 128 + n, `${p} ${name}`]);
  assert.deepEqual(P(me1.objects[0], 'c2.voice').send(6 * 128 + 109, ctx), [[0xb1, 0, 0], [0xb1, 32, 6], [0xc1, 109]]);
  const o = micro.objects[0]; assert.equal(PROGRAMS.length, 32); assert.deepEqual(P(o, 'program').send(32, ctx), [[0xc4, 32]]); assert.deepEqual(P(o, 'effect').options.at(-1), [17, 'as the program']); assert.deepEqual([me1, micro].map((d) => d.link({ output: 'x' }).can.includes('reply')), [false, false]);
});
