// Roland MC-303 (queue row 56): the sound module objects against the layouts found on the unit, the simulator, the
// translators, the library split. Synthetic data only (the unit's backups stay in re/).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/roland-mc303.js';
import * as SM from '../js/devices/defs/roland-mc303-sm.js';
import { mc303Simulator, paramSizeAt } from '../js/devices/defs/roland-mc303-sim.js';
import { rq1, dt1, parseDt1, addrToInt } from '../js/core/midi/roland.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const obj = (k) => def.objects.find((o) => o.key === k);
const P = (b, a, ctl = false) => T.partParams.find((p) => p.block === b && p.a === a && !!p.ctl === ctl);

test('part bulk image: every addressable parameter has its place (one change at a time, as on the unit)', () => {
  // the places found on the unit (mc303probe.py bulkdiff, 2026-12-10): address -> [bulk byte, bit or value rule]
  const d = SM.partsDefaults().subarray(8 * 256, 9 * 256);
  const ref = SM.partToBulk(d);
  const cases = [[0x03, 0x03, 0x40], [0x04, 0x03, 0x20], [0x05, 0x03, 0x10], [0x06, 0x03, 0x08], [0x07, 0x03, 0x04], [0x08, 0x03, 0x02],
    [0x09, 0x02, 0x01], [0x0a, 0x03, 0x80], [0x0b, 0x02, 0x02], [0x0c, 0x02, 0x04], [0x0d, 0x02, 0x08], [0x0e, 0x02, 0x10], [0x0f, 0x02, 0x20],
    [0x10, 0x02, 0x40], [0x11, 0x02, 0x80], [0x12, 0x03, 0x01]];
  for (const [a, byte, bit] of cases) {
    const x = Uint8Array.from(d); x[a] = 0;
    const img = SM.partToBulk(x);
    assert.equal(ref[byte] & ~img[byte], bit, `Rx switch ${a.toString(16)}`);
    assert.equal(SM.partFromBulk(img)[a], 0);
  }
  const one = (a, v) => { const x = Uint8Array.from(d); x[a] = v; return SM.partToBulk(x); };
  assert.equal(one(0x13, 0)[0x05], ref[0x05] & 0x7f, 'mono: bit 7 clear');
  assert.equal(one(0x14, 2)[0x05] & 3, 2, 'assign mode bits 0-1');
  assert.equal(one(0x15, 1)[0x05] & 0x70, 0x30, 'MAP1: bits 4 and 5');
  assert.equal(one(0x15, 2)[0x05] & 0x70, 0x50, 'MAP2: bits 4 and 6');
  assert.equal(SM.partFromBulk(Uint8Array.from(ref, (v, i) => (i === 5 ? 0xc1 : v)))[0x15], 0, 'bit 6 left from MAP2 with bit 4 clear: OFF');
  assert.equal(one(0x23, 0)[0x18], 1, 'Rx. bank select OFF is 1 in the bulk');
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((w) => one(0x39, w)[0x19]), [0, 1, 2, 4, 5, 6], 'LFO wave codes');
  for (const [a, b] of [[0x16, 0x06], [0x19, 0x08], [0x1a, 0x0a], [0x1b, 0x0b], [0x1c, 0x09], [0x1d, 0x0c], [0x1e, 0x0d], [0x1f, 0x26], [0x20, 0x27], [0x21, 0x0e], [0x22, 0x0f], [0x30, 0x10], [0x37, 0x17], [0x40, 0x1a], [0x4b, 0x25]]) {
    assert.equal(one(a, 0x33)[b], 0x33, `${a.toString(16)} at bulk ${b.toString(16)}`);
  }
  // controllers: 40 2x 00 -> 28, 03 -> 2C, 0A -> 33, 10 -> 34, 20 -> 40, 30 -> 4C, 40 -> 58, 50 -> 64, 5A -> 6F
  for (const [a, b] of [[0x00, 0x28], [0x03, 0x2c], [0x0a, 0x33], [0x10, 0x34], [0x20, 0x40], [0x30, 0x4c], [0x40, 0x58], [0x50, 0x64], [0x5a, 0x6f]]) {
    assert.equal(one(128 + a, 0x21)[b], 0x21, `controller ${a.toString(16)} at bulk ${b.toString(16)}`);
  }
  // pitch offset fine: two nibbles in one byte
  const x = Uint8Array.from(d); x[0x17] = 0x0a; x[0x18] = 0;
  assert.equal(SM.partToBulk(x)[0x07], 0xa0);
  // round trip of every block's defaults
  const all = SM.partsDefaults();
  for (let b = 0; b < 16; b++) assert.deepEqual(SM.partFromBulk(SM.partToBulk(all.subarray(b * 256, b * 256 + 256))), all.subarray(b * 256, b * 256 + 256));
});

test('OS checks: part byte 05 bit 6 picks the map, the bytes the OS never uses are kept and shown read only', () => {
  const d = SM.partsDefaults().subarray(8 * 256, 9 * 256);
  const img = SM.partToBulk(d);
  const with5 = (v) => SM.partFromBulk(Uint8Array.from(img, (x, i) => (i === 5 ? v : x)));
  // the RQ1 handler F886DB: bit 4 clear -> OFF, else bit 6 -> MAP2, else MAP1 (bit 5 never read)
  assert.equal(with5(0x10)[0x15], 1, 'bit 4 alone: MAP1');
  assert.equal(with5(0x70)[0x15], 2, 'bits 5 and 6: bit 6 decides');
  assert.equal(with5(0x40)[0x15], 0, 'OFF, the MAP2 bit left');
  assert.equal(with5(0x40)[SM.MAP_BITS], 2);
  // OFF keeps bits 5-6 as read, so the bulk goes back as it came
  for (const v of [0x00, 0x20, 0x40, 0x60, 0x81, 0x30, 0x50]) assert.equal(SM.partToBulk(with5(v))[5], v, `byte 05 = ${v.toString(16)}`);
  // the controller groups' byte 3 (no address; the OS's default image: 00 00 40 40 00 00)
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((g) => img[0x28 + g * 12 + 3]), [0, 0, 0x40, 0x40, 0, 0]);
  const x = Uint8Array.from(img); x[0x28 + 3 * 12 + 3] = 0x12;
  assert.equal(SM.partFromBulk(x)[128 + 0x30 + SM.CTL_SPARE], 0x12, 'PAf byte 3 kept');
  assert.deepEqual(SM.partToBulk(SM.partFromBulk(x)), x);
  // shown read only, with no address; the rhythm setting moves the map bits as the OS's setter does
  const mapBits = T.partParams.find((p) => p.block === 8 && p.offset === 8 * 256 + SM.MAP_BITS);
  assert.ok(mapBits.readOnly && !mapBits.addr);
  const parts = SM.partsDefaults();
  P(8, 0x15).after(parts, 2);
  assert.equal(parts[8 * 256 + SM.MAP_BITS], 2);
  P(8, 0x15).after(parts, 0);
  assert.equal(parts[8 * 256 + SM.MAP_BITS], 2, 'OFF leaves them');
  // 40 01 20: read (one byte), never sent
  const s20 = T.sysParams.find((p) => p.key === 'sys20');
  assert.ok(s20.readOnly && s20.addr.join() === [0, 0x40, 1, 0x20].join());
  assert.ok(!T.systemMessages(SM.systemDefaults(), 0x10).some((m) => m[8] === 1 && m[9] === 0x20));
});

test('OS checks: the unit drops what is sent to 40 01 20, 40 1x 50 and 41 m0 00 (simulator, as on the unit)', () => {
  const sim = mc303Simulator();
  const ask = (addr, n) => parseDt1(Uint8Array.from(sim.handle(Uint8Array.from(rq1([0, 3], 0x10, addr, n)))[0]), [0, 3]).data;
  sim.handle(Uint8Array.from(dt1([0, 3], 0x10, [0, 0x40, 1, 0x20], [5])));
  assert.deepEqual(Array.from(ask([0, 0x40, 1, 0x20], 1)), [0]);
  sim.handle(Uint8Array.from(dt1([0, 3], 0x10, [0, 0x40, 0x18, 0x50], [...'ABCDEFGHIJKL'].map((c) => c.charCodeAt(0)))));
  assert.deepEqual(Array.from(ask([0, 0x40, 0x18, 0x50], 12)), Array(12).fill(0x20));
  assert.deepEqual(Array.from(ask([0, 0x41, 0x10, 0x00], 12)), Array(12).fill(0x20));
});

test('the 49 bulk as OS 1.03 sends it (from the field the address names, upward) and takes it (the manual\'s order)', () => {
  const d = SM.drumsDefaults();
  for (let n = 0; n < 128; n++) for (let k = 0; k < 6; k++) d[SM.drumOffset(0, k, n)] = (k * 17 + n) & 0x7f;
  for (let n = 0; n < 128; n++) { d[SM.drumOffset(0, 6, n)] = n & 1; d[SM.drumOffset(0, 7, n)] = (n >> 1) & 1; }
  const byte = (raw, i) => (raw[2 * i] << 4) | raw[2 * i + 1];
  // from 49 m0 00: PLAY NOTE, GROUP, PAN, REVERB, CHORUS, Rx bits (LEVEL never comes), then the name buffer's spaces
  const m0 = SM.bulk49Sent(d, 0, 0, 14 * 128 + 24);
  assert.deepEqual([0, 1, 2, 3, 4].map((j) => byte(m0, j * 128 + 5)), [0, 2, 3, 4, 5].map((k) => d[SM.drumOffset(0, k, 5)]));
  assert.equal(byte(m0, 6 * 128), 0x20);
  // from 49 m2 00 (the editor's read): all seven, LEVEL first
  const m2 = SM.bulk49Sent(d, 0, 1);
  assert.equal(m2.length, 7 * 256);
  assert.deepEqual(SM.drumsFromBulk49(m2, 0, SM.drumsDefaults()).subarray(0, 8 * 128), d.subarray(0, 8 * 128));
  // the receiver's order: PLAY NOTE, LEVEL, GROUP, PAN, REVERB, CHORUS, Rx bits, the name (49 mE 00)
  const taken = SM.drumsToBulk49(d, 0);
  assert.equal(byte(taken, 128 + 7), d[SM.drumOffset(0, 1, 7)], 'LEVEL second');
  assert.equal(byte(taken, 7 * 128), 0x20);
  const back = SM.drumsDefaults();
  assert.ok(SM.drumsFromBulk49Taken(new Map(Array.from(taken, (v, i) => [i, v])), 0, back));
  assert.deepEqual(back.subarray(0, 8 * 128), d.subarray(0, 8 * 128));
  // a stream as sent from 49 m0 00 is not taken as drum data (memory where the Rx bits belong)
  assert.equal(SM.drumsFromBulk49Taken(new Map(Array.from(m0, (v, i) => [i, v])), 0, SM.drumsDefaults()), false);
  // the editor writes the drum maps as that bulk: 15 packets a map, read back equal through the simulator
  const sim = mc303Simulator();
  const msgs = T.drumMessages(d, 0x10, [0]);
  assert.equal(msgs.length, 15);
  for (const m of msgs) sim.handle(Uint8Array.from(m));
  const again = sim.handle(Uint8Array.from(rq1([0, 3], 0x10, [0, 0x49, 0x02, 0], SM.BULK49_READ.size)));
  assert.equal(again.length, 14);
  const raw = again.flatMap((m) => Array.from(parseDt1(Uint8Array.from(m), [0, 3]).data));
  assert.deepEqual(SM.drumsFromBulk49(raw, 0, SM.drumsDefaults()).subarray(0, 8 * 128), d.subarray(0, 8 * 128));
});

test('parameters: ranges and texts from the manual; one DT1 each at its address', () => {
  assert.equal(P(9, 0x15).options[1][1], 'MAP1');
  assert.equal(P(8, 0x02).options[16][1], 'OFF');
  assert.equal(P(9, 0x16).format(0x28), '-24 semitones');
  assert.equal(P(9, 0x17).format(0xf8), '+12.0 Hz');
  assert.equal(P(9, 0x1c).format(0), 'RANDOM');
  assert.equal(P(9, 0x39).options[5][1], 'TRIANGLE');
  assert.equal(P(9, 0x30).format(0x72), '+50');
  const tune = T.sysParams.find((p) => p.key === 'tune');
  assert.equal(tune.format(0x7e8), '+100.0 cent');
  assert.equal(tune.format(0x18), '-100.0 cent');
  const d = SM.partsDefaults();
  const ctx = { deviceId: 0x10 };
  const p = P(0xa, 0x19);
  writeParam(d, p, 90);
  assert.deepEqual(obj('parts').sendParam(p, 90, d, ctx), dt1([0, 3], 0x10, [0, 0x40, 0x1a, 0x19], [90]));
  writeParam(d, P(0xa, 0x00), 0x4105);
  assert.deepEqual(obj('parts').sendParam(P(0xa, 0x00), 0x4105, d, ctx), dt1([0, 3], 0x10, [0, 0x40, 0x1a, 0x00], [0x41, 5]), 'the two tone bytes together');
  assert.equal(P(0xa, 0x00).options.find(([v]) => v === 0x4105)[1], '01-28 8DV Saw 1', 'CC#0 65, PC 6: the Tone List bank 01 number 28');
  // a rhythm part lists the rhythm sets (the program number picks the set)
  assert.equal(P(9, 0x00).dynamic(d).options.find(([v]) => v === 0x4000)[1], '01 TR909 Set (909)');
  assert.ok(P(0xa, 0x00).dynamic(Uint8Array.from(d).fill(0x7f, 0xa * 256, 0xa * 256 + 2)).options.some(([v, l]) => v === 0x7f7f && l === 'CC#0 127 / PC 128'), 'a value off the list is kept');
  const sd = SM.systemDefaults();
  assert.deepEqual(obj('system').sendParam(tune, 0x400, sd, ctx), dt1([0, 3], 0x10, [0, 0x40, 0, 0], [0, 4, 0, 0]));
  assert.equal(new Set(T.partParams.map((x) => x.key)).size, T.partParams.length, 'unique keys');
  // tone, channel, mono/poly, assign, rhythm, key shift, offset fine, 8 level / pan / range / sends, CC1 / CC2, Rx. bank select,
  // 16 Rx switches, 8 tone modify, LFO wave, 12 scale tunings, 6 controllers x 11; read only: the map bits, the six
  // controller bytes without an address
  assert.equal(T.partParams.length, 16 * (7 + 8 + 2 + 1 + 16 + 8 + 1 + 12 + 66 + 7), 'every part address (the tone as one list)');
  assert.equal(T.partParams.filter((x) => x.readOnly).length, 16 * 7);
  assert.ok(T.partParams.filter((x) => x.readOnly).every((x) => !x.addr && x.group === 'Not used by the MC-303'));
});

async function connect(sim) {
  const sent = [];
  const client = {
    async request(bytes, opts) {
      sent.push(bytes);
      const replies = sim.handle(Uint8Array.from(bytes)) || [];
      for (const r of replies) opts.collect?.(null, Uint8Array.from(r));
      if (!replies.length) throw new Error('timeout');
      return {};
    },
  };
  const g = { client, objectData: {}, loadedKeys: new Set() };
  return { api: { g, ctx: { deviceId: 0x10 }, send: (m) => sim.handle(Uint8Array.from(m)), setBusy: () => {} }, sent };
}

test('simulator: system by single reads, parts from the 48 bulk, drums from the 49 bulk', async () => {
  const sim = mc303Simulator();
  const { api } = await connect(sim);
  // change some values in the simulated unit by DT1, then read them through the editor's own reads
  sim.handle(Uint8Array.from(dt1([0, 3], 0x10, [0, 0x40, 0x01, 0x33], [0x41])));
  sim.handle(Uint8Array.from(dt1([0, 3], 0x10, [0, 0x40, 0x18, 0x15], [2])));
  sim.handle(Uint8Array.from(dt1([0, 3], 0x10, [0, 0x40, 0x2c, 0x44], [0x55])));
  sim.handle(Uint8Array.from(dt1([0, 3], 0x10, [0, 0x41, 0x12, 0x24], [0x11])));
  sim.handle(Uint8Array.from(dt1([0, 3], 0x10, [0, 0x41, 0x14, 0x24], [0x22])));
  const sys = await T.readSystem(api);
  assert.equal(readParam(sys, T.sysParams.find((p) => p.key === 'revLevel')), 0x41);
  const parts = await T.readParts(api);
  assert.equal(readParam(parts, P(8, 0x15)), 2);
  assert.equal(readParam(parts, P(0xc, 0x44, true)), 0x55);
  assert.equal(readParam(parts, P(9, 0x15)), 1, 'part R plays MAP1');
  const drums = await T.readDrums(api);
  assert.equal(drums[SM.drumOffset(1, 1, 0x24)], 0x11, 'level from the bulk (read from 49 m2 00)');
  assert.equal(drums[SM.drumOffset(1, 3, 0x24)], 0x22, 'pan from the bulk');
  assert.equal(paramSizeAt(addrToInt([0, 0x40, 0x19, 0x37])), 1);
  assert.equal(paramSizeAt(addrToInt([0, 0x40, 0x01, 0x37])), 0, 'no parameter at 40 01 37');
});

test('sending the parts as the 48 bulk gives the same parameters back', async () => {
  const a = mc303Simulator(), b = mc303Simulator();
  const { api } = await connect(a);
  a.handle(Uint8Array.from(dt1([0, 3], 0x10, [0, 0x40, 0x1d, 0x19], [33])));
  a.handle(Uint8Array.from(dt1([0, 3], 0x10, [0, 0x40, 0x13, 0x0d], [0])));
  const parts = await T.readParts(api);
  for (const m of T.partsMessages(parts, 0x10)) b.handle(Uint8Array.from(m));
  const { api: api2 } = await connect(b);
  assert.deepEqual(await T.readParts(api2), parts);
  assert.equal(T.partsMessages(parts, 0x10).length, 32, 'two packets a part');
});

test('.syx files and the library split', () => {
  const parts = SM.partsDefaults();
  writeParam(parts, P(0xb, 0x22), 77);
  const syx = obj('parts').toSyx(parts, { deviceId: 0x10 });
  const msgs = [];
  for (let i = 0; i < syx.length;) { const j = syx.indexOf(0xf7, i); msgs.push(Uint8Array.from(syx.slice(i, j + 1))); i = j + 1; }
  assert.equal(readParam(T.fromSyxParts(msgs), P(0xb, 0x22)), 77);
  const items = T.libraryItems([...msgs, Uint8Array.from(dt1([0, 3], 0x10, [0, 0x40, 1, 0x33], [64])), Uint8Array.from(rq1([0, 3], 0x10, [0, 0x48, 0, 0], 10))]);
  assert.deepEqual(items.map((i) => i.object), ['parts', 'system', null]);
  const drums = SM.drumsDefaults();
  drums[SM.drumOffset(0, 2, 40)] = 5;
  const dm = T.drumMessages(drums, 0x10, [0]);
  assert.equal(T.fromSyxDrums(dm)[SM.drumOffset(0, 2, 40)], 5);
});

test('translators: parts and drum maps to the common model and back', () => {
  const parts = SM.partsDefaults();
  writeParam(parts, P(0xa, 0x19), 50);
  const c = obj('parts').toCommon(parts);
  assert.equal(c.kind, 'performance');
  assert.equal(c.parts[0].rhythm, true, 'part R first');
  assert.equal(c.parts[2].level, 50 / 127);
  const back = obj('parts').fromCommon(c, SM.partsDefaults());
  assert.deepEqual(back.data, parts, 'same family: every byte');
  const other = obj('parts').fromCommon({ kind: 'performance', parts: [{ channel: 3, level: 0.5, transpose: 30 }, { rhythm: true, channel: 9 }] }, SM.partsDefaults());
  assert.equal(readParam(other.data, P(8, 0x02)), 3, 'the first melodic part goes to part 1');
  assert.equal(readParam(other.data, P(8, 0x16)), 64 + 24);
  assert.ok(other.report.approximated.some((x) => /key shift/.test(x)));
  const d = SM.drumsDefaults();
  d[SM.drumOffset(0, 0, 36)] = 40;
  const dc = obj('drums').toCommon(d);
  assert.equal(dc.notes.find((n) => n.note === 36).coarse, 4);
  const db = obj('drums').fromCommon({ kind: 'rhythm', notes: [{ note: 38, coarse: -2, level: 1, wave: 'x' }] }, SM.drumsDefaults());
  assert.equal(db.data[SM.drumOffset(0, 0, 38)], 36);
  assert.ok(db.report.dropped.length);
});

test('the parts object has a MIDI channels page and a mixer in part order', () => {
  const m = obj('parts').multi;
  assert.equal(m.count, 16);
  assert.equal(m.partLabel(0), 'Part R');
  assert.equal(m.partLabel(1), 'Part 1');
  assert.equal(m.partLabel(8), 'RPS part 1');
  assert.equal(def.groove.mixer, 'parts');
  for (const col of m.columns) for (let i = 0; i < 16; i++) assert.ok(col.params.every((l) => obj('parts').params.some((p) => p.section === m.section(i) && p.label === l)), `${col.label} ${i}`);
});

test('tone list, rhythm sets and preset patterns from the manual, checked against the OS', async () => {
  const L = await import('../js/devices/defs/roland-mc303-lists.js');
  // prog103.bin 064000h: the first tone index of each program number (0FFFFh: no tone); each tone's place in this
  // table (first index + CC#0 - 64) must be its place in the Tone List
  const NONE = 0xffff;
  const OS = [0, 4, 14, 17, 19, 26, 30, 33, 35, 42, 48, 49, 56, 64, 72, 74, 75, 77, 79, 82, 83, 84, 88, 92, 99, 105, 111, 121, 125, 127, 132, 135, 137, 138, 139, 150, 158, 167, 171, 175, 177, 179, 183, 185, 188, 190, 192, 193, 195, 196, 197, 198, 200, 204, 206, 210, 212, 220, 222, 226, NONE, 231, 234, 237, 239, 240, 250, 253, 256, 257, 261, 262, 264, 265, NONE, 266, 273, 283, 287, 290, 292, 295, 301, 303, 306, 311, 316, 322, 326, 332, 334, 336, 338, 339, 341, 342, 347, 350, 352, 354, 357, 359, 361, 362, 364, 367, 368, 371, 375, 376, 384, 395, 397, 399, 400, 401, 402, 405, 409, 413, 419, 426, 429, NONE, 435, NONE, 441, NONE];
  assert.equal(L.TONES.length, 448);
  L.TONES.forEach((t, i) => assert.equal(OS[t.pc - 1] + t.cc0 - 64, i, `${t.name} ${t.pc}/${t.cc0}`));
  assert.equal(L.TONES.filter((t) => t.pc === 128).length, 0);
  assert.equal(L.toneLabel(L.toneAt(64, 0)), '01-01 Lead TB 1');
  assert.equal(L.toneLabel(L.toneAt(66, 88)), '20-13 Hi Conga Open');
  assert.equal(L.toneAt(67, 88).name, 'Lo Conga Mute', 'the manual misprints it as Hi Conga Mute; the OS names the record LoCongaMute');
  // 12 rhythm sets, notes 11-118 each, the display texts the OS draws
  assert.deepEqual(L.RHYTHM_SETS.map((s) => s.text), ['909', '808', 'C78', 'JA2', 'br5', 'JGL', 'HU5', 'tC1', 'tC2', 'tC3', 'Abt', 'HiP']);
  for (const m of L.RHYTHM_MAPS) assert.deepEqual([m.length, m[0].note, m.at(-1).note], [108, 11, 118]);
  assert.equal(L.RHYTHM_MAPS[0].find((x) => x.note === 36).sound, '909 BD 1');
  assert.equal(L.RHYTHM_MAPS[4].find((x) => x.note === 38).sound, 'Brush Tap');
  assert.equal(L.rhythmSetOf(24).name, 'Jazz Set');
  // the data ROM's directory: PTBD holds 133 pattern pointers, RPBD 211 phrase pointers
  assert.equal(L.PRESETS.length, 344);
  assert.equal(L.PRESETS.filter((p) => p.kind === 'pattern').length, 133);
  assert.equal(L.presetLabel(L.PRESETS[132]), 'C-33 Samba Pattern');
  assert.equal(L.presetLabel(L.PRESETS.at(-1)), 'i-11 Trip Hop Sound Effects');
});

test('complete dump: sound module, drum maps (stored in the order the unit takes), the sequencer; the sound module sent back after', async () => {
  const labels = def.fullDump.map((s) => s.label);
  assert.equal(def.fullDump.length, 3 + 7, 'no level steps: the 49 bulk from 49 m2 00 holds the levels');
  assert.deepEqual(def.fullDump[1].bytes({ deviceId: 0x10 }), rq1([0, 3], 0x10, [0, 0x49, 0x02, 0], 0x700));
  assert.deepEqual(T.SEQ_REQUESTS.map((s) => s.label), ['Variation setup', 'RPS sets', 'Pattern sets', 'Song setup', 'Pattern setup', 'Songs', 'User patterns']);
  assert.ok(labels.indexOf('Pattern setup') > labels.indexOf('Sound module: system and parts (bulk)'));
  const ctx = { deviceId: 0x10 };
  assert.deepEqual(T.SEQ_REQUESTS[6].bytes(ctx), [0xf0, 0x41, 0x10, 0, 3, 0x11, 0x40, 0, 0, 0, 0x31, 0x7f, 0x7f, 0x7f, checksumOf([0x40, 0, 0, 0, 0x31, 0x7f, 0x7f, 0x7f]), 0xf7]);
  assert.ok(T.SEQ_REQUESTS[6].accept(Uint8Array.from(dt1([0, 3], 0x10, [0x71, 0, 0, 0], [1]))));
  // after the dump: the 48 bulk as the dump read it, each message as it came
  const sim = mc303Simulator();
  sim.handle(Uint8Array.from(dt1([0, 3], 0x10, [0, 0x41, 0x12, 0x24], [0x11])));
  sim.handle(Uint8Array.from(dt1([0, 3], 0x10, [0, 0x41, 0x11, 0x24], [0x30])));
  const bulk = sim.handle(Uint8Array.from(rq1([0, 3], 0x10, [0, 0x48, 0, 0], addrToInt([0, 0, 0x1d, 0x10])))).map((m) => Uint8Array.from(m));
  const drum = sim.handle(Uint8Array.from(rq1([0, 3], 0x10, [0, 0x49, 0x12, 0], 0x700))).map((m) => Uint8Array.from(m));
  const results = [{ label: def.fullDump[0].label, messages: bulk }, { label: def.fullDump[2].label, messages: drum, count: drum.length, step: def.fullDump[2] },
    { label: 'Pattern setup', messages: [Uint8Array.of(0xf0, 0xf7)] }];
  const sent = [];
  await T.afterFullDump({ results, send: (m) => sent.push(m) });
  assert.equal(sent.length, bulk.length);
  assert.deepEqual(sent[5], bulk[5]);
  // the MAP2 bulk now in the order the unit takes: sent to another unit, the same drum map
  assert.equal(results[1].messages.length, 15);
  const b = mc303Simulator();
  for (const m of results[1].messages) b.handle(m);
  assert.equal(b.mem.get(addrToInt([0, 0x41, 0x12, 0x24])), 0x11);
  assert.equal(b.mem.get(addrToInt([0, 0x41, 0x11, 0x24])), 0x30);
  assert.equal(T.fromSyxDrums(results[1].messages)[SM.drumOffset(1, 1, 0x24)], 0x11);
  assert.deepEqual(T.libraryItems(results[1].messages).map((i) => i.object), ['drums']);
});

function checksumOf(body) { return (128 - (body.reduce((a, b) => a + b, 0) % 128)) % 128; }

test('drum grid rows: the rhythm set part R plays, from the Rhythm Set List', () => {
  const parts = SM.partsDefaults();
  parts[9 * 256 + 1] = 32; // PC 33: the Jungle Set
  const kit = def.groove.kits(null, { g: { objectData: { parts } } });
  assert.equal(kit.label, 'Jungle Set (JGL)');
  assert.deepEqual(kit.map.find((m) => m.note === 12), { note: 12, sound: 'Bamboo Stk.', label: 'Bamboo Stk.', group: 'SD' });
  assert.equal(T.kitMap(2).map.find((m) => m.note === 36).sound, '808 BD 2');
});

test('pattern events (the OS / data ROM format): to the groove model and back, byte for byte', async () => {
  const PT = await import('../js/devices/defs/roland-mc303-pattern.js');
  // a bar: R kick + closed hat on 1, a ghost snare, part 1 a bass note a tick late, a CC 10 on part 2, a knob on part 3,
  // a 300-tick gap (an 80h step), the end
  const ev = [
    [0, 36, 9, 0, 0x7f, 0x7f, 4, 0], [1, 42, 9, 0, 0x50, 0x50, 4, 0], [0, 33, 0, 0, 0x6b, 0x59, 0x16, 0], [23, 38, 9, 0, 0x2d, 0x2d, 4, 0],
    [0, 0x9b, 1, 0, 0xb1, 10, 0x40, 0], [0, 0xfa, 2, 0, 3, 0, 0, 0x43], [255, 46, 9, 0, 100, 100, 0x2c, 0x01], [45, 0x80, 0, 0, 0, 0, 0, 0],
    [0, 0x8f, 0, 0, 0, 0, 0, 0],
  ];
  const bytes = Uint8Array.from(ev.flat());
  const { events, length, ended } = PT.decodeEvents(bytes);
  assert.ok(ended);
  assert.equal(length, 324);
  assert.deepEqual(events[2], { part: '1', tick: 1, note: 33, vel: 0x6b, offVel: 0x59, gate: 0x16 });
  assert.deepEqual(events[4], { part: '2', tick: 24, ctl: 10, value: 0x40, status: 0xb1 });
  assert.deepEqual(events[5], { part: '3', tick: 24, ctl: 'knob3', value: 0x43 });
  assert.equal(events[6].gate, 300);
  assert.deepEqual(Array.from(PT.encodeEvents(events, length)), Array.from(bytes));
  assert.deepEqual(Array.from(PT.encodeEvents([], 384)), [255, 0x80, 0, 0, 0, 0, 0, 0, 129, 0x80, 0, 0, 0, 0, 0, 0, 0, 0x8f, 0, 0, 0, 0, 0, 0]);
});
