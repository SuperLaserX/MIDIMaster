// Red Sound Darkstar and Darkstar XP2: the MIDI chart of the manual, "?", the joystick, the translator.
import test from 'node:test';
import assert from 'node:assert/strict';
import one from '../js/devices/defs/red-sound-darkstar.js';
import two from '../js/devices/defs/red-sound-darkstar-xp2.js';
import { ROWS } from '../js/devices/defs/red-sound-darkstar-common.js';
import { readParam } from '../js/core/model/memmap.js';
import { checkPage, checkDemo, ccs, param } from './helpers/cc-unknown.js';

test('every controller of the chart, once', () => assert.deepEqual(ccs(ROWS), [1, 7, 10, 29, 30, 31, 35, 36, 37, 38, 39, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79]));
test('"?", both directions, exact translation, generator', () => { for (const def of [one, two]) { checkPage(def.objects[0]); checkDemo(def); } });
test('translator: saw to square, balance, signed depths', () => {
  const [o] = one.objects, s = { model: 1, kind: 'patch', osc: [{ on: true, wave: 'saw', level: 1 }, { on: true, wave: 'square', level: 0.5 }], filter: { cutoff: 0.6, slope: 24, envDepth: -0.5 }, amp: { level: 0.8, env: { attack: 0.2, decay: 0.3, sustain: 0.4, release: 0.5 } } };
  const { data, report } = o.fromCommon(s, o.init()), v = (k) => readParam(data, param(o, k)), b = o.toCommon(data);
  assert.deepEqual([v('o1.wave'), v('o2.wave'), v('mix.osc'), v('f.env')], [0, 127, 33, 33]); assert.deepEqual([b.osc[0].wave, b.osc[1].wave], ['saw', 'square']); assert.ok(Math.abs(b.filter.envDepth + 0.5) < 0.01); assert.ok(report.approximated.some((x) => /12 dB/.test(x)));
  assert.equal(v('e1.a'), Math.round(0.2 * 127), 'envelope 1 is the volume');
});
