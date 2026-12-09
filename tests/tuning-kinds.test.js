// Micro tunings are one kind for the Head Library (js/devices/patches.js SAME_KIND): the DX7II's micro tuning, the
// TX81Z's octave and full-keyboard tunings and the Prophet-T8's temperament load into each other by their shared form
// (kind 'tuning': each key's pitch in cents).

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { kindsOf, loadMode } from '../js/devices/patches.js';

test('micro tunings are one kind: DX7II, TX81Z (octave, full), Prophet-T8', () => {
  for (const key of ['microtuning', 'microtune-oct', 'microtune-full', 'temperament']) {
    assert.deepEqual(kindsOf({ key }).sort(), ['microtune-full', 'microtune-oct', 'microtuning', 'temperament']);
  }
  assert.ok(!kindsOf({ key: 'microtuning' }).includes('patch'));
});

test('a Prophet-T8 temperament translates into a DX7II micro tuning object', () => {
  const entry = { id: 'yamaha-dx7ii' };
  const obj = { key: 'microtuning', fromCommon: () => ({}) };
  const patch = { kind: 'temperament', device: { id: 'sequential-prophett8' }, native: { bytes: 'AA==' }, common: { kind: 'tuning', cents: [] } };
  assert.equal(loadMode(entry, {}, obj, patch), 'translate');
  assert.equal(loadMode(entry, {}, { key: 'patch', fromCommon: () => ({}) }, patch), null);
});
