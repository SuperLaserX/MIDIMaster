// The curve of an equalizer found by the names of the settings (devices/generic/eqfind.js), and the equalizers of the
// Korg M50 family, whose outer bands stand at fixed frequencies.

import test from 'node:test';
import assert from 'node:assert/strict';
import { findEq } from '../js/devices/generic/eqfind.js';
import { eqBands } from '../js/core/ui/eqgraph.js';
import { formatParam, named, readParam } from '../js/core/model/memmap.js';
import { EQ_INFO } from '../js/devices/defs/korg-m50-pictures.js';

const freq = (label, list = ['100 Hz', '250 Hz', '1.0 kHz', '4.0 kHz', '8.0 kHz']) => ({ key: label, label, options: named(list) });
const gain = (label) => ({ key: label, label, min: 0, max: 30, format: (v) => `${v - 15} dB` });
const q = (label) => ({ key: label, label, options: named(['0.5', '1.0', '2.0', '4.0']) });
const sw = (label) => ({ key: label, label, options: named(['Off', 'On']) });
const find = (group, ps, v = {}) => findEq(group, ps, (k) => v[k] ?? 0);

test('an equalizer is found by its names: shelves, a middle band with its Q, the switch', () => {
  const [s, ...more] = find('EQ', [sw('EQ switch'), gain('Input gain'), freq('Low freq'), gain('Low gain'), freq('Mid freq'), gain('Mid gain'), q('Mid Q'), freq('High freq'), gain('High gain')]);
  assert.equal(more.length, 0);
  assert.deepEqual(s.bands.map((b) => [b.type, b.freq, b.gain, b.q, b.on]), [['lowshelf', 'Low freq', 'Low gain', undefined, 'EQ switch'], ['peak', 'Mid freq', 'Mid gain', 'Mid Q', 'EQ switch'], ['highshelf', 'High freq', 'High gain', undefined, 'EQ switch']]);
});

test('an equalizer for each side has a curve for each side', () => {
  const ps = ['L', 'R'].flatMap((c) => [freq(`Low freq ${c}`), gain(`Low gain ${c}`), freq(`High freq ${c}`), gain(`High gain ${c}`)]);
  assert.deepEqual(find('System EQ', ps).map((s) => s.bands.map((b) => b.gain)), [['Low gain L', 'High gain L'], ['Low gain R', 'High gain R']]);
});

test('no curve where it could say something false', () => {
  const low = [freq('Low freq'), gain('Low gain')], high = [freq('High freq'), gain('High gain')];
  assert.equal(find('EQ', [...low, ...high]).length, 1);
  assert.equal(find('Filter', [...low, ...high]).length, 0, 'not an equalizer');
  assert.equal(find('EQ', [...low, gain('High gain')]).length, 0, 'a gain without its frequency');
  assert.equal(find('EQ', [...low, freq('High cutoff freq'), gain('High gain')]).length, 0, 'a cut, not the frequency of the shelf');
  assert.equal(find('EQ', [...low, freq('High freq', ['1.0 kHz', '4.0 kHz', '8.0 kHz', 'Flat']), gain('High gain')]).length, 0, 'a cut with Flat at its end');
  assert.equal(find('EQ', [...low, freq('High freq', ['1', '2', '3', '4']), gain('High gain')]).length, 0, 'not in Hz');
  assert.equal(find('EQ', [...low, freq('High freq'), { ...gain('High gain'), format: (v) => String(v) }]).length, 0, 'not in dB');
  assert.equal(find('EQ', [...low, ...low.map((p) => ({ ...p, key: `${p.key} b` })), ...high]).length, 0, 'two bands of one name');
  assert.equal(find('EQ', low).length, 0, 'one band');
});

test('M50, M50 Drum Track, Krome: the curve of the three-band equalizer', async () => {
  for (const file of ['korg-m50.js', 'korg-krome.js']) {
    const def = (await import(`../js/devices/defs/${file}`)).default;
    let n = 0;
    for (const o of def.objects.filter((x) => ['program', 'combi', 'song'].includes(x.key))) {
      const d = o.init(), cards = new Map();
      for (const p of o.params) if (EQ_INFO[p.group]) { const k = `${p.section}/${p.group}`; cards.set(k, [...(cards.get(k) ?? []), p]); }
      for (const [k, ps] of cards) {
        const spec = o.groupInfo[ps[0].group].eq(ps); assert.ok(spec, `${file} ${o.key} ${k}`); n++;
        const of = (label) => ps.find((p) => p.label.endsWith(label)), now = (v) => eqBands(spec, (key) => { const p = ps.find((x) => x.key === key), x = v[key] ?? readParam(d, p); return { v: x, text: formatParam(p, x) }; });
        const by = of('Bypass'), mid = of('Mid Frequency');
        assert.ok(by && mid);
        assert.equal(now({ [by.key]: 0 }).length, 3);
        assert.ok(now({ [by.key]: 0 }).every((b) => b.on) && now({ [by.key]: 1 }).every((b) => !b.on), 'Bypass flattens the curve');
        const f = [0, mid.max].map((v) => now({ [mid.key]: v })[1].f);
        assert.ok(f[0] >= 80 && f[0] <= 120 && f[1] >= 9000 && f[1] <= 11000, `${f}`);
      }
    }
    assert.ok(n >= 3, `${file}: ${n}`);
  }
});
