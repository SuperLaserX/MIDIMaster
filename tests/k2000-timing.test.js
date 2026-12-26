// The K2000's MIDI speed on its Connect page (the user, 2026-12-07: "There's no MIDI timing option in the connect
// page"): its own gap and reply timeout, kept with the K2000 (not the global MIDI timing), at least 120 ms by default.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { Emitter } from '../js/core/emitter.js';
import { installFakeDom, change } from './helpers/fakedom.js';
import { K2_MIN_GAP } from '../js/devices/defs/kurzweil-k2000-client.js';
import def from '../js/devices/defs/kurzweil-k2000.js';
import { createGenericModule } from '../js/devices/generic/module.js';
import { getDevice } from '../js/devices/registry.js';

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
  const host = fakeHost();
  const inst = await createGenericModule(getDevice('kurzweil-k2000'), def).create(host);
  const k2 = inst.context, root = document.createElement('div');
  inst.render('intro', root);
  const box = (label) => root.findAll((e) => e.tagName === 'LABEL' && e.textContent.startsWith(label))[0].findAll((e) => e.tagName === 'INPUT')[0];
  const button = (label) => root.findAll((e) => e.tagName === 'BUTTON' && e.textContent === label)[0];
  assert.equal(k2.client.s.minGap, K2_MIN_GAP, 'the global 20 ms is raised to the K2000 minimum');
  assert.equal(k2.client.s.timeout, 2500);
  assert.equal(button('Measure speed'), undefined, 'no speed test: the unit can stall');
  change(box('Gap between'), '200'); change(box('Reply timeout'), '4000');
  assert.deepEqual(host.device.value.timing, { gap: 200, timeout: 4000 });
  assert.equal(k2.client.s.minGap, 200);
  assert.equal(k2.client.s.timeout, 4000);
  assert.deepEqual(host.settings.updates, [], 'the global MIDI timing is left alone');
  assert.ok(!root.textContent.includes('can stall'));
  change(box('Gap between'), '60');
  assert.equal(k2.client.s.minGap, 60, 'below the minimum when the user sets it (the page warns)');
  assert.ok(root.textContent.includes('can stall'));
  button('Use the defaults').click();
  assert.equal(host.device.value.timing, null, 'Use the defaults');
  assert.equal(k2.client.s.minGap, K2_MIN_GAP);
  inst.destroy();
});
