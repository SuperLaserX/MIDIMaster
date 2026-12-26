// The volca sample editor against the unit's own program (1.42) in an emulator: tools/korg/volca/machine.py.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { ignoresOthers } from './helpers/korg-wrong-header.js';
import def, { _test as T } from '../js/devices/defs/korg-volca-sample.js';
import * as S from '../js/devices/defs/korg-volca-sample-data.js';
import { packSamples } from '../js/devices/defs/korg-volca-sample-sound.js';
import { writeParam } from '../js/core/model/memmap.js';
import { volcaUnit, haveVolca, differs, dice, hex, unhex } from './helpers/korg-volca-unit.js';

const skip = haveVolca('sample') ? false : 'no image of the volca sample here', unit = skip ? null : volcaUnit('sample'); after(() => unit?.end());
const same = (a, b, what) => assert.equal(differs(a, b), '', what), { patternObject: pattern } = T;
/** The parts as they sound, as the live controls of the editor. */
const live = (d) => Uint8Array.from(S.upTo(10).flatMap((n) => [...S.upTo(11).map((k) => d[n * 0x8c + 4 + 12 * k] & 127), d[n * 0x8c + 0x84]])), high = (d) => S.upTo(110).every((i) => d[Math.floor(i / 11) * 0x8c + 4 + 12 * (i % 11)] & 128);

test('patterns arrive byte for byte, and the parts take their values', { skip }, async () => {
  for (const seed of [1, 2, 3, 4]) {
    const r = dice(seed), d = S.initPattern(); for (const p of pattern.params) { const lo = p.options ? 0 : p.min ?? 0, hi = p.options ? p.options.length - 1 : p.max; writeParam(d, p, lo + r(hi - lo + 1)); }
    const { said } = await unit.send(pattern.sendAll.build(d)), [p, q] = await unit.get('pattern', 'parts'); assert.equal(said, 'f0423000012d23f7'); same(d, p, 'the pattern'); same(S.partsOf(d), live(q), 'the parts');
    for (const n of S.upTo(10)) assert.equal(q[n * 0x8c + 4 + 24], d[S.at(n, S.O.knobs + 2)], 'speed with its scale');
  }
});
test('every control change of every part', { skip }, async () => {
  await unit.send(pattern.sendAll.build(S.initPattern())); const mine = S.initParts(); let n = 0;
  for (const o of S.upTo(120)) for (const v of [0, 1, 63, 64, 126, 127]) { const m = S.msg.knob(o, v); await unit.send([m]); assert.ok(S.takeCC(mine, m[0] & 15, m[1], m[2])); n++; const q = await unit.get('parts'); same(mine, live(q), `${m}`); assert.ok(high(q)); }
  assert.equal(n, 720); const before = await unit.get('parts'); const known = new Set(S.upTo(12).map(S.ccOf)); for (let cc = 0; cc < 128; cc++) if (!known.has(cc)) await unit.send([[0xb0, cc, 33]]); await unit.send([[0xba, 7, 3]]); same(before, await unit.get('parts'), 'other controls do nothing');
});
test('its memories cannot be written over MIDI, and what the editor holds back changes nothing', { skip }, async () => {
  const [m] = pattern.sendAll.build(S.initPattern()), before = await unit.get('pattern');
  const { said } = await unit.send([[0xf0, 0x42, 0x30, 0, 1, 0x2d, 0x4c, 3, ...m.slice(7)]]); assert.equal(said, 'f0423000012d23f7'); // "loaded", but nothing in the program goes on to store it
  await unit.send([[0xf0, 0x42, 0x30, 0, 1, 0x2e, 0x40, ...m.slice(7)]]); assert.ok((await unit.get('pattern')).length === before.length);
  assert.equal((await unit.send([[0xf0, 0x7e, 0x7f, 6, 1, 0xf7]])).said, 'f07e000602422d01000001002a00f7');
});
test('packed samples, unpacked by the unit itself', { skip }, async () => {
  const kinds = { sine: (i) => Math.sin(i / 9) * 20000, noise: (_, r) => r(65536) - 32768, quiet: (_, r) => r(40) - 20, square: (i) => (i % 50 < 25 ? -32768 : 32767), hit: (i, r) => (r(65536) - 32768) * Math.exp(-i / 900) }; let n = 0;
  for (const [name, f] of Object.entries(kinds)) for (const bits of [16, 14, 12, 10, 8]) for (const length of [1, 3, 2048, 5000]) {
    const r = dice(3), pcm = Int16Array.from({ length }, (_, i) => f(i, r)), step = 1 << 16 - bits, { pcm: got } = await unit.ask({ unpack: hex(packSamples(pcm, bits)), quality: bits }), b = unhex(got); assert.equal(b.length, 2 * length, name);
    same(pcm.map((x) => Math.min((1 << bits - 1) - 1, Math.round(x / step)) * step), new Int16Array(b.buffer, 0, length), `${name}, ${bits} bits, ${length}`); n++;
  }
  assert.equal(n, 100);
});
test('a sample number is where the unit looks for it', { skip }, async () => {
  const d = S.initPattern(); writeParam(d, pattern.params.find((p) => p.key === 'p4sample'), 57); await unit.send(pattern.sendAll.build(d)); const p = await unit.get('pattern'); assert.equal(p[0x420] | p[0x421] << 8, 57); assert.equal(p[0x320], 3);
});
test('another maker, model or channel in the header is ignored', { skip }, async () => {
  const d = S.initPattern(); for (const p of pattern.params.slice(0, 40)) writeParam(d, p, p.options ? 1 : p.max);
  await ignoresOthers({ write: S.msg.pattern(d), send: async (m) => Buffer.from((await unit.send([m])).said ?? '', 'hex'), memory: () => unit.get('pattern') });
});
