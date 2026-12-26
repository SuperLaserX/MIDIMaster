// One pitch of the common sound model is the same note on every Dave Smith Instruments / Sequential unit: at coarse 0 a
// key plays its own pitch. The value that does it on each unit, with its evidence, is in docs/devices/<unit>.md ("Pitch").
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readParam } from '../js/core/model/memmap.js';

const at = (...keys) => (g) => keys.map(g);
/** [module, the value at which a key plays its own pitch, the setting(s) read] */
const UNITS = [
  ['dsi-mopho', 24, at('osc1Freq', 'osc2Freq')], ['dsi-tetra', 24, at('osc1Freq', 'osc2Freq')], ['dsi-prophet08', 24, at('osc1Freq', 'osc2Freq')],
  ['dsi-evolver', 0, (g) => [1, 2].map((n) => g(`osc${n}Freq`) + g('keyXpose') - 37)], // the frequency and the key transposition add up
  ['dsi-rev2', 24, (g, d) => [d[0], d[1]]], ['dsi-prophet6', 24, (g, d) => [d[0], d[1]]], ['oberheim-ob6', 24, (g, d) => [d[0], d[1]]],
  ['seq-prophet5rev4', 24, (g, d) => [d[0] / 2, d[1] / 2]], ['dsi-pro2', 24], ['dsi-prophet12', 24], ['seq-prophetx', 24], ['dsi-tempest', 36],
  ['seq-pro3', null], ['seq-take5', null], ['dsi-trigon6', null], ['seq-fourm', null],
  ['sequential-prophet-5', 24, (g) => ['freqA', 'freqB'].map((k) => g(k) >> 1)],
  ['sequential-prophet-600', 12, at('freqA', 'freqB')], ['sequential-prophet-600-gligli', 12, (g) => ['freqA', 'freqB'].map((k) => g(k) >> 10)],
  ['sequential-prophet-t8', 0, at('freqA', 'freqB')],
  ['sequential-six-trak', 24, at('p0', 'p0')], ['sequential-max', 24, at('p0', 'p0')], ['sequential-multi-trak', 24, at('p0', 'p0')], // one oscillator
  ['sequential-prophet-vs', 0, at('coarseA', 'coarseB')],
];
const sound = (coarse, keys = ['coarse', 'fine']) => ({ model: 1, kind: 'patch', name: 'Pitch', osc: [0, 1].map(() => ({ wave: 'saw', level: 1, [keys[0]]: coarse, [keys[1]]: 0 })), filter: { type: 'lpf', cutoff: 1, resonance: 0 }, amp: { level: 1 } });
const objs = await Promise.all(UNITS.map(async ([id, zero, read]) => [id, zero, read, (await import(`../js/devices/defs/${id}.js`)).default.objects.find((o) => o.toCommon && o.fromCommon)]));
const pitches = (c) => c.osc.filter((o) => o.wave !== 'noise' && !o.sub).slice(0, 2).map((o) => o.coarse);
/** The same for a unit with one oscillator: its pitch counts for both. */
const both = (c) => { const p = pitches(c); return p.length === 1 ? [p[0], p[0]] : p; };

test('one common pitch is the same note on every DSI / Sequential unit', () => {
  for (const [id, zero, read, obj] of objs) {
    // (the Trigon-6's oscillator 1 has octaves only)
    for (const semis of [0, 7, 12, ...(zero === 0 && id !== 'dsi-evolver' ? [] : [-12])]) {
      const { data } = obj.fromCommon(sound(semis), obj.init());
      assert.deepEqual(both(obj.toCommon(data)), [id === 'dsi-trigon6' && semis === 7 ? 12 : semis, semis], `${id} ${semis}`);
      if (read) assert.deepEqual(read((k) => readParam(data, obj.params.find((p) => p.key === k)), data), [zero + semis, zero + semis], `${id}: the unit's own value for ${semis}`);
    }
  }
});

test('a pitch goes from any of them to any other unchanged', () => {
  for (const [a, , , from] of objs) {
    const { extra, ...c } = from.toCommon(from.fromCommon(sound(12), from.init()).data);
    for (const [b, , , to] of objs) assert.deepEqual(both(to.toCommon(to.fromCommon(c, to.init()).data)).slice(0, c.osc.length), [12, 12].slice(0, c.osc.length), `${a} -> ${b}`);
  }
});

test('records that name the pitch semitone and cents are still read', () => {
  for (const [id, , , obj] of objs.filter(([x]) => !x.startsWith('sequential-') || /trak|max/.test(x))) assert.deepEqual(both(obj.toCommon(obj.fromCommon(sound(12, ['semitone', 'cents']), obj.init()).data)), [12, 12], id);
});

test('Six-Trak, MAX, Multi-Trak: fine is 1/32 half step upwards; far pitches move by octaves', () => {
  for (const [id, , , obj] of objs.filter(([x]) => /trak|max/.test(x))) {
    const P = (k) => obj.params.find((p) => p.key === k), go = (osc) => { const o = obj.fromCommon({ ...sound(0), osc }, obj.init()); return [readParam(o.data, P('p0')), readParam(o.data, P('p1')), o.report]; };
    assert.deepEqual(go([{ wave: 'saw', coarse: 0, fine: 50 }]).slice(0, 2), [24, 16], id);
    assert.deepEqual(go([{ wave: 'saw', coarse: 0, fine: -50 }]).slice(0, 2), [23, 16], id);
    assert.deepEqual(go([{ wave: 'saw' }]).slice(0, 2), [24, 0], id);
    const far = go([{ wave: 'saw', coarse: -36 }, { wave: 'pulse', coarse: 7 }]);
    assert.deepEqual(far.slice(0, 2), [0, 0], id);
    assert.ok(far[2].approximated.some((t) => /octaves/.test(t)) && far[2].dropped.some((t) => /other oscillators/.test(t)), id);
    const { data } = obj.fromCommon(sound(0), obj.init());
    P('p0').set(data, 30); P('p1').set(data, 31);
    assert.deepEqual([obj.toCommon(data).osc[0].coarse, obj.toCommon(data).osc[0].fine], [7, -3], id);
  }
});

test('T8: oscillator B\'s fine is 1/64 half step upwards', () => {
  const [, , , obj] = objs.find(([x]) => x === 'sequential-prophet-t8'), P = (k) => obj.params.find((p) => p.key === k);
  const { data } = obj.fromCommon({ ...sound(0), osc: [{ wave: 'saw', coarse: 12, fine: 0 }, { wave: 'saw', coarse: 12, fine: -25 }] }, obj.init());
  assert.deepEqual(['freqA', 'freqB', 'fineB'].map((k) => P(k).get(data)), [12, 11, 48]);
  P('fineB').set(data, 127);
  const b = obj.toCommon(data).osc[1];
  assert.deepEqual([b.coarse, b.fine], [13, -2]);
  assert.deepEqual(['freqA', 'freqB', 'fineB'].map((k) => P(k).get(obj.init())), [0, 0, 0]);
});

test('Evolver: -36 as the transposition for low oscillators; keys off: the pitch middle C hears', () => {
  const [, , , obj] = objs.find(([x]) => x === 'dsi-evolver'), P = (k) => obj.params.find((p) => p.key === k);
  const { data } = obj.fromCommon(sound(-30), obj.init());
  assert.deepEqual([P('keyXpose').get(data), P('osc1Freq').get(data)], [1, 6]);
  P('keyXpose').set(data, 0); P('osc1Freq').set(data, 48);
  const [o] = obj.toCommon(data).osc;
  assert.deepEqual([o.coarse, o.keyTrack], [-12, 0]);
  assert.deepEqual(pitches(obj.toCommon(obj.init())), [0], 'the Basic Program');
});
