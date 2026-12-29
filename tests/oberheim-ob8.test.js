// The OB-8 editor by itself: messages, settings, translator, demo unit, files. Against the unit's programs: oberheim-ob8-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../js/devices/defs/oberheim-ob8-data.js';
import def, { _test as E } from '../js/devices/defs/oberheim-ob8.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';

const ctx = { channel: 2, data: {}, names: {} }, by = (k) => D.PARAMS.find((p) => p.key === k), put = (d, v) => { for (const [k, x] of Object.entries(v)) writeParam(d, by(k), x); return d; };
/** The demo unit as the editor's api. */
function demo() {
  const sim = def.simulate(), sent = [], send = (l) => { for (const m of l ?? []) { sent.push(m); sim.handle(Uint8Array.from(m)); } }, g = { transport: {}, connected: true, ctx };
  return { sim, st: sim.state, sent, send, g, api: { g, ctx, data: null, send, confirm: async () => true, request: async (b, ok, map) => { const [r] = sim.handle(Uint8Array.from(b)); assert.ok(ok(r)); return map(r); } } };
}

test('messages as the document of the maker has them; damaged ones refused', () => {
  const d = Uint8Array.from({ length: 27 }, (_, i) => (i * 37 + 9) & 255), m = D.message(5, d); assert.deepEqual(D.request(5), [0xf0, 0x10, 1, 0, 5, 0xf7]); assert.equal(m.length, 60); assert.deepEqual(m.slice(0, 7), [0xf0, 0x10, 1, 1, 5, 9, 0]);
  assert.deepEqual(D.parse(m), { n: 5, data: d }); assert.deepEqual(D.parse([0xf0, 0, 0, 0x2f, 4, ...m.slice(3)]), { n: 5, data: d }, 'the later MIDI kit');
  for (const bad of [m.slice(0, -1), m.slice(0, -3).concat(0xf7), m.with(1, 0x41), m.with(4, 126), m.with(9, 16), []]) assert.equal(D.parse(bad), null); assert.match(def.describe(m.slice(0, -3)), /damaged/); assert.equal(def.describe([0xf0, 0x10, 6, 1, 0, 0xf7]), null);
  assert.deepEqual([0, 7, 8, 16, 24, 119].map(D.programName), ['A1', 'A8', 'B1', 'AB1', 'C1', 'ABCD8']); assert.equal(new Set(D.PROGRAMS.map((p) => p[1])).size, 120);
  const l = D.initLayers(); assert.deepEqual(D.layersIn(D.layerMessages(l)), l); assert.equal(D.layersIn(D.layerMessages(l).slice(1)), null);
});

test('every setting has bits of its own, and all its values come back with a text', () => {
  for (const [params, make, spare] of [[D.PARAMS, D.initProgram, 1], [D.LAYER_PARAMS, D.initLayers, 24 * 2 + 18 * 8]]) {
    assert.equal(new Set(params.map((p) => p.key)).size, params.length); const start = make(), used = new Uint8Array(start.length);
    for (const p of params) {
      const { min, max } = paramRange(p), values = p.options ? p.options.map(([x]) => x) : Array.from({ length: max - min + 1 }, (_, i) => min + i), mask = new Uint8Array(start.length), zero = new Uint8Array(start.length); writeParam(zero, p, 0);
      for (const v of values) { const d = make(), z = zero.slice(); writeParam(d, p, v); writeParam(z, p, v); z.forEach((x, i) => { mask[i] |= x; }); assert.equal(readParam(d, p), v, p.key); assert.doesNotMatch(String(formatParam(p, v)), /undefined|NaN/); writeParam(d, p, readParam(start, p)); assert.deepEqual(d, start, p.key); }
      if (!/(lo|up)$/.test(p.key)) mask.forEach((x, i) => { assert.equal(used[i] & x, 0, `${p.key} byte ${i}`); used[i] |= x; }); else used[p.offset] = 255;
    }
    const left = used.reduce((n, x) => n + (8 - x.toString(2).replace(/0/g, '').length), 0); assert.equal(left, spare, `bits without a setting: ${[...used].map((x, i) => (x === 255 ? '' : `${i}:${x.toString(2)}`)).filter(Boolean).slice(0, 6)}`);
  }
});

test('nothing is stored before the person says so; Edit live then stores each change and plays it', async () => {
  const { st, sent, send, g, api } = demo(), d = put(D.initProgram(), { k16: 9 }); api.data = d; E.program.target.set(9);
  assert.equal(E.program.notLive, true); assert.equal(E.program.sendParam(by('k16'), 3, d, ctx), null);
  assert.equal(await E.startLive({ ...api, confirm: async (_t, text) => { assert.match(text, /program B2.*replaced/); return false; } }), false); assert.equal(sent.length, 0);
  await E.startLive(api); assert.equal(E.program.notLive, false); assert.match(E.program.warning(), /B2/); assert.deepEqual(sent.map((m) => m[0]), [0xf0, 0xc2]);
  for (const p of D.PARAMS) for (const v of [paramRange(p).min, paramRange(p).max]) { writeParam(d, p, v); send(E.program.sendParam(p, v, d, ctx)); assert.deepEqual(st.memory.slice(9 * 27, 10 * 27), d, p.key); assert.deepEqual(st.playing, d, p.key); }
  E.program.target.set(3); assert.equal(E.program.notLive, true, 'another number stops it'); await E.startLive(api); g.transport = {}; assert.equal(E.program.notLive, true, 'another connection stops it');
});

test('programs, splits and doubles: read, store, play; the pauses of the unit', async () => {
  const { st, send, api } = demo(), s = E.program.slots; assert.deepEqual(await s.fetch(api, 14, 7), st.memory.slice(119 * 27, 120 * 27)); assert.equal(E.work.n, 119);
  const d = put(D.initProgram(), { lfoWave: 5, volume: 21 }); send(s.store(2, 4, ctx, d)); assert.equal(st.program, 20); assert.deepEqual(await s.fetch(api, 2, 4), d); assert.match(s.storeQuestion(2, 4), /AB5.*replaces/); send([s.recall(0, 3, ctx)]); assert.equal(st.program, 3);
  const l = await E.layers.fetch(api); assert.deepEqual(l, D.initLayers()); l[161] = 63; l[0] = 119; send(E.layers.sendAll.build(l)); assert.deepEqual(await E.layers.fetch(api), l); assert.ok(E.layers.sendAll.question());
  assert.equal(def.gapAfter(D.message(0, d)), 40); assert.equal(def.gapAfter([0xc3, 1]), 60); assert.equal(def.gapAfter([0x90, 60, 1]), 0);
  assert.equal(def.fullDump.length, 126); for (const [n, x] of def.fullDump.entries()) assert.ok(x.accept(D.message(n, d)) && !x.accept(D.message(n ? 0 : 1, d)));
});

test('a dump of everything as files', () => {
  const { sim, st } = demo(), all = def.fullDump.flatMap((x) => sim.handle(x.bytes())), items = def.libraryItems(all); assert.equal(items.length, 121); assert.deepEqual(items[7].data, st.memory.slice(189, 216)); assert.equal(items[120].object, 'layers'); assert.equal(items[120].msgs.length, 6);
  for (const m of all) { assert.ok(def.recognise(m)); assert.doesNotMatch(def.describe(m), /undefined|null|NaN|damaged/); }
  assert.match(def.sendQuestion(all), /programs A1 to ABCD8 \(120\) and the splits and doubles/); assert.match(def.sendQuestion([all[8]]), /program B1 /); assert.equal(def.sendQuestion([[0xf0, 0x41, 0xf7]]), null);
  for (const o of def.objects) { const x = o.init(), raw = o.toSyx(x), msgs = []; let a = 0; raw.forEach((b, i) => { if (b === 0xf7) { msgs.push(raw.slice(a, i + 1)); a = i + 1; } }); assert.deepEqual(o.fromSyx(msgs), x, o.key); }
});

test('translators: their own data exactly, other sounds in range', () => {
  const d = put(D.initProgram(), { k16: 50, k9: 33, k8: 44, k4: 5, k2: 6, k6: 7, k0: 8, k5: 9, k3: 10, k7: 11, k1: 12, k17: 19, k18: 12, k15: 50, wave1: 3, wave2: 2, k10: 20, pw2: 41, s110: 1, s20: 1, k12: 31, k11: 22, lfoWave: 3, k14: 13, s60: 1, s80: 0, volume: 55, s50: 1, k13: 17, s111: 1, s61: 1 }), c = E.program.toCommon(d);
  assert.deepEqual(E.program.fromCommon(c, D.initProgram()).data, d); delete c.extra; const { data, report } = E.program.fromCommon(c, D.initProgram()); assert.ok(report.mapped.length > 12);
  for (const k of ['k16', 'k9', 'k8', 'k4', 'k2', 'k6', 'k0', 'k5', 'k3', 'k7', 'k1', 'k17', 'k18', 'wave1', 'wave2', 'k10', 'pw2', 's110', 's20', 's21', 'k12', 'k11', 'lfoWave', 'k14', 's60', 's80', 'volume', 's50', 's51', 'k13', 's111', 's61', 's81', 's71', 's70']) assert.equal(readParam(data, by(k)), readParam(d, by(k)), k); assert.ok(Math.abs(D.detuneCents(readParam(data, by('k15'))) - D.detuneCents(50)) < 1);
  const low = E.program.fromCommon({ osc: [{ wave: 'saw', coarse: -12 }, { wave: 'square', coarse: -5, fine: -20 }] }, D.initProgram()); assert.deepEqual(['k18', 'k17'].map((k) => readParam(low.data, by(k))), [0, 7]); assert.match(low.report.approximated.join(), /octave/);
  const odd = E.program.fromCommon({ name: 'X', osc: [{ wave: 'supersaw' }, { wave: 'square', coarse: 'wide+' }, { wave: 'noise', level: 0.5 }, { wave: 'sine', coarse: 5 }], voice: { mode: 'legato' }, filter: { type: 'hpf', cutoff: 2, lfo1: 1, envDepth: -1 }, pitch: { envDepth: 1, lfo2: 1 }, amp: { lfo1: 1, env: { attack: 2, decay: -1, sustain: 1, release: 9 } }, mix: { ring: 1 }, lfo: [{ wave: 'odd', rate: 3 }], effects: { delay: { level: 1 } } }, D.initProgram());
  for (const q of D.PARAMS) { const { min, max } = paramRange(q), v = readParam(odd.data, q); assert.ok(v >= min && v <= max, q.key); } assert.ok(odd.report.dropped.length >= 4); assert.ok(readParam(E.program.fromCommon({}, D.initProgram()).data, by('volume')) === 63);
});
