// Clavia Nord Wave 2 (clavia-nordwave2*.js): the control changes of its program 1.24. clavia-nordwave2-emu.test.js compares them with the program itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { placeOf } from '../js/devices/defs/clavia-nordwave2.js';
import { LAYER, PROGRAM, CLOCK, division, valueOf, ccOf } from '../js/devices/defs/clavia-nordwave2-data.js';

const { layerInit, programInit, L, P, recall } = def._test, [layer, program] = def.objects, ctx = { channel: 2 };
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i), par = (o, k) => o.params.find((p) => p.key === k), seen = (o, k, d) => { const p = par(o, k); return { ...p, ...p.dynamic?.(d) }; };
const feed = (o, d, msgs, c = ctx) => msgs.reduce((x, m) => o.receive(m, x, c) ?? x, d);
const other = (t) => { const d = t === L ? layerInit() : programInit(); t.rows.forEach((r, i) => { d[i] = (i * 13 + 5) % (r.hi - r.lo + 1); }); return d; };

test('every control change of the MIDI chapter has its place, each one once', () => {
  const own = [...LAYER, ...PROGRAM].map((r) => r.cc).sort((a, b) => a - b); assert.equal(new Set(own).size, own.length); assert.equal(own.length, 94);
  // 0 and 32 choose banks; 1, 7, 10, 11 and 64 are wheel, volume, pan and pedals; 120 to 127 are for notes and modes
  for (const n of [0, 1, 7, 10, 11, 32, 64, 120, 121, 122, 123, 124, 125, 126, 127]) assert.ok(!own.includes(n), String(n));
  for (const o of def.objects) assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
});

test('every value of every setting goes out and comes back', () => {
  for (const r of [...LAYER, ...PROGRAM]) for (let v = r.lo; v <= r.hi; v++) { const n = ccOf(r, v); assert.ok(n >= 0 && n < 128); assert.equal(valueOf(r, n), v, `${r.key} ${v}`); }
  for (const r of [...LAYER, ...PROGRAM]) assert.deepEqual([valueOf(r, 0), valueOf(r, 127)], [r.lo, r.hi], r.key);
});

test('a dump of the unit fills the Layer page, and Send gives the same messages', () => {
  const want = other(L), msgs = layer.sendAll.build(want, ctx); assert.equal(msgs.length, LAYER.length); assert.ok(msgs.every((m) => m[0] === 0xb2 && m.length === 3));
  assert.deepEqual([...feed(layer, layerInit(), msgs)], [...want]); assert.equal(layer.receive(msgs[0], want, ctx), null);
  assert.equal(layer.receive([0xb3, 38, 9], want, ctx), null); assert.equal(layer.receive([0xb2, 3, 9], want, ctx), null); // another channel; a setting of the program
});

test('the channel of a layer takes the place of the one in focus', () => {
  const d = layerInit(); d[par(layer, 'to').offset] = 8; d[L.at.cutoff] = 64;
  assert.deepEqual(layer.sendParam(par(layer, 'cutoff'), 64, d, ctx), [[0xb7, 59, 64]]); assert.equal(layer.receive([0xb7, 59, 10], d, ctx)[L.at.cutoff], 10); assert.equal(layer.receive([0xb2, 59, 10], d, ctx)[L.at.cutoff], 10);
  assert.deepEqual(layer.sendParam(par(layer, 'to'), 8, d, ctx), []);
});

test('programs, Live programs and waveforms by number', () => {
  assert.deepEqual([placeOf(0), placeOf(24), placeOf(25), placeOf(399)], ['A:11', 'A:55', 'B:11', 'P:55']);
  assert.deepEqual(recall(1, 2), [[0xb2, 0, 0], [0xb2, 32, 0], [0xc2, 0]]); assert.deepEqual(recall(400, 2), [[0xb2, 0, 0], [0xb2, 32, 3], [0xc2, 24]]); assert.deepEqual(recall(405, 2), [[0xb2, 0, 6], [0xb2, 32, 0], [0xc2, 4]]);
  assert.deepEqual([recall(0, 2), recall(406, 2)], [[], []]);
  const p = par(program, 'program'); for (const n of [1, 125, 126, 400, 401, 405]) assert.equal(p.get(feed(program, programInit(), recall(n, 2))), n);
  assert.equal(p.options.length, 406); const d = programInit(); p.set(d, 300); assert.equal(p.get(d), 300);
  const w = layerInit(), c = par(layer, 'category'), v = par(layer, 'waveform'); w[c.offset] = 3; assert.deepEqual(c.send(3, ctx, w), []); // both are needed
  w[v.offset] = 8; assert.deepEqual(v.send(8, ctx, w), [[0xb2, 0, 2], [0xb2, 32, 2], [0xc2, 7]]); const back = feed(layer, layerInit(), v.send(8, ctx, w)); assert.deepEqual([back[c.offset], back[v.offset]], [3, 8]);
  assert.equal(p.get(feed(program, programInit(), v.send(8, ctx, w))), 0); // a waveform is not a program
});

test('the Program page: levels, pedals and notes off', () => {
  const want = other(P); assert.deepEqual([...feed(program, programInit(), PROGRAM.map((_r, i) => program.sendParam({ offset: i }, 0, want, ctx)[0])).slice(0, PROGRAM.length)], [...want.slice(0, PROGRAM.length)]);
  const s = par(program, 'sustain'), d = feed(program, programInit(), [[0xb2, 64, 100], [0xb2, 1, 33]]); assert.deepEqual([d[s.offset], d[par(program, 'wheel').offset]], [127, 33]); assert.deepEqual(program.sendParam(s, 127, d, ctx), [[0xb2, 64, 127]]);
  let sent = null; program.actions[0].run({ ctx, send: (m) => { sent = m; } }); assert.deepEqual(sent, [[0xb2, 64, 0], [0xb2, 123, 0]]);
});

test('texts follow the other settings, and typed text finds its value', () => {
  const d = layerInit(), rate = () => seen(layer, 'lfoRate', d); const free = rate().format(64); assert.match(free, /Hz/); d[L.at.lfoSync] = 1; assert.equal(rate().format(0), '4/1'); assert.equal(rate().format(127), '1/64'); assert.equal(rate().parse('1/8T'), rate().parse('1/8t')); assert.equal(rate().format(rate().parse('1/8T')), '1/8T'); assert.equal(rate().parse('9/9'), null);
  assert.deepEqual([seen(layer, 'modDec', d).label, seen(layer, 'treble', d).hidden, seen(layer, 'eqFreq', d).hidden], ['Decay', false, true]); d[L.at.modAr] = 1; d[L.at.eqType] = 1; assert.deepEqual([seen(layer, 'modDec', d).label, seen(layer, 'treble', d).hidden, seen(layer, 'eqFreq', d).hidden], ['Release', true, false]);
  assert.equal(seen(layer, 'arpRange', d).label, 'Range'); d[L.at.arpMode] = 2; assert.equal(seen(layer, 'arpRange', d).label, 'Gate Envelope');
  for (const p of def.objects.flatMap((o) => o.params)) if (p.parse && p.format) for (let v = p.min; v <= p.max; v++) assert.equal(p.format(p.parse(p.format(v))), p.format(v), `${p.key} ${v}`);
  assert.equal(par(layer, 'cutoff').parse('1 kHz'), par(layer, 'cutoff').parse('1000 Hz')); assert.deepEqual([CLOCK.arp.length, CLOCK.lfo.length, CLOCK.fx.length, CLOCK.delay.length], [9, 17, 15, 17]); assert.equal(division(CLOCK.arp, 0), '1/2');
});

test('nothing here is System Exclusive, and the editor does not answer to it', () => {
  const all = [...layer.sendAll.build(other(L), ctx), ...def.objects.flatMap((o) => o.params.flatMap((p) => { const d = o.init(); if (p.set) p.set(d, 1); else d[p.offset] = 1; return (p.send ? p.send(1, ctx, d) : o.sendParam(p, 1, d, ctx)) ?? []; }))];
  assert.ok(all.length > 180); for (const m of all) assert.ok([0xb0, 0xc0].includes(m[0] & 0xf0) && m.slice(1).every((b) => b >= 0 && b < 128), String(m));
  assert.equal(def.noSysex, true); assert.equal(layer.toSyx, null); assert.equal(layer.receive([0xf0, 0x33, 0xf7], layerInit(), ctx), null);
  const sim = def.simulate(ctx); for (const m of all) sim.handle(m); assert.equal(sim.state.sysex, 0);
});

test('a layer is kept exactly in the Head Library, and a foreign sound gives a layer with all values in range', () => {
  const d = other(L), c = layer.toCommon(d), back = layer.fromCommon(c); assert.deepEqual([...back.data.slice(0, LAYER.length)], [...d.slice(0, LAYER.length)]); assert.deepEqual(back.report.mapped, ['Layer (exact)']);
  const { extra, ...plain } = layer.toCommon(layerInit()); assert.equal(extra.family, 'clavia-nordwave2'); assert.deepEqual([plain.velocity.on, plain.filter.slope], [false, 24]);
  const f = layer.fromCommon({ kind: 'patch', voice: { mode: 'mono', portamento: { on: true, time: 0.5 } }, osc: [{ wave: 'saw', coarse: -36, fine: 7, level: 1 }, { wave: 'square', level: 1 }], filter: { type: 'hpf', slope: 24, cutoff: 0.5, resonance: 2, envDepth: -0.4, env: { attack: 0.2, decay: 0.3, sustain: 0.4, release: 0.5 } }, amp: { level: 1, env: { attack: 0, decay: 1, sustain: 0, release: 0.1 } }, velocity: { on: true, depths: { level: 1 } }, lfo: [{ wave: 'square', rate: 0.4 }], pitch: { lfo1: 0.3 }, effects: { delay: { time: 500, feedback: 0.2, level: 0.4 }, reverb: { type: 'Hall', level: 0.3 } } });
  const g = (k) => f.data[L.at[k]] + LAYER[L.at[k]].lo; assert.deepEqual([g('octave'), g('semi'), g('fine'), g('voice'), g('fltType'), g('fltInv'), g('ampVel'), g('lfoDest'), g('lfoWave'), g('rvbType'), g('reso')], [-3, 0, 7, 2, 5, 1, 3, 2, 3, 3, 127]);
  LAYER.forEach((r, i) => assert.ok(f.data[i] <= r.hi - r.lo, r.key)); assert.ok(f.report.dropped.length >= 2); assert.equal(seen(layer, 'dlyRate', f.data).format(f.data[L.at.dlyRate]), '500 ms');
});
