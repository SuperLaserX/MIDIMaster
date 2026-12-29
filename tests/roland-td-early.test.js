// Roland TD-10, TD-6 and TD-5 (js/devices/defs/roland-td-early*.js, roland-td10*.js, roland-td6*.js, roland-td5*.js): settings, the messages printed in
// their manuals, live changes, dumps, the translator. All from documents: no emulator and no unit is behind these tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import td10 from '../js/devices/defs/roland-td10.js';
import td6 from '../js/devices/defs/roland-td6.js';
import td5 from '../js/devices/defs/roland-td5.js';
import * as P10 from '../js/devices/defs/roland-td10-model.js';
import * as P6 from '../js/devices/defs/roland-td6-model.js';
import * as P5 from '../js/devices/defs/roland-td5-model.js';
import { INSTS as TD8_INSTS } from '../js/devices/defs/roland-td8-data.js';
import { upTo } from '../js/devices/defs/roland-td-early-model.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';

const UNITS = [['TD-10', td10, P10], ['TD-6', td6, P6], ['TD-5', td5, P5]];
const obj = (def, k) => def.objects.find((o) => o.key === k), hex = (t) => t.split(' ').map((x) => parseInt(x, 16));
/** An open device in demo mode, with what its pages sent. lost(request, replies) -> the replies that arrive. */
function open(def) {
  const sim = def.simulate(), sent = [], g = { ctx: { deviceId: 0x10, channel: def.defaultChannel ?? 0, loaded: new Set() }, objectData: {}, emit() {}, lost: (_m, l) => l };
  g.loadedKeys = g.ctx.loaded;
  g.client = { request: async (m, o) => {
    sent.push(m); const got = [];
    for (const r of g.lost(m, sim.handle(m) ?? [])) { if (o.match) { if (o.match(null, r)) return { raw: r }; } else { o.collect(null, r); got.push(r); if (o.complete(got)) break; } }
    if (o.match || !got.length) throw new Error('No reply'); return got;
  } };
  return { sim, g, sent, api: { g, ctx: g.ctx }, put: (l) => (l ?? []).forEach((m) => { sent.push(m); sim.handle(m); }) };
}

for (const [name, def, P] of UNITS) {
  const { M } = P, dev = def.defaultChannel ?? 0x10;
  test(`${name} settings: every value kept, nothing else moved, a first value inside its range`, () => {
    for (const o of def.objects) {
      const base = o.init(); assert.equal(base.length, o.size, o.key); assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, o.key);
      for (const p0 of o.key === 'perc' || o.key === 'extra' ? o.params.slice(0, 20) : o.params) {
        const p = { ...p0, ...p0.dynamic?.(base, {}) }; assert.ok(p.label && p.group && o.sections.some((s) => s.key === p.section), `${o.key} ${p.key}`); if (p.hidden) continue;
        const now = readParam(base, p), { min, max } = paramRange(p), values = p.options?.length ? p.options.map(([v]) => v) : [min, min + 1, Math.round((min + max) / 2), max];
        assert.ok(p.options?.length ? values.includes(now) : now >= min && now <= max, `${o.key} ${p.key} first ${now}`);
        const text = p.options?.length ? String(p.options.find(([v]) => v === now)[1]) : formatParam(p, now); assert.doesNotMatch(text, /undefined|NaN|\?/, p.key);
        if (!p.options && p.parse) assert.equal(p.parse(text), now, `${p.key} "${text}"`);
        for (const v of values.length > 40 ? [values[0], values[7], values.at(-1)] : values) {
          const d = base.slice(); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${o.key} ${p.key} ${v}`); assert.ok(d.every((x) => x < 128));
          if (!p.relayout) d.forEach((x, i) => { if (x !== base[i]) assert.ok(i >= p.offset && i < p.offset + (p.nibbles ?? p.size ?? 1), `${o.key} ${p.key} moves ${i}`); });
        }
      }
    }
  });

  test(`${name} messages: whole objects, only what changed, damage`, () => {
    for (const key of Object.keys(M.objects)) {
      const o = M.objects[key], n = o.count - 1, d = obj(def, key).init(), all = M.messages(key, n, d, dev), [x, ...more] = M.gather(all).values();
      assert.equal(more.length, 0); assert.deepEqual([x.key, x.n, x.whole], [key, n, true]); assert.deepEqual(x.data, d); assert.deepEqual(M.changes(key, n, d, d, dev), []); assert.ok(all.every((m) => m.length <= 128 + M.HEAD + 7));
      if (all.length > 1) { const part = M.gather(all.slice(1)).get(`${key} ${n}`); assert.equal(part.whole, false); assert.deepEqual([...M.missing(key, n, part)], [0]); }
      const bad = all[0].slice(); bad[M.HEAD + 5] ^= 1; assert.equal(M.parse(bad), null);
      // a value of several bytes always goes whole, from its first byte
      for (const p of obj(def, key).params.filter((q) => (q.nibbles ?? q.size ?? 1) > 1).slice(0, 12)) { const to = d.slice(); to[p.offset + (p.nibbles ?? p.size) - 1] ^= 1; const [m] = M.changes(key, n, d, to, dev), q = M.parse(m); assert.deepEqual([q.at, q.data.length], [p.offset, p.nibbles ?? p.size], p.key); }
    }
  });

  test(`${name} objects: read, changed in place, stored; nothing goes out from a page that shows something else`, async () => {
    for (const o of def.objects) {
      const x = open(def), several = !!o.slots, n = several ? M.objects[o.key].count - 1 : 0, mem = () => x.sim.state.memory[o.key][n];
      const d = several ? await o.slots.fetch(x.api, 0, n) : await o.fetch(x.api); assert.deepEqual(d, mem()); x.g.objectData[o.key] = d; if (several) assert.equal(o.badge(x.g).kind, 'live');
      for (const p0 of o.params.slice(0, 60)) {
        const p = { ...p0, ...p0.dynamic?.(d, x.g.ctx) }; if (p.hidden) continue; const now = readParam(d, p), v = p.options?.length ? p.options[p.options.length > 1 && p.options[0][0] === now ? 1 : 0][0] : now === p.min ? p.max : p.min; if (v === now) continue;
        const was = d.slice(); writeParam(d, p0, v); x.sent.length = 0; x.put(o.sendParam(p0, v, d, x.g.ctx, was)); assert.ok(x.sent.length >= 1 && x.sent.length < 3, `${o.key} ${p.key}`); assert.deepEqual(mem(), d, `${o.key} ${p.key}`);
      }
      if (!several) { x.put(o.sendAll.build(o.init(), x.g.ctx)); assert.deepEqual(mem(), o.init()); assert.match(o.sendAll.question(), new RegExp(name)); continue; }
      const other = o.init(), p = o.params.find((q) => !q.relayout && !q.dynamic) ?? o.params[0]; x.g.objectData[o.key] = other; assert.equal(o.badge(x.g).kind, 'warn');
      const was = other.slice(); writeParam(other, p, paramRange(p).max); assert.deepEqual([...o.sendParam(p, 0, other, x.g.ctx, was)], []);
      x.put(o.slots.store(0, 0, x.g.ctx, other)); assert.deepEqual(x.sim.state.memory[o.key][0], other); assert.equal(o.badge(x.g).kind, 'live'); assert.match(o.slots.storeQuestion(0, 0, x.g.ctx), /replaces/);
      // undo of several settings in one step
      const back = o.init(); x.put(o.sendParam(p, 0, back, x.g.ctx, other)); assert.deepEqual(x.sim.state.memory[o.key][0], back);
      assert.deepEqual(o.fromSyx(o.toSyx(back, x.g.ctx)), back);
    }
  });

  test(`${name} reading: lost parts are asked for one by one, a silent unit is an error`, async () => {
    const o = obj(def, 'kit'), x = open(def), first = (l) => l.filter((_, i) => i !== 1); let once = 0;
    x.g.lost = (_m, l) => (l.length > 1 && !once++ ? first(l) : l);
    assert.deepEqual(await o.slots.fetch(x.api, 0, 2), x.sim.state.memory.kit[2]);
    x.g.lost = () => []; await assert.rejects(() => o.slots.fetch(x.api, 0, 2), /No reply/);
  });

  test(`${name} complete dump: every step answered and complete, kept as items, told in words`, () => {
    const x = open(def), all = [];
    for (const s of fullDumpSteps(def)) {
      const out = s.bytes(x.g.ctx), list = Array.isArray(out) ? out : [out], got = list.flatMap((m) => x.sim.handle(m)).map((m) => Uint8Array.from(m));
      assert.ok(got.length && got.every(s.accept), s.label); assert.ok(s.expect(got), s.label); assert.ok(!s.expect(got.slice(0, -1)), s.label); all.push(...got);
      for (const m of list) assert.match(def.describe(m), new RegExp(`^${name} request`));
    }
    const items = def.libraryItems(all), count = Object.values(M.objects).reduce((t, o) => t + o.count, 0); assert.equal(items.filter((i) => i.object).length, count); assert.equal(items.length, count + (def === td5 ? 0 : 1));
    assert.ok(all.every((m) => def.recognise(m) && def.describe(m).startsWith(name))); assert.match(def.sendQuestion(all), new RegExp(`replaces on the ${name}: .*all ${M.objects.kit.count}`)); assert.equal(def.sendQuestion([]), null);
    assert.equal(def.describe([0xf0, 0x41, 0x10, 0x16, 0x12, 0, 0xf7]), null); assert.equal(x.sim.state.errors, 0);
  });

  test(`${name} translator: a kit whole, another device's drum sounds by note and name`, () => {
    for (const o of def.objects.filter((q) => q.toCommon)) {
      const d = o.init(); d[d.length - 1] ^= 1; assert.deepEqual(o.fromCommon(o.toCommon(d)).data, d);
      const notes = o.toCommon(o.init()).notes, r = o.fromCommon({ ...o.toCommon(o.init()), extra: null }); assert.equal(r.data.length, o.size); assert.ok(notes.length > 10);
      if (o.key !== 'extra') assert.deepEqual(o.toCommon(r.data).notes.map((n) => [n.note, n.name]), notes.map((n) => [n.note, n.name]));
    }
    const kit = obj(def, 'kit'), c = { model: 'x', kind: 'rhythm', name: 'Foreign', notes: [{ note: 36, name: def === td5 ? 'Mute' : 'Dance K', level: 0.5, pan: -1 }, { note: 38 }, { note: 49, level: 1, sends: { reverb: 1 } }] };
    const { data, report } = kit.fromCommon(c), back = kit.toCommon(data).notes, at = (n) => back.find((x) => x.note === n);
    assert.equal(at(36).name, c.notes[0].name); assert.ok(Math.abs(at(36).level - 0.5) < 0.04); assert.equal(at(36).pan, -1); assert.equal(at(49).sends.reverb, 1); assert.ok(at(38)); assert.ok(report.mapped.some((t) => /1 instrument/.test(t)));
    if (def !== td5) { assert.equal(back.length, 3); assert.equal(P.name.get(data), 'Foreign'); }
  });
}

test('TD-10: the messages printed in its manual', () => {
  const { M } = P10, d = P10.firstKit(), to = d.slice(), p = P10.KIT_PARAMS.find((q) => q.key === 'p1.50'); assert.equal(p.dynamic(d).label, 'Shell depth');
  to[p.offset] = 5; assert.deepEqual([...M.changes('kit', 0, d, to, 0x10)[0]], hex('F0 41 10 00 0A 12 01 00 02 32 05 46 F7')); assert.equal(p.dynamic(d).format(5), '3.5"');
  assert.deepEqual([...M.ask(0x10, [1, 0, 2, 0x20], 1)], hex('F0 41 10 00 0A 11 01 00 02 20 00 00 00 01 5C F7'));
  assert.deepEqual([...M.bulkRequest(0x10, 'kit', 0x31)].slice(6, 14), [0x41, 0x31, 0, 0, 0, 1, 0, 0]); assert.deepEqual([...M.bulkRequest(0x10, 'perc', 3)].slice(6, 14), [0x44, 3, 0x16, 0, 0, 0, 0x48, 0]);
  // the steps of a chain and a name go from their first byte
  const c = P10.firstChain(), e = c.slice(); e[8 + 20] = 3; e[4] = 65; const l = M.changes('chain', 2, c, e, 0x10).map((m) => [...m.slice(6, 10), m.length - 12]); assert.deepEqual(l, [[0, 1, 2, 0, 8], [0, 2, 2, 0, 32]]);
});
test('TD-10: instruments by input, their settings, effects', () => {
  assert.equal(P10.D.INSTS.length, 599); const P = (key) => P10.KIT_PARAMS.find((q) => q.key === key), d = P10.firstKit(), labels = () => upTo(6).map((i) => P(`p0.${49 + i}`).dynamic(d)).map((x) => (x.hidden ? null : x.label)), group = (t) => P10.D.GROUPS.findIndex(([g]) => g === t);
  assert.deepEqual(labels(), ['Head type', 'Shell depth', 'Muffling', null, null, null]); assert.equal(P10.I.name(80), 'Elec K'); assert.equal(P10.I.name(599), 'OFF');
  writeParam(d, P('p0.h.group'), group('ELEC KICK')); assert.equal(P10.wide(d, P10.padAt(0) + 15), 80); assert.deepEqual(labels(), ['Attack', 'Decay time', 'Noise', 'Tone', 'Bend', 'Balance']);
  assert.deepEqual(P('p0.r.0').dynamic(d).options.map(([v]) => v), [80]); writeParam(d, P('p0.h.group'), group('HI-HAT')); assert.equal(P10.wide(d, P10.padAt(0) + 15), P10.OFF); assert.deepEqual(labels(), [null, null, null, null, null, null]);
  // the table on page 136: each electronic tom on its own input only, the others and the percussion groups without
  const has = (key) => P(key).dynamic(d).options.map(([g]) => P10.D.GROUPS[g]?.[0]).filter((t) => /^(ELEC|TR)/.test(t ?? '')); assert.deepEqual(has('p0.h.group'), ['ELEC KICK', 'TR808 KICK', 'TR909 KICK']); assert.deepEqual(has('p1.h.group'), ['ELEC SNARE', 'TR808 SNARE', 'TR909 SNARE']); assert.deepEqual(has('p4.h.group'), ['ELEC TOM', 'TR808 TOM', 'TR909 TOM']); assert.deepEqual(has('p6.h.group'), []); assert.deepEqual(has('p1.r.group'), []);
  writeParam(d, P('p4.h.group'), group('TR808 TOM')); assert.equal(P10.I.name(P10.wide(d, P10.padAt(4))), 'TR808 T3'); assert.equal(P10.percParam(60, 'group').dynamic(P10.firstPerc()).options.length, 10);
  assert.equal(P10.EFFECTS.length, 30); writeParam(d, P('k31'), 17); assert.equal(P('k32').dynamic(d).label, 'Time'); assert.equal(P('k33').dynamic(d).options[0][1], 'L 1/2'); assert.equal(P('k33').dynamic(d).options.length, 21);
  assert.equal(formatParam(P('p0.33'), 0), '-inf'); assert.equal(P('p0.34').options.at(-1)[1], 'inf:1'); assert.equal(P('p0.35').options.length, 32); assert.equal(P('p0.36').options.length, 24); assert.equal(P('p0.34').options[9][1], '10:1'); assert.equal(P('p0.34').options[17][1], '90:1');
});
test('TD-10: Play uses the program changes of the setup', async () => {
  const x = open(td10), { recall } = obj(td10, 'kit').slots; assert.deepEqual(recall(0, 4, x.g.ctx), [0xc9, 4]);
  x.sim.state.memory.setup[0].set([3], P10.AT[3]); x.sim.state.memory.setup[0].set([9, 0, 9], P10.AT[4]); await obj(td10, 'setup').fetch(x.api); assert.deepEqual(recall(0, 0, x.g.ctx), [0xc3, 9]); assert.deepEqual(recall(0, 2, x.g.ctx), []); x.put([recall(0, 0, x.g.ctx)]); assert.equal(x.sim.state.kit, 0);
});
test('TD-6: the messages printed in its manual, its instruments are the TD-8\'s', () => {
  const { M } = P6, d = P6.firstKit(); d[P6.padAt(1) + 0x26] = 15; const to = d.slice(); to[P6.padAt(1) + 0x26] = 0x20;
  assert.deepEqual([...M.changes('kit', 0, d, to, 0x10)[0]], hex('F0 41 10 00 3F 12 01 00 03 26 20 36 F7')); assert.deepEqual([...M.ask(0x10, [1, 0, 0, 0x15], 1)], hex('F0 41 10 00 3F 11 01 00 00 15 00 00 00 01 69 F7'));
  assert.equal(P6.I.names.length, TD8_INSTS.length); assert.equal(P6.SONGS.length, 150); assert.equal(P6.PATTERN_LIST.length, 251); assert.equal(P6.SOUNDS.length, 17);
});
test('TD-5: the messages printed in its manual, 210 instruments, pitch in fives', () => {
  const { M } = P5; assert.deepEqual([...M.requests(9, 'setup', 0)[0]].slice(0, 9), hex('F0 41 09 6E 11 03 00 00 00')); assert.deepEqual([...M.ask(9, [0, 0, 2, 0], 7)], hex('F0 41 09 6E 11 00 00 02 00 00 00 00 07 77 F7')); assert.deepEqual([...M.ask(9, [1, 0, 0x14, 0], 7)], hex('F0 41 09 6E 11 01 00 14 00 00 00 00 07 64 F7'));
  for (const [key, addr, data, text] of [['kit', [0, 2, 2, 2], [15], 'F0 41 09 6E 12 00 02 02 02 0F 6B F7'], ['extra', [1, 0, 0x24, 4], [0x40], 'F0 41 09 6E 12 01 00 24 04 40 17 F7'], ['trig', [2, 0, 2, 0], [1], 'F0 41 09 6E 12 02 00 02 00 01 7B F7'], ['setup', [3, 0, 0, 5], [15], 'F0 41 09 6E 12 03 00 00 05 0F 69 F7']]) { const m = M.message(9, 0x12, [...addr, ...data]); assert.deepEqual([...m], hex(text)); assert.equal(M.parse(m).key, key); }
  assert.equal(P5.INSTS.length, 210); assert.deepEqual(P5.GROUPS.map(([, f]) => f), [0, 28, 88, 125, 137, 153, 192]); assert.equal(P5.I.name(19), 'K20 Room2'); assert.equal(P5.I.name(209), 'E18 ReverseAm'); assert.equal(P5.EXTRA_NOTES.length, 44); assert.equal(P5.EXTRA_NOTES.at(-1), 87);
  const pitch = P5.soundParam(0, '4'); assert.equal(formatParam(pitch, 0x2d), '-95'); assert.equal(formatParam(pitch, 0x53), '+95'); assert.equal(P5.KIT_PARAMS[0].options.length, 21);
});
