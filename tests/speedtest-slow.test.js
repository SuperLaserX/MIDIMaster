// Measure speed on a device like the EX5 (the user, 2026-12-02: "measure speed doesn't work on the EX5 -- it says it
// isn't responding after 4000MS"): it ignores changes to parts its sound does not have (elements 3 and 4 of a
// two-element voice), and after a whole buffer it answers no request for a while. The test keeps to the changes the
// device takes, leaves whole-object sends out of the bursts, waits out the device's own pause, and restores the buffer.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { DeviceClient } from '../js/core/midi/device-client.js';
import { Emitter } from '../js/core/emitter.js';
import { measureSpeed } from '../js/devices/generic/speedtest.js';

const SIZE = 40;
const BUSY_MS = 500;

function fakeUnit() {
  const tr = Object.assign(new Emitter(), { data: Uint8Array.from({ length: SIZE }, (_, i) => i), busyUntil: 0 });
  tr.send = (bytes, at) => {
    const go = () => {
      const b = Array.from(bytes);
      if (b[0] !== 0xf0 || b[1] !== 0x7d) return;
      if (b[2] === 1) { // request: answered unless busy
        if (performance.now() < tr.busyUntil) return;
        setTimeout(() => tr.emit('sysex', Uint8Array.from([0xf0, 0x7d, 2, ...tr.data, 0xf7])), 5);
      } else if (b[2] === 3) { if (b[3] < 8) tr.data[b[3]] = b[4]; } // a change: bytes 8 on are ignored
      else if (b[2] === 4) { tr.data = Uint8Array.from(b.slice(3, 3 + SIZE)); tr.busyUntil = performance.now() + BUSY_MS; }
    };
    const wait = at === undefined ? 0 : at - performance.now();
    if (wait > 1) setTimeout(go, wait); else go();
  };
  return tr;
}

test('speed test on a slow unit: only the changes it takes, its pause after a whole buffer, restored', async () => {
  const transport = fakeUnit();
  const before = Uint8Array.from(transport.data);
  const client = new DeviceClient(transport, { minGap: 0, timeout: 600 });
  const isBulk = (m) => m[0] === 0xf0 && m[2] === 4;
  client.gapAfterFn = (m) => (isBulk(m) ? BUSY_MS : 0);
  const obj = {
    key: 'voice', label: 'Voice', size: SIZE, init: () => new Uint8Array(SIZE),
    request: () => [0xf0, 0x7d, 1, 0xf7],
    match: (raw) => raw[2] === 2,
    decode: (raw) => Uint8Array.from(raw.slice(3, 3 + SIZE)),
    sendParam: (p, v, d) => (p.whole ? [0xf0, 0x7d, 4, ...d, 0xf7] : [0xf0, 0x7d, 3, p.offset, v, 0xf7]),
    sendAll: { build: (d) => [0xf0, 0x7d, 4, ...d, 0xf7] },
    params: [
      ...Array.from({ length: 16 }, (_, i) => ({ key: `p${i}`, label: `P${i}`, offset: i, min: 0, max: 100 })),
      { key: 'sw', label: 'Element switch', offset: 20, min: 0, max: 1, whole: true }, // sent as the whole buffer
    ],
  };
  const g = { def: { objects: [obj] }, entry: { model: 'Slow' }, ctx: {}, client, transport, connected: true, setObjectData() {} };
  const r = await measureSpeed(g);
  assert.equal(r.params, 8, 'the 8 changes it ignores are not timed');
  assert.equal(r.sendGap, 0, 'the 8 it takes arrive back to back');
  assert.equal(r.restored, true);
  assert.deepEqual(r.diff, []);
  assert.deepEqual(Array.from(transport.data), Array.from(before), 'the buffer as it was');
});
