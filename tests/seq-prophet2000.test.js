// Sequential Circuits Prophet 2000 / 2002 / 2002+ (js/devices/defs/seq-prophet2000.js with -format.js and the Samples
// page's flows): every byte of the sound (76), preset (47) and map (22) owned by a parameter, the OS's framing (low
// nibble first), requests, dumps, the memory commands, the value texts of its display routines, Sample Dump in 12 bits
// with the OS's conventions (length = the last word's index, the short last packet), the flows over the demo unit,
// the translators and the Head Library hooks. The same messages run through the OS itself in an emulator:
// tools/sequential/check_p2000.mjs (when the ROM images are in re/sequential/prophet2000/work, the quick plan runs here).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import def, * as F from '../js/devices/defs/seq-prophet2000.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';

const obj = (key) => def.objects.find((o) => o.key === key);
const P = (o, key) => obj(o).params.find((p) => p.key === key);
const ROM = 're/sequential/prophet2000/work/p2000_43b.bin';

/** every byte of an object owned by some parameter (custom get/set: by the bytes it changes) */
function owned(o) {
  const ob = obj(o);
  const bytes = new Set();
  for (const p of ob.params) {
    const size = p.size || 1;
    for (let i = 0; i < size; i++) bytes.add(p.offset + i);
  }
  return bytes;
}

test('every byte of the sound, preset and map has a parameter', () => {
  for (const [o, n] of [['sound', F.SOUND_SIZE], ['preset', F.PRESET_SIZE], ['map', F.MAP_SIZE]]) {
    const b = owned(o);
    for (let i = 0; i < n; i++) assert.ok(b.has(i), `${o} byte ${i}`);
    assert.equal(obj(o).size, n);
  }
  // the bits of the sample status and the two flag bytes of the preset
  const stat = obj('sound').params.filter((p) => p.offset === 44).map((p) => [p.shift, p.bits]);
  assert.deepEqual(stat.sort((a, b) => a[0] - b[0]), [[0, 1], [1, 1], [2, 1], [3, 1], [4, 1], [5, 1], [6, 2]]);
  const opts = obj('preset').params.filter((p) => p.offset === 28).map((p) => p.shift);
  assert.deepEqual(opts, [0, 1, 2, 3, 4, 5, 6, 7]);
});

test('framing: two bytes a byte, low nibble first (F491 / FC80); requests and dumps', () => {
  assert.deepEqual(F.encodeBytes([0x00, 0xff, 0x5a, 0x80]), [0, 0, 15, 0x78, 0x0a, 0x28, 0, 0x40]);
  const d = Uint8Array.from({ length: 76 }, (_, i) => (i * 37) & 0xff);
  const m = F.soundFrame(d, 5);
  assert.equal(m.length, 157); assert.deepEqual(m.slice(0, 4), [0xf0, 0x01, 0x11, 0x05]);
  assert.deepEqual(Array.from(F.soundOf(m)), Array.from(d));
  assert.equal(F.soundFrame(d, 5, true)[3], 0x35, 'forced positions: 30h + n');
  assert.equal(F.presetFrame(new Uint8Array(47), 11)[3], 0x4b);
  assert.equal(F.mapFrame(new Uint8Array(22), 15)[3], 0x6f);
  assert.ok(F.isSound(m) && !F.isPreset(m) && !F.isMap(m));
  assert.deepEqual(F.requestSound(3), [0xf0, 1, 0, 3, 0xf7]);
  assert.deepEqual(F.requestPreset(2), [0xf0, 1, 0, 0x42, 0xf7]);
  assert.deepEqual(F.requestMap(9), [0xf0, 1, 0, 0x69, 0xf7]);
  assert.deepEqual(F.deleteFrame(0x12), [0xf0, 1, 0x11, 0x7e, 0x12, 0xf7]);
  assert.deepEqual(F.recoverFrame(4), [0xf0, 1, 0x11, 0x7f, 4, 0xf7]);
  assert.deepEqual(F.baudFrame(0x10), [0xf0, 1, 0x7a, 0x10, 0xf7]);
  assert.ok(def.isRequest(F.requestSound(0)) && def.recognise(m) && def.isOwn(F.OPTIONS_ON));
  // a dump sent back is preceded by its request (the OS writes a dump into its current sound)
  assert.deepEqual(def.rewriteOnSend(m).map((x) => Array.from(x).slice(0, 4)), [[0xf0, 1, 0, 5], [0xf0, 1, 0x11, 5]]);
  assert.ok(def.awaitOnSend(F.requestSound(5)).answer(m));
});

test('value texts as the OS\'s display routines show them', () => {
  const t = (o, key, v) => { const p = P(o, key); return p.options ? p.options.find(([x]) => x === v)[1] : p.format(v); };
  assert.equal(t('sound', 'ampRelease', 63), 'in (infinite)');
  assert.equal(t('sound', 'ampSustain', 0), 'OF (off)');
  assert.equal(t('sound', 'ampSustain', 201), '100');
  assert.equal(t('sound', 'envAmount', 0), '-127');
  assert.equal(t('sound', 'envAmount', 128), '0');
  assert.equal(t('sound', 'envAmount', 255), '+127');
  assert.equal(t('sound', 'rootKey', 21), 'A-1');
  assert.equal(t('sound', 'rootKey', 36), 'C1');
  assert.equal(t('sound', 'rate', 0xff), '16 (15.625 kHz)');
  assert.equal(t('preset', 'kbMode', 7), 'VC (velocity crossfade)');
  assert.equal(t('preset', 'arpRate', 0), 'MI (MIDI clock)');
  assert.equal(t('preset', 'arpRate', 255), '255 (shown +55)');
  assert.equal(t('preset', 'lfoRate', 0), 'dC (the MOD wheel directly)');
  assert.equal(t('preset', 'midiMode', 7), '3.b (3B, voice expansion)');
  assert.equal(t('map', 'mCutoff', 128), '0 (100 %)');
  // cutoff and resonance: the panel's 256 steps over a 16-bit value
  const d = new Uint8Array(76);
  writeParam(d, P('sound', 'cutoff'), 255); assert.deepEqual([d[14], d[15]], [0x7f, 0xff]);
  writeParam(d, P('sound', 'cutoff'), 2); assert.deepEqual([d[14], d[15]], [0x01, 0x00]);
  writeParam(d, P('sound', 'resonance'), 0); assert.deepEqual([d[12], d[13]], [0x00, 0x3f]);
  assert.equal(readParam(Uint8Array.from([...new Array(12).fill(0), 0x1f, 0xbf, 0x55, 0x7f]), P('sound', 'resonance')), 0x7e);
  // a map slot's key: the root key's note moved by the transposition, 58h = not in the map
  const s = F.initSound(); s[46] = 60; s[48] = 0xfe;
  const q = P('sound', 'mapKey1');
  assert.equal(readParam(s, q), -2);
  assert.equal(q.dynamic(s).format(-2), 'A#2 (-2)');
  assert.equal(q.dynamic(s).format(88), 'OF (not in this map)');
});

test('Sample Dump: 12-bit packets of 60 words, the OS\'s header and its short last packet', () => {
  const words = Uint16Array.from({ length: 130 }, (_, i) => (i * 31) & 0xfff);
  const pk = F.sdsPacket(words, 60, 1);
  assert.equal(pk.length, 127);
  assert.ok(F.sdsPacketOk(pk));
  assert.deepEqual(F.sdsPacketWords(pk).slice(0, 60), Array.from(words.slice(60, 120)));
  const h = F.sdsHeader({ number: 3, length: 0x3fff, period: 32000, loopStart: 0x93, loopEnd: 0xa2 });
  assert.deepEqual(h.slice(0, 13), [0xf0, 0x7e, 0, 1, 3, 0, 12, 0x00, 0x7a, 0x01, 0x7f, 0x7f, 0x00]);
  assert.deepEqual(F.parseSdsHeader(h), { ch: 0, number: 3, bits: 12, period: 32000, length: 0x3fff, loopStart: 0x93, loopEnd: 0xa2, loopType: 0 });
  // the OS's last packet: fewer than 120 data bytes (F701)
  const short = [0xf0, 0x7e, 0, 2, 5, ...pk.slice(5, 5 + 64)];
  let x = 0; for (let i = 1; i < short.length; i++) x ^= short[i];
  short.push(x & 0x7f, 0xf7);
  assert.ok(F.isSdsPacket(short) && F.sdsPacketOk(short));
  assert.equal(F.sdsPacketWords(short).length, 32);
  // 16-bit packets from other senders: the top 12 bits, the 13th rounding
  assert.deepEqual(F.toWords(Float32Array.from([-1, 0, 1])), Uint16Array.from([0, 2048, 4095]));
});

/** io over the demo unit (its simulator answers as the OS does) */
function simIo(sim) {
  const inbox = [];
  return {
    send(bytes) { const msgs = Array.isArray(bytes[0]) || bytes[0] instanceof Uint8Array ? bytes : [bytes]; for (const m of msgs) inbox.push(...(sim.handle(Uint8Array.from(m)) || []).map((r) => Uint8Array.from(r))); },
    async wait(pred) { const i = inbox.findIndex(pred); return i >= 0 ? inbox.splice(i, 1)[0] : null; },
    async sleep() {},
  };
}

test('the Samples page\'s flows over the demo unit: read a sound\'s sample, send a new one into it', async () => {
  const sim = F._test.simulate();
  const io = simIo(sim);
  const got = await F.receiveSample(io, 4, {});
  const s = sim.state.sounds[4];
  assert.equal(got.words.length, F.getAddr(s, 38) - F.getAddr(s, 23) + 1);
  assert.equal(got.rate, 31250);
  const words = Uint16Array.from({ length: 1000 }, (_, i) => i & 0xfff);
  const res = await F.sendSample(io, 4, words, { rate: 0xff, loop: { start: 100, end: 900 } });
  assert.equal(res.record[72], 0xff);
  assert.equal(F.getAddr(res.record, 38) - F.getAddr(res.record, 23), 999);
  assert.equal(res.record[44] & 1, 1, 'the sustain loop on');
});

test('the demo unit answers requests and takes dumps into its current slot', () => {
  const sim = def.simulate();
  const r = sim.handle(Uint8Array.from(F.requestPreset(3)));
  assert.ok(F.isPreset(r[0]));
  const p = F.initPreset(); p[10] = 5;
  sim.handle(Uint8Array.from(F.presetFrame(p, 9)));
  assert.equal(sim.state.presets[3][10], 5, 'into the current preset, the number ignored');
  const ack = sim.handle(Uint8Array.from(F.deleteFrame(2)));
  assert.deepEqual(Array.from(ack[0]), [0xf0, 0x7e, 0, 0x7f, 0, 0xf7]);
});

test('translators: the same family exactly; other instruments through the shared model', () => {
  const s = obj('sound');
  const d = F.initSound(); d[4] = 30; d[6] = 50; writeParam(d, P('sound', 'cutoff'), 200); d[72] = 1;
  const c = s.toCommon(d);
  assert.equal(c.extra.family, 'sequential-prophet2000');
  const base = F.initSound(); F.setAddr(base, 20, 0x1000);
  const back = s.fromCommon(c, base).data;
  assert.deepEqual(Array.from(back.subarray(0, 20)), Array.from(d.subarray(0, 20)));
  assert.equal(F.getAddr(back, 20), 0x1000, 'the slot\'s memory positions stay');
  assert.equal(back[72], 1);
  const other = s.fromCommon({ model: 1, filter: { cutoff: 0.5, resonance: 0.25, env: { attack: 0.5 } }, amp: { env: { release: 1 } } }, F.initSound());
  assert.equal(readParam(other.data, P('sound', 'cutoff')), 128);
  assert.equal(other.data[0], 63);
  const pr = obj('preset');
  const pd = F.initPreset(); pd[10] = 1; pd[11] = 60;
  assert.deepEqual(Array.from(pr.fromCommon(pr.toCommon(pd), F.initPreset()).data), Array.from(pd));
  assert.equal(pr.fromCommon({ model: 1, keyMode: 'split', splitPoint: 64 }, F.initPreset()).data[10], 1);
  const m = obj('map');
  const md = F.initMap(); md[14] = 0x30;
  assert.deepEqual(Array.from(m.fromCommon(m.toCommon(md), F.initMap()).data), Array.from(md));
});

test('Head Library items: one per dump, sent back after its request', () => {
  const d = F.initSound();
  const items = def.libraryItems([Uint8Array.from(F.soundFrame(d, 7)), Uint8Array.from(F.presetFrame(F.initPreset(), 2)), Uint8Array.from(F.mapFrame(F.initMap(), 12))]);
  assert.deepEqual(items.map((i) => [i.object, i.label]), [['sound', 'Sound 8 (A8)'], ['preset', 'Preset 3 (A)'], ['map', 'Map d']]);
  assert.equal(def.fullDump.length, 16 + 12 + 16);
});

test('the OS in the emulator (quick plan, when the ROM image is in re/)', { skip: !fs.existsSync(ROM) }, async () => {
  const { checkRom } = await import('../tools/sequential/check_p2000.mjs');
  const r = await checkRom(ROM, { quick: true, texts: false });
  const bad = r.results.filter((x) => !x.pass);
  assert.deepEqual(bad, []);
});
