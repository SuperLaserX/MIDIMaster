// Device self-tests (js/devices/generic/selftest.js): the "Run tests" button of editors not checked on the
// hardware, run against a simulated Virus TI Desktop: reads, names, read-back, and the write test only when
// allowed and confirmed; the report as JSON and text.

import { test } from 'node:test';
import assert from 'node:assert/strict';

async function virusTI() {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const def = (await import('../js/devices/defs/access-virus-ti-desktop.js')).default;
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 150, replyTimeout: 1500, bytesPerSecond: 2900 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } },
    setBusy() {}, error: (e) => { throw e; }, setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: 'access-virus-ti-desktop', title: 'Access Virus TI Desktop', model: 'Virus TI Desktop', sysex: '00 20 33', hasDef: true }, def);
  g.renderStatus = () => {};
  g.loadStandard = async () => {}; // not needed here
  await g.connect();
  return { g, def };
}

test('self-tests: offered only to editors not checked on hardware', async () => {
  const { needsTests } = await import('../js/devices/generic/selftest.js');
  const ti2 = (await import('../js/devices/defs/access-virus-ti2.js')).default;
  assert.equal(needsTests({ id: 'access-virus-ti2' }, ti2), false, 'checked on a TI2 Desktop');
  assert.equal(needsTests({ id: 'access-virus-ti-desktop' }, ti2), true);
  assert.equal(needsTests({ id: 'novation-supernova' }, {}), true, 'validated in an emulator only');
  assert.equal(needsTests({ id: 'alesis-d4' }, null), false, 'no editor');
});

test('self-tests: reads, names and read-back; writes only when allowed and confirmed; the report', async () => {
  const { runSelfTests, reportText, planTests } = await import('../js/devices/generic/selftest.js');
  const { g } = await virusTI();
  const plan = planTests(g);
  assert.ok(plan.some((t) => t.key === 'read:single'));
  assert.ok(plan.some((t) => t.key.startsWith('names:')));
  assert.ok(plan.some((t) => t.key === 'edit:single' && t.writes));
  // without the write tests: nothing written
  const sent = [];
  const off = g.transport.on('traffic', (e) => { if (e.dir === 'out') sent.push(e.data); });
  const r = await runSelfTests(g, { app: { version: 'test' } });
  off();
  assert.equal(r.format, 'midimaster-device-tests');
  assert.equal(r.device.id, 'access-virus-ti-desktop');
  assert.equal(r.app.version, 'test');
  assert.ok(!r.results.some((x) => x.writes), 'no write test without permission');
  const single = r.results.find((x) => x.key === 'read:single');
  assert.equal(single.status, 'pass', single.detail);
  assert.ok(single.bytesIn > 500);
  assert.equal(r.results.find((x) => x.key === 'readback:single').status, 'pass');
  const names = r.results.find((x) => x.key.startsWith('names:'));
  assert.equal(names.status, 'pass', names.detail);
  assert.ok(sent.every((m) => m[0] !== 0xf0 || m[6] >= 0x30 || (m[1] === 0x7e)), 'only requests and the identity request were sent');
  assert.match(reportText(r), /Virus TI Desktop/);
  assert.doesNotThrow(() => JSON.stringify(r));
  // with the write tests: each asked; a "no" skips it, a "yes" runs it and puts the value back
  const asked = [];
  const r2 = await runSelfTests(g, { writes: true, confirm: async (t) => { asked.push(t.key); return t.key === 'edit:single'; } });
  const edit = r2.results.find((x) => x.key === 'edit:single');
  assert.equal(edit.status, 'pass', edit.detail);
  assert.equal(edit.data.restored, true);
  assert.ok(asked.includes('edit:single'));
  assert.ok(r2.results.filter((x) => x.writes && x.key !== 'edit:single').every((x) => x.status === 'skip'));
  // stopping
  const r3 = await runSelfTests(g, { shouldStop: () => true });
  assert.equal(r3.stopped, true);
  assert.equal(r3.results.length, 0);
  g.destroy();
});

test('names are read only where a slot can give one (the Nymphes reported "49 of 49 read", none with a name)', async () => {
  const { canScan } = await import('../js/devices/generic/objects.js');
  const f = async () => new Uint8Array(1);
  assert.equal(canScan({ slots: { fetch: f } }, 0, {}), false);
  assert.equal(canScan({ slots: { fetch: f, name: () => 'x' } }, 0, {}), true);
  assert.equal(canScan({ slots: { fetchName: f } }, 0, {}), true); assert.equal(canScan({ slots: { scanBank: f } }, 0, {}), true);
});
