// The volca modular editor against the unit's own program (1.08) in an emulator: tools/korg/volca/machine.py.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { ignoresOthers } from './helpers/korg-wrong-header.js';
import { _test as T } from '../js/devices/defs/korg-volca-modular.js';
import * as M from '../js/devices/defs/korg-volca-modular-data.js';
import { writeParam } from '../js/core/model/memmap.js';
import { volcaUnit, haveVolca, volcaWav, differs, dice } from './helpers/korg-volca-unit.js';

const skip = haveVolca('modular') ? false : 'no image of the volca modular here', unit = skip ? null : volcaUnit('modular'); after(() => unit?.end());
const same = (a, b, what) => assert.equal(differs(a, b), '', what), { pattern } = T, some = (seed) => { const d = M.initPattern(), r = dice(seed); for (const p of pattern.params) { const lo = p.min ?? 0; writeParam(d, p, p.options ? p.options[r(p.options.length)][0] : lo + r(p.max - lo + 1)); } return d; };

test('the factory patterns, as the unit unpacks them', { skip: volcaWav('modular') ? skip : 'no update here' }, async () => { same(await M.firmware.open(volcaWav('modular')), await unit.get('patterns')); });
test('patterns to play and into all 16 memories, byte for byte', { skip }, async () => {
  const all = M.upTo(16).map((n) => some(n + 1)); for (const n of M.upTo(16)) { const { said } = await unit.send(pattern.slots.store(0, n, {}, all[n])); assert.equal(said, 'f0423000014e23f7'); }
  const got = await unit.get('patterns'); all.forEach((d, n) => same(d, got.subarray(n * M.PATTERN, (n + 1) * M.PATTERN), `pattern ${n + 1}`)); const state = await unit.get('state'); assert.equal(state[0xa4] | state[0xa5] << 8, 0xffff, 'all wait to be written to its flash');
  for (const n of [0, 7]) { await unit.send(pattern.sendAll.build(all[n], {})); same(all[n], await unit.get('pattern'), 'the one being played'); }
  await unit.send(pattern.sendAll.build(all[3], { channel: 1 })); same(all[7], await unit.get('pattern'), 'another channel');
});
test('the knobs: every value, ten bits in the unit', { skip }, async () => {
  const places = new Set(); for (const [i, k] of M.KNOBS.entries()) for (let v = 0; v < 128; v++) { await unit.send([M.msg.knob(i, v)]); const s = await unit.get('knobs'), at = k[4] * 0x24 + 8; places.add(at); assert.equal(s[at] | s[at + 1] << 8, v << 3 | v >> 4, `${k[1]} ${v}`); }
  assert.equal(places.size, 10);
  const before = await unit.get('knobs'), known = new Set(M.KNOBS.map((k) => k[3])); for (let cc = 0; cc < 128; cc++) if (!known.has(cc)) await unit.send([[0xb0, cc, 99]]); await unit.send([[0xb1, 40, 3]]); same(before, await unit.get('knobs'), 'other controls do nothing');
});
test('the note of every key in every scale, key and octave, as the unit works it out', { skip }, async () => {
  let n = 0;
  for (const scale of M.upTo(14)) for (const key of [0, 1, 7, 11]) {
    const d = M.initPattern(); d[M.O.scale] = scale; d[M.O.key] = key; await unit.send(pattern.sendAll.build(d, {}));
    for (const oct of [-2, -1, 0, 1, 2]) for (const k of M.upTo(16)) { const { pitch } = await unit.ask({ key: [oct, k] }); assert.equal(pitch / 256, M.noteOf(d, oct, k), `scale ${scale}, key ${key}, octave ${oct}, ${k}`); n++; }
  }
  assert.equal(n, 14 * 4 * 5 * 16);
});
test('micro tuning: cents on the degrees of its scale', { skip }, async () => {
  const d = M.initPattern(); writeParam(d, pattern.params.find((p) => p.key === 'scale'), 1); writeParam(d, pattern.params.find((p) => p.key === 'tuning'), 1); writeParam(d, pattern.params.find((p) => p.key === 'cent2'), -50); await unit.send(pattern.sendAll.build(d, {}));
  assert.equal((await unit.ask({ key: [0, 5] })).pitch, (64 << 8) - 128); assert.equal((await unit.ask({ key: [0, 4] })).pitch, 62 << 8); writeParam(d, pattern.params.find((p) => p.key === 'tuning'), 255); await unit.send(pattern.sendAll.build(d, {})); assert.equal((await unit.ask({ key: [0, 5] })).pitch, 64 << 8);
});
test('another maker, model or channel in the header is ignored', { skip }, async () => {
  await ignoresOthers({ write: M.msg.pattern(some(77)), send: async (m) => Buffer.from((await unit.send([m])).said ?? '', 'hex'), memory: () => unit.get('pattern') });
});
