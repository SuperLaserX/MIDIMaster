// Boss GT-1: the checks of the GT-100 family (helpers/gt100-checks.js) and what is its own. Against its OS in an emulator: boss-gt1-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { familyChecks, tools } from './helpers/gt100-checks.js';
import def, { P, T as TR, _test as T } from '../js/devices/defs/boss-gt1.js';
import * as D from '../js/devices/defs/boss-gt1-data.js';

familyChecks({ name: 'GT-1', def, P, TR, T, D, users: 99, presets: 99, first: 'U01', last: 'P99', mods: ['Uni-V', 'Tremolo', 'Rotary', 'Flanger', 'Phaser', 'Vibrato', 'Chorus'] });
const { get, set, show, shown, S, range } = tools(def, P);

test('GT-1: what shows for the types of FX, delay, reverb and pedal FX', () => {
  const d = P.blank(); assert.deepEqual(range(23).map((k) => shown(set(d, 'fx1_type', k), /^fx1_(?!on$|type$)/).length), [5, 6, 6, 8, 9, 5, 5, 4, 3, 3, 6, 5, 5, 2, 6, 6, 6, 4, 6, 3, 5, 6, 6]); assert.equal(shown(set(set(d, 'fx1_type', 22), 'fx1_sub_delay_type', 1), /^fx1_sub/).length, 7);
  assert.deepEqual(range(7).map((k) => shown(set(d, 'dly_type', k), /^(dly|te)_/).length), [6, 7, 6, 6, 6, 8, 8]); assert.deepEqual(range(8).map((k) => shown(set(d, 'rev_type', k), /^(rev|rdl)_/).length), [6, 6, 6, 6, 6, 7, 6, 7]); assert.deepEqual([0, 6].map((k) => shown(set(d, 'pfx_type', k), /^(wah|pb)_/).length), [4, 3]);
  assert.equal(show(set(d, 'fx2_type', 21), 'fx2_type'), 'CHORUS'); assert.equal(show(d, 'ctl_function'), 'PREAMP SOLO');
});

test('GT-1: targets, sources and knobs', () => {
  const d = P.blank(); assert.equal(P.TARGETS.length, 317); assert.deepEqual([0, 1, 123, 212, 308, 316].map((t) => `${P.TARGETS[t].category}: ${P.TARGETS[t].label}`), ['FX1: On', 'FX1: Type', 'OD/DS: On', 'FX2: FEEDBACKER: Depth', 'TUNER: On', 'PATCH LEVEL: -20']);
  assert.deepEqual([get(d, 'as1_source'), get(d, 'as7_source')], [1, 3]); assert.ok(!P.byKey.has('as1_active_from') && P.byKey.has('as8_active_from'), 'only assigns 7 and 8 have an active range'); assert.ok(shown(set(d, 'as1_source', 5), /^as1_internal/).length === 3 && !shown(d, /^as1_wave/).length);
  assert.equal(S('knob_knob_1').options.length, 310); assert.ok(S('knob_knob_1').options.every(([, t]) => !/undefined|^\d[A-Z]/.test(t))); assert.equal(S('knob_knob_2').options[298][1], 'PATCH LEVEL'); assert.equal(S('fav_favorite_1').options.length, 198);
});
