// The Roland JUNO-G editor with its simulator: tests/helpers/fantom-sim.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import fx, { _test as X } from '../js/devices/defs/roland-fantom-x.js';
import def, { _test as T } from '../js/devices/defs/roland-juno-g.js';
import { fantomSim } from './helpers/fantom-sim.js';

const connected = fantomSim({
  id: 'roland-juno-g', model: 'JUNO-G', def, T,
  names: { patchA2: 'Bright Grand', performance1: 'TrioPly Tmpl' },
  refused: /^Nothing was stored: .*Exclusive Protect.*PC mode/,
});

const [patch, onX] = [def, fx].map((d) => d.objects.find((o) => o.key === 'patch'));
const par = (o, label) => ({ ...o.params.find((p) => p.section === 't0' && p.label.toLowerCase() === label.toLowerCase()), dynamic: undefined, options: undefined });
const wave = (o, d) => ['Wave group type', 'Wave group ID', 'Wave number L (mono)'].map((l) => readParam(d, par(o, l)));

test('a patch goes to the Fantom-X and back block by block, its waves by name; samples stay behind', () => {
  const d = patch.init();
  const n = T.WAVES[0].findIndex((w, i) => X.WAVES[0].indexOf(w) > i); // another number there
  assert.ok(n >= 0);
  for (const p of patch.params) if (/^t\d$/.test(p.section) && p.wave === 'number' && /\bL\b/.test(p.label)) writeParam(d, { ...p, dynamic: undefined, options: undefined }, n + 1);
  writeParam(d, par(patch, 'Cutoff frequency'), 77);
  const there = onX.fromCommon(patch.toCommon(d), onX.init()).data;
  assert.deepEqual(wave(onX, there), [0, 1, X.WAVES[0].indexOf(T.WAVES[0][n]) + 1]);
  assert.equal(readParam(there, par(onX, 'Cutoff frequency')), 77);
  const back = patch.fromCommon(onX.toCommon(there), patch.init());
  assert.deepEqual([...back.data], [...d]);
  assert.deepEqual(back.report.approximated, []);
  for (const type of [2, 3]) { // SAMPLE, MULTISAMPLE
    const s = onX.init();
    writeParam(s, par(onX, 'Wave group type'), type); writeParam(s, par(onX, 'Wave number L (mono)'), 9);
    const got = patch.fromCommon(onX.toCommon(s), patch.init());
    assert.deepEqual(wave(patch, got.data), [0, 1, 0]);
    assert.match(got.report.dropped.join(), /Samples/);
  }
  const own = patch.init(); // the group its manual does not list
  writeParam(own, par(patch, 'Wave group ID'), 2); writeParam(own, par(patch, 'Wave number L (mono)'), 9);
  assert.equal(patch.toCommon(own).osc[0].wave, `rom:${T.WAVES[1][8]}`);
  const far = onX.fromCommon(patch.toCommon(own), onX.init());
  assert.deepEqual(wave(onX, far.data), [0, 1, 0]);
  assert.match(far.report.dropped.join(), /Wave StaMk1pp_xlp \(not in the Fantom-X\)/);
});

test('a performance for the other unit says that its sounds have to be chosen again', () => {
  const [a, b] = [def, fx].map((d) => d.objects.find((o) => o.key === 'performance'));
  assert.match(b.fromCommon(a.toCommon(a.init()), b.init()).report.approximated.join(), /other sounds/);
});

test('names of the preset chords, which no list has, are read by selecting each; the selection and the edits come back', async () => {
  const { g, api } = await connected(connected.quick());
  const chord = def.objects.find((o) => o.key === 'chord'), sys = def.objects.find((o) => o.key === 'system');
  assert.equal(chord.slots.names(1, g.ctx), null);
  assert.ok(chord.slots.scanNote(1) && !chord.slots.scanNote(0));
  const a = api('chord');
  const [was, setup] = [await chord.fetch(a), await sys.fetch(api('system'))];
  was[20] = 1;
  a.send(chord.sendAll.build(was, g.ctx));
  const got = [];
  await chord.slots.scanBank(a, 1, (i, n) => { got[i] = n.trim(); });
  assert.equal(got.length, 64);
  assert.equal(got[63], 'Preset chord 064');
  g.ctx.settings = { ...g.ctx.settings, ...g.host.device.value };
  assert.equal(chord.slots.names(1, g.ctx)[5].trim(), 'Preset chord 006');
  assert.deepEqual([...await chord.fetch(a)], [...was]);
  assert.deepEqual([...await sys.fetch(api('system'))], [...setup]);
  g.destroy();
});
