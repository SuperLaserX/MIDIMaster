// The K2000's MIDI speed on its Connect page (the user, 2026-12-07: "There's no MIDI timing option in the connect
// page"): its own gap and reply timeout, kept with the K2000 (not the global MIDI timing), at least 120 ms by default.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { Emitter } from '../js/core/emitter.js';
import { installFakeDom } from './helpers/fakedom.js';
import { K2_MIN_GAP } from '../js/devices/kurzweil-k2000/client.js';

let restore;
before(() => { restore = installFakeDom(); });
after(() => restore());

function fakeHost() {
  const settings = Object.assign(new Emitter(), { value: { midi: { sysexGap: 20, replyTimeout: 2500, bytesPerSecond: 2900, defaultOutput: '' } }, updates: [], update(v) { this.updates.push(v); } });
  const transport = Object.assign(new Emitter(), { input: null, output: null, connected: false, send() {} });
  return {
    demo: false, transport, settings,
    device: { value: {}, update(v) { Object.assign(this.value, v); } },
    setBusy() {}, setChannel() {}, setStatus() {}, setOnline() {}, error: (e) => { throw e; }, nav() {},
    shell: Object.assign(new Emitter(), { real: { access: null }, settings, device: null }),
    useTransport(t) { this.transport = t; },
  };
}

test('K2000 MIDI speed: its own gap and timeout, kept with the device; the defaults at least 120 ms', async () => {
  const mod = (await import('../js/devices/kurzweil-k2000/module.js')).default;
  const host = fakeHost();
  const inst = await mod.create(host);
  const k2 = inst.context;
  assert.equal(k2.client.s.minGap, K2_MIN_GAP, 'the global 20 ms is raised to the K2000 minimum');
  assert.equal(k2.client.s.timeout, 2500);
  k2.saveSettings({ minGap: 200, timeout: 4000 });
  assert.deepEqual(host.device.value.timing, { gap: 200, timeout: 4000 });
  assert.equal(k2.client.s.minGap, 200);
  assert.equal(k2.client.s.timeout, 4000);
  assert.deepEqual(host.settings.updates, [], 'the global MIDI timing is left alone');
  k2.saveSettings({ minGap: 60 });
  assert.equal(k2.client.s.minGap, 60, 'below the minimum when the user sets it (the page warns)');
  k2.saveSettings({ minGap: null, timeout: null });
  assert.equal(host.device.value.timing, null, 'Use the defaults');
  assert.equal(k2.client.s.minGap, K2_MIN_GAP);
  inst.destroy();
});
