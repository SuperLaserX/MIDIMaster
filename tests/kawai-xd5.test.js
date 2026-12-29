// Kawai XD-5 (docs/devices/kawai-xd5.md) against its "Wave list / MIDI data format".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/kawai-xd5.js';
import * as X from '../js/devices/defs/kawai-xd5-data.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const obj = (k) => def.objects.find((o) => o.key === k), par = (o, k) => { const p = obj(o).params.find((x) => x.key === k); assert.ok(p, k); return p; };

test('waves at the numbers of the list', () => {
  assert.equal(X.WAVES.length, 256);
  for (const [n, t] of Object.entries({ 1: 'SINE', 13: 'SAWTOOTH', 36: 'PULSE', 42: 'SUB WOOFER', 43: 'DRY KICK', 50: 'STWCOPEQ SN', 60: 'X STICK', 62: 'POWER TOM 10', 68: 'HH OPEN', 76: 'BOB CLAPS', 88: 'WOOD BLOCK', 105: 'ANALOG MARACA', 106: 'BRASS HIT', 110: 'ICE BELL', 116: 'WHITE NOISE', 117: 'R DRY KICK', 129: 'R COMPREGGAE SN', 135: 'R BOB RIM', 142: 'R HH OPEN', 149: 'R LIGHT EDGE', 151: 'R SNAP', 158: 'R TALKING DRUM', 170: 'R WUHAN GONG', 177: 'R BRASS HIT', 185: 'R GLASS MAX', 186: 'SLIT DRUM REPEAT', 189: 'B DRY KICK', 204: 'B X STICK', 211: 'B SIDE CYMBAL', 215: 'B CONGA OPEN', 224: 'B METAL HIT', 225: 'SH DRY LITE KICK', 231: 'RH DRY KICK', 234: 'OMNI 1', 249: 'RANDOM NOISE 1', 256: 'SP4 HH GROUP' })) assert.equal(X.WAVES[n - 1], t, n);
});

test('settings: byte and number of the tables', () => {
  const put = (o, k, v) => { const d = new Uint8Array(X.SIZES[o]), p = par(o, k); writeParam(d, p, v); return [[...d.keys()].filter((i) => d[i]).map((i) => [i, d[i]]), p.num]; };
  for (const [k, v, bytes, num] of [['volume', 90, [[10, 90]], 10], ['output', 15, [[11, 15]], 11], ['mode', 2, [[13, 2]], 13], ['poly', 2, [[13, 8]], 14], ['am12', 1, [[13, 16]], 15], ['am34', 1, [[13, 32]], 16], ['on3', 1, [[14, 4]], undefined], ['bendVel', 9, [[17, 9]], 19], ['s1.delay', 9, [[18, 9]], 20], ['s2.wave', 255, [[23, 1], [27, 127]], 21], ['s4.coarse', 48, [[33, 48]], 22], ['s1.track', 1, [[30, 64]], 23], ['s2.fixed', 115, [[35, 115]], 24], ['s3.fine', 9, [[40, 9]], 25], ['s1.bend', 1, [[42, 2]], 26], ['s4.curve', 7, [[45, 28]], 27],
    ['s1.level', 9, [[46, 9]], 28], ['s2.attack', 9, [[51, 9]], 29], ['s3.decay', 9, [[56, 9]], 30], ['s4.sustain', 9, [[61, 9]], 31], ['s1.release', 9, [[62, 9]], 32], ['s4.velLevel', 9, [[69, 9]], 33], ['s4.velDecay', 9, [[73, 9]], 34], ['f1.cutoff', 9, [[74, 9]], 35], ['f2.resonance', 7, [[77, 7]], 36], ['f1.velCutoff', 9, [[78, 9]], 37], ['f2.envDepth', 9, [[81, 9]], 38], ['f1.envVel', 9, [[82, 9]], 39], ['f1.attack', 9, [[84, 9]], 40], ['f1.decay', 9, [[86, 9]], 41], ['f1.sustain', 9, [[88, 9]], 42], ['f1.release', 9, [[90, 9]], 43], ['f2.velDecay', 9, [[93, 9]], 44]]) assert.deepEqual(put('single', k, v), [bytes, num], k);
  for (const [k, v, at, num] of [['volume', 9, 10, 55], ['output', 9, 11, 56], ['k0.single', 63, 12, 57], ['k0.submix', 7, 13, 61], ['k0.level', 9, 14, 60], ['k0.pitch', 9, 15, 58], ['k0.tune', 9, 16, 59], ['k87.single', 9, 447, 57], ['k87.tune', 9, 451, 59]]) assert.deepEqual(put('kit', k, v), [[[at, v]], num], k);
  assert.deepEqual(put('output', 'panH', 20), [[[7, 20]], 62]); assert.equal(X.noteName(21), 'A-1'); assert.equal(X.noteName(108), 'C7'); assert.equal(X.noteName(115), 'G7');
  for (const o of ['single', 'kit', 'output']) { const d = obj(o).init(); for (const p of obj(o).params) { const v = readParam(d, p); assert.ok(p.options ? v < 256 : v >= p.min && v <= p.max, p.key); } }
});

test('messages', () => {
  assert.deepEqual(X.request('kit', 1, 3, { deviceId: 2 }), [0xf0, 0x40, 2, 0, 0, 6, 2, 67, 0xf7]); assert.deepEqual(X.requestBank('output', 0), [0xf0, 0x40, 0, 1, 0, 6, 1, 0, 0xf7]);
  assert.deepEqual(obj('single').sendParam(par('single', 's3.wave'), 200, null, {}), [0xf0, 0x40, 0, 0x10, 0, 6, 21, 5, 72, 0xf7]); assert.deepEqual(obj('kit').sendParam(par('kit', 'k87.pitch'), 60, null, {}), [0xf0, 0x40, 0, 0x10, 0, 6, 58, 87, 60, 0xf7]); assert.deepEqual(obj('output').sendParam(par('output', 'panC'), 20, null, {}), [0xf0, 0x40, 0, 0x10, 0, 6, 62, 4, 20, 0xf7]);
  assert.deepEqual(obj('single').sendParam(par('single', 'on1'), 1, null, {}), []); assert.deepEqual(X.select('kit', 1, 2, {}).at(-1), [0xc0, 82]);
  const one = X.buildOne('single', X.initSingle(), 0, 9); assert.equal(one.length, 8 + 95 + 1); assert.equal(X.decode(one)[0].slot, 9); assert.equal(X.decode(one.map((v, i) => (i === 20 ? v ^ 1 : v))), null);
});

test('demo unit: every setting sent makes the same sound; store, dumps, Head Library', async () => {
  const sim = def.simulate(), sent = [], api = { ctx: {}, g: { demo: true }, send: (l) => { for (const m of Array.isArray(l[0]) ? l : [l]) { sent.push(m); sim.handle(m); } }, request: async (ask, ok, take) => { for (const m of sim.handle(ask)) if (ok(m)) return take(m); throw new Error('none'); } };
  for (const o of ['single', 'kit', 'output']) {
    const n = X.SIZES[o], d = Uint8Array.from(obj(o).init()); for (const p of obj(o).params) if (p.num !== undefined) writeParam(d, p, p.options ? p.options[p.offset % p.options.length][0] : p.min + (p.offset * 7) % (p.max - p.min + 1));
    if (o !== 'output') X.putName(d, 'ABCDEFGHIJ'); for (const m of def._test.everySetting(o, d, {})) sim.handle(m); if (o === 'single') d[14] = sim.now[o][14]; assert.deepEqual([...sim.now[o]], [...d], o); assert.equal(d.length, n);
  }
  const k = await obj('kit').slots.fetch(api, 0, 4); assert.equal(X.nameOf(k), 'KIT 5'); assert.deepEqual(sent.at(-1), [0xc0, 68]); X.putName(k, 'MINE'); const names = []; assert.deepEqual(sim.handle(obj('kit').slots.store(0, 4, {}, k))[0][3], 0x40); await obj('kit').slots.scanBank(api, 0, (i, t) => { names[i] = t; }); assert.equal(names[4], 'MINE');
  sim.protect = true; assert.equal(sim.handle(obj('kit').slots.store(0, 4, {}, k))[0][3], 0x42);
  for (const s of def.fullDump.slice(0, 3)) assert.ok(s.accept(sim.handle(s.bytes({}))[0]), s.label); assert.equal(def.libraryItems([X.buildAll(sim.mem, 0)]).length, 96);
  const s = sim.mem.single[5]; assert.deepEqual([...obj('single').fromCommon(obj('single').toCommon(s)).data], [...s]); assert.deepEqual([...obj('kit').fromCommon(obj('kit').toCommon(k)).data], [...k]);
  const own = obj('single').toCommon(s); delete own.extra; const back = obj('single').fromCommon(own).data; assert.equal(readParam(back, par('single', 's1.wave')), 47); assert.equal(readParam(back, par('single', 'on2')), 0);
});
