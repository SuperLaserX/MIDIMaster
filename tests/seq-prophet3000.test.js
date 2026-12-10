// Sequential Circuits Prophet 3000: the editor's Sample Dump messages and flows as the unit's OS 2.04A takes and sends
// them (js/devices/defs/seq-prophet3000-sds.js), the definition's Branch Library and Head Library hooks, the Presets
// and Samples pages; the OS itself in an emulator when its image is in re/ (tools/sequential/check_p3000.mjs).
// docs/devices/seq-prophet3000.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { installFakeDom, settle } from './helpers/fakedom.js';
import def, * as M from '../js/devices/defs/seq-prophet3000.js';
import * as S from '../js/devices/defs/seq-prophet3000-sds.js';
import { getDevice } from '../js/devices/registry.js';

const OS = 're/sequential/prophet3000/work/p3k_os204a.bin';

/** The editor's io over the demo simulator (which answers as the OS does; it hands over a whole dump at once, so a
 *  CANCEL drops what the unit would not have sent after it). */
function simIo(sim) {
  const inbox = [];
  return {
    inbox,
    send: (b) => {
      if (S.handshakeKind(b) === 'cancel') inbox.length = 0;
      const r = sim.handle(Uint8Array.from(b));
      if (r) inbox.push(...r.map((x) => Uint8Array.from(x)));
    },
    wait: async (pred) => { const i = inbox.findIndex(pred); return i >= 0 ? inbox.splice(i, 1)[0] : null; },
    sleep: async () => {},
  };
}
const words = (n, f = 3) => Uint16Array.from({ length: n }, (_, i) => (32768 + Math.round(26000 * Math.sin((i * f * Math.PI) / 64))) & 0xffff);

test('registered, a sampler, no generic Sample Dump page (its own Samples page), no editor objects', () => {
  const e = getDevice('sequential-prophet3000');
  assert.equal(e.model, 'Prophet 3000');
  assert.equal(e.type, 'smp');
  assert.equal(def.sds, false);
  assert.deepEqual(def.pages.map((p) => p.label), ['Samples', 'Presets']);
  assert.deepEqual(def.objects, [], 'nothing parametric travels over MIDI: no objects, so no translators');
});

test('Sample Dump messages: request, header, 16-bit packets (3 bytes a word, 40 a packet), handshakes', () => {
  assert.deepEqual(S.sdsRequest(5), [0xf0, 0x7e, 5, 0x03, 0, 0, 0xf7]);
  const h = S.sdsHeader({ number: 0x58, period: 22676, length: 100000, loopStart: 2000, loopEnd: 90000, loopType: 1, ch: 3 });
  assert.equal(h.length, 21);
  assert.deepEqual(S.parseSdsHeader(h), { ch: 3, number: 0x58, bits: 16, period: 22676, length: 100000, loopStart: 2000, loopEnd: 90000, loopType: 1 });
  const w = words(50);
  const p0 = S.sdsPacket(w, 0, 0), p1 = S.sdsPacket(w, 40, 1);
  assert.equal(p0.length, 127);
  assert.ok(S.sdsPacketOk(p0) && S.sdsPacketOk(p1));
  assert.deepEqual(S.packetWords(p0, 16), [...w.slice(0, 40)]);
  assert.deepEqual(S.packetWords(p1, 16).slice(0, 10), [...w.slice(40)]);
  assert.deepEqual(S.packetWords(p1, 16).slice(10), new Array(30).fill(0x8000), 'silence (8000h) after the last word, as the OS pads');
  // the word's bits as the OS packs them (42EE4): 15-9, 8-2, 1-0 in bits 6-5
  assert.deepEqual(S.sdsPacket([0xabcd], 0, 0).slice(5, 8), [0xabcd >> 9, (0xabcd >> 2) & 0x7f, (0xabcd & 3) << 5]);
  // 14 bits and fewer: 2 bytes a word (42F82)
  assert.deepEqual(S.packetWords([0xf0, 0x7e, 0, 2, 0, 0x55, 0x2a, 0, 0xf7], 14), [(0x55 << 9) | (0x2a << 2)]);
  assert.equal(S.handshakeKind(S.handshake('wait', 3, 2)), 'wait');
  assert.ok(S.isOptionsOn(S.OPTIONS_ON) && S.isOptionsOn([0xf0, 0x01, 0x7e]) && !S.isOptionsOn([0xf0, 0x01, 0x7d, 0xf7]));
});

test('rates and what the OS keeps of a received sample', () => {
  assert.deepEqual(S.RATES.map((r) => r.text), ['16.0 kHz', '32.0 kHz', '44.1 kHz', '48.0 kHz']);
  assert.deepEqual([62500, 31250, 22676, 20833].map(S.rateFromPeriod), [0, 1, 2, 3]);
  const hd = { period: 31250, length: 4095, loopStart: 3073, loopEnd: 3584, loopType: 1 };
  assert.deepEqual(S.rangeFromHeader(hd), { length: 4095, rate: 1, hz: 32000, loopStart: 3073, loopEnd: 3584, loopType: 1 });
  assert.ok(M.validHeader(hd) && !M.validHeader({ ...hd, period: 99999 }), 'a header from no range (no preset) is not one');
  // fits: the end point at the sample's end, the loop as sent (not clamped), the release loop on, the sustain loop off
  assert.deepEqual(S.rangeAfterReceive({ length: 1000, loopStart: 100, loopEnd: 900, loopType: 0 }, 4095), { kept: 1000, start: 0, end: 1000, relStart: 100, relEnd: 900, releaseLoop: true, forward: true, sustainLoop: false });
  // cut: at the room; a loop start past it to the first word, an end past it to the end
  assert.deepEqual(S.rangeAfterReceive({ length: 5000, loopStart: 4500, loopEnd: 4900, loopType: 1 }, 4095), { kept: 4095, start: 0, end: 4095, relStart: 0, relEnd: 4095, releaseLoop: true, forward: false, sustainLoop: false });
  // the editor's header: 16 bits, the range's period; without a loop both points on the last word
  const none = S.parseSdsHeader(S.headerFor(words(300), { rate: 3 }));
  assert.deepEqual([none.bits, none.period, none.length, none.loopStart, none.loopEnd, none.loopType], [16, 20833, 300, 299, 299, 0]);
  const lp = S.parseSdsHeader(S.headerFor(words(300), { rate: 0, loop: { start: 10, end: 400, type: 1 } }));
  assert.deepEqual([lp.period, lp.loopStart, lp.loopEnd, lp.loopType], [62500, 10, 299, 1]);
});

test('fitToRange: resampled to the range\'s rate, cut to its room, the loop moved with it', () => {
  const f32 = Float32Array.from({ length: 48000 }, (_, i) => Math.sin(i / 10));
  const lin = (x, from, to) => Float32Array.from({ length: Math.round(x.length * to / from) }, (_, i) => x[Math.min(x.length - 1, Math.floor(i * from / to))]);
  const fit = S.fitToRange(f32, 48000, { rate: 0, length: 10000 }, { start: 4800, end: 24000 }, lin);
  assert.equal(fit.words.length, 10000);
  assert.ok(fit.cut);
  assert.deepEqual(fit.loop, { start: 1600, end: 8000, type: 0 });
  const short = S.fitToRange(f32.subarray(0, 4800), 48000, { rate: 3, length: 10000 }, null, lin);
  assert.equal(short.words.length, 4800);
  assert.ok(!short.cut && short.loop === null);
});

test('the flows against the demo unit: header-only read, read, send (CANCEL after the last word), read back', async () => {
  const sim = def.simulate();
  const io = simIo(sim);
  const hd = await S.readHeader(io);
  assert.equal(hd.length, 22049);
  assert.equal(S.rangeFromHeader(hd).hz, 44100);
  const all = await S.receiveSample(io);
  assert.equal(all.words.length, 22049);
  const w = words(1234, 5);
  const r = await S.sendSample(io, w, { rate: 2, loop: { start: 100, end: 1200, type: S.LOOP.BACK_FORTH } });
  assert.deepEqual(r, { packets: 31, words: 1234 });
  const back = await S.receiveSample(io);
  assert.deepEqual([...back.words.slice(0, 1234)], [...w]);
  assert.equal(back.header.length, 22049, 'the range keeps its memory');
  assert.deepEqual([back.header.loopStart, back.header.loopEnd, back.header.loopType], [100, 1200, 1]);
});

test('Branch Library: the current range as one item, the complete dump step, a dump sent back after each answer', () => {
  const w = words(90);
  const msgs = [S.sdsHeader({ length: 90, period: 31250, loopStart: 10, loopEnd: 80, loopType: 0 }), S.sdsPacket(w, 0, 0), S.sdsPacket(w, 40, 1), S.sdsPacket(w, 80, 2)].map((m) => Uint8Array.from(m));
  const items = def.libraryItems(msgs);
  assert.equal(items.length, 1);
  assert.equal(items[0].msgs.length, 4);
  assert.match(items[0].label, /^Current range: 90 words .*32\.0 kHz.*10-80 FORWARD/);
  assert.equal(def.fullDump.length, 1, 'the current range is all the unit can be asked for');
  const st = def.fullDump[0];
  assert.deepEqual(st.bytes({ channel: 2 }), [S.handshake('cancel', 0, 2), S.sdsRequest(2)], 'each attempt ends a dump left waiting by a broken header first');
  assert.ok(!st.expect(msgs.slice(0, 3)) && st.expect(msgs));
  assert.ok(st.quiet >= 4000, 'the unit waits about 3.8 s before it sends without handshakes');
  assert.ok(st.retry >= 6 && st.timeout < 2000, 'a broken header (about half the time): the request again');
  assert.ok(st.accept(msgs[0]) && st.accept(msgs[1]), 'packets count after a header');
  st.bytes({ channel: 0 });
  assert.ok(!st.accept(msgs[1]), 'packets without a header (a broken one) are not taken');
  const aw = def.awaitOnSend(msgs[0]);
  assert.ok(aw.answer(Uint8Array.from(S.handshake('ack'))) && aw.ok(Uint8Array.from(S.handshake('ack'))));
  const ap = def.awaitOnSend(msgs[3]);
  assert.ok(ap.ok(Uint8Array.from(S.handshake('cancel'))), 'the last packet is answered with CANCEL');
  assert.ok(!ap.ok(Uint8Array.from(S.handshake('nak'))));
  assert.equal(def.awaitOnSend(S.sdsRequest(0)), null);
});

test('Head Library hooks: F0 01 7E is its own (a command: never imported as data), Sample Dump is universal', () => {
  const on = Uint8Array.from(S.OPTIONS_ON);
  assert.ok(def.recognise(on) && def.isOwn(on) && def.isRequest(on));
  assert.ok(!def.recognise(Uint8Array.from(S.headerFor(words(10)))), 'samples go to the Head Library as WAV samples');
  assert.ok(def.isRequest(Uint8Array.from(S.sdsRequest(3))));
  assert.match(def.describe(on), /Preset Select, Pitch Wheel, Pressure and Midi Cntrlrs/);
  assert.match(def.describe(Uint8Array.from(S.sdsRequest(0))), /current range/);
  assert.match(def.describe(Uint8Array.from(S.handshake('cancel', 4))), /CANCEL \(packet 4\)/);
});

test('presets, modes and controllers as the OS reads them', () => {
  assert.equal(M.PRESETS, 128);
  assert.equal(M.presetLabel(0), 'Preset 1');
  assert.deepEqual(M.MODES.map((m) => [m.cc, m.mode]), [[125, 1], [127, 3], [126, 4]]);
  assert.deepEqual(M.modeMessage(M.MODES[2], 4), [0xb4, 126, 0]);
  assert.deepEqual(M.ALL_NOTES_OFF(1), [0xb1, 123, 0]);
  assert.deepEqual(M.releaseSwitch(true), [0xb0, 64, 127]);
});

test('Presets page: 128 presets as a list; choosing one sends its program change, the buttons their messages', async () => {
  const restore = installFakeDom();
  try {
    const sent = [];
    const g = { channel: 2, connected: true, client: { sendNow: (b) => sent.push([...b]) } };
    const { presetsPage } = await import('../js/devices/defs/seq-prophet3000-presets.js');
    const root = document.createElement('div');
    presetsPage(root, g);
    const sel = root.findAll((e) => e.tagName === 'SELECT')[0];
    assert.equal(sel.findAll((e) => e.tagName === 'OPTION').length, 128);
    sel.value = '9';
    sel.dispatchEvent(new Event('change'));
    const btn = (t) => root.findAll((e) => e.tagName === 'BUTTON' && e.textContent === t)[0];
    btn('Mode 4 (Multi)').dispatchEvent(new Event('click'));
    btn('Turn MIDI messages on').dispatchEvent(new Event('click'));
    assert.deepEqual(sent, [[0xc2, 9], [0xb2, 126, 0], [0xf0, 0x01, 0x7e, 0xf7]]);
  } finally { restore(); }
});

test('Samples page: the current range, not read at first', async () => {
  const restore = installFakeDom();
  try {
    const { samplesPage } = await import('../js/devices/defs/seq-prophet3000-samples.js');
    const root = document.createElement('div');
    const g = { channel: 0, connected: false, transport: {}, client: {}, host: {}, entry: getDevice('sequential-prophet3000'), error: () => {} };
    samplesPage(root, g);
    await settle();
    assert.match(root.textContent, /Read the current range to see what it holds/);
    assert.equal(root.findAll((e) => e.tagName === 'BUTTON').length, 6);
  } finally { restore(); }
});

test('the OS in the emulator (quick plan, when the OS image is in re/)', { skip: !fs.existsSync(OS), timeout: 1800000 }, async () => {
  const { check } = await import('../tools/sequential/check_p3000.mjs');
  const res = await check({ quick: true, log: () => {} });
  assert.deepEqual(res.filter((r) => !r.pass).map((r) => `${r.name}: ${r.detail}`), []);
  assert.ok(res.length >= 30);
});
