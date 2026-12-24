// Sample Dump Standard against slow units: EOS (E-mu Emulator IV) answers a header with WAIT, then ACK, and sends the
// first packet of a sample about 3.5 s after its header.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SampleDump } from '../js/core/midi/sds.js';

const SUB = { HEADER: 1, PACKET: 2, REQUEST: 3, WAIT: 0x7c, ACK: 0x7f };
const lsb = (v) => [v & 127, (v >> 7) & 127, (v >> 14) & 127];
const buildHeader = (n, periodNs, length) => [0xf0, 0x7e, 0, 1, n, 0, 16, ...lsb(periodNs), ...lsb(length), ...lsb(0), ...lsb(length - 1), 0x7f, 0xf7];
/** 40 samples of 16 bits, left-justified in three 7-bit bytes, the highest first; the check byte is the XOR of all before it. */
function buildPacket(p, w) {
  const m = [0x7e, 0, 2, p];
  for (let i = 0; i < 40; i++) { const v = ((w[p * 40 + i] ?? 0) + 32768) * 32; m.push((v >> 14) & 127, (v >> 7) & 127, v & 127); }
  return [0xf0, ...m, m.reduce((a, b) => a ^ b, 0) & 127, 0xf7];
}

const wave = Int16Array.from({ length: 100 }, (_, i) => (i - 50) * 300);
/** A transport whose unit answers with answer(message, reply). */
function unit(answer) {
  const on = new Set(), sent = [];
  const reply = (bytes) => { for (const f of [...on]) f(Uint8Array.from(bytes)); };
  return { sent, on: (_e, f) => { on.add(f); return () => on.delete(f); }, send: (m) => { sent.push(m); answer(m, reply); } };
}
const hs = (sub, n = 0) => [0xf0, 0x7e, 0, sub, n, 0xf7];

test('receive waits for a first packet that comes 3.6 s after the header', async () => {
  let k = 0;
  const t = unit((m, reply) => {
    if (m[3] === SUB.REQUEST) setTimeout(() => reply(buildHeader(1, 22676, wave.length)), 5);
    if (m[3] === SUB.ACK && k * 40 < wave.length) { const p = k++; setTimeout(() => reply(buildPacket(p, wave)), p ? 5 : 3600); }
  });
  const r = await new SampleDump(t, 0).receive(1);
  assert.deepEqual([...r.samples], [...wave]);
  assert.equal(r.missing, 0);
});

test('send: after WAIT the first packet goes only when ACK has come', async () => {
  let acked = false, early = 0;
  const got = [];
  const t = unit((m, reply) => {
    if (m[3] === SUB.HEADER) { setTimeout(() => reply(hs(SUB.WAIT)), 5); setTimeout(() => { acked = true; reply(hs(SUB.ACK)); }, 200); }
    if (m[3] === SUB.PACKET) { if (!acked) early++; got.push(m[4]); setTimeout(() => reply(hs(SUB.ACK, m[4])), 5); }
  });
  await new SampleDump(t, 0).send(wave, { number: 1, sampleRate: 44100 });
  assert.equal(early, 0);
  assert.deepEqual(got, [0, 1, 2]);
});
