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
  for (let b = 0; b < 16; b++) assert.deepEqual(SM.partFromBulk(SM.partToBulk(all.subarray(b * 256, b * 256 + 256))).filter((_, i) => i !== 0x24), all.subarray(b * 256, b * 256 + 256).filter((_, i) => i !== 0x24));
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
  writeParam(d, P(0xa, 0x00), 0x41);
  writeParam(d, P(0xa, 0x01), 5);
  assert.deepEqual(obj('parts').sendParam(P(0xa, 0x01), 5, d, ctx), dt1([0, 3], 0x10, [0, 0x40, 0x1a, 0x00], [0x41, 5]), 'the two tone bytes together');
  assert.equal(P(0xa, 0x01).format(5), '6');
  const sd = SM.systemDefaults();
  assert.deepEqual(obj('system').sendParam(tune, 0x400, sd, ctx), dt1([0, 3], 0x10, [0, 0x40, 0, 0], [0, 4, 0, 0]));
  assert.equal(new Set(T.partParams.map((x) => x.key)).size, T.partParams.length, 'unique keys');
  // tone, channel, mono/poly, assign, rhythm, key shift, offset fine, 8 level / pan / range / sends, CC1 / CC2, Rx. bank select,
  // 16 Rx switches, 8 tone modify, LFO wave, 12 scale tunings, 6 controllers x 11
  assert.equal(T.partParams.length, 16 * (8 + 8 + 2 + 1 + 16 + 8 + 1 + 12 + 66), 'every part address (the tone as two numbers)');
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

test('simulator: system by single reads, parts from the 48 bulk, drums from the 49 bulk plus levels', async () => {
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
  assert.equal(drums[SM.drumOffset(1, 1, 0x24)], 0x11, 'level by RQ1');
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
