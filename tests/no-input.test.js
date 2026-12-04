// An output port without an input (a Matrix-1000 test report, 2026-12-03: "input": "", every read "No reply ...
// within 4150 ms"): reads are refused at once with the reason, sends still go out, and the device tests are
// skipped with the reason instead of failing.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { DeviceClient, noInputText } from '../js/core/midi/device-client.js';
import { Emitter } from '../js/core/emitter.js';

const outputOnly = () => Object.assign(new Emitter(), { input: null, output: { name: 'MOTU 828 MIDI Out' }, sent: [], send(b) { this.sent.push(Array.from(b)); } });

test('without an input port a read is refused at once, saying why; a send still goes out', async () => {
  const t = outputOnly();
  const client = new DeviceClient(t, { minGap: 0 }, { deviceName: 'Matrix-1000' });
  const t0 = Date.now();
  await assert.rejects(client.request([0xf0, 0x10, 0x06, 0x04, 0x04, 0x00, 0xf7], { match: () => true, timeout: 4000 }), (err) => {
    assert.equal(err.message, noInputText('Matrix-1000'));
    assert.match(err.message, /No MIDI input port is selected/);
    return true;
  });
  assert.ok(Date.now() - t0 < 1000, 'not after the timeout');
  assert.equal(t.sent.length, 0, 'the request is not sent: its reply could not be heard');
  await client.send([0xf0, 0x10, 0x06, 0x0a, 0x00, 0xf7]);
  assert.equal(t.sent.length, 1);
  assert.equal(client.canHear, false);
  t.input = { name: 'MOTU 828 MIDI In' };
  assert.equal(client.canHear, true);
  assert.equal(new DeviceClient(new Emitter()).canHear, true, 'a transport without ports to choose (tests, demos) can hear');
});

test('device tests without an input port: skipped with the reason, nothing fails', async () => {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const { runSelfTests } = await import('../js/devices/generic/selftest.js');
  const def = (await import('../js/devices/defs/oberheim-matrix1000.js')).default;
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 150, replyTimeout: 1500, bytesPerSecond: 2900 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } },
    setBusy() {}, error: (e) => { throw e; }, setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: 'oberheim-matrix1000', title: 'Oberheim Matrix-1000', model: 'Matrix-1000', hasDef: true }, def);
  g.renderStatus = () => {};
  g.loadStandard = async () => {};
  await g.connect();
  g.transport.input = null; // the output only, as in the report
  const r = await runSelfTests(g, { app: { version: 'test' } });
  assert.equal(r.connection.input, '');
  assert.equal(r.totals.fail, 0);
  assert.equal(r.totals.skip, r.totals.tests);
  assert.ok(r.results.every((x) => x.detail === noInputText('Matrix-1000')), r.results.map((x) => x.detail).join(' | '));
});
