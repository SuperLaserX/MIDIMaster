// Yamaha CP33, P-80, P-120 (docs/devices/yamaha-p-120.md) and P-100 (docs/devices/yamaha-p-100.md) against the MIDI Data Format of their manuals.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam, formatParam, paramRange } from '../js/core/model/memmap.js';

const load = async (id) => (await import(`../js/devices/defs/${id}.js`)).default;
const D = { cp33: await load('yamaha-cp33'), p80: await load('yamaha-p-80'), p120: await load('yamaha-p-120'), p100: await load('yamaha-p-100') };
const obj = (def, k) => def.objects.find((o) => o.key === k), par = (def, o, key) => { const p = obj(def, o).params.find((x) => x.key === key); assert.ok(p, `${o} ${key}`); return p; };
const hex = (m) => Array.from(m, (x) => x.toString(16).padStart(2, '0')).join(' '), bytes = (s) => Uint8Array.from(s.split(' ').map((x) => parseInt(x, 16)));
const sent = (def, o, key, v) => { const p = par(def, o, key), d = obj(def, o).init(); writeParam(d, p, v); const r = p.send ? p.send(v, { deviceId: 0 }, d) : obj(def, o).sendParam(p, v, d, { deviceId: 0 }); return (typeof r[0] === 'number' ? [r] : r).map(hex); };

test('CP33, P-80, P-120: the messages of their manuals', () => {
  assert.deepEqual(sent(D.p120, 'parts', 'p0_voice', 112 * 128 + 88), ['b0 00 00', 'b0 20 70', 'c0 58']); assert.deepEqual(sent(D.p80, 'parts', 'p2_voice', 118 * 128 + 4), ['b2 00 00', 'b2 20 76', 'c2 04']);
  assert.deepEqual(sent(D.cp33, 'parts', 'p1_voice', 124 * 128 + 32), ['b1 00 00', 'b1 20 7c', 'c1 20']); assert.equal(formatParam(par(D.cp33, 'parts', 'p1_voice'), 124 * 128 + 32), 'Wood Bass Variation');
  assert.deepEqual(sent(D.p80, 'system', 'split', 60), ['f0 43 73 66 11 00 14 3c f7']); assert.deepEqual(sent(D.p120, 'system', 'metronome', 5), ['f0 43 73 75 11 00 1b 05 f7']); assert.deepEqual(sent(D.cp33, 'parts', 'p4_damperLevel', 9), ['f0 43 73 7f 4c 11 04 3d 09 f7']);
  assert.deepEqual(sent(D.p80, 'system', 'clock', 3), ['f0 43 73 01 03 f7']); assert.deepEqual(sent(D.p80, 'system', 'tune', 0x5f4), ['f0 43 10 4c 00 00 00 00 05 0f 04 f7']); assert.equal(formatParam(par(D.p80, 'system', 'tune'), 0x20c), '-50.0 cents');
  assert.deepEqual(sent(D.p120, 'system', 'reverbType', 3 * 128 + 0x12), ['f0 43 10 4c 02 01 00 03 12 f7']); assert.deepEqual(sent(D.cp33, 'system', 'effectType', 0x47 * 128 + 0x10), ['f0 43 10 4c 02 01 40 47 10 f7']); assert.deepEqual(sent(D.p120, 'parts', 'p15_dry', 3), ['f0 43 10 4c 08 0f 11 03 f7']);
  assert.deepEqual(sent(D.cp33, 'parts', 'p0_fine', 8192 + 1), ['b0 65 00', 'b0 64 01', 'b0 06 40', 'b0 26 01', 'b0 65 7f', 'b0 64 7f']);
  assert.ok(!obj(D.p80, 'parts').params.some((p) => /pan|bend/.test(p.key))); assert.ok(!obj(D.cp33, 'system').params.some((p) => p.key === 'transpose'));
  assert.deepEqual([D.p80, D.p120, D.cp33].map((d) => d._test.VOICES.length), [24, 28, 28]);
});

test('CP33, P-80, P-120: every setting goes out and comes back, and the page sends no value without a printed start', () => {
  for (const def of [D.cp33, D.p80, D.p120]) for (const o of def.objects) {
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
    for (const p of o.params) for (const v of p.options ? p.options.map(([x]) => x) : [paramRange(p).min, paramRange(p).max]) {
      let d = o.init(); for (const m of p.send(v, {}, d)) d = o.receive(Uint8Array.from(m), d) ?? d; assert.equal(readParam(d, p), v, `${def.name} ${p.key} ${v}`);
    }
    const sim = def.simulate(), all = o.sendAll.build(o.init(), {}); assert.ok(!all.some((m) => m[2] === 0x73), 'no special control from an unchanged page'); for (const m of all) sim.handle(Uint8Array.from(m)); assert.deepEqual(sim.state[o.key], o.init());
  }
});

test('CP33, P-80, P-120: whole dumps are kept and named', () => {
  const panel = bytes('f0 43 00 7c 00 2c 43 4c 20 20 43 4c 50 27 39 38 30 30 01 02 03 f7'), song = bytes('f0 43 73 75 06 05 00 00 00 00 00 00 00 01 05 7b f7');
  assert.deepEqual(D.p80.libraryItems([panel]).map((x) => x.label), ['Panel settings']); assert.ok(!D.p120.recognise(panel)); assert.ok(D.p120.recognise(song) && !D.p80.recognise(song));
  const step = D.cp33.fullDump[0], [ask] = step.bytes({}); assert.equal(hex(ask), 'f0 43 20 7f 05 33 00 00 f7'); const [answer] = D.cp33.simulate().handle(Uint8Array.from(ask)); assert.ok(step.accept(answer) && D.cp33.recognise(Uint8Array.from(answer))); assert.equal(answer.length, 9 + 526 + 3);
  for (const m of [panel, song]) assert.ok(D.p120.isOwn(song) && m);
});

test('P-100: dumps, single settings and the factory start', async () => {
  const def = D.p100, { askFor, dumpOf, readDump, setupInit } = def._test, get = (k, d = setupInit()) => readParam(d, par(def, 'setup', k));
  const ask = askFor('transmit', { deviceId: 2 }); assert.equal(hex(ask), `f0 43 22 7a 53 4b 20 20 32 33 30 36 50 54 ${'00 '.repeat(16)}f7`); assert.equal(ask.length, 31);
  const dump = dumpOf('setup', setupInit(), { deviceId: 0 }); assert.equal(dump.length, 90); assert.deepEqual([dump[4], dump[5]], [0, 82]); assert.equal(dump.slice(6).slice(0, -1).reduce((a, b) => a + b, 0) % 128, 0);
  assert.equal(dumpOf('receive', obj(def, 'receive').init(), {}).length, 162); assert.equal(dumpOf('transmit', obj(def, 'transmit').init(), {}).length, 54);
  assert.deepEqual(readDump(dump).data, setupInit()); dump[40] ^= 1; assert.equal(readDump(dump), null);
  // page 45: Vibes: Stage 2, Tremolo 4; E.Piano 2: Hall 3, Chorus 4; split at C2, transpose 12
  const text = (k) => formatParam(par(def, 'setup', k), get(k)); assert.deepEqual(['Reverb', 'ReverbDepth', 'Modulation', 'ModulationDepth'].map((x) => text(`e5_${x}`)), ['Stage', '2', 'Tremolo', '4']); assert.deepEqual(['Reverb', 'Modulation'].map((x) => text(`e3_${x}`)), ['Hall', 'Chorus']); assert.equal(text('s30'), 'C2'); assert.equal(text('s0'), '+12 semitones');
  assert.deepEqual(sent(def, 'setup', 's3', 2), ['f0 43 10 2a 00 00 00 03 00 02 f7']); assert.deepEqual(sent(def, 'setup', 'e5_Reverb', 1), ['f0 43 10 2a 00 00 00 29 00 13 f7']); assert.deepEqual(sent(def, 'transmit', 't3off', 1), ['f0 43 10 2a 0e 00 00 03 01 03 f7']); assert.deepEqual(sent(def, 'receive', 'r20', 4), ['f0 43 10 2a 0f 00 00 14 00 04 f7']);
  for (const o of def.objects) for (const p of o.params) { const sim = def.simulate(), v = p.options ? p.options.at(-1)[0] : paramRange(p).max, d = o.init(); writeParam(d, p, v); sim.handle(Uint8Array.from(o.sendParam(p, v, d, { deviceId: 0 }))); assert.deepEqual(sim.state[o.key], d, `${o.key} ${p.key}`); }
});
