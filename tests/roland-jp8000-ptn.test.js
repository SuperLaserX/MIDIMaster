// WinJPLib .ptn files (RPS patterns) read by the JP-8000 definition: the file layout, the messages
// each pattern becomes, and the Branch Library grouping of a pattern with its loop length.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { parseDt1, addrToInt, dt1 } from '../js/core/midi/roland.js';
import { readWinJpLib, checkPatternData } from '../js/devices/defs/roland-jp-common.js';
import def, { _test as T } from '../js/devices/defs/roland-jp8000.js';

const pack = (events) => packEvents(events);
function packEvents(events) {
  const out = [];
  for (const e of events) { let f = 0; e.forEach((b, k) => { if (b & 0x80) f |= 1 << k; }); out.push(f, ...e.map((b) => b & 0x7f)); }
  return out;
}
/** A .ptn file from [{loop, data}] (48 blocks; missing ones empty). */
function ptn(blocks) {
  const head = Buffer.alloc(128);
  head.write('JP-8000 PATTERN         0001', 0, 'latin1');
  const parts = [head];
  for (let n = 0; n < 48; n++) {
    const b = blocks[n] || { loop: 4, data: [] };
    const h = Buffer.alloc(6);
    h[0] = b.loop; h[1] = 1; h.writeUInt32LE(b.data.length, 2);
    parts.push(h, Buffer.from(b.data));
  }
  return new Uint8Array(Buffer.concat(parts));
}
// a recorded pattern (start time in byte 1, an erased note first) and a factory-style one (filler event)
const recorded = pack([[0, 0x34, 0x80, 0x20, 0x81, 0xe2], [96, 0, 0x3c, 100, 0, 12], [96, 96, 0x40, 90, 0, 12], [192, 192, 0x43, 80, 0, 24]]);
const factory = pack([[48, 0, 0x30, 100, 0, 6], [144, 0, 0x37, 100, 0, 6], [192, 0, 0x80, 0x16, 0, 0]]);

test('JP-8000 .ptn: 48 blocks of loop length, flag, length and the packed events', () => {
  const f = readWinJpLib(ptn({ 0: { loop: 4, data: recorded }, 5: { loop: 2, data: factory }, 7: { loop: 1, data: recorded.slice(0, 19) } }));
  assert.equal(f.kind, 'pattern');
  assert.equal(f.records.length, 48);
  assert.deepEqual([f.records[0].loop, f.records[0].flag, f.records[0].ticks, f.records[0].damaged], [4, 1, 384, false]);
  assert.deepEqual([f.records[5].loop, f.records[5].ticks, f.records[5].damaged], [2, 384, false]);
  assert.equal(f.records[7].damaged, true, 'bytes missing');
  assert.equal(f.records[1].data.length, 0);
  assert.deepEqual(checkPatternData(Uint8Array.from([0x40, 0, 0, 0, 0, 0, 0])).damaged, true, 'flag byte with bit 6');
});

test('JP-8000 .ptn: each pattern becomes its DT1 messages and its loop length, one Branch Library item', () => {
  const items = def.readFile('sets/GRAB_BAG.PTN', ptn({ 0: { loop: 4, data: recorded }, 47: { loop: 1, data: factory } }));
  assert.deepEqual(items.map((i) => [i.label, i.name]), [['RPS pattern C#2', 'GRAB_BAG RPS C#2'], ['RPS pattern C6', 'GRAB_BAG RPS C6']]);
  const msgs = items[0].msgs.map((m) => parseDt1(m, T.MODEL));
  assert.ok(msgs.every((p) => p?.ok));
  assert.deepEqual(msgs[0].addr, [8, 0, 0, 0]);
  assert.deepEqual(Array.from(msgs[0].data), recorded, 'the events as the file holds them');
  assert.deepEqual([addrToInt(msgs.at(-1).addr), Array.from(msgs.at(-1).data)], [T.patternLoopAddr(0), [4]]);
  assert.deepEqual(Array.from(parseDt1(items[1].msgs.at(-1), T.MODEL).data), [1]);
  const lib = T.libraryItems(items.flatMap((i) => i.msgs));
  assert.deepEqual(lib.map((i) => [i.key, i.label, i.msgs.length]), [['ptn0', 'RPS pattern C#2', 2], ['ptn47', 'RPS pattern C6', 2]]);
  // a system dump of the loop lengths stays with the system
  assert.equal(T.libraryItems([Uint8Array.from(dt1(T.MODEL, 0x10, [0, 0, 0x10, 0], [4, 4]))])[0].key, 'sys');
  const tl = T.patternTimeline(Uint8Array.from(recorded));
  assert.deepEqual([tl.total, tl.notes.map((n) => n.tick)], [384, [0, 96, 192]]);
});

const USER = 'D:/midi/jp8080/AlanM/winjplib/winjplib/GRAB_BAG.PTN';
test('JP-8000 .ptn: the user\'s GRAB_BAG.PTN (when present)', { skip: !fs.existsSync(USER) }, () => {
  const f = readWinJpLib(new Uint8Array(fs.readFileSync(USER)));
  assert.equal(f.records.length, 48);
  assert.deepEqual(f.records.map((r) => r.loop).slice(9), [2, 2, 4, 2, 4, 4, 4, 4, 2, 2, 2, 2, 2, 2, 2, 4, 4, 4, 4, 4, 2, 2, 2, 2, 4, 4, 1, 2, 1, 2, 1, 2, 3, 1, 2, 2, 2, 2, 1], 'factory loop lengths D#3-C6');
  assert.deepEqual(f.records.flatMap((r, n) => (r.damaged ? [n] : [])), [19], 'G#3 lost 14 bytes');
  assert.ok(f.records.every((r) => r.damaged || r.ticks === 384));
  const items = def.readFile(USER, new Uint8Array(fs.readFileSync(USER)));
  assert.equal(items.length, 48);
  assert.equal(items[19].name, 'GRAB_BAG RPS G#3 (damaged in the file)');
});
