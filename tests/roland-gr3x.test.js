// Roland GR-30 and GR-33 (from their owner's manuals): the address maps, the messages, the demo units, the Head Library.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
import { step } from './helpers/random.js';

const restore = installFakeDom(); test.after(() => restore());
const gr30 = await import('../js/devices/defs/roland-gr30.js'), gr33 = await import('../js/devices/defs/roland-gr33.js');
const { readParam, writeParam, clampParam } = await import('../js/core/model/memmap.js');
const upTo = (n) => Array.from({ length: n }, (_, i) => i), UNITS = [['GR-30', gr30], ['GR-33', gr33]], same = (a, b, t) => assert.deepEqual([...a], [...b], t);
const bench = (def, open = true) => {
  const unit = def.simulate(), b = { unit, open, ctx: { channel: 2, data: {} } }; b.send = (msgs) => { for (const m of msgs) unit.handle(m); };
  b.api = { get ctx() { return b.ctx; }, send: b.send, setData: (d) => { b.set = d; }, request: async (bytes, match, decode) => { const r = b.open ? unit.handle(bytes).find(match) : null; if (!r) throw new Error('No reply from the device (timeout)'); return decode(r); } }; return b;
};
/** A random patch within the ranges. */
const random = (obj, M, seed) => { let a = seed; const rnd = () => ((a = step(a)) >> 8) / 0x800000, d = obj.init(); for (const p of obj.params) { const r = p.options ? p.options.map(([v]) => v) : null; writeParam(d, p, r ? r[Math.floor(rnd() * r.length)] : p.min + Math.floor(rnd() * (p.max - p.min + 1))); } return M.legalPatch(d); };

for (const [name, { default: def, _test }] of UNITS) {
  const { M } = _test, [patch, system] = def.objects;
  test(`${name}: every parameter holds each value and has its own bytes`, () => {
    for (const obj of [patch, system]) {
      const keys = new Set();
      for (const p of obj.params) {
        assert.ok(!keys.has(p.key), p.key); keys.add(p.key);
        for (const v of p.options ? p.options.map(([x]) => x) : upTo(p.max - p.min + 1).map((x) => x + p.min)) {
          const d = obj.init(), was = Uint8Array.from(d); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); assert.equal(clampParam(p, v), v);
          assert.ok(d.every((x, i) => x < 128 && (x === was[i] || (i >= p.offset && i < p.offset + (p.span ?? 1)))), p.key);
        }
      }
    }
    for (const p of patch.params) if (p.dynamic) assert.ok(p.dynamic(patch.init()), `${p.key}: the page needs an object`);
    assert.equal(patch.params.find((p) => p.key === 'tone1').options.length, 384);
  });
  test(`${name}: what goes out is in range, whatever comes in`, () => {
    for (const fill of [0, 127, 255]) { const d = M.legalPatch(new Uint8Array(M.size).fill(fill)), s = M.legalSystem(new Uint8Array(40).fill(fill)); same(M.legalPatch(d), d); same(M.legalSystem(s), s); for (const p of patch.params) assert.equal(clampParam(p, readParam(d, p)), readParam(d, p), p.key); }
    for (const seed of [1, 2, 3, 4, 5]) { const d = random(patch, M, seed); same(patch.fromSyx(patch.toSyx(d)), d); }
  });
  test(`${name}: each live change arrives at the unit`, () => {
    const { unit, send, ctx } = bench(def);
    for (const p of patch.params) { const d = Uint8Array.from(unit.now), v = readParam(d, p), to = p.options ? p.options.at(v === p.options.at(-1)[0] ? 0 : -1)[0] : v === p.max ? p.min : p.max; if (p.dynamic?.(d)?.hidden) continue; writeParam(d, p, to); const m = patch.sendParam(p, to, d, ctx); p.after?.(d, to); send(m); same(unit.now, M.legalPatch(d), p.key); }
    for (const p of system.params) { const d = Uint8Array.from(unit.system); writeParam(d, p, p.options ? p.options.at(-1)[0] : p.max); send(system.sendParam(p, 0, d, ctx)); same(unit.system, d, p.key); }
  });
  test(`${name}: reading, sending, storing, selecting`, async () => {
    const { unit, api, send, ctx } = bench(def), d = random(patch, M, 9); same(await patch.fetch(api), unit.now); same(await patch.slots.fetch(api, 0, 77), unit.patches[77]); same(await system.fetch(api), unit.system);
    send(patch.sendAll.build(d, ctx)); same(unit.now, d); send(patch.slots.store(0, 5, ctx, d)); same(unit.patches[5], d); assert.deepEqual(patch.slots.recall(1, 9, ctx), [[0xb2, 0, 1], [0xc2, 9]]);
    assert.equal(patch.slots.slotLabel(0, 127), 'D84'); assert.equal(patch.slots.slotLabel(1, 5), 'E22'); assert.match(patch.slots.storeQuestion(0, 5, ctx), /A22.*also write it on the unit/); assert.ok(!patch.slots.writable(1));
  });
  test(`${name}: a whole dump goes back; damaged and foreign messages do not`, () => {
    const { unit, ctx } = bench(def), dump = unit.dump(); assert.deepEqual(def.tidySend(dump, ctx), dump); assert.equal(def.libraryItems(dump).length, 129); assert.ok(dump.every((m) => def.recognise(m)));
    assert.equal(def.fullDump.length, dump.length); assert.deepEqual(def.fullDump.flatMap((s) => def.simulate().handle(s.bytes())), dump); assert.match(def.sendQuestion(dump), /128 user patches and the system settings/);
    const bad = [...dump[1]]; bad[20] ^= 1; assert.equal(M.parse(bad), null); assert.deepEqual(def.tidySend([bad, [0xf0, 0x41, 0x10, 0, 0x72, 0x12, 0, 0, 0, 0, 0, 0, 0xf7], [0xc0, 1]], ctx), [[0xc0, 1]]);
  });
  test(`${name}: Head Library, whole at home`, () => {
    for (const seed of [11, 12, 13]) { const d = random(patch, M, seed); same(patch.fromCommon(patch.toCommon(d)).data, d); }
    const o = patch.fromCommon({ model: 1, kind: 'patch', name: 'Trombone', osc: [{ wave: 'saw' }] }); assert.match(def.objects[0].params.find((p) => p.key === 'tone1').options[readParam(o.data, patch.params.find((p) => p.key === 'tone1'))][1], /trombone/i); assert.ok(o.report.dropped.length);
  });
}

test('the examples of the manuals', () => {
  const [p33] = gr33.default.objects, d = p33.init(); d[0x60] = 4; d[0x61] = 0x73; d[0x62] = 5;
  // its example sends two bytes, 04 73, to 02 00 00 60; the editor sends one more, as the text asks for more than two
  assert.deepEqual(p33.sendParam(p33.params.find((p) => p.key === 'reverbType'), 4, d, {})[0].slice(0, 13), [0xf0, 0x41, 0x10, 0, 0x30, 0x12, 2, 0, 0, 0x60, 4, 0x73, 5]);
  const [p30] = gr30.default.objects, e = p30.init(); e[0x1e] = 2; assert.deepEqual(p30.sendParam(p30.params.find((p) => p.key === 'reverbType'), 2, e, {}), [[0xf0, 0x41, 0x10, 0, 7, 0x12, 2, 0, 0, 0x1e, 2, 0x5e, 0xf7]]);
});

test('GR-33: no message has less than three data bytes or starts inside a parameter', () => {
  const [patch, system] = gr33.default.objects, inside = (a) => (a > 0 && a < 12) || a === 0x43 || a === 0x4f || (a > 0x6c && a < 0x78) || a === 0x7e;
  for (const p of patch.params) for (const m of patch.sendParam(p, 0, patch.init(), {})) { const at = m[9], n = m.length - 12; assert.ok(n >= 3 && !inside(at) && !inside(at + n) && at <= p.offset && at + n >= p.offset + (p.span ?? 1), p.key); }
  for (const p of system.params) for (const m of system.sendParam(p, 0, system.init(), {})) assert.ok(m.length - 12 >= 3 && m[9] <= p.offset && m[9] + m.length - 12 <= 36, p.key);
});

test('GR-33: a new multi-effect type starts with its own values; each value stays in the range of its type', () => {
  const [patch] = gr33.default.objects, type = patch.params.find((p) => p.key === 'fxType'), { M, fxLook, PEDAL_SLOT } = gr33._test;
  for (const t of upTo(40)) {
    const d = patch.init(); writeParam(d, type, t); const [m] = patch.sendParam(type, t, d, {}); type.after(d); assert.deepEqual(m.slice(10, 23), [...d.slice(0x6b, 0x78)]); same(M.legalPatch(d), d); assert.ok(!fxLook(t, PEDAL_SLOT[t]).hidden, `type ${t}`);
    const wild = d.slice(); wild.fill(127, 0x6c, 0x78); const l = M.legalPatch(wild); upTo(12).forEach((i) => { const x = fxLook(t, i); assert.equal(l[0x6c + i], x.hidden ? 0 : x.max); });
  }
  assert.equal(fxLook(18, 0).max, 115); assert.equal(fxLook(15, 4).max, 115);
});

test('GR-33: a unit that does not show BULK LOAD is explained; the GR-30 needs no page', async () => {
  const [patch, system] = gr33.default.objects, b = bench(gr33.default, false); for (const f of [() => patch.fetch(b.api), () => system.fetch(b.api), () => patch.slots.fetch(b.api, 0, 1)]) await assert.rejects(f, /must show BULK LOAD/);
  await assert.rejects(() => patch.slots.fetch(bench(gr33.default).api, 1, 4), /only its user patches/); assert.ok(gr33.default.identity([0xf0, 0x7e, 0x10, 6, 2, 0x41, 0x30, 1, 0, 0, 0, 0, 0, 0, 0xf7]));
  const [p30] = gr30.default.objects, c = bench(gr30.default); same(await p30.slots.fetch(c.api, 1, 4), c.unit.patches[4]); assert.equal(p30.warning, undefined);
});

test('GR-30: the arpeggio pattern is part of the patch', () => {
  const [patch] = gr30.default.objects, { cell, M } = gr30._test, by = (k) => patch.params.find((p) => p.key === k), d = patch.init(); writeParam(d, by('s3_2'), 9); writeParam(d, by('s3_2tie'), 1); assert.equal(d[cell(2, 1)], 25);
  const [m] = patch.sendParam(by('s3_2'), 9, d, {}); assert.deepEqual(m.slice(5, 11), [0x12, 4, 0, 0, 1 + 13, 25]); const all = patch.slots.store(0, 3, {}, d); assert.deepEqual(all.map((x) => x.slice(6, 10)), [[1, 3, 0, 0], [3, 3, 0, 0]]); assert.deepEqual(all[1].slice(6, 10), [3, 3, 0, 0]);
  const alone = M.collect([all[0]]).patches.get(3); assert.ok(alone, 'a patch without its pattern gets a plain one'); assert.equal(M.collect([all[1]]).rest, 1);
  writeParam(d, by('arpTempo'), 49); assert.equal(d[0x26] + d[0x27], 0); assert.equal(by('arpTempo').format(49), 'Sync');
  writeParam(d, by('panMode'), 1); assert.equal(d[0x30], 0x73); assert.ok(by('pan').dynamic(d).hidden); writeParam(d, by('panMode'), 0); assert.equal(d[0x30], 64);
});

test('between the two units: tones by name, the settings by their meaning', () => {
  const [a] = gr33.default.objects, [b] = gr30.default.objects, A = (k) => a.params.find((p) => p.key === k), B = (k) => b.params.find((p) => p.key === k), d = a.init();
  for (const [k, v] of [['tone1', 172], ['wah', 12], ['harmStyle', 5], ['haOn', 1], ['haType', 2], ['arpTempo', 133], ['layer3', 4], ['trans2_4', -7], ['exp', 6]]) writeParam(d, A(k), v);
  const to = b.fromCommon(a.toCommon(d)).data, text = (p, x) => p.options.find(([v]) => v === readParam(x, p))[1]; for (const k of ['wah', 'harmStyle', 'haType', 'layer3', 'exp']) assert.equal(text(B(k), to), text(A(k), d), k); assert.equal(readParam(to, B('arpTempo')), 133); assert.equal(readParam(to, B('trans2_4')), -7);
  assert.match(text(B('tone1'), to), /TRUMPET/i); const back = a.fromCommon(b.toCommon(to)).data; assert.equal(text(A('wah'), back), text(A('wah'), d)); assert.equal(readParam(back, A('arpTempo')), 133);
});
