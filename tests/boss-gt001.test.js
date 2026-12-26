// Boss GT-001: the checks of the GT-100 family (helpers/gt100-checks.js) and what differs from the GT-100. Against its OS in an emulator: boss-gt001-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { familyChecks, tools } from './helpers/gt100-checks.js';
import def, { P, T as TR, D, _test as T } from '../js/devices/defs/boss-gt001.js';
import gt100, { P as GT100 } from '../js/devices/defs/boss-gt100.js';

familyChecks({ name: 'GT-001', def, P, TR, T, D, users: 200, presets: 200, first: 'U001', last: 'P200', mods: ['Uni-V', 'Tremolo', 'Rotary', 'Flanger', 'Phaser', 'Vibrato', 'Chorus', 'Auto pan'] });
const { show, S, U8 } = tools(def, P);

test('GT-001: no pedals, loops or MIDI sockets of the GT-100; its microphone input; only values it takes', () => {
  for (const k of ['sr_on', 'ctl_function', 'man_bank_up']) assert.ok(!P.byKey.get(k) || P.byKey.get(k).hidden, k);
  assert.deepEqual(P.SYSTEM_PARAMS.filter((p) => /^mic_/.test(p.key)).map((p) => p.label), ['Input', 'Mic level', 'Mic gain', 'Phantom power']); assert.ok(!GT100.SYSTEM_PARAMS.some((p) => /^mic_/.test(p.key)));
  assert.equal(P.byKey.get('sc1_function').label, 'Function'); assert.ok(!P.byKey.get('sc1_function').options.some(([v]) => [2, 20, 34].includes(v))); assert.ok(!P.byKey.get('as1_source').options.some(([v]) => v >= 1 && v <= 4)); assert.equal(show(P.blank(), 'as1_source'), P.byKey.get('as1_source').options[1][1]);
  assert.ok(!S('knob_knob_1').options.some(([v]) => v === 59));
});

test('GT-001 and GT-100: patches go from one to the other byte for byte, messages do not', () => {
  const d = T.demoPatch(2), x = gt100.objects[0].fromCommon(T.patch.toCommon(d)); assert.deepEqual([...x.data], [...GT100.fit(d)]); assert.ok(!gt100.recognise(U8(T.patchMessages(d, {})[0])));
});
