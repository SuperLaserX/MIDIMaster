// Boss KATANA: the checks of the GT-100 family (helpers/gt100-checks.js) and what is its own. Against its OS in an emulator: boss-katana-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { familyChecks, tools } from './helpers/gt100-checks.js';
import { formatParam } from '../js/core/model/memmap.js';
import def, { P, T as TR, usualChain, _test as T } from '../js/devices/defs/boss-katana.js';
import * as D from '../js/devices/defs/boss-katana-data.js';

familyChecks({ name: 'Katana', def, P, TR, T, D, users: 9, presets: 9, first: 'PANEL', last: 'Preset B: CH4', mods: ['Uni-V', 'Tremolo', 'Rotary', 'Flanger', 'Phaser', 'Vibrato', 'Chorus'] });
const { get, set, show, shown, S, U8 } = tools(def, P);
const names = (d) => P.chainShown(d).map((e) => D.CHAIN[e]).join(' > ');

test('KATANA: the order settings write the chain as the amp does; another order stays until then', () => {
  const d = P.blank(); assert.deepEqual(usualChain(d), D.CHAIN_ORDER); assert.equal(names(d), 'PEDAL FX > BOOSTER > MOD > AMP > NS > FOOT VOLUME > EQ > SEND/RETURN > DELAY > FX > REVERB');
  set(d, 'order_amp', 0); assert.equal(names(d), 'PEDAL FX > AMP > NS > FOOT VOLUME > EQ > SEND/RETURN > BOOSTER > MOD > DELAY > FX > REVERB');
  set(d, 'order_amp', 2); set(d, 'order_equalizer', 0); set(d, 'order_send_return', 1); set(d, 'order_pedal_fx', 1); assert.equal(names(d), 'BOOSTER > MOD > DELAY > FX > EQ > AMP > PEDAL FX > NS > FOOT VOLUME > REVERB > SEND/RETURN');
  set(d, 'chain_reverb', 0); assert.match(names(d), /^REVERB/); assert.match(names(P.fit(d)), /^REVERB/); const m = T.patchMessages(d, {}); assert.deepEqual(m.at(-1).slice(8, 12), [0x60, 0, 7, 0x20], 'the chain goes last');
  const sim = def.simulate(); for (const x of m) sim.handle(U8(x)); assert.equal(names(sim.state.live), names(d)); sim.handle(U8(P.byKey.get('order_amp').send(1, {}, set(d, 'order_amp', 1)))); assert.equal(names(sim.state.live), names(d));
});

test('KATANA: only the types that the amp takes; delay, equalizer and pedal FX by their type', () => {
  const o = (k) => P.byKey.get(k).options.map(([, t]) => t), d = P.blank(), n = (k, v, re) => shown(set(P.blank(), k, v), re).length;
  assert.equal(o('mod_type').length, 30); assert.deepEqual(o('mod_type'), o('fx_type')); assert.ok(!o('mod_type').includes('TERA ECHO') && o('fx_type').includes('HEAVY OCTAVE')); assert.deepEqual(o('col_mod_green'), o('mod_type')); assert.equal(o('od_type').length, 23); assert.equal(o('col_booster_red').length, 20);
  d[0xc1] = 33; d[0x2e1] = 4; const f = P.fit(d); assert.deepEqual([show(f, 'mod_type'), show(f, 'dly_type')], ['2X2 CHORUS', 'SINGLE']);
  assert.deepEqual([0, 1, 2, 6, 7, 8, 9, 10].map((v) => n('dly_type', v, /^dly_(?!on$|type$)/)), [5, 6, 5, 5, 5, 5, 7, 11]); assert.deepEqual([0, 1].map((v) => n('eq_type', v, /^eq_(?!on$|type$)/)), [11, 11]); assert.deepEqual([0, 1, 2].map((v) => n('pfx_type', v, /^(wah|pb|w95)_/)), [6, 4, 5]);
  assert.equal(shown(P.blank(), /^pre_a_custom/).length, 0); assert.ok(shown(set(P.blank(), 'pre_a_type', 25), /^pre_a_(custom|speaker)/).length > 10);
});

test('KATANA: a pedal shows the settings of the effects it works on; a new one takes its whole range', () => {
  const d = P.blank(), l = () => shown(d, /^pd1_(?!function$)/); set(d, 'pd1_function', 0); assert.deepEqual(l(), []); set(d, 'pd1_function', 3); assert.deepEqual(l(), ['BOOSTER setting', 'BOOSTER min', 'BOOSTER max']); assert.deepEqual([show(d, 'pd1_booster'), get(d, 'pd1_booster_target_max')], ['DEFAULT', 100]);
  set(d, 'pd1_booster', 1); assert.deepEqual([show(d, 'pd1_booster'), get(d, 'pd1_booster_target_max')], ['Drive', 120]); set(d, 'pd1_booster', 2); assert.equal(show(d, 'pd1_booster_target_min'), '-50');
  set(d, 'pd1_function', 4); assert.ok(l().includes('2X2 CHORUS setting')); set(d, 'pd1_function', 7); set(d, 'pd1_delay', 1); assert.equal(show(d, 'pd1_delay_target_max'), '2000ms'); d[0x9a4] = 127; assert.equal(get(P.fit(d), 'pd1_delay_target_max'), 2000);
});

test('KATANA: channels, MIDI', () => {
  const s = P.initSystem(), v = (k) => { const p = S(k); return formatParam(p, s[p.offset]); }; assert.deepEqual([v('pc_panel'), v('pc_a_ch1'), v('pc_b_ch4'), v('cc_booster_mod_on_off'), v('cc_pedal_1')], ['5', '1', '9', 'CC#16', 'CC#82']); assert.equal(S('map_0'), undefined);
});
