// Drawmer M500: a long dump carries active sensing bytes (FE) between its blocks, the pauses the unit needs. They must
// come through every path a dump takes in MIDIMaster as they are: the send queue, native MIDI, a saved .syx. Web MIDI
// itself accepts them, but Chrome moves them on macOS and Linux (its sources, December 2026), so Store is off there.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import m500, * as S from '../js/devices/defs/drawmer-m500.js';
import * as M from '../js/devices/defs/drawmer-m500-common.js';
import { MidiTransport } from '../js/core/midi/transport.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { decodeMidi, encodeMidi, splitMessages } from '../js/core/midi/native-wire.js';
import { BridgeLink, NativeAccess } from '../js/core/midi/native.js';
import { splitSysex } from '../js/core/midi/describe.js';
import { sysexMessages } from '../js/core/midi/smf.js';
import { importFiles } from '../js/core/mainlib/importers.js';
import { createMidiHub, hostNow } from '../server/midi/hub.mjs';
import { MidiSchedule } from '../server/midi/schedule.mjs';

const bank = new Uint8Array(6400);
for (let i = 0; i < 50; i++) bank.set(M.sealed(S.demoPreset(i)), i * 128);
const DUMP = Uint8Array.from(M.dump(0, M.T.bank, bank));
const same = (got, what) => { assert.equal(got.length, 1, `${what}: one message`); assert.deepEqual(Uint8Array.from(got[0]), DUMP, `${what}: unchanged`); };
const until = async (fn) => { for (let i = 0; i < 2000 && !fn(); i++) await new Promise((r) => setTimeout(r, 5)); };

/** Chrome's check of MIDIOutput.send (blink MessageValidator), for SysEx. */
function webMidiAccepts(b) {
  const reserved = (x) => [0xf4, 0xf5, 0xf9, 0xfd].includes(x);
  if (b[0] !== 0xf0) return false;
  for (let i = 1; i < b.length; i++) {
    if (reserved(b[i])) return false;
    if (b[i] >= 0xf8) continue;
    if (b[i] === 0xf7) return i === b.length - 1;
    if (b[i] & 0x80) return false;
  }
  return false;
}

test('M500 pauses: the editor\'s client and Web MIDI\'s check', async () => {
  assert.equal(DUMP.filter((x) => x === 0xfe).length, 25 * M.PAD);
  assert.equal(webMidiAccepts(DUMP), true);
  assert.equal(webMidiAccepts([0xf0, 0x32, 0x90, 0xf7]), false);
  const out = [];
  const t = new MidiTransport();
  t.output = { name: 'out', send: (d) => { assert.ok(webMidiAccepts(d)); out.push(Uint8Array.from(d)); } };
  const client = new DeviceClient(t, {}, { deviceName: 'M500' });
  await client.send(DUMP);
  same(out, 'client');
  // the other way: whole, and in pieces as some drivers hand it over, one of them starting inside a pause
  const heard = [];
  t.on('sysex', (d) => heard.push(d));
  t._receive(DUMP, 0);
  const cut = DUMP.indexOf(0xfe) + 50;
  t._receive(DUMP.slice(0, cut), 0); t._receive(DUMP.slice(cut), 0);
  assert.equal(heard.length, 2);
  same([heard[0]], 'received'); same([heard[1]], 'received in pieces');
});

test('M500 pauses: native MIDI', async () => {
  same(splitMessages(DUMP), 'split');
  const wire = decodeMidi(encodeMidi('out', 5, DUMP));
  same([wire.data], 'wire');
  // page -> hub -> driver -> queue
  const sent = [];
  const q = new MidiSchedule({ now: () => performance.now(), send: (m) => sent.push(m.data) });
  const d = {
    async list() { return { inputs: [], outputs: ['M500'] }; },
    watch() {}, async open() {}, async close() {}, async probe() {}, clear() {}, stop() {},
    send(key, data) { q.push({ data, at: 0 }); },
  };
  const hub = createMidiHub({ createDriver: async () => d });
  let on = () => {};
  const c = hub.connect((m) => on(m));
  const call = async (fn) => ({ value: await fn() });
  const access = await NativeAccess.open(new BridgeLink({
    status: () => call(() => hub.status()), clock: () => call(() => hostNow()), list: () => call(() => c.list()),
    open: (id) => call(() => c.open(id)), close: (id) => call(() => c.close(id)), rescan: () => call(() => c.rescan()),
    send: (id, data, at) => c.send(id, data, at), onMessage: (fn) => { on = fn; },
  }));
  [...access.outputs.values()][0].send(DUMP);
  await until(() => sent.length);
  same(sent, 'hub');
  access.close?.();
});

test('M500 pauses: a saved .syx', async () => {
  same(splitSysex(DUMP), 'splitSysex');
  same(sysexMessages(DUMP), '.syx reader');
  const two = new Uint8Array(DUMP.length * 2); two.set(DUMP); two.set(DUMP, DUMP.length);
  assert.equal(sysexMessages(two).length, 2);
  // sent back it has its pauses, also when the file came from another program without them
  same(m500.rewriteOnSend(DUMP, { deviceId: 0 }), 'sent again');
  same(m500.rewriteOnSend(Uint8Array.from(M.dump(0, M.T.bank, bank, { pad: 0 })), { deviceId: 0 }), 'sent again, no pauses');
  // the Head Library reads its 50 patches
  const got = await importFiles([{ name: 'm500.syx', blob: new Blob([DUMP]) }]);
  assert.equal(got.patches.filter((x) => x.device.id === 'drawmer-m500').length, 50);
});

test('M500 pauses: no Store where Web MIDI moves them', async () => {
  const mac = { platform: 'MacIntel', userAgent: 'Mozilla/5.0 (Macintosh)' };
  const linux = { platform: 'Linux x86_64', userAgent: 'Mozilla/5.0 (X11; Linux x86_64)' };
  const win = { platform: 'Win32', userAgent: 'Mozilla/5.0 (Windows NT 10.0)' };
  assert.deepEqual([mac, linux, win].map((n) => S.losesPauses(false, n)), [true, true, false]);
  assert.deepEqual([mac, linux, win].map((n) => S.losesPauses(true, n)), [false, false, false]);
  assert.equal(S.losesPauses(undefined, mac), false);
  const was = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { value: mac, configurable: true });
  try {
    let n = 0;
    const g = { transport: { native: false }, client: { send: async () => { n++; }, request: async () => { n++; } } };
    await assert.rejects(S.storePatch({ ctx: { deviceId: 0 }, g }, 1, S.demoPreset(0)), /Nothing was written/);
    assert.equal(n, 0, 'nothing sent');
    const link = m500.link({ native: false });
    assert.ok(!link.can.includes('pauses') && link.can.includes('sysex'));
    assert.match(m500.skipOnSend(DUMP, { link }), /pauses/);
    assert.equal(m500.skipOnSend(Uint8Array.from(M.dump(0, 1, S.demoPreset(0))), { link }), null, 'one patch goes');
    assert.equal(m500.link({ native: true }), null);
    assert.equal(m500.skipOnSend(DUMP, {}), null);
  } finally { if (was) Object.defineProperty(globalThis, 'navigator', was); }
});

test('M500 pauses: the parts a long message is sent in put it together again', async () => {
  const { sysexParts } = await import('../server/midi/parts.mjs');
  const parts = sysexParts(DUMP, 9216);
  assert.ok(parts.length > 1);
  assert.ok(parts.every((p) => p[0] < 0xf8), 'no part starts inside a pause');
  same([Uint8Array.from(parts.flatMap((p) => Array.from(p)))], 'parts');
});
