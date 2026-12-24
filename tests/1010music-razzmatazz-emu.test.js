// The Razzmatazz editor against the unit's own OS in the emulator (tools/1010music/check_nanobox.py): every setting at its limits and between,
// every list entry, all drum models, modulations, patterns with notes and automation, the MIDI map, pad names and the settings file go through
// its loader and writer and come back byte for byte; the values' texts are those of its own number control. Needs re/ and python with unicorn.
import test from 'node:test';
import { _test as T, demoPreset, NAME_LONG } from '../js/devices/defs/1010music-razzmatazz.js';
import { check, fill, ready, valuesOf } from './1010music-nano-check.mjs';

const IMAGE = 're/1010music/fw/NANORAZZ1216/NANORAZZ.BIN', { F, P } = T, CELL = ['env1', 'env2', 'lfo1', 'seq', 'velocity', 'aftertouch', 'modwheel'].map((n) => [n]);
function preset(run) {
  let d = fill(F, P, run, { cell: CELL, fx: null });
  // a model's cell follows the Model setting, and what it shares with the parts is one value
  for (let p = 0; p < 8; p++) {
    const m = (run + p) % 8, s = F.slot('model', p); F.raw(d, F.slot('pad', p), 'drummodeltype', m); F.setType(d, s, F.M.slots.find((x) => x.key === 'model').types[m]);
    for (const [name] of F.M.cells[F.typeOf(d, s)]) { const l = valuesOf(P, F.typeOf(d, s), name); F.put(d, s, name, l[(run + p) % l.length]); }
    P.destsFor(d, s).slice(0, 3).forEach((dest, i) => F.writeMod(d, s, i, { src: CELL[(run + i) % 7][0], dest, slot: i % 3, amount: 100 * i - run }));
    F.setSynthName(d, p, `P${p}`.padEnd(run % 2 ? NAME_LONG : 8, 'xyz & <"').slice(0, run % 2 ? NAME_LONG : 8));
  }
  F.settle(d);
  for (let q = 0; q < 16; q++) {
    for (const n of F.seqIndex.keys()) { const l = valuesOf(P, 'noteseq', n); F.putSeq(d, q, n, l[(run + q) % l.length]); }
    for (let i = 0; i < 64; i++) if ((i + q + run) % 3 === 0) F.setBar(d, q, i, [-1000, 1000, 0, 77][(i + run) % 4]);
    const many = run === 0 && q === 0 ? 440 : 24; d = F.withEvents(d, q, Array.from({ length: many }, (_, i) => ({ at: (i * 5 + run) % 64, pad: i % 8, note: i % 9 ? 0 : i % 128, len: 1 + (i % 64), vel: 1 + (i * 11) % 127 })).sort((a, b) => a.at - b.at));
  }
  const names = F.slots.filter((s) => !s.shared).flatMap((s) => F.M.cells[F.typeOf(d, s)].map(([n]) => [s, n]));
  for (let i = 0; i < 128; i++) { const [s, name] = names[(run * 128 + i) % names.length]; F.writeMap(d, i, { msg: i % 3 ? 'cc' : 'note', chan: i % 16, ctrl: i, slot: s.i, name }); }
  return d;
}
test('Razzmatazz editor: files and texts as the unit\'s own OS', { skip: !ready(IMAGE) }, () => {
  const presets = [...Array.from({ length: 16 }, (_, r) => preset(r)), F.newPreset(), demoPreset()];
  check({ F, P, unit: 'razzmatazz', image: IMAGE, presets, work: 're/1010music/w/emu-razzmatazz' });
});
