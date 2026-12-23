// Yamaha MU90: the editor (js/devices/defs/yamaha-mu90.js) against its simulator, which is held to the unit's own operating
// system in tests/yamaha-mu90-emu*.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test } from '../js/devices/defs/yamaha-mu90.js';
import { muChecks } from './helpers/yamaha-mu.js';

const K = muChecks({ def, _test }), { X } = _test;

test('every object reads back; every parameter puts its value into the simulator', () => K.simulator());
test('.syx of every object and the presets come back the same', () => K.files());
test('performance: read, edit, name, store, play, in the mode PFM only', () => K.performances());
test('the sound module: chosen from the page, recognised from the parts', () => K.modes());
test('live edits: a voice change is sent whole, then the part is asked for', () => K.liveVoice());
test('the complete dump goes back into the Branch Library entries', () => K.dump());
test('Head Library: the same family keeps every byte', () => K.library());

test('names of the other modes and parts; C/M mirrors a pan', () => {
  const d = X.partsInit(), part = (label, p) => X.PARAMS.parts.find((x) => x.part === p && x.label === label);
  d[128 + 1] = 126;
  d[9 * 128 + 1] = 0;
  const names = (label, p, mode) => K.shown(part(label, p), d, K.ctxOf(mode)).options;
  assert.equal(names('Voice', 1, X.MODE.TG300)[0][1], '001 A-Piano1');
  assert.deepEqual(names('Voice', 9, X.MODE.TG300).find(([v]) => v === 16), [16, '017 PowerKit']);
  assert.equal(part('Channel', 20).options[20][1], 'B05');
  assert.deepEqual(X.sendParam(part('Pan', 1), 20, d, K.ctxOf(X.MODE.CM)), [0xf0, 0x43, 0x10, 0x4c, 8, 1, 14, 108, 0xf7]);
});

test('never sent: All Parameter Reset and the test program', () => {
  assert.match(def.neverSend([0xf0, 0x43, 0x10, 0x4c, 0, 0, 0x7f, 0, 0xf7]), /internal performances/);
  assert.match(def.neverSend([0xf0, 0x43, 0x10, 0x18, 0x5a, 0, 0xf7]), /test program/);
  assert.equal(def.neverSend(X.XG_ON({})), null);
});

test('an insertion delay: the part and the controllers are sent once more, after the type loaded its own', () => {
  const d = X.effectsInit(), at = X.insAt(0);
  d.set([5, 0], at); d.set([12, 71, 34, 42, 18, 90], at + 12);
  const s = def.simulate();
  for (const m of X.objectMessages('effects', d, {})) s.handle(Uint8Array.from(m));
  assert.deepEqual(Array.from(s.handle(Uint8Array.from(X.xgRequest({}, [3, 0, 0])))[0]).slice(21, 27), [12, 71, 34, 42, 18, 90]);
});
