// Roland HPD-15 (js/devices/defs/roland-hpd15*.js): settings, the messages printed in its manual, live changes, dumps, the translator. All from its manual: no
// emulator and no unit is behind these tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { P } from '../js/devices/defs/roland-hpd15.js';
import td10 from '../js/devices/defs/roland-td10.js';
import { upTo } from '../js/devices/defs/roland-td-early-model.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';

const { M } = P, obj = (k) => def.objects.find((o) => o.key === k), hex = (t) => t.split(' ').map((x) => parseInt(x, 16)), param = (o, k) => obj(o).params.find((p) => p.key === k);
/** An open device in demo mode, with what its pages sent. */
function open() {
  const sim = def.simulate(), sent = [], g = { ctx: { deviceId: 16, channel: 9, loaded: new Set() }, objectData: {}, emit() {}, lost: (_m, l) => l }; g.loadedKeys = g.ctx.loaded;
  g.client = { request: async (m, o) => {
    sent.push(m); const l = g.lost(m, sim.handle(m) ?? []);
    if (o.collect) { for (const r of l) { o.collect(null, r); if (o.complete()) break; } return null; }
    for (const r of l) if (o.match(null, r)) return { raw: r }; throw new Error('No reply');
  } };
  const put = (l) => { for (const m of (Array.isArray(l?.[0]) || l?.[0]?.length ? l : [l])) { sent.push(m); sim.handle(m); } };
  return { sim, g, sent, put, api: { g, ctx: g.ctx, send: async (l) => put(l) } };
}

test('settings: every value kept, nothing else moved, every byte of the map has one', () => {
  const reserved = { patch: [P.FX + 1, ...P.SOUNDS.flatMap((s, i) => [...(i < 15 ? [] : [18]), ...upTo(8).map((k) => 19 + k), ...(s.kind === 'pad' ? [34] : []), ...(s.pattern ? [] : upTo(5).map((k) => 38 + k))].map((k) => s.at + k)), ...upTo(10).map((i) => P.COM + 11 + i)], chain: [], system: [7, 25, 27] };
  for (const o of def.objects) {
    const base = o.init(), seen = new Set(reserved[o.key]); assert.equal(base.length, o.size, o.key); assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
    for (const algo of o.key === 'patch' ? upTo(28) : [0]) {
      const from = base.slice(); if (o.key === 'patch') { from[P.FX + 9] = algo; from.fill(1, P.FX + 12, P.FX + 24); from[P.FX + 2] = 7; }
      for (const p0 of o.params.filter((p) => !algo || /^m\d/.test(p.key))) {
        const p = { ...p0, ...p0.dynamic?.(from, {}) }; if (p.hidden) continue; assert.ok(p.label && p.group && o.sections.some((s) => s.key === p.section), `${o.key} ${p.key}`); const len = p.nibbles ?? p.size ?? 1; upTo(len).forEach((i) => seen.add(p.offset + i));
        const now = readParam(from, p), { min, max } = paramRange(p), values = p.options?.length ? p.options.map(([v]) => v) : [min, min + 1, Math.round((min + max) / 2), max];
        assert.ok(p.options?.length ? values.includes(now) : now >= min && now <= max, `${o.key} ${p.key} first ${now}`);
        for (const v of values.length > 40 ? [values[0], values[7], values.at(-1)] : values) {
          const d = from.slice(); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${o.key} ${p.key} ${v}`); assert.ok(d.every((x) => x < 128));
          const text = p.options?.length ? String(p.options.find(([x]) => x === v)[1]) : formatParam(p, v); assert.doesNotMatch(text, /undefined|NaN/, p.key); if (!p.options && p.parse) assert.equal(p.parse(text), v, `${p.key} "${text}"`);
          d.forEach((x, i) => { if (x !== from[i]) assert.ok(i >= p.offset && i < p.offset + len, `${o.key} ${p.key} moves ${i}`); });
        }
      }
    }
    assert.equal(seen.size, o.size, `${o.key}: ${upTo(o.size).filter((i) => !seen.has(i))}`);
  }
});

test('the messages, sizes and lists of the manual', () => {
  const d = P.firstPatch(); writeParam(d, param('patch', 's4.16'), 1);
  assert.deepEqual(obj('patch').sendParam(param('patch', 's4.16'), 1, d, { deviceId: 16 }).map((m) => [...m]), [hex('F0 41 10 00 2E 12 01 00 14 10 01 5A F7')]); // p. 109: pad A5, Trigger Mode, Gate
  assert.deepEqual([...M.ask(16, [1, 0, 0x40, 1], 1)], hex('F0 41 10 00 2E 11 01 00 40 01 00 00 00 01 3D F7'));
  assert.deepEqual([...M.bulkRequest(16, 'patch', 0x4f)], [...M.message(16, 0x11, hex('12 4F 00 00 00 01 00 00'))]);
  assert.equal(P.NAMES.length, 600); assert.deepEqual([0, 98, 99, 123, 124, 599, 600, 615].map(P.instText), ['L01 Bongo Hi', 'L99 Berimbau Mut', 'l01 Berimbau Up', 'l25 TR-808 Cow', 'F01 Shekere', 'T68 80\'s PolySyn', 'Off', 'PEDAL(C5)']);
  assert.deepEqual([P.D.PAD_SETS.length, P.D.PRESETS.length, P.D.PATTERNS.length, P.SPEEDS.length, param('patch', 'mtype').options.length, param('patch', 'rtype').options.length, P.ALGORITHMS.length], [99, 160, 99, 128, 85, 18, 28]);
  assert.ok(P.ALGORITHMS.every(([, l]) => l.length <= 12)); assert.deepEqual([param('patch', 's15.0').max, param('patch', 's0.0').max, param('patch', 's15.27').options.length, param('patch', 's17.27').options.length], [615, 600, 26, 25]);
  assert.equal(formatParam(param('system', 'tune'), readParam(P.firstSystem(), param('system', 'tune'))), '440.0Hz'); assert.deepEqual(P.stepList(false).map(([v]) => v), upTo(252)); assert.deepEqual(P.stepList(true).map(([v]) => v), upTo(12).map((i) => 240 + i));
});

test('the patch that plays: read, changed, sent, stored; a user patch and a preset for the page', async () => {
  const o = obj('patch'), x = open(), own = x.sim.state.memory, d = await o.fetch(x.api); assert.deepEqual(d, own.temp[0]);
  for (const p0 of o.params) {
    const p = { ...p0, ...p0.dynamic?.(d, x.g.ctx) }; if (p.hidden) continue; const now = readParam(d, p), v = p.options ? p.options[p.options[0][0] === now ? Math.min(1, p.options.length - 1) : 0][0] : now === p.min ? p.max : p.min;
    writeParam(d, p, v); x.sent.length = 0; x.put(o.sendParam(p0, v, d, x.g.ctx)); assert.equal(x.sent.length, 1, p.key); assert.deepEqual(own.temp[0], d, p.key);
  }
  const before = d.slice(); P.name.put(d, 'Another'); x.put(o.nameField.send(d, x.g.ctx, before)); assert.equal(o.name(own.temp[0]), 'Another');
  const user = own.patch.map((u) => u.slice()), e = await o.slots.fetch(x.api, 0, 5); assert.deepEqual([e, own.temp[0]], [user[5], user[5]]); assert.deepEqual(own.patch, user);
  const pre = await o.slots.fetch(x.api, 2, 31); assert.equal(o.name(pre), 'Shot & Tap'); assert.equal(x.sim.state.kit, 2031); assert.equal(o.slots.names(2)[31], 'P1008 Shot & Tap'); assert.equal(o.slots.writable(1), false);
  const mine = o.init(), all = o.sendAll.build(mine, x.g.ctx); assert.ok(all.every((m) => m[6] === 0x11 && m.length <= 140)); x.put(all); assert.deepEqual(own.temp[0], mine); assert.deepEqual(own.patch, user); assert.deepEqual(o.fromSyx(o.toSyx(mine, x.g.ctx)), mine);
  x.put(o.slots.store(0, 79, x.g.ctx, mine)); assert.deepEqual(own.patch[79], mine); assert.match(o.slots.storeQuestion(0, 79, x.g.ctx), /U1008.*"New patch"/); assert.equal(await o.slots.fetchName(x.api, 0, 3), 'Demo 4');
  x.g.lost = (m, l) => (m[6] === 0x12 && m[5] === 0x11 ? l.slice(0, -1) : l); x.sent.length = 0; await assert.rejects(() => o.slots.fetch(x.api, 0, 1)); assert.ok(x.sent.every((m) => m[5] === 0x11)); // a part lost: nothing goes to the unit
  assert.equal(x.sim.state.errors, 0);
});

test('system and chains: read, changed in place; the channel of the pads is used once it was read', async () => {
  const s = obj('system'), c = obj('chain'), x = open(), own = x.sim.state.memory; own.system[0][P.PAD_CH] = 3; assert.deepEqual(obj('patch').slots.recall(0, 7, x.g.ctx).at(-1), [0xc9, 7]);
  const d = await s.fetch(x.api); assert.deepEqual(obj('patch').slots.recall(1, 7, x.g.ctx), [[0xb3, 0, 1], [0xb3, 32, 0], [0xc3, 7]]);
  for (const p of s.params) { const now = readParam(d, p), v = p.options ? p.options[p.options[0][0] === now ? 1 : 0][0] : now === p.min ? p.max : p.min; writeParam(d, p, v); x.put(s.sendParam(p, v, d, x.g.ctx)); assert.deepEqual(own.system[0], d, p.key); }
  d[P.PAD_CH] = 16; x.put(s.sendAll.build(d, x.g.ctx)); assert.deepEqual(obj('patch').slots.recall(0, 7, x.g.ctx), []); await assert.rejects(() => obj('patch').slots.fetch(x.api, 1, 0), /no channel/);
  const l = await c.slots.fetch(x.api, 0, 9), p = c.params[4], was = l.slice(); writeParam(l, p, 250); x.put(c.sendParam(p, 250, l, x.g.ctx, was)); assert.deepEqual(own.chain[9], l); assert.equal(x.sent.at(-1).length, 3 + 2 + 1 + 4 + 2 + 2);
  await obj('patch').slots.fetchName(x.api, 0, 0); assert.equal(c.params[0].dynamic(l, x.g.ctx).options[160][1], 'U0101 Demo 1');
});

test('complete dump: every step answered, sorted for the library, and back', () => {
  const x = open(), all = [];
  for (const s of fullDumpSteps(def)) { const got = [s.bytes(x.g.ctx)].flat().flatMap((m) => x.sim.handle(m)).map((m) => Uint8Array.from(m)); assert.ok(got.length && got.every(s.accept) && s.expect(got) && !s.expect(got.slice(0, -1)), s.label); all.push(...got); }
  const items = def.libraryItems(all); assert.deepEqual([items.length, items.filter((i) => i.object === 'patch').length, items.at(-1).object], [92, 80, null]); assert.ok(all.every((m) => def.recognise(m) && def.describe(m).startsWith('HPD-15')));
  const q = def.sendQuestion(all); assert.match(q, /the system/); assert.match(q, /all 80 patches/); assert.match(q, /user patterns/);
  assert.equal(def.libraryItems(obj('patch').toSyx(P.firstPatch(), x.g.ctx))[0].object, 'patch'); assert.equal(def.describe(M.bulkRequest(16, 'temp', 0)), 'HPD-15 request: patch that plays');
  const bad = all[3].slice(); bad[12] ^= 1; assert.equal(def.recognise(bad), false); assert.ok(def.gapAfter(all[0]) >= 40);
});

test('translator: a patch whole, a drum kit from another unit by note and name', () => {
  const o = obj('patch'), d = P.name.put(P.firstPatch(), 'Mine'); d[P.SOUNDS[3].at + 8] = 17; const c = o.toCommon(d); assert.equal(c.notes.length, 21); assert.deepEqual(o.fromCommon(c, o.init()).data, d);
  const k = td10.objects.find((x) => x.key === 'kit'), r = o.fromCommon(k.toCommon(k.init()), o.init()); assert.equal(r.data.length, P.SIZE); assert.ok(r.report.mapped.length); P.SOUNDS.forEach((s) => { assert.ok(P.wide(r.data, s.at) <= 600); assert.ok(P.noteOf(r.data, s.at) < 128); });
  const kick = P.SOUNDS[0].at; assert.equal(P.noteOf(r.data, kick), 36); assert.ok(P.NAMES.every((n) => n.length <= 13));
});
