// The Roland JUNO-D editor against the unit's own OS 1.04: its SysEx writer and reader run in tools/roland/fantom/sh32.mjs. The routine that
// packs a parameter into MIDI bytes lies in the internal ROM, outside the update; the SH-32's own copy of it is used (see that file).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeParam } from '../js/core/model/memmap.js';
import { parseDt1, addrToInt, intToAddr, rq1 } from '../js/core/midi/roland.js';
import { headerCheck } from './helpers/roland-header-check.js';
import def from '../js/devices/defs/roland-junod.js';
import * as fw from '../js/devices/defs/roland-junod-fw.js';

const tool = await import('../tools/roland/fantom/sh32.mjs').catch(() => null);
const opts = { skip: tool?.haveJunoD?.() && tool.haveSh32() ? false : 'needs re/roland/fantom/jd.bin and sh32.bin' };
const T = def._test, ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
const obj = (k) => def.objects.find((o) => o.key === k), MEMORIES = Object.keys(T.USER), STEP = 0x4000;

// scratch RAM of the test, and the OS's routines
const [WRITER, READER, PARAMS, DATA] = [0x1e00000, 0x1e01000, 0x1e02000, 0x1e03000];
const OS = { writerTable: 0xec2654, write: 0xe78800, readerTable: 0xec2794, read: 0xe7957c, send: 0xe12768, deviceId: 0x1066b05, protect: 0x1066b0a };
let unit = null;
function boot() {
  if (unit) return unit;
  const m = new tool.JunoDMachine();
  let out = [];
  m.w8(OS.deviceId, 0x10); m.w32(WRITER + 12, OS.writerTable); m.w32(READER + 12, OS.readerTable);
  m.hooks.set(OS.send, () => { const b = m.bytes(m.r32(m.cpu.r[6]), 420), i = b.indexOf(0xf0); out.push(Uint8Array.from(b.slice(i, b.indexOf(0xf7, i) + 1))); m.cpu.r[0] = 0; });
  unit = {
    m,
    send(raw) { const p = parseDt1(Uint8Array.from(raw), T.MODEL); assert.ok(p?.ok); m.w32(PARAMS, addrToInt(p.addr)); m.w32(PARAMS + 4, DATA); m.w32(PARAMS + 8, p.data.length); m.put(DATA, Uint8Array.from(p.data)); m.call(OS.write, [WRITER, PARAMS], 3e6); },
    /** One message as it comes in at MIDI IN; then the timer that goes on with a request. */
    whole(raw) { out = []; m.w32(DATA, raw.length); m.put(DATA + 4, Uint8Array.from(raw)); m.call(0xe66336, [0x103e54c, DATA], 4e7); for (let n = 0; n < 50 && (m.call(0xe6be4a, [0x103e56c], 4e7) | 0) > 0; n++); return out; },
    ask(raw) { out = []; m.w32(PARAMS, addrToInt(Array.from(raw.slice(6, 10)))); m.w32(PARAMS + 4, addrToInt(Array.from(raw.slice(10, 14)))); m.call(OS.read, [READER, PARAMS], 4e7); return out; },
  };
  return unit;
}
const stored = (u, o, i) => o.fromSyx(u.ask(rq1(T.MODEL, 0x10, intToAddr(T.userAddress(o.key, i)), STEP)));
const store = (u, o, i, d) => { for (const m of T.writeParts(T.BUILT[o.key], d, 0x10, T.userAddress(o.key, i))) u.send(m); return stored(u, o, i); };
/** The rows of an object with the place of each in its data. */
const rowsOf = (o) => T.BUILT[o.key].parts.flatMap((part) => (fw.ROWS[part.row] ?? []).map((row) => ({ row, at: part.offset + row[1], n: row[2] })));
const putRow = (d, { at, n }, v) => { for (let i = 0; i < n; i++) d[at + i] = n > 1 ? (v >> (4 * (n - 1 - i))) & 15 : v; };

test('the OS stores what Store sends, names too, for every kind of memory, and answers a dump with the same bytes', opts, () => {
  const u = boot();
  for (const key of MEMORIES) {
    const o = obj(key), last = T.USER[key][1] - 1, d = o.init();
    o.setName(d, 'Ab 9~!');
    for (const i of [0, last]) assert.deepEqual([...store(u, o, i, d)], [...d], `${key} ${i}`);
    const step = def.fullDump.filter((s) => s.bytes)[MEMORIES.slice(0, MEMORIES.indexOf(key)).reduce((n, k) => n + T.USER[k][1], last)], items = def.libraryItems(u.ask(Uint8Array.from(step.bytes(ctx))));
    assert.deepEqual(items.map((x) => [x.object, x.key, x.name]), [[key, `user ${key} ${last}`, 'Ab 9~!']]);
    assert.deepEqual([...o.fromSyx(items[0].msgs)], [...d]);
  }
});

test('both ends of every setting are kept as sent; a value the OS has no room for becomes its first value, the one of the table', opts, () => {
  const u = boot();
  let checked = 0, firsts = 0;
  for (const key of MEMORIES) {
    const o = obj(key), rows = rowsOf(o);
    for (const end of [3, 4]) {
      const d = o.init();
      for (const r of rows) putRow(d, r, r.row[end]);
      assert.deepEqual([...store(u, o, 1, d)], [...d], `${key} ${end === 3 ? 'lowest' : 'highest'}`);
      checked += rows.length;
    }
    // the OS keeps a setting in as many bits as it needs; a number that fits in them stays, though the unit has no such setting
    for (const r of rows.filter((x) => x.n === 1 && x.row[4] < 127).slice(0, 60)) {
      const d = o.init(); putRow(d, r, r.row[4] + 1);
      const v = store(u, o, 1, d)[r.at];
      if (v === r.row[4] + 1) continue;
      assert.equal(v, r.row[5], `${key} ${r.row[0]}`); firsts++;
    }
  }
  assert.ok(checked > 1500 && firsts > 30, `${checked} ${firsts}`);
});

test('every multi-effects type with its first and its highest values is stored as sent', opts, () => {
  const u = boot(), o = obj('patch'), type = o.params.find((p) => p.group === 'Multi-effects' && p.label === 'Type');
  let n = 0;
  for (const t of fw.MFX.keys()) {
    const d = o.init();
    writeParam(d, type, t); type.after(d, t);
    assert.deepEqual([...store(u, o, 2, d)], [...d]);
    for (const p of o.params) if (p.fxParam !== undefined) { const q = p.dynamic(d, ctx); if (!q.hidden) { writeParam(d, p, q.max); n++; } }
    assert.deepEqual([...store(u, o, 2, d)], [...d], `type ${t}`);
  }
  assert.ok(n > 380, n);
});

test('the sounds of patch mode and of the parts, the performance, the mode and the system answer at the addresses the pages use', opts, () => {
  const u = boot(), target = { ...T.target };
  const answers = (o) => { for (const p of T.BUILT[o.key].parts) { const a = T.BUILT[o.key].rebase(p.address), r = u.ask(rq1(T.MODEL, 0x10, intToAddr(a), p.size)).map((x) => parseDt1(x, T.MODEL)); assert.deepEqual(r.map((x) => [x.ok, addrToInt(x.addr), x.data.length]), [[true, a, p.size]], `${o.key} ${p.key}`); } };
  for (const [key, kind] of [['patch', 1], ['rhythm', 2]]) { u.m.sounds(kind); for (const p of ['0', '9', '15', 'patch']) { T.target[key] = p; answers(obj(key)); } }
  Object.assign(T.target, target);
  for (const key of ['performance', 'setup', 'system', 'arp', 'chord']) answers(obj(key));
  // the Mode page's bytes and a part's sound are taken as sent
  for (const key of ['setup', 'system']) { const o = obj(key), d = o.init(), rows = rowsOf(o); for (const r of rows) putRow(d, r, r.row[4]); for (const m of T.writeParts(T.BUILT[key], d, 0x10)) u.send(m); assert.deepEqual([...o.fromSyx(u.ask(rq1(T.MODEL, 0x10, intToAddr(T.BUILT[key].parts[0].address), o.size)))], [...d], key); }
});

test('the hidden Exclusive Protect setting of the OS refuses writes to user memories, nothing else changes', opts, () => {
  const u = boot(), o = obj('patch'), d = o.init(), before = stored(u, o, 3);
  o.setName(d, 'Protected'); u.m.w8(OS.protect, 1);
  assert.deepEqual([...store(u, o, 3, d)], [...before]);
  u.m.w8(OS.protect, 0);
  assert.equal(o.name(store(u, o, 3, d)), 'Protected');
});

test('a whole message with a wrong header changes nothing and gets no answer (the OS does not look at the sum)', opts, async () => {
  const u = boot();
  for (const key of ['performance', 'arp', 'system']) if (obj(key)?.params.some((p) => p.max > 100 && !p.options)) await headerCheck({ model: T.MODEL, obj: obj(key), send: u.whole, ctx, lax: ['a request with a wrong checksum', 'a write with a wrong checksum'] });
});
