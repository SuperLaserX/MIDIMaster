// Editors on hold until the device's own firmware can be used (js/devices/levels.js FIRMWARE_NEEDED): the front page
// and the connect page tag them "Firmware Needed" or "Firmware Encrypted" (the user, 2026-12-01: the microKORG S and
// XL+ have no firmware found, the microKORG 2 firmware is encrypted).

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { FIRMWARE_NEEDED, FULL, MISSING, firmwareHold } from '../js/devices/levels.js';
import { DEVICES } from '../js/devices/registry.js';

test('firmware on hold: each entry is an editor that is not full, with what it lacks in MISSING', () => {
  assert.equal(firmwareHold('korg-microkorg-s')?.tag, 'Firmware Needed');
  assert.equal(firmwareHold('korg-microkorg-xl-plus')?.tag, 'Firmware Needed');
  assert.equal(firmwareHold('korg-microkorg-2')?.tag, 'Firmware Encrypted');
  assert.equal(firmwareHold('korg-microkorg-xl'), null, 'the XL is full');
  for (const id of Object.keys(FIRMWARE_NEEDED)) {
    const { tag, line } = firmwareHold(id);
    const d = DEVICES.find((x) => x.id === id);
    assert.ok(d, `${id}: no such device`);
    assert.ok(d.hasModule || d.hasDef, `${id}: has no editor`);
    assert.ok(!FULL[id], `${id}: is full, so it needs no firmware tag`);
    assert.ok(MISSING[id]?.length, `${id}: MISSING says what it lacks`);
    assert.ok(['Firmware Needed', 'Firmware Encrypted'].includes(tag), `${id}: tag ${tag}`);
    assert.ok(line.length < 130 && /\.$/.test(line), `${id}: one short sentence for the connect page`);
  }
});
