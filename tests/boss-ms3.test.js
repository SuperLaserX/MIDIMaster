// Boss MS-3: the checks of the GT-100 family (helpers/gt100-checks.js) and what is its own. Against its OS in an emulator: boss-ms3-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { familyChecks, tools } from './helpers/gt100-checks.js';
import def, { P, T as TR, _test as T } from '../js/devices/defs/boss-ms3.js';
import * as D from '../js/devices/defs/boss-ms3-data.js';

familyChecks({ name: 'MS-3', def, P, TR, T, D, users: 200, presets: 0, first: '01-1', last: '50-4', mods: ['Uni-V', 'Tremolo', 'Rotary', 'Flanger', 'Phaser', 'Vibrato', 'Chorus', 'Auto pan'] });
const { get, set, show, shown, S, range } = tools(def, P);

test('MS-3: what shows for the types of the effects, delay and reverb', () => {
  const n = (k, v, re) => shown(set(P.blank(), k, v), re).length, d = P.blank();
  assert.deepEqual(range(31).map((k) => n('fx1_type', k, /^fx1_(?!on$|type$)/)), [5, 6, 7, 7, 7, 6, 6, 8, 8, 11, 11, 4, 7, 7, 3, 3, 3, 3, 8, 8, 6, 6, 5, 4, 4, 3, 4, 4, 4, 2, 6]); assert.deepEqual(range(12).map((k) => n('mod2_type', k, /^mod2_(?!on$|type$)/)), [8, 10, 8, 8, 8, 4, 6, 9, 3, 5, 5, 4]);
  assert.deepEqual(range(11).map((k) => n('dly_type', k, /^(dly|te)_/)), [7, 8, 7, 11, 11, 11, 7, 7, 7, 9, 9]); assert.deepEqual(range(8).map((k) => n('rev_type', k, /^(rev|rdl)_/)), [9, 9, 9, 9, 9, 10, 9, 7]);
  assert.equal(shown(set(set(d, 'fx2_type', 18), 'fx2_pitch_shifter_voice', 2), /^fx2_pitch/).length, 13); assert.equal(show(d, 'mst_key'), 'C (Am)');
});

test('MS-3: the action of a switch keeps its two bytes opposite; both go out together', () => {
  const d = P.blank(), p = P.byKey.get('num1_action'), at = p.offset; assert.equal(show(d, 'num1_function'), 'FX1'); assert.deepEqual([d[at - 1], d[at], show(d, 'num1_action')], [0, 1, 'OFF->ON']);
  set(d, 'num1_action', 0); assert.deepEqual([d[at - 1], d[at]], [1, 0]); assert.deepEqual(p.send(0, {}, d).slice(7, 14), [0x12, 0x60, 0, 7, 0x21, 1, 0]); d[at - 1] = 0; assert.equal(P.fit(d)[at - 1], 1);
});

test('MS-3: targets, MIDI target, sources, messages, bank range', () => {
  const d = P.blank(); assert.equal(P.TARGETS.length, 618); assert.deepEqual([0, 53, 195, 409, 550, 571, 613, 617].map((t) => `${P.TARGETS[t].category}: ${P.TARGETS[t].label}`), ['FX1: On', 'FX1: OD/DS: Solo level', 'FX2: On', 'MOD1: 2X2 CHORUS: Direct level', 'LOOP1: On', 'DELAY: TERA ECHO: Mode', 'OUTPUT: CTL OUT2', 'MIDI MESSAGE: Control change']);
  assert.equal(shown(d, /^as3_midi/).length, 0); assert.deepEqual(shown(set(d, 'as3_target', 617), /^as3_midi/), ['MIDI channel', 'MIDI CC', 'MIDI value min', 'MIDI value max']); assert.ok(!shown(set(d, 'as1_source', 13), /^as1_switch/).length && shown(d, /^as1_wave/).length === 2);
  assert.deepEqual([show(set(d, 'msg1_program_change', 1), 'msg1_program_change'), show(set(d, 'msg1_bank_lsb', 1), 'msg1_bank_lsb'), show(set(d, 'msg1_cc_1_number', 8), 'msg1_cc_1_number')], ['1', '0', '7']); assert.equal(get(d, 'mst_bpm'), 120);
  const s = P.initSystem(); s[S('bank_from').offset + 1] = 30; s[S('bank_to').offset + 1] = 20; const f = P.fitSystem(s); assert.ok(f[S('bank_from').offset + 1] <= f[S('bank_to').offset + 1]); assert.deepEqual([S('bank_from').dynamic(f).max, S('bank_to').dynamic(f).min], [f[S('bank_to').offset + 1], f[S('bank_from').offset + 1]]); assert.equal(S('knob_knob_3').options[4][1], 'PATCH LEVEL');
});
