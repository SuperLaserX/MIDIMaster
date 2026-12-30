// Kawai XS-1 (docs/devices/kawai-spectra.md): what its manual has apart from the KC10, printed pages 50-60.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/kawai-xs1.js';
import kc10 from '../js/devices/defs/kawai-spectra.js';
import { WAVES, PRESETS } from '../js/devices/defs/kawai-spectra-data.js';

const K = def._test.K, obj = (d, k) => d.objects.find((o) => o.key === k), par = (o, k) => obj(def, o).params.find((p) => p.key === k);

test('waves, presets and settings of its own', () => {
  assert.equal(new Set(K.WAVES).size, 128); assert.equal(K.PRESETS.length, 64);
  for (const [n, t] of Object.entries({ 18: 'BASS E & PRG', 40: 'VIBRAPHONE', 67: 'DC BASS FRETLESS & ORGAN', 72: 'DC GUITAR E & GUITAR DIST', 84: 'DC ORGAN BIG PIPE', 107: 'DC SAX 2', 128: '10 SPLIT REV DRUM' })) assert.equal(K.WAVES[n - 1], t);
  for (const [t, name] of [['111', 'PIANO 1'], ['128', 'CHURCH ORGAN'], ['148', 'BELLS'], ['151', 'SYN BASS'], ['165', 'OCT STRINGS'], ['188', '11 CC']]) assert.equal(K.PRESETS[Array.from({ length: 64 }, (_, i) => K.singleText(i)).indexOf(t)], name);
  assert.equal(par('single', 'chorus'), undefined); assert.deepEqual(par('multi', 's1.play').options, [[0, 'Off'], [1, 'On']]);
  // the KC10 keeps its own
  const k = kc10._test.K; assert.equal(k.WAVES, WAVES); assert.equal(k.partName(0), PRESETS[0]); assert.equal(obj(kc10, 'multi').params.find((p) => p.key === 's1.play').options.length, 4);
  assert.doesNotMatch(JSON.stringify(def, (_k, v) => (typeof v === 'function' ? undefined : v)), /KC10/);
});

test('demo unit: read, store, Head Library', async () => {
  const sim = def.simulate(), sent = [], api = { ctx: {}, g: { demo: true }, send: (l) => { for (const m of Array.isArray(l[0]) ? l : [l]) { sent.push(m); sim.handle(m); } }, request: async (ask, ok, take) => { for (const m of sim.handle(ask)) if (ok(m)) return take(m); throw new Error('no answer'); } };
  const s = obj(def, 'single'), m = obj(def, 'multi'), d = s.init(); d[1] = 39;
  const [dump] = s.slots.store(0, 31, {}, d); assert.equal(dump.length, 9 + 25); assert.deepEqual(Array.from(dump.slice(0, 8)), [0xf0, 0x40, 0, 0x20, 0, 5, 0, 95]);
  assert.equal(await def.beforeWrite(api, [dump]), true, 'one form only: nothing to ask first');
  api.send(s.slots.store(0, 31, {}, d)); assert.equal((await s.slots.fetch(api, 0, 31))[1], 39); assert.equal(s.name(d), 'VIBRAPHONE');
  assert.deepEqual([...s.fromCommon(s.toCommon(d)).data], [...d]);
  const e = m.init(); assert.equal(e[0], 1); e[1] = 14; assert.equal(m.name(e), 'Bee 52');
  // a multi of the KC10 comes over by the names of its singles
  const other = obj(kc10, 'multi'), f = other.init(); f[1] = PRESETS.indexOf('FRETLESS'); const back = m.fromCommon(other.toCommon(f)).data;
  assert.equal(back[0], 1); assert.equal(K.PRESETS[back[1]], 'FRETLESS');
  for (const x of def.fullDump) assert.ok(x.accept(sim.handle(x.bytes({}))[0]), x.label);
});
