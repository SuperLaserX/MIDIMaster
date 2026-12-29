// Roland MC-707 and MC-101 (js/devices/defs/roland-mc707*.js, roland-mc101.js): addresses, the damaged addresses of the answers, reading, writing,
// complete dump, tracks. The messages are those that others published from their own units; the last tests use the update's readable files
// (re/, not in the repository) and skip without them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import mc707, { _test as T } from '../js/devices/defs/roland-mc707.js';
import mc101, { _test as U } from '../js/devices/defs/roland-mc101.js';
import { slotAddress, owner, written, piecesOf, PIECE } from '../js/devices/defs/roland-mc707-common.js';
import { addrToInt, dt1, intToAddr, parseDt1, rq1 } from '../js/core/midi/roland.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { nameOf, setName } from '../js/devices/defs/zencore-layout.js';
import { runFullDump } from '../js/devices/generic/fulldump.js';

const bytes = (s) => Uint8Array.from(s.trim().split(/\s+/).map((x) => parseInt(x, 16)));
const hex = (a) => intToAddr(a).map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');
const obj = (def, k) => def.objects.find((o) => o.key === k);
const ctx = { deviceId: 0x10, names: {}, data: {} };
const quick = { pause: 0, timeout: 5 };
/** A client over the simulator; lose(message, n) -> null loses it. */
const clientOn = (S, lose = (m) => m) => { let n = 0; return { asked: [], async request(b, { match }) { this.asked.push(b); for (const x of S.handle(b)) { const m = lose(Uint8Array.from(x), n++); if (m && match({ raw: m }, m)) return; } throw new Error('No reply'); }, async send(b) { S.handle(b); } }; };
const apiOn = (S, lose) => { const client = clientOn(S, lose); return { ctx, client, g: { client, ctx } }; };

test('addresses: those published for both units', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].map((t) => hex(slotAddress('tone', t + 1, 0))), ['30 00 00 00', '30 22 00 00', '30 44 00 00', '30 66 00 00', '31 08 00 00', '31 2A 00 00', '31 4C 00 00', '31 6E 00 00']);
  assert.equal(hex(slotAddress('tone', 2, 15)), '30 40 00 00');
  assert.equal(hex(slotAddress('tone', 0, 1)), '30 42 00 00', 'the tone of track 2 stands behind its 16 clips');
  assert.equal(hex(slotAddress('kit', 1, 0)), '32 10 00 00');
  for (const kind of ['tone', 'kit']) for (let t = 0; t < 8; t++) for (const [bank, i] of [[0, t], [t + 1, 0], [t + 1, 15]]) {
    const a = slotAddress(kind, bank, i);
    assert.deepEqual(owner(a + 200), { kind, base: a, bank, i });
  }
  assert.equal(owner(addrToInt([0x20, 0, 0, 0])), null);
});

test('messages: a published write and request, byte for byte', () => {
  const d = T.Z.tone.init(), p = T.Z.tone.params.find((x) => x.offset === 0x18);
  assert.match(p.label, /Coarse/);
  writeParam(d, p, 2);
  assert.deepEqual(T.Z.change(0x10, T.Z.tone, slotAddress('tone', 0, 1), p, d).map((m) => Uint8Array.from(m)), [bytes('F0 41 10 00 00 00 5D 12 30 42 00 18 42 34 F7')]);
  assert.deepEqual(Uint8Array.from(rq1(U.MODEL, 0x10, [0x32, 0x10, 0, 0], 0x19)), bytes('F0 41 10 00 00 00 5E 11 32 10 00 00 00 00 00 19 25 F7'));
});

test('answers: the published ones are taken for the address asked for, and for no other of another size', () => {
  const real = [
    ['32 10 00 00', 'F0 41 10 00 00 00 5E 12 06 44 00 00 49 4E 49 54 20 4B 49 54 20 20 20 20 20 20 20 20 7A F7', 16],
    ['32 10 01 00', 'F0 41 10 00 00 00 5E 12 06 44 00 00 00 01 00 00 00 40 00 40 00 40 00 40 00 00 00 00 35 F7', 16],
    ['32 11 00 00', 'F0 41 10 00 00 00 5E 12 06 44 40 00 00 04 00 00 00 04 00 00 00 04 00 00 00 00 0C 08 00 03 0E 08 00 07 0D 00 00 0A 00 1F F7', 27],
    ['32 11 24 00', 'F0 41 10 00 00 00 5E 12 06 44 52 00 00 04 00 00 00 04 00 00 00 04 00 00 00 00 0C 08 00 03 0E 08 00 07 0D 00 00 0A 00 0D F7', 27],
  ];
  for (const [at, m, n] of real) {
    const a = addrToInt(bytes(at)), raw = bytes(m);
    assert.deepEqual(written(a), Array.from(raw.slice(8, 12)), at);
    assert.equal(U.answer(raw, a, n)?.length, n, at);
    assert.equal(U.answer(raw, a, n - 1), null);
    assert.equal(U.answer(raw, a + 0x4000, n), null);
    assert.equal(T.answer(raw, a, n), null, 'another model');
  }
  // 32 11 00 00 is the equalizer of a key of the first kit, 27 bytes as the layout has it
  const b = U.Z.kit.blocks.find((x) => x.addr === 0x4000);
  assert.deepEqual([b.key, b.size], ['keyeq', 27]);
  assert.equal(U.Z.kit.blocks[0].size, 25, 'the kit\'s first block');
});

test('pieces: up to 64 bytes, every byte once, no value cut in two', () => {
  for (const L of [T.Z.tone, T.Z.kit]) {
    let next = 0;
    for (const x of piecesOf(L)) { assert.equal(x.off, next); assert.ok(x.n > 0 && x.n <= PIECE); next += x.n; const b = L.blocks.find((q) => x.off >= q.off && x.off < q.off + q.size); assert.ok(x.off + x.n <= b.off + b.size); assert.equal(x.addr, b.addr + x.off - b.off); }
    assert.equal(next, L.size);
    const starts = new Set(piecesOf(L).map((x) => x.off));
    for (const p of L.params) for (let i = 1; i < (p.nibbles || p.size || 1); i++) assert.ok(!starts.has(p.offset + i), p.key);
  }
});

for (const [def, X, tracks] of [[mc707, T, 8], [mc101, U, 4]]) {
  const unit = def === mc707 ? 'MC-707' : 'MC-101';
  test(`${unit}: tones and kits are read and written whole; Edit follows the slot; one lost answer is asked for again`, async () => {
    const S = def.simulate();
    for (const k of ['tone', 'kit']) {
      const o = obj(def, k), base = slotAddress(k, tracks, 2);
      assert.equal(o.target.options(ctx).length, tracks * 17); assert.equal(o.slots.banks.length, tracks + 1);
      let s = 7; const want = X.Z[k].init();
      for (const p of X.Z[k].params) if (!p.dynamic && !p.set) { s = (s * 1103515245 + 12345) % 2147483648; writeParam(want, p, p.min + ((s >> 8) % (p.max - p.min + 1))); }
      setName(want, `Test ${k}`);
      for (const m of o.slots.store(tracks, 2, ctx, want)) { assert.ok(m.length <= PIECE + 14); S.handle(Uint8Array.from(m)); }
      assert.deepEqual(await o.slots.fetch(apiOn(S), tracks, 2), want);
      assert.equal(o.target.value(), `${tracks}:2`);
      assert.equal(await o.slots.fetchName(apiOn(S), tracks, 2), `Test ${k}`);
      const c = clientOn(S, (m, n) => (n === 5 ? null : m));
      assert.deepEqual(await X.Z.read(c, 0x10, X.Z[k], base, quick), want);
      assert.equal(c.asked.length, piecesOf(X.Z[k]).length + 1);
      await assert.rejects(X.Z.read(clientOn(S, (m, n) => (n > 5 ? null : m)), 0x10, X.Z[k], base, quick), /No reply/);
      const p = o.params.find((x) => x.key === 'mfx_type'), d = Uint8Array.from(want); p.set(d, 12);
      for (const m of o.sendParam(p, 12, d, ctx)) S.handle(Uint8Array.from(m));
      assert.deepEqual(await o.fetch(apiOn(S)), d, 'a new effect type goes out with its settings');
      assert.equal(o.receive, undefined);
      assert.deepEqual(o.fromSyx(o.toSyx(d, ctx)), d);
    }
  });

  test(`${unit}: complete dump: right addresses in the file; a sound with a lost message is read again`, async () => {
    const S = def.simulate(), steps = [def.requests.find((r) => r.label === 'Track 2 tone'), def.requests.find((r) => r.label === 'Drum kit: Track 1 clip 03')];
    assert.equal(def.requests.length, 2 * 17 * tracks);
    let n = 0; const on = [], transport = { on: (_e, f) => { on.push(f); return () => on.splice(on.indexOf(f), 1); } };
    const client = { ...clientOn(S), send: async (b) => { for (const m of S.handle(b)) if (++n !== 70) for (const f of [...on]) f(Uint8Array.from(m)); } };
    const r = await runFullDump({ transport, client, ctx }, steps.map((s) => ({ ...s, timeout: 60, quiet: 20, retry: 0 })));
    assert.deepEqual(r.results.map((x) => x.count), [51, 185]);
    await def.afterFullDump({ ctx, client, results: r.results });
    assert.deepEqual(r.results.map((x) => x.count), [51, 186]);
    const items = def.libraryItems(r.results.flatMap((x) => x.messages));
    assert.deepEqual(items.map((i) => [i.object, i.label, i.name]), [['tone', 'Track 2 tone', 'Demo track 2'], ['kit', 'Track 1 clip 03', 'Demo Kit 03']]);
    assert.equal(def.libraryItems(items[0].msgs.slice(1))[0].object, null, 'with bytes missing it is not offered as a sound');
  });

  test(`${unit}: tracks: controllers and program changes on each track's channel, both ways; Get reads the channels`, async () => {
    const o = obj(def, 'global'), S = def.simulate(), P = (k) => o.params.find((p) => p.key === k);
    let d = o.init();
    writeParam(d, P('t1_channel'), 9); writeParam(d, P('t1_level'), 77); writeParam(d, P('t1_clip'), 4); writeParam(d, P('scene'), 17);
    assert.deepEqual(o.sendParam(P('t1_level'), 77, d), [[0xb9, 7, 77]]);
    assert.deepEqual(o.sendParam(P('t1_clip'), 4, d), [[0xc9, 4]]);
    assert.deepEqual(o.sendParam(P('scene'), 17, d), [[0xcf, 17]]);
    assert.deepEqual(o.sendParam(P('t1_channel'), 9, d), []);
    const pad3 = Uint8Array.from(d); writeParam(pad3, P('scatter'), 3);
    assert.deepEqual([o.sendParam(P('scatter'), 3, pad3).length, o.sendParam(P('scatter'), 3, pad3).at(-1)], [16, [0x9f, 62, 127]], 'the other pads go off first');
    assert.ok(o.sendParam(P('scatter'), 0, d).every((m) => m[0] === 0x8f));
    assert.equal(P('scene').options.find(([v]) => v === 17)[1], '3-2');
    d = o.receive([0xb9, 80, 99], d); assert.equal(readParam(d, P('t1_filter')), 99);
    d = o.receive([0xc9, 15], d); assert.equal(readParam(d, P('t1_clip')), 15);
    assert.equal(o.receive([0xc9, 16], d), null); assert.equal(o.receive([0xb7, 65, 1], d), null); assert.equal(o.receive([0xb9, 65, 1], d), null);
    // the channels as one MC-101 had them: 10, 2, 3, 4
    S.state.mem.get(0).set([9, 1, 2, 3], 0x0b);
    d = await o.fetch({ ...apiOn(S), data: d });
    assert.deepEqual([0, 1, 2, 3].map((t) => readParam(d, P(`t${t}_channel`))), [9, 1, 2, 3]);
    assert.equal(readParam(d, P('t1_filter')), 99);
    S.state.mem.get(0)[0x0a] = 0;
    await assert.rejects(o.fetch({ ...apiOn(S), data: d }), /by hand/);
    // no message writes the system area
    assert.ok(o.params.every((p) => (o.sendParam(p, 0, o.init()) ?? []).every((m) => m[0] < 0xf0)));
  });

  test(`${unit}: identity, words, tones as .svz and back`, async () => {
    const S = def.simulate(), [id] = S.handle(bytes('F0 7E 7F 06 01 F7'));
    assert.ok(def.identity(id));
    if (unit === 'MC-101') assert.deepEqual(Uint8Array.from(id), bytes('F0 7E 7F 06 02 41 5E 03 00 00 00 01 00 00 F7'), 'as published');
    assert.match(def.describe(Uint8Array.from(rq1(X.MODEL, 0x10, intToAddr(slotAddress('kit', 1, 0)), 25))), /drum kit of Track 1 clip 01/);
    assert.match(def.describe(Uint8Array.from(dt1(X.MODEL, 0x10, [6, 0x44, 0, 0], [1]))), /answer, 1 bytes/);
    const d = setName(X.Z.tone.init(), 'As a file'), file = X.F.writeBank([X.F.fromData(d)]), r = await def.readFile('Bank.svz', file);
    assert.deepEqual([r.length, r[0].name, r[0].object], [1, 'As a file', 'tone']);
    assert.deepEqual(r[0].data, d);
  });

  test(`${unit}: instruments: only those of its own files`, () => {
    const p = X.Z.kit.byKey.get('k36_inst'), ids = new Set(p.options.map(([v]) => Math.floor(v / 65536)));
    assert.deepEqual([...ids], [0, 2]); assert.equal(p.options.length, 717);
  });
}

const FILES = { 'MC-707': '../re/tmp/roland-mc707/707/RPG68_', 'MC-101': '../re/tmp/roland-mc707/101/RPG69_' };
for (const [unit, at] of Object.entries(FILES)) {
  const file = (part) => { const u = new URL(`${at}${part}_up.bin`, import.meta.url); return fs.existsSync(u) ? fs.readFileSync(u) : null; };
  test(`${unit}: every instrument, wave and effect name of the editor is in the update's readable files`, { skip: file('C1A') ? false : 'no update files' }, async () => {
    const { WAVES, INSTS } = await import('../js/devices/defs/zencore-waves.js'), { MFX } = await import('../js/devices/defs/zencore-data.js');
    const inst = file('C0C'), waves = file('C1C'), engine = file('C1A');
    for (const g of [0, 2]) assert.deepEqual(INSTS[g].filter((n) => !inst.includes(Buffer.from(n))), []);
    assert.deepEqual(Object.values(WAVES).flat().filter((n) => !waves.includes(Buffer.from(n))), []);
    assert.deepEqual(MFX.flatMap(([, , rows]) => rows.map((r) => r[0])).filter((n) => !engine.includes(Buffer.from(n, 'latin1'))), []);
    assert.ok(INSTS[3].some((n) => !inst.includes(Buffer.from(n))), 'the third group is the MV-1\'s');
  });
}
