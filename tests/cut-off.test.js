// A read that ends because its device was closed ends with no message; an answer that is missing is still told.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { DeviceClient } from '../js/core/midi/device-client.js';
import { readBlock } from '../js/core/midi/roland.js';
import { cutOffQuiet, GenericContext } from '../js/devices/generic/module.js';
import { loadDef } from '../js/devices/registry.js';

const port = () => ({ out: [], input: {}, on() { return () => {}; }, send(b) { this.out.push(b); } });
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const failure = (p) => p.then(() => null, (e) => e);

test('closing the device ends the request that waits, what is queued and what a running read asks next', async () => {
  const t = port(), c = new DeviceClient(t, { timeout: 5000, minGap: 0 });
  const a = failure(c.request([0xf0, 1, 0xf7], { match: () => true })), b = failure(c.request([0xf0, 2, 0xf7], { match: () => true }));
  await wait(20);
  const t0 = performance.now();
  c.dispose();
  const [ea, eb] = await Promise.all([a, b]);
  assert.ok(performance.now() - t0 < 200, 'at once, not after the time limit');
  assert.ok(ea.cancelled && ea.cutOff, 'the one that went out');
  assert.ok(eb.cancelled && !eb.cutOff);
  const later = await failure(c.request([0xf0, 3, 0xf7], { match: () => true }));
  assert.ok(later.cancelled);
  assert.equal(t.out.length, 1, 'nothing more is sent');
});

test('a Roland block read passes the end on; a unit that does not answer is told', async () => {
  const c = new DeviceClient(port(), { timeout: 5000, minGap: 0 });
  const read = failure(readBlock(c, [0x42], 16, [0, 0x49, 0, 0], 8, { timeout: 3000 }));
  await wait(20);
  c.dispose();
  assert.ok((await read).cancelled);
  const quietUnit = await failure(readBlock(new DeviceClient(port(), { minGap: 0 }), [0x42], 16, [0, 0x49, 0, 0], 8, { timeout: 20, retries: 1 }));
  assert.ok(!quietUnit.cancelled);
  assert.match(quietUnit.message, /^No reply/);
});

test('what is told: a missing answer while the device is open, a write that was cut off', () => {
  const none = new Error('The unit did not answer.'), cut = Object.assign(new Error('closed'), { cancelled: true, cutOff: true }), queued = Object.assign(new Error('closed'), { cancelled: true });
  assert.equal(cutOffQuiet(none, 'Read Drum setup', false), false);
  assert.equal(cutOffQuiet(none, 'Read Drum setup', true), true, 'the text of the definition, after the device was closed');
  assert.equal(cutOffQuiet(cut, 'Read Drum setup', true), true);
  assert.equal(cutOffQuiet(cut, 'Store', true), false);
  assert.equal(cutOffQuiet(queued, 'Store', true), true);
  assert.equal(cutOffQuiet(none, 'Store', true), false);
});

// ------------------------------------------------------------------ a device closed while its definition tries something out
/** Opens a definition with its simulator and closes it right after its request number `cut`. log: what happened after the close. */
async function closedAt(id, cut, simulate) {
  const def = await loadDef(id), log = { stored: [], sent: [] };
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; }, settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 3000 } } },
    device: { value: {}, update(v) { log.stored.push(v); Object.assign(this.value, v); } },
    setBusy() {}, error() {}, setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id, model: id }, simulate ? { ...def, simulate } : def);
  g.client.setSettings({ minGap: 0 }); g.renderStatus = () => {};
  const { t } = g.client, send = t.send.bind(t); let n = 0;
  await new Promise((closed) => {
    g.on('destroyed', () => { log.stored.length = 0; t.send = (b) => { log.sent.push(Array.from(b)); }; closed(); });
    // (a moment after the message: the request then waits for its answer)
    t.send = (b, at) => { const r = send(b, at); if (b[0] === 0xf0 && ++n === cut) Promise.resolve().then(() => g.destroy()); return r; };
    g.connect().catch(() => {}).then(() => wait(1000)).then(() => { if (!g.destroyed) g.destroy(); }); // (fewer requests than that)
  });
  await wait(20);
  return log;
}

test('the JD-800 closed while the editor looks for its mode: the editor stays with the copy it had', async () => {
  const { _test: T, default: def } = await import('../js/devices/defs/roland-jd800.js'), target = () => def.objects.find((o) => o.key === 'patch').target.value();
  T.setPatchTarget('single');
  for (let cut = 1; cut <= 5; cut++) {
    const seen = new Set(), look = setInterval(() => seen.add(target()), 1);
    const log = await closedAt('roland-jd800', cut);
    await wait(320); clearInterval(look); // (a second try after the close is refused after 250 ms)
    assert.deepEqual([...seen], ['single'], `closed at request ${cut}`);
    assert.deepEqual(log, { stored: [], sent: [] });
  }
});

test('closed during a probe, nothing is kept of it: no older software, no other mode, no message', async () => {
  for (const id of ['emu-proteus1', 'korg-m1', 'korg-prologue', 'yamaha-mu50', 'waldorf-m', 'kurzweil-pc2', 'roland-u220']) {
    for (const cut of [1, 2, 3]) assert.deepEqual(await closedAt(id, cut), { stored: [], sent: [] }, `${id} closed at request ${cut}`);
  }
});

test('closed while a copy is read before a store: no question whether to store without one', async () => {
  const cutOff = Object.assign(new Error('closed'), { cancelled: true, cutOff: true });
  for (const [id, bytes] of [['korg-electribe2', null], ['korg-phase8', null]]) {
    const def = await loadDef(id), obj = def.objects.find((o) => o.slots?.store), ctx = { deviceId: 0, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
    const msgs = bytes ?? obj.slots.store(0, 0, ctx, obj.init()); let asked = 0;
    const g = { client: { request: () => Promise.reject(cutOff), send: async () => ({}) }, setBusy() {}, ctx, entry: { id }, loadedKeys: new Set(), emit() {} };
    const api = { g, ctx, confirm: async () => { asked++; return true; }, request: () => Promise.reject(cutOff) };
    await assert.rejects(def.beforeWrite(api, msgs.map((m) => Uint8Array.from(m)), {}), (e) => e.cancelled, id);
    assert.equal(asked, 0, id);
  }
});
