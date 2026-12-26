// The Roland SH-32 editor against the unit's own OS 1.06: its SysEx writer and reader run in tools/roland/fantom/sh32.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeParam } from '../js/core/model/memmap.js';
import { parseDt1, addrToInt, intToAddr, rq1 } from '../js/core/midi/roland.js';
import { headerCheck } from './helpers/roland-header-check.js';
import def from '../js/devices/defs/roland-sh32.js';
import * as fw from '../js/devices/defs/roland-sh32-fw.js';

const tool = await import('../tools/roland/fantom/sh32.mjs').catch(() => null);
const opts = { skip: tool?.haveSh32() ? false : 'needs re/roland/fantom/sh32.bin' };
const T = def._test, ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
const obj = (k) => def.objects.find((o) => o.key === k), MEMORIES = Object.keys(T.USER);

// scratch RAM of the test, and the OS's routines
const [WRITER, READER, PARAMS, DATA, STACK] = [0x1e00000, 0x1e01000, 0x1e02000, 0x1e03000, 0x1f00000];
const OS = { init: 0xd404fc, writer: 0xe01e9c, write: 0xe01ea4, reader: 0xe026a8, readerTable: 0xe236cc, read: 0xe026ce, parts: 0x102c678 };
let unit = null;
function boot() {
  if (unit) return unit;
  const m = new tool.Sh32Machine();
  try { m.call(OS.init, [], 2e6); } catch { /* its start goes on into hardware that is not there */ }
  m.cpu.r[15] = STACK; m.steps0 = 0;
  m.call(OS.writer, [WRITER]); m.call(OS.reader, [READER]); m.w32(READER + 12, OS.readerTable);
  let out = [];
  for (const a of [0x22f4, 0x21dc]) m.kernel[a] = (_q, _b, c) => { const p = m.r32(c), o = []; for (let i = 0; i < 400; i++) { const x = m.r8(p + i); o.push(x); if (x === 0xf7) break; } out.push(Uint8Array.from(o.slice(4))); return 0; };
  unit = {
    m,
    send(raw) { const p = parseDt1(Uint8Array.from(raw), T.MODEL); assert.ok(p?.ok); m.w32(PARAMS, addrToInt(p.addr)); m.w32(PARAMS + 4, DATA); m.w32(PARAMS + 8, p.data.length); m.put(DATA, Uint8Array.from(p.data)); m.call(OS.write, [WRITER, PARAMS, 0x10], 3e6); },
    /** One message as it comes in at MIDI IN; then the timer that goes on with a request. */
    whole(raw) { out = []; m.w8(0x105d1e8, 0x10); m.w32(DATA, raw.length); m.put(DATA + 4, Uint8Array.from(raw)); m.call(0xdfc4f8, [0x1028078, DATA], 4e7); for (let n = 0; n < 50 && (m.call(0xe03ee6, [0x10280b8], 4e7) | 0) > 0; n++); return out; },
    ask(raw) { out = []; m.w32(PARAMS, addrToInt(Array.from(raw.slice(6, 10)))); m.w32(PARAMS + 4, addrToInt(Array.from(raw.slice(10, 14)))); m.call(OS.read, [READER, PARAMS, 0x10], 4e7); return out; },
  };
  return unit;
}
const stored = (u, o, i) => { const [at, step] = T.USER[o.key]; return o.fromSyx(u.ask(rq1(T.MODEL, 0x10, intToAddr(at + i * step), step))); };
const store = (u, o, i, d) => { for (const m of T.writeParts(T.BUILT[o.key], d, 0x10, T.userAddress(o.key, i))) u.send(m); return stored(u, o, i); };
/** The rows of a memory with the place of each in the object. */
const rowsOf = (o) => T.BUILT[o.key].parts.flatMap((part) => (fw.ROWS[part.row] ?? Array.from({ length: 128 }, (_, n) => ['Note', n, 1, 0, 1])).map((row) => ({ row, at: part.offset + row[1], n: row[2] })));
const putRow = (d, { at, n }, v) => { for (let i = 0; i < n; i++) d[at + i] = n > 1 ? (v >> (4 * (n - 1 - i))) & 15 : v; };

test('the OS stores what Store sends, for every kind of memory, and answers the requests of a dump with the same bytes', opts, () => {
  const u = boot();
  for (const key of MEMORIES) {
    const o = obj(key), last = T.USER[key][2] - 1;
    for (const i of [0, last]) assert.deepEqual([...store(u, o, i, o.init())], [...o.init()], `${key} ${i}`);
    const step = def.fullDump.filter((s) => s.bytes)[MEMORIES.slice(0, MEMORIES.indexOf(key)).reduce((n, k) => n + T.USER[k][2], last)], items = def.libraryItems(u.ask(Uint8Array.from(step.bytes(ctx))));
    assert.deepEqual(items.map((x) => [x.object, x.key]), [[key, `user ${key} ${last}`]]);
    assert.deepEqual([...o.fromSyx(items[0].msgs)], [...o.init()]);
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
    // the OS keeps a setting in as many bits as it needs: 0 or 127 does not fit where its middle is 64 or it has fewer than 7 bits
    const signed = (r) => r.n === 1 && r.row[6]?.[3] === 1 && r.row[6][0] < 0 && r.row[6][0] > -200 && r.row[4] - r.row[3] < 63;
    for (const r of rows.filter((x) => signed(x) || /keyfollow/i.test(x.row[0]))) {
      const d = o.init(); putRow(d, r, 127);
      assert.equal(store(u, o, 1, d)[r.at], 64, `${key} ${r.row[0]}`); assert.equal(r.row[5], 64); firsts++;
      if (firsts > 40) break;
    }
  }
  assert.ok(checked > 5000 && firsts > 7, `${checked} ${firsts}`);
});

test('every effect type with its first and its highest values is stored as sent', opts, () => {
  const u = boot(), o = obj('patch');
  let n = 0;
  for (const [kind, group] of [['ins', 'INS-FX'], ['rev', 'REV/DELAY']]) {
    const type = o.params.find((p) => p.group === group && p.label === 'Type');
    for (const [t] of T.FX[kind].rows.entries()) {
      const d = o.init();
      writeParam(d, type, t); type.after(d, t);
      assert.deepEqual([...store(u, o, 2, d)], [...d]);
      for (const p of o.params) if (p.group === group && p.fxParam !== undefined) { const q = p.dynamic(d, ctx); if (!q.hidden) { writeParam(d, p, q.max); n++; } }
      assert.deepEqual([...store(u, o, 2, d)], [...d], `${kind} ${t}`);
    }
  }
  assert.ok(n > 170, n);
});

test('the sounds of patch mode and of the parts, the performance and the system are read at the addresses the pages use', opts, () => {
  const u = boot(), { m } = u, target = { ...T.target };
  const place = (i, kind) => { m.w8(OS.parts + 20 * i, kind === 'rhythm' ? 2 : 1); m.w32(OS.parts + 20 * i + 4, 0x1e08000 + i * 0x400); m.w32(OS.parts + 20 * i + 12, 0x1e0a000 + i * 0x1000); };
  const sizes = (o) => T.BUILT[o.key].parts.map((p) => [T.BUILT[o.key].rebase(p.address), p.size]);
  for (const [key, places] of [['patch', ['0', '1', '2', '3', 'patch']], ['rhythm', ['3', 'patch']]]) {
    for (const p of places) {
      T.target[key] = p; place(p === 'patch' ? 4 : Number(p), key);
      for (const [a, n] of sizes(obj(key))) { const r = u.ask(rq1(T.MODEL, 0x10, intToAddr(a), n)).map((x) => parseDt1(x, T.MODEL)); assert.deepEqual(r.map((x) => [addrToInt(x.addr), x.data.length]), [[a, n]], `${key} ${p}`); }
    }
  }
  Object.assign(T.target, target);
  for (const key of ['performance', 'system', 'arp', 'beat', 'chord']) for (const style of ['patch', 'perform']) { T.target.style = style; for (const [a, n] of sizes(obj(key))) assert.equal(u.ask(rq1(T.MODEL, 0x10, intToAddr(a), n)).reduce((s, x) => s + parseDt1(x, T.MODEL).data.length, 0), n, `${key} ${style}`); }
  Object.assign(T.target, target);
});

test('a whole message with a wrong header changes nothing and gets no answer (the OS does not look at the sum)', opts, async () => {
  const u = boot();
  for (const key of ['performance']) await headerCheck({ model: T.MODEL, obj: obj(key), send: u.whole, ctx, lax: ['a request with a wrong checksum', 'a write with a wrong checksum'] });
});
