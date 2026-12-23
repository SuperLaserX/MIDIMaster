// Yamaha MU100R: the editor (js/devices/defs/yamaha-mu100.js) against its simulator, which is held to the unit's own operating
// system in tests/yamaha-mu100-emu*.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test } from '../js/devices/defs/yamaha-mu100.js';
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

test('the setting Map picks the voices of bank 0 and the first kit', () => {
  const d = X.partsInit(), voice = X.PARAMS.parts.find((x) => x.part === 0 && x.label === 'Voice'), at = X.PARAMS.system.find((p) => p.label === 'Map').offset;
  const names = (map, lsb) => { const ctx = K.ctxOf(X.MODE.XG); ctx.data.system[at] = map; d[2] = lsb; return K.shown(voice, d, ctx).options[0][1]; };
  assert.deepEqual([names(1, 0), names(0, 0), names(0, 126), names(1, 127)], ['001 GrandP #', '001 GrandPno', '001 GrandP #', '001 GrandPno']);
  const ctx = K.ctxOf(X.MODE.XG); ctx.data.system[at] = 0;
  assert.equal(X.kitOf([127, 0], ctx).name, 'StandKit');
  assert.equal(X.kitOf([127, 1], ctx), null);
});

test('never sent: All Parameter Reset and the test program', () => {
  assert.match(def.neverSend([0xf0, 0x43, 0x10, 0x4c, 0, 0, 0x7f, 0, 0xf7]), /internal performances/);
  assert.match(def.neverSend([0xf0, 0x43, 0x10, 0x18, 0x5a, 0, 0xf7]), /test program/);
  assert.equal(def.neverSend(X.XG_ON({})), null);
});
