// Roland SPD-20, SPD-11 and SPD-8 (js/devices/defs/roland-spd-total*.js, roland-spd20*.js, roland-spd11*.js, roland-spd8.js): settings, the messages printed in
// their manuals, live changes, dumps, the translator. All from documents: no emulator and no unit is behind these tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import spd20, { P as P20 } from '../js/devices/defs/roland-spd20.js';
import spd11, { P as P11 } from '../js/devices/defs/roland-spd11.js';
import spd8, { message, parse } from '../js/devices/defs/roland-spd8.js';
import { TO20 } from '../js/devices/defs/roland-spd-total-pair.js';
import { upTo } from '../js/devices/defs/roland-td-early-model.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';

const obj = (def, k) => def.objects.find((o) => o.key === k), hex = (t) => t.split(' ').map((x) => parseInt(x, 16)), DEV = 9;
/** An open device in demo mode, with what its pages sent. */
function open(def) {
  const sim = def.simulate(), sent = [], g = { ctx: { deviceId: DEV, channel: DEV, loaded: new Set() }, objectData: {}, emit() {}, lost: (_m, l) => l }; g.loadedKeys = g.ctx.loaded;
  g.client = { request: async (m, o) => { sent.push(m); for (const r of g.lost(m, sim.handle(m) ?? [])) if (o.match(null, r)) return { raw: r }; throw new Error('No reply'); } };
  return { sim, g, sent, api: { g, ctx: g.ctx }, put: (l) => (l ?? []).forEach((m) => { sent.push(m); sim.handle(m); }) };
}

for (const [name, def, P, size] of [['SPD-20', spd20, P20, 553], ['SPD-11', spd11, P11, 552]]) {
  const { M } = P;
  test(`${name} settings: every value kept, nothing else moved, every byte has a setting`, () => {
    assert.equal(M.objects.patch.size, size);
    for (const o of def.objects) {
      const base = o.init(), seen = new Set(); assert.equal(base.length, o.size, o.key); assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
      for (const p0 of o.params) {
        const p = { ...p0, ...p0.dynamic?.(base, {}) }; assert.ok(p.label && p.group && o.sections.some((s) => s.key === p.section), `${o.key} ${p.key}`); upTo(p.size ?? 1).forEach((i) => seen.add(p.offset + i));
        const now = readParam(base, p), { min, max } = paramRange(p), values = p.options?.length ? p.options.map(([v]) => v) : [min, min + 1, Math.round((min + max) / 2), max];
        assert.ok(p.options?.length ? values.includes(now) : now >= min && now <= max, `${o.key} ${p.key} first ${now}`);
        const text = p.options?.length ? String(p.options.find(([v]) => v === now)[1]) : formatParam(p, now); assert.doesNotMatch(text, /undefined|NaN/, p.key); if (!p.options && p.parse) assert.equal(p.parse(text), now, `${p.key} "${text}"`);
        for (const v of values.length > 40 ? [values[0], values[7], values.at(-1)] : values) {
          const d = base.slice(); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${o.key} ${p.key} ${v}`); assert.ok(d.every((x) => x < 128));
          d.forEach((x, i) => { if (x !== base[i]) assert.ok(i >= p.offset && i < p.offset + (p.size ?? 1), `${o.key} ${p.key} moves ${i}`); });
        }
      }
      assert.equal(seen.size, o.size, `${o.key}: ${upTo(o.size).filter((i) => !seen.has(i))}`);
    }
  });

  test(`${name} objects: read, changed in place, stored; nothing goes out from a page that shows something else`, async () => {
    const o = obj(def, 'patch'), n = P.patches - 1, x = open(def), mem = () => x.sim.state.memory.patch[n], d = await o.slots.fetch(x.api, 0, n);
    assert.equal(x.sent.length, 33); assert.deepEqual(d, mem()); x.g.objectData.patch = d; assert.equal(o.badge(x.g).kind, 'live');
    for (const p0 of [...o.params.slice(0, 40), ...o.params.slice(-14)]) {
      const p = { ...p0, ...p0.dynamic?.(d, x.g.ctx) }, now = readParam(d, p), v = p.options ? p.options[p.options[0][0] === now ? 1 : 0][0] : now === p.min ? p.max : p.min, was = d.slice();
      writeParam(d, p0, v); x.sent.length = 0; x.put(o.sendParam(p0, v, d, x.g.ctx, was)); assert.equal(x.sent.length, 1, p.key); assert.deepEqual(mem(), d, p.key);
    }
    const other = o.init(), p = o.params.find((q) => q.key === 's0.2'), was = other.slice(); writeParam(other, p, 3); assert.deepEqual([...o.sendParam(p, 3, other, x.g.ctx, was)], []);
    x.put(o.slots.store(0, 4, x.g.ctx, other)); assert.deepEqual(x.sim.state.memory.patch[4], other); assert.match(o.slots.storeQuestion(0, 4, x.g.ctx), /patch 5 .*replaces/i);
    x.put([o.slots.recall(0, 7, x.g.ctx)]); assert.equal(x.sim.state.kit, 7); assert.deepEqual(o.fromSyx(o.toSyx(other, x.g.ctx)), other);
    x.g.lost = (m, l) => (m[M.HEAD + 3] === 32 ? [] : l); await assert.rejects(() => o.slots.fetch(x.api, 0, 1), /No reply/); // a unit that counts its pads from 0 has no place 32
    const s = obj(def, 'system'), y = open(def); assert.deepEqual(await s.fetch(y.api), s.init()); const to = s.init(); to.fill(1); y.put(s.sendAll.build(to, y.g.ctx)); assert.deepEqual(y.sim.state.memory.system[0], to);
  });

  test(`${name} complete dump: every step answered; a dump in another layout is kept whole`, () => {
    const x = open(def), all = [];
    for (const s of fullDumpSteps(def)) { const got = [s.bytes(x.g.ctx)].flat().flatMap((m) => x.sim.handle(m)).map((m) => Uint8Array.from(m)); assert.ok(got.length && got.every(s.accept) && s.expect(got) && !s.expect(got.slice(0, -1)), s.label); all.push(...got); }
    const items = def.libraryItems(all); assert.equal(items.length, P.patches + 2); assert.ok(all.every((m) => def.recognise(m) && def.describe(m).startsWith(name))); assert.match(def.sendQuestion(all), new RegExp(`all ${P.patches} patches`));
    const odd = M.message(DEV, 0x12, [0, 3, 0, 0, ...Array(200).fill(1)]), [i, ...none] = def.libraryItems([odd]); assert.deepEqual([i.object, i.msgs.length, none.length], [null, 1, 0]); assert.ok(def.recognise(odd)); assert.equal(x.sim.state.errors, 0);
  });

  test(`${name} translator: a patch whole, another device's drum sounds by note and name`, () => {
    const o = obj(def, 'patch'), d = o.init(); d[70] ^= 1; assert.deepEqual(o.fromCommon(o.toCommon(d)).data, d);
    const again = o.fromCommon({ ...o.toCommon(o.init()), extra: null }).data, list = (x) => o.toCommon(x).notes.map((n) => [n.note, n.name]); assert.equal(list(o.init()).length, 32); assert.deepEqual(list(again), list(o.init()));
    const base = o.init(); base[1] = 1; const { data, report } = o.fromCommon({ model: 'x', kind: 'rhythm', name: 'Foreign', notes: [{ note: 36, name: 'House Kick', level: 0.4, pan: -1 }, { note: 38 }, { note: 90, name: 'Reverse Clap', sends: { reverb: 1 } }] }, base);
    const at = (n) => o.toCommon(data).notes.find((x) => x.note === n); assert.equal(o.toCommon(data).notes.length, 3); assert.equal(data[1], 0); assert.equal(at(36).name, 'House Kick'); assert.equal(at(36).pan, -1); assert.equal(at(90).name, 'Reverse Clap'); assert.equal(at(90).sends.reverb, 1); assert.ok(at(38)); assert.match(report.mapped.join(), /2 instrument/);
  });
}

test('SPD-20: the messages of its manual, 700 instruments and two more', () => {
  const { M } = P20, d = P20.firstPatch(), to = d.slice(); d[3] = 0; to[3] = 9;
  assert.deepEqual([...M.changes('patch', 1, d, to, DEV)[0]], hex('F0 41 09 00 0D 12 00 01 00 03 09 73 F7')); assert.deepEqual([...M.ask(DEV, [0, 2, 1, 8], 1)], hex('F0 41 09 00 0D 11 00 02 01 08 00 00 00 01 74 F7'));
  assert.equal(P20.names.length, 701); assert.equal(P20.OFF, 701); assert.deepEqual([P20.INSTS[700], P20.INSTS[699], P20.INSTS[50]], ['Mut Phrase loop mute', 'r20 Reverse Tom', 'S01 Piccolo Snare Soft']);
  const e = new Uint8Array(2); P20.putInst(e, 0, 701); assert.deepEqual([...e], [5, 61]); assert.deepEqual([...M.requests(DEV, 'chain', 0)[0]].slice(6, 14), [2, 0, 0, 0, 0, 0, 1, 0]);
  assert.deepEqual(P20.SYSTEM_PARAMS.filter((p) => p.label === 'Trigger type').map((p) => p.offset), [0x03, 0x0c, 0x15, 0x1d]); assert.equal(P20.firstSystem().length, 0x25);
});
test('SPD-11: the messages of its manual, 255 instruments', () => {
  const { M } = P11, d = P11.firstPatch(), to = d.slice(); d[3] = 0; to[3] = 9;
  assert.deepEqual([...M.changes('patch', 1, d, to, DEV)[0]], hex('F0 41 09 60 12 00 01 00 03 09 73 F7')); assert.deepEqual([...M.ask(DEV, [0, 2, 1, 8], 1)], hex('F0 41 09 60 11 00 02 01 08 00 00 00 01 74 F7'));
  assert.equal(P11.OFF, 255); const e = new Uint8Array(2); P11.putInst(e, 0, 255); assert.deepEqual([...e], [15, 15]); assert.equal(P11.INSTS[254], 'PH8 CR-78 Hi-Hat'); assert.equal(P11.firstSystem().length, 0x1c);
});
test('the notes 35-81 have instruments that exist, the delay times are those of the manual', () => {
  for (const P of [P20, P11]) { for (const n of upTo(128)) assert.ok(P.forNote(n) >= 0 && P.forNote(n) < P.OFF, `${P.name} ${n}`); for (const n of [42, 44, 46]) assert.match(P.names[P.forNote(n)], /Hi-Hat/); assert.match(P.names[P.forNote(81)], /Triangle Open/); }
  const p = P20.PATCH_PARAMS.find((q) => q.key === 'c4'), d = P20.firstPatch(); d[3] = 19; assert.deepEqual([0, 1, 4, 15, 31].map((v) => p.dynamic(d).format(v)), ['1 (5 ms)', '2 (10 ms)', '5 (45 ms)', '16 (210 ms)', '32 (450 ms)']); assert.equal(p.dynamic(d).label, 'Delay time');
});
test('SPD-8: patches are kept in two parts and sent back as they came', () => {
  const all = upTo(32).flatMap((n) => [0, 1].map((h) => message(DEV, n, h, upTo(40).map((i) => (i * 3 + n) & 127)))), sim = spd8.simulate();
  assert.deepEqual([...all[63]].slice(0, 7), hex('F0 41 09 3B 12 7E 00')); assert.deepEqual(parse(all[63]), { n: 31, half: 1 }); const bad = all[0].slice(); bad[9] ^= 1; assert.equal(parse(bad), null);
  const items = spd8.libraryItems(all); assert.equal(items.length, 32); assert.deepEqual(items.map((i) => i.msgs.length), Array(32).fill(2)); assert.match(spd8.sendQuestion(all), /all 32 patches/); assert.match(spd8.sendQuestion(all.slice(2, 3)), /patch 2\. Of 1 only one part/); assert.equal(spd8.libraryItems(all.slice(0, 1))[0].label, 'Patch 1 (a part)');
  items.flatMap((i) => i.msgs).forEach((m) => assert.deepEqual(sim.handle(m), [])); assert.equal(sim.state.memory.size, 64); assert.equal(sim.state.errors, 0); assert.equal(spd8.panelDump.expect, 64);
});

test('SPD-11 and SPD-20 patches: whole in the other unit, every SPD-11 instrument under its own number there', () => {
  assert.equal(TO20.length, 255); assert.ok(TO20.every((n) => n >= 0 && n < 700)); assert.equal(new Set(TO20).size, 255);
  const a = obj(spd11, 'patch'), b = obj(spd20, 'patch'), at11 = P11.SOUNDS.map((s) => s.at), at20 = P20.SOUNDS.map((s) => s.at);
  for (let first = 0; first < 256; first += 32) {
    const d = a.init(); at11.forEach((at, i) => { P11.putInst(d, at, Math.min(255, first + i)); d[at + 4] = i; });
    const to = b.fromCommon(a.toCommon(d), b.init()); assert.equal(to.report.approximated.length, 0);
    at20.forEach((at, i) => { const n = Math.min(255, first + i); assert.equal(P20.instAt(to.data, at), n === 255 ? P20.OFF : TO20[n]); assert.deepEqual(to.data.slice(at + 2, at + 17), d.slice(at11[i] + 2, at11[i] + 17)); });
    assert.deepEqual(a.fromCommon(b.toCommon(to.data), a.init()).data, d);
  }
  const d = b.init(); P20.putInst(d, at20[0], P20.code('d45')); P20.putInst(d, at20[1], 700); d[at20[0] + 8] = 33; d[at20[0] + 11] = 41; const back = a.fromCommon(b.toCommon(d), a.init());
  assert.match(back.report.approximated.join(), /^\d+ instrument/); assert.ok(P11.instAt(back.data, at11[1]) < 255); assert.deepEqual([back.data[at11[0] + 8], back.data[at11[0] + 11]], [16, 40]);
});
