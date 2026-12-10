// Sequential Circuits Studio 440: the editor's Sample Dump messages and flows as the 440's OS (2.30) takes and sends
// them (js/devices/defs/seq-studio440-sds.js), the definition's Branch Library and Head Library hooks, the pad keys,
// the Samples and Pads pages; the OS itself in an emulator when its image is in re/ (tools/sequential/check_s440.mjs,
// the quick plan). docs/devices/seq-studio440.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { installFakeDom, settle } from './helpers/fakedom.js';
import def, * as M from '../js/devices/defs/seq-studio440.js';
import * as S from '../js/devices/defs/seq-studio440-sds.js';
import { getDevice } from '../js/devices/registry.js';

const ROM = 're/sequential/studio440/work/s440_v230.bin';

/** The editor's io over the demo simulator (which answers as the OS does). */
function simIo(sim) {
  const inbox = [];
  return {
    inbox,
    send: (b) => { const r = sim.handle(Uint8Array.from(b)); if (r) inbox.push(...r.map((x) => Uint8Array.from(x))); },
    wait: async (pred, ms) => { const i = inbox.findIndex(pred); return i >= 0 ? inbox.splice(i, 1)[0] : null; },
    sleep: async () => {},
  };
}
const words = (n, f = 3) => Uint16Array.from({ length: n }, (_, i) => (2048 + Math.round(1700 * Math.sin((i * f * Math.PI) / 64))) & 0xfff);

test('registered, a groovebox, no generic Sample Dump page (its own Samples page)', async () => {
  const e = getDevice('sequential-studio440');
  assert.equal(e.model, 'Studio 440');
  assert.equal(def.sds, false);
  assert.deepEqual(def.pages.map((p) => p.label), ['Samples', 'Pads']);
  // nothing parametric travels over MIDI: the samples go by Sample Dump on the Samples page (no editor objects)
  assert.deepEqual(def.objects, []);
});

test('Sample Dump messages: request, header, packets, handshakes as the 440 builds and reads them', () => {
  assert.deepEqual(S.sdsRequest(31, 5), [0xf0, 0x7e, 5, 0x03, 31, 0, 0xf7]);
  const h = S.sdsHeader({ number: 12, period: 32000, length: 100000, loopStart: 2000, loopEnd: 90000, loopType: 1, ch: 3 });
  assert.equal(h.length, 21);
  assert.deepEqual(S.parseSdsHeader(h), { ch: 3, number: 12, bits: 12, period: 32000, length: 100000, loopStart: 2000, loopEnd: 90000, loopType: 1 });
  const w = words(100);
  const p0 = S.sdsPacket(w, 0, 0), p1 = S.sdsPacket(w, 60, 1);
  assert.equal(p0.length, 127);
  assert.ok(S.sdsPacketOk(p0) && S.sdsPacketOk(p1));
  assert.deepEqual(S.packetWords(p0), [...w.slice(0, 60)]);
  assert.deepEqual(S.packetWords(p1).slice(0, 40), [...w.slice(60)], 'the last packet is padded with zeros (120 data bytes always)');
  assert.deepEqual(S.packetWords(p1).slice(40), new Array(20).fill(0));
  // other formats as the OS keeps them (SDSILRD_20): the top 12 bits of a word's first two bytes
  const p16 = [0xf0, 0x7e, 0, 0x02, 0, ...Array.from({ length: 40 }, () => [0x7f, 0x7f, 0x60]).flat(), 0, 0xf7];
  assert.deepEqual(S.packetWords(p16, 16).slice(0, 2), [0xfff, 0xfff], 'three bytes a word: the third is not read');
  const p8 = [0xf0, 0x7e, 0, 0x02, 0, ...Array.from({ length: 60 }, () => [0x55, 0x7f]).flat(), 0, 0xf7];
  assert.equal(S.packetWords(p8, 8)[0], ((0x55 << 5) | 0x1f) & 0xff0, 'below 12 bits the bits under the format are masked off');
  assert.equal(S.handshakeKind(S.handshake('wait', 3, 2)), 'wait');
  assert.ok(S.isSds(h) && S.isSds(p0) && S.isSds(S.sdsRequest(0)) && !S.isSds([0xf0, 0x01, 0x10, 0, 0, 0, 0, 0, 0xf7]));
});

test('the rate from a header\'s period and the loop the 440 keeps (SDS_IN_EXEC)', () => {
  assert.deepEqual([64000, 50000, 49999, 28571, 28570, 22676].map(S.rateFromPeriod), [0, 0, 1, 1, 2, 2]);
  assert.deepEqual([15625, 19000, 22050, 31250, 44100, 48000].map(S.nearestRate), [0, 0, 1, 1, 2, 2], 'below 20 kHz 16 KHz, below 35 kHz 31 KHz');
  assert.deepEqual(S.RATES.map((r) => r.text), ['16 KHz', '31 KHz', '42 KHz']);
  const sfh = (o) => S.soundFromHeader({ number: 0, bits: 12, period: 32000, length: 1000, loopStart: 0, loopEnd: 999, loopType: 0, ...o });
  assert.equal(sfh({ loopStart: 100, loopEnd: 900, loopType: 0 }).loopType, 0x90, 'forward: RELEASE --> -->');
  assert.equal(sfh({ loopStart: 100, loopEnd: 900, loopType: 1 }).loopType, 0xd0, 'back and forth: RELEASE <--->');
  assert.equal(sfh({ loopStart: 100, loopEnd: 900, loopType: 0x7f }).loopType, 0x10, 'LOOP OFF');
  assert.equal(sfh({ loopStart: 500, loopEnd: 500, loopType: 0 }).loopType, 0x10, 'equal points: LOOP OFF');
  assert.deepEqual([sfh({ loopStart: 5000, loopEnd: 7000 }).loopStart, sfh({ loopStart: 5000, loopEnd: 7000 }).loopEnd], [999, 999], 'clamped to the end');
  assert.equal(sfh({ length: 1025 }).blocks, 2, 'memory in 1K-word blocks');
  assert.equal(sfh({}).name, 'MIDIdata');
  assert.deepEqual([0x10, 0x90, 0xd0, 0x80, 0xc0].map(S.loopTypeName), ['LOOP OFF', 'RELEASE --> -->', 'RELEASE <--->', 'SUSTAIN --> -->', 'SUSTAIN <--->']);
  // the header the editor sends: length = words, LOOP OFF as 7F with both points at the end
  const off = S.parseSdsHeader(S.headerFor(4, words(300), { rate: 2 }));
  assert.deepEqual([off.number, off.period, off.length, off.loopStart, off.loopEnd, off.loopType], [4, 24000, 300, 299, 299, 0x7f]);
  const lp = S.parseSdsHeader(S.headerFor(4, words(300), { rate: 0, loop: { start: 10, end: 400, type: 1 } }));
  assert.deepEqual([lp.period, lp.loopStart, lp.loopEnd, lp.loopType], [64000, 10, 299, 1], 'the loop end clamped into the sample');
});

test('the flows against the demo 440: send, read back, header only, refusals', async () => {
  const sim = def.simulate();
  const io = simIo(sim);
  assert.equal(await S.readHeader(io, 20), null, 'an empty sound does not answer');
  const w = words(1234, 5);
  const r = await S.sendSample(io, 20, w, { rate: 0, loop: { start: 100, end: 1200, type: S.LOOP.FORWARD } });
  assert.deepEqual(r, { packets: 21, words: 1234 });
  assert.equal(sim.state.sounds[20].loopType, 0x90);
  const back = await S.receiveSample(io, 20);
  assert.deepEqual([...back.words], [...w]);
  assert.deepEqual([back.header.period, back.header.loopStart, back.header.loopEnd, back.header.loopType], [64000, 100, 1200, 0]);
  const hd = await S.readHeader(io, 20);
  assert.equal(hd.length, 1234);
  await assert.rejects(S.sendSample(io, 20, new Uint16Array(0)), /length is 0/);
  await assert.rejects(S.sendSample(io, 20, new Uint16Array(600000)), /does not fit/);
  await assert.rejects(S.receiveSample(io, 25), /empty/);
});

test('Branch Library: one item a sample, the complete dump, a dump sent back on the 440\'s channel after each answer', () => {
  const w = words(130);
  const msgs = [S.headerFor(7, w, { rate: 1 }), S.sdsPacket(w, 0, 0), S.sdsPacket(w, 60, 1), S.sdsPacket(w, 120, 2), [0xf0, 0x01, 0x10, 0x03, 100, 19, 15, 31, 0xf7]].map((m) => Uint8Array.from(m));
  const items = def.libraryItems(msgs);
  assert.equal(items.length, 2);
  assert.equal(items[0].msgs.length, 4);
  assert.match(items[0].label, /^Sound 8: 130 words .*31 KHz.*no loop/);
  assert.match(items[1].label, /pad hit: sound 2a, velocity 100/);
  assert.equal(def.fullDump.length, 32);
  const st = def.fullDump[7];
  assert.deepEqual(st.bytes({ channel: 2 }), S.sdsRequest(7, 2));
  assert.ok(!st.expect(msgs.slice(0, 3)) && st.expect(msgs.slice(0, 4)), 'complete once the header\'s words are in');
  assert.ok(st.silentOk && st.gap >= 100 && st.quiet > 2000, 'empty sounds are normal; the 440 waits 2 s before it sends without handshakes');
  assert.equal(def.rewriteOnSend(msgs[0], { channel: 0 }), null);
  const moved = def.rewriteOnSend(msgs[1], { channel: 9 })[0];
  assert.equal(moved[2], 9);
  assert.ok(S.sdsPacketOk(moved), 'the packet\'s checksum follows the channel');
  const aw = def.awaitOnSend(msgs[0]);
  assert.ok(!aw.answer(Uint8Array.from(S.handshake('wait'))) && aw.answer(Uint8Array.from(S.handshake('ack'))) && aw.timeout >= 30000, 'a header waits through WAIT (the 440 deletes the old sound) for ACK');
  assert.ok(def.awaitOnSend(msgs[1]).ok(Uint8Array.from(S.handshake('ack'))));
  assert.equal(def.awaitOnSend(S.sdsRequest(0)), null);
});

test('Head Library hooks: only the 440\'s own cue message is recognised; requests are requests', () => {
  const cue = Uint8Array.from([0xf0, 0x01, 0x10, 0x05, 64, 19, 15, 31, 0xf7]);
  assert.ok(def.recognise(cue));
  assert.ok(!def.recognise(Uint8Array.from(S.headerFor(0, words(10)))), 'Sample Dump is universal: the samples go to the Head Library as WAV samples');
  assert.ok(def.isOwn(cue) && !def.isOwn(Uint8Array.from([0xf0, 0x01, 0x11, 0, 0xf7])));
  assert.ok(def.isRequest(Uint8Array.from(S.sdsRequest(3))) && !def.isRequest(cue));
  assert.equal(def.describe(cue), 'Studio 440 pad hit: sound 3a, velocity 64, pitch 19, pan 15, level 31');
  assert.match(def.describe(Uint8Array.from(S.sdsRequest(40))), /not answered/);
  assert.match(def.describe(Uint8Array.from(S.headerFor(2, words(300), { rate: 2, loop: { start: 0, end: 200, type: 1 } }))), /Sound 3, 300 words, 42 KHz, <--->/);
});

test('the pads: MIDI keys as KEY_CONV_TBL maps them, the keys the 440 sends, names as its screens show them', () => {
  assert.equal(M.KEY_PADS.length, 26);
  for (let s = 0; s < 2; s++) for (let p = 0; p < 8; p++) assert.ok(M.keysOfPad(s, p).includes(M.PAD_SEND_KEYS[s][p]), `pad ${s}:${p}`);
  assert.deepEqual(M.keysOfPad(0, 0), [35, 36]);
  assert.deepEqual(M.keysOfPad(1, 7), [60]);
  assert.deepEqual(M.KITS.map((_, k) => M.kitText(k)), ['KT:1', 'KT:2', 'KT:3', 'KT:4', 'BK:A', 'BK:B', 'BK:C', 'BK:D']);
  assert.equal(M.padSound(4, 0), '#1');
  assert.equal(M.padSound(7, 7), '#32');
  assert.match(M.padSound(1, 2), /^#11a/);
});

test('Pads page: sixteen pads named PADn with their sound; a pad sends its key (after the pitch key when one is chosen)', async () => {
  const restore = installFakeDom();
  try {
    const sent = [];
    const g = { channel: 3, connected: true, client: { sendNow: (b) => sent.push([...b]) } };
    const { padsPage } = await import('../js/devices/defs/seq-studio440-pads.js');
    const root = document.createElement('div');
    padsPage(root, g);
    const pads = root.findAll((e) => e.tagName === 'BUTTON' && /^PAD\d/.test(e.textContent));
    assert.equal(pads.length, 16);
    assert.match(pads[0].textContent, /^PAD1 #1/);
    assert.match(pads[8].textContent, /^PAD1 #9/);
    pads[1].dispatchEvent(new Event('pointerdown'));
    pads[1].dispatchEvent(new Event('pointerup'));
    assert.deepEqual(sent, [[0x93, 40, 100], [0x83, 40, 64]]);
  } finally { restore(); }
});

test('Samples page: the 32 sounds listed, unread at first', async () => {
  const restore = installFakeDom();
  try {
    const { samplesPage } = await import('../js/devices/defs/seq-studio440-samples.js');
    const root = document.createElement('div');
    const g = { channel: 0, connected: false, transport: {}, client: {}, host: {}, entry: getDevice('sequential-studio440'), error: () => {} };
    samplesPage(root, g);
    await settle();
    const rows = root.findAll((e) => e.tagName === 'TR');
    assert.equal(rows.length, 33);
    assert.match(rows[1].textContent, /#1not read/);
  } finally { restore(); }
});

test('the OS in the emulator (quick plan, when the ROM image is in re/)', { skip: !fs.existsSync(ROM), timeout: 900000 }, async () => {
  const { check } = await import('../tools/sequential/check_s440.mjs');
  const res = await check({ quick: true, log: () => {} });
  assert.deepEqual(res.filter((r) => !r.pass).map((r) => `${r.name}: ${r.detail}`), []);
  assert.ok(res.length >= 30);
});
