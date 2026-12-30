// Ketron SD2 editor against a reader of its messages (class Unit): every setting, parts that share a channel or are Off, the second
// port, effect types, reset, the library. Read from the OS, not run: docs/devices/ketron-sd2.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
const def = (await import('../js/devices/defs/ketron-sd2.js')).default, D = await import('../js/devices/defs/ketron-sd2-data.js');
const T = def._test, { PAGES, Unit } = T, KEYS = ['parts', 'master', 'drums'], obj = (k) => def.objects.find((o) => o.key === k), hex = (l) => l.map((m) => Buffer.from(m).toString('hex')).join(' ');
let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) >>> 0; return (seed >>> 8) % n; };
const choices = (p) => (p.options ? p.options.map(([v]) => v) : Array.from({ length: p.max - p.min + 1 }, (_, i) => p.min + i));
const write = (p, d, v) => { if (p.set) p.set(d, v); else d[p.offset] = v; };
/** A page with chance values in every setting; the parts keep channels of their own. */
function chance(k) {
  const d = PAGES[k].init();
  for (const p of PAGES[k].params) { if (p.label === 'Channel') continue; const l = (p.dynamic?.(d).options ?? null)?.map(([v]) => v) ?? choices(p); write(p, d, l[rnd(l.length)]); }
  return d;
}
const feed = (u, l) => { for (const m of l) u.handle(m); return u; };

test('every setting reaches the unit alone, with its lowest, highest and one other value', () => {
  for (const k of KEYS) {
    const u = new Unit(), d = PAGES[k].init(), all = PAGES[k].params;
    for (const p of k === 'parts' ? all.filter((q) => [0, 9, 16, 31].includes(q.part)) : all) {
      const l = p.dynamic?.(d).options.map(([v]) => v) ?? choices(p);
      for (const v of new Set([l[0], l.at(-1), l[rnd(l.length)]])) {
        write(p, d, v); const msgs = obj(k).sendParam(p, v, d, { channel: 3 }); assert.ok(msgs.length, p.key); feed(u, msgs);
        assert.deepEqual([u.unknown.length, u.port], [0, 0], `${p.key} ${v}`); assert.ok(T.same(u.pages[k], d), `${p.key} = ${v}: ${hex(msgs)}`);
        for (const m of msgs) { assert.equal(def.neverSend(m), null); if (m[0] === 0xf0) { assert.ok(def.describe(m), hex([m])); assert.ok(m.slice(1, -1).every((b) => b < 128)); } }
      }
    }
  }
});

test('a whole page goes out and is read back from a file, also with shared channels and parts that are Off', () => {
  for (const k of KEYS) for (let n = 0; n < 3; n++) {
    const d = chance(k); if (k === 'parts' && n) for (let i = 0; i < 32; i++) d[PAGES.parts.rx(i)] = n === 1 ? 2 + (i & 1) : rnd(17);
    const msgs = obj(k).sendAll.build(d, { channel: 5 }), u = feed(new Unit(), msgs);
    assert.equal(u.unknown.length, 0); assert.equal(u.port, 0); assert.ok(T.same(u.pages[k], d), `${k} ${n}`);
    const file = obj(k).toSyx(d); assert.ok(T.same(obj(k).fromSyx(file), d)); const [item, more] = def.libraryItems(file); assert.equal(more, undefined); assert.equal(item.object, k); assert.ok(T.same(item.data, d));
    for (const other of KEYS) if (other !== k) assert.ok(T.same(u.pages[other], PAGES[other].init()), `${k} leaves ${other}`);
  }
  assert.deepEqual(def.libraryItems([Uint8Array.of(0xb0, 7, 100)]), []);
});

test('a part among others on its channel changes alone; a part that is Off stays Off', () => {
  const d = PAGES.parts.init(), rx = PAGES.parts.rx, p = (i, l) => PAGES.parts.params.find((q) => q.part === i && q.label === l);
  for (const i of [2, 3, 4]) d[rx(i)] = 0; d[rx(20)] = 16; const u = feed(new Unit(), T.allOf('parts', d));
  for (const [i, l, v] of [[3, 'Volume', 11], [20, 'Pan', 3], [3, 'Cutoff', 99], [0, 'Sound', 40]]) { write(p(i, l), d, v); feed(u, T.messagesOf('parts', p(i, l).wire, d)); assert.ok(T.same(u.pages.parts, d), `${i} ${l}`); }
  assert.equal(hex(T.messagesOf('parts', p(16, 'Volume').wire, d)), 'f0267b300001f7 b00764 f0267b300000f7');
});

test('the messages are those of the manual and of the OS', () => {
  const d = PAGES.parts.init(), m = PAGES.master.init(), by = (k, key) => PAGES[k].params.find((p) => p.key === key), of = (k, key, img, v) => { write(by(k, key), img, v); return hex(T.messagesOf(k, by(k, key).wire, img, 0)); };
  assert.equal(hex([T.reset()]), 'f0267b0e0000f7');
  assert.equal(of('master', 'transpose', m, 66), 'f0267b070042f7'); assert.equal(of('master', 'tune', m, 100), 'f0267b0c000604f7'); assert.equal(of('master', 'rev.type', m, 127), 'f0267b00007ff7');
  assert.match(of('master', 'rev.time', m, 0x72), /^f0411042124001347[0-9a-f]+f7$/);
  assert.equal(of('parts', 'p1.fx', d, 4), 'f0267b0b000104f7'); assert.equal(of('parts', 'p1.rx', d, 16), 'f0267b12000110f7'); d[PAGES.parts.rx(1)] = 1;
  assert.equal(of('parts', 'p1.bank', d, 5), 'b10000 f0267b0f000101f7 c100'); assert.equal(of('parts', 'p1.bank', d, 6), 'b10004 c100');
  assert.equal(of('parts', 'p1.scale3', d, 70).slice(0, 10), 'f0267b0a01'); assert.equal(hex(T.messagesOf('drums', by('drums', 'n36.level').wire, PAGES.drums.init())), 'b9631a b96224 b9067f');
});

test('a type sets the settings beside it, and those can be changed after it', () => {
  const o = obj('master'), p = (k) => o.params.find((q) => q.key === k), d = o.init(), u = new Unit(), put = (k, v) => { write(p(k), d, v); feed(u, o.sendParam(p(k), v, d, {})); assert.ok(T.same(u.pages.master, d), k); };
  put('dly.type', 3); assert.deepEqual([d[p('dly.tc').offset], d[p('dly.filter').offset]], [D.DELAYS[3][0], D.DELAYS[3][7]]);
  put('dly.tc', 9); put('cho.type', 6); assert.equal(d[p('cho.rate').offset], D.CHORUSES[6][2]); put('cho.program', 1); put('rev.type', 5); assert.equal(d[p('rev.time').offset], D.REVERBS[5][0]); put('rev.level', 4); put('rev.program', 0); put('dis.type', 7);
  put('rev.type', 127); assert.equal(d[p('rev.level').offset], 4);
});

test('Reset and Send everything', async () => {
  const sent = [], g = { objectData: Object.fromEntries(KEYS.map((k) => [k, chance(k)])), ctx: { channel: 0 }, setObjectData(k, d) { this.objectData[k] = d; } }, u = new Unit(); let answer = false;
  const api = { g, ctx: g.ctx, confirm: async () => answer, send: (l) => { sent.push(...l); feed(u, l); } }, run = (label) => obj('parts').actions.find((a) => a.label === label).run(api);
  await run('Send everything'); for (const k of KEYS) assert.ok(T.same(u.pages[k], g.objectData[k]), k);
  const n = sent.length; assert.equal(await run('Reset'), false); assert.equal(sent.length, n); answer = true; await run('Reset');
  for (const k of KEYS) { assert.ok(T.same(g.objectData[k], PAGES[k].init()), k); assert.ok(T.same(u.pages[k], PAGES[k].init()), `unit ${k}`); }
  assert.ok(def.gapAfter(T.reset()) >= 200); assert.equal(def.gapAfter(Uint8Array.of(0xb0, 7, 1)), 0); for (const o of def.objects) for (const a of o.actions) assert.equal(a.sends, true);
});

test('the update command never goes out, wrong headers are not taken for the unit', () => {
  const bad = T.sx(0x7e, 0); assert.match(def.neverSend(bad), /update/); assert.ok(def.skipOnSend(bad)); assert.match(def.describe(bad), /UPDATE/); assert.ok(!def.recognise(bad));
  assert.ok(def.neverSend(Uint8Array.of(0xf0, 0x26, 0x7b, 0x7e, 0xf7))); assert.ok(def.recognise(T.sx(0x38, 100))); assert.ok(def.recognise(T.sx(0x12, 20, 3)));
  for (const m of [[0xf0, 0x26, 0x7c, 0x0e, 0, 0, 0xf7], [0xf0, 0x41, 0x7b, 0x0e, 0, 0, 0xf7], [0xf0, 0x26, 0xf7], [0xb0, 7, 1]]) { assert.ok(!def.recognise(Uint8Array.from(m))); assert.equal(def.describe(Uint8Array.from(m)), null); }
  assert.ok(def.skipOnSend(T.sx(0x79, 1))); assert.equal(def.skipOnSend(T.sx(0x38, 1)), null);
});

test('the lists, and the sounds in the shared model of the Head Library', () => {
  for (const b of D.BANKS) { assert.ok(b.sounds.length); assert.equal(new Set(b.sounds.map(([v]) => v)).size, b.sounds.length); assert.ok(b.sounds.every(([v, l]) => v >= 0 && v < 128 && l.length > 4 && /^[\x20-\x7e]+$/.test(l)), b.label); }
  const o = obj('parts'), d = chance('parts'), c = o.toCommon(d); assert.equal(c.kind, 'performance'); assert.equal(c.parts.length, 32); assert.ok(T.same(o.fromCommon(c).data, d));
  const foreign = { ...c, extra: {}, parts: c.parts.slice(0, 5).map((p) => ({ ...p, drum: false, name: 'Grand Piano', pan: -1, transpose: 90 })) }, r = o.fromCommon(foreign);
  assert.equal(r.data.length, PAGES.parts.size); assert.match(D.BANKS[r.data[1]].sounds.find(([v]) => v === r.data[2])[1], /Piano/i); assert.ok(r.report.approximated.length); assert.deepEqual(o.fromCommon({ parts: [] }).data, o.init());
});
