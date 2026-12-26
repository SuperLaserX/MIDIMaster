// def.refusal: a unit that says no is named with its own reason, in a dump and in a single read.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { requestAndRecord } from '../js/devices/generic/fulldump.js';

const load = async (id) => (await import(`../js/devices/defs/${id}.js`)).default;
/** An answer of the unit: the start of its own request `label` (or the first), with function fn and data in place of the rest. */
const answer = (def, at, fn, ...data) => {
  const req = Array.from(def.requests[0].bytes({ deviceId: 0, data: {} }));
  const head = Array.isArray(req[0]) || req[0] instanceof Uint8Array ? Array.from(req[0]) : req;
  return Uint8Array.from([...head.slice(0, at), fn, ...data, 0xf7]);
};

// [definition, place of the function byte, [function, data, text], ...]
const UNITS = [
  ['korg-m1', 4, [0x24, [], 'data load error (wrong mode)']],
  ['korg-01w', 4, [0x24, [], 'another mode, or protect'], [0x26, [], 'data format error']],
  ['korg-x5', 4, [0x24, [], 'another mode, or memory protect']],
  ['korg-trinity', 4, [0x24, [2], 'the unit is in another mode'], [0x24, [1], 'no such bank, program or parameter']],
  ['korg-kingkorg', 6, [0x24, [], 'data load error; look at Memory Protect (GLOBAL, page g12)']],
  ['korg-minilogue', 6, [0x24, [], 'it is busy'], [0x26, [], 'data format error']],
  ['korg-prologue', 6, [0x24, [], 'it is busy']],
  ['korg-m50', 6, [0x24, [4], 'the unit is in another mode'], [0x24, [0], null]],
  ['korg-prophecy', 4, [0x24, [], 'data load error']],
  ['korg-radias', 4, [0x24, [], 'data load error; look at Memory Protect (Global, P02)']],
  ['korg-microkorg', 4, [0x24, [], 'data load error'], [0x26, [], 'data format error']],
  ['korg-microkorg-s', 6, [0x24, [], 'data load error']],
  ['korg-microkorg-xl', 4, [0x24, [], 'data load error']],
  ['korg-microkorg-2', 6, [0x24, [], 'data load error']],
  ['korg-ms2000', 4, [0x24, [], 'data load error'], [0x22, [], 'write error']],
  ['korg-microx', 4, [0x24, [], 'data load error']],
  ['korg-triton-rack', 4, [0x24, [2], 'it is in another mode'], [0x22, [0], 'its Memory Protect is on']],
];

for (const [id, at, ...cases] of UNITS) {
  test(`${id}: its refusals, and nothing else, are refusals`, async () => {
    const def = await load(id);
    const ctx = { deviceId: 0, data: {} };
    for (const [fn, data, text] of cases) assert.equal(def.refusal(answer(def, at, fn, ...data), ctx), text);
    assert.equal(def.refusal(answer(def, at, 0x23), ctx), null, 'done is no refusal');
    for (const r of def.requests) {
      let b; try { b = r.bytes(ctx); } catch { continue; }
      for (const m of typeof b[0] === 'number' ? [b] : b) assert.equal(def.refusal(Uint8Array.from(m), ctx), null, r.label);
    }
    // a long message with that function byte is not one, nor is another unit's
    assert.equal(def.refusal(answer(def, at, 0x26, ...new Array(40).fill(0)), ctx), null);
    const other = answer(def, at, 0x24); other[1] = 0x41;
    assert.equal(def.refusal(other, ctx), null);
  });
}

test('Nord Drum 2 and 3P: the answer names the reason; "Stored" is no refusal', async () => {
  for (const id of ['clavia-norddrum2', 'clavia-norddrum3p']) {
    const { D, default: def } = await import(`../js/devices/defs/${id}.js`);
    const says = (code) => def.refusal(Uint8Array.from(D.answer(3, code)), {});
    assert.deepEqual([0, 1, 2, 3, 4, 5].map(says), [null, 'File does not exist', 'Memory is protected', 'Checksum error', 'Write error', 'Read error'], id);
    assert.equal(says(9), 'error 9');
    assert.equal(def.refusal(Uint8Array.from(D.ask(3)), {}), null);
    const broken = Uint8Array.from(D.answer(3, 2)); broken[9] ^= 1;
    assert.equal(def.refusal(broken, {}), null, 'a damaged answer says nothing');
  }
});

test('SP-700: its refusal names what to look at', async () => {
  const def = await load('roland-sp700');
  assert.equal(def.refusal(Uint8Array.of(0xf0, 0x41, 0, 0x34, 0x4e, 0xf7), {}), 'Exclusive RX is Off, or the message was damaged');
  assert.equal(def.refusal(Uint8Array.of(0xf0, 0x41, 0, 0x34, 0x4f, 0xf7), {}), null);
  assert.equal(def.refusal(Uint8Array.from(def.fullDump[0].bytes({ deviceId: 0 })), {}), null);
});

function fakePort() {
  const hear = new Set();
  return { input: {}, sent: [], on(_k, fn) { hear.add(fn); return () => hear.delete(fn); }, send(b) { this.sent.push(b); }, say(...b) { for (const f of [...hear]) f(Uint8Array.from(b)); } };
}

test('a read that the unit refuses says why; without an answer it says No reply', async () => {
  const t = fakePort(), c = new DeviceClient(t, { timeout: 40, minGap: 0 }, { deviceName: 'MS2000' });
  c.refusal = (raw) => (raw[4] === 0x24 ? 'data load error' : null);
  const read = () => c.request(Uint8Array.from([0xf0, 1, 0xf7]), { match: (_m, raw) => raw[4] === 0x40 });
  let p = read(); setTimeout(() => t.say(0xf0, 0x42, 0x30, 0x58, 0x24, 0xf7), 5);
  await assert.rejects(p, (e) => e.message === 'The MS2000 refused the request: data load error.' && e.refused === 'data load error');
  await assert.rejects(read(), /^\w*:? ?No reply from the MS2000/, 'the reason does not stay for the next read');
  p = read(); setTimeout(() => { t.say(0xf0, 0x42, 0x30, 0x58, 0x24, 0xf7); t.say(0xf0, 0x42, 0x30, 0x58, 0x40, 0xf7); }, 5);
  await p; // the reply came after all
  c.dispose();
});

test('a dump step with retry asks again after a refusal; one without ends at once', async () => {
  const busy = [0xf0, 0x42, 0x24, 0xf7], data = [0xf0, 0x42, 0x40, 0xf7];
  const refusal = (raw) => (raw[2] === 0x24 ? 'it is busy' : null);
  const step = { bytes: () => [0xf0, 0x42, 0x10, 0xf7], accept: (raw) => raw[2] === 0x40, expect: 1, timeout: 30 };
  const run = async (s, answers) => {
    const t = fakePort(), t0 = performance.now();
    const client = { send: async (b) => { t.sent.push(b); const a = answers.shift(); if (a) setTimeout(() => t.say(...a), 2); } };
    const got = await requestAndRecord({ transport: t, client, ctx: {}, refusal }, s);
    return { got, asked: t.sent.length, ms: performance.now() - t0 };
  };
  let r = await run({ ...step, retry: 2 }, [busy, data]);
  assert.equal(r.got.length, 1); assert.equal(r.asked, 2);
  r = await run({ ...step, retry: 1 }, [busy, busy]);
  assert.equal(r.got.length, 0); assert.equal(r.got.refused, 'it is busy'); assert.equal(r.asked, 2);
  r = await run({ ...step, timeout: 5000 }, [busy]);
  assert.equal(r.got.refused, 'it is busy'); assert.ok(r.ms < 2000);
});
