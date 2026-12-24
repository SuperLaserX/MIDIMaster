// The MIDI queue keeps only the latest value of a control turned fast (the user, 2026-12-02: "I turn a knob, and it
// spams hundreds of entries in the queue, and they're slowly updating values I don't want"). A change sent as one
// message replaced its older queued one before; a change sent as several (an EX5 16-bit effect parameter: two
// parameter changes) did not, and every step went out.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { DeviceClient } from '../js/core/midi/device-client.js';
import { sendOut } from '../js/devices/generic/objects.js';
import { Emitter } from '../js/core/emitter.js';
import { writeParam, readParam } from '../js/core/model/memmap.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function turn(key, steps = 120) {
  const def = (await import('../js/devices/defs/yamaha-ex5.js')).default;
  const transport = Object.assign(new Emitter(), { sent: [], send(b) { this.sent.push(Array.from(b)); } });
  const client = new DeviceClient(transport, { minGap: 40 });
  client.gapAfterFn = (bytes) => def.gapAfter(bytes, {});
  const g = { client, error: (e) => { throw e; }, link: null };
  const obj = def.objects.find((o) => o.key === 'voice');
  const p = obj.params.find((x) => x.key === key);
  const d = obj.init();
  let most = 0;
  let last = null;
  for (let i = 0; i < steps; i++) {
    writeParam(d, p, i % 100);
    last = obj.sendParam(p, readParam(d, p), d, {});
    sendOut(g, last, `voice:${p.sendKey || p.key}`);
    most = Math.max(most, client.queue.length);
    await sleep(4);
  }
  await client.drain();
  const lastMsgs = (Array.isArray(last[0]) || last[0] instanceof Uint8Array ? last : [last]).map((m) => Array.from(m));
  return { sent: transport.sent, most, lastMsgs };
}

test('MIDI queue: a knob turned fast sends its latest value, also when one change is two messages', async () => {
  const two = await turn('revP13'); // a 16-bit reverb parameter: two parameter changes per value
  assert.equal(two.lastMsgs.length, 2);
  assert.ok(two.most <= 2, `the queue held ${two.most} messages (one change at most)`);
  assert.ok(two.sent.length < 120, `${two.sent.length} messages for 120 steps (every step would be 240)`);
  assert.deepEqual(two.sent.slice(-2), two.lastMsgs, 'the last value goes out last, its two messages in order');
  const one = await turn('vc1Depth');
  assert.ok(one.most <= 1);
  assert.deepEqual(one.sent.at(-1), one.lastMsgs[0]);
});

test('MIDI queue: a newer group removes only its own older messages; other queued messages stay', async () => {
  const transport = Object.assign(new Emitter(), { sent: [], send(b) { this.sent.push(Array.from(b)); } });
  const client = new DeviceClient(transport, { minGap: 30 });
  const sx = (n) => Uint8Array.of(0xf0, 0x43, 0x10, n, 0xf7);
  client.send(sx(1)); // goes out at once
  client.send(sx(2), { group: 'a', first: true });
  client.send(sx(3), { group: 'a' });
  client.send(sx(9)); // another message waiting
  client.send(sx(4), { group: 'a', first: true });
  client.send(sx(5), { group: 'a' });
  await client.drain();
  assert.deepEqual(transport.sent.map((m) => m[3]), [1, 9, 4, 5]);
});

test('sendOut: several controllers keep the unit\'s pause (def.gapAfter); without one they go at once', async () => {
  const make = (pause) => {
    const transport = Object.assign(new Emitter(), { at: [], send(b, when) { this.at.push([Array.from(b), when ?? performance.now()]); } });
    const client = new DeviceClient(transport, { minGap: 0 });
    if (pause) { client.ownPause = pause; client.gapAfterFn = pause; }
    return { transport, client, g: { client, error: (e) => { throw e; }, link: null } };
  };
  const list = Array.from({ length: 8 }, (_, i) => [0xb0, 20 + i, i]);
  const slow = make((b) => ((b[0] & 0xf0) === 0xb0 ? 15 : 0));
  sendOut(slow.g, list);
  await slow.client.drain();
  assert.deepEqual(slow.transport.at.map(([b]) => b), list, 'all of them, in order');
  for (let i = 1; i < list.length; i++) assert.ok(slow.transport.at[i][1] - slow.transport.at[i - 1][1] >= 14, `pause before message ${i}`);
  for (const pause of [null, () => 0, () => { throw new Error('bad'); }]) {
    const fast = make(pause);
    sendOut(fast.g, list);
    assert.equal(fast.transport.at.length, list.length, 'sent at once, not queued');
  }
});
