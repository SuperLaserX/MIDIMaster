// Roland TD-7 (from its owner's manual): the messages printed there, every setting, live changes, dumps, the shared model; all in the simulator.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test } from '../js/devices/defs/roland-td7.js';
import * as P from '../js/devices/defs/roland-td7-model.js';
import { INSTS, WAVES } from '../js/devices/defs/roland-td7-data.js';
import { readParam, writeShown, paramRange, formatParam } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';

const { M } = P, object = (key) => def.objects.find((o) => o.key === key), hex = (m) => Array.from(m, (b) => b.toString(16).padStart(2, '0')).join(' ');
const list = (out) => (Array.isArray(out?.[0]) || out?.[0] instanceof Uint8Array ? out : out?.length ? [out] : []);
function open() {
  const S = def.simulate(), ctx = { deviceId: 0x10, channel: 9, data: {}, names: {}, loaded: new Set() };
  const client = { async request(b, { match }) { const r = (S.handle(b) ?? []).find((x) => match(null, x)); if (!r) throw new Error('no reply'); return { raw: r }; } };
  const g = { ctx, objectData: {}, loadedKeys: ctx.loaded, client, emit() {} };
  return { S, ctx, g, api: { ctx, g } };
}
const set = (o, d, key, v, ctx) => { const p = o.params.find((x) => x.key === key), was = d.slice(); writeShown(d, p, v, ctx); return list(o.sendParam(p, v, d, ctx, was)).map((m) => Uint8Array.from(m)); };

test('TD-7: the messages printed in the manual', async () => {
  assert.equal(hex(M.ask(0x10, [0, 1, 40, 3], 2)), 'f0 41 10 58 11 00 01 28 03 00 00 00 02 52 f7');
  const { ctx, api } = open(), o = object('inst'), d = await o.slots.fetch(api, 0, 0);
  set(o, d, 'decay', 0, ctx); assert.equal(hex(set(o, d, 'decay', 31, ctx)[0]), 'f0 41 10 58 12 01 00 00 0c 1f 54 f7');
});

test('TD-7: lists and sizes', () => {
  assert.equal(INSTS.length, 511); assert.equal(WAVES.length, 256); assert.deepEqual(Object.values(M.objects).map((o) => o.size), [717, 22, 30, 23, 136]);
  assert.equal(P.I.text(125), '126 frozen snare'); assert.equal(P.I.text(511), 'OFF');
  assert.equal(M.objects.patch.blocks(31).length, 78);
});

test('TD-7: every setting goes into the unit; both ends', async () => {
  let n = 0;
  for (const o of def.objects) {
    const { S, ctx, api } = open(), last = o.slots ? o.slots.count - 1 : 0, d = o.slots ? await o.slots.fetch(api, 0, last) : await o.fetch(api), mem = () => S.state.memory[o.key][last]; assert.deepEqual(d, mem(), o.key);
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
    for (const end of [-1, 0]) for (const q of o.params) {
      const p = { ...q, ...q.dynamic?.(d, ctx) }; assert.ok(o.sections.some((s) => s.key === p.section), p.key);
      const v = p.options?.length ? p.options.at(end)[0] : paramRange(p)[end ? 'max' : 'min']; set(o, d, p.key, v, ctx).forEach((m) => S.handle(m)); n++;
      assert.equal(readParam(d, p), v, p.key); assert.ok(d.every((x) => x < 128)); const text = String(formatParam(p, v)); assert.doesNotMatch(text, /undefined|NaN|\?/, p.key); if (p.control === 'text') assert.equal(p.parse(text), v, p.key);
      if (n % 9 === 0) assert.deepEqual(d, mem(), p.key);
    }
    assert.deepEqual(d, mem(), o.key); assert.equal(S.state.errors, 0); assert.deepEqual(o.fromSyx(o.toSyx(d, ctx)), d, o.key);
  }
  assert.ok(n > 1800, String(n));
});

test('TD-7: names, program changes, store', async () => {
  const { S, ctx, api } = open(), o = object('patch'); assert.deepEqual(o.slots.recall(0, 16, ctx), [0xc9, 80]);
  S.state.memory.patch[16].set([7, 0]); S.state.memory.patch[3][1] = 1; assert.equal(await o.slots.fetchName(api, 0, 16), 'Demo17'); await o.slots.fetchName(api, 0, 3);
  assert.deepEqual(o.slots.recall(0, 16, ctx), [0xc9, 7]); assert.deepEqual(o.slots.recall(0, 3, ctx), []); S.handle([0xc9, 7]); assert.equal(S.state.kit, 16);
  const d = await o.slots.fetch(api, 0, 2), was = d.slice(); o.nameField.set(d, 'Rock'); list(o.nameField.send(d, ctx, was)).forEach((m) => S.handle(m)); assert.equal(o.name(S.state.memory.patch[2]), 'Rock'); assert.equal(o.nameField.get(d), 'Rock');
  list(o.slots.store(0, 31, ctx, d)).forEach((m) => S.handle(m)); assert.deepEqual(S.state.memory.patch[31], d);
  const i = object('inst'); assert.equal(await i.slots.fetchName(api, 0, 125), 'I126.S');
});

test('TD-7: the complete dump, with sequences', () => {
  const { S, ctx } = open(), msgs = [];
  for (const s of fullDumpSteps(def)) { const got = list(s.bytes(ctx)).flatMap((b) => S.handle(b)).filter((r) => s.accept(r)); assert.ok(got.length, s.label); if (s.expect) assert.ok(s.expect(got), s.label); msgs.push(...got); }
  const all = def.libraryItems(msgs); assert.equal(all.length, 1 + 3 + 512 + 32); assert.ok(msgs.every((m) => def.recognise(m))); assert.match(def.sendQuestion(msgs), /all 32 patches/); assert.match(def.sendQuestion(msgs), /sequences/);
  assert.equal(all.find((x) => x.object === null).msgs.length, 1);
});

test('TD-7: the shared model both ways', () => {
  const o = object('patch'), d = o.init(); writeShown(d, P.param('n38.ap'), -3, {});
  const c = o.toCommon(d); assert.deepEqual(o.fromCommon(c).data, d); assert.equal(c.notes.find((n) => n.note === 38).coarse, -3);
  const r = o.fromCommon({ ...c, name: 'Other', extra: undefined, notes: [{ note: 36, name: 'jazz kick', level: 1 }, { note: 38, name: 'frozen snare', coarse: 2 }, { note: 20, name: 'x' }] });
  assert.equal(P.instAt(r.data, P.NOTES[1].at + 3), INSTS.indexOf('jazz kick')); assert.equal(P.instAt(r.data, P.NOTES[3].at + 3), 125); assert.equal(readParam(r.data, P.param('n38.ap')), 2); assert.equal(P.instAt(r.data, P.NOTES[4].at + 3), P.OFF);
  assert.ok(r.report.dropped.some((t) => /belong to the instruments/.test(t))); assert.ok(!r.report.mapped.includes('level, pan and reverb send')); assert.equal(o.name(r.data), 'Other');
  assert.equal(_test.programOf({}, 0), 64);
});
